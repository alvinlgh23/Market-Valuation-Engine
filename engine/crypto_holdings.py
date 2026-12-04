"""Crypto on the balance sheet: dated holdings, coin value and per-share arithmetic.

Every number carries its own date and source. Nothing is combined into a score, a signal or a
recommendation. Holdings are only ever read from SEC company facts (``sec_xbrl``) or from curated
issuer 8-K entries in ``data/operational_evidence.json``; a number that was not read from one of
those is never produced.

``build_crypto_holdings`` is a pure function. ``collect_crypto_holdings`` gathers its inputs.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
from typing import Any

STALE_AFTER_DAYS = 120
TREASURY_SHARE = 0.5

NOT_COUNTED = [
    "staking income",
    "future purchases",
    "the operating business",
    "tax",
]

UNITS_CONCEPT = "CryptoAssetNumberOfUnits"
FAIR_VALUE_CONCEPT = "CryptoAssetFairValue"
CASH_CONCEPTS = ("CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents")
DEBT_TOTAL_CONCEPTS = (
    "LongTermDebtAndFinanceLeaseObligations",
    "LongTermDebtAndCapitalLeaseObligations",
    "DebtAndFinanceLeaseObligations",
    "DebtLongtermAndShorttermCombinedAmount",
    "LongTermDebt",
)
DEBT_CURRENT_CONCEPTS = ("LongTermDebtAndFinanceLeaseObligationsCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "DebtCurrent", "LongTermDebtCurrent")
DEBT_NONCURRENT_CONCEPTS = ("LongTermDebtAndFinanceLeaseObligationsNoncurrent", "LongTermDebtAndCapitalLeaseObligationsNoncurrent", "LongTermDebtNoncurrent")
PREFERRED_CONCEPTS = ("TemporaryEquityLiquidationPreference", "PreferredStockLiquidationPreferenceValue")
PREFERRED_SHARES_CONCEPT = "PreferredStockSharesOutstanding"
SHARE_CONCEPTS = ("CommonStockSharesOutstanding",)
# Basic first: diluted counts convertible notes as shares, and those notes are already subtracted as debt.
WEIGHTED_SHARE_CONCEPTS = ("WeightedAverageNumberOfSharesOutstandingBasic", "WeightedAverageNumberOfDilutedSharesOutstanding")
BALANCE_FORMS = ("10-K", "10-Q")
ASSET_BY_METRIC = {"btc_held": "BTC", "eth_held": "ETH"}
COIN_SYMBOLS = {"BTC": "BTC-USD", "ETH": "ETH-USD"}

log = logging.getLogger(__name__)


def _num(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")


def _fact(value: Any, as_of: str | None, source: str | None, url: str | None = None, **extra: Any) -> dict:
    return {"value": value, "as_of": as_of, "source": source, "source_url": url, **extra}


# ----------------------------------------------------------------------------------------------
# Reading SEC company facts
# ----------------------------------------------------------------------------------------------

def _filing_url(facts: dict, row: dict) -> str | None:
    cik, accn = facts.get("cik"), row.get("accn")
    if cik is None or not accn:
        return None
    try:
        cik_number = int(cik)
    except (TypeError, ValueError):
        return None
    return f"https://www.sec.gov/Archives/edgar/data/{cik_number}/{str(accn).replace('-', '')}/{accn}-index.htm"


def _source_label(row: dict) -> str:
    end = row.get("end")
    return f"SEC {row.get('form', 'filing')} filed {row.get('filed', 'date unknown')} (period ending {end})"


def _rows(facts: dict, concept: str, unit: str | None = None, taxonomy: str = "us-gaap", *, instant: bool = True) -> list[dict]:
    units = ((facts.get("facts") or {}).get(taxonomy) or {}).get(concept, {}).get("units", {})
    out = []
    for name, rows in units.items():
        if unit is not None and name != unit:
            continue
        for row in rows:
            if not _num(row.get("val")) or not row.get("end"):
                continue
            if instant and row.get("start"):
                continue
            out.append({**row, "concept": concept, "unit": name})
    return out


def _latest(rows: list[dict], forms: tuple[str, ...] | None = BALANCE_FORMS) -> dict | None:
    rows = [r for r in rows if forms is None or r.get("form") in forms]
    if not rows:
        return None
    return max(rows, key=lambda r: (str(r["end"]), str(r.get("filed", "")), str(r.get("accn", ""))))


def _latest_across(facts: dict, concepts: tuple[str, ...], unit: str = "USD") -> dict | None:
    """Latest period end across the concepts; earlier concepts win a tie. Concepts are never mixed in one row."""
    best = None
    for priority, concept in enumerate(concepts):
        row = _latest(_rows(facts, concept, unit))
        if row is None:
            continue
        if best is None or str(row["end"]) > str(best["end"]):
            best = row
    return best


def _unit_asset(unit_name: str) -> str | None:
    lowered = unit_name.lower()
    if lowered in {"bitcoin", "btc"}:
        return "BTC"
    if lowered in {"ether", "ethereum", "eth"}:
        return "ETH"
    return None


def xbrl_holdings(facts: dict) -> list[dict]:
    """Latest unit-count fact per coin from the SEC ``CryptoAssetNumberOfUnits`` concept."""
    by_asset: dict[str, dict] = {}
    for row in _rows(facts, UNITS_CONCEPT):
        asset = _unit_asset(row["unit"])
        if asset is None or row.get("form") not in BALANCE_FORMS or row["val"] <= 0:
            continue
        key = (str(row["end"]), str(row.get("filed", "")), str(row.get("accn", "")))
        if asset not in by_asset or key > (str(by_asset[asset]["end"]), str(by_asset[asset].get("filed", "")), str(by_asset[asset].get("accn", ""))):
            by_asset[asset] = row
    return [
        {
            "asset": asset, "units": float(row["val"]), "as_of": row["end"], "published": row.get("filed"),
            "source_title": f"{row.get('form')} filed {row.get('filed')} (SEC company facts, {UNITS_CONCEPT})",
            "source_url": _filing_url(facts, row), "verification_status": "MACHINE_EXTRACTED",
            "extraction_method": "sec_xbrl", "origin": "sec_xbrl",
        }
        for asset, row in sorted(by_asset.items())
    ]


def curated_holdings(evidence: list[dict] | None) -> list[dict]:
    """Newest curated entry per coin (``btc_held`` / ``eth_held``)."""
    by_asset: dict[str, dict] = {}
    for item in evidence or []:
        asset = ASSET_BY_METRIC.get(str(item.get("metric")))
        if asset is None or not _num(item.get("value")) or item["value"] <= 0 or not item.get("observation_date"):
            continue
        if asset not in by_asset or str(item["observation_date"]) > str(by_asset[asset]["observation_date"]):
            by_asset[asset] = item
    return [
        {
            "asset": asset, "units": float(item["value"]), "as_of": item["observation_date"], "published": item.get("publication_date"),
            "source_title": item.get("source_title"), "source_url": item.get("source_url"),
            "verification_status": item.get("verification_status"), "extraction_method": item.get("extraction_method"),
            "origin": "curated",
        }
        for asset, item in sorted(by_asset.items())
    ]


def merge_holdings(from_xbrl: list[dict], from_curated: list[dict]) -> list[dict]:
    """The newest observation date wins per coin; on a tie the filing text (curated) is kept."""
    merged: dict[str, dict] = {item["asset"]: item for item in from_xbrl}
    for item in from_curated:
        current = merged.get(item["asset"])
        if current is None or str(item["as_of"]) >= str(current["as_of"]):
            merged[item["asset"]] = item
    return [merged[asset] for asset in sorted(merged)]


def has_crypto_evidence(facts: dict | None, evidence: list[dict] | None) -> bool:
    if curated_holdings(evidence):
        return True
    if not facts:
        return False
    return bool(xbrl_holdings(facts)) or _fair_value_row(facts) is not None


def _fair_value_row(facts: dict) -> dict | None:
    row = _latest(_rows(facts, FAIR_VALUE_CONCEPT, "USD"))
    return row if row is not None and row["val"] > 0 else None


# ----------------------------------------------------------------------------------------------
# Balance sheet context
# ----------------------------------------------------------------------------------------------

def _cash(facts: dict) -> dict | None:
    row = _latest_across(facts, CASH_CONCEPTS)
    if row is None:
        return None
    return _fact(float(row["val"]), row["end"], _source_label(row), _filing_url(facts, row), concept=row["concept"])


def _debt(facts: dict) -> dict | None:
    total = _latest_across(facts, DEBT_TOTAL_CONCEPTS)
    current = _latest_across(facts, DEBT_CURRENT_CONCEPTS)
    noncurrent = _latest_across(facts, DEBT_NONCURRENT_CONCEPTS)
    aligned = current is not None and noncurrent is not None and current["end"] == noncurrent["end"]
    if aligned and (total is None or str(current["end"]) > str(total["end"])):
        value = float(current["val"]) + float(noncurrent["val"])
        return _fact(value, current["end"], _source_label(noncurrent), _filing_url(facts, noncurrent),
                     concept=f"{current['concept']} + {noncurrent['concept']}")
    if total is not None:
        return _fact(float(total["val"]), total["end"], _source_label(total), _filing_url(facts, total), concept=total["concept"])
    return None


def _preferred(facts: dict, balance_date: str | None) -> dict | None:
    """Liquidation preference from the same balance-sheet date as cash; zero only if no preferred shares are outstanding then."""
    if balance_date is None:
        return None
    row = _latest_across(facts, PREFERRED_CONCEPTS)
    if row is not None and row["end"] == balance_date:
        return _fact(float(row["val"]), row["end"], _source_label(row), _filing_url(facts, row), concept=row["concept"], basis="liquidation preference")
    shares = _latest(_rows(facts, PREFERRED_SHARES_CONCEPT, "shares"))
    if shares is not None and shares["end"] == balance_date and float(shares["val"]) == 0:
        return _fact(0.0, shares["end"], _source_label(shares), _filing_url(facts, shares), concept=shares["concept"], basis="no preferred shares outstanding")
    return None


def _shares(facts: dict) -> dict | None:
    row = _latest_across(facts, SHARE_CONCEPTS, "shares")
    basis = "shares outstanding"
    for concept in WEIGHTED_SHARE_CONCEPTS if row is None else ():
        weighted = [
            r for r in _rows(facts, concept, "shares", instant=False)
            if r.get("form") in BALANCE_FORMS and r.get("start")
        ]
        if weighted:
            latest_end = max(str(r["end"]) for r in weighted)
            # Several periods end on the same date (quarter, year to date); the latest start is the shortest, newest period.
            row = max((r for r in weighted if str(r["end"]) == latest_end), key=lambda r: (str(r["start"]), str(r.get("filed", ""))))
            kind = "basic" if "Basic" in concept else "diluted"
            basis = f"weighted-average {kind} shares for {row['start']} to {row['end']}"
            break
    if row is None:
        return None
    return _fact(float(row["val"]), row["end"], _source_label(row), _filing_url(facts, row), concept=row["concept"], basis=basis)


# ----------------------------------------------------------------------------------------------
# The pure builder
# ----------------------------------------------------------------------------------------------

def _days_between(older: str, newer: dt.date) -> int | None:
    try:
        return (newer - dt.date.fromisoformat(older[:10])).days
    except ValueError:
        return None


def _ratio(numerator: float | None, denominator: float | None) -> float | None:
    if numerator is None or denominator in (None, 0):
        return None
    return numerator / denominator


def build_crypto_holdings(
    ticker: str,
    facts: dict | None,
    evidence: list[dict] | None,
    prices: dict[str, dict] | None,
    share_price: dict | None,
    *,
    today: dt.date | None = None,
) -> dict | None:
    """Return the dated crypto-on-the-balance-sheet read, or ``None`` when no holdings evidence exists.

    ``prices`` maps ``"BTC"``/``"ETH"`` to ``{"value", "date", "source"}`` (daily close).
    ``share_price`` is ``{"value", "date", "source"}``, the price the company page uses.
    """
    facts = facts or {}
    today = today or dt.date.today()
    holdings = merge_holdings(xbrl_holdings(facts) if facts else [], curated_holdings(evidence))
    fair_value_row = None if holdings else (_fair_value_row(facts) if facts else None)
    if not holdings and fair_value_row is None:
        return None

    missing: list[str] = []
    coin_price: dict[str, dict] = {}
    crypto_value: dict | None = None

    if holdings:
        parts, priced = [], []
        for item in holdings:
            quote = (prices or {}).get(item["asset"])
            if quote and _num(quote.get("value")) and quote["value"] > 0:
                coin_price[item["asset"]] = _fact(float(quote["value"]), quote.get("date"), quote.get("source"), quote.get("source_url"))
                parts.append(item["units"] * float(quote["value"]))
                priced.append(item["asset"])
            else:
                missing.append(f"{item['asset']} price")
        if len(priced) == len(holdings):
            as_of = min(coin_price[a]["as_of"] or "" for a in priced) or None
            crypto_value = _fact(sum(parts), as_of, "Holdings multiplied by the daily close of each coin", None, basis="holdings_x_close")
    else:
        row = fair_value_row
        crypto_value = _fact(float(row["val"]), row["end"], _source_label(row), _filing_url(facts, row), basis="reported_fair_value", concept=row["concept"])

    cash = _cash(facts) if facts else None
    debt = _debt(facts) if facts else None
    balance_date = (cash or debt or {}).get("as_of")
    preferred = _preferred(facts, balance_date) if facts else None
    shares = _shares(facts) if facts else None
    if cash is None:
        missing.append("cash")
    if debt is None:
        missing.append("debt")
    if preferred is None:
        missing.append("preferred")
    if shares is None:
        missing.append("shares outstanding")
    price = None
    if share_price and _num(share_price.get("value")) and share_price["value"] > 0:
        price = _fact(float(share_price["value"]), share_price.get("date"), share_price.get("source"), share_price.get("source_url"))
    else:
        missing.append("share price")

    market_cap = None
    if price is not None and shares is not None:
        market_cap = _fact(price["value"] * shares["value"], price["as_of"], f"Share price {price['as_of']} x {shares['basis']} ({shares['as_of']})", None)

    crypto = crypto_value["value"] if crypto_value else None
    crypto_to_market_cap = _ratio(crypto, market_cap["value"] if market_cap else None)
    price_to_crypto = _ratio(market_cap["value"] if market_cap else None, crypto)

    net_value = None
    if crypto is not None:
        net = crypto + (cash["value"] if cash else 0.0) - (debt["value"] if debt else 0.0) - (preferred["value"] if preferred else 0.0)
        left_out = [name for name, item in (("cash", cash), ("debt", debt), ("preferred", preferred)) if item is None]
        net_value = _fact(net, balance_date, "Crypto value plus cash, minus debt and preferred liquidation preference", None,
                          left_out=left_out)
    price_to_net = _ratio(market_cap["value"] if market_cap else None, net_value["value"] if net_value and net_value["value"] > 0 else None)

    per_share = {
        "crypto": _ratio(crypto, shares["value"] if shares else None),
        "net_crypto": _ratio(net_value["value"] if net_value else None, shares["value"] if shares else None),
        "price": price["value"] if price else None,
        "as_of": price["as_of"] if price else None,
        "shares_as_of": shares["as_of"] if shares else None,
    }

    newest = max((item["as_of"] for item in holdings), default=(fair_value_row or {}).get("end"))
    age = _days_between(newest, today) if newest else None
    stale = age is not None and age > STALE_AFTER_DAYS

    return {
        "ticker": ticker.upper(),
        "as_of_date": today.isoformat(),
        "holdings": holdings,
        "holdings_basis": "units" if holdings else "reported_fair_value",
        "holdings_newest_as_of": newest,
        "holdings_age_days": age,
        "coin_price": coin_price,
        "crypto_value": crypto_value,
        "market_cap": market_cap,
        "shares": shares,
        "crypto_to_market_cap": crypto_to_market_cap,
        "cash": cash,
        "debt": debt,
        "preferred": preferred,
        "net_crypto_value": net_value,
        "price_to_crypto": price_to_crypto,
        "price_to_net_crypto": price_to_net,
        "per_share": per_share,
        "treasury_type": crypto_to_market_cap is not None and crypto_to_market_cap >= TREASURY_SHARE,
        "stale": stale,
        "not_counted": list(NOT_COUNTED),
        "missing": missing,
    }


# ----------------------------------------------------------------------------------------------
# Collector
# ----------------------------------------------------------------------------------------------

def _latest_close(history: Any, label: str) -> dict | None:
    observations = getattr(history, "observations", None) or []
    if not observations:
        return None
    last = observations[-1]
    return {"value": last.value, "date": last.date, "source": f"{label} daily close {last.date} (Yahoo Finance)"}


def collect_crypto_holdings(ticker: str, *, today: dt.date | None = None) -> dict | None:
    """Gather inputs for ``build_crypto_holdings``. Returns ``None`` (never raises) when there is nothing to show."""
    if os.environ.get("CHAINSTOX_CRYPTO_HOLDINGS", "1") == "0":
        return None
    try:
        symbol = ticker.strip().upper()
        from dataclasses import asdict

        from data_sources import sec_company
        from data_sources.operational_evidence import load_operational_evidence

        try:
            evidence = [asdict(item) for item in load_operational_evidence(symbol)]
        except Exception:  # curated registry unreadable: the SEC path can still work
            log.exception("crypto holdings: curated evidence unavailable for %s", symbol)
            evidence = []
        facts = None
        try:
            record = sec_company._company_record(symbol)
            cik_key = f"CIK{int(record['cik_str']):010d}"
            facts = sec_company._fetch(
                f"https://data.sec.gov/api/xbrl/companyfacts/{cik_key}.json", sec_company.CACHE_DIR / f"{cik_key}-facts.json"
            )
        except Exception:
            log.warning("crypto holdings: SEC company facts unavailable for %s", symbol)
        if not has_crypto_evidence(facts, evidence):
            return None

        from data_sources.market_history import fetch_yahoo_history

        prices: dict[str, dict] = {}
        wanted = {item["asset"] for item in merge_holdings(xbrl_holdings(facts) if facts else [], curated_holdings(evidence))}
        for asset in sorted(wanted):
            quote = _latest_close(fetch_yahoo_history(COIN_SYMBOLS[asset], period="1mo"), COIN_SYMBOLS[asset])
            if quote:
                prices[asset] = quote
        share_price = _latest_close(fetch_yahoo_history(symbol, period="1mo"), symbol)
        return build_crypto_holdings(symbol, facts, evidence, prices, share_price, today=today)
    except Exception:
        log.exception("crypto holdings failed for %s; section omitted", ticker)
        return None
