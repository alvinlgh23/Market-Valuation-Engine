"""Checklist P4: company judgment card logic (no network)."""
import datetime as dt

import pandas as pd

import company_verdict as cv
from signal_history import SignalStore, observation


def environment(**directions):
    base = {"semis_cycle": -1, "usd": 1, "long_rates": 0, "volatility": 0, "credit": -1}
    base.update(directions)
    factors = {key: {"state": {1: "Rising", 0: "Flat", -1: "Falling"}[value], "direction": value, "readings": {}} for key, value in base.items()}
    factors["yen_carry"] = {"state": "Stable", "direction": 0, "readings": {"carry_state": "STABLE"}}
    return {"factors": factors, "contradictions": [], "risk_regime": {"regime": "Healthy Rotation"}, "as_of": "2026-11-04"}


def test_macro_axis_counts_only_confirmed_and_skips_downgraded(monkeypatch):
    validation = {"results": {"FABLESS_SEMICONDUCTOR": {
        "semis_cycle": {"status": "CONFIRMED"}, "usd": {"status": "CONFIRMED"}, "volatility": {"status": "CONFIRMED"},
        "long_rates": {"status": "WEAK"}, "yen_carry": {"status": "WEAK"}}}}
    import exposure_map
    monkeypatch.setattr(exposure_map, "load_validation", lambda path=None: validation)
    result = cv.macro_axis("FABLESS_SEMICONDUCTOR", environment())
    assert result["state"] == "Headwind"
    assert result["detail"]["confirmed_headwinds"] == 2 and result["detail"]["confirmed_tailwinds"] == 0
    assert all(row["factor"] != "yen_carry" for row in result["detail"]["exposures"])
    tail = cv.macro_axis("FABLESS_SEMICONDUCTOR", environment(semis_cycle=1, usd=-1))
    assert tail["state"] == "Tailwind"
    validation["results"]["FABLESS_SEMICONDUCTOR"]["usd"]["status"] = "DOWNGRADED"
    assert all(row["factor"] != "usd" for row in cv.macro_axis("FABLESS_SEMICONDUCTOR", environment())["detail"]["exposures"])


def test_carry_switch_fires_only_for_liquidity_sensitive_archetypes(monkeypatch):
    import exposure_map
    monkeypatch.setattr(exposure_map, "load_validation", lambda path=None: {})
    env = environment()
    env["factors"]["yen_carry"]["readings"]["carry_state"] = "UNWIND_RISK"
    assert cv.macro_axis("FABLESS_SEMICONDUCTOR", env)["detail"]["carry_switch"]
    assert cv.macro_axis("UTILITY_INFRASTRUCTURE", env)["detail"]["carry_switch"] is None


def test_flow_axis_requires_persistence(tmp_path):
    store = SignalStore(tmp_path)
    days = pd.bdate_range("2025-01-01", periods=120)
    values = [0.0] * 100 + [0.5] * 20             # last 20 observations in the top bucket
    store.append([observation("sector.XLV.rel_3m", day, value + index * 1e-6, source="t", source_state="BACKFILL") for index, (day, value) in enumerate(zip(days, values))])
    result = cv.flow_axis("LLY", "XLV", "test", store, 0.08, removed={"rel_1m"})
    assert result["state"] == "Money flowing in" and result["detail"]["persistence_of_10"] >= 6
    assert result["detail"]["basis"] == "rel_3m"
    assert "leads XLV by 8.0%" in result["evidence"][1]
    assert cv.flow_axis("LLY", "XLV", "test", store, 0.08, removed={"rel_1m", "rel_3m", "rel_6m"})["state"] == "No informative flow signal"
    flip = SignalStore(tmp_path / "flip")
    flip.append([observation("sector.XLV.rel_3m", day, (0.5 if index % 2 else -0.5) + index * 1e-6, source="t", source_state="BACKFILL") for index, day in enumerate(days)])
    assert cv.flow_axis("LLY", "XLV", "test", flip, None, removed={"rel_1m"})["state"] == "Mixed (not persistent)"
    assert cv.flow_axis("LLY", None, "none", store, None)["state"] == "No sector mapping"


def report(status, **extra):
    base = {"company": {"current_market_price": 100.0}, "discount_rate": {"equity_risk_premium": 0.045, "wacc": 0.09},
            "scenarios": {name: {"fair_value_per_share": value} for name, value in (("bear", 60.0), ("base", 80.0), ("bull", 110.0))},
            "reverse_dcf": {"status": status, **extra}}
    return base


def test_valuation_axis_reads_priced_growth_first():
    converged = cv.valuation_axis(report("CONVERGED", converged=True, required_5y_revenue_cagr=0.30), 0.10, 0.12, -0.008, None)
    assert converged["state"] == "Price implies more growth than observed/consensus"
    above = cv.valuation_axis(report("NO_ECONOMIC_SOLUTION", high_case_value=75.0, low_case_value=20.0), 0.6, 0.7, None, None)
    assert above["state"] == "Price implies growth above what the model can reach"
    below = cv.valuation_axis(report("NO_ECONOMIC_SOLUTION", high_case_value=300.0, low_case_value=150.0), 0.0, 0.0, None, None)
    assert below["state"] == "Price implies contraction beyond the model's floor"
    withheld = cv.valuation_axis({"company": {}, "reverse_dcf": {}, "data_quality": {"reason": "FCFF cannot be reconciled."}}, None, None, None, None)
    assert withheld["state"] == "Fair value withheld" and withheld["missing"] == ["FCFF cannot be reconciled."]
    assert converged["detail"]["fixed_erp"] == 0.045 and converged["detail"]["implied_erp"] == -0.008


def test_withheld_fair_value_says_why_in_plain_words():
    """Checklist 11.5: banks, ADR units and cash-flow checks get an investor-readable reason; the model text stays in detail."""
    bank = cv.valuation_axis({"company": {}, "company_type": "Financial Institution", "reverse_dcf": {},
                              "data_quality": {"status": "INSUFFICIENT_FOR_FAIR_VALUE", "reason": "Debt and interest are operating inputs."}}, None, None, None, None)
    assert bank["missing"][0].startswith("Banks and lenders are valued on book value") and bank["detail"]["model_reason"] == "Debt and interest are operating inputs."
    adr = cv.valuation_axis({"company": {}, "reverse_dcf": {}, "data_quality": {"status": "SECURITY_UNIT_AMBIGUITY", "reason": "TWD vs USD"}}, None, None, None, None)
    assert "ADR" in adr["missing"][0]
    gap = cv.valuation_axis({"company": {}, "reverse_dcf": {}, "data_quality": {"status": "FAILED_FCFF_RECONCILIATION", "missing": ["stock-based compensation"], "reason": "x"}}, None, None, None, None)
    assert "stock-based compensation" in gap["missing"][0] and "zero" in gap["missing"][0]
    mismatch = cv.valuation_axis({"company": {}, "reverse_dcf": {}, "data_quality": {"status": "FAILED_FCFF_RECONCILIATION", "missing": [], "reason": "x"}}, None, None, None, None)
    assert mismatch["missing"][0].startswith("Two independent measures")


def two_base_report(primary_cagr, alternate_cagr):
    shown = report("CONVERGED", converged=True, required_5y_revenue_cagr=primary_cagr)
    shown["data_quality"] = {"status": "CASH_FLOW_MEASURES_DIFFER", "reason": "two measures differ"}
    shown["cash_flow_bases"] = {"gap_pct": 0.28, "operating_profit_base": 9.3e9, "cash_flow_statement_base": 6.7e9,
                                "alternate": {"reverse_dcf": {"status": "CONVERGED", "converged": True, "required_5y_revenue_cagr": alternate_cagr},
                                              "fair_value": {}, "scenarios": {"bear": 50.0, "base": 70.0, "bull": 95.0}}}
    return shown


def test_two_cash_flow_bases_publish_only_a_reading_that_holds_on_both():
    """Checklist 12.1: same reading on both bases -> published with the range and one step less confidence."""
    same = cv.valuation_axis(two_base_report(0.325, 0.386), 0.10, 0.16, None, None)
    assert same["state"] == "Price implies more growth than observed/consensus" and same["confidence"] == "LOW"
    assert "+32.5% to +38.6%" in same["evidence"][0] and "holds on both bases" in same["evidence"][1]
    assert same["detail"]["fair_value"]["base"] == 80.0
    assert same["detail"]["cash_flow_bases"]["fair_value"]["cash_flow_statement"]["base"] == 70.0
    split = cv.valuation_axis(two_base_report(0.147, 0.013), 0.139, 0.159, None, None)
    assert split["state"] == "Depends on which cash-flow measure" and split["confidence"] == "LOW"
    assert split["detail"]["fair_value"] == {} and split["missing"][0].startswith("No single fair value")
    assert "+1.3% to +14.7%" in split["evidence"][0]


def test_next_year_is_the_fiscal_year_still_mostly_ahead():
    today = dt.date(2026, 11, 24)
    # AMAT: the year ending October 2027 has barely started, so it is next year ("0y"), not October 2028.
    assert cv.forward_fiscal_year(dt.date(2027, 10, 25), today) == ("0y", dt.date(2027, 10, 25))
    # AMD: one month of December 2026 is left, so next year is the one ending December 2027 ("+1y").
    assert cv.forward_fiscal_year(dt.date(2026, 12, 27), today) == ("+1y", dt.date(2027, 12, 27))
    # Exactly half a year ahead still counts as the current year; without the year end the old choice stays.
    assert cv.forward_fiscal_year(today + dt.timedelta(days=183), today)[0] == "0y"
    assert cv.forward_fiscal_year(today + dt.timedelta(days=182), today)[0] == "+1y"
    assert cv.forward_fiscal_year(None, today) == ("+1y", None)
    assert cv.forward_fiscal_year(dt.date(2028, 2, 29), dt.date(2028, 2, 1))[1] == dt.date(2029, 2, 28)
    axis = cv.expectations_axis({"eps_trend_next_year": {"current": 1.1, "90daysAgo": 1.0}, "revisions_up_30d": 7, "revisions_down_30d": 0,
                                 "revenue_growth_next_year": 0.393, "analysts_next_year": 30, "forward_fiscal_year_end": "2027-10-25"})
    assert "next fiscal year (fiscal year ending Oct 2027) +39.3%" in axis["evidence"][1]


def test_expectations_and_fundamentals_axes():
    rising = cv.expectations_axis({"eps_trend_next_year": {"current": 1.1, "90daysAgo": 1.0}, "revisions_up_30d": 7, "revisions_down_30d": 0, "revenue_growth_next_year": 0.2, "analysts_next_year": 30})
    assert rising["state"] == "Estimates rising"
    assert cv.expectations_axis({"error": "timeout"})["state"] == "Consensus data unavailable"
    improving = cv.fundamentals_axis({"financial_translation": {"revenue": {"state": "POSITIVE"}, "margin": {"state": "POSITIVE"}, "capital": {"state": "NEGATIVE"}}})
    assert improving["state"] == "Improving"
    assert cv.fundamentals_axis({"financial_translation": {"revenue": {"state": "INSUFFICIENT_EVIDENCE"}}})["state"] == "Trajectory not established"


def test_contradictions_and_catalysts():
    axes = {
        "flow": cv.axis("Money flowing in", direction="weakening", detail={"company_vs_sector_3m": -0.10}),
        "valuation": cv.axis("Price implies growth above what the model can reach"),
        "macro": cv.axis("Headwind"),
        "crowding": cv.axis("High Chase Risk"),
        "expectations": cv.axis("Estimates rising"),
        "fundamentals": cv.axis("Improving"),
    }
    env = {"contradictions": [{"factors": ["liquidity"], "text": "liquidity split"}, {"factors": ["oil"], "text": "oil split"}]}
    found = cv.contradictions(axes, env, {"liquidity"})
    assert any("lags it by 10.0%" in item for item in found)
    assert any("headwind" in item for item in found) and any("crowded" in item for item in found)
    assert "liquidity split" in found and "oil split" not in found
    today = dt.date(2026, 11, 20)
    assert cv.next_catalysts("2026-11-18", {"date": "2026-12-09"}, today) == {"earnings": None, "last_earnings": "2026-11-18", "fomc": "2026-12-09"}
    assert cv.next_catalysts("2027-02-02", None, today)["earnings"] == "2027-02-02"


def test_fomc_parser_returns_the_next_meeting():
    html = ('<h4>2026 FOMC Meetings</h4><div class="fomc-meeting__month"><strong>October</strong></div><div class="fomc-meeting__date">27-28</div>'
            '<div class="fomc-meeting__month"><strong>December</strong></div><div class="fomc-meeting__date">8-9*</div>'
            '<h4>2027 FOMC Meetings</h4><div class="fomc-meeting__month"><strong>January</strong></div><div class="fomc-meeting__date">26-27</div>')
    assert cv.parse_fomc(html, dt.date(2026, 11, 20))["date"] == "2026-12-09"
    assert cv.parse_fomc(html, dt.date(2026, 12, 10))["date"] == "2027-01-27"
    assert cv.parse_fomc("", dt.date(2026, 11, 20))["date"] is None


def test_changes_are_measured_against_the_last_recorded_card(tmp_path):
    store = SignalStore(tmp_path)
    first = {"flow": cv.axis("Neutral"), "macro": cv.axis("Headwind")}
    assert cv.record_verdict("NVDA", first, store, "2026-11-10") == 2
    second = {"flow": cv.axis("Money flowing out"), "macro": cv.axis("Headwind")}
    changes = cv.changes_since_last("NVDA", second, store, "2026-11-20")
    assert changes == [{"axis": "flow", "from": "Neutral", "to": "Money flowing out", "since": "2026-11-10", "origin": "COMPANY"}]
    assert cv.record_verdict("NVDA", second, store, "2026-11-10") == 0  # append-only


def test_reading_history_says_how_long_a_reading_has_held(tmp_path):
    store = SignalStore(tmp_path)
    cv.record_verdict("NVDA", {"flow": cv.axis("Neutral"), "macro": cv.axis("Headwind")}, store, "2026-11-10")
    cv.record_verdict("NVDA", {"flow": cv.axis("Money flowing out"), "macro": cv.axis("Headwind")}, store, "2026-11-12")
    cv.record_verdict("NVDA", {"flow": cv.axis("Money flowing out"), "macro": cv.axis("Headwind")}, store, "2026-11-13")
    now = {"flow": cv.axis("Money flowing out"), "macro": cv.axis("Headwind"), "valuation": cv.axis("Fair value withheld")}
    history = cv.reading_history("NVDA", now, store, "2026-11-20")
    assert history["flow"] == {"since": "2026-11-12", "since_first_record": False, "last_checked": "2026-11-13",
                               "previous": {"state": "Neutral", "last_shown": "2026-11-10", "origin": "COMPANY"}}
    assert history["macro"]["since"] == "2026-11-10" and history["macro"]["since_first_record"] and history["macro"]["previous"] is None
    # A reading no recorded card showed starts today; the last different one is the one before it.
    assert history["valuation"] == {"since": "2026-11-20", "since_first_record": False, "last_checked": None, "previous": None}
    changed = cv.reading_history("NVDA", {"flow": cv.axis("Money flowing in")}, store, "2026-11-20")["flow"]
    assert changed["since"] == "2026-11-20" and changed["previous"]["state"] == "Money flowing out" and changed["previous"]["last_shown"] == "2026-11-13"


def test_sector_mapping_prefers_engine_candidates():
    assert cv.sector_etf_for("NVDA", "Technology")[0] == "SMH"
    assert cv.sector_etf_for("ZZZZ", "Healthcare")[0] == "XLV"
    assert cv.sector_etf_for("ZZZZ", None)[0] is None


def test_valuation_axis_reads_the_phased_headline():
    base = report("CONVERGED", converged=True, required_5y_revenue_cagr=0.30)
    base["fair_value"] = {"method": "PHASED", "extended_weight": 0.4, "observed_growth": 0.22, "type_cap": 0.18, "phase_in_band": 0.10,
                          "fair_value": {"bear": 70.0, "base": 95.0, "bull": 130.0},
                          "reverse_dcf": {"status": "CONVERGED", "converged": True, "required_5y_revenue_cagr": 0.20}}
    result = cv.valuation_axis(base, 0.22, 0.20, None, None)
    assert result["detail"]["fair_value"] == {"bear": 70.0, "base": 95.0, "bull": 130.0}
    assert result["detail"]["implied_5y_revenue_cagr"] == 0.20 and result["detail"]["ten_year_weight"] == 0.4
    assert "ten-year (40%)" in result["detail"]["notes"][0]


def test_reversed_volatility_is_context_not_a_headwind(monkeypatch):
    """Checklist 10.5: high VIX preceded better returns, so it is shown but not counted."""
    validation = {"results": {"FABLESS_SEMICONDUCTOR": {"volatility": {"status": "CONFIRMED"}, "semis_cycle": {"status": "CONFIRMED"}, "usd": {"status": "CONFIRMED"}}}}
    import exposure_map
    monkeypatch.setattr(exposure_map, "load_validation", lambda path=None: validation)
    monkeypatch.setattr(cv, "reversed_signals", lambda: {"vix_score"})
    result = cv.macro_axis("FABLESS_SEMICONDUCTOR", environment(volatility=1, semis_cycle=1, usd=-1))
    assert result["state"] == "Tailwind"                              # volatility rising would otherwise be a headwind
    assert result["detail"]["confirmed_headwinds"] == 0
    assert any("not counted as a headwind" in line for line in result["detail"]["context_only"])
    monkeypatch.setattr(cv, "reversed_signals", lambda: set())
    assert cv.macro_axis("FABLESS_SEMICONDUCTOR", environment(volatility=1, semis_cycle=1, usd=-1))["detail"]["confirmed_headwinds"] == 1


def test_fx_moves_reports_each_currency_and_none_when_missing(monkeypatch):
    """Checklist 10.9: home-currency moves for a global audience."""
    views = {"EUR": {"home_per_usd_3m_change": 0.064}, "JPY": {"error": "JPY=X history unavailable"}}
    monkeypatch.setattr(cv, "home_currency_view", lambda code: views[code])
    result = cv.fx_moves(("EUR", "JPY"))
    assert result["home_per_usd_change"] == {"EUR": 0.064, "JPY": None}


def test_bank_reading_compares_implied_and_latest_roe():
    """Checklist 12.2."""
    bank = {"status": "AVAILABLE", "price_to_book": 1.54, "latest_roe": 0.057, "implied_roe": 0.218, "cost_of_equity": 0.15, "beta": 2.24, "method": "m"}
    high = cv.valuation_axis({"bank_implied_roe": bank}, None, None, None, None)
    assert high["state"] == "Price implies higher ROE than the bank earns" and "21.8%" in high["evidence"][0]
    assert cv.valuation_axis({"bank_implied_roe": {**bank, "implied_roe": 0.116, "latest_roe": 0.106}}, None, None, None, None)["state"] == "Price roughly matches the bank's ROE"
    assert cv.valuation_axis({"bank_implied_roe": {**bank, "implied_roe": 0.08, "latest_roe": 0.15}}, None, None, None, None)["state"] == "Price implies lower ROE than the bank earns"


def test_adr_figures_convert_to_the_quoted_share():
    """Checklist 12.3: a company-level valuation in TWD is read against the USD ADR price."""
    twd = report("NO_ECONOMIC_SOLUTION", high_case_value=7000.0, low_case_value=1000.0)
    twd["company"]["current_market_price"] = 10_000.0
    twd["unit_bridge"] = {"quote_per_model_share": 0.03}
    axis = cv.valuation_axis(twd, 0.3, 0.25, None, None)
    assert axis["detail"]["price"] == 300.0 and axis["detail"]["fair_value"]["base"] == 80.0 * 0.03
    assert "1.4x what even 50% first-year growth justifies (210.00 vs 300.00)" in axis["evidence"][0]
    assert abs(axis["detail"]["price_to_max_case"] - 300 / 210) < 1e-9


def test_fundamentals_follow_the_latest_quarter_and_fall_back_to_the_profile():
    quarterly = {"status": "AVAILABLE", "summary": "Quarter to Sep 2026: sales +17% from a year earlier.",
                 "change": {"state": "IMPROVING", "label": "Improving", "reasons": ["operating margin up 3.1 points"]},
                 "health": {"state": "FAIR", "label": "Fair", "reason": "net debt 2.1x EBITDA"}}
    axis = cv.fundamentals_axis(None, None, quarterly)
    assert axis["state"] == "Improving" and axis["detail"]["basis"] == "latest quarterly report"
    assert axis["evidence"][0].startswith("Quarter to Sep 2026") and "operating margin up 3.1 points" in axis["evidence"][1]
    flat = cv.fundamentals_axis(None, None, {**quarterly, "change": {"state": "NO_CHANGE", "label": "No change", "reasons": []}})
    assert flat["state"] == "No change"
    profile = {"financial_translation": {"revenue": {"state": "NEGATIVE"}, "margin": {"state": "NEGATIVE"}}}
    unknown = {**quarterly, "change": {"state": "UNKNOWN", "label": "Not enough data", "reasons": []}}
    assert cv.fundamentals_axis(profile, None, unknown)["state"] == "Deteriorating"
    assert cv.fundamentals_axis(profile, None, {"status": "UNAVAILABLE"})["state"] == "Deteriorating"


def test_valuation_band_compares_five_year_growth_with_two_and_three_year_references():
    band = {"consensus_2y": 0.12, "history_3y": 0.08}
    assert cv.band_reading(0.20, band) == "Price implies more growth than observed/consensus"     # above both + 5 points
    assert cv.band_reading(0.02, band) == "Price implies less growth than observed/consensus"     # below both - 5 points
    assert cv.band_reading(0.10, band) == "Price roughly matches observed/consensus growth"
    assert cv.band_reading(0.16, band) == "Price roughly matches observed/consensus growth"       # within 5 points of the higher one
    assert cv.band_reading(0.20, {"consensus_2y": None, "history_3y": 0.08}) == "Price implies more growth than observed/consensus"
    assert cv.reference_text(None, None, band) == "analysts expect +12.0% a year over the next two years and the last three years grew +8.0% a year"
    assert cv.growth_band_from({"revenue_cagr_2y_consensus": None, "revenue_cagr_3y_history": None}) is None


def test_two_year_consensus_and_three_year_history():
    assert abs(cv.consensus_two_year_cagr({"yearAgoRevenue": 100.0}, {"avg": 121.0}) - 0.10) < 1e-12
    assert cv.consensus_two_year_cagr({}, {"avg": 121.0}) is None
    annual = pd.DataFrame({"2025": [133.1], "2024": [121.0], "2023": [110.0], "2022": [100.0]}, index=["Total Revenue"])
    assert abs(cv.history_cagr(annual) - 0.10) < 1e-9
    assert cv.history_cagr(annual.iloc[:, :3]) is None


def test_a_reading_that_moved_because_the_rules_moved_is_not_news(tmp_path):
    assert cv.change_origin("company_verdict@2026-11-24", "company_verdict@2026-11-24") == "COMPANY"
    assert cv.change_origin("company_verdict@2026-11-24", "company_verdict@2026-12-01") == "RULES"
    assert cv.change_origin("company_verdict", "company_verdict@2026-11-24") == "UNKNOWN"
    store = SignalStore(tmp_path)
    store.append([observation("verdict.V.valuation", "2026-11-21", label="Fair value withheld", source="company_verdict", source_state="LIVE")])
    change = cv.changes_since_last("V", {"valuation": {"state": "Price implies more growth than observed/consensus"}}, store, "2026-11-25")
    assert change[0]["origin"] == "UNKNOWN"
    cv.record_verdict("V", {"valuation": {"state": "Price implies more growth than observed/consensus"}}, store, "2026-11-25")
    assert store.rows("verdict.V.valuation")[-1]["source"] == cv.VERDICT_SOURCE



def test_the_stretch_above_the_ceiling_is_recorded_and_summarised(tmp_path, monkeypatch):
    store = SignalStore(tmp_path)
    axes = {"valuation": {"state": "Price implies growth above what the model can reach", "detail": {"price_to_max_case": 3.2}},
            "flow": {"state": "Money flowing in", "detail": {}}}
    cv.record_verdict("NVDA", axes, store, "2026-11-25")
    assert store.rows("verdict.NVDA.valuation")[-1]["value"] == 3.2
    assert store.rows("verdict.NVDA.flow")[-1]["value"] is None
    watchlist = tmp_path / "watchlist.json"
    watchlist.write_text('{"tickers": ["NVDA"]}')
    monkeypatch.setattr(cv, "WATCHLIST_PATH", watchlist)
    assert cv.watchlist_summary(store)[0]["price_to_max_case"] == 3.2


def test_sp500_members_map_by_gics_before_yahoo(tmp_path, monkeypatch):
    cache = tmp_path / ".cache" / "market_earnings"
    cache.mkdir(parents=True)
    (cache / "members.json").write_text('[{"symbol": "UBER", "sector": "Industrials"}, {"symbol": "BRK.B", "sector": "Financials"}]')
    monkeypatch.setattr(cv, "ROOT", tmp_path)
    import business_groups
    monkeypatch.setattr(business_groups, "DATA_PATH", tmp_path / "no-groups.json")   # the rule-based path alone
    assert cv.sector_etf_for("UBER", "Technology")[0] == "XLI"
    assert cv.sector_etf_for("BRK-B", None)[0] == "XLF"
    assert cv.sector_etf_for("SHOP", "Technology") == ("XLK", "proxy from Yahoo sector 'Technology'")   # outside the S&P 500
    assert cv.sector_etf_for("TSM", "Technology")[0] == "SMH"   # the sector engine's own list still comes first


def test_software_reads_against_igv_and_the_narrowest_list_wins(tmp_path, monkeypatch):
    """Owner-approved 2026-12-01: XLK is mostly chips and mega caps, so software names read against IGV."""
    import business_groups
    monkeypatch.setattr(business_groups, "DATA_PATH", tmp_path / "no-groups.json")   # the rule-based path alone
    cache = tmp_path / ".cache" / "market_earnings"
    cache.mkdir(parents=True)
    (cache / "members.json").write_text('[{"symbol": "PLTR", "sector": "Information Technology"}, {"symbol": "AAPL", "sector": "Information Technology"}]')
    monkeypatch.setattr(cv, "ROOT", tmp_path)
    assert cv.sector_etf_for("MSFT", "Technology")[0] == "IGV"     # on both the XLK and IGV lists: the narrower one
    assert cv.sector_etf_for("CRM", "Technology")[0] == "IGV"
    assert cv.sector_etf_for("PANW", "Technology")[0] == "CIBR"
    assert cv.sector_etf_for("NET", "Technology", "Software - Infrastructure")[0] == "CIBR"   # its list beats the industry
    assert cv.sector_etf_for("NVDA", "Technology")[0] == "SMH"
    assert cv.sector_etf_for("AAPL", "Technology")[0] == "XLK"     # only on a broad list
    assert cv.sector_etf_for("PLTR", "Technology", "Software - Infrastructure")[0] == "IGV"   # industry before GICS
    assert cv.sector_etf_for("PLTR", "Technology")[0] == "XLK"     # no industry known: GICS as before
    assert cv.sector_etf_for("ZZZZ", "Technology", "Software - Application") == ("IGV", "Yahoo industry 'Software - Application' (software reads against the software ETF)")
    assert cv.VERDICT_RULES_VERSION >= "2026-12-01"


def test_flow_evidence_says_when_breadth_is_older_than_prices(tmp_path):
    store = SignalStore(tmp_path)
    start = dt.date(2026, 6, 1)
    store.append([observation("sector.IGV.rel_1m", (start + dt.timedelta(days=i)).isoformat(), -0.05 + i * 0.0001, source="t", source_state="LIVE") for i in range(80)])
    last = (start + dt.timedelta(days=79)).isoformat()
    axis = cv.flow_axis("MSFT", "IGV", "test", store, None, {"as_of": "2026-08-01", "breadth_50": 0.2}, set())
    assert axis["detail"]["relative_strength_as_of"] == last
    assert "IGV (measured to 2026-08-01)" in axis["evidence"][1]
    same = cv.flow_axis("MSFT", "IGV", "test", store, None, {"as_of": last, "breadth_50": 0.2}, set())
    assert same["evidence"][1].startswith("IGV: ")


def test_fast_growth_references_fade_over_five_years():
    """20.3: a reference fades in a straight line to 2.5% by year five."""
    assert abs(cv.faded_five_year(0.834) - 0.4002) < 1e-3
    assert abs(cv.faded_five_year(0.05) - 0.0375) < 1e-3
    assert abs(cv.faded_five_year(0.025) - 0.025) < 1e-9
    band = cv.growth_band_from({"revenue_cagr_2y_consensus": 0.834, "revenue_cagr_3y_history": 1.0})
    # +36% against +40% / +47% faded: in line, not "priced low" as against the raw +83% / +100%.
    assert cv.band_reading(0.356, band) == "Price roughly matches observed/consensus growth"
    assert cv.band_reading(0.356, {"consensus_2y": 0.834, "history_3y": 1.0}) == "Price implies less growth than observed/consensus"


def test_a_reading_that_only_just_crossed_the_line_is_held():
    """20.2: within 3 points of a line the previous reading under the same rules is kept."""
    band = {"consensus_2y": 0.10, "history_3y": 0.10, "consensus_2y_faded": 0.10, "history_3y_faded": 0.10}
    near = {"state": "Price implies more growth than observed/consensus", "evidence": ["x"], "detail": {"implied_5y_revenue_cagr": 0.16, "growth_band": band}}
    held = cv.steady_reading(near, "Price roughly matches observed/consensus growth")
    assert held["state"] == "Price roughly matches observed/consensus growth" and held["detail"]["unheld_state"] == near["state"]
    far = {**near, "detail": {"implied_5y_revenue_cagr": 0.25, "growth_band": band}}
    assert cv.steady_reading(far, "Price roughly matches observed/consensus growth")["state"] == near["state"]
    assert cv.steady_reading(near, None)["state"] == near["state"]
    ceiling = {"state": "Price implies growth above what the model can reach", "evidence": ["x"], "detail": {"price_to_max_case": 1.06}}
    assert "Only just above the model's reach" in cv.steady_reading(ceiling, None)["evidence"][1]


def test_conclusion_says_when_price_and_business_disagree():
    card = {"axes": {
        "fundamentals": {"state": "Improving", "detail": {"quarterly": {"revenue_yoy": 1.06, "margin_change": 0.054}}},
        "expectations": {"state": "Estimates rising", "detail": {"revisions_up_30d": 7, "revisions_down_30d": 0}},
        "valuation": {"state": "Price roughly matches observed/consensus growth",
                      "detail": {"price": 149.3, "implied_5y_revenue_cagr": 0.356, "growth_band": {"consensus_2y_faded": 0.40, "history_3y_faded": 0.47}}}},
        "price_reading": {"kind": "company", "price_change": -0.415, "parts": {"company": -0.242}}}
    result = cv.company_conclusion(card)
    assert result["business"] == "BETTER" and result["agreement"] == "OPPOSED"
    assert result["sentences"][0].startswith("The business is getting better: sales +106% from a year earlier")
    assert "fell 42% over three months; most of it came from the company itself (−24%)" in result["sentences"][1]
    assert result["sentences"][2].startswith("The price and the business point in opposite directions")
    assert "about in line with what analysts' and past growth imply once they fade (+40% to +47%)" in result["sentences"][3]
    outside = cv.company_conclusion({**card, "price_reading": {"kind": "noise", "outside_driver": "macro", "price_change": -0.13, "parts": {}}})
    assert outside["agreement"] == "OUTSIDE" and "says little about the business" in outside["sentences"][2]
    assert cv._signed(-0.002) == "0%" and cv.business_direction(None, None) == "UNKNOWN"


def test_walkthrough_conclusion_names_both_halves_and_carries_the_fit_caveat():
    """Walkthrough 2026-11-26: CRM read "mixed" next to a "Deteriorating" axis, and claimed the move said little
    about the business while the price split explained a quarter of weekly moves."""
    card = {"axes": {"fundamentals": {"state": "Deteriorating", "detail": {"quarterly": {"revenue_yoy": 0.11, "margin_change": -0.014}}},
                     "expectations": {"state": "Estimates rising", "detail": {"revisions_up_30d": 2, "revisions_down_30d": 1}},
                     "valuation": {"state": "Fair value withheld", "detail": {}}},
            "price_reading": {"kind": "noise", "price_change": -0.13, "parts": {}, "outside_driver": "macro", "confidence": "LOW",
                              "low_fit_note": "The model explains only 25% of weekly moves; treat the split as rough."}}
    text = " ".join(cv.company_conclusion(card)["sentences"])
    assert text.startswith("The filings weakened but analysts are raising estimates:")
    assert "If that split holds, the move says little about the business itself." in text
    assert "Read that split with care: the model explains only 25% of weekly moves" in text


def test_a_company_part_larger_than_the_move_names_what_offset_it_and_a_watch_move_only_leans():
    """Walkthrough 2026-11-26: META rose 2% with its own part +21% and macro -18.5%; a 1-2x move is a lean."""
    card = {"axes": {"fundamentals": {"state": "Deteriorating", "detail": {"quarterly": {"revenue_yoy": 0.26, "margin_change": -0.2}}},
                     "expectations": {"state": "Estimates stable or mixed", "detail": {"revisions_up_30d": 22, "revisions_down_30d": 22}},
                     "valuation": {"state": "Fair value withheld", "detail": {}}},
            "price_reading": {"kind": "watch", "price_change": 0.021, "confidence": "MODERATE", "top_macro": "Credit risk appetite",
                              "parts": {"macro": -0.185, "market": -0.009, "sector": 0.003, "company": 0.212}}}
    result = cv.company_conclusion(card)
    text = " ".join(result["sentences"])
    assert "The company's own part was +21%; macro conditions (mainly credit risk appetite) pulled the other way (−18%)." in text
    assert "part of it" not in text
    assert result["agreement"] == "LEANS_OPPOSED" and "a lean, not a clear disagreement" in text


def test_macro_axis_explains_a_large_unconfirmed_macro_part_in_the_price():
    card = {"axes": {"macro": {"state": "No confirmed exposure has a current reading", "evidence": []}},
            "price_reading": {"parts": {"macro": -0.185}, "top_macro": "Credit risk appetite"}}
    cv.link_macro_axis_to_drivers(card)
    assert card["axes"]["macro"]["evidence"][-1].startswith("Over the last 3 months the price moved with credit risk appetite (−18%)")
    small = {"axes": {"macro": {"state": "Mixed", "evidence": []}}, "price_reading": {"parts": {"macro": -0.02}}}
    cv.link_macro_axis_to_drivers(small)
    assert small["axes"]["macro"]["evidence"] == []


def test_a_large_move_after_the_weekly_window_is_stated():
    card = {"axes": {"fundamentals": {"state": "Improving", "detail": {}}, "expectations": {"state": "Estimates rising", "detail": {}},
                     "valuation": {"state": "Fair value withheld", "detail": {}}},
            "price_reading": {"kind": "company", "price_change": -0.41, "confidence": "MODERATE", "parts": {"company": -0.24, "macro": -0.1, "market": -0.05, "sector": -0.02}},
            "attribution": {"recent_move": {"since_window_end": {"from": "2026-11-20", "to": "2026-11-25", "stock_change": 0.189, "spy_change": 0.039}}}}
    result = cv.company_conclusion(card)
    assert "Since 20 Nov, when that window ends, the price has moved +19% against the S&P 500's +4%; this is not yet in the split." in result["sentences"]
    assert result["short"]["price"].endswith("; then +19% since 20 Nov")
    card["attribution"]["recent_move"]["since_window_end"]["stock_change"] = 0.02
    assert "since" not in cv.company_conclusion(card)["short"]["price"]


def test_range_text_never_reads_x_to_x():
    assert cv._range_text(5.61, 5.64, lambda v: f"{v:.1f}x") == "5.6x"
    assert cv._range_text(5.6, 6.1, lambda v: f"{v:.1f}x") == "5.6x to 6.1x"


def test_short_business_line_names_flat_filings_when_only_estimates_moved():
    reading = {"kind": "noise", "price_change": -0.01, "parts": {}}
    assert cv._short_lines("BETTER", reading, {}, None, "No change")["business"] == "Filings steady; analysts raising estimates"
    assert cv._short_lines("BETTER", reading, {}, None, "Improving")["business"] == "Business getting better"


def test_unfiled_newer_results_are_named_on_the_fundamentals_reading():
    card = {"axes": {"fundamentals": {"missing": [], "detail": {"quarterly": {"status": "AVAILABLE", "quarter": "2026-07-26",
                                                                               "newer_quarter_reported": "2026-10-26"}}}},
            "next_catalysts": {"last_earnings": None}}
    cv.mark_unfiled_results(card)
    quarterly = card["axes"]["fundamentals"]["detail"]["quarterly"]
    assert quarterly["newer_results_unfiled"] == "2026-10-26"
    assert "not in the statements yet" in card["axes"]["fundamentals"]["missing"][0]
    fresh = {"axes": {"fundamentals": {"detail": {"quarterly": {"status": "AVAILABLE", "quarter": "2026-09-30"}}}},
             "next_catalysts": {"last_earnings": "2026-10-28"}}
    cv.mark_unfiled_results(fresh)
    assert "newer_results_unfiled" not in fresh["axes"]["fundamentals"]["detail"]["quarterly"]


def test_a_stored_business_group_picks_the_benchmark_first(tmp_path, monkeypatch):
    """Mock v2: grouped by description -> the group's ETF; unclear -> the rule-based benchmark."""
    import json
    import business_groups
    path = tmp_path / "groups.json"
    path.write_text(json.dumps({"version": "test@1/abc", "groups": {key: {"name": v["name"], "etf": v["etf"], "anchors": v["anchors"]} for key, v in business_groups.GROUPS.items()},
                                "companies": {"ORCL": {"state": "GROUPED", "group": "AI_INFRA", "similarity": 0.686, "gap": 0.024, "ranked": [["AI_INFRA", 0.686], ["APP_SOFTWARE", 0.662]]},
                                              "META": {"state": "UNCLEAR", "group": None, "similarity": 0.653, "gap": 0.015},
                                              "SHOP": {"state": "OVERRIDE", "group": "APP_SOFTWARE", "reason": "Commerce software sold to merchants."}}}))
    monkeypatch.setattr(business_groups, "DATA_PATH", path)
    etf, note = cv.sector_etf_for("ORCL", "Technology")
    assert etf == "XLK" and "AI infrastructure / cloud" in note and "0.686" in note      # v1 alone would say IGV
    assert cv.sector_etf_for("META", "Communication Services")[0] == "XLC"              # unclear: listed rule
    assert cv.sector_etf_for("SHOP", "Technology") == ("IGV", "business group 'Application layer' from its description (corrected by hand: Commerce software sold to merchants.)")
    assert business_groups.group_for("ORCL")["ranked"][0] == ["AI infrastructure / cloud", 0.686]
    assert "+groups:" in cv.VERDICT_SOURCE
    assert cv.change_origin("company_verdict@2026-12-01+groups:a@1/x", "company_verdict@2026-12-01+groups:a@1/y") == "RULES"


def test_first_grouping_reads_as_a_rules_change(tmp_path, monkeypatch):
    """Mock v3: a company waiting for its first grouping records ':pending'; grouped companies keep the plain source."""
    import json
    import business_groups
    base = tmp_path / "groups.json"
    base.write_text(json.dumps({"version": "v@1/a", "companies": {"NET": {"state": "GROUPED", "group": "CYBER"}}}))
    monkeypatch.setattr(business_groups, "DATA_PATH", base)
    monkeypatch.setattr(business_groups, "ADDED_PATH", tmp_path / "added.json")
    assert cv.verdict_source("NET") == cv.VERDICT_SOURCE
    pending = cv.verdict_source("DUOL")
    assert pending == cv.VERDICT_SOURCE + ":pending"
    (tmp_path / "added.json").write_text(json.dumps({"companies": {"DUOL": {"state": "GROUPED", "group": "APP_SOFTWARE", "version": "v@1/a"}}}))
    grouped = cv.verdict_source("DUOL")
    assert grouped == cv.VERDICT_SOURCE and cv.change_origin(pending, grouped) == "RULES"
