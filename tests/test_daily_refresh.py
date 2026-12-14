"""P20 item 6: the daily background refresh."""
import datetime as dt
import json

import pytest

import daily_refresh as dr

TODAY = dt.date(2026, 11, 26)


def test_run_builds_every_card_precomputes_and_records_progress(tmp_path):
    seen = []

    def build(ticker):
        seen.append((ticker, dr.read_status(tmp_path)["current"]))
        if ticker == "BAD":
            raise RuntimeError("no data")
        return {"ticker": ticker}

    status = dr.run(TODAY, directory=tmp_path, tickers=["AAA", "BAD", "CCC"], build=build,
                    steps={"drivers": lambda: [{"ticker": "AAA"}], "events": lambda: {"rows": []}}, score=lambda: {"ok": True},
                    ai_ready=False, market=lambda: {"state": "LIVE", "as_of": "2026-11-26"})
    assert seen == [("AAA", "AAA"), ("BAD", "BAD"), ("CCC", "CCC")]         # progress is written before each step
    assert status["state"] == "DONE" and status["done"] == status["total"] == 7
    assert status["market"] == {"state": "LIVE", "as_of": "2026-11-26"}
    assert status["cards_done"] == ["AAA", "CCC"]
    assert status["errors"] == [{"step": "BAD", "error": "RuntimeError: no data"}]   # one failure does not stop the rest
    assert dr.precomputed("drivers", TODAY, tmp_path, tickers=["CCC", "BAD", "AAA"]) == [{"ticker": "AAA"}]
    assert dr.current_status(TODAY, tmp_path)["fresh"] is True


def test_precomputed_results_are_only_used_on_their_day_and_for_the_same_watchlist(tmp_path):
    (tmp_path / "drivers.json").write_text(json.dumps({"data_date": "2026-11-25", "tickers": ["AAA"], "data": [1]}))
    assert dr.precomputed("drivers", TODAY, tmp_path) is None                 # yesterday's: compute live
    (tmp_path / "drivers.json").write_text(json.dumps({"data_date": "2026-11-26", "tickers": ["AAA"], "data": [1]}))
    assert dr.precomputed("drivers", TODAY, tmp_path, tickers=["AAA"]) == [1]
    assert dr.precomputed("drivers", TODAY, tmp_path, tickers=["AAA", "NEW"]) is None   # watchlist edited since
    assert dr.precomputed("fx", TODAY, tmp_path) is None                      # never computed


def test_a_dead_running_process_is_reported_as_failed_and_not_fresh(tmp_path):
    (tmp_path / "status.json").write_text(json.dumps({"state": "RUNNING", "pid": 999999999, "data_date": "2026-11-26"}))
    status = dr.current_status(TODAY, tmp_path)
    assert status["state"] == "FAILED" and status["fresh"] is False
    assert dr.current_status(TODAY, tmp_path / "none") == {"state": "NEVER_RUN", "fresh": False}


def test_market_prices_refresh_first_and_a_failure_does_not_stop_the_cards(tmp_path):
    order = []

    def market():
        order.append("market")
        raise RuntimeError("provider down")

    def build(ticker):
        order.append(ticker)
        return {"ticker": ticker}

    status = dr.run(TODAY, directory=tmp_path, tickers=["AAA"], build=build, steps={}, score=lambda: None, ai_ready=False, market=market)
    assert order == ["market", "AAA"]                                    # cards are built after the market snapshot
    assert status["market"] is None and status["cards_done"] == ["AAA"]
    assert status["errors"] == [{"step": "market prices", "error": "RuntimeError: provider down"}]


def test_refresh_market_backs_up_once_a_day_and_keeps_the_last_valid_snapshot(tmp_path, monkeypatch):
    import research_system as rs
    monkeypatch.setattr(rs, "CACHE_DIR", tmp_path / "research")
    rs.save_cache("core-market", {"sectors": [{"ticker": "XLK", "as_of": "2026-11-23"}]})
    monkeypatch.setattr(rs, "record_module", lambda *a, **k: None)
    monkeypatch.setattr(rs, "refresh_sector_flow", lambda: {"state": "COMPLETED", "written": 34, "last": "2026-11-26"})
    import rotation
    monkeypatch.setattr(rotation, "refresh_baskets", lambda: {"state": "COMPLETED", "written": 14, "last": "2026-11-26"})
    import onchain
    monkeypatch.setattr(onchain, "refresh", lambda *a, **k: {"dune": {"state": "NOT_SET_UP"}, "llama": {"state": "OK", "series": [1]}, "gecko": {"state": "FAILED", "error": "offline"}})
    monkeypatch.setattr(rs, "build_core_market", lambda: {"sectors": []})        # provider returned no sector rows
    result = rs.refresh_market(TODAY, backup_dir=tmp_path / "backups")
    assert result["state"] == "STALE" and result["as_of"] == "2026-11-23"           # last valid snapshot kept
    assert (tmp_path / "backups" / "research-core-market-2026-11-26.json").exists()
    monkeypatch.setattr(rs, "build_core_market", lambda: {"sectors": [{"ticker": "XLK", "as_of": "2026-11-26"}]})
    result = rs.refresh_market(TODAY, backup_dir=tmp_path / "backups")
    assert result["state"] == "LIVE" and result["as_of"] == "2026-11-26"
    assert result["sector_flow"] == {"state": "COMPLETED", "written": 34, "last": "2026-11-26"}   # 2026-12-01: breadth follows prices
    assert result["onchain"] == {"dune": {"state": "NOT_SET_UP"}, "llama": {"state": "OK"}, "gecko": {"state": "FAILED", "error": "offline"}}   # 2026-12-04, no series in the summary
    backup = json.loads((tmp_path / "backups" / "research-core-market-2026-11-26.json").read_text())
    assert backup["sectors"][0]["as_of"] == "2026-11-23"                            # the day's backup is not overwritten


def test_start_skips_a_done_day_but_the_scheduled_run_repeats_it_after_the_close(tmp_path, monkeypatch):
    # Owner 2026-11-30: a start on every stack start, plus the weekday run after the US close.
    launched = []

    class FakeProcess:
        pid = 4242

    monkeypatch.setattr(dr.subprocess, "Popen", lambda *a, **k: launched.append(a) or FakeProcess())
    morning = dt.datetime(2026, 11, 26, 3, 0, tzinfo=dt.timezone.utc)
    evening = dt.datetime(2026, 11, 26, 22, 0, tzinfo=dt.timezone.utc)
    (tmp_path / "status.json").write_text(json.dumps({"state": "DONE", "data_date": "2026-11-26", "started_at": morning.isoformat()}))
    assert dr.start(TODAY, tmp_path, now=evening).get("started") is None                 # startup start: today is done
    assert dr.start(TODAY, tmp_path, scheduled=True, now=evening)["started"] is True      # after the close: run again
    (tmp_path / "status.json").write_text(json.dumps({"state": "DONE", "data_date": "2026-11-26", "started_at": evening.isoformat()}))
    assert dr.start(TODAY, tmp_path, scheduled=True, now=evening).get("started") is None  # the 22:30 retry does nothing
    (tmp_path / "status.json").write_text(json.dumps({"state": "FAILED", "data_date": "2026-11-26", "started_at": morning.isoformat()}))
    assert dr.start(TODAY, tmp_path, now=evening)["started"] is True                      # a cut-off run starts again
    assert len(launched) == 2


def test_a_second_run_keeps_write_ups_already_made_today(monkeypatch):
    import company_verdict as cv
    import company_writeup as cw
    import filing_reviewer as fr
    saved = {"status": "OK", "date": TODAY.isoformat(), "age_days": 0}
    monkeypatch.setattr(cw, "load_writeup", lambda ticker, today=None: saved)
    monkeypatch.setattr(fr, "load_review", lambda ticker, today=None: saved)
    monkeypatch.setattr(fr, "review", lambda *a, **k: (_ for _ in ()).throw(AssertionError("model called")))
    monkeypatch.setattr(cw, "write", lambda *a, **k: (_ for _ in ()).throw(AssertionError("model called")))
    monkeypatch.setattr(cv, "attach_ai", lambda card, today: card.update(ai="attached"))
    monkeypatch.setattr(cv, "save_verdict_cache", lambda ticker, card: None)
    card = {"ticker": "META"}
    assert dr.ai_for_card(card, TODAY) == {"review": "OK", "writeup": "KEPT"} and card["ai"] == "attached"


def _quick_run(tmp_path, **extra):
    return dr.run(TODAY, directory=tmp_path, tickers=["AAA"], build=lambda t: {"ticker": t}, steps={}, score=lambda: None,
                  ai_ready=False, market=lambda: None, **extra)


def test_the_telegram_digest_is_asked_for_once_after_a_done_run(tmp_path, monkeypatch):
    monkeypatch.setattr(dr, "LOG", tmp_path / "refresh.log")
    monkeypatch.setenv("CHAINSTOX_OWNER_KEY", "owner-secret")
    monkeypatch.delenv("CHAINSTOX_INTERNAL_ORIGIN", raising=False)
    calls = []
    monkeypatch.setattr(dr, "_post_digest", lambda url, key: calls.append((url, key)) or '{"status":"SENT"}')
    status = _quick_run(tmp_path, digest=dr.send_telegram_digest)
    assert status["state"] == "DONE"
    assert calls == [("http://127.0.0.1:3000/api/research?action=telegram-digest", "owner-secret")]
    assert "telegram digest: {\"status\":\"SENT\"}" in (tmp_path / "refresh.log").read_text()
    monkeypatch.setenv("CHAINSTOX_INTERNAL_ORIGIN", "http://app:3000/")
    dr.send_telegram_digest()
    assert calls[-1][0] == "http://app:3000/api/research?action=telegram-digest"


def test_the_telegram_digest_is_not_asked_for_after_a_failed_run_or_without_the_key(tmp_path, monkeypatch):
    monkeypatch.setattr(dr, "LOG", tmp_path / "refresh.log")
    monkeypatch.setenv("CHAINSTOX_OWNER_KEY", "owner-secret")
    calls = []
    monkeypatch.setattr(dr, "_post_digest", lambda url, key: calls.append(url) or "")
    blocked = tmp_path / "not-a-folder"
    blocked.write_text("")                       # the status file cannot be written: the run raises instead of ending DONE
    with pytest.raises(OSError):
        _quick_run(blocked, digest=dr.send_telegram_digest)
    assert calls == []
    monkeypatch.delenv("CHAINSTOX_OWNER_KEY")
    assert _quick_run(tmp_path, digest=dr.send_telegram_digest)["state"] == "DONE"
    assert calls == []                           # no owner key: no call


def test_a_digest_that_raises_leaves_the_run_done_and_the_key_out_of_the_log(tmp_path, monkeypatch):
    monkeypatch.setattr(dr, "LOG", tmp_path / "refresh.log")
    monkeypatch.setenv("CHAINSTOX_OWNER_KEY", "owner-secret")

    def refuse(url, key):
        raise OSError(f"connection refused for {key}")

    monkeypatch.setattr(dr, "_post_digest", refuse)
    status = _quick_run(tmp_path, digest=dr.send_telegram_digest)
    assert status["state"] == "DONE" and dr.read_status(tmp_path)["state"] == "DONE"
    log = (tmp_path / "refresh.log").read_text()
    assert "telegram digest failed: OSError" in log and "owner-secret" not in log and log.count("\n") == 1

    def explode():
        raise ValueError("bad digest")

    assert _quick_run(tmp_path, digest=explode)["state"] == "DONE"      # even a digest that raises on its own


def test_save_valuations_writes_usable_reports_and_keeps_the_last_good_one(tmp_path):
    def build(ticker):
        if ticker == "BAD":
            raise RuntimeError("provider down")
        if ticker == "THIN":
            return {"report_type": "intrinsic_valuation", "company": {"ticker": "THIN"}, "validation": {"status": "FAILED"}}
        return {"report_type": "intrinsic_valuation", "company": {"ticker": ticker, "as_of": "2026-12-12"}, "validation": {"status": "PASSED"}}

    (tmp_path / "THIN.json").write_text('{"ticker": "THIN", "data_date": "2026-12-01", "report": {"old": true}}')
    out = dr.save_valuations(["AAA", "BAD", "THIN"], TODAY, directory=tmp_path, build=build)
    assert out["saved"] == ["AAA"] and set(out["failed"]) == {"BAD", "THIN"}
    saved = json.loads((tmp_path / "AAA.json").read_text())
    assert saved["data_date"] == TODAY.isoformat() and saved["report"]["company"]["ticker"] == "AAA"
    assert json.loads((tmp_path / "THIN.json").read_text())["report"] == {"old": True}      # failed build keeps the last good file
    assert not (tmp_path / "BAD.json").exists()
