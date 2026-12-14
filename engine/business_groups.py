"""Business groups: what each technology company actually does (owner-approved 2026-12-01, mock v2).

A ready-made sentence-embedding model (no training) compares each company's business description with
a few plain sentences that define each group, and the nearest group wins. The model is too heavy for
the app container (about 650 MB of memory), so the grouping is built offline on the Mac and stored as
data in data/business_groups.json; the site only reads that file.

Rules
    similarity    cosine similarity between the description and each defining sentence; a group's
                  similarity is its best sentence
    grouped       the nearest group, when it leads the next one by MARGIN (0.02) or more
    unclear       the top two are closer than MARGIN: the company keeps its rule-based benchmark
    override      a hand correction with a written reason (CORRECTIONS), shown as such on the page
    not grouped   companies outside technology and communication keep their GICS sector

Any change to the model, its revision, the defining sentences, MARGIN or the corrections changes
VERSION, and the judgment card treats that as a rules change, not a company change.

Build (offline, needs sentence-transformers; not installed in the container):
    python business_groups.py build            fetch Yahoo descriptions, embed, write the data file
    python business_groups.py show NET         print one company's grouping

New companies (owner-approved 2026-12-01, mock v3): a job on the Oracle server (deploy/oracle/groups-job.sh) runs `add` every
three hours. It groups only companies in the watchlist or saved research that have no row yet and writes them
to ADDED_PATH, which the live app reads next to the image's file. Each added row carries the VERSION it was
built under; rows from another version are ignored. Adding rows never changes VERSION. A company without a row
is PENDING ("not grouped yet") and keeps the rule-based benchmark until the next run.
    python business_groups.py add --state-dir ~/chainstox/state [--base FILE] [--added FILE]
"""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import hashlib
import io
import json
import os
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = Path(os.environ.get("CHAINSTOX_BUSINESS_GROUPS", "").strip() or ROOT / "data" / "business_groups.json")
# In the container /app/state is the owner's mounted settings folder, so the Mac-side job can add rows without a deploy.
ADDED_PATH = Path(os.environ.get("CHAINSTOX_BUSINESS_GROUPS_ADDED", "").strip() or ROOT / "state" / "business_groups_added.json")
JOB_EVERY_HOURS = 3
MODEL = "BAAI/bge-small-en-v1.5"
REVISION = "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a"
MARGIN = 0.02

GROUPS: dict[str, dict[str, Any]] = {
    "SEMIS": {"name": "Chips", "etf": "SMH", "anchors": [
        "Designs and sells semiconductor chips: graphics processors, CPUs, AI accelerators, networking chips.",
        "Manufactures memory and storage chips such as DRAM and NAND flash.",
        "Makes equipment and tools used to fabricate semiconductor wafers.",
        "Operates a semiconductor foundry that manufactures chips for other companies."]},
    "AI_INFRA": {"name": "AI infrastructure / cloud", "etf": "XLK", "anchors": [
        "Builds and operates data centers and colocation facilities.",
        "Sells servers, storage systems and networking switches for data centers.",
        "Provides power, cooling and electrical equipment for data centers.",
        "Offers cloud infrastructure: computing capacity, storage and databases rented to businesses."]},
    "APP_SOFTWARE": {"name": "Application layer", "etf": "IGV", "anchors": [
        "Sells business software by subscription: CRM, marketing, sales and customer service applications.",
        "Provides analytics, data and AI platforms that enterprises use to build applications.",
        "Sells productivity, collaboration, design and workflow software to companies.",
        "Provides software for finance, payroll, human resources and accounting."]},
    "CYBER": {"name": "Cybersecurity", "etf": "CIBR", "anchors": [
        "Provides cybersecurity: firewalls, endpoint protection, identity and access management.",
        "Protects networks, cloud workloads and data from cyber attacks and threats."]},
    "CONSUMER_INTERNET": {"name": "Consumer internet / media", "etf": "XLC", "anchors": [
        "Runs a social network and earns money from online advertising.",
        "Operates a search engine and online video platform funded by advertising.",
        "Streams movies, series and music to subscribers.",
        "Runs an online marketplace and e-commerce platform for consumers."]},
    "DEVICES": {"name": "Devices", "etf": "XLK", "anchors": [
        "Designs and sells smartphones, personal computers, tablets and wearables to consumers."]},
    "TELECOM": {"name": "Telecom / cable", "etf": "XLC", "anchors": [
        "Provides wireless phone, broadband internet and cable TV services."]},
}

# Confirmed by the owner 2026-12-01 (proposed from the prototype check): the model was confident but wrong.
CORRECTIONS: dict[str, tuple[str, str]] = {
    "WDC": ("SEMIS", "Storage maker listed with the memory makers in the chip ETF; the model put it with data-center hardware."),
    "DELL": ("AI_INFRA", "Sells servers and storage for data centers; the model put it with chip makers."),
    "EQIX": ("AI_INFRA", "Builds and runs data centers; the model put it with business software."),
    "ADBE": ("APP_SOFTWARE", "Creative and document software sold by subscription; the model put it with consumer internet."),
    "SHOP": ("APP_SOFTWARE", "Commerce software sold to merchants; the model put it with consumer internet."),
    "APP": ("APP_SOFTWARE", "Advertising software sold to app developers; the model put it with consumer internet."),
}

TECH_SECTORS = {"Technology", "Communication Services"}
# Outside Yahoo's technology / communication sectors but part of the AI build-out or the platforms.
TECH_EXTRAS = {"AMZN", "EQIX", "DLR", "VRT"}
EXTRA_UNIVERSE = ["AMZN", "GOOGL", "ORCL", "EQIX", "DLR", "ANET", "VRT", "SMCI", "DELL", "APP", "SHOP", "HUBS", "WDAY", "ZS"]
UNIVERSE_ETFS = ("SMH", "XLK", "IGV", "CIBR", "XLC")


def rules_fingerprint() -> str:
    payload = json.dumps({"model": MODEL, "revision": REVISION, "margin": MARGIN, "corrections": CORRECTIONS,
                          "groups": {key: value["anchors"] for key, value in GROUPS.items()}}, sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()[:8]


VERSION = f"{MODEL.split('/')[-1]}@{REVISION[:7]}/{rules_fingerprint()}"


# ---- the rule, without the model (tested) --------------------------------------------------
def assign(ticker: str, similarities: dict[str, float] | None, sector: str | None) -> dict[str, Any]:
    """One company's grouping from its similarity to each group."""
    symbol = ticker.upper()
    if symbol in CORRECTIONS:
        group, reason = CORRECTIONS[symbol]
        best = _ranked(similarities)
        return {"state": "OVERRIDE", "group": group, "reason": reason, "model_group": best[0][0] if best else None,
                "similarity": dict(best).get(group), "ranked": best[:3]}
    if sector not in TECH_SECTORS and symbol not in TECH_EXTRAS:
        return {"state": "NOT_GROUPED", "group": None, "reason": f"Yahoo sector '{sector}' is outside technology and communication; its GICS sector is used."}
    best = _ranked(similarities)
    if len(best) < 2:
        return {"state": "NOT_GROUPED", "group": None, "reason": "No business description to read."}
    (first, top), (second, runner) = best[0], best[1]
    gap = round(top - runner, 3)
    if gap < MARGIN:
        return {"state": "UNCLEAR", "group": None, "similarity": top, "gap": gap, "ranked": best[:3],
                "reason": f"{GROUPS[first]['name']} ({top:.3f}) and {GROUPS[second]['name']} ({runner:.3f}) are closer than {MARGIN}; the rule-based benchmark is kept."}
    return {"state": "GROUPED", "group": first, "similarity": top, "gap": gap, "ranked": best[:3]}


def _ranked(similarities: dict[str, float] | None) -> list[tuple[str, float]]:
    return sorted(((key, round(float(value), 3)) for key, value in (similarities or {}).items() if key in GROUPS), key=lambda item: -item[1])


# ---- reading the stored file (the site) ------------------------------------------------------
_CACHE: dict[str, Any] = {}


def _mtime(path: Path) -> float | None:
    try:
        return path.stat().st_mtime
    except OSError:
        return None


def _read(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return None


def load(path: Path | None = None, added_path: Path | None = None) -> dict[str, Any] | None:
    """The image's file, plus rows the Mac-side job added under the same VERSION (never replacing a stored row)."""
    path, added_path = path or DATA_PATH, added_path or ADDED_PATH
    key = (str(path), _mtime(path), str(added_path), _mtime(added_path))
    if key[1] is None:
        return None
    if _CACHE.get("key") != key:
        data = _read(path)
        if data is None:
            return None
        added = _read(added_path) or {}
        rows = {ticker: {**row, "added": True} for ticker, row in (added.get("companies") or {}).items()
                if row.get("version") == data.get("version") and ticker not in (data.get("companies") or {})}
        if rows:
            data = {**data, "companies": {**data.get("companies", {}), **rows}, "added_at": added.get("updated_at")}
        _CACHE.update(key=key, data=data)
    return _CACHE["data"]


def stored_version(data: dict[str, Any] | None = None) -> str:
    data = data if data is not None else load()
    return (data or {}).get("version") or "none"


PENDING_REASON = (f"Waiting for the next grouping run (every {JOB_EVERY_HOURS} hours, not during the daily update). "
                  "Until then it reads against its sector by the usual rules.")


def group_for(ticker: str, data: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """The stored grouping for one company, with the group's name, benchmark and defining sentences. A company with no
    row is PENDING; None only when no grouping file is installed at all."""
    data = data if data is not None else load()
    if data is None:
        return None
    row = (data.get("companies") or {}).get(ticker.upper())
    if not row:
        return {"state": "PENDING", "group": None, "ticker": ticker.upper(), "version": data.get("version"), "reason": PENDING_REASON}
    group = row.get("group")
    meta = (data.get("groups") or {}).get(group or "") or GROUPS.get(group or "") or {}
    groups = data.get("groups") or GROUPS
    ranked = [[(groups.get(key) or {}).get("name", key), value] for key, value in row.get("ranked") or []]
    why = None
    if row.get("state") == "NOT_GROUPED":
        why = "OUTSIDE_TECH" if row.get("sector") and row.get("sector") not in TECH_SECTORS and ticker.upper() not in TECH_EXTRAS else "NO_DESCRIPTION"
    return {**row, "ranked": ranked, "why": why, "ticker": ticker.upper(), "version": data.get("version"), "name": meta.get("name"), "etf": meta.get("etf"),
            "anchors": meta.get("anchors"), "peers": [name for name in members(group, data) if name != ticker.upper()] if group else []}


def members(group: str | None, data: dict[str, Any] | None = None) -> list[str]:
    data = data if data is not None else load()
    return sorted(ticker for ticker, row in ((data or {}).get("companies") or {}).items()
                  if group and row.get("group") == group and row.get("state") in ("GROUPED", "OVERRIDE"))


def missing(tickers: list[str], data: dict[str, Any] | None = None) -> list[str]:
    data = data if data is not None else load()
    stored = set(((data or {}).get("companies") or {}))
    return sorted({ticker.upper() for ticker in tickers} - stored)


def group_name(group: str) -> str:
    return (GROUPS.get(group) or {}).get("name") or group


# ---- offline build -----------------------------------------------------------------------------
def universe() -> list[str]:
    import Valuation_model as vm
    watchlist_path = Path(os.environ.get("CHAINSTOX_WATCHLIST", "").strip() or ROOT / "data" / "watchlist.json")
    try:
        watchlist = json.loads(watchlist_path.read_text()).get("tickers", [])
    except (OSError, json.JSONDecodeError):
        watchlist = []
    names = set(watchlist) | set(EXTRA_UNIVERSE) | {name for etf in UNIVERSE_ETFS for name in vm.SECTOR_CANDIDATES.get(etf, [])}
    return sorted(name for name in names if name not in vm.SECTOR_ETFS)


def fetch_descriptions(tickers: list[str]) -> dict[str, dict[str, Any]]:
    import yfinance as yf
    output = {}
    for ticker in tickers:
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                info = yf.Ticker(ticker).info or {}
        except Exception as exc:  # noqa: BLE001
            output[ticker] = {"error": f"{type(exc).__name__}: {exc}"}
            continue
        output[ticker] = {"name": info.get("shortName"), "sector": info.get("sector"), "industry": info.get("industry"),
                          "description": info.get("longBusinessSummary")}
    return output


def build(tickers: list[str] | None = None, descriptions: dict[str, dict[str, Any]] | None = None, encode=None) -> dict[str, Any]:
    """Embed every description and apply `assign`. `encode` (texts -> unit vectors) is injectable for tests."""
    import numpy as np
    tickers = tickers or universe()
    descriptions = descriptions or fetch_descriptions(tickers)
    if encode is None:
        from sentence_transformers import SentenceTransformer
        model = SentenceTransformer(MODEL, revision=REVISION, device="cpu")
        encode = lambda texts: model.encode(texts, normalize_embeddings=True, batch_size=16)   # noqa: E731
    keys = list(GROUPS)
    anchor_vectors = {key: np.asarray(encode(GROUPS[key]["anchors"])) for key in keys}
    readable = [ticker for ticker in tickers if (descriptions.get(ticker) or {}).get("description")]
    vectors = np.asarray(encode([descriptions[ticker]["description"] for ticker in readable])) if readable else []
    companies = {}
    for index, ticker in enumerate(readable):
        similarities = {key: float((anchor_vectors[key] @ vectors[index]).max()) for key in keys}
        info = descriptions[ticker]
        companies[ticker] = {**assign(ticker, similarities, info.get("sector")), "sector": info.get("sector"), "industry": info.get("industry"),
                             "description_sha": hashlib.sha256(info["description"].encode()).hexdigest()[:12]}
    for ticker in tickers:
        if ticker not in companies:
            companies[ticker] = {"state": "NOT_GROUPED", "group": None, "reason": "No business description from Yahoo."}
    return {"version": VERSION, "model": MODEL, "revision": REVISION, "margin": MARGIN, "built_at": dt.date.today().isoformat(),
            "source": "Yahoo Finance business summary (longBusinessSummary)",
            "groups": {key: {"name": value["name"], "etf": value["etf"], "anchors": value["anchors"]} for key, value in GROUPS.items()},
            "corrections": {ticker: {"group": group, "reason": reason} for ticker, (group, reason) in CORRECTIONS.items()},
            "companies": dict(sorted(companies.items()))}


def write(data: dict[str, Any], path: Path | None = None) -> Path:
    path = path or DATA_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(data, indent=1) + "\n")
    temporary.replace(path)
    return path


# ---- the Mac-side job (mock v3) ---------------------------------------------------------------
def in_refresh_window(now: dt.datetime) -> bool:
    """Weekdays 21:45-24:00 UTC: the scheduled daily update (deploy/oracle/docker-compose.yml, 22:00-23:30 UTC)."""
    now = now.astimezone(dt.timezone.utc)
    return now.weekday() < 5 and (now.hour, now.minute) >= (21, 45)


def refresh_running(status_text: str | None) -> bool:
    """True when the app's daily refresh is running, or its status cannot be read (then wait for the next run)."""
    try:
        return json.loads(status_text or "").get("state") == "RUNNING"
    except (ValueError, AttributeError):
        return True


def saved_tickers(state_dir: Path) -> list[str]:
    """The live watchlist plus every company with saved research on the server."""
    names: set[str] = set()
    try:
        names |= set(json.loads((state_dir / "settings" / "watchlist.json").read_text()).get("tickers", []))
    except (OSError, json.JSONDecodeError):
        pass
    for folder in ("verdicts", "company_economics"):
        names |= {path.stem for path in (state_dir / "cache" / folder).glob("*.json") if path.stem != "index"}
    return sorted({name.upper() for name in names if name})


def add(tickers: list[str], base_path: Path, added_path: Path, descriptions: dict[str, dict[str, Any]] | None = None, encode=None) -> dict[str, Any]:
    """Group only the companies with no row yet and store them with the current VERSION. No model is loaded when
    nothing is missing."""
    base = _read(base_path)
    if base is None:
        return {"state": "FAILED", "error": f"no grouping file at {base_path}"}
    if base.get("version") != VERSION:
        return {"state": "SKIPPED", "reason": f"the image's file was built under {base.get('version')}, this job's rules are {VERSION}; deploy first"}
    previous = _read(added_path) or {}
    kept = {ticker: row for ticker, row in (previous.get("companies") or {}).items() if row.get("version") == VERSION}
    todo = missing(tickers, {"companies": {**base.get("companies", {}), **kept}})
    if not todo:
        return {"state": "NOTHING_TO_DO", "added": 0}
    built = build(todo, descriptions, encode)
    rows = {ticker: {**row, "version": VERSION, "added_on": dt.date.today().isoformat()} for ticker, row in built["companies"].items()}
    payload = {"version": VERSION, "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
               "note": "Rows added by the Mac-side grouping job; read with data/business_groups.json.", "companies": dict(sorted({**kept, **rows}.items()))}
    write(payload, added_path)
    return {"state": "ADDED", "added": len(rows), "tickers": sorted(rows), "states": {ticker: row["state"] for ticker, row in rows.items()}}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CHAINSTOX business groups (offline build)")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("build")
    job = sub.add_parser("add", help="the Mac-side job: group companies with no row yet")
    job.add_argument("--state-dir", type=Path, required=True, help="the live state folder, e.g. ~/chainstox/state")
    job.add_argument("--base", type=Path, default=None, help="the image's grouping file (default: data/business_groups.json)")
    job.add_argument("--added", type=Path, default=None, help="where to write added rows (default: <state-dir>/settings/business_groups_added.json)")
    job.add_argument("--status-command", default="", help="prints the app's daily_refresh --status JSON; skip while it says RUNNING")
    show = sub.add_parser("show")
    show.add_argument("ticker")
    args = parser.parse_args(argv)
    if args.command == "build":
        data = build()
        path = write(data)
        states: dict[str, int] = {}
        for row in data["companies"].values():
            states[row["state"]] = states.get(row["state"], 0) + 1
        print(f"wrote {path} ({data['version']}): {states}")
        return 0
    if args.command == "add":
        now = dt.datetime.now(dt.timezone.utc)
        if in_refresh_window(now):
            print(f"{now.isoformat(timespec='seconds')} skipped: daily update window")
            return 0
        if args.status_command:
            import subprocess
            try:
                status = subprocess.run(args.status_command, shell=True, capture_output=True, text=True, timeout=60).stdout
            except subprocess.TimeoutExpired:
                status = None
            if refresh_running(status):
                print(f"{now.isoformat(timespec='seconds')} skipped: the daily refresh is running (or its status could not be read)")
                return 0
        result = add(saved_tickers(args.state_dir), args.base or DATA_PATH, args.added or args.state_dir / "settings" / "business_groups_added.json")
        print(f"{now.isoformat(timespec='seconds')} {json.dumps(result)}")
        return 0 if result["state"] != "FAILED" else 1
    print(json.dumps(group_for(args.ticker), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
