"""Where the money went (owner-approved 2026-12-01): fixed rules, no score."""
import rotation
from signal_history import SignalStore, observation


def test_pair_rules():
    into = rotation.pair_reading("SMH", "CIBR", -0.11, 0.032)
    assert into["state"] == "INTO"
    assert into["sentence"] == "Out of chips into cybersecurity. Cybersecurity beat the S&P 500 by 3.2% while chips trailed it by 11.0%."
    less = rotation.pair_reading("SMH", "IGV", -0.163, -0.043)
    assert less["state"] == "NOT_INTO"
    assert less["sentence"].startswith("Out of chips, not into software. Software fell less than chips (−4.3% against −16.3%)")
    flat = rotation.pair_reading("SMH", "IGV", -0.163, 0.015)
    assert flat["state"] == "NOT_INTO" and "within 2% of the S&P 500 (+1.5%)" in flat["sentence"]
    worse = rotation.pair_reading("SMH", "IGV", -0.05, -0.08)
    assert worse["state"] == "NOT_INTO" and "even more" in worse["sentence"]
    assert rotation.pair_reading("SMH", "IGV", -0.019, 0.10)["state"] == "NO_ROTATION"      # chips not out by the line
    assert rotation.pair_reading("SMH", "IGV", -0.02, 0.02)["state"] == "INTO"             # the line itself counts
    assert rotation.pair_reading("SMH", "IGV", None, 0.1)["state"] == "UNAVAILABLE"


def test_where_it_went_only_counts_the_eleven_sectors():
    values = {"XLC": 0.115, "XLP": 0.104, "XLY": 0.086, "XLU": 0.067, "ITB": 0.125, "SMH": -0.163, "XLK": -0.098, "XLE": -0.049, "XLI": 0.019}
    went = rotation.where_it_went(values)
    assert [row["etf"] for row in went["gained"]] == ["XLC", "XLP", "XLY"]                  # ITB is not an S&P sector
    assert [row["etf"] for row in went["lost"]] == ["XLK", "XLE"]                           # XLI is inside the line
    assert rotation.went_sentence(went, "1 month") == "Over 1 month, the sectors that beat the S&P 500 most: Communication +11.5%, Staples +10.4%, Discretionary +8.6%."
    assert "no S&P 500 sector" in rotation.went_sentence({"gained": [], "lost": []}, "3 months")


def test_build_reads_the_stored_measurements(tmp_path):
    store = SignalStore(tmp_path)
    rows = {"SMH": (-0.163, -0.161), "IGV": (-0.043, -0.065), "CIBR": (-0.016, 0.024), "XLK": (-0.098, -0.092), "XLC": (0.115, 0.016), "XLP": (0.104, 0.146)}
    store.append([observation(f"sector.{etf}.{metric}", "2026-11-27", value, source="t", source_state="LIVE")
                  for etf, pair in rows.items() for metric, value in zip(("rel_1m", "rel_3m"), pair)])
    whole = rotation.build(store)
    assert whole["as_of"] == "2026-11-27" and [g["etf"] for g in whole["groups"]] == ["SMH", "IGV", "CIBR", "XLK"]
    month, quarter = whole["horizons"]
    assert [p["state"] for p in month["pairs"]] == ["NOT_INTO", "NOT_INTO"]
    assert [p["state"] for p in quarter["pairs"]] == ["NOT_INTO", "INTO"]
    assert [row["etf"] for row in month["went"]["gained"]] == ["XLC", "XLP"]
    software = rotation.build(store, group="IGV")
    assert [(p["from"], p["to"]) for p in software["horizons"][0]["pairs"]] == [("SMH", "IGV")]
    health = rotation.build(store, group="XLV")
    assert health["horizons"][0]["pairs"] == [] and health["groups"][0]["etf"] == "XLV" and health["groups"][0]["rel_1m"] is None


def test_basket_relative_is_equal_weight_against_the_index():
    closes = {"A": [100, 110], "B": [100, 90], "C": [50, 60], "D": [10, 10]}
    spy = [100, 105]
    assert abs(rotation.basket_relative(closes, spy, 1) - ((0.10 - 0.10 + 0.20 + 0.0) / 4 - 0.05)) < 1e-12
    assert rotation.basket_relative({"A": [1, 2]}, spy, 1) is None                       # fewer than four companies
    assert rotation.basket_relative(closes, [100], 1) is None                             # not enough index history


def test_size_note_only_when_etf_and_basket_differ():
    note = rotation.size_note("APP_SOFTWARE", -0.034, -0.111, "3 months")
    assert note == ("Over 3 months, IGV (weighted by size) trailed the S&P 500 by 3.4%; the equal-weight application layer basket "
                    "trailed it by 11.1%: the largest companies held up better than the rest.")
    assert rotation.size_note("APP_SOFTWARE", -0.023, -0.046, "1 month") is None          # within 3 points
    assert rotation.size_note("AI_INFRA", 0.0, -0.2, "1 month") is None                   # no ETF of its own


def test_basket_pairs_and_names(tmp_path):
    store = SignalStore(tmp_path)
    store.append([observation(f"basket.{group}.{metric}", "2026-11-30", value, source="t", source_state="LIVE")
                  for group, pair in {"SEMIS": (-0.173, -0.208), "APP_SOFTWARE": (-0.046, -0.111), "CYBER": (0.086, 0.191)}.items()
                  for metric, value in zip(("rel_1m", "rel_3m"), pair)])
    whole = rotation.build(store)
    month = whole["horizons"][0]
    assert [row["group"] for row in whole["baskets"]] == ["SEMIS", "APP_SOFTWARE", "CYBER"]
    assert month["basket_pairs"][0]["sentence"].startswith("Out of chip companies, not into application-layer companies.")
    assert month["basket_pairs"][1]["state"] == "UNAVAILABLE"                             # no AI-infrastructure basket stored
    assert month["basket_pairs"][2]["state"] == "INTO"
    company = rotation.build(store, group="IGV", business_group="APP_SOFTWARE")
    assert [p["to"] for p in company["horizons"][0]["basket_pairs"]] == ["APP_SOFTWARE"]
    assert [row["group"] for row in company["baskets"]] == ["APP_SOFTWARE"]
    assert rotation.build(store, group="XLV")["horizons"][0]["basket_pairs"] == []
