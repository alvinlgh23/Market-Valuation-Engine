"""P20 item 6: one background refresh a day, so pages read precomputed results instead of computing on open.

`--start` starts the refresh in the background if today's has not run (or is not running) and prints the status.
`--status` only prints the status. `--run` does the work in this process:

0. refreshes market prices only (sector and theme ETFs, yields, the dollar, VIX, credit spreads; owner-approved
   2026-11-27), so the cards and Today read the same day's market data;
1. builds the judgment card for every watchlist company (this records card history and the card cache, the same
   as opening each company page);
2. precomputes what moved each price, the next events and FX moves, each stamped with its data date;
3. saves each watchlist company's default valuation (.cache/valuations/<TICKER>.json) and the market story
   (market_story.json here), so the public API serves saved results and never builds them on a request;
4. scores the valuation track record (track_record.py).

The status file says how far it has got, so the pages can show "updating 4 of 12" and one data date.
Nothing here calls the company research refresh (`refresh=1` / `--refresh`); inflation, KOSPI and the macro series are
read cache-first.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import time
import traceback
import urllib.request
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[1]
DAILY = ROOT / ".cache" / "daily"
VALUATIONS = ROOT / ".cache" / "valuations"
STATUS = DAILY / "status.json"
LOG = DAILY / "refresh.log"


def _now() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def _write(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(payload, indent=2, default=str))
    temporary.replace(path)


def read_status(directory: Path = DAILY) -> dict[str, Any]:
    try:
        return json.loads((directory / STATUS.name).read_text())
    except (OSError, ValueError):
        return {"state": "NEVER_RUN"}


def _alive(pid: Any) -> bool:
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, TypeError, ValueError):
        return False


def current_status(today: dt.date | None = None, directory: Path = DAILY) -> dict[str, Any]:
    """The stored status, with a crashed run reported as FAILED and `fresh` saying whether it is today's."""
    today = today or dt.date.today()
    status = read_status(directory)
    if status.get("state") == "RUNNING" and not _alive(status.get("pid")):
        status = {**status, "state": "FAILED", "error": "the refresh process stopped before finishing"}
    status["fresh"] = status.get("data_date") == today.isoformat() and status.get("state") in ("DONE", "RUNNING")
    return status


def precomputed(name: str, today: dt.date | None = None, directory: Path = DAILY, tickers: list[str] | None = None) -> Any | None:
    """Today's precomputed result, or None (the caller then computes it live). With `tickers`, also None when the
    watchlist has changed since it was computed."""
    today = today or dt.date.today()
    try:
        payload = json.loads((directory / f"{name}.json").read_text())
    except (OSError, ValueError):
        return None
    if payload.get("data_date") != today.isoformat():
        return None
    if tickers is not None and sorted(payload.get("tickers") or []) != sorted(tickers):
        return None
    return payload.get("data")


def save_valuations(tickers: list[str], today: dt.date, directory: Path = VALUATIONS,
                    build: Callable[[str], dict[str, Any]] | None = None) -> dict[str, Any]:
    """Build and save the default-assumption valuation of each ticker. A failed or unusable build keeps the last saved
    file (with its own date) instead of replacing it."""
    if build is None:
        from intrinsic_valuation import build_valuation_report
        build = build_valuation_report
    saved, failed = [], {}
    for ticker in tickers:
        try:
            report = build(ticker)
            usable = (isinstance(report, dict) and report.get("report_type") == "intrinsic_valuation"
                      and (report.get("company") or {}).get("ticker") == ticker
                      and (report.get("validation") or {}).get("status") != "FAILED")
            if not usable:
                raise ValueError("no usable valuation")
            _write(directory / f"{ticker}.json", {"ticker": ticker, "data_date": today.isoformat(), "saved_at": _now(), "report": report})
            saved.append(ticker)
        except Exception as exc:  # noqa: BLE001 - one company must not stop the rest
            failed[ticker] = f"{type(exc).__name__}: {exc}"
    return {"saved": saved, "failed": failed}


def _market_story() -> dict[str, Any]:
    import market_story
    return market_story.build()


def run(today: dt.date | None = None, *, directory: Path = DAILY, tickers: list[str] | None = None,
        build: Callable[[str], dict[str, Any]] | None = None, steps: dict[str, Callable[[], Any]] | None = None,
        score: Callable[[], Any] | None = None, ai: Callable[[dict[str, Any]], Any] | None = None,
        ai_ready: bool | None = None, market: Callable[[], Any] | None = None,
        digest: Callable[[], Any] | None = None) -> dict[str, Any]:
    """Do the refresh. The callables are injectable for tests; by default they are the real engines. `digest` runs once
    after the run ends DONE (the command line passes the Telegram digest); it a failure is logged and ignored."""
    today = today or dt.date.today()
    import company_verdict as cv
    if tickers is None:
        tickers = json.loads(cv.WATCHLIST_PATH.read_text()).get("tickers", [])
    if market is None:
        import research_system
        market = lambda: research_system.refresh_market(today)   # noqa: E731
    if steps is None:
        steps = {"drivers": cv.watchlist_drivers, "events": cv.watchlist_events, "fx": cv.fx_moves,
                 "valuations": lambda: save_valuations(tickers, today), "market_story": _market_story}
    if score is None:
        import track_record
        score = track_record.run
    # AI model plan, phase B: review notes and the write-up, only when those roles are switched on.
    if ai_ready is None:
        from llm_gateway import Gateway
        gateway = Gateway()
        ai_ready = any(gateway.role_status(role)["ready"] for role in ("review", "explain"))
    if ai is None:
        ai = lambda card: ai_for_card(card, today)   # noqa: E731
    status: dict[str, Any] = {"state": "RUNNING", "pid": os.getpid(), "data_date": today.isoformat(), "started_at": _now(),
                              "total": 1 + len(tickers) * (2 if ai_ready else 1) + len(steps) + 1, "done": 0, "current": None, "companies": len(tickers),
                              "cards_done": [], "errors": []}

    def advance(label: str, action: Callable[[], Any]) -> Any:
        status["current"] = label
        _write(directory / STATUS.name, status)
        try:
            return action()
        except Exception as exc:  # noqa: BLE001 - one failure must not stop the rest
            status["errors"].append({"step": label, "error": f"{type(exc).__name__}: {exc}"})
            return None
        finally:
            status["done"] += 1

    # Market prices first, so every card below is built on the same, fresh market snapshot.
    status["market"] = advance("market prices", market)
    if build is None:
        environment, core = cv.load_environment()
        store = cv.SignalStore()
        fomc = cv.next_fomc(today)
        build = lambda ticker: cv.build_card(ticker, environment, core, store, fomc=fomc)   # noqa: E731

    cards = {}
    for ticker in tickers:
        card = advance(ticker, lambda t=ticker: build(t))
        if card is not None:
            status["cards_done"].append(ticker)
            cards[ticker] = card
    if ai_ready:
        for ticker in tickers:
            if ticker in cards:
                advance(f"AI notes {ticker}", lambda c=cards[ticker]: ai(c))
            else:
                status["done"] += 1
    for name, action in steps.items():
        data = advance(name, action)
        if data is not None:
            _write(directory / f"{name}.json", {"data_date": today.isoformat(), "computed_at": _now(), "tickers": tickers, "data": data})
    advance("track record", score)
    status.update(state="DONE", current=None, finished_at=_now())
    _write(directory / STATUS.name, status)
    if digest is not None:
        try:
            digest()
        except Exception as exc:  # noqa: BLE001 - the refresh is already DONE; the digest never changes that
            _log(f"telegram digest failed: {type(exc).__name__}")
    return status


def _log(line: str) -> None:
    """One line in the refresh log (the file the background process writes to); never raises."""
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open("a") as log:
            log.write(f"{_now()} {line}\n")
    except OSError:
        pass


def _post_digest(url: str, key: str) -> str:
    request = urllib.request.Request(url, data=b"{}", method="POST", headers={"x-chainstox-key": key, "content-type": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as response:   # noqa: S310 - a fixed local origin
        return response.read(2000).decode("utf-8", "replace")


def send_telegram_digest(post: Callable[[str, str], str] | None = None, environ: dict[str, str] | None = None) -> None:
    """Ask the site to send the Telegram digest (owner-approved 2026-12-01). Called once after a DONE run. Skipped
    without the owner key; any failure is one line in the log and never changes the run's state."""
    environ = os.environ if environ is None else environ
    key = (environ.get("CHAINSTOX_OWNER_KEY") or "").strip()
    if not key:
        return
    origin = (environ.get("CHAINSTOX_INTERNAL_ORIGIN") or "http://127.0.0.1:3000").rstrip("/")
    try:
        answer = (post or _post_digest)(f"{origin}/api/research?action=telegram-digest", key)
        _log(f"telegram digest: {' '.join(str(answer).split())[:200]}".replace(key, "***"))
    except Exception as exc:  # noqa: BLE001 - the refresh already finished; this must not fail it
        _log(f"telegram digest failed: {type(exc).__name__}: {' '.join(str(exc).split())[:200]}".replace(key, "***"))


def ai_for_card(card: dict[str, Any], today: dt.date) -> dict[str, Any]:
    """Review, then write-up, then attach both to the card and save it. A failure leaves the card as it was."""
    import company_verdict as cv
    from company_writeup import write
    from filing_reviewer import review
    from company_writeup import load_writeup
    from filing_reviewer import load_review
    # A second run on the same day (a restart, the after-close run) keeps write-ups already made today instead of
    # spending the models' daily limits again.
    saved_review, saved_writeup = load_review(card["ticker"], today), load_writeup(card["ticker"], today)
    if saved_writeup and saved_writeup.get("age_days") == 0 and saved_review and saved_review.get("age_days") == 0:
        cv.attach_ai(card, today)
        cv.save_verdict_cache(card["ticker"], card)
        return {"review": saved_review.get("status"), "writeup": "KEPT"}
    notes = review(card, today=today)
    writeup = write(card, review=notes if notes.get("status") == "OK" else None, today=today)
    cv.attach_ai(card, today)
    cv.save_verdict_cache(card["ticker"], card)
    return {"review": notes.get("status"), "writeup": writeup.get("status")}


# Owner 2026-11-30: write-ups must appear without waiting for the schedule. The refresh container now also asks for a
# refresh each time the stack starts (a deploy, a restart, the Mac waking up): that start is skipped when today's run
# is done or running, and restarts a run a restart cut off. The weekday run after the US close is "scheduled": it runs
# even when an earlier start already refreshed today, unless a run has already started after the close.
US_CLOSE_UTC = dt.time(21, 0)


def _started_after_close(status: dict[str, Any], now: dt.datetime) -> bool:
    try:
        started = dt.datetime.fromisoformat(str(status.get("started_at")))
    except ValueError:
        return False
    close = dt.datetime.combine(now.astimezone(dt.timezone.utc).date(), US_CLOSE_UTC, tzinfo=dt.timezone.utc)
    return started.astimezone(dt.timezone.utc) >= close


def start(today: dt.date | None = None, directory: Path = DAILY, *, scheduled: bool = False,
          now: dt.datetime | None = None) -> dict[str, Any]:
    """Start today's refresh in the background unless it is running or done (for a scheduled start: done after the
    US close). Returns the status."""
    status = current_status(today, directory)
    now = now or dt.datetime.now(dt.timezone.utc)
    if status["fresh"] and (status.get("state") == "RUNNING" or not scheduled or _started_after_close(status, now)):
        return status
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / LOG.name).open("a") as log:
        log.write(f"\n--- {_now()} start\n")
        log.flush()
        process = subprocess.Popen([sys.executable, "-B", str(ROOT / "engine" / "daily_refresh.py"), "--run"], cwd=ROOT, stdout=log,
                                   stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    queued = {"state": "RUNNING", "pid": process.pid, "data_date": (today or dt.date.today()).isoformat(), "started_at": _now(),
              "total": None, "done": 0, "current": "starting", "errors": []}
    _write(directory / STATUS.name, queued)
    return {**queued, "fresh": True, "started": True}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CHAINSTOX daily background refresh")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--status", action="store_true", help="print the refresh status as JSON")
    group.add_argument("--start", action="store_true", help="start today's refresh in the background if needed")
    parser.add_argument("--scheduled", action="store_true", help="with --start: the after-close run, which repeats a refresh made earlier today")
    group.add_argument("--run", action="store_true", help="run the refresh in this process")
    args = parser.parse_args(argv)
    if args.status:
        print(json.dumps(current_status()))
    elif args.start:
        print(json.dumps(start(scheduled=args.scheduled)))
    else:
        began = time.time()
        try:
            status = run(digest=send_telegram_digest)
            print(f"done in {time.time() - began:.0f}s; errors: {status['errors']}")
        except Exception:  # noqa: BLE001
            failed = {**read_status(), "state": "FAILED", "error": traceback.format_exc(limit=3), "finished_at": _now()}
            _write(STATUS, failed)
            raise
    return 0


if __name__ == "__main__":
    sys.exit(main())
