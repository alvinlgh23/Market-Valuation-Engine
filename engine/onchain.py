"""Crypto on-chain facts on the Markets page (owner-approved 2026-12-04, docs/onchain-markets.md).

Six single, dated measurements, each under its true name, with its date, source and where it sits in its own
past year. No score, no signal, no combined reading. Missing data is shown as missing, never as 0.

    refresh(now)  network: Dune (one execution per UTC day, needs DUNE_API_KEY + CHAINSTOX_DUNE_QUERY_ID),
                  DefiLlama and CoinGecko (no key). Writes .cache/daily/onchain.json.
    build(cache)  pure: the six facts from that cache. No network.
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import os
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache" / "daily" / "onchain.json"
DOMINANCE_CSV = ROOT / "data" / "history" / "crypto_dominance.csv"

DUNE_API = "https://api.dune.com/api/v1"
LLAMA_URL = "https://stablecoins.llama.fi/stablecoincharts/all"
GECKO_URL = "https://api.coingecko.com/api/v3/global"
DUNE_TIMEOUT_SECONDS = 240
DUNE_POLL_SECONDS = 5
REQUIRED_COLUMNS = ("day", "fees_btc", "miner_revenue_btc", "btc_price_usd", "spent_btc", "spent_btc_old",
                    "eth_cex_stable_net_usd", "eth_cex_other_net_usd")
STALE_DAYS = 3
YEAR = 365
MIN_SHARE = 0.9            # a window needs at least this share of its days present, else the value is missing
MIN_RANGE_POINTS = 90      # fewer past values than this: no position in the year is stated
DOMINANCE_RANGE_DAYS = 90
HIGH, LOW = 80, 20

SOURCES = {
    "dune": ("Dune (Bitcoin blocks, Bitcoin inputs, Ethereum exchange flows)", "https://dune.com"),
    "llama": ("DefiLlama", "https://defillama.com/stablecoins"),
    "gecko": ("CoinGecko", "https://www.coingecko.com/en/global-charts"),
}
NEEDS_KEY = "Needs a Dune key — see deploy/env.example"


# ---------------------------------------------------------------- network (the only functions that touch it)

def _http(url: str, method: str = "GET", headers: dict[str, str] | None = None, body: dict | None = None, timeout: int = 30) -> Any:
    request = urllib.request.Request(url, method=method, headers={"User-Agent": "chainstox/1.0", **(headers or {})},
                                     data=None if body is None else json.dumps(body).encode())
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 - fixed https endpoints
        return json.loads(response.read().decode())


def _clean(exc: Exception, secret: str | None = None) -> str:
    text = f"{type(exc).__name__}: {exc}"
    return text.replace(secret, "***") if secret else text


def _dune_rows(payload: dict) -> list[dict]:
    return (payload.get("result") or {}).get("rows") or []


def _refresh_dune(previous: dict, now: dt.datetime, on_submit: Any = None) -> dict:
    """One paid Dune execution per UTC day. The execution id is kept (and handed to on_submit, which persists it) the
    moment Dune accepts the POST, so a same-day rerun after a timeout or failed fetch resumes that execution instead
    of paying for another one."""
    key, query_id = os.environ.get("DUNE_API_KEY", "").strip(), os.environ.get("CHAINSTOX_DUNE_QUERY_ID", "").strip()
    if not key or not query_id:
        return {"state": "NOT_SET_UP", "rows": [], "error": None}
    headers = {"X-Dune-API-Key": key, "Content-Type": "application/json"}
    today = now.astimezone(dt.timezone.utc).date().isoformat()
    kept = {k: previous.get(k) for k in ("execution_id", "ended_at", "executed_on")}
    pending = previous.get("pending") if (previous.get("pending") or {}).get("submitted_on") == today else None
    try:
        if not pending and previous.get("executed_on") == today and previous.get("rows"):
            payload = _http(f"{DUNE_API}/query/{query_id}/results?limit=5000", headers=headers)
            return {"state": "OK", "rows": _dune_rows(payload) or previous["rows"], "execution_id": previous.get("execution_id"),
                    "ended_at": previous.get("ended_at"), "executed_on": today, "error": None}
        if pending:
            execution_id = pending["execution_id"]                     # resume today's accepted execution
        else:
            execution = _http(f"{DUNE_API}/query/{query_id}/execute", "POST", headers, {})
            execution_id = execution.get("execution_id")
            if not execution_id:
                raise RuntimeError("Dune did not return an execution id")
            pending = {"execution_id": execution_id, "submitted_on": today}
            if on_submit:
                on_submit(pending)
        deadline, status = time.monotonic() + DUNE_TIMEOUT_SECONDS, {}
        while time.monotonic() < deadline:
            status = _http(f"{DUNE_API}/execution/{execution_id}/status", headers=headers)
            if status.get("is_execution_finished"):
                break
            time.sleep(DUNE_POLL_SECONDS)
        if not status.get("is_execution_finished"):
            raise TimeoutError(f"Dune execution not finished after {DUNE_TIMEOUT_SECONDS}s")
        if status.get("state") != "QUERY_STATE_COMPLETED":
            pending = None                                             # it ended without rows: a rerun may execute again
            raise RuntimeError(f"Dune execution ended as {status.get('state')}")
        payload = _http(f"{DUNE_API}/execution/{execution_id}/results?limit=5000", headers=headers)
        return {"state": "OK", "rows": _dune_rows(payload), "execution_id": execution_id,
                "ended_at": status.get("execution_ended_at"), "executed_on": today, "error": None}
    except Exception as exc:  # noqa: BLE001 - a failed source keeps its last good data and says so
        failed = {"state": "FAILED", **kept, "rows": previous.get("rows") or [], "error": _clean(exc, key)}
        if pending:
            failed["pending"] = pending
        return failed


def _refresh_llama(previous: dict) -> dict:
    try:
        raw = _http(LLAMA_URL)
        series = []
        for row in raw[-120:]:
            value = (row.get("totalCirculatingUSD") or {}).get("peggedUSD")
            if value is not None:
                series.append([dt.datetime.fromtimestamp(int(row["date"]), dt.timezone.utc).date().isoformat(), float(value)])
        if not series:
            raise ValueError("no USD stablecoin rows")
        return {"state": "OK", "series": series, "error": None}
    except Exception as exc:  # noqa: BLE001
        return {"state": "FAILED", "series": previous.get("series") or [], "error": _clean(exc)}


def _read_dominance() -> list[list]:
    if not DOMINANCE_CSV.exists():
        return []
    with DOMINANCE_CSV.open() as handle:
        return [[row["date"], float(row["btc_dominance_pct"])] for row in csv.DictReader(handle) if row.get("btc_dominance_pct")]


def _append_dominance(day: str, value: float) -> None:
    if any(row[0] == day for row in _read_dominance()):
        return
    DOMINANCE_CSV.parent.mkdir(parents=True, exist_ok=True)
    new = not DOMINANCE_CSV.exists()
    with DOMINANCE_CSV.open("a", newline="") as handle:
        writer = csv.writer(handle)
        if new:
            writer.writerow(["date", "btc_dominance_pct"])
        writer.writerow([day, round(value, 4)])


def _refresh_gecko(previous: dict) -> dict:
    try:
        data = _http(GECKO_URL)["data"]
        value = float(data["market_cap_percentage"]["btc"])
        day = dt.datetime.fromtimestamp(int(data["updated_at"]), dt.timezone.utc).date().isoformat()
        _append_dominance(day, value)
        return {"state": "OK", "history": _read_dominance(), "error": None}
    except Exception as exc:  # noqa: BLE001
        return {"state": "FAILED", "history": _read_dominance() or previous.get("history") or [], "error": _clean(exc)}


def load_cache(path: Path | None = None) -> dict | None:
    try:
        return json.loads((path or CACHE).read_text())
    except (OSError, ValueError):
        return None


def refresh(now: dt.datetime | None = None, path: Path | None = None) -> dict[str, Any]:
    """Fetch every source, keep the last good data of any that fails, write the cache and return it."""
    now = now or dt.datetime.now(dt.timezone.utc)
    path = path or CACHE
    previous = load_cache(path) or {}

    def remember_submission(pending: dict) -> None:
        _write(path, {**previous, "dune": {**(previous.get("dune") or {}), "pending": pending}})

    cache = {"fetched_at": now.isoformat(timespec="seconds"),
             "dune": _refresh_dune(previous.get("dune") or {}, now, remember_submission),
             "llama": _refresh_llama(previous.get("llama") or {}),
             "gecko": _refresh_gecko(previous.get("gecko") or {})}
    _write(path, cache)
    return cache


def _write(path: Path, cache: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(cache, indent=2) + "\n")
    temporary.replace(path)


# ---------------------------------------------------------------- facts (pure)

def _num(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number else None


def _rolling(values: list[float | None], size: int, how: str) -> list[float | None]:
    """Rolling mean or sum ending at each day. Missing when the day itself is missing or the window has too many gaps
    (a sum needs every day); a gap is never counted as 0."""
    out: list[float | None] = []
    for i, value in enumerate(values):
        window = [v for v in values[max(0, i + 1 - size):i + 1] if v is not None] if i + 1 >= size else []
        need = size if how == "sum" else max(1, int(size * MIN_SHARE))
        if value is None or len(window) < need:
            out.append(None)
        else:
            out.append(sum(window) / len(window) if how == "mean" else sum(window))
    return out


def _ratio(top: list[float | None], bottom: list[float | None]) -> list[float | None]:
    return [a / b if a is not None and b else None for a, b in zip(top, bottom)]


def _last(values: list[float | None], days: list[str]) -> tuple[str, float] | None:
    for day, value in reversed(list(zip(days, values))):
        if value is not None:
            return day, value
    return None


def _position(days: list[str], values: list[float | None], as_of: str) -> dict | None:
    """Where the value on `as_of` sits among the values of its own past 365 days (share of them at or below it)."""
    end = dt.date.fromisoformat(as_of)
    past = [v for d, v in zip(days, values) if v is not None and 0 <= (end - dt.date.fromisoformat(d)).days < YEAR]
    current = next((v for d, v in zip(days, values) if d == as_of and v is not None), None)
    if current is None or len(past) < MIN_RANGE_POINTS:
        return None
    percentile = 100.0 * sum(1 for v in past if v <= current) / len(past)
    label = ("high end" if percentile >= HIGH else "low end" if percentile <= LOW else "middle") + " of its past year"
    return {"percentile": round(percentile), "label": label, "days": len(past)}


def _money(value: float) -> str:
    sign = "−" if value < 0 else ""
    value = abs(value)
    for size, unit in ((1e12, "T"), (1e9, "B"), (1e6, "M")):
        if value >= size:
            return f"{sign}${value / size:.1f}{unit}"
    return f"{sign}${value:,.0f}"


def _day(text: str) -> str:
    date = dt.date.fromisoformat(text)
    return f"{date.day} {date.strftime('%b %Y')}"


def _fact(fid: str, label: str, source: str, **extra: Any) -> dict[str, Any]:
    name, url = SOURCES[source]
    base = {"id": fid, "label": label, "value": None, "unit": None, "as_of": None, "sentence": None, "range_position": None,
            "source": name, "source_url": url, "state": "OK"}
    return {**base, **extra}


def _stale(fact: dict, now: dt.datetime) -> dict:
    if fact["state"] == "OK" and fact["as_of"] and (now.astimezone(dt.timezone.utc).date() - dt.date.fromisoformat(fact["as_of"])).days > STALE_DAYS:
        fact["state"] = "STALE"
    return fact


def _failed_note(fact: dict, source: dict) -> dict:
    if source.get("state") == "FAILED":
        fact["state"] = "FAILED"
        fact["error"] = source.get("error")
        if fact["sentence"]:
            fact["sentence"] += " The latest refresh failed; this is the last good data."
    return fact


DUNE_SPECS = (("miner_revenue", "Miner revenue vs its 1-year average", "x"), ("fees", "Network fees vs their 30-day average", "x"),
              ("old_coins", "Old coins moving", "pct"), ("stablecoins_to_exchanges", "Stablecoins into exchanges (Ethereum)", "usd"))


def _dune_facts(source: dict, now: dt.datetime) -> list[dict]:
    state, rows = source.get("state"), source.get("rows") or []
    if state in (None, "NOT_SET_UP"):
        return [_fact(i, l, "dune", unit=u, state="NOT_SET_UP", sentence=NEEDS_KEY) for i, l, u in DUNE_SPECS]
    if not rows:
        reason = "the Dune refresh failed" if state == "FAILED" else "Dune returned no rows"
        return [_fact(i, l, "dune", unit=u, state="FAILED" if state == "FAILED" else "MISSING", error=source.get("error"),
                      sentence=f"No data: {reason}.") for i, l, u in DUNE_SPECS]
    missing = [c for c in REQUIRED_COLUMNS if c not in rows[0]]
    if missing:
        return [_fact(i, l, "dune", unit=u, state="SCHEMA_MISMATCH", error=f"missing columns: {', '.join(missing)}",
                      sentence="The Dune query is not engine/sql/onchain_daily.sql; its columns do not match.") for i, l, u in DUNE_SPECS]
    rows = sorted(rows, key=lambda r: str(r["day"]))
    days = [str(r["day"])[:10] for r in rows]
    col = lambda name: [_num(r.get(name)) for r in rows]   # noqa: E731
    revenue = [a * b if a is not None and b is not None else None for a, b in zip(col("miner_revenue_btc"), col("btc_price_usd"))]
    fees = col("fees_btc")
    series = (_ratio(revenue, _rolling(revenue, YEAR, "mean")),
              _ratio(_rolling(fees, 7, "mean"), _rolling(fees, 30, "mean")),
              _ratio(_rolling(col("spent_btc_old"), 7, "sum"), _rolling(col("spent_btc"), 7, "sum")),
              _rolling(col("eth_cex_stable_net_usd"), 7, "sum"))
    facts = []
    for (fid, label, unit), values in zip(DUNE_SPECS, series):
        latest = _last(values, days)
        if latest is None:
            facts.append(_fact(fid, label, "dune", unit=unit, state="MISSING", sentence="No value: the data for this window has gaps."))
            continue
        as_of, value = latest
        # Only ~35 of the 400 days have a full 1-year average, so miner revenue's place in the year is read from the
        # daily USD revenue itself (the quantity the average divides).
        position = _position(days, revenue if fid == "miner_revenue" else values, as_of)
        d = _day(as_of)
        if fid == "miner_revenue":
            sentence = f"Miners earned {value:.1f}× their 1-year average on {d}."
        elif fid == "fees":
            note = " (busier than usual)" if value >= 1.25 else " (quieter than usual)" if value <= 0.8 else ""
            sentence = f"Network fees were {value:.1f}× their 30-day average in the 7 days to {d}{note}."
        elif fid == "old_coins":
            sentence = f"{value * 100:.0f}% of the bitcoin moved in the 7 days to {d} had been held over ~155 days."
        else:
            sentence = (f"Net {_money(abs(value))} of stablecoins went {'into' if value >= 0 else 'out of'} exchanges on Ethereum over the 7 days to {d}. "
                        "Ethereum only; not bitcoin; not every exchange.")
        facts.append(_fact(fid, label, "dune", value=value, unit=unit, as_of=as_of, sentence=sentence, range_position=position))
    return [_failed_note(_stale(f, now), source) for f in facts]


def _supply_fact(source: dict, now: dt.datetime) -> dict:
    series = source.get("series") or []
    if not series:
        return _fact("stablecoin_supply", "Stablecoin supply", "llama", unit="usd", state="FAILED", error=source.get("error"),
                     sentence="No data: DefiLlama could not be reached.")
    as_of, value = series[-1]
    back = dt.date.fromisoformat(as_of) - dt.timedelta(days=30)
    earlier = next((v for d, v in reversed(series) if dt.date.fromisoformat(d) <= back), None)
    change = f", {'+' if value >= earlier else '−'}{abs(value / earlier - 1) * 100:.1f}% over 30 days" if earlier else ""
    fact = _fact("stablecoin_supply", "Stablecoin supply", "llama", value=value, unit="usd", as_of=as_of,
                 sentence=f"Stablecoin supply {_money(value)} on {_day(as_of)}{change}.")
    fact["change_30d"] = value / earlier - 1 if earlier else None
    return _failed_note(_stale(fact, now), source)


def _dominance_fact(source: dict, now: dt.datetime) -> dict:
    history = source.get("history") or []
    if not history:
        return _fact("bitcoin_dominance", "Bitcoin dominance", "gecko", unit="pct", state="FAILED", error=source.get("error"),
                     sentence="No data: CoinGecko could not be reached.")
    as_of, value = history[-1]
    sentence = f"Bitcoin was {value:.1f}% of the total crypto market value on {_day(as_of)}."
    position = None
    if len(history) >= DOMINANCE_RANGE_DAYS:
        values = [v for _, v in history]
        position = {"low": min(values), "high": max(values), "days": len(values)}
        sentence += f" Range over {len(values)} days: {position['low']:.1f}% to {position['high']:.1f}%."
    fact = _fact("bitcoin_dominance", "Bitcoin dominance", "gecko", value=value, unit="pct", as_of=as_of, sentence=sentence, range_position=position)
    return _failed_note(_stale(fact, now), source)


def build(cache: dict | None, now: dt.datetime | None = None) -> dict[str, Any]:
    """The six facts. Pure: reads only `cache`."""
    now = now or dt.datetime.now(dt.timezone.utc)
    cache = cache or {}
    facts = [*_dune_facts(cache.get("dune") or {}, now), _supply_fact(cache.get("llama") or {}, now),
             _dominance_fact(cache.get("gecko") or {}, now)]
    return {"facts": facts, "fetched_at": cache.get("fetched_at"),
            "note": "Single measurements, not a signal. Bitcoin's own exchange flows are not covered."}


def main(argv: list[str] | None = None) -> int:
    """`--refresh`: fetch on-chain sources only and print each source's state (the daily all-week cron uses this, so
    weekends get a dominance reading without running the stock refresh). No flag: print the six facts."""
    import argparse
    parser = argparse.ArgumentParser(description="Crypto on-chain facts.")
    parser.add_argument("--refresh", action="store_true", help="fetch the sources and print their states")
    args = parser.parse_args(argv)
    cache = refresh()
    if args.refresh:
        print(json.dumps({"fetched_at": cache["fetched_at"],
                          **{name: {k: (cache.get(name) or {}).get(k) for k in ("state", "error")} for name in ("dune", "llama", "gecko")}}))
    else:
        print(json.dumps(build(cache), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
