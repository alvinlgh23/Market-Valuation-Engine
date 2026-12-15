"""Export the filing text and checked quotes the engine already has, as training seed for the filing tagger notebook.

Reads only local caches and data files (no network):

* ``.cache/sec_filings/**/*.htm``: every cached 10-K / 10-Q / 20-F. The management discussion is cut with the engine's
  own ``extract_sections``; filings where no section is found contribute their full clean text (so 20-F wording is
  still represented). Written to ``chainstox_mdna.jsonl``: ``{cik, accession, form, year, text}``.
* ``data/operational_evidence_candidates.json`` and ``data/operational_evidence.json``: quotes that passed the verbatim
  and numeric checks (gold ``kpi_statement``). ``.cache/reviews/*.json`` and ``.cache/writeups/*.json``: quotes the
  review and write-up roles used, which passed the verbatim check (positives of an unknown label; the notebook sends
  them through the labelling model). Written to ``chainstox_seed.jsonl``: ``{text, labels, cik, year, source}``.

Upload both files to ``MyDrive/chainstox_filing_tagger/uploads/`` before running the notebook. Only public filing
text leaves the machine: no positions, no watchlist, no card numbers.

Run from the repository root: ``python ml/filing_tagger/export_seed.py [--out ml/filing_tagger/out]``
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "engine"))

from data_sources.sec_filings import extract_sections, html_to_clean_text  # noqa: E402

FILING_CACHE = ROOT / ".cache" / "sec_filings"
REVIEWS = ROOT / ".cache" / "reviews"
WRITEUPS = ROOT / ".cache" / "writeups"
CANDIDATES = ROOT / "data" / "operational_evidence_candidates.json"
VERIFIED = ROOT / "data" / "operational_evidence.json"
MIN_TEXT = 2_000


def _form_of(text: str) -> str:
    """Form type from the filing's first lines (the cache keeps no form field)."""
    head = text[:20_000]
    for form in ("10-Q", "10-K", "20-F"):
        if re.search(rf"\bFORM\s+{re.escape(form)}\b", head, flags=re.IGNORECASE):
            return form
    return ""


def _year_of(text: str, path: Path) -> int | None:
    m = re.search(r"(20\d\d)(\d\d)(\d\d)\.htm$", path.name)
    if m:
        return int(m.group(1))
    m = re.search(r"\b(20\d\d)\b", text[:5_000])
    return int(m.group(1)) if m else None


def export_mdna() -> list[dict]:
    rows: list[dict] = []
    for path in sorted(FILING_CACHE.rglob("*.htm")):
        try:
            html = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        clean = html_to_clean_text(html)
        form = _form_of(clean)
        if not form:
            continue
        section = extract_sections(clean, form=form).get("item_7") or ""
        text = section if len(section) >= MIN_TEXT else clean
        if len(text) < MIN_TEXT:
            continue
        cik = path.parents[1].name.removeprefix("CIK").lstrip("0") or "0"
        rows.append({"cik": cik, "accession": path.parent.name, "form": form, "year": _year_of(clean, path),
                     "section": "item_7" if text is section else "full_text", "text": text})
    return rows


def _cik_from(entry: dict) -> str | None:
    ident = str(entry.get("entity_identifier") or "")
    return ident.removeprefix("CIK").lstrip("0") or None if ident.startswith("CIK") else None


def export_seed() -> list[dict]:
    rows: list[dict] = []
    seen: set[str] = set()

    def add(text: str, labels: list[str], cik: str | None, year: int | None, source: str) -> None:
        text = re.sub(r"\s+", " ", text or "").strip()
        if len(text) < 40 or text.startswith("|") or text in seen:
            return
        seen.add(text)
        rows.append({"text": text, "labels": labels, "cik": cik, "year": year, "source": source})

    for path, key, status_field in ((CANDIDATES, "candidates", "review_state"), (VERIFIED, "entries", "verification_status")):
        if not path.exists():
            continue
        for entry in json.loads(path.read_text(encoding="utf-8")).get(key, []):
            quote = entry.get("verbatim_quote")
            if not quote or entry.get(status_field) == "REJECTED":
                continue
            year = int(str(entry.get("observation_date") or "")[:4] or 0) or None
            add(quote, ["kpi_statement"], _cik_from(entry), year, f"evidence:{key}")

    for directory, source in ((REVIEWS, "review_quote"), (WRITEUPS, "writeup_quote")):
        if not directory.exists():
            continue
        for path in sorted(directory.glob("*.json")):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except ValueError:
                continue
            year = int(str((data.get("source") or {}).get("filing_date") or "")[:4] or 0) or None
            items = data.get("notes") or []
            items += data.get("management") or []
            for item in items:
                if isinstance(item, dict) and item.get("quote"):
                    add(item["quote"], [], None, year, source)
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--out", default=str(Path(__file__).with_name("out")), help="output folder")
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    mdna = export_mdna()
    seed = export_seed()
    with open(out / "chainstox_mdna.jsonl", "w", encoding="utf-8") as f:
        for row in mdna:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    with open(out / "chainstox_seed.jsonl", "w", encoding="utf-8") as f:
        for row in seed:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    forms = {}
    for row in mdna:
        forms[row["form"]] = forms.get(row["form"], 0) + 1
    print(f"chainstox_mdna.jsonl: {len(mdna)} filings {forms}, {sum(len(r['text']) for r in mdna) / 1e6:.1f}M chars "
          f"({sum(1 for r in mdna if r['section'] == 'full_text')} without a recognised MD&A section, full text used)")
    print(f"chainstox_seed.jsonl: {len(seed)} quotes ({sum(1 for r in seed if r['labels'])} gold kpi_statement, "
          f"{sum(1 for r in seed if not r['labels'])} unlabelled review/write-up quotes)")
    print(f"upload both files from {out} to MyDrive/chainstox_filing_tagger/uploads/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
