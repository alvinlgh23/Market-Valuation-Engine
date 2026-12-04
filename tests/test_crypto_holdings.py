import datetime as dt
import re

import crypto_holdings as ch

TODAY = dt.date(2026, 12, 4)
BTC = {"BTC": {"value": 50000.0, "date": "2026-12-03", "source": "BTC-USD daily close 2026-12-03"}}
PRICE = {"value": 10.0, "date": "2026-12-03", "source": "TICK daily close 2026-12-03"}


def row(end, val, form="10-Q", filed="2026-11-02", accn="0000000001-26-000001", **extra):
    return {"end": end, "val": val, "form": form, "filed": filed, "accn": accn, **extra}


def facts(units=None, fair_value=None, cash=None, debt=None, preferred=None, pref_shares=None, shares=None):
    g = {}
    if units is not None:
        g["CryptoAssetNumberOfUnits"] = {"units": {"Bitcoin": units}}
    if fair_value is not None:
        g["CryptoAssetFairValue"] = {"units": {"USD": fair_value}}
    if cash is not None:
        g["CashAndCashEquivalentsAtCarryingValue"] = {"units": {"USD": cash}}
    if debt is not None:
        g["LongTermDebt"] = {"units": {"USD": debt}}
    if preferred is not None:
        g["TemporaryEquityLiquidationPreference"] = {"units": {"USD": preferred}}
    if pref_shares is not None:
        g["PreferredStockSharesOutstanding"] = {"units": {"shares": pref_shares}}
    if shares is not None:
        g["CommonStockSharesOutstanding"] = {"units": {"shares": shares}}
    return {"cik": 1, "facts": {"us-gaap": g}}


def curated(value, date, metric="btc_held"):
    return {"metric": metric, "value": value, "unit": "BTC", "observation_date": date, "publication_date": date,
            "source_title": "Issuer 8-K", "source_url": "https://www.sec.gov/x", "verification_status": "DOCUMENTARY_VERIFIED",
            "extraction_method": "curated_manual_entry", "source_type": "issuer_8k"}


def build(f, evidence=None, prices=BTC, price=PRICE):
    return ch.build_crypto_holdings("TICK", f, evidence or [], prices, price, today=TODAY)


def test_treasury_company_is_flagged_and_arithmetic_is_exact():
    f = facts(units=[row("2026-09-30", 1000)], cash=[row("2026-09-30", 2e6)], debt=[row("2026-09-30", 5e6)],
              preferred=[row("2026-09-30", 3e6)], shares=[row("2026-09-30", 4e6, unit_hint=1)])
    out = build(f)
    assert out["crypto_value"]["value"] == 50_000_000
    assert out["market_cap"]["value"] == 40_000_000
    assert out["price_to_crypto"] == 0.8 and out["crypto_to_market_cap"] == 1.25
    assert out["net_crypto_value"]["value"] == 50e6 + 2e6 - 5e6 - 3e6
    assert out["price_to_net_crypto"] == 40e6 / 44e6
    assert out["per_share"]["crypto"] == 12.5 and out["per_share"]["price"] == 10.0
    assert out["treasury_type"] is True and out["stale"] is False and out["missing"] == []
    assert out["holdings"][0]["extraction_method"] == "sec_xbrl" and out["holdings"][0]["verification_status"] == "MACHINE_EXTRACTED"


def test_every_number_has_date_and_source():
    f = facts(units=[row("2026-09-30", 1000)], cash=[row("2026-09-30", 2e6)], debt=[row("2026-09-30", 5e6)],
              preferred=[row("2026-09-30", 3e6)], shares=[row("2026-09-30", 4e6)])
    out = build(f)
    for key in ("crypto_value", "market_cap", "cash", "debt", "preferred", "net_crypto_value", "shares"):
        assert out[key]["as_of"] and out[key]["source"], key
    assert out["coin_price"]["BTC"]["as_of"] == "2026-12-03"
    assert out["holdings"][0]["source_url"].startswith("https://www.sec.gov/")


def test_operating_company_with_small_holdings_is_not_treasury_type():
    f = facts(units=[row("2026-09-30", 10)], cash=[row("2026-09-30", 1e9)], shares=[row("2026-09-30", 1e8)],
              pref_shares=[row("2026-09-30", 0)])
    out = build(f)
    assert out["crypto_to_market_cap"] == 500_000 / 1e9
    assert out["treasury_type"] is False
    assert out["preferred"]["value"] == 0 and out["preferred"]["basis"] == "no preferred shares outstanding"


def test_no_holdings_means_no_section():
    assert build(facts(cash=[row("2026-09-30", 1)])) is None
    assert build(None) is None
    assert ch.has_crypto_evidence(facts(cash=[row("2026-09-30", 1)]), []) is False


def test_stale_holdings_are_flagged():
    f = facts(units=[row("2026-06-30", 1000, filed="2026-08-03")], shares=[row("2026-09-30", 4e6)])
    out = build(f)
    assert out["holdings_age_days"] == 157 and out["stale"] is True
    assert build(facts(units=[row("2026-09-30", 1000)], shares=[row("2026-09-30", 4e6)]))["stale"] is False


def test_missing_preferred_is_labelled_and_left_out():
    f = facts(units=[row("2026-09-30", 1000)], cash=[row("2026-09-30", 2e6)], debt=[row("2026-09-30", 5e6)], shares=[row("2026-09-30", 4e6)])
    out = build(f)
    assert out["preferred"] is None and "preferred" in out["missing"]
    assert out["net_crypto_value"]["value"] == 50e6 + 2e6 - 5e6
    assert out["net_crypto_value"]["left_out"] == ["preferred"]


def test_preferred_from_a_different_date_is_not_used():
    f = facts(units=[row("2026-09-30", 1000)], cash=[row("2026-09-30", 2e6)], preferred=[row("2021-12-31", 0)], shares=[row("2026-09-30", 4e6)])
    assert build(f)["preferred"] is None


def test_curated_8k_newer_than_xbrl_wins():
    f = facts(units=[row("2026-09-30", 847_666)], shares=[row("2026-09-30", 4e6)])
    out = build(f, [curated(852_500, "2026-11-29")])
    assert out["holdings"][0]["units"] == 852_500 and out["holdings"][0]["origin"] == "curated"
    assert out["holdings"][0]["as_of"] == "2026-11-29"
    assert out["holdings_age_days"] == 5


def test_xbrl_newer_than_curated_wins():
    f = facts(units=[row("2026-09-30", 847_666)], shares=[row("2026-09-30", 4e6)])
    out = build(f, [curated(700_000, "2026-06-30")])
    assert out["holdings"][0]["units"] == 847_666 and out["holdings"][0]["origin"] == "sec_xbrl"


def test_curated_only_company_without_sec_facts():
    out = build(None, [curated(5, "2026-11-29")], price=None)
    assert out["holdings"][0]["units"] == 5 and "share price" in out["missing"]
    assert out["market_cap"] is None and out["treasury_type"] is False


def test_missing_coin_price_does_not_invent_a_value():
    out = build(facts(units=[row("2026-09-30", 1000)]), prices={})
    assert out["crypto_value"] is None and "BTC price" in out["missing"]
    assert out["net_crypto_value"] is None


def test_reported_fair_value_when_no_unit_count_exists():
    f = facts(fair_value=[row("2026-09-30", 2e9)], shares=[row("2026-09-30", 1e8)])
    out = build(f, prices={})
    assert out["holdings"] == [] and out["holdings_basis"] == "reported_fair_value"
    assert out["crypto_value"]["value"] == 2e9 and out["crypto_value"]["as_of"] == "2026-09-30"


def test_debt_from_aligned_components_when_newer_than_total():
    f = facts(units=[row("2026-09-30", 1)])
    g = f["facts"]["us-gaap"]
    g["LongTermDebt"] = {"units": {"USD": [row("2025-12-31", 9, form="10-K")]}}
    g["LongTermDebtCurrent"] = {"units": {"USD": [row("2026-09-30", 1)]}}
    g["LongTermDebtNoncurrent"] = {"units": {"USD": [row("2026-09-30", 4)]}}
    assert ch._debt(f)["value"] == 5 and ch._debt(f)["as_of"] == "2026-09-30"


def test_weighted_average_shares_prefer_the_newest_short_period():
    f = facts(units=[row("2026-09-30", 1)])
    f["facts"]["us-gaap"]["WeightedAverageNumberOfDilutedSharesOutstanding"] = {"units": {"shares": [
        row("2026-09-30", 362, start="2026-01-01"), row("2026-09-30", 428, start="2026-07-01")]}}
    shares = ch._shares(f)
    assert shares["value"] == 428 and "weighted-average diluted" in shares["basis"]


def test_basic_shares_win_over_diluted():
    # Diluted counts convertible notes as shares; the notes are already subtracted as debt.
    f = facts(units=[row("2026-09-30", 1)])
    g = f["facts"]["us-gaap"]
    g["WeightedAverageNumberOfDilutedSharesOutstanding"] = {"units": {"shares": [row("2026-09-30", 428, start="2026-07-01")]}}
    g["WeightedAverageNumberOfSharesOutstandingBasic"] = {"units": {"shares": [row("2026-09-30", 400, start="2026-07-01")]}}
    shares = ch._shares(f)
    assert shares["value"] == 400 and "weighted-average basic" in shares["basis"]


def test_wording_has_no_scores_or_recommendations():
    f = facts(units=[row("2026-09-30", 1000)], cash=[row("2026-09-30", 2e6)], shares=[row("2026-09-30", 4e6)])
    text = repr(build(f)).lower()
    for word in ("buy", "sell", "undervalued", "overvalued", "attractive", "signal", "score", "recommend", "confidence"):
        assert not re.search(rf"\b{word}", text), word


def test_collector_is_off_in_tests_and_never_raises(monkeypatch):
    assert ch.collect_crypto_holdings("MSTR") is None
    monkeypatch.setenv("CHAINSTOX_CRYPTO_HOLDINGS", "1")
    monkeypatch.setattr("data_sources.sec_company._company_record", lambda t: (_ for _ in ()).throw(RuntimeError("down")))
    monkeypatch.setattr("data_sources.operational_evidence.load_operational_evidence", lambda t: (_ for _ in ()).throw(ValueError("bad")))
    assert ch.collect_crypto_holdings("MSTR") is None


def test_registry_has_verifiable_mstr_entry():
    from data_sources.operational_evidence import load_operational_evidence
    entries = [e for e in load_operational_evidence("MSTR") if e.metric == "btc_held"]
    assert entries and entries[0].unit == "BTC" and entries[0].source_type == "issuer_8k"
    assert entries[0].verification_status == "DOCUMENTARY_VERIFIED"
