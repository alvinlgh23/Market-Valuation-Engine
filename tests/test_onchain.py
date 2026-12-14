"""Crypto on-chain facts (owner-approved 2026-12-04). Nothing here touches the network."""
import datetime as dt
import json
import re

import pytest

import onchain

NOW = dt.datetime(2026, 12, 4, 9, 0, tzinfo=dt.timezone.utc)
LAST = dt.date(2026, 12, 3)


def rows(n=400, **override):
    out = []
    for i in range(n):
        day = LAST - dt.timedelta(days=i)
        row = {"day": f"{day.isoformat()} 00:00:00.000 UTC", "fees_btc": 10.0 + (i % 7), "miner_revenue_btc": 450.0,
               "btc_price_usd": 90000.0, "spent_btc": 100000.0, "spent_btc_old": 20000.0 + 100 * (i % 5),
               "eth_cex_stable_net_usd": 1e8, "eth_cex_other_net_usd": -5e7}
        row.update({k: v(i) if callable(v) else v for k, v in override.items()})
        out.append(row)
    return out


def cache(dune_rows=None, dune_state="OK", llama=None, gecko=None):
    series = [[(LAST - dt.timedelta(days=60 - i)).isoformat(), 250e9 + i * 1e9] for i in range(61)]
    history = [[LAST.isoformat(), 58.4]]
    return {"fetched_at": "2026-12-04T09:00:00+00:00",
            "dune": {"state": dune_state, "rows": dune_rows if dune_rows is not None else rows(), "error": None},
            "llama": llama if llama is not None else {"state": "OK", "series": series, "error": None},
            "gecko": gecko if gecko is not None else {"state": "OK", "history": history, "error": None}}


def by_id(built):
    return {fact["id"]: fact for fact in built["facts"]}


def test_normal_rows_give_four_dune_facts_with_date_source_and_position():
    facts = by_id(onchain.build(cache(rows(spent_btc_old=20000.0)), NOW))
    assert list(facts) == ["miner_revenue", "fees", "old_coins", "stablecoins_to_exchanges", "stablecoin_supply", "bitcoin_dominance"]
    miner = facts["miner_revenue"]
    assert miner["value"] == pytest.approx(1.0) and miner["as_of"] == "2026-12-03" and miner["state"] == "OK"
    assert miner["sentence"] == "Miners earned 1.0× their 1-year average on 3 Dec 2026."
    assert facts["old_coins"]["value"] == pytest.approx(0.2) and "20% of the bitcoin moved in the 7 days to 3 Dec 2026" in facts["old_coins"]["sentence"]
    stable = facts["stablecoins_to_exchanges"]
    assert stable["value"] == pytest.approx(7e8) and "Net $700.0M of stablecoins went into exchanges on Ethereum" in stable["sentence"]
    assert "Ethereum only; not bitcoin" in stable["sentence"]
    assert facts["fees"]["range_position"]["label"].endswith("of its past year")
    for fact in facts.values():
        assert {"id", "label", "value", "unit", "as_of", "sentence", "range_position", "source", "source_url", "state"} <= set(fact)


def test_range_position_uses_the_percentile_with_the_spec_lines():
    high = by_id(onchain.build(cache(rows(eth_cex_stable_net_usd=lambda i: 1e8 * (400 - i))), NOW))
    assert high["stablecoins_to_exchanges"]["range_position"]["label"] == "high end of its past year"
    low = by_id(onchain.build(cache(rows(eth_cex_stable_net_usd=lambda i: 1e8 * (i + 1))), NOW))
    assert low["stablecoins_to_exchanges"]["range_position"]["label"] == "low end of its past year"
    # a constant series has everything at or below it: top of the range by the share-at-or-below rule
    assert by_id(onchain.build(cache(), NOW))["stablecoins_to_exchanges"]["range_position"]["percentile"] == 100


def test_null_days_are_missing_never_zero():
    data = rows(eth_cex_stable_net_usd=lambda i: None if i < 3 else 1e8)
    facts = by_id(onchain.build(cache(data), NOW))
    # the last three days are NULL: the 7-day sum needs every day, so the latest value comes from an earlier, complete window
    assert facts["stablecoins_to_exchanges"]["as_of"] == "2026-11-30"
    all_null = by_id(onchain.build(cache(rows(eth_cex_stable_net_usd=None)), NOW))["stablecoins_to_exchanges"]
    assert all_null["value"] is None and all_null["state"] == "MISSING" and "gaps" in all_null["sentence"]
    no_price = by_id(onchain.build(cache(rows(btc_price_usd=None)), NOW))["miner_revenue"]
    assert no_price["value"] is None and no_price["state"] == "MISSING"
    # a missing share of old coins is missing, not 0%
    zero_spent = by_id(onchain.build(cache(rows(spent_btc=0)), NOW))["old_coins"]
    assert zero_spent["value"] is None


def test_schema_mismatch_for_the_old_query():
    old = [{"timestamp": "2026-12-03", "sopr": 1.0, "rhodl_ratio": 1000, "exchange_net_flow": 0, "lth_supply_change_pct": 0,
            "sth_supply_change_pct": 0, "miner_puell_multiple": 1.1}]
    facts = onchain.build(cache(old), NOW)["facts"][:4]
    assert {f["state"] for f in facts} == {"SCHEMA_MISMATCH"} and all(f["value"] is None for f in facts)
    assert "day" in facts[0]["error"]


def test_stale_when_older_than_three_days():
    old = rows()[4:]            # newest row is 2026-11-29: five days before NOW; [2:] is three
    facts = by_id(onchain.build(cache(old), NOW))
    assert facts["fees"]["state"] == "STALE" and facts["fees"]["as_of"] == "2026-11-29"
    assert by_id(onchain.build(cache(rows()[2:]), NOW))["fees"]["state"] == "OK"   # three days old is still fine


def test_no_key_means_not_set_up_and_no_numbers(monkeypatch, tmp_path):
    monkeypatch.delenv("DUNE_API_KEY", raising=False)
    monkeypatch.delenv("CHAINSTOX_DUNE_QUERY_ID", raising=False)
    assert onchain._refresh_dune({}, NOW) == {"state": "NOT_SET_UP", "rows": [], "error": None}
    built = onchain.build({"dune": {"state": "NOT_SET_UP", "rows": []}, "llama": {}, "gecko": {}}, NOW)
    first = built["facts"][:4]
    assert {f["state"] for f in first} == {"NOT_SET_UP"} and all(f["value"] is None for f in first)
    assert first[0]["sentence"] == "Needs a Dune key — see deploy/env.example"
    assert onchain.build(None, NOW)["facts"][0]["state"] == "NOT_SET_UP"


def test_free_sources_down_are_failed_not_zero():
    built = by_id(onchain.build(cache(llama={"state": "FAILED", "series": [], "error": "URLError"}, gecko={"state": "FAILED", "history": [], "error": "URLError"}), NOW))
    for key in ("stablecoin_supply", "bitcoin_dominance"):
        assert built[key]["state"] == "FAILED" and built[key]["value"] is None and built[key]["as_of"] is None
    assert built["miner_revenue"]["state"] == "OK"           # Dune facts are unaffected


def test_failed_source_keeps_last_good_data_and_says_so():
    llama = {"state": "FAILED", "series": cache()["llama"]["series"], "error": "URLError"}
    fact = by_id(onchain.build(cache(llama=llama), NOW))["stablecoin_supply"]
    assert fact["state"] == "FAILED" and fact["value"] == pytest.approx(310e9) and "last good data" in fact["sentence"]
    assert "+" in fact["sentence"] and "over 30 days" in fact["sentence"]


def test_dominance_under_90_days_shows_only_value_and_date():
    short = {"state": "OK", "history": [[(LAST - dt.timedelta(days=i)).isoformat(), 57.0 + i / 10] for i in range(5, -1, -1)], "error": None}
    fact = by_id(onchain.build(cache(gecko=short), NOW))["bitcoin_dominance"]
    assert fact["range_position"] is None and "Range over" not in fact["sentence"] and "3 Dec 2026" in fact["sentence"]
    long = {"state": "OK", "history": [[(LAST - dt.timedelta(days=i)).isoformat(), 50.0 + (i % 10)] for i in range(120, -1, -1)], "error": None}
    fact = by_id(onchain.build(cache(gecko=long), NOW))["bitcoin_dominance"]
    assert fact["range_position"]["days"] == 121 and "Range over 121 days: 50.0% to 59.0%" in fact["sentence"]


def test_wording_has_no_advice_score_or_signal_words():
    banned = re.compile(r"\b(buy|sell|score|signal|bullish|bearish|regime|conviction|distribution|accumulation|overbought|oversold)\b", re.I)
    built = onchain.build(cache(), NOW)
    for fact in built["facts"]:
        assert not banned.search(f"{fact['label']} {fact['sentence']}"), fact["id"]
    # the one place the word "signal" appears is the disclaimer, which says there is none
    assert built["note"].startswith("Single measurements, not a signal")


def test_dune_executes_once_per_utc_day_and_never_leaks_the_key(monkeypatch):
    monkeypatch.setenv("DUNE_API_KEY", "SECRET-KEY-123")
    monkeypatch.setenv("CHAINSTOX_DUNE_QUERY_ID", "42")
    calls = []

    def fake(url, method="GET", headers=None, body=None, timeout=30):
        calls.append((method, url))
        assert headers["X-Dune-API-Key"] == "SECRET-KEY-123"
        if url.endswith("/execute"):
            return {"execution_id": "ex1"}
        if url.endswith("/status"):
            return {"is_execution_finished": True, "state": "QUERY_STATE_COMPLETED", "execution_ended_at": "2026-12-04T08:00:00Z"}
        return {"result": {"rows": rows(5)}}

    monkeypatch.setattr(onchain, "_http", fake)
    first = onchain._refresh_dune({}, NOW)
    assert first["state"] == "OK" and first["executed_on"] == "2026-12-04" and ("POST", f"{onchain.DUNE_API}/query/42/execute") in calls
    calls.clear()
    second = onchain._refresh_dune(first, NOW + dt.timedelta(hours=3))
    assert second["state"] == "OK" and not any(m == "POST" for m, _ in calls)             # same UTC day: results only
    calls.clear()
    onchain._refresh_dune(second, NOW + dt.timedelta(days=1))
    assert any(m == "POST" for m, _ in calls)                                              # next UTC day: one new execution

    def boom(*args, **kwargs):
        raise RuntimeError("HTTP 401 for key SECRET-KEY-123")

    monkeypatch.setattr(onchain, "_http", boom)
    failed = onchain._refresh_dune(first, NOW + dt.timedelta(days=2))
    assert failed["state"] == "FAILED" and failed["rows"] == first["rows"] and "SECRET-KEY-123" not in json.dumps(failed)


def test_refresh_writes_cache_and_keeps_last_good_when_free_sources_fail(monkeypatch, tmp_path):
    monkeypatch.delenv("DUNE_API_KEY", raising=False)
    monkeypatch.setattr(onchain, "DOMINANCE_CSV", tmp_path / "crypto_dominance.csv")
    day = int(dt.datetime(2026, 12, 3, 12, tzinfo=dt.timezone.utc).timestamp())

    def fake(url, **kwargs):
        if url == onchain.LLAMA_URL:
            return [{"date": str(day - 86400 * k), "totalCirculatingUSD": {"peggedUSD": 300e9 - k * 1e9}} for k in range(40, -1, -1)]
        return {"data": {"market_cap_percentage": {"btc": 58.4}, "updated_at": day}}

    monkeypatch.setattr(onchain, "_http", fake)
    path = tmp_path / "onchain.json"
    first = onchain.refresh(NOW, path)
    assert first["llama"]["state"] == "OK" and first["gecko"]["history"] == [["2026-12-03", 58.4]] and first["dune"]["state"] == "NOT_SET_UP"
    onchain.refresh(NOW, path)                                       # a second call the same day does not duplicate the row
    assert len(onchain._read_dominance()) == 1

    def down(*args, **kwargs):
        raise OSError("offline")

    monkeypatch.setattr(onchain, "_http", down)
    again = onchain.refresh(NOW + dt.timedelta(days=1), path)
    assert again["llama"]["state"] == "FAILED" and again["llama"]["series"] == first["llama"]["series"]
    assert by_id(onchain.build(json.loads(path.read_text()), NOW))["stablecoin_supply"]["state"] == "FAILED"


def test_the_sql_file_has_every_required_column_and_no_zero_fill():
    sql = (onchain.ROOT / "engine" / "sql" / "onchain_daily.sql").read_text()
    for column in onchain.REQUIRED_COLUMNS:
        assert column in sql
    assert "COALESCE" not in sql.upper().replace("-- ", "").split("SELECT", 1)[1] and "day < CURRENT_DATE" in sql


def test_dune_resumes_an_accepted_execution_instead_of_paying_again(monkeypatch):
    monkeypatch.setenv("DUNE_API_KEY", "k")
    monkeypatch.setenv("CHAINSTOX_DUNE_QUERY_ID", "42")
    calls, saved = [], []
    state = {"status_fails": True}

    def fake(url, method="GET", headers=None, body=None, timeout=30):
        calls.append((method, url))
        if url.endswith("/execute"):
            return {"execution_id": "ex1"}
        if url.endswith("/status"):
            if state["status_fails"]:
                raise TimeoutError("status timed out")
            return {"is_execution_finished": True, "state": "QUERY_STATE_COMPLETED", "execution_ended_at": "x"}
        return {"result": {"rows": rows(5)}}

    monkeypatch.setattr(onchain, "_http", fake)
    first = onchain._refresh_dune({}, NOW, saved.append)
    assert first["state"] == "FAILED" and first["pending"] == {"execution_id": "ex1", "submitted_on": "2026-12-04"}
    assert saved == [first["pending"]]                                   # persisted as soon as Dune accepted it
    calls.clear()
    state["status_fails"] = False
    second = onchain._refresh_dune(first, NOW + dt.timedelta(hours=13))
    assert second["state"] == "OK" and second["execution_id"] == "ex1" and "pending" not in second
    assert not any(m == "POST" for m, _ in calls)                        # same day: no second paid execution
    calls.clear()
    onchain._refresh_dune(first, NOW + dt.timedelta(days=1))
    assert any(m == "POST" for m, _ in calls)                            # yesterday's pending id is not reused


def test_refresh_persists_the_execution_id_before_polling(monkeypatch, tmp_path):
    monkeypatch.setenv("DUNE_API_KEY", "k")
    monkeypatch.setenv("CHAINSTOX_DUNE_QUERY_ID", "42")
    path = tmp_path / "onchain.json"
    seen = {}

    def fake(url, method="GET", headers=None, body=None, timeout=30):
        if url.endswith("/execute"):
            return {"execution_id": "ex9"}
        if url.endswith("/status"):
            seen["on_disk"] = json.loads(path.read_text())["dune"]["pending"]["execution_id"]
            raise TimeoutError("slow")
        raise RuntimeError("offline")

    monkeypatch.setattr(onchain, "_http", fake)
    monkeypatch.setattr(onchain, "DOMINANCE_CSV", tmp_path / "d.csv")
    onchain.refresh(NOW, path)
    assert seen["on_disk"] == "ex9" and json.loads(path.read_text())["dune"]["pending"]["execution_id"] == "ex9"


def test_sql_matches_flow_direction_case_insensitively_and_prices_native_bitcoin_only():
    sql = (onchain.ROOT / "engine" / "sql" / "onchain_daily.sql").read_text()
    assert "LOWER(flow_type)" in sql and "'Inflow'" not in sql
    assert "dune.blockchains" in sql and "WHERE symbol = 'BTC'" not in sql


def test_refresh_cli_prints_source_states_without_the_stock_refresh(monkeypatch, tmp_path, capsys):
    monkeypatch.delenv("DUNE_API_KEY", raising=False)
    monkeypatch.setattr(onchain, "CACHE", tmp_path / "onchain.json")
    monkeypatch.setattr(onchain, "DOMINANCE_CSV", tmp_path / "d.csv")
    day = int(dt.datetime(2026, 12, 5, 12, tzinfo=dt.timezone.utc).timestamp())   # a Saturday

    def fake(url, **kwargs):
        if url == onchain.LLAMA_URL:
            return [{"date": str(day), "totalCirculatingUSD": {"peggedUSD": 300e9}}]
        return {"data": {"market_cap_percentage": {"btc": 58.4}, "updated_at": day}}

    monkeypatch.setattr(onchain, "_http", fake)
    assert onchain.main(["--refresh"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["dune"]["state"] == "NOT_SET_UP" and out["gecko"]["state"] == "OK"
    assert "2026-12-05" in (tmp_path / "d.csv").read_text()            # the weekend date is recorded


def test_every_schedule_runs_onchain_on_all_seven_days():
    root = onchain.ROOT
    for file in ("deploy/oracle/docker-compose.yml", "deploy/server-setup.sh"):
        text = (root / file).read_text()
        line = next(line for line in text.splitlines() if "action=onchain-refresh" in line)
        assert "* * *" in line and "1-5" not in line, file
