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
