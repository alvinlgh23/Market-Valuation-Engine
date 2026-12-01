"""Company judgment card (checklist P4).

One card per company that joins the macro environment, sector money flow, valuation and
crowding, read on three horizons. The card never prints buy/sell and never adds the axes
into one score: a total would mix back in the noise the separate axes filter out.

Axes (each: state, direction of change, confidence, up to two dated evidence lines,
missing inputs, and the independent information families it rests on)
    macro         environment factors the archetype is exposed to (exposure_map); downgraded
                  exposures are ignored; yen carry acts as a switch, not a vote
    flow          the company's sector ETF: 3M relative strength percentile in its own
                  history, held for >= 6 of the last 10 observations, and the company's 3M
                  return against that ETF
    valuation     what the price implies (reverse DCF) against observed and consensus growth;
                  the fair-value range is secondary
    crowding      existing heat / chase-risk engine
    expectations  consensus EPS trend and revision counts (Yahoo)
    fundamentals  company economics financial translation (revenue, margin, capital, FCF)

Horizons
    tactical  (1-3 months): risk regime, flow, crowding
    cyclical  (6-12 months): macro, expectations, fundamentals
    structural (3-5 years): valuation

Usage
    python company_verdict.py NVDA [MSFT ...] [--json] [--home-currency SGD]
    python company_verdict.py --watchlist            (data/watchlist.json)
    python model.py verdict NVDA
"""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import io
import json
import math
import os
import re
import sys
from pathlib import Path
from typing import Any

from signal_history import SignalStore, observation

ROOT = Path(__file__).resolve().parents[1]
# CHAINSTOX_WATCHLIST: the owner's list in its own mounted folder on a server (frontend/lib/stored.ts reads the same).
WATCHLIST_PATH = Path(os.environ.get("CHAINSTOX_WATCHLIST", "").strip() or ROOT / "data" / "watchlist.json")
ATTRIBUTION_CACHE = ROOT / ".cache" / "attribution"   # one file per company, refreshed daily (checklist 10.3)
VERDICT_CACHE = ROOT / ".cache" / "verdicts"          # latest full judgment card per company for instant UI preview
FAMILIES = ("price", "fundamentals", "macro_data", "valuation")
YAHOO_SECTOR_ETF = {
    "technology": "XLK", "healthcare": "XLV", "financial services": "XLF", "consumer cyclical": "XLY", "consumer defensive": "XLP",
    "energy": "XLE", "industrials": "XLI", "basic materials": "XLB", "real estate": "XLRE", "utilities": "XLU", "communication services": "XLC",
}


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(float(value)) else None


def _pct(value: float | None, digits: int = 1) -> str:
    return "n/a" if value is None else f"{value * 100:+.{digits}f}%"


def _versus(p: float, noun: str, period: str) -> str:
    """A place in history in plain words, not a percentile (owner request 2026-11-24)."""
    n = round(p * 100)
    return f"higher than {n} of every 100 {noun} {period}" if n >= 50 else f"lower than {100 - n} of every 100 {noun} {period}"


def _size(value: float | None, digits: int = 1) -> str:
    """Unsigned magnitude, for sentences that already say lead/lag or up/down."""
    return "n/a" if value is None else f"{abs(value) * 100:.{digits}f}%"


def axis(state: str, *, direction: str | None = None, confidence: str = "LOW", evidence: list[str] | None = None,
         missing: list[str] | None = None, families: list[str] | None = None, detail: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"state": state, "direction": direction, "confidence": confidence, "evidence": (evidence or [])[:2],
            "missing": missing or [], "families": sorted(set(families or [])), "detail": detail or {}}


# ---- sector mapping ------------------------------------------------------------------------
def sector_etf_for(ticker: str, yahoo_sector: str | None, yahoo_industry: str | None = None) -> tuple[str | None, str]:
    """Owner-approved 2026-12-01 (rotation reading): first the stored business group (business_groups.py); otherwise the
    narrowest benchmark first. A name on an industry or theme
    list (SMH, IGV, CIBR ...) reads against that list before a broad sector ETF such as XLK; then Yahoo's software
    industries read against IGV; then the GICS sector; then Yahoo's sector."""
    import Valuation_model as vm
    import business_groups
    symbol = ticker.upper()
    # Mock v2 (owner-approved 2026-12-01): a company grouped by its business description reads against its group's ETF.
    grouping = business_groups.group_for(symbol)
    if grouping and grouping.get("state") in ("GROUPED", "OVERRIDE") and grouping.get("etf"):
        how = (f"corrected by hand: {grouping.get('reason')}" if grouping["state"] == "OVERRIDE"
               else f"similarity {grouping.get('similarity'):.3f}, {grouping.get('gap'):.3f} ahead of the next group")
        return grouping["etf"], f"business group '{grouping.get('name')}' from its description ({how})"
    listed = [etf for etf, members in vm.SECTOR_CANDIDATES.items() if symbol in members and etf != symbol]
    if listed:
        narrow = [etf for etf in listed if vm.TIER_OF.get(etf) != "GICS_SECTOR"]
        return (narrow or listed)[0], "listed constituent in the sector engine's candidate list"
    industry = str(yahoo_industry or "").strip()
    if industry.lower() in SOFTWARE_INDUSTRIES:
        return "IGV", f"Yahoo industry '{industry}' (software reads against the software ETF)"
    # Checklist 18.18: S&P 500 members use their official GICS sector before Yahoo's own label.
    gics = gics_sector(ticker)
    if gics in GICS_SECTOR_ETF:
        return GICS_SECTOR_ETF[gics], f"GICS sector '{gics}' (S&P 500 membership list)"
    etf = YAHOO_SECTOR_ETF.get(str(yahoo_sector or "").strip().lower())
    return (etf, f"proxy from Yahoo sector '{yahoo_sector}'") if etf else (None, "no sector mapping")


SOFTWARE_INDUSTRIES = {"software - application", "software - infrastructure"}


def stored_industry(ticker: str) -> str | None:
    """Yahoo industry from the stored company-economics profile, for callers that have no fresh Yahoo data."""
    try:
        profile = json.loads((ROOT / ".cache" / "company_economics" / f"{ticker.upper()}.json").read_text())
    except (OSError, json.JSONDecodeError):
        return None
    return ((profile.get("company_economics") or {}).get("company") or {}).get("industry") or (profile.get("normalized_snapshot") or {}).get("industry")


GICS_SECTOR_ETF = {"Information Technology": "XLK", "Financials": "XLF", "Health Care": "XLV", "Consumer Discretionary": "XLY",
                   "Consumer Staples": "XLP", "Energy": "XLE", "Industrials": "XLI", "Materials": "XLB", "Utilities": "XLU",
                   "Real Estate": "XLRE", "Communication Services": "XLC"}


def gics_sector(ticker: str) -> str | None:
    """GICS sector from the cached S&P 500 membership list (market_earnings); None outside the index."""
    try:
        members = json.loads((ROOT / ".cache" / "market_earnings" / "members.json").read_text())
    except (OSError, json.JSONDecodeError):
        return None
    wanted = ticker.upper().replace("-", ".")
    return next((item.get("sector") for item in members if str(item.get("symbol", "")).upper() == wanted), None)


# ---- axes ----------------------------------------------------------------------------------
def macro_axis(archetype: str, environment: dict[str, Any], sector_etf: str | None = None) -> dict[str, Any]:
    from exposure_map import LIQUIDITY_SENSITIVE, exposures_for
    from company_economics_registry import Archetype

    factors = environment.get("factors") or {}
    # Checklist 10.5: factors whose scorecard sign was reversed (high VIX preceded *better* returns) describe
    # what already moved prices; they are shown but not counted as a forward tailwind or headwind.
    reversed_ids = {"volatility"} if "vix_score" in reversed_signals() else set()
    rows, tail, head, missing = [], 0, 0, []
    for exposure in exposures_for(archetype, sector_etf=sector_etf):
        if exposure["factor"] == "yen_carry":
            continue  # a switch, handled below
        if exposure["validation"] == "DOWNGRADED":
            continue
        factor = factors.get(exposure["factor"]) or {}
        direction = factor.get("direction")
        if direction is None:
            missing.append(f"{exposure['factor_label']} current state")
            continue
        effect = direction * exposure["direction"]
        weight = "context" if exposure["factor"] in reversed_ids else "confirmed" if exposure["validation"] == "CONFIRMED" else "unconfirmed"
        rows.append({"factor": exposure["factor"], "label": exposure["factor_label"], "factor_state": factor.get("state"),
                     "effect": effect, "validation": exposure["validation"], "mechanism": exposure["mechanism"], "weight": weight})
        if weight == "confirmed":
            tail += effect > 0
            head += effect < 0
    confirmed = [row for row in rows if row["weight"] == "confirmed"]
    unconfirmed = [row for row in rows if row["weight"] == "unconfirmed"]
    if not confirmed:
        state, confidence = "No confirmed exposure has a current reading", "LOW"
    elif tail > head:
        state, confidence = "Tailwind", "MODERATE" if tail - head >= 2 else "LOW"
    elif head > tail:
        state, confidence = "Headwind", "MODERATE" if head - tail >= 2 else "LOW"
    else:
        state, confidence = "Mixed", "LOW"
    carry = (factors.get("yen_carry") or {}).get("readings", {}).get("carry_state")
    switch = None
    try:
        sensitive = Archetype(archetype) in LIQUIDITY_SENSITIVE
    except ValueError:
        sensitive = False
    if carry == "UNWIND_RISK" and sensitive:
        switch = "Yen-carry unwind risk is on and this business is liquidity-sensitive."
    evidence = [f"{row['label']}: {row['factor_state']} → {'tailwind' if row['effect'] > 0 else 'headwind' if row['effect'] < 0 else 'neutral'} ({row['validation'].lower()})"
                for row in sorted(confirmed, key=lambda item: -abs(item["effect"]))]
    if not confirmed and unconfirmed:
        names = ", ".join(row["label"].lower() for row in unconfirmed)
        evidence.append(f"Hypothesised links ({names}) are split out of historical price moves above, but did not hold consistently enough over five years to count as a forward tailwind or headwind.")
    context_note = [f"{row['label']}: {row['factor_state']}. Moves prices at the time, but high readings preceded better, not worse, returns in the scorecard, so it is not counted as a headwind."
                    for row in rows if row["weight"] == "context"]
    if switch:
        evidence.insert(0, switch)
    return axis(state, confidence=confidence, evidence=evidence, missing=missing, families=["macro_data", "price"],
                detail={"exposures": rows, "confirmed_tailwinds": tail, "confirmed_headwinds": head, "carry_switch": switch, "context_only": context_note})


def reversed_signals() -> set[str]:
    """Signals whose forward sign was the opposite of the hypothesis in the scorecard (checklist 6.1)."""
    path = ROOT / "data" / "signal_validation.json"
    try:
        return set(json.loads(path.read_text()).get("reversed", []))
    except (OSError, json.JSONDecodeError):
        return set()


def card_removals() -> set[str]:
    """Signals the scorecard found to carry no information (checklist 6.2); empty if it has not been run."""
    path = ROOT / "data" / "signal_validation.json"
    try:
        return set(json.loads(path.read_text()).get("card_removals", []))
    except (OSError, json.JSONDecodeError):
        return set()


FLOW_BASIS = (("rel_1m", "1M"), ("rel_3m", "3M"), ("rel_6m", "6M"))


def flow_axis(ticker: str, etf: str | None, mapping_note: str, store: SignalStore, company_vs_sector_3m: float | None,
              sector_flow: dict[str, Any] | None = None, removed: set[str] | None = None) -> dict[str, Any]:
    if not etf:
        return axis("No sector mapping", missing=["sector ETF for this company"], families=["price"])
    removed = card_removals() if removed is None else removed
    basis = next(((metric, label) for metric, label in FLOW_BASIS if metric not in removed), None)
    if basis is None:
        return axis("No informative flow signal", missing=["a relative-strength horizon that passed the scorecard"], families=["price"])
    metric, horizon = basis
    signal = f"sector.{etf}.{metric}"
    points = store.series(signal)
    if len(points) < 60:
        return axis("Insufficient sector history", missing=[f"{signal} history"], families=["price"], detail={"sector_etf": etf})
    buckets = []
    for index in range(max(0, len(points) - 10), len(points)):
        day, value = points[index]
        percentile = store.percentile(signal, value=value, as_of=day)
        buckets.append(None if percentile is None else 1 if percentile >= 0.67 else -1 if percentile <= 0.33 else 0)
    latest_day, latest = points[-1]
    percentile = store.percentile(signal, value=latest, as_of=latest_day)
    current = buckets[-1]
    held = sum(bucket == current for bucket in buckets if bucket is not None)
    names = {1: "Money flowing in", -1: "Money flowing out", 0: "Neutral"}
    state = names.get(current, "Unavailable") if held >= 6 else "Mixed (not persistent)"
    prior = store.value_observations_ago(signal, 21)
    direction = None if prior is None else "strengthening" if latest > prior[1] else "weakening" if latest < prior[1] else "unchanged"
    evidence = [f"{etf} against the S&P 500 over {({'1M': 'one month', '3M': 'three months', '6M': 'six months'}).get(horizon, horizon)}: {_pct(latest)} on {latest_day}, {_versus(percentile, 'readings', 'in its stored record')}; the same reading on {held} of the last 10 days."]
    flow = sector_flow or {}
    volume_parts = []
    if flow.get("dollar_volume_percentile") is not None:
        volume_parts.append(f"trading value {_versus(flow['dollar_volume_percentile'], 'days', 'in its record')}")
    if flow.get("updown_volume_20d") is not None:
        volume_parts.append(f"up/down volume {flow['updown_volume_20d']:.2f}")
    if flow.get("breadth_50") is not None and "breadth_50" not in removed:
        volume_parts.insert(0, f"{flow['breadth_50']:.0%} of {etf}'s top holdings above their 50-day average")
    if volume_parts:
        lag = f" (measured to {flow['as_of']})" if flow.get("as_of") and flow["as_of"] < latest_day else ""
        evidence.append(f"{etf}{lag}: " + ", ".join(volume_parts) + ".")
    elif company_vs_sector_3m is not None:
        evidence.append(f"{ticker} {'leads' if company_vs_sector_3m > 0 else 'lags'} {etf} by {_size(company_vs_sector_3m)} over three months.")
    missing = [] if volume_parts else ["sector volume"]
    if not flow.get("shares_outstanding_change"):
        missing.append("ETF share creation/redemption (history starts with the first snapshot)")
    confidence = "MODERATE" if held >= 8 else "LOW"
    if flow.get("breadth_50") is not None and "breadth_50" not in removed and current in (1, -1):
        confirms = (current == 1 and flow["breadth_50"] >= 0.5) or (current == -1 and flow["breadth_50"] < 0.5)
        if not confirms:
            confidence = "LOW"
            evidence.append("Breadth does not confirm the relative-strength reading.")
    return axis(state, direction=direction, confidence=confidence, evidence=evidence, families=["price"], missing=missing,
                detail={"sector_etf": etf, "mapping": mapping_note, "basis": metric, "relative_strength": latest, "relative_strength_as_of": latest_day, "percentile": percentile,
                        "persistence_of_10": held, "company_vs_sector_3m": company_vs_sector_3m, "relative_strength_21_obs_ago": prior,
                        "sector_flow": flow, "removed_by_scorecard": sorted(removed)})


def plain_withheld_reason(report: dict[str, Any]) -> str | None:
    """Checklist 11.5: why fair value is withheld, in words an investor can act on (the model's text stays in detail)."""
    quality = report.get("data_quality") or {}
    status, missing = quality.get("status"), quality.get("missing") or []
    if report.get("company_type") == "Financial Institution":
        return "Banks and lenders are valued on book value and return on equity, not cash flow. That model is not built yet, so no fair value is shown."
    if status == "SECURITY_UNIT_AMBIGUITY":
        return "The accounts are in a different currency from the share price (an ADR). The share-ratio and FX conversion is not built yet."
    if status == "FAILED_FCFF_RECONCILIATION" and missing:
        return f"The filings we read do not report {', '.join(missing)}, so cash flow cannot be checked. Nothing is filled in with zero."
    if status == "FAILED_FCFF_RECONCILIATION":
        return "Two independent measures of last year's cash flow disagree by more than the allowed gap, so the model will not value the company until the difference is explained."
    return None


LOWER_CONFIDENCE = {"HIGH": "MODERATE", "MODERATE": "LOW", "LOW": "LOW"}


def _range_text(low: float | None, high: float | None, fmt) -> str:
    if low is None or high is None:
        return "n/a"
    low, high = sorted((low, high))
    # Compare what is shown: 5.61x and 5.64x both read "5.6x", and "5.6x to 5.6x" reads as a typo (2026-12-01).
    return fmt(low) if fmt(low) == fmt(high) else f"{fmt(low)} to {fmt(high)}"


ROE_BAND = 0.02   # implied vs latest ROE within two points reads as "roughly matches"
QUOTE_UNIT_KEYS = {"current_market_price", "fair_value_per_share", "high_case_value", "low_case_value", "bear", "base", "bull"}


def _scale(node: Any, factor: float) -> Any:
    if isinstance(node, dict):
        return {key: (value * factor if key in QUOTE_UNIT_KEYS and isinstance(value, (int, float)) and not isinstance(value, bool) else _scale(value, factor))
                for key, value in node.items()}
    return node


def in_quote_units(report: dict[str, Any]) -> dict[str, Any]:
    """Checklist 12.3: per-share figures of a company-level (ADR) valuation, converted to the quoted share price."""
    bridge = report.get("unit_bridge") or {}
    factor = _num(bridge.get("quote_per_model_share"))
    if not factor:
        return report
    converted = dict(report)
    for key in ("company", "scenarios", "fair_value", "reverse_dcf", "cash_flow_bases"):
        if key in report:
            converted[key] = _scale(report[key], factor)
    return converted


def bank_axis(bank: dict[str, Any], price: float | None = None, observed_growth: float | None = None,
              consensus_growth: float | None = None) -> dict[str, Any]:
    """Checklist 12.2: what the price assumes about a bank's return on equity."""
    implied, latest = _num(bank.get("implied_roe")), _num(bank.get("latest_roe"))
    if implied > latest + ROE_BAND:
        state = "Price implies higher ROE than the bank earns"
    elif implied < latest - ROE_BAND:
        state = "Price implies lower ROE than the bank earns"
    else:
        state = "Price roughly matches the bank's ROE"
    evidence = [f"Price-to-book {bank['price_to_book']:.2f} with a {bank['cost_of_equity']:.1%} cost of equity (beta {bank.get('beta', 0):.2f}) implies a sustained ROE of {implied:.1%}; latest annual ROE {latest:.1%}.",
                "Banks are not valued on cash flow; single-stage justified price-to-book with 2.5% long-run growth."]
    return axis(state, confidence="LOW", evidence=evidence, families=["valuation", "fundamentals"],
                detail={"bank_implied_roe": bank, "fair_value": {}, "notes": [bank.get("method")], "price": price,
                        "observed_growth": observed_growth, "consensus_next_year_growth": consensus_growth},
                missing=["regulatory capital and payout history", "ROE history (one year used)"])


def valuation_axis(report: dict[str, Any] | None, observed_growth: float | None, consensus_growth: float | None,
                   implied_erp: float | None, erp_sensitivity: dict[str, Any] | None, band: dict[str, Any] | None = None) -> dict[str, Any]:
    """Checklist 12.1: when the two cash-flow measures differ, read both and publish only what holds on both.
    12.2: banks read the ROE the price implies. 12.3: ADR figures are converted to the quoted share first."""
    bank = (report or {}).get("bank_implied_roe") or {}
    if bank.get("status") == "AVAILABLE":
        return bank_axis(bank, _num((report.get("company") or {}).get("current_market_price")), observed_growth, consensus_growth)
    if report and report.get("unit_bridge"):
        report = in_quote_units(report)
    bases = (report or {}).get("cash_flow_bases") or {}
    if not bases or (report.get("data_quality") or {}).get("status") != "CASH_FLOW_MEASURES_DIFFER":
        return _single_valuation_axis(report, observed_growth, consensus_growth, implied_erp, erp_sensitivity, band)
    alt_source = bases.get("alternate") or {}
    alternate_report = {**report, "reverse_dcf": alt_source.get("reverse_dcf") or {}, "fair_value": alt_source.get("fair_value") or {},
                        "scenarios": {name: {"fair_value_per_share": value} for name, value in (alt_source.get("scenarios") or {}).items()}}
    shown = _single_valuation_axis(report, observed_growth, consensus_growth, implied_erp, erp_sensitivity, band)
    other = _single_valuation_axis(alternate_report, observed_growth, consensus_growth, implied_erp, erp_sensitivity, band)
    gap = _num(bases.get("gap_pct"))
    rev_a, rev_b = _reverse_of(report), _reverse_of(alternate_report)
    implied = [_num(rev.get("required_5y_revenue_cagr")) if rev.get("converged") else None for rev in (rev_a, rev_b)]
    reach = [_num(rev.get("high_case_value")) for rev in (rev_a, rev_b)]
    detail = {**shown["detail"], "cash_flow_bases": {
        "gap_pct": gap, "operating_profit_base": bases.get("operating_profit_base"), "cash_flow_statement_base": bases.get("cash_flow_statement_base"),
        "readings": {"operating_profit": shown["state"], "cash_flow_statement": other["state"]},
        "implied_5y_revenue_cagr": {"operating_profit": implied[0], "cash_flow_statement": implied[1]},
        "fair_value": {"operating_profit": shown["detail"].get("fair_value"), "cash_flow_statement": other["detail"].get("fair_value")}}}
    if None not in implied:
        span = f"Price implies {_range_text(implied[0], implied[1], _pct)} five-year revenue CAGR"
    elif None not in reach and shown["state"] == other["state"] and "above what the model can reach" in shown["state"]:
        span = f"Even 50% first-year growth values the share at {_range_text(reach[0], reach[1], lambda v: f'{v:.2f}')}"
        stretches = [value for value in (shown["detail"].get("price_to_max_case"), other["detail"].get("price_to_max_case")) if value is not None]
        if stretches:
            detail["price_to_max_case"] = min(stretches)      # the more generous base: the smaller stretch
            span = f"The price is {_range_text(min(stretches), max(stretches), lambda v: f'{v:.1f}x')} what even 50% first-year growth justifies"
    else:
        span = None
    measures = f"the two measures of last year's free cash flow differ by {gap:.0%}" if gap is not None else "the two measures of last year's free cash flow differ"
    if shown["state"] == other["state"] and shown["state"] != "Fair value withheld":
        evidence = [f"{span} on the two cash-flow bases; {reference_text(observed_growth, consensus_growth, band)}." if span else shown["evidence"][0] if shown["evidence"] else "",
                    f"The reading holds on both bases, though {measures}."]
        return axis(shown["state"], direction=shown["direction"], confidence=LOWER_CONFIDENCE.get(shown["confidence"], "LOW"),
                    evidence=[item for item in evidence if item], missing=shown["missing"], families=shown["families"], detail=detail)
    detail["fair_value"] = {}
    evidence = [f"{span} depending on the base; {reference_text(observed_growth, consensus_growth, band)}." if span
                else f"Operating-profit base: {shown['state']}; cash-flow-statement base: {other['state']}."]
    return axis("Depends on which cash-flow measure", confidence="LOW", evidence=evidence, families=["valuation"], detail=detail,
                missing=[f"No single fair value: {measures}, and the answer changes with the measure "
                         f"({shown['state'].lower()} on the operating-profit base, {other['state'].lower()} on the cash-flow-statement base)."])


def _reverse_of(report: dict[str, Any]) -> dict[str, Any]:
    """The reverse DCF the card reads: the phased headline's when it has one (checklist 7.6), else the five-year one."""
    headline = report.get("fair_value") or {}
    return (headline.get("reverse_dcf") if headline.get("fair_value") else None) or report.get("reverse_dcf") or {}


# Checklist 15.6 (owner-approved 2026-11-24): the five-year growth the price assumes is compared with
# two references of similar length, analysts' two-year yearly growth and the last three years' actual
# yearly growth, instead of one year of forecasts. More than 5 points above both: priced high; more than
# 5 points below both: priced low; otherwise it roughly matches.
BAND_MARGIN = 0.05


# Checklist 20.3 (owner-approved 2026-11-26): fast growth rarely lasts five years, so each near-term
# reference is turned into a five-year figure that fades in a straight line from today's rate to the
# model's long-run growth (2.5%) by year five. The price's five-year growth is compared with those.
FADE_TO = 0.025
FADE_YEARS = 5


def faded_five_year(rate: float | None) -> float | None:
    if rate is None or rate <= -1:
        return None
    level = 1.0
    for year in range(FADE_YEARS):
        level *= 1 + rate + (FADE_TO - rate) * year / (FADE_YEARS - 1)
    return level ** (1 / FADE_YEARS) - 1


def growth_band_from(expectations: dict[str, Any] | None) -> dict[str, Any] | None:
    band = {"consensus_2y": _num((expectations or {}).get("revenue_cagr_2y_consensus")), "history_3y": _num((expectations or {}).get("revenue_cagr_3y_history"))}
    if not any(value is not None for value in band.values()):
        return None
    band["consensus_2y_faded"] = faded_five_year(band["consensus_2y"])
    band["history_3y_faded"] = faded_five_year(band["history_3y"])
    return band


def _references(band: dict[str, Any]) -> list[float]:
    faded = [band.get("consensus_2y_faded"), band.get("history_3y_faded")]
    if any(value is not None for value in faded):
        return [value for value in faded if value is not None]
    return [value for value in (band.get("consensus_2y"), band.get("history_3y")) if value is not None]


def band_reading(implied: float, band: dict[str, Any]) -> str:
    references = _references(band)
    if implied > max(references) + BAND_MARGIN:
        return "Price implies more growth than observed/consensus"
    if implied < min(references) - BAND_MARGIN:
        return "Price implies less growth than observed/consensus"
    return "Price roughly matches observed/consensus growth"


# Checklist 20.2: a reading should not flip on a small move. Within 3 points of a line, the previous
# reading under the same rules is kept; just above the model's ceiling, the card says it is close.
HOLD_PP = 0.03
NEAR_CEILING = 1.10
BAND_STATES = ("Price implies more growth than observed/consensus", "Price roughly matches observed/consensus growth",
               "Price implies less growth than observed/consensus")


def steady_reading(valuation: dict[str, Any], prior_label: str | None) -> dict[str, Any]:
    detail = valuation.get("detail") or {}
    stretch = _num(detail.get("price_to_max_case"))
    if valuation.get("state") == "Price implies growth above what the model can reach" and stretch is not None and stretch < NEAR_CEILING:
        return {**valuation, "evidence": (valuation.get("evidence") or [])[:1] + [f"Only just above the model's reach ({stretch:.2f}x): a small change in price or inputs can change this reading."],
                "detail": {**detail, "near_line": True}}
    implied, band = _num(detail.get("implied_5y_revenue_cagr")), detail.get("growth_band")
    if implied is None or not band or valuation.get("state") not in BAND_STATES or prior_label not in BAND_STATES or prior_label == valuation["state"]:
        return valuation
    references = _references(band)
    if not references:
        return valuation
    edges = (max(references) + BAND_MARGIN, min(references) - BAND_MARGIN)
    if min(abs(implied - edge) for edge in edges) >= HOLD_PP:
        return valuation
    return {**valuation, "state": prior_label,
            "evidence": (valuation.get("evidence") or [])[:1] + [f"Held at the previous reading: the price's growth is within {HOLD_PP * 100:.0f} points of the line, so the change is not yet clear."],
            "detail": {**detail, "near_line": True, "unheld_state": valuation["state"]}}


def reference_text(observed: float | None, consensus: float | None, band: dict[str, Any] | None) -> str:
    if band:
        parts = []
        if band.get("consensus_2y") is not None:
            parts.append(f"analysts expect {_pct(band['consensus_2y'])} a year over the next two years"
                         + (f" (about {_pct(band['consensus_2y_faded'])} a year over five if it fades as fast growth usually does)" if band.get("consensus_2y_faded") is not None else ""))
        if band.get("history_3y") is not None:
            parts.append(f"the last three years grew {_pct(band['history_3y'])} a year"
                         + (f" ({_pct(band['history_3y_faded'])} faded)" if band.get("history_3y_faded") is not None else ""))
        return " and ".join(parts)
    return f"observed {_pct(observed)}, consensus next year {_pct(consensus)}"


def _single_valuation_axis(report: dict[str, Any] | None, observed_growth: float | None, consensus_growth: float | None,
                           implied_erp: float | None, erp_sensitivity: dict[str, Any] | None, band: dict[str, Any] | None = None) -> dict[str, Any]:
    if not report:
        return axis("Valuation unavailable", missing=["valuation report"], families=["valuation"])
    price = _num((report.get("company") or {}).get("current_market_price"))
    headline = report.get("fair_value") or {}
    if headline.get("fair_value"):
        # Checklist 7.6 (owner decision): the ten-year model is phased in above the type's growth cap.
        reverse = _reverse_of(report)
        fair = {name: _num(headline["fair_value"].get(name)) for name in ("bear", "base", "bull")}
    else:
        reverse = report.get("reverse_dcf") or {}
        scenarios = report.get("scenarios") or {}
        fair = {name: _num((scenarios.get(name) or {}).get("fair_value_per_share")) for name in ("bear", "base", "bull")}
    rates = report.get("discount_rate") or {}
    weight = _num(headline.get("extended_weight"))
    if headline.get("method") == "PHASED" and weight is not None:
        notes = [f"Blends the five-year ({1 - weight:.0%}) and ten-year ({weight:.0%}) models: observed growth {_pct(headline.get('observed_growth'))} is above the {_pct(headline.get('type_cap'))} cap; full ten-year weight at cap + {_pct(headline.get('phase_in_band'))}."]
    elif report.get("company_type") == "Cyclical Company" or "Cyclical company" in str(headline.get("reason")):
        notes = ["Cyclical company: five-year model on normalized mid-cycle economics; the ten-year model is not blended in (owner decision 2026-11-22)."]
    else:
        notes = ["Five-year explicit forecast with a capped first-year growth rate and 2.5% terminal growth; growth is within the type's cap, so the ten-year model is not blended in."]
    detail = {"price": price, "fair_value": fair, "valuation_method": headline.get("method"), "ten_year_weight": weight,
              "growth_basis": headline.get("growth_basis"), "latest_quarter_yoy": ((headline.get("growth_inputs") or {}).get("latest_quarter_yoy")),
              "reverse_dcf_status": reverse.get("status"), "observed_growth": observed_growth,
              "consensus_next_year_growth": consensus_growth, "fixed_erp": _num(rates.get("equity_risk_premium")), "implied_erp": implied_erp,
              "erp_sensitivity": erp_sensitivity, "wacc": _num(rates.get("wacc")), "notes": notes}
    status = reverse.get("status")
    evidence: list[str] = []
    if reverse.get("converged"):
        implied = _num(reverse.get("required_5y_revenue_cagr"))
        detail["implied_5y_revenue_cagr"] = implied
        reference = consensus_growth if consensus_growth is not None else observed_growth
        detail["growth_band"] = band
        if implied is not None and band:
            state = band_reading(implied, band)
        elif implied is None or reference is None:
            state = "Priced growth known; no comparison growth"
        elif implied > reference + 0.05:
            state = "Price implies more growth than observed/consensus"
        elif implied < reference - 0.05:
            state = "Price implies less growth than observed/consensus"
        else:
            state = "Price roughly matches observed/consensus growth"
        evidence.append(f"The price {price} assumes sales grow {_pct(implied)} a year for five years; {reference_text(observed_growth, consensus_growth, band)}.")
        confidence = "MODERATE"
    elif status == "NO_ECONOMIC_SOLUTION":
        high, low = _num(reverse.get("high_case_value")), _num(reverse.get("low_case_value"))
        if high is not None and price is not None and high < price:
            state = "Price implies growth above what the model can reach"
            # Checklist 18.16: how far beyond, so companies above the ceiling can still be compared.
            if high > 0:
                detail["price_to_max_case"] = price / high
            stretch = f"The price is {price / high:.1f}x what even 50% first-year growth justifies ({high:.2f} vs {price:.2f})" if high > 0 else \
                f"Even 50% first-year growth values the share at {high:.2f} vs price {price:.2f}"
            evidence.append(f"{stretch}; {reference_text(observed_growth, consensus_growth, band)}.")
        elif low is not None and price is not None and low > price:
            state = "Price implies contraction beyond the model's floor"
            evidence.append(f"Even -20% first-year growth values the share at {low:.2f} vs price {price:.2f}.")
        else:
            state = "Reverse DCF has no solution"
        confidence = "LOW"
    else:
        reason = (report.get("data_quality") or {}).get("reason") or reverse.get("reason") or (report.get("final_interpretation") or {}).get("text")
        detail["model_reason"] = reason
        return axis("Fair value withheld", missing=[plain_withheld_reason(report) or reason or "valuation inputs"], families=["valuation"], detail=detail)
    if all(value is not None for value in fair.values()) and price is not None:
        evidence.append(f"Model range {fair['bear']:.2f} / {fair['base']:.2f} / {fair['bull']:.2f} (bear/base/bull) against price {price:.2f}; secondary to the priced-growth read.")
    return axis(state, confidence=confidence, evidence=evidence, families=["valuation", "fundamentals"], detail=detail,
                missing=["valuation multiple history (percentile in own history)"])


def crowding_axis(heat: dict[str, Any] | None, sector_flow: dict[str, Any] | None = None, relative: dict[str, Any] | None = None) -> dict[str, Any]:
    if not heat:
        return axis("Crowding unavailable", missing=["price and valuation heat"], families=["price"])
    import Valuation_model as vm
    label = vm.chase_risk_label(heat)
    sector_crowding = (sector_flow or {}).get("crowding")
    valuation = (relative or {}).get("valuation") or {}
    technicals = f"{_pct(heat.get('dist_200'))} from the 200-day average" + (f", RSI {heat.get('rsi'):.0f}" if heat.get("rsi") is not None else "")
    missing = ["positioning data (short interest, options, fund ownership)"]
    # Checklist 7.3 step 2: the valuation part is read against the company's own history first.
    if valuation.get("state") == "AVAILABLE":
        evidence = [f"Price-to-sales {valuation['current']:.1f}, {_versus(valuation['percentile'], 'days', 'since ' + valuation['first'][:4])}; {technicals}."]
    else:
        evidence = [f"Heat {heat.get('heat'):.0f}/100 on the absolute scale (valuation {heat.get('valuation_heat'):.0f}, momentum {heat.get('momentum_heat'):.0f}); {technicals}."]
        missing.append(f"valuation in own history ({valuation.get('reason') or valuation.get('state') or 'not computed'})")
    if sector_crowding and sector_crowding != "Unavailable":
        evidence.append(f"Sector positioning: {sector_crowding} (breadth, dollar volume and relative strength against their own history).")
    return axis(label, confidence="LOW", evidence=evidence, families=["price", "valuation"], missing=missing,
                detail={**{key: heat.get(key) for key in ("heat", "valuation_heat", "momentum_heat", "rsi", "dist_50", "dist_200", "six_month", "forward_pe", "ev_sales")},
                        "valuation_in_own_history": valuation})


def _fiscal_year_text(year_end: str | None) -> str:
    try:
        return f" (fiscal year ending {dt.date.fromisoformat(year_end):%b %Y})" if year_end else ""
    except ValueError:
        return ""


def expectations_axis(expectations: dict[str, Any] | None) -> dict[str, Any]:
    if not expectations or expectations.get("error"):
        return axis("Consensus data unavailable", missing=[(expectations or {}).get("error") or "consensus estimates"], families=["fundamentals"])
    trend = expectations.get("eps_trend_next_year") or {}
    current, ago = _num(trend.get("current")), _num(trend.get("90daysAgo"))
    change = None if current is None or not ago else current / ago - 1
    up, down = expectations.get("revisions_up_30d"), expectations.get("revisions_down_30d")
    if change is None:
        state = "Revisions unavailable"
    elif change > 0.02 and (up or 0) > (down or 0):
        state = "Estimates rising"
    elif change < -0.02 and (down or 0) > (up or 0):
        state = "Estimates falling"
    else:
        state = "Estimates stable or mixed"
    year = _fiscal_year_text(expectations.get("forward_fiscal_year_end"))
    evidence = [f"Next-year EPS estimate{year} {_pct(change)} over 90 days; last 30 days {up} up / {down} down revisions."]
    if expectations.get("revenue_growth_next_year") is not None:
        evidence.append(f"Consensus revenue growth next fiscal year{year} {_pct(expectations['revenue_growth_next_year'])} ({expectations.get('analysts_next_year')} analysts).")
    return axis(state, direction=None if change is None else "up" if change > 0 else "down", confidence="MODERATE" if change is not None else "LOW",
                evidence=evidence, families=["fundamentals"], detail=expectations)


QUARTER_STATES = {"IMPROVING": "Improving", "DETERIORATING": "Deteriorating", "MIXED": "Mixed", "NO_CHANGE": "No change"}


def fundamentals_axis(economics: dict[str, Any] | None, relative: dict[str, Any] | None = None, quarterly: dict[str, Any] | None = None) -> dict[str, Any]:
    """Checklist 15.5: the latest quarterly report decides whether the business changed; the stored
    economics profile is the fallback when the quarter cannot be read."""
    if quarterly and quarterly.get("status") == "AVAILABLE":
        shift = quarterly.get("change") or {}
        finances = quarterly.get("health") or {}
        if shift.get("state") in QUARTER_STATES:
            evidence = [quarterly["summary"]]
            if shift.get("reasons"):
                evidence.append(f"{QUARTER_STATES[shift['state']]}: {'; '.join(shift['reasons'])}.")
            if finances.get("state") == "NOT_APPLICABLE":
                evidence.append(f"Finances: {finances['reason']}")
            return axis(QUARTER_STATES[shift["state"]], confidence="MODERATE", evidence=evidence, families=["fundamentals"],
                        detail={"quarterly": quarterly, "basis": "latest quarterly report",
                                "archetype": ((economics or {}).get("classification") or {}).get("primary_archetype")})
    if not economics:
        return axis("Company economics unavailable", missing=["company economics"], families=["fundamentals"])
    translation = economics.get("financial_translation") or {}
    states = {key: (value or {}).get("state") for key, value in translation.items() if isinstance(value, dict)}
    positive = sum(state == "POSITIVE" for state in states.values())
    negative = sum(state == "NEGATIVE" for state in states.values())
    unknown = sum(state in (None, "INSUFFICIENT_EVIDENCE") for state in states.values())
    if unknown == len(states) or not states:
        state = "Trajectory not established"
    elif positive > negative:
        state = "Improving"
    elif negative > positive:
        state = "Deteriorating"
    else:
        state = "Mixed"
    growth = (economics.get("growth_sustainability") or {}).get("current_revenue_growth")
    evidence = [", ".join(f"{key.replace('_', ' ')} {str(value).lower().replace('_', ' ')}" for key, value in states.items())]
    if growth is not None:
        evidence.append(f"Current revenue growth {_pct(growth)}.")
    quality = (relative or {}).get("quality") or {}
    if quality.get("quality_percentile") is not None:
        evidence.append(f"Business quality better than {quality['quality_percentile']:.0%} of its {quality['peers']} sector peers (score {quality['metrics']['score']['value']:.0f} of 100).")
    return axis(state, confidence="MODERATE" if unknown == 0 else "LOW", evidence=evidence, families=["fundamentals"],
                missing=[f"{key.replace('_', ' ')}" for key, value in states.items() if value in (None, "INSUFFICIENT_EVIDENCE")],
                detail={"peer_quality": quality, "financial_translation": states, "current_revenue_growth": growth, "archetype": (economics.get("classification") or {}).get("primary_archetype")})


# ---- cross-axis reading ----------------------------------------------------------------------
def contradictions(axes: dict[str, dict[str, Any]], environment: dict[str, Any], exposed_factors: set[str]) -> list[str]:
    output = []
    flow, valuation, macro, crowding, expectations = (axes[key] for key in ("flow", "valuation", "macro", "crowding", "expectations"))
    gap = flow["detail"].get("company_vs_sector_3m")
    if flow["state"] == "Money flowing in" and gap is not None and gap < -0.05:
        output.append(f"Money is flowing into the sector but the company lags it by {_size(gap)} over three months.")
    if flow["state"] == "Money flowing out" and gap is not None and gap > 0.05:
        output.append(f"The company leads its sector by {_size(gap)} while money flows out of the sector.")
    if macro["state"] == "Headwind" and valuation["state"].startswith(("Price implies growth above", "Price implies more growth")):
        output.append("The macro environment is a headwind for this business while the price assumes strong growth.")
    if crowding["state"].lower().startswith(("high", "extreme", "elevated")) and flow["direction"] == "weakening":
        output.append("Positioning looks crowded while sector relative strength is weakening.")
    if expectations["state"] == "Estimates rising" and flow["state"] == "Money flowing out":
        output.append("Analysts are raising estimates while money leaves the sector.")
    for item in environment.get("contradictions") or []:
        if set(item.get("factors") or []) & exposed_factors:
            output.append(item["text"])
    return output


def next_catalysts(earnings_date: str | None, fomc: dict[str, Any] | None, today: dt.date) -> dict[str, Any]:
    """Only future dates count as next catalysts; a past earnings date is reported as last reported."""
    output: dict[str, Any] = {"earnings": None, "last_earnings": None, "fomc": (fomc or {}).get("date")}
    if earnings_date:
        try:
            day = dt.date.fromisoformat(str(earnings_date)[:10])
        except ValueError:
            day = None
        if day and day >= today:
            output["earnings"] = day.isoformat()
        elif day:
            output["last_earnings"] = day.isoformat()
    return output


def falsification(economics: dict[str, Any] | None) -> list[str]:
    return [item.get("condition") for item in (economics or {}).get("falsification_conditions") or [] if item.get("condition")][:4]


# Checklist 18.13: every recorded card carries the version of the rules that produced it. Raise this
# whenever a card rule changes, so a reading that moved because the rules moved is not shown as news.
VERDICT_RULES_VERSION = "2026-12-01"   # history: 24b GICS sectors (18.18); 24c exposures, growth rule (18.20-21); 26 faded references, steady readings (20.2-20.3) and the 25-26 Nov valuation-input changes; 27 lease-only debt counts as zero interest (PLTR); 12-01 narrowest sector benchmark first, software reads against IGV
# Mock v2: the business-group rules (model, revision, defining sentences, corrections) are part of the card's rules.
import business_groups as _business_groups   # noqa: E402
VERDICT_SOURCE = f"company_verdict@{VERDICT_RULES_VERSION}+groups:{_business_groups.stored_version()}"


def verdict_source(ticker: str) -> str:
    """Mock v3: a company still waiting for its first business grouping records ':pending', so the reading change
    when it is grouped shows as a rules change, not a company change. Grouped companies keep VERDICT_SOURCE."""
    grouping = _business_groups.group_for(ticker)
    return f"{VERDICT_SOURCE}:pending" if grouping and grouping.get("state") == "PENDING" else VERDICT_SOURCE


def change_origin(before_source: str | None, after_source: str | None) -> str:
    """COMPANY: both readings came from the same rules, so the company or its data changed.
    RULES: the rules changed between them. UNKNOWN: recorded before versions existed (21-24 Nov 2026,
    while the rules were being revised), so a rule change cannot be ruled out."""
    if not before_source or "@" not in before_source or not after_source or "@" not in after_source:
        return "UNKNOWN"
    return "COMPANY" if before_source == after_source else "RULES"


def changes_since_last(ticker: str, axes: dict[str, dict[str, Any]], store: SignalStore, today: str) -> list[dict[str, str]]:
    output = []
    for key, value in axes.items():
        prior = [row for row in store.rows(f"verdict.{ticker}.{key}") if row["observation_date"] < today and row["label"]]
        if prior and prior[-1]["label"] != value["state"]:
            output.append({"axis": key, "from": prior[-1]["label"], "to": value["state"], "since": prior[-1]["observation_date"],
                           "origin": change_origin(prior[-1].get("source"), verdict_source(ticker))})
    return output


def reading_history(ticker: str, axes: dict[str, dict[str, Any]], store: SignalStore, today: str) -> dict[str, dict[str, Any]]:
    """Owner-approved thesis-check flow (2026-11-30): for each axis, how long today's reading has held and what it was before.

    `since`: first day of the unbroken run of recorded cards that showed today's reading (today if no recorded card did).
    `since_first_record`: that run starts at the first card on record, so "since" may be older than it can show.
    `last_checked`: the most recent recorded card before today. `previous`: the last different reading, the day it was
    last shown, and whether the company or the rules changed between them (change_origin). Read from the stored
    cards only; nothing is scored or combined.
    """
    return {key: label_run(store.rows(f"verdict.{ticker}.{key}"), value["state"], today, verdict_source(ticker)) for key, value in axes.items()}


def label_run(rows: list[dict[str, Any]], current: str, today: str, current_source: str) -> dict[str, Any]:
    """How long `current` has been the recorded label of one signal, and the label before it (see reading_history)."""
    prior = [row for row in rows if row["observation_date"] < today and row["label"]]
    run = len(prior)
    while run > 0 and prior[run - 1]["label"] == current:
        run -= 1
    before = prior[run - 1] if run > 0 else None
    return {
        "since": prior[run]["observation_date"] if run < len(prior) else today,
        "since_first_record": run == 0 and bool(prior),
        "last_checked": prior[-1]["observation_date"] if prior else None,
        "previous": {"state": before["label"], "last_shown": before["observation_date"],
                     "origin": change_origin(before.get("source"), (prior[run] if run < len(prior) else {}).get("source") or current_source)}
                    if before else None,
    }


def record_verdict(ticker: str, axes: dict[str, dict[str, Any]], store: SignalStore, today: str) -> int:
    # Checklist 18.16: the valuation row also stores how far above the model's ceiling the price is.
    def value_of(key: str, axis_value: dict[str, Any]) -> float | None:
        return _num((axis_value.get("detail") or {}).get("price_to_max_case")) if key == "valuation" else None
    return store.append([observation(f"verdict.{ticker}.{key}", today, value=value_of(key, value), label=value["state"], source=verdict_source(ticker), source_state="LIVE")
                         for key, value in axes.items()])


# ---- data collection (network) ---------------------------------------------------------------
def forward_fiscal_year(current_fiscal_year_end: dt.date | None, today: dt.date) -> tuple[str, dt.date | None]:
    """The fiscal year the card calls "next year" (owner decision 2026-11-24).

    Yahoo labels the fiscal year in progress "0y" and the one after it "+1y". While at least half of the
    current fiscal year is still ahead, it is the next year to be reported ("0y"); in its second half the
    following year ("+1y") is. Without the year-end date the old choice ("+1y") is kept.
    """
    if current_fiscal_year_end is None:
        return "+1y", None
    if (current_fiscal_year_end - today).days >= 365 / 2:
        return "0y", current_fiscal_year_end
    try:
        following = current_fiscal_year_end.replace(year=current_fiscal_year_end.year + 1)
    except ValueError:  # 29 February
        following = current_fiscal_year_end + dt.timedelta(days=365)
    return "+1y", following


def consensus_two_year_cagr(this_year: dict[str, Any], next_year: dict[str, Any]) -> float | None:
    """Yearly sales growth analysts expect from the last reported fiscal year to two years after it."""
    base, target = _num(this_year.get("yearAgoRevenue")), _num(next_year.get("avg"))
    return (target / base) ** 0.5 - 1 if base and target and base > 0 and target > 0 else None


def history_cagr(annual) -> float | None:
    """Actual yearly sales growth over the last three reported fiscal years (four annual figures)."""
    try:
        values = [float(value) for value in annual.loc["Total Revenue"].dropna().tolist()]   # newest first
    except Exception:  # noqa: BLE001
        return None
    if len(values) < 4 or values[3] <= 0 or values[0] <= 0:
        return None
    return (values[0] / values[3]) ** (1 / 3) - 1


def collect_expectations(ticker: str, today: dt.date | None = None) -> dict[str, Any]:
    import yfinance as yf
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            handle = yf.Ticker(ticker)
            trend, revisions, revenue, calendar = handle.eps_trend, handle.eps_revisions, handle.revenue_estimate, handle.calendar
            year_end_stamp = (handle.info or {}).get("nextFiscalYearEnd")
            annual = handle.income_stmt
    except Exception as exc:  # noqa: BLE001
        return {"error": f"{type(exc).__name__}: {exc}"}
    def row(frame, period):
        try:
            return {key: (value.item() if hasattr(value, "item") else value) for key, value in frame.loc[period].to_dict().items()}
        except Exception:  # noqa: BLE001
            return {}
    try:
        current_year_end = dt.datetime.fromtimestamp(int(year_end_stamp), dt.timezone.utc).date() if year_end_stamp else None
    except (TypeError, ValueError, OverflowError, OSError):
        current_year_end = None
    period, year_end = forward_fiscal_year(current_year_end, today or dt.date.today())
    next_year_revenue = row(revenue, period)
    rev = row(revisions, period)
    earnings_dates = (calendar or {}).get("Earnings Date") or []
    cagr_2y, cagr_3y = consensus_two_year_cagr(row(revenue, "0y"), row(revenue, "+1y")), history_cagr(annual)
    return {
        "eps_trend_next_year": row(trend, period),
        "revisions_up_30d": rev.get("upLast30days"), "revisions_down_30d": rev.get("downLast30days"),
        "revenue_growth_next_year": _num(next_year_revenue.get("growth")), "analysts_next_year": next_year_revenue.get("numberOfAnalysts"),
        "forward_period": period, "forward_fiscal_year_end": year_end.isoformat() if year_end else None,
        "next_earnings_date": str(earnings_dates[0]) if earnings_dates else None,
        "revenue_cagr_2y_consensus": cagr_2y, "revenue_cagr_3y_history": cagr_3y,
        "source": "Yahoo Finance analyst estimates via yfinance",
    }


def next_fomc(today: dt.date, timeout: int = 20) -> dict[str, Any]:
    """Next FOMC decision date parsed from the Federal Reserve's calendar page."""
    from urllib.request import Request, urlopen
    try:
        with urlopen(Request("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", headers={"User-Agent": "chainstox-research"}), timeout=timeout) as response:
            html = response.read().decode("utf-8", errors="replace")
    except Exception as exc:  # noqa: BLE001
        return {"date": None, "error": f"{type(exc).__name__}: {exc}"}
    return parse_fomc(html, today)


def parse_fomc(html: str, today: dt.date) -> dict[str, Any]:
    months = {name: index for index, name in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}
    headings = [(match.start(), int(match.group(1))) for match in re.finditer(r"(\d{4}) FOMC Meetings", html)]
    dates = []
    for position, (start, year) in enumerate(headings):
        end = headings[position + 1][0] if position + 1 < len(headings) else len(html)
        for month, days in re.findall(r"fomc-meeting__month[^>]*>\s*<strong>([^<]+)</strong>.*?fomc-meeting__date[^>]*>([^<]+)<", html[start:end], re.S):
            month = month.split("/")[-1].strip()
            last_day = re.findall(r"\d+", days)
            if month in months and last_day:
                try:
                    dates.append(dt.date(year, months[month], int(last_day[-1])))
                except ValueError:
                    continue
    upcoming = sorted(day for day in dates if day >= today)
    return {"date": upcoming[0].isoformat() if upcoming else None, "source": "federalreserve.gov FOMC calendar", "error": None if upcoming else "No upcoming meeting parsed."}


def home_currency_view(home: str) -> dict[str, Any]:
    """USD-asset returns seen from another currency (checklist 4.7)."""
    import Valuation_model as vm
    symbol = f"{home.upper()}=X"
    history = vm.fetch_history(symbol, "1y")
    change = vm.price_change(history, 63)
    if change is None:
        return {"currency": home.upper(), "error": f"{symbol} history unavailable"}
    return {"currency": home.upper(), "usd_per_home_3m_change": -change, "home_per_usd_3m_change": change,
            "note": f"Over three months the US dollar {'gained' if change > 0 else 'lost'} {abs(change):.1%} against {home.upper()}; a USD asset's return in {home.upper()} is roughly its USD return {'plus' if change > 0 else 'minus'} that."}


def build_card(ticker: str, environment: dict[str, Any], core: dict[str, Any], store: SignalStore, *, today: dt.date | None = None,
               home_currency: str | None = None, fomc: dict[str, Any] | None = None, record: bool = True) -> dict[str, Any]:
    import Valuation_model as vm
    from company_economics import build_company_economics, snapshot_from_valuation_data
    from intrinsic_valuation import build_valuation_report, collect_valuation_data

    ticker = ticker.upper()
    today = today or dt.date.today()
    errors: dict[str, str] = {}
    with contextlib.redirect_stdout(io.StringIO()):
        data = collect_valuation_data(ticker)
    report = None
    try:
        report = build_valuation_report(ticker, data=data)
    except Exception as exc:  # noqa: BLE001
        errors["valuation"] = f"{type(exc).__name__}: {exc}"
    economics = build_company_economics(snapshot_from_valuation_data(data), report).to_dict()["company_economics"]
    archetype = (economics.get("classification") or {}).get("primary_archetype") or "GENERIC_OPERATING_COMPANY"
    # Checklist 15.5: the latest quarterly report, read with fixed rules.
    try:
        import quarterly_read
        quarterly = quarterly_read.collect(ticker, is_bank=archetype == "BANK")
    except Exception as exc:  # noqa: BLE001
        quarterly = {"status": "UNAVAILABLE", "reason": f"{type(exc).__name__}: {exc}"}
    # Checklist 18.22: operating signals from standard SEC fields, by company type.
    try:
        import operating_metrics
        operating = operating_metrics.collect(ticker, archetype)
    except Exception as exc:  # noqa: BLE001
        operating = {"status": "UNAVAILABLE", "reason": f"{type(exc).__name__}: {exc}", "signals": [], "summary": "Operating figures unavailable."}
    info = data.get("info") or {}
    etf, mapping = sector_etf_for(ticker, info.get("sector"), info.get("industry"))
    company_vs_sector = None
    if etf:
        company_vs_sector = vm.relative_change_from_histories(vm.fetch_history(ticker, "1y"), vm.fetch_history(etf, "1y"), 63)
    with contextlib.redirect_stdout(io.StringIO()):
        heat = (vm.heat_rows([ticker]) or [None])[0]
    expectations = collect_expectations(ticker, today)
    # Checklist 10.1: what moved the price (macro / market / sector / company).
    from price_attribution import build_attribution, price_reading
    try:
        attribution = build_attribution(ticker, archetype, etf)
    except Exception as exc:  # noqa: BLE001
        attribution = {"status": "UNAVAILABLE", "reason": f"{type(exc).__name__}: {exc}"}
    from sector_flow import latest_sector_flow
    sector_flow = latest_sector_flow(store, etf) if etf else None
    from relative_scales import relative_readings
    try:
        relative = relative_readings(ticker, [name for name in vm.SECTOR_CANDIDATES.get(etf or "", []) if name != ticker])
    except Exception as exc:  # noqa: BLE001
        relative, errors["relative_scales"] = None, f"{type(exc).__name__}: {exc}"
    erp_sensitivity = None
    rates = (report or {}).get("discount_rate") or {}
    if report and report.get("scenarios") and _num(rates.get("wacc")) and _num(rates.get("beta")) and _num(rates.get("equity_weight")):
        lower = rates["wacc"] - rates["beta"] * rates["equity_weight"] * 0.01
        try:
            alt = build_valuation_report(ticker, overrides={"wacc": lower}, data=data)
            erp_sensitivity = {"erp_change_pp": -1.0, "wacc": lower, "base_fair_value": _num(((alt.get("scenarios") or {}).get("base") or {}).get("fair_value_per_share"))}
        except Exception as exc:  # noqa: BLE001
            erp_sensitivity = {"error": f"{type(exc).__name__}: {exc}"}
    # Checklist 9.2: the twelve-month growth the valuation used, falling back to Yahoo's one-quarter figure.
    headline = (report or {}).get("fair_value") or {}
    observed_growth = _num(headline.get("observed_growth")) if _num(headline.get("observed_growth")) is not None else _num(info.get("revenueGrowth"))
    axes = {
        "macro": macro_axis(archetype, environment, etf),
        "flow": flow_axis(ticker, etf, mapping, store, company_vs_sector, sector_flow),
        "valuation": valuation_axis(report, observed_growth, expectations.get("revenue_growth_next_year"), _num((core.get("macro") or {}).get("erp")), erp_sensitivity,
                                    growth_band_from(expectations)),
        "crowding": crowding_axis(heat, sector_flow, relative),
        "expectations": expectations_axis(expectations),
        "fundamentals": fundamentals_axis(economics, relative, quarterly),
    }
    # Checklist 20.2: a reading that only just crossed a line keeps its previous label.
    prior = [row for row in store.rows(f"verdict.{ticker}.valuation") if row["observation_date"] < today.isoformat() and row["label"]]
    axes["valuation"] = steady_reading(axes["valuation"], prior[-1]["label"] if prior and prior[-1].get("source") == verdict_source(ticker) else None)
    risk = environment.get("risk_regime") or {}
    tactical_env = f"Market regime (context only, not predictive): {risk.get('regime') or 'unavailable'}"
    from exposure_map import exposures_for
    exposed = {item["factor"] for item in exposures_for(archetype, sector_etf=etf)}
    card = {
        "schema_version": "1.0",
        "ticker": ticker,
        "name": data.get("company"),
        "archetype": archetype,
        "operating": operating,
        "sector_etf": etf,
        "generated_on": today.isoformat(),
        "environment_as_of": environment.get("as_of"),
        "axes": axes,
        "horizons": {
            "tactical": {"window": "1-3 months", "context": tactical_env, "axes": ["flow", "crowding"]},
            "cyclical": {"window": "6-12 months", "axes": ["macro", "expectations", "fundamentals"]},
            "structural": {"window": "3-5 years", "axes": ["valuation"]},
        },
        "contradictions": contradictions(axes, environment, exposed),
        "changes": changes_since_last(ticker, axes, store, today.isoformat()),
        "history": reading_history(ticker, axes, store, today.isoformat()),
        "falsification": falsification(economics),
        "next_catalysts": next_catalysts(expectations.get("next_earnings_date"), fomc, today),
        "families": {family: sorted(key for key, value in axes.items() if family in value["families"]) for family in FAMILIES},
        "attribution": attribution,
        "price_reading": price_reading(attribution, axes["expectations"]["state"],
                                       next((item for item in changes_since_last(ticker, axes, store, today.isoformat()) if item["axis"] == "fundamentals"), None)),
        "home_currency": home_currency_view(home_currency) if home_currency else None,
        "errors": errors,
        "disclaimer": "Research map, not a recommendation. Axes are shown separately and never combined into a score.",
    }
    # The price reading's own run, from the attribution rows recorded with each card (kind: noise / watch / company ...).
    card["history"]["price_reading"] = label_run(store.rows(f"attribution.{ticker}.3m"), card["price_reading"]["kind"], today.isoformat(), "price_attribution")
    mark_unfiled_results(card)
    link_macro_axis_to_drivers(card)
    card["conclusion"] = company_conclusion(card)
    # Owner-approved 2026-12-01: where the money that left a group went, for this company's group (fixed rules, no score).
    try:
        import business_groups
        import rotation
        grouping = business_groups.group_for(ticker)
        card["business_group"] = grouping
        card["rotation"] = rotation.build(store, group=etf, business_group=(grouping or {}).get("group"))
    except Exception as exc:  # noqa: BLE001
        card["rotation"], errors["rotation"] = None, f"{type(exc).__name__}: {exc}"
    # AI model plan, phase B: inputs the what-if formula needs, so a model's scenario can be valued later without refetching.
    card["what_if_inputs"] = what_if_inputs(report, ((axes["valuation"].get("detail") or {}).get("fair_value") or {}).get("base"))
    attach_ai(card, today)
    card["falsification"] = what_would_change(card) + card["falsification"]
    # P20 item 5: how readings like this one have done since, or that they are not tested yet. No network here.
    import track_record
    results = track_record.load_results(store.directory) or track_record.score(track_record.spells(store), None, today)
    card["valuation_record"] = track_record.for_label(axes["valuation"].get("state"), results)
    save_attribution(ticker, {"date": today.isoformat(), "archetype": archetype, "sector_etf": etf, "archetype_source": "judgment card",
                              "attribution": attribution, "reading": card["price_reading"]})
    if record:
        card["recorded"] = record_verdict(ticker, axes, store, today.isoformat())
        reading = card["price_reading"]
        card["recorded"] += store.append([observation(f"attribution.{ticker}.3m", today.isoformat(), reading.get("company_z"), reading["kind"],
                                                      source="price_attribution", source_state="LIVE")])
        save_verdict_cache(ticker, card)
    return card


# ---- Checklist 20.1: what the data says, in plain sentences ----------------------------------
def _signed(value: float | None, digits: int = 0) -> str:
    if value is None:
        return "n/a"
    text = f"{abs(value) * 100:.{digits}f}"
    return f"{text}%" if float(text) == 0 else f"{'+' if value >= 0 else '−'}{text}%"


def business_direction(fundamentals: str | None, expectations: str | None) -> str:
    up, down = expectations == "Estimates rising", expectations == "Estimates falling"
    if (fundamentals == "Improving" and not down) or (fundamentals in ("No change", "Mixed") and up):
        return "BETTER"
    if (fundamentals == "Deteriorating" and not up) or (fundamentals in ("No change", "Mixed") and down):
        return "WORSE"
    if fundamentals in (None, "", "Trajectory not established", "Company economics unavailable") and expectations in (None, "", "Consensus data unavailable", "Revisions unavailable"):
        return "UNKNOWN"
    return "MIXED"


def what_would_change(card: dict[str, Any]) -> list[str]:
    """Walkthrough 2026-11-26: the card only listed generic lines for the business type. These come from the card's
    own numbers and the existing rules, so a reader knows what would flip each reading."""
    axes, out = card.get("axes") or {}, []
    valuation = axes.get("valuation") or {}
    detail = valuation.get("detail") or {}
    implied = _num(detail.get("implied_5y_revenue_cagr"))
    refs = _references(detail.get("growth_band") or {}) if detail.get("growth_band") else []
    if implied is not None and refs and valuation.get("state") in BAND_STATES:
        high, low = max(refs) + BAND_MARGIN, min(refs) - BAND_MARGIN
        out.append(f"Valuation: the price assumes {_signed(implied)} a year. It reads as roughly in line between {_signed(low)} and "
                   f"{_signed(high)}, so a lower price, or analysts and results lifting growth, would move it there.")
    quarter = ((axes.get("fundamentals") or {}).get("detail") or {}).get("quarterly") or {}
    margin = _num(quarter.get("margin_change"))
    state = (axes.get("fundamentals") or {}).get("state")
    if state == "Deteriorating" and margin is not None and margin < -0.01:
        out.append(f"Fundamentals: the operating margin is down {abs(margin) * 100:.1f} points on a year earlier; a quarter with it no "
                   f"more than 1 point lower, and sales growth not slowing, would end the weakening reading.")
    elif state == "Improving":
        out.append("Fundamentals: a quarter with sales growth slowing by more than the threshold, or the operating margin more than "
                   "1 point lower than a year earlier, would end the improving reading.")
    agreement = (card.get("conclusion") or {}).get("agreement")
    if agreement in ("OPPOSED", "LEANS_OPPOSED"):
        business = (card.get("conclusion") or {}).get("business")
        follow = "analysts cutting estimates" if business == "BETTER" else "analysts raising estimates"
        out.append(f"Price against business: {follow}, or the company's own price move fading back into its normal range, would end the disagreement.")
    earnings = ((card.get("next_catalysts") or {}).get("earnings"))
    if earnings:
        out.append(f"Next test: earnings on {earnings}.")
    return out


SINCE_MIN = 0.05     # a move of 5% or more after the weekly window is worth saying next to the conclusion


def recent_since(card: dict[str, Any]) -> dict[str, Any] | None:
    since = (((card.get("attribution") or {}).get("recent_move") or {}).get("since_window_end")) or {}
    stock, spy = _num(since.get("stock_change")), _num(since.get("spy_change"))
    if stock is None or spy is None or abs(stock) < SINCE_MIN or not since.get("from"):
        return None
    return {"from": since["from"], "to": since.get("to"), "stock_change": stock, "spy_change": spy}


def _day(value: str) -> str:
    try:
        day = dt.date.fromisoformat(str(value)[:10])
    except ValueError:
        return str(value)
    return f"{day.day} {day:%b}"


WHAT_IF_ASSUMPTIONS = ("year_1_revenue_growth", "year_5_fcff_margin", "wacc", "terminal_growth", "annual_dilution")


def what_if_inputs(report: dict[str, Any] | None, headline_base: Any) -> dict[str, Any] | None:
    """The few report fields valuation_what_if.py reads, plus the base value the valuation page shows."""
    if not report or _num(headline_base) is None:
        return None
    hb = report.get("historical_base") or {}
    fair = report.get("fair_value") or {}
    return {"headline_base": _num(headline_base),
            "report": {"assumptions": [{"name": item.get("name"), "value": item.get("value")} for item in report.get("assumptions") or []
                                       if isinstance(item, dict) and item.get("name") in WHAT_IF_ASSUMPTIONS],
                       "historical_base": {k: hb.get(k) for k in ("latest_annual_revenue", "fcff_margin", "cash", "debt", "diluted_shares")},
                       "fair_value": {k: fair.get(k) for k in ("extended_weight", "observed_growth")}}}


def attach_ai(card: dict[str, Any], today: dt.date) -> None:
    """The latest AI review notes and write-up the daily refresh saved (up to ai_checks.MAX_AI_AGE_DAYS old; each
    carries its `date` and `age_days`). They never change a reading."""
    from company_writeup import load_writeup
    from filing_reviewer import load_review
    review, writeup = load_review(card["ticker"], today), load_writeup(card["ticker"], today)
    card["ai"] = {"review": review if review and review.get("status") == "OK" else None, "writeup": writeup,
                  "label": "AI notes and write-up: not counted in any reading. Quotes are checked word for word against the filing; "
                           "numbers are checked against this card; scenario values come from the valuation page's formula."}


UNFILED_GAP_DAYS = 45


def mark_unfiled_results(card: dict[str, Any]) -> None:
    """Walkthrough 2026-12-01: NVDA reported on 17 Nov, but the quarterly figures still covered the quarter to 31 Jul
    (the 10-Q was not filed yet), and nothing said so. When the company has reported since the quarter on file
    (more than UNFILED_GAP_DAYS after it ended), the fundamentals reading names it: these figures are a quarter old."""
    fundamentals = (card.get("axes") or {}).get("fundamentals") or {}
    quarterly = (fundamentals.get("detail") or {}).get("quarterly")
    last = (card.get("next_catalysts") or {}).get("last_earnings")
    if not isinstance(quarterly, dict) or quarterly.get("status") != "AVAILABLE" or not quarterly.get("quarter"):
        return
    if quarterly.get("newer_quarter_reported"):         # the estimates feed already has the next quarter's results
        last = last or quarterly["newer_quarter_reported"]
    if not last:
        return
    try:
        gap = (dt.date.fromisoformat(str(last)[:10]) - dt.date.fromisoformat(str(quarterly["quarter"])[:10])).days
    except ValueError:
        return
    if gap > UNFILED_GAP_DAYS:
        quarterly["newer_results_unfiled"] = str(last)[:10]
        note = (f"Newer results were reported ({last}), but the figures for that quarter are not in the statements yet; "
                f"this reading still uses the quarter to {quarterly['quarter']}.")
        fundamentals.setdefault("missing", []).append(note)


def link_macro_axis_to_drivers(card: dict[str, Any]) -> None:
    """Walkthrough 2026-11-26: META's macro axis said "no confirmed exposure" while its price drivers put -18.5% on
    credit. They answer different questions (what is confirmed to matter ahead vs what the price moved with), so the
    axis now says so when the two would otherwise look contradictory."""
    macro, reading = (card.get("axes") or {}).get("macro") or {}, card.get("price_reading") or {}
    part = _num((reading.get("parts") or {}).get("macro"))
    if part is None or abs(part) < 0.05 or macro.get("state") in ("Tailwind", "Headwind"):
        return
    factor = str(reading.get("top_macro") or "macro conditions").lower()
    note = (f"Over the last 3 months the price moved with {factor} ({_signed(part)}), but that link is not confirmed for this "
            f"type of business in our tests, so it is not counted as a tailwind or headwind ahead.")
    macro.setdefault("evidence", []).append(note)
    macro["driver_note"] = note


OUTSIDE_WORDS = {"macro": "macro conditions", "market": "the broad market", "sector": "its sector"}


def _company_part_sentence(moved: str, change: float, company: float | None, parts: dict[str, Any], reading: dict[str, Any], kind: str) -> str:
    """Walkthrough 2026-11-26: META rose 2% while its own part was +21% - "part of it was +21%" was wrong. When the
    company part is larger than the whole move or points the other way, say what offset it."""
    if company is None:
        return f"{moved}."
    outside = max(("macro", "market", "sector"), key=lambda key: abs(_num(parts.get(key)) or 0.0))
    other = _num(parts.get(outside)) or 0.0
    words = OUTSIDE_WORDS[outside] + (f" (mainly {str(reading.get('top_macro')).lower()})" if outside == "macro" and reading.get("top_macro") else "")
    if (company > 0) != (change > 0) or abs(company) > abs(change) + 0.03:
        return (f"{moved}. The company's own part was {_signed(company)}; {words} pulled the other way ({_signed(other)}).")
    share = "most of it" if kind != "watch" else "part of it"
    return f"{moved}; {share} came from the company itself ({_signed(company)}), not the market, its sector or macro conditions."


def _mixed_lead(fundamentals: str | None, expectations: str | None) -> str:
    """Walkthrough 2026-11-26: name both halves, so "mixed" never reads as a different verdict from the axes."""
    filings = {"Improving": "The filings improved", "Deteriorating": "The filings weakened", "No change": "The filings held steady"}.get(fundamentals or "")
    analysts = {"Estimates rising": "analysts are raising estimates", "Estimates falling": "analysts are cutting estimates",
                "Estimates stable or mixed": "analysts' estimates are steady"}.get(expectations or "")
    if filings and analysts:
        return f"{filings} but {analysts}" if fundamentals != "No change" else f"{filings} and {analysts}"
    return "The business signals are mixed"


def company_conclusion(card: dict[str, Any]) -> dict[str, Any]:
    """Four sentences built by fixed rules from the card's own readings: the business, the price, whether
    they agree, and what the price assumes. A description, not a forecast or a recommendation."""
    axes = card.get("axes") or {}
    fundamentals, expectations, valuation = axes.get("fundamentals") or {}, axes.get("expectations") or {}, axes.get("valuation") or {}
    reading = card.get("price_reading") or {}
    sentences = []
    direction = business_direction(fundamentals.get("state"), expectations.get("state"))
    quarter = (fundamentals.get("detail") or {}).get("quarterly") or {}
    edetail = expectations.get("detail") or {}
    facts = []
    if _num(quarter.get("revenue_yoy")) is not None:
        facts.append(f"sales {_signed(quarter['revenue_yoy'])} from a year earlier")
    if _num(quarter.get("margin_change")) is not None and abs(quarter["margin_change"]) >= 0.01:
        facts.append(f"operating margin {'up' if quarter['margin_change'] > 0 else 'down'} {abs(quarter['margin_change']) * 100:.1f} points")
    up, down = edetail.get("revisions_up_30d"), edetail.get("revisions_down_30d")
    if expectations.get("state") in ("Estimates rising", "Estimates falling", "Estimates stable or mixed") and up is not None and down is not None:
        verb = {"Estimates rising": "raised", "Estimates falling": "cut", "Estimates stable or mixed": "held"}[expectations["state"]]
        facts.append(f"analysts {verb} next year's estimates ({up} up, {down} down in 30 days)")
    # Owner walkthrough 2026-12-01: with flat filings, "getting better" rests on analysts alone; say so (NET read
    # "Business getting better" on the company page and "filings steady" on the watchlist).
    estimates_only = direction in ("BETTER", "WORSE") and fundamentals.get("state") in ("No change", "Mixed")
    lead = {"BETTER": "The business is getting better", "WORSE": "The business is getting weaker",
            "MIXED": _mixed_lead(fundamentals.get("state"), expectations.get("state")),
            "UNKNOWN": "There is not enough business data for a reading"}[direction]
    if estimates_only:
        lead = _mixed_lead(fundamentals.get("state"), expectations.get("state"))
    sentences.append(f"{lead}: {', '.join(facts)}." if facts else f"{lead}.")
    change, kind, parts = _num(reading.get("price_change")), reading.get("kind"), reading.get("parts") or {}
    agreement = "UNCLEAR"
    if change is not None:
        moved = f"The share price {'rose' if change >= 0 else 'fell'} {abs(change) * 100:.0f}% over three months"
        if kind in ("company", "fundamentals", "watch"):
            company = _num(parts.get("company"))
            sentences.append(_company_part_sentence(moved, change, company, parts, reading, kind))
            price_dir = 1 if (company or 0) > 0 else -1
            if direction in ("BETTER", "WORSE"):
                business_dir = 1 if direction == "BETTER" else -1
                # Walkthrough 2026-11-26: a move only somewhat outside its normal range (kind "watch") leans; it does not disagree.
                if business_dir != price_dir:
                    agreement = "OPPOSED" if kind != "watch" else "LEANS_OPPOSED"
                    sentences.append("The price and the business point in opposite directions: the filings and analysts' estimates do not explain this move."
                                     if kind != "watch" else
                                     "The company's own move leans against the business data, but it is only somewhat outside its normal range, so this is a lean, not a clear disagreement.")
                else:
                    agreement = "ALIGNED" if kind != "watch" else "LEANS_ALIGNED"
                    sentences.append("The price move is in line with the business data." if kind != "watch"
                                     else "The company's own move leans the same way as the business data, though it is only somewhat outside its normal range.")
        elif kind == "noise":
            outside = (reading.get("outside_driver") or "market").replace("_", " ")
            unconfirmed = outside == "macro" and bool(((axes.get("macro") or {}).get("driver_note")))
            sentences.append(f"{moved}, mostly with outside forces ({'macro conditions' if outside == 'macro' else 'its sector' if outside == 'sector' else 'the broad market'}"
                             f"{', a link not confirmed for this type of business' if unconfirmed else ''}); the company's own part was within its normal range.")
            agreement = "OUTSIDE"
            sentences.append("If that split holds, the move says little about the business itself." if reading.get("confidence") == "LOW"
                             else "So the move says little about the business itself.")
        else:
            sentences.append(f"{moved}.")
        # Walkthrough 2026-11-26: the price split's own caveat belongs next to the conclusion drawn from it.
        if kind in ("company", "fundamentals", "watch", "noise") and reading.get("confidence") == "LOW" and reading.get("low_fit_note"):
            sentences.append(f"Read that split with care: {reading['low_fit_note'][0].lower()}{reading['low_fit_note'][1:]}")
        # Walkthrough 2026-11-26 (item 10): the split runs to the last weekly close; say how far the price has moved since.
        since = recent_since(card)
        if since:
            sentences.append(f"Since {_day(since['from'])}, when that window ends, the price has moved {_signed(since['stock_change'])} against "
                             f"the S&P 500's {_signed(since['spy_change'])}; this is not yet in the split.")
    vdetail = valuation.get("detail") or {}
    price, implied, band = _num(vdetail.get("price")), _num(vdetail.get("implied_5y_revenue_cagr")), vdetail.get("growth_band") or {}
    state = valuation.get("state") or ""
    refs = sorted(value for value in (band.get("consensus_2y_faded"), band.get("history_3y_faded")) if value is not None)
    span = (f"{_signed(refs[0])} to {_signed(refs[-1])}" if len(refs) > 1 and abs(refs[-1] - refs[0]) >= 0.005 else _signed(refs[0])) if refs else None
    at = f"At ${price:,.2f}" if price is not None else "At today's price"
    if implied is not None and state in BAND_STATES and span:
        compare = {"Price implies more growth than observed/consensus": "more than", "Price roughly matches observed/consensus growth": "about in line with",
                   "Price implies less growth than observed/consensus": "less than"}[state]
        sentences.append(f"{at} the price assumes sales grow {_signed(implied)} a year for five years, {compare} what analysts' and past growth imply once they fade ({span}).")
    elif state == "Price implies growth above what the model can reach" and _num(vdetail.get("price_to_max_case")) is not None:
        sentences.append(f"{at} the price is {vdetail['price_to_max_case']:.1f}x what even 50% first-year sales growth would justify.")
    elif vdetail.get("bank_implied_roe"):
        bank = vdetail["bank_implied_roe"]
        sentences.append(f"{at} the price assumes a {_num(bank.get('implied_roe')) * 100:.1f}% return on equity; the bank earns {_num(bank.get('latest_roe')) * 100:.1f}%.")
    elif state == "Depends on which cash-flow measure":
        sentences.append("What the price assumes depends on which of two cash-flow measures is used, so there is no single valuation reading.")
    elif state == "Fair value withheld":
        sentences.append("There is no valuation reading for this company yet.")
    return {"sentences": sentences, "business": direction, "agreement": agreement, "short": _short_lines(direction, reading, valuation, recent_since(card), fundamentals.get("state")),
            "note": "Built from the readings below by fixed rules. A description of the data, not a forecast or a recommendation."}


def _short_lines(direction: str, reading: dict[str, Any], valuation: dict[str, Any], since: dict[str, Any] | None = None,
                 fundamentals: str | None = None) -> dict[str, str | None]:
    """P20 item 11: the same conclusion in three short pieces, for the Today page's one line per holding."""
    business = {"BETTER": "Business getting better", "WORSE": "Business getting weaker", "MIXED": "Business mixed",
                "UNKNOWN": None}[direction]
    if direction in ("BETTER", "WORSE") and fundamentals in ("No change", "Mixed"):
        business = f"Filings steady; analysts {'raising' if direction == 'BETTER' else 'cutting'} estimates"
    change, kind = _num(reading.get("price_change")), reading.get("kind")
    price = None
    if change is not None:
        company = _num((reading.get("parts") or {}).get("company"))
        if kind in ("company", "fundamentals", "watch") and company is not None:
            price = f"price {_signed(change)} in 3 months, company's own part {_signed(company)}"
        elif kind == "noise":
            price = f"price {_signed(change)} in 3 months, mostly with outside forces"
        else:
            price = f"price {_signed(change)} in 3 months"
        if since:
            price += f"; then {_signed(since['stock_change'])} since {_day(since['from'])}"
    detail = valuation.get("detail") or {}
    implied, band, state = _num(detail.get("implied_5y_revenue_cagr")), detail.get("growth_band") or {}, valuation.get("state") or ""
    refs = sorted(v for v in (band.get("consensus_2y_faded"), band.get("history_3y_faded")) if v is not None)
    value = None
    if implied is not None and state in BAND_STATES and refs:
        span = f"{_signed(refs[0])} to {_signed(refs[-1])}" if abs(refs[-1] - refs[0]) >= 0.005 else _signed(refs[0])
        value = f"prices in {_signed(implied)}/yr against {span} shown"
    elif state == "Price implies growth above what the model can reach" and _num(detail.get("price_to_max_case")) is not None:
        value = f"price {detail['price_to_max_case']:.1f}x the model's best case"
    elif detail.get("bank_implied_roe"):
        bank = detail["bank_implied_roe"]
        if _num(bank.get("implied_roe")) is not None and _num(bank.get("latest_roe")) is not None:
            value = f"prices in {bank['implied_roe'] * 100:.1f}% return on equity; earns {bank['latest_roe'] * 100:.1f}%"
    return {"business": business, "price": price, "value": value}


def load_environment() -> tuple[dict[str, Any], dict[str, Any]]:
    import research_system
    with contextlib.redirect_stdout(io.StringIO()):
        system = research_system.build_research_system(refresh=False)
    return system["environment"], (system["modules"]["core_market"]["payload"] or {})


def render(card: dict[str, Any]) -> str:
    lines = [f"{card['ticker']} · {card['name']} · {card['archetype'].replace('_', ' ').title()} · sector {card['sector_etf'] or 'n/a'} · {card['generated_on']}"]
    for horizon, spec in card["horizons"].items():
        lines.append(f"\n{horizon.upper()} ({spec['window']})" + (f" — {spec['context']}" if spec.get("context") else ""))
        for key in spec["axes"]:
            item = card["axes"][key]
            lines.append(f"  {key:<12} {item['state']}  [{item['confidence'].lower()}{', ' + item['direction'] if item['direction'] else ''}]")
            for line in item["evidence"]:
                lines.append(f"               · {line}")
            if key == "valuation" and item["detail"].get("fixed_erp") is not None:
                detail = item["detail"]
                sensitivity = detail.get("erp_sensitivity") or {}
                alt = sensitivity.get("base_fair_value")
                lines.append(f"               · Discount rate: fixed ERP {detail['fixed_erp']:.1%} (model policy); market-implied ERP "
                             f"{'n/a' if detail.get('implied_erp') is None else format(detail['implied_erp'], '.1%')} (SPY earnings yield minus 10Y)"
                             f"{'' if alt is None else f'; base value with ERP 1pp lower: {alt:.2f}'}.")
            if item["missing"]:
                lines.append(f"               missing: {', '.join(item['missing'])}")
    if card["contradictions"]:
        lines.append("\nCONTRADICTIONS")
        lines.extend(f"  · {item}" for item in card["contradictions"])
    if card["changes"]:
        lines.append("\nCHANGED SINCE LAST RUN")
        lines.extend(f"  · {item['axis']}: {item['from']} → {item['to']} (since {item['since']})" for item in card["changes"])
    if card["falsification"]:
        lines.append("\nWHAT WOULD CHANGE THE VIEW")
        lines.extend(f"  · {item}" for item in card["falsification"])
    catalysts = card["next_catalysts"]
    earnings = catalysts["earnings"] or (f"not yet published (last reported {catalysts['last_earnings']})" if catalysts.get("last_earnings") else "unavailable")
    lines.append(f"\nNEXT CATALYSTS  earnings {earnings} · FOMC {catalysts['fomc'] or 'unavailable'}")
    if card.get("home_currency"):
        lines.append(f"HOME CURRENCY  {card['home_currency'].get('note') or card['home_currency'].get('error')}")
    lines.append(f"\n{card['disclaimer']}")
    return "\n".join(lines)


def run_watchlist(tickers: list[str], *, home_currency: str | None = None, as_json: bool = False) -> int:
    environment, core = load_environment()
    store = SignalStore()
    fomc = next_fomc(dt.date.today())
    cards = []
    for ticker in tickers:
        try:
            cards.append(build_card(ticker, environment, core, store, home_currency=home_currency, fomc=fomc))
        except Exception as exc:  # noqa: BLE001 - one company must not stop the list
            cards.append({"ticker": ticker.upper(), "error": f"{type(exc).__name__}: {exc}", "changes": []})
    cards.sort(key=lambda card: (-len(card.get("changes") or []), card["ticker"]))
    if as_json:
        print(json.dumps(cards, indent=2, default=str))
        return 0
    for card in cards:
        print("=" * 72)
        print(f"{card['ticker']}: {card['error']}" if card.get("error") else render(card))
    return 0


def _clean_company_name(raw: str | None) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = re.sub(r"\s*/[A-Z]+\s*$", "", raw.strip())
    cleaned = re.sub(r",?\s*\b(INC\.?|CORP\.?|CORPORATION|CO\.?|LTD\.?|PLC|N\.V\.|HOLDINGS?)\s*$", "", cleaned, flags=re.IGNORECASE).strip(" ,.")
    if cleaned.isupper() and len(cleaned) > 4:
        cleaned = cleaned.title()
        for acr in ("Nvidia", "Amd", "Ibm", "Jpmorgan", "Tsmc", "Asml", "Sap"):
            if acr == "Nvidia":
                cleaned = re.sub(r"\bNvidia\b", "NVIDIA", cleaned)
            elif acr == "Amd":
                cleaned = re.sub(r"\bAmd\b", "AMD", cleaned)
            elif acr == "Jpmorgan":
                cleaned = re.sub(r"\bJpmorgan\b", "JPMorgan", cleaned)
    if cleaned.endswith("&"):                      # "JPMorgan Chase & Co" lost its "Co": put it back
        cleaned = cleaned.rstrip(" &") + " & Co."
    return cleaned or raw.strip()


def _cached_watchlist_enrichment(tickers: list[str]) -> dict[str, dict[str, Any]]:
    """Read company names and any saved verdict fair-value details from disk caches only (zero network)."""
    sec_names: dict[str, str] = {}
    try:
        sec_raw = json.loads((ROOT / ".cache" / "sec_company" / "company_tickers.json").read_text())
        sec_names = {str(v.get("ticker", "")).upper(): str(v.get("title", "")) for v in sec_raw.values() if v.get("ticker")}
    except (OSError, json.JSONDecodeError, AttributeError):
        pass
    info: dict[str, dict[str, Any]] = {}
    for sym in tickers:
        key = sym.upper()
        name = None
        try:
            ce = json.loads((ROOT / ".cache" / "company_economics" / f"{key}.json").read_text())
            name = (ce.get("normalized_snapshot") or {}).get("company_name")
        except (OSError, json.JSONDecodeError, AttributeError):
            pass
        name = _clean_company_name(name or sec_names.get(key))
        val_detail, conclusion = None, None
        op_constraint = None
        try:
            vd = json.loads((VERDICT_CACHE / f"{key}.json").read_text())
            det = ((vd.get("axes") or {}).get("valuation") or {}).get("detail")
            if isinstance(det, dict):
                fv = det.get("fair_value") if isinstance(det.get("fair_value"), dict) else {}
                bank = det.get("bank_implied_roe") if isinstance(det.get("bank_implied_roe"), dict) else {}
                band = det.get("growth_band") if isinstance(det.get("growth_band"), dict) else {}
                val_detail = {
                    "price": _num(det.get("price")),
                    "bear": _num(fv.get("bear") if fv else det.get("bear")),
                    "base": _num(fv.get("base") if fv else det.get("base")),
                    "bull": _num(fv.get("bull") if fv else det.get("bull")),
                    "price_to_max_case": _num(det.get("price_to_max_case")),
                    "implied_roe": _num(bank.get("implied_roe")),
                    "latest_roe": _num(bank.get("latest_roe")),
                    "currency": det.get("currency") or "USD",
                    # Growth the price assumes, and the faded references it is read against (no target-price gap).
                    "implied_growth": _num(det.get("implied_5y_revenue_cagr")),
                    "reference_low": _num(min((v for v in (band.get("consensus_2y_faded"), band.get("history_3y_faded")) if _num(v) is not None), default=None)),
                    "reference_high": _num(max((v for v in (band.get("consensus_2y_faded"), band.get("history_3y_faded")) if _num(v) is not None), default=None)),
                }
            found = vd.get("conclusion") if isinstance(vd.get("conclusion"), dict) else None
            if found:
                conclusion = {"agreement": found.get("agreement"), "business": found.get("business"), "short": found.get("short") or _short_lines(found.get("business") or "UNKNOWN", vd.get("price_reading") or {},
                                                                                          (vd.get("axes") or {}).get("valuation") or {}, recent_since(vd),
                                                                                          ((vd.get("axes") or {}).get("fundamentals") or {}).get("state")),
                              "card_date": vd.get("generated_on")}
            op = vd.get("operating") or {}
            if isinstance(op, dict) and op.get("constraint"):
                c = op["constraint"]
                op_constraint = f"{c.get('label')}: {str(c.get('reading', '')).lower()}"
        except (OSError, json.JSONDecodeError, AttributeError):
            pass
        attr_price = None
        try:
            attr = load_attribution(key) or {}
            attr_price = _num((((attr.get("attribution") or {}).get("recent_move") or {}).get("latest_price")))
        except Exception:  # noqa: BLE001
            pass
        info[sym] = {
            "name": name,
            "conclusion": conclusion,
            "latest_price": (val_detail or {}).get("price") or attr_price,
            "valuation_detail": val_detail,
            "operating_constraint": op_constraint,
        }
    return info


def watchlist_summary(store: SignalStore | None = None) -> list[dict[str, Any]]:
    """Last recorded card states per watchlist company, read from history only (no network)."""
    store = store or SignalStore()
    tickers = json.loads(WATCHLIST_PATH.read_text()).get("tickers", []) if WATCHLIST_PATH.exists() else []
    enrichment = _cached_watchlist_enrichment(tickers)
    output, stretch = [], {}
    for ticker in tickers:
        axes, last_date, changed = {}, None, []
        for key in ("macro", "flow", "valuation", "crowding", "expectations", "fundamentals"):
            rows = [row for row in store.rows(f"verdict.{ticker}.{key}") if row["label"]]
            if not rows:
                continue
            axes[key] = rows[-1]["label"]
            if key == "valuation" and rows[-1].get("value") is not None:
                stretch[ticker] = rows[-1]["value"]
            last_date = max(last_date or rows[-1]["observation_date"], rows[-1]["observation_date"])
            if len(rows) >= 2 and rows[-2]["label"] != rows[-1]["label"]:
                changed.append({"axis": key, "from": rows[-2]["label"], "to": rows[-1]["label"], "on": rows[-1]["observation_date"],
                                "origin": change_origin(rows[-2].get("source"), rows[-1].get("source"))})
        extra = enrichment.get(ticker, {})
        val_det = extra.get("valuation_detail")
        p2max = stretch.get(ticker) or (val_det or {}).get("price_to_max_case")
        output.append({
            "ticker": ticker,
            "name": extra.get("name"),
            "last_card": last_date,
            "axes": axes,
            "changed": changed,
            "price_to_max_case": p2max,
            "latest_price": extra.get("latest_price"),
            "valuation_detail": val_det,
            "operating_constraint": extra.get("operating_constraint"),
            "conclusion": extra.get("conclusion"),
        })
    output.sort(key=lambda item: (-len(item["changed"]), item["last_card"] is None, item["ticker"]))
    return output


EVENTS_CACHE = ROOT / ".cache" / "events"   # one file per day (checklist 18.14)


def _earnings_date(ticker: str) -> str | None:
    import yfinance as yf
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            calendar = yf.Ticker(ticker).calendar or {}
        dates = calendar.get("Earnings Date") or []
        return str(dates[0]) if dates else None
    except Exception:  # noqa: BLE001
        return None


def watchlist_events(today: dt.date | None = None) -> dict[str, Any]:
    """Scheduled events for the watchlist: each company's next earnings date and the next FOMC decision.
    Cached for the day; the list follows the current watchlist."""
    today = today or dt.date.today()
    tickers = json.loads(WATCHLIST_PATH.read_text()).get("tickers", []) if WATCHLIST_PATH.exists() else []
    path = EVENTS_CACHE / f"{today.isoformat()}.json"
    cached = {}
    try:
        cached = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        cached = {}
    earnings = dict(cached.get("earnings") or {})
    for ticker in tickers:
        if ticker not in earnings:
            earnings[ticker] = _earnings_date(ticker)
    fomc = cached.get("fomc") or next_fomc(today)
    payload = {"date": today.isoformat(), "earnings": earnings, "fomc": fomc}
    try:
        EVENTS_CACHE.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(payload))
        temporary.replace(path)
    except OSError:
        pass
    return {"date": today.isoformat(), "earnings": [{"ticker": ticker, "date": earnings.get(ticker)} for ticker in tickers],
            "fomc": fomc, "source": "Yahoo Finance earnings calendar; federalreserve.gov FOMC calendar"}


def save_verdict_cache(ticker: str, card: dict[str, Any]) -> None:
    try:
        VERDICT_CACHE.mkdir(parents=True, exist_ok=True)
        target = VERDICT_CACHE / f"{ticker.upper()}.json"
        temporary = target.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(card, default=str))
        temporary.replace(target)
    except OSError:
        pass


def save_attribution(ticker: str, payload: dict[str, Any]) -> None:
    try:
        ATTRIBUTION_CACHE.mkdir(parents=True, exist_ok=True)
        target = ATTRIBUTION_CACHE / f"{ticker.upper()}.json"
        temporary = target.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(payload, default=str))
        temporary.replace(target)
    except OSError:
        pass


def load_attribution(ticker: str) -> dict[str, Any] | None:
    try:
        return json.loads((ATTRIBUTION_CACHE / f"{ticker.upper()}.json").read_text())
    except (OSError, json.JSONDecodeError):
        return None


def _stored_archetype(ticker: str) -> tuple[str | None, str | None]:
    """Archetype from the last judgment card, else from the stored company-economics profile."""
    cached = load_attribution(ticker)
    if cached and cached.get("archetype"):
        return cached["archetype"], cached.get("archetype_source") or "judgment card"
    try:
        profile = json.loads((ROOT / ".cache" / "company_economics" / f"{ticker.upper()}.json").read_text())
        return profile["company_economics"]["classification"]["primary_archetype"], "stored company profile"
    except (OSError, KeyError, TypeError, json.JSONDecodeError):
        pass
    try:   # last resort: classify from Yahoo's industry and description only
        import yfinance as yf
        from company_economics import BusinessModelClassifier, snapshot_from_resolved_security
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            info = yf.Ticker(ticker).info or {}
        archetype = BusinessModelClassifier().classify(snapshot_from_resolved_security({"info": info})).primary_archetype
        return getattr(archetype, "value", str(archetype)), "Yahoo industry"
    except Exception:  # noqa: BLE001
        return None, None


def watchlist_drivers(store: SignalStore | None = None, today: dt.date | None = None) -> list[dict[str, Any]]:
    """What moved each watchlist company's price (checklist 10.3). Reuses today's cached attribution;
    otherwise fetches prices (no valuation run, no card is recorded)."""
    from price_attribution import build_attribution, price_reading
    store = store or SignalStore()
    today = today or dt.date.today()
    tickers = json.loads(WATCHLIST_PATH.read_text()).get("tickers", []) if WATCHLIST_PATH.exists() else []
    output = []
    for ticker in tickers:
        cached = load_attribution(ticker)
        expectations = next((row["label"] for row in reversed(store.rows(f"verdict.{ticker}.expectations")) if row["label"]), None)
        from price_attribution import METHOD_VERSION
        fresh_format = ((cached or {}).get("attribution") or {}).get("method_version") == METHOD_VERSION
        if cached and cached.get("date") == today.isoformat() and cached.get("attribution") and fresh_format:
            payload = cached
        else:
            archetype, source = _stored_archetype(ticker)
            etf = sector_etf_for(ticker, None, stored_industry(ticker))[0] or (cached or {}).get("sector_etf")   # 18.18: the current mapping first
            try:
                attribution = build_attribution(ticker, archetype or "GENERIC_OPERATING_COMPANY", etf) if archetype else \
                    {"status": "UNAVAILABLE", "reason": "No archetype on record yet; open the company card once."}
            except Exception as exc:  # noqa: BLE001
                attribution = {"status": "UNAVAILABLE", "reason": f"{type(exc).__name__}: {exc}"}
            payload = {"date": today.isoformat(), "archetype": archetype, "archetype_source": source, "sector_etf": etf, "attribution": attribution}
            if attribution.get("status") == "AVAILABLE":
                save_attribution(ticker, payload)
        payload["reading"] = price_reading(payload["attribution"], expectations)
        attribution = payload["attribution"] or {}
        output.append({"ticker": ticker, "archetype": payload.get("archetype"), "archetype_source": payload.get("archetype_source"),
                       "expectations": expectations, "reading": payload["reading"],
                       "attribution": {key: attribution.get(key) for key in ("status", "reason", "as_of", "fit", "factor_labels", "windows", "betas", "recent_move")}})
    return output


HOME_CURRENCIES = ("EUR", "GBP", "JPY", "CHF", "CNY", "HKD", "SGD", "AUD", "CAD", "KRW", "INR", "TWD")


def fx_moves(currencies: tuple[str, ...] = HOME_CURRENCIES) -> dict[str, Any]:
    """Three-month change in units of each home currency per US dollar (checklist 10.9).
    A USD asset's return in that currency is (1 + USD return) x (1 + change) - 1."""
    output = {}
    for currency in currencies:
        view = home_currency_view(currency)
        output[currency] = None if view.get("error") else view.get("home_per_usd_3m_change")
    return {"window": "3M", "home_per_usd_change": output, "as_of": dt.date.today().isoformat(), "source": "Yahoo Finance currency pairs (CUR=X)"}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CHAINSTOX company judgment card")
    parser.add_argument("tickers", nargs="*")
    parser.add_argument("--watchlist", action="store_true", help=f"Run every ticker in {WATCHLIST_PATH.relative_to(ROOT)}.")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--home-currency", help="Show USD returns translated into this currency, e.g. SGD.")
    parser.add_argument("--summary", action="store_true", help="Print the last recorded card states for the watchlist as JSON (no network).")
    parser.add_argument("--drivers", action="store_true", help="Print what moved each watchlist price (macro / market / sector / company) as JSON.")
    parser.add_argument("--fx", action="store_true", help="Print three-month USD moves against common home currencies as JSON.")
    parser.add_argument("--events", action="store_true", help="Print the watchlist's next earnings dates and the next FOMC decision as JSON.")
    args = parser.parse_args(argv)
    # P20 item 6: today's background refresh (daily_refresh.py) already computed these; compute live only without it.
    # A watchlist edited since the refresh makes the per-company results out of date, so they are recomputed.
    from daily_refresh import precomputed
    listed = json.loads(WATCHLIST_PATH.read_text()).get("tickers", []) if WATCHLIST_PATH.exists() else []
    for flag, name, compute, per_company in ((args.fx, "fx", fx_moves, False), (args.drivers, "drivers", watchlist_drivers, True),
                                             (args.events, "events", watchlist_events, True)):
        if flag:
            ready = precomputed(name, tickers=listed if per_company else None)
            print(json.dumps(ready if ready is not None else compute(), default=str))
            return 0
    if args.summary:
        print(json.dumps(watchlist_summary(), indent=2))
        return 0
    tickers = [item.upper() for item in args.tickers]
    if args.watchlist:
        tickers += json.loads(WATCHLIST_PATH.read_text()).get("tickers", [])
    if not tickers:
        parser.error("give at least one ticker or --watchlist")
    return run_watchlist(list(dict.fromkeys(tickers)), home_currency=args.home_currency, as_json=args.json)


if __name__ == "__main__":
    sys.exit(main())
