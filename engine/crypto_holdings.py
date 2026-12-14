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
# Only the balance-sheet line items. The plain ``CryptoAssetFairValue`` concept is also used for disclosures of
# assets the company does NOT own (Robinhood tags $37.9B of customer crypto held in custody with it), so it is never
# read as holdings.
BALANCE_SHEET_VALUE_CONCEPTS = ("CryptoAssetFairValueCurrent", "CryptoAssetFairValueNoncurrent")
# A machine-read coin count is cross-checked against the balance-sheet value of the same date; outside this band one
# of the two is wrong (CleanSpark tagged a 1,719 BTC collateral receivable as 1,719,000 units) and nothing is shown.
UNITS_VS_BALANCE_SHEET_BAND = (1 / 3, 3.0)
CASH_CONCEPTS = ("CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents")
DEBT_TOTAL_CONCEPTS = (
    "LongTermDebtAndFinanceLeaseObligations",
    "LongTermDebtAndCapitalLeaseObligations",
    "DebtAndFinanceLeaseObligations",
    "DebtLongtermAndShorttermCombinedAmount",
    "LongTermDebt",
)
DEBT_CURRENT_CONCEPTS = ("LongTermDebtAndFinanceLeaseObligationsCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "DebtCurrent",
                         "LongTermDebtCurrent", "NotesPayableCurrent", "ConvertibleNotesPayableCurrent", "LoansPayableCurrent")
DEBT_NONCURRENT_CONCEPTS = ("LongTermDebtAndFinanceLeaseObligationsNoncurrent", "LongTermDebtAndCapitalLeaseObligationsNoncurrent",
                            "LongTermDebtNoncurrent", "LongTermNotesPayable", "ConvertibleNotesPayableNoncurrent", "LongTermLoansPayable")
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


def _at(facts: dict, concept: str, end: str, unit: str = "USD") -> dict | None:
    """The most recently filed 10-K/10-Q value of ``concept`` for the balance-sheet date ``end``."""
    rows = [r for r in _rows(facts, concept, unit) if str(r["end"]) == str(end) and r.get("form") in BALANCE_FORMS]
    return max(rows, key=lambda r: (str(r.get("filed", "")), str(r.get("accn", "")))) if rows else None


def _first_at(facts: dict, concepts: tuple[str, ...], end: str) -> dict | None:
    for concept in concepts:
        row = _at(facts, concept, end)
        if row is not None:
            return row
    return None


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
    if lowered in {"bitcoin", "bitcoins", "btc"}:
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
    return bool(xbrl_holdings(facts)) or balance_sheet_value(facts) is not None


def balance_sheet_value(facts: dict, end: str | None = None) -> dict | None:
    """Crypto on the balance sheet at ``end`` (default: the latest date either line is reported): the current plus the
    noncurrent line of that date. The same number tagged as both lines (Bit Digital) is one line, not two."""
    if end is None:
        dates = [str(r["end"]) for c in BALANCE_SHEET_VALUE_CONCEPTS for r in _rows(facts, c, "USD") if r.get("form") in BALANCE_FORMS]
        if not dates:
            return None
        end = max(dates)
    lines = [row for row in (_at(facts, c, end) for c in BALANCE_SHEET_VALUE_CONCEPTS) if row is not None]
    if len(lines) == 2 and float(lines[0]["val"]) == float(lines[1]["val"]):
        lines = [max(lines, key=lambda r: str(r.get("filed", "")))]
    value = sum(float(r["val"]) for r in lines)
    if not lines or value <= 0:
        return None
    newest = max(lines, key=lambda r: str(r.get("filed", "")))
    return {**newest, "val": value, "end": end, "concept": " + ".join(r["concept"] for r in lines)}


def resolve_holdings(facts: dict | None, evidence: list[dict] | None, prices: dict[str, dict] | None) -> tuple[list[dict], dict | None]:
    """Which disclosure prices the section: ``(coin counts, None)`` or ``([], balance-sheet value row)``, or
    ``([], None)`` when the filings cannot be reconciled.

    A balance-sheet value newer than any coin count supersedes the counts (Bit Digital's 2022 BTC count must not be
    repriced when its September 2026 10-Q reports the whole treasury). A machine-read count that disagrees with the
    balance sheet of its own date beyond ``UNITS_VS_BALANCE_SHEET_BAND`` is not trusted, and no figure is guessed."""
    facts = facts or {}
    holdings = merge_holdings(xbrl_holdings(facts) if facts else [], curated_holdings(evidence))
    sheet = balance_sheet_value(facts) if facts else None
    if not holdings:
        return [], sheet
    if sheet is not None and any(str(item["as_of"]) < str(sheet["end"]) for item in holdings):
        return [], sheet
    for as_of in sorted({item["as_of"] for item in holdings if item["origin"] == "sec_xbrl"}):
        same_day = balance_sheet_value(facts, as_of)
        dated = [item for item in holdings if item["as_of"] == as_of]
        quotes = [(prices or {}).get(item["asset"]) or {} for item in dated]
        if same_day is None or not all(_num(q.get("value")) and q["value"] > 0 for q in quotes):
            continue
        priced = sum(item["units"] * float(q["value"]) for item, q in zip(dated, quotes))
        low, high = UNITS_VS_BALANCE_SHEET_BAND
        if not low <= priced / float(same_day["val"]) <= high:
            log.warning("crypto holdings: coin count (%s) disagrees with the %s balance sheet; not shown", as_of, as_of)
            return [], None
    return holdings, None


# ----------------------------------------------------------------------------------------------
# Balance sheet context
# ----------------------------------------------------------------------------------------------

def _cash(facts: dict) -> dict | None:
    row = _latest_across(facts, CASH_CONCEPTS)
    if row is None:
        return None
    return _fact(float(row["val"]), row["end"], _source_label(row), _filing_url(facts, row), concept=row["concept"])


def _debt(facts: dict, balance_date: str | None = None) -> dict | None:
    """Debt on the balance-sheet date only: a reported total, else the current plus the noncurrent line. A total from
    an older period is never subtracted from today's holdings (Nakamoto: a March 2025 $64,370 instead of $104.9M of
    current notes). When only one of the two lines is reported, the result says which part it covers."""
    if balance_date is None:
        latest = [r for r in (_latest_across(facts, group) for group in (DEBT_TOTAL_CONCEPTS, DEBT_CURRENT_CONCEPTS, DEBT_NONCURRENT_CONCEPTS)) if r]
        if not latest:
            return None
        balance_date = max(str(r["end"]) for r in latest)
    total = _first_at(facts, DEBT_TOTAL_CONCEPTS, balance_date)
    current = _first_at(facts, DEBT_CURRENT_CONCEPTS, balance_date)
    noncurrent = _first_at(facts, DEBT_NONCURRENT_CONCEPTS, balance_date)
    if current is not None and noncurrent is not None:
        value = float(current["val"]) + float(noncurrent["val"])
        if total is None or value >= float(total["val"]):
            return _fact(value, balance_date, _source_label(noncurrent), _filing_url(facts, noncurrent),
                         concept=f"{current['concept']} + {noncurrent['concept']}", coverage="current and noncurrent")
    if total is not None:
        return _fact(float(total["val"]), balance_date, _source_label(total), _filing_url(facts, total), concept=total["concept"], coverage="total")
    part = current or noncurrent
    if part is None:
        return None
    coverage = "current only" if part is current else "noncurrent only"
    return _fact(float(part["val"]), balance_date, _source_label(part), _filing_url(facts, part), concept=part["concept"], coverage=coverage)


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
    holdings, fair_value_row = resolve_holdings(facts, evidence, prices)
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
    balance_date = (cash or {}).get("as_of") or (fair_value_row or {}).get("end")
    debt = _debt(facts, balance_date) if facts else None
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
        if debt is not None and debt.get("coverage") == "current only":
            left_out.append("noncurrent debt")
        elif debt is not None and debt.get("coverage") == "noncurrent only":
            left_out.append("current debt")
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
        wanted &= set(COIN_SYMBOLS)
        for asset in sorted(wanted):
            quote = _latest_close(fetch_yahoo_history(COIN_SYMBOLS[asset], period="1mo"), COIN_SYMBOLS[asset])
            if quote:
                prices[asset] = quote
        share_price = _latest_close(fetch_yahoo_history(symbol, period="1mo"), symbol)
        return build_crypto_holdings(symbol, facts, evidence, prices, share_price, today=today)
    except Exception:
        log.exception("crypto holdings failed for %s; section omitted", ticker)
        return None
