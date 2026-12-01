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
    assert bg.group_for("ZZZ", stored) is None


def test_the_committed_file_matches_the_rules():
    """The stored file was built with today's model, sentences and corrections; rebuild it after changing them."""
    data = bg.load()
    assert data is not None and data["version"] == bg.VERSION
    rows = data["companies"]
    assert rows["NVDA"]["group"] == "SEMIS" and rows["NET"]["group"] == "CYBER"
    assert {rows[t]["group"] for t in ("MSFT", "CRM", "PLTR")} == {"APP_SOFTWARE"}
    assert all(rows[t]["state"] == "OVERRIDE" for t in bg.CORRECTIONS)
