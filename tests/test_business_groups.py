"""Business groups (mock v2, owner-approved 2026-12-01): fixed rule over a pinned model's similarities."""
import json

import numpy as np

import business_groups as bg


def test_assign_rules():
    near = {"APP_SOFTWARE": 0.682, "DEVICES": 0.640, "CYBER": 0.60}
    grouped = bg.assign("CRM", near, "Technology")
    assert grouped["state"] == "GROUPED" and grouped["group"] == "APP_SOFTWARE" and grouped["gap"] == 0.042
    unclear = bg.assign("META", {"APP_SOFTWARE": 0.653, "CONSUMER_INTERNET": 0.638}, "Communication Services")
    assert unclear["state"] == "UNCLEAR" and unclear["group"] is None and "closer than 0.02" in unclear["reason"]
    assert bg.assign("X", {"SEMIS": 0.70, "DEVICES": 0.68}, "Technology")["state"] == "GROUPED"     # the line itself groups
    assert bg.assign("JPM", near, "Financial Services")["state"] == "NOT_GROUPED"
    assert bg.assign("DLR", near, "Real Estate")["state"] == "GROUPED"                              # listed exception
    override = bg.assign("SHOP", {"CONSUMER_INTERNET": 0.62, "APP_SOFTWARE": 0.58}, "Technology")
    assert override["state"] == "OVERRIDE" and override["group"] == "APP_SOFTWARE" and override["model_group"] == "CONSUMER_INTERNET"


def test_version_moves_with_the_rules(monkeypatch):
    before = bg.rules_fingerprint()
    monkeypatch.setitem(bg.GROUPS["CYBER"], "anchors", ["Protects networks."])
    assert bg.rules_fingerprint() != before
    monkeypatch.undo()
    assert bg.rules_fingerprint() == before
    monkeypatch.setattr(bg, "MARGIN", 0.03)
    assert bg.rules_fingerprint() != before


def test_build_with_a_stand_in_encoder_is_deterministic(tmp_path):
    keys = list(bg.GROUPS)

    def encode(texts):
        rows = []
        for text in texts:
            vector = np.zeros(len(keys))
            for index, key in enumerate(keys):
                vector[index] = 1.0 if key.lower().split("_")[0] in text.lower() else 0.1
            rows.append(vector / np.linalg.norm(vector))
        return np.asarray(rows)

    monkey_anchors = {key: [f"{key.lower().split('_')[0]} business"] for key in keys}
    original = {key: bg.GROUPS[key]["anchors"] for key in keys}
    try:
        for key in keys:
            bg.GROUPS[key]["anchors"] = monkey_anchors[key]
        descriptions = {"AAA": {"sector": "Technology", "description": "A cyber company."}, "BBB": {"sector": "Technology", "description": ""},
                        "CCC": {"sector": "Healthcare", "description": "A semis company."}}
        first = bg.build(["AAA", "BBB", "CCC"], descriptions, encode)
        second = bg.build(["AAA", "BBB", "CCC"], descriptions, encode)
    finally:
        for key in keys:
            bg.GROUPS[key]["anchors"] = original[key]
    assert first["companies"] == second["companies"]
    assert first["companies"]["AAA"]["group"] == "CYBER"
    assert first["companies"]["BBB"]["state"] == "NOT_GROUPED" and first["companies"]["CCC"]["state"] == "NOT_GROUPED"
    path = bg.write(first, tmp_path / "groups.json")
    stored = json.loads(path.read_text())
    assert bg.group_for("AAA", stored)["etf"] == "CIBR" and bg.members("CYBER", stored) == ["AAA"]
    assert bg.group_for("ZZZ", stored)["state"] == "PENDING"                            # mock v3: waiting for the job


def test_the_committed_file_matches_the_rules():
    """The stored file was built with today's model, sentences and corrections; rebuild it after changing them."""
    data = bg.load()
    assert data is not None and data["version"] == bg.VERSION
    rows = data["companies"]
    assert rows["NVDA"]["group"] == "SEMIS" and rows["NET"]["group"] == "CYBER"
    assert {rows[t]["group"] for t in ("MSFT", "CRM", "PLTR")} == {"APP_SOFTWARE"}
    assert all(rows[t]["state"] == "OVERRIDE" for t in bg.CORRECTIONS)


# ---- mock v3: new companies grouped by the Mac-side job --------------------------------------
import datetime as dt


def _base(tmp_path, companies=None, version=None):
    path = tmp_path / "base.json"
    path.write_text(json.dumps({"version": version or bg.VERSION, "groups": {k: {"name": v["name"], "etf": v["etf"], "anchors": v["anchors"]} for k, v in bg.GROUPS.items()},
                                "companies": companies if companies is not None else {"NET": {"state": "GROUPED", "group": "CYBER", "similarity": 0.67, "gap": 0.05}}}))
    return path


def _encoder():
    keys = list(bg.GROUPS)

    def encode(texts):
        rows = []
        for text in texts:
            vector = np.full(len(keys), 0.1)
            for index, key in enumerate(keys):
                if any(word in text.lower() for word in bg.GROUPS[key]["name"].lower().split()[:1]):
                    vector[index] = 1.0
            rows.append(vector / np.linalg.norm(vector))
        return np.asarray(rows)
    return encode


def test_load_adds_rows_of_the_same_version_only(tmp_path):
    base = _base(tmp_path)
    added = tmp_path / "added.json"
    added.write_text(json.dumps({"updated_at": "2026-12-01T09:00:00+00:00", "companies": {
        "DUOL": {"state": "GROUPED", "group": "APP_SOFTWARE", "similarity": 0.66, "gap": 0.04, "version": bg.VERSION, "added_on": "2026-12-01"},
        "OLD": {"state": "GROUPED", "group": "SEMIS", "version": "other@1/x"},
        "NET": {"state": "GROUPED", "group": "SEMIS", "version": bg.VERSION}}}))
    data = bg.load(base, added)
    assert data["companies"]["DUOL"]["added"] is True and "OLD" not in data["companies"]
    assert data["companies"]["NET"]["group"] == "CYBER"                                  # a stored row is never replaced
    assert data["version"] == bg.VERSION                                                  # adding rows never changes VERSION
    assert bg.members("APP_SOFTWARE", data) == ["DUOL"]
    assert bg.missing(["net", "DUOL", "UBER"], data) == ["UBER"]


def test_states_on_the_page(tmp_path):
    data = bg.load(_base(tmp_path, {"JPM": {"state": "NOT_GROUPED", "group": None, "sector": "Financial Services"},
                                    "ZZZ": {"state": "NOT_GROUPED", "group": None, "reason": "No business description from Yahoo."}}), tmp_path / "none.json")
    assert bg.group_for("UBER", data)["state"] == "PENDING" and "every 3 hours" in bg.group_for("UBER", data)["reason"]
    assert bg.group_for("JPM", data)["why"] == "OUTSIDE_TECH"
    assert bg.group_for("ZZZ", data)["why"] == "NO_DESCRIPTION"
    assert bg.load(tmp_path / "absent.json") is None                                    # no file installed: no grouping at all


def test_add_groups_only_the_missing_and_never_loads_the_model_for_nothing(tmp_path):
    base, added = _base(tmp_path), tmp_path / "settings" / "added.json"

    def must_not_run(texts):
        raise AssertionError("the model was loaded with nothing to do")

    assert bg.add(["NET"], base, added, {}, must_not_run) == {"state": "NOTHING_TO_DO", "added": 0}
    descriptions = {"DUOL": {"sector": "Technology", "description": "An application software platform."},
                    "JPM": {"sector": "Financial Services", "description": "A bank."}}
    result = bg.add(["NET", "DUOL", "JPM"], base, added, descriptions, _encoder())
    assert result["state"] == "ADDED" and result["tickers"] == ["DUOL", "JPM"] and result["states"]["JPM"] == "NOT_GROUPED"
    stored = json.loads(added.read_text())
    assert stored["version"] == bg.VERSION and all(row["version"] == bg.VERSION for row in stored["companies"].values())
    assert bg.add(["NET", "DUOL", "JPM"], base, added, {}, must_not_run)["state"] == "NOTHING_TO_DO"   # kept rows count
    assert bg.add(["X"], _base(tmp_path, version="old@1/x"), added, {}, must_not_run)["state"] == "SKIPPED"


def test_job_timing_and_inputs(tmp_path):
    utc = dt.timezone.utc
    assert bg.in_refresh_window(dt.datetime(2026, 12, 1, 22, 10, tzinfo=utc))            # Tuesday, during the update
    assert bg.in_refresh_window(dt.datetime(2026, 12, 1, 21, 45, tzinfo=utc))
    assert not bg.in_refresh_window(dt.datetime(2026, 12, 1, 21, 44, tzinfo=utc))
    assert not bg.in_refresh_window(dt.datetime(2026, 12, 5, 22, 10, tzinfo=utc))        # Saturday
    assert bg.refresh_running('{"state": "RUNNING"}') and not bg.refresh_running('{"state": "DONE"}')
    assert bg.refresh_running("") and bg.refresh_running(None)                            # unreadable: wait
    (tmp_path / "settings").mkdir()
    (tmp_path / "settings" / "watchlist.json").write_text('{"tickers": ["NVDA", "net"]}')
    for folder, names in {"verdicts": ["UBER", "NVDA"], "company_economics": ["DUOL", "index"]}.items():
        (tmp_path / "cache" / folder).mkdir(parents=True)
        for name in names:
            (tmp_path / "cache" / folder / f"{name}.json").write_text("{}")
    assert bg.saved_tickers(tmp_path) == ["DUOL", "NET", "NVDA", "UBER"]
