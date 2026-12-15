"""Writes train_filing_tagger.ipynb from the cell sources below.

The notebook is kept as generated output so that the cells can be reviewed and diffed as plain Python here.
Run: python ml/filing_tagger/build_notebook.py
"""
from __future__ import annotations

import ast
import json
import sys
from pathlib import Path

OUT = Path(__file__).with_name("train_filing_tagger.ipynb")
cells: list[tuple[str, str]] = []


def md(src: str) -> None:
    cells.append(("markdown", src.strip("\n")))


def code(src: str) -> None:
    cells.append(("code", src.strip("\n")))


# ---------------------------------------------------------------------------------------------------------------------
md(r'''
# CHAINSTOX filing tagger — training notebook

Trains two small encoders that later run **locally on CPU** (ONNX) inside the CHAINSTOX engine:

1. **Sentence classifier** (`deberta-v3-xsmall`, multi-label): tags sentences from the management discussion of 10-K / 10-Q / 20-F filings — one-off items, accounting changes, customer concentration, guidance, supply / demand / capacity / pricing statements, KPI statements, boilerplate.
2. **Passage retriever** (`bge-small-en-v1.5`): ranks a filing's sentences against fixed questions, so the review and write-up models see the *right* 60,000 characters instead of the *first* 60,000.

Both models only **select sentences**. They produce no readings, nothing on the judgment card, nothing in the track record. The verbatim-quote and number checks downstream stay exactly as they are.

**Outputs** (zipped to Drive): `model_quantized.onnx` + `tokenizer.json` for each model, `labels.json`, `thresholds.json`, `queries.json`, and `model_card.json` with the SHA-256 of every file.

**How to run**

- Runtime → Change runtime type → **T4 GPU**.
- Add the labelling key as a Colab secret (key icon in the left bar): `GROQ_API_KEY`, `OPENROUTER_API_KEY` or `GEMINI_API_KEY` — the same names as the repo's `.env`.
- Optional but recommended: run `python ml/filing_tagger/export_seed.py` in the repo and upload the two files it writes to `MyDrive/chainstox_filing_tagger/uploads/`. That adds the 2026 filings of the watchlist companies and the quotes that already passed the deterministic checks.
- First run with `SMOKE_TEST = True` (about 10 minutes end to end), then set it to `False` and run everything again. Every expensive step caches to Drive and resumes.

Pipeline: EDGAR-CORPUS + CHAINSTOX export → sentences → dedup → cue-based candidate pool → weak labels from an LLM (cached, resumable) → optional human spot-check → split **by company** → train classifier → tune thresholds → ONNX int8 → verify → retriever zero-shot → optional fine-tune → ONNX int8 → verify → package.
''')

code(r'''
!pip install -q -U "transformers<5" "datasets>=2.20" "sentence-transformers>=3.1" "optimum[onnxruntime]" "accelerate" scikit-learn sentencepiece protobuf tokenizers openai pandas pyarrow
''')

md(r'''
## 1. Settings
''')

code(r'''
import os, re, json, math, time, random, hashlib, shutil, inspect, datetime as dt
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np
import pandas as pd

SMOKE_TEST = True              # True: tiny end-to-end run. False: full run. Each uses its own folder on Drive.
VERSION = "0.1.0"
SEED = 20261201

# --- data
YEARS = [2016, 2017, 2018, 2019, 2020]   # EDGAR-CORPUS covers 1993-2020; recent language comes from the CHAINSTOX export
FILINGS_PER_YEAR = 400
POOL_PER_LABEL = 1200          # cue-matched sentences per label sent to the labelling model
RANDOM_NEGATIVES = 3000        # sentences with no cue hit, for negatives and boilerplate
CHAINSTOX_MAX = 3000           # sentences from the CHAINSTOX MD&A export (2026 filings); always in the pool

# --- labelling model (weak labels). Same provider URLs and model IDs as config/llm_models.json in the repo.
LABEL_PROVIDER = "groq"        # "groq" | "openrouter" | "google"  (check the provider's daily limit; the step resumes across days)
LABEL_BATCH = 25               # sentences per call
MAX_LABEL_CALLS = 600          # per notebook session
SLEEP_BETWEEN_CALLS = 2.5      # seconds

# --- classifier
BASE_CLASSIFIER = "microsoft/deberta-v3-xsmall"   # best quality at this size; ~75-220 MB on disk depending on QUANTIZE_EMBEDDINGS.
                                                  # smaller alternative: "microsoft/MiniLM-L12-H384-uncased" (~70 MB)
MAX_LEN = 160                  # tokens per sentence
EPOCHS = 4
LR = 3e-5
BATCH = 32
MIN_PRECISION = 0.6            # threshold tuning: best F1 subject to precision >= this, per label

# --- retriever
BASE_RETRIEVER = "BAAI/bge-small-en-v1.5"
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "   # bge's query instruction; saved in the model card
TRAIN_RETRIEVER = True         # fine-tune and keep it only if it beats zero-shot on the validation split

# --- export
TARGET_ARCH = "arm64"          # Mac mini (Apple silicon) and its arm64 Docker image. "avx2" / "avx512_vnni" for x86 hosts.
QUANTIZE_EMBEDDINGS = True     # also int8 the embedding table (Gather); falls back to MatMul-only if onnxruntime refuses

if SMOKE_TEST:
    YEARS, FILINGS_PER_YEAR = [2020], 15
    POOL_PER_LABEL, RANDOM_NEGATIVES, CHAINSTOX_MAX = 30, 80, 200
    MAX_LABEL_CALLS, EPOCHS = 12, 1

random.seed(SEED); np.random.seed(SEED)

try:
    from google.colab import drive
    drive.mount("/content/drive")
    WORK = Path("/content/drive/MyDrive/chainstox_filing_tagger")
except Exception:
    WORK = Path("./chainstox_filing_tagger")
UPLOAD_DIR = WORK / "uploads"                    # put export_seed.py's files here (shared by smoke and full runs)
RUN = WORK / ("smoke" if SMOKE_TEST else f"v{VERSION}")
RAW_DIR, LABEL_DIR, SPLIT_DIR, CLS_DIR, RET_DIR, EXPORT_DIR = [RUN / d for d in ("raw", "labels", "splits", "classifier", "retriever", "export")]
for d in (UPLOAD_DIR, RAW_DIR, LABEL_DIR, SPLIT_DIR, CLS_DIR, RET_DIR, EXPORT_DIR):
    d.mkdir(parents=True, exist_ok=True)
print("run folder:", RUN)
print("uploads folder:", UPLOAD_DIR, "->", sorted(p.name for p in UPLOAD_DIR.iterdir()) or "empty")
''')

code(r'''
# Small helpers used throughout.
def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

def append_jsonl(path, rows):
    with open(path, "a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]

def sid(text):
    """Stable id of a sentence: sha1 of its exact text."""
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

_ABBREV = re.compile(r"\b(Inc|Ltd|Corp|Co|No|Nos|U\.S|U\.K|vs|e\.g|i\.e|Mr|Ms|Mrs|Dr|Jr|Sr|St|approx|etc|Fig|et al)\.", re.I)

def split_sentences(text):
    text = re.sub(r"\s+", " ", text or "").strip()
    text = _ABBREV.sub(lambda m: m.group(0).replace(".", "<DOT>"), text)
    text = re.sub(r"(\d)\.(\d)", r"\1<DOT>\2", text)
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z\"“(\[])", text)
    return [p.replace("<DOT>", ".").strip() for p in parts if p.strip()]

def keep_sentence(s):
    """Drop table rows, headings, number soup and fragments."""
    if not 40 <= len(s) <= 600:
        return False
    if s.lstrip().startswith("|") or s.count("|") >= 2:
        return False
    if sum(ch.isalpha() for ch in s) / len(s) < 0.6:
        return False
    if s.isupper() or re.match(r"^(item|part|note|table of contents)\b", s, re.I):
        return False
    return True

def norm_key(s):
    """Dedup key: lower-case, digits masked, whitespace collapsed."""
    return re.sub(r"\s+", " ", re.sub(r"\d", "#", s.lower())).strip()

def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
''')

md(r'''
## 2. Label schema, retrieval questions, cue patterns

The labels mirror what `filing_reviewer.py` asks the review model to look for, plus the four constraint categories already used in `qualitative_evidence.py` (`SUPPLY_CONSTRAINED`, `DEMAND_LIMITED`, `CAPACITY_EXPANDING`, `PRICING_PRESSURE`). Cue patterns are only used to *choose* which sentences get labelled (to raise the positive rate above the ~5% natural rate); they are not the labels.
''')

code(r'''
LABELS = {
    "one_off_item": "A one-time or non-recurring item that distorts the period: impairment, restructuring, severance, litigation settlement, inventory write-down, gain or loss on a sale, a discrete tax item.",
    "accounting_change": "A change in accounting policy, standard adoption, estimate, restatement, reclassification or segment realignment that affects comparability.",
    "customer_concentration": "Dependence on one or a few customers, partners or suppliers, with or without percentages.",
    "guidance_change": "Management's expectation for a future period (sales, margins, spending, capacity, demand), or a change to earlier guidance.",
    "supply_constrained": "Demand exceeds what the company can supply: shortages, capacity limits, allocation, long lead times, inability to meet demand.",
    "demand_limited": "Demand is the constraint: weak or softening orders, customers cutting spending, inventory correction at customers, order push-outs or cancellations.",
    "capacity_expanding": "Capacity is being added: new plants, fabs, data centres, stores or warehouses; capital spending to expand output.",
    "pricing_pressure": "Lower prices or weaker pricing power: price cuts, discounting, competitive pricing, unfavourable mix, inability to pass costs through.",
    "kpi_statement": "States an operating metric with a number: customers, users, members, RPO or backlog, units or wafers shipped, store count, utilisation, retention, take rate, deposits, production volume. Plain revenue, profit or cash-flow amounts do not count.",
    "boilerplate": "Generic forward-looking-statement, safe-harbour, legal or section-navigation language that could appear in any company's filing. Never combined with another label.",
}
LABEL_LIST = list(LABELS)
RETRIEVAL_LABELS = [l for l in LABEL_LIST if l != "boilerplate"]

# Fixed questions the retriever will be asked in production (several phrasings per label; the max similarity is used).
QUERIES = {
    "one_off_item": ["Was there a one-time charge, impairment, restructuring or settlement in the period?",
                     "A non-recurring item affected results this period.",
                     "Impairment or write-down recorded in the quarter.",
                     "Gain or loss on the sale of a business or asset."],
    "accounting_change": ["Did the company change an accounting policy, estimate or segment structure?",
                          "Adoption of a new accounting standard affected comparability.",
                          "Restatement or reclassification of prior period amounts."],
    "customer_concentration": ["How dependent is the company on a few large customers?",
                               "One customer accounted for a large share of revenue.",
                               "Concentration of revenue among a small number of customers or partners."],
    "guidance_change": ["What does management expect for the coming quarters?",
                        "Management raised or lowered its outlook.",
                        "We expect revenue and margins in the next period to be."],
    "supply_constrained": ["Is the company unable to meet demand because of supply or capacity limits?",
                           "Supply constraints and component shortages limited shipments.",
                           "Demand exceeded available capacity."],
    "demand_limited": ["Is demand weakening or are customers cutting orders?",
                       "Softer demand and inventory correction at customers.",
                       "Customers reduced spending and pushed out orders."],
    "capacity_expanding": ["Is the company adding production capacity, plants or stores?",
                           "Capital spending to expand capacity and open new facilities.",
                           "New fab, plant, data centre or store openings."],
    "pricing_pressure": ["Are prices falling or is the company discounting?",
                         "Lower average selling prices and unfavourable mix reduced margins.",
                         "Competitive pricing pressure in the market."],
    "kpi_statement": ["Operating metrics such as customer count, users, backlog or units shipped, with numbers.",
                      "We had a stated number of customers at period end.",
                      "Remaining performance obligations and backlog amounts."],
}

# Cue patterns: only for building the candidate pool and for an agreement check against the LLM labels.
CUES = {
    "one_off_item": r"\b(impairment|restructuring|one-?time|non-?recurring|write-?(?:down|off)s?|litigation settlement|settlement charge|gain on (?:the )?sale|loss on (?:the )?sale|severance|goodwill impairment)\b",
    "accounting_change": r"\b(adopt(?:ed|ion) of (?:ASU|ASC|SFAS|IFRS|Topic)|new accounting (?:standard|pronouncement)|change in accounting|accounting change|restat(?:ed|ement)|reclassif(?:ied|ication)|change in (?:an )?estimate|realign(?:ed|ment) of (?:our )?(?:reportable )?segments)\b",
    "customer_concentration": r"\b(one customer|single customer|largest customers?|(?:two|three|four|five|ten) (?:largest )?customers|customers? (?:that )?(?:accounted|represented) for|concentration of (?:credit risk|customers)|significant portion of (?:our )?(?:net |total )?(?:revenue|sales))\b",
    "guidance_change": r"\b(we (?:expect|anticipate|project|forecast)|outlook|guidance|for (?:the )?(?:full|fiscal) year 20\d\d,? we|going forward,? we)\b",
    "supply_constrained": r"\b(supply constraints?|constrained supply|capacity constraints?|shortages?|on allocation|lead times?|unable to meet demand|demand (?:exceeded|exceeds|outpaced|outpacing) (?:our )?(?:supply|capacity))\b",
    "demand_limited": r"\b(weak(?:er|ness)? (?:in )?demand|soft(?:er|ness)? (?:in )?demand|demand (?:declined|decreased|softened|weakened)|lower demand|reduced (?:their )?(?:spending|orders)|inventory (?:correction|digestion|destocking)|order (?:cancellations?|push-?outs?))\b",
    "capacity_expanding": r"\b(expand(?:ing|ed)? (?:our )?(?:production |manufacturing )?capacity|new (?:plant|facility|fab|factory|data cent(?:er|re)|distribution cent(?:er|re)|stores?|warehouses?)|capacity expansion|additional capacity|opened \d+ (?:new )?(?:stores|warehouses|locations)|capital expenditures? (?:to|for) (?:expand|increase|support))\b",
    "pricing_pressure": r"\b(pric(?:e|ing) (?:pressure|reductions?|declines?|decreases?|erosion|competition)|lower (?:average )?(?:selling )?prices?|discount(?:ing|s)?|unfavou?rable (?:product |sales )?mix|unable to pass|competitive pricing|promotional (?:activity|environment))\b",
    "kpi_statement": r"\b(customers|subscribers|members|users|DAU|MAU|remaining performance obligations|RPO|backlog|bookings|units? shipped|shipments|wafers?|stores?|warehouses?|locations|utilization|utilisation|net (?:revenue |dollar )?retention|take rate|gross merchandise|payment volume|deposits|net interest margin|CET1|production (?:volume|of)|barrels)\b.*\d",
    "boilerplate": r"\b(forward-looking statements?|safe harbou?r|undue reliance|Private Securities Litigation Reform Act|should be read in conjunction|this (?:discussion|section) (?:contains|should)|except as required by law|actual results (?:could|may) differ)\b",
}
CUE_RX = {k: re.compile(v, re.I) for k, v in CUES.items()}
print(len(LABEL_LIST), "labels;", sum(len(v) for v in QUERIES.values()), "retrieval questions")
''')

md(r'''
## 3. Labelling model key

Provider URLs and model IDs are the ones in the repo's `config/llm_models.json`; the key is read from a Colab secret or the environment, never written anywhere.
''')

code(r'''
PROVIDERS = {
    "groq":       {"base_url": "https://api.groq.com/openai/v1",                            "key_names": ["GROQ_API_KEY"],                   "model": "openai/gpt-oss-120b"},
    "openrouter": {"base_url": "https://openrouter.ai/api/v1",                              "key_names": ["OPENROUTER_API_KEY"],             "model": "nvidia/nemotron-3-ultra-550b-a55b:free"},
    "google":     {"base_url": "https://generativelanguage.googleapis.com/v1beta/openai",   "key_names": ["GEMINI_API_KEY", "GOOGLE_API_KEY"], "model": "gemini-3.8-flash"},
}

def secret(names):
    for name in names:
        value = os.environ.get(name, "").strip()
        if value:
            return value
        try:
            from google.colab import userdata
            value = (userdata.get(name) or "").strip()
            if value:
                return value
        except Exception:
            pass
    return None

LABEL_MODEL = PROVIDERS[LABEL_PROVIDER]["model"]
LABEL_KEY = secret(PROVIDERS[LABEL_PROVIDER]["key_names"])
print(f"labelling model: {LABEL_PROVIDER} / {LABEL_MODEL} | key found: {bool(LABEL_KEY)}")
''')

md(r'''
## 4. Raw sentences

**EDGAR-CORPUS** (`eloukas/edgar-corpus`, Hugging Face): every 10-K 1993-2020 already split by item. We stream a random sample of filings per year and keep Item 7 (MD&A).

**CHAINSTOX export** (optional): `uploads/chainstox_mdna.jsonl` (MD&A text of the filings already cached by the engine, 2026) and `uploads/chainstox_seed.jsonl` (quotes that passed the verbatim and number checks). Produced by `ml/filing_tagger/export_seed.py`.
''')

code(r'''
from datasets import load_dataset

RAW_EDGAR = RAW_DIR / "edgar_sentences.jsonl"

def load_edgar_year(year):
    name = "eloukas/edgar-corpus"
    try:
        ds = load_dataset(name, f"year_{year}", split="train", streaming=True)
    except Exception as exc:   # script-based loading is gone in newer `datasets`; read the parquet conversion instead
        print(f"  default loader failed ({type(exc).__name__}: {str(exc)[:80]}); using the parquet branch")
        files = f"hf://datasets/{name}@refs%2Fconvert%2Fparquet/year_{year}/train/*.parquet"
        ds = load_dataset("parquet", data_files={"train": files}, split="train", streaming=True)
    try:
        ds = ds.select_columns(["filename", "cik", "year", "section_7"])
    except Exception:
        pass
    return ds

def edgar_sentences(year, n_filings):
    ds = load_edgar_year(year).shuffle(seed=SEED + year, buffer_size=1000)
    rows, used = [], 0
    for row in ds:
        text = row.get("section_7") or ""
        if len(text) < 2000:
            continue
        used += 1
        for s in split_sentences(text):
            rows.append({"cik": str(row.get("cik")), "year": int(year), "source": "edgar_corpus", "doc": str(row.get("filename")), "text": s})
        if used >= n_filings:
            break
    print(f"  {year}: {used} filings, {len(rows)} raw sentences")
    return rows

if RAW_EDGAR.exists():
    edgar_rows = read_jsonl(RAW_EDGAR)
    print(f"loaded cached EDGAR sentences: {len(edgar_rows)}")
else:
    edgar_rows = []
    for y in YEARS:
        edgar_rows += edgar_sentences(y, FILINGS_PER_YEAR)
    write_jsonl(RAW_EDGAR, edgar_rows)
    print(f"EDGAR sentences: {len(edgar_rows)} (saved)")
''')

code(r'''
# CHAINSTOX export (optional). Recent filings matter: EDGAR-CORPUS ends in 2020 and knows nothing about AI capex or tariffs.
chain_rows, seed_rows = [], []
p = UPLOAD_DIR / "chainstox_mdna.jsonl"
if p.exists():
    for doc in read_jsonl(p):
        for s in split_sentences(doc["text"]):
            chain_rows.append({"cik": str(doc["cik"]), "year": int(doc.get("year") or 0), "source": "chainstox_mdna", "doc": doc.get("accession"), "text": s})
    print(f"CHAINSTOX MD&A: {len(chain_rows)} raw sentences from {len({r['doc'] for r in chain_rows})} filings")
else:
    print("no chainstox_mdna.jsonl in uploads (optional)")
p = UPLOAD_DIR / "chainstox_seed.jsonl"
if p.exists():
    seed_rows = read_jsonl(p)
    print(f"CHAINSTOX seed quotes: {len(seed_rows)} ({sum(1 for s in seed_rows if s.get('labels'))} with gold labels)")
else:
    print("no chainstox_seed.jsonl in uploads (optional)")
''')

code(r'''
# Clean and deduplicate. Filing language repeats year after year, so without this the test set would be full of
# near-copies of training sentences and every metric would look better than it is.
seen = {}
for r in edgar_rows + chain_rows:
    t = r["text"]
    if not keep_sentence(t):
        continue
    k = norm_key(t)
    if k in seen:
        seen[k]["ciks"].add(r["cik"])
        continue
    seen[k] = {"id": sid(t), "cik": r["cik"], "year": r["year"], "source": r["source"], "doc": r.get("doc"), "text": t, "ciks": {r["cik"]}}
sentences = []
for v in seen.values():
    v["n_ciks"] = len(v.pop("ciks"))
    sentences.append(v)
write_jsonl(RAW_DIR / "sentences.jsonl", sentences)
by_id = {r["id"]: r for r in sentences}

df = pd.DataFrame(sentences)
print(f"{len(sentences)} unique sentences from {df['cik'].nunique()} companies")
print(df.groupby(["source", "year"]).size().to_string())
print("\nrepeated across >=5 companies (mostly boilerplate):", int((df["n_ciks"] >= 5).sum()))
''')

md(r'''
## 5. Candidate pool

Most MD&A sentences carry no label. Labelling everything would spend the model's budget on negatives, so the pool is: up to `POOL_PER_LABEL` cue-matched sentences per label + `RANDOM_NEGATIVES` sentences with no cue + the CHAINSTOX 2026 sentences + the review/write-up quotes from the seed file. The pool is sorted by id so the labelling step can resume.
''')

code(r'''
rng = random.Random(SEED)
by_label, any_hit = defaultdict(list), set()
for r in sentences:
    hits = [l for l, rx in CUE_RX.items() if rx.search(r["text"])]
    r["cues"] = hits
    for l in hits:
        by_label[l].append(r["id"])
    if hits:
        any_hit.add(r["id"])

chosen = set()
for l in LABEL_LIST:
    ids = by_label.get(l, [])
    rng.shuffle(ids)
    chosen.update(ids[:POOL_PER_LABEL])
no_hit = [r["id"] for r in sentences if r["id"] not in any_hit]
rng.shuffle(no_hit)
chosen.update(no_hit[:RANDOM_NEGATIVES])
chain_ids = [r["id"] for r in sentences if r["source"] == "chainstox_mdna"]
rng.shuffle(chain_ids)
chosen.update(chain_ids[:CHAINSTOX_MAX])

# Seed quotes without labels (review notes, management quotes) are valuable positives: they go through the labeller too.
extra = {}
for s in seed_rows:
    if s.get("labels"):
        continue
    for t in split_sentences(s["text"]):
        if keep_sentence(t) and sid(t) not in by_id:
            extra[sid(t)] = {"id": sid(t), "cik": str(s.get("cik") or "chainstox"), "year": int(s.get("year") or 0), "source": s.get("source", "chainstox_seed"), "doc": None, "text": t, "n_ciks": 1, "cues": []}

pool = [by_id[i] for i in chosen] + list(extra.values())
pool.sort(key=lambda r: r["id"])
write_jsonl(RAW_DIR / "pool.jsonl", pool)
print(f"pool: {len(pool)} sentences -> about {math.ceil(len(pool) / LABEL_BATCH)} labelling calls")
print(pd.Series({l: len(by_label.get(l, [])) for l in LABEL_LIST}, name="cue hits in corpus").to_string())
''')

md(r'''
## 6. Weak labels from the LLM (cached, resumable)

Each call labels `LABEL_BATCH` sentences and the result is appended to `labels/llm_labels.jsonl` on Drive, so you can stop at the provider's daily limit and continue tomorrow. Batches whose reply does not have exactly one entry per sentence are discarded, not repaired.
''')

code(r'''
from openai import OpenAI

LABEL_SYSTEM = f"""You label single sentences taken from the management discussion sections of SEC filings (10-K, 10-Q, 20-F).
For each sentence choose every label whose definition the sentence itself clearly states. Choose [] when none applies.
Do not infer from context you do not have, and do not label a sentence because it mentions a topic in passing.

Labels and definitions:
{json.dumps(LABELS, indent=1)}

Rules:
- "boilerplate" is for generic legal, forward-looking-statement and section-navigation language that could appear in any company's filing. It is never combined with another label.
- "kpi_statement" needs an operating metric WITH a number in the sentence. Revenue, profit, expense or cash-flow amounts alone are not operating metrics.
- "guidance_change" covers any management expectation about a future period, not only formal guidance.
- A sentence may carry several labels (for example demand_limited and pricing_pressure).

Reply with JSON only, no prose: {{"labels": [{{"i": 0, "labels": [...]}}, {{"i": 1, "labels": [...]}}, ...]}} with exactly one entry per input sentence, using the input index i."""

def parse_json(text):
    if not text:
        return None
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.S)
    try:
        return json.loads(t)
    except ValueError:
        m = re.search(r"\{.*\}", t, flags=re.S)
        if not m:
            return None
        try:
            return json.loads(m.group(0))
        except ValueError:
            return None

def label_batch(client, model, texts, json_mode=True, max_retries=5):
    user = json.dumps({"sentences": [{"i": i, "text": t} for i, t in enumerate(texts)]}, ensure_ascii=False)
    kwargs = {"response_format": {"type": "json_object"}} if json_mode else {}
    for attempt in range(max_retries):
        try:
            resp = client.chat.completions.create(model=model, temperature=0, messages=[{"role": "system", "content": LABEL_SYSTEM}, {"role": "user", "content": user}], **kwargs)
            data = parse_json(resp.choices[0].message.content)
            entries = data.get("labels") if isinstance(data, dict) else None
            if not isinstance(entries, list):
                return None, "reply was not the expected JSON"
            out = {}
            for e in entries:
                if isinstance(e, dict) and isinstance(e.get("i"), int) and isinstance(e.get("labels"), list):
                    out[e["i"]] = [l for l in e["labels"] if l in LABELS]
            if set(out) != set(range(len(texts))):
                return None, f"reply covered {len(out)} of {len(texts)} sentences"
            return [out[i] for i in range(len(texts))], None
        except Exception as exc:
            msg = f"{type(exc).__name__}: {str(exc)[:200]}"
            if "response_format" in msg.lower() or "json_object" in msg.lower():
                return None, "response_format unsupported"
            if attempt == max_retries - 1:
                return None, msg
            time.sleep(min(60, 5 * 2 ** attempt))
    return None, "retries exhausted"

LLM_LABELS = LABEL_DIR / "llm_labels.jsonl"
done = {r["id"] for r in read_jsonl(LLM_LABELS)} if LLM_LABELS.exists() else set()
todo = [r for r in pool if r["id"] not in done]
print(f"pool {len(pool)} | already labelled {len(done)} | to do {len(todo)} | calls needed {math.ceil(len(todo) / LABEL_BATCH)} | this session max {MAX_LABEL_CALLS}")

if not LABEL_KEY:
    print("no key for", LABEL_PROVIDER, "- skipping the labelling step")
elif todo:
    headers = {"HTTP-Referer": "https://chainstox.alvin-lim.com", "X-Title": "CHAINSTOX filing tagger"} if LABEL_PROVIDER == "openrouter" else None
    client = OpenAI(base_url=PROVIDERS[LABEL_PROVIDER]["base_url"], api_key=LABEL_KEY, default_headers=headers)
    json_mode, calls, ok, streak, labelled_now = True, 0, 0, 0, 0
    for start in range(0, len(todo), LABEL_BATCH):
        if calls >= MAX_LABEL_CALLS or streak >= 5:
            break
        batch = todo[start:start + LABEL_BATCH]
        labels, err = label_batch(client, LABEL_MODEL, [r["text"] for r in batch], json_mode=json_mode)
        calls += 1
        if labels is None and err == "response_format unsupported" and json_mode:
            json_mode = False
            labels, err = label_batch(client, LABEL_MODEL, [r["text"] for r in batch], json_mode=False)
            calls += 1
        if labels is None:
            streak += 1
            print(f"  call {calls} failed: {err}")
            time.sleep(SLEEP_BETWEEN_CALLS)
            continue
        streak = 0
        append_jsonl(LLM_LABELS, [{"id": r["id"], "labels": ls, "provider": LABEL_PROVIDER, "model": LABEL_MODEL, "ts": now_iso()} for r, ls in zip(batch, labels)])
        ok += 1
        labelled_now += len(batch)
        if ok % 10 == 0:
            print(f"  {calls} calls, {ok} ok, {len(done) + labelled_now} labelled so far")
        time.sleep(SLEEP_BETWEEN_CALLS)
    print(f"session: {calls} calls, {ok} ok, {labelled_now} sentences labelled" + (" | stopped after 5 failures in a row (daily limit?)" if streak >= 5 else ""))
    print(f"remaining: {len(todo) - labelled_now} sentences. Re-run this cell (today or tomorrow) to continue.")
''')

md(r'''
## 7. Merge labels, agreement check, human spot-check

Priority: human corrections > gold seed labels > LLM labels. The first run writes `labels/spot_check.csv` (300 rows). To correct: fill `corrected_labels` with `label_a|label_b` or `none`, save as `labels/spot_check_corrected.csv`, re-run from this cell.
''')

code(r'''
llm_rows = read_jsonl(LLM_LABELS) if LLM_LABELS.exists() else []
labels_by_id = {r["id"]: r["labels"] for r in llm_rows}
gold_ids = set()

# Gold seed quotes (passed the engine's verbatim + numeric checks; kpi_statement).
pool_ids = {r["id"] for r in pool}
for s in seed_rows:
    if not s.get("labels"):
        continue
    t = s["text"].strip()
    if len(t) < 40:
        continue
    i = sid(t)
    labels_by_id[i] = [l for l in s["labels"] if l in LABELS]
    gold_ids.add(i)
    if i not in pool_ids:
        pool.append({"id": i, "cik": str(s.get("cik") or "chainstox"), "year": int(s.get("year") or 0), "source": s.get("source", "chainstox_seed"), "doc": None, "text": t, "n_ciks": 1, "cues": [l for l, rx in CUE_RX.items() if rx.search(t)]})
        pool_ids.add(i)

# Human corrections.
n_corr = 0
corr_path = LABEL_DIR / "spot_check_corrected.csv"
if corr_path.exists():
    for _, row in pd.read_csv(corr_path).fillna("").iterrows():
        c = str(row.get("corrected_labels", "")).strip()
        if c:
            labels_by_id[row["id"]] = [] if c.lower() == "none" else [l.strip() for l in c.split("|") if l.strip() in LABELS]
            gold_ids.add(row["id"])
            n_corr += 1

labelled = [dict(r, labels=labels_by_id[r["id"]], gold=r["id"] in gold_ids) for r in pool if r["id"] in labels_by_id]
write_jsonl(LABEL_DIR / "labelled.jsonl", labelled)
print(f"labelled sentences: {len(labelled)} (gold {sum(r['gold'] for r in labelled)}, human-corrected {n_corr})")

counts = Counter(l for r in labelled for l in r["labels"])
print(pd.Series({l: counts.get(l, 0) for l in LABEL_LIST}, name="positives").to_string())
print("no label:", sum(1 for r in labelled if not r["labels"]))

# Agreement between cue patterns and LLM labels (cue precision, and how much the LLM finds beyond the cues).
rows = []
for l in LABEL_LIST:
    cue = {r["id"] for r in labelled if l in r["cues"]}
    pos = {r["id"] for r in labelled if l in r["labels"]}
    rows.append({"label": l, "cue_hits": len(cue), "llm_pos": len(pos), "both": len(cue & pos), "cue_precision": round(len(cue & pos) / max(len(cue), 1), 2), "llm_pos_without_cue": len(pos - cue)})
print(pd.DataFrame(rows).set_index("label").to_string())

# Spot-check file.
spot_path = LABEL_DIR / "spot_check.csv"
if not spot_path.exists() and labelled:
    rng = random.Random(SEED)
    pick, picked = [], set()
    for l in LABEL_LIST:
        cands = [r for r in labelled if l in r["labels"] and r["id"] not in picked]
        rng.shuffle(cands)
        for r in cands[:25]:
            pick.append(r); picked.add(r["id"])
    negs = [r for r in labelled if not r["labels"] and r["id"] not in picked]
    rng.shuffle(negs)
    pick += negs[:50]
    pd.DataFrame([{"id": r["id"], "text": r["text"], "llm_labels": "|".join(r["labels"]) or "none", "corrected_labels": "", "note": ""} for r in pick]).to_csv(spot_path, index=False)
    print(f"\nwrote {spot_path.name} with {len(pick)} rows for a manual check")
''')

md(r'''
## 8. Split by company

Held out **by CIK** (never by random sentence), 15% of companies for test and ~12% for validation. CHAINSTOX sentences (the companies the model will actually run on) go to train only, so the test numbers are for companies the model has never seen.
''')

code(r'''
from sklearn.model_selection import GroupShuffleSplit

def multi_hot(labels):
    return [1.0 if l in labels else 0.0 for l in LABEL_LIST]

chain = [r for r in labelled if str(r["source"]).startswith("chainstox")]
rest = [r for r in labelled if not str(r["source"]).startswith("chainstox")]
groups = np.array([r["cik"] for r in rest])
idx = np.arange(len(rest))
tr_va, te = next(GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=SEED).split(idx, groups=groups))
tr, va = next(GroupShuffleSplit(n_splits=1, test_size=0.12, random_state=SEED).split(tr_va, groups=groups[tr_va]))
train = [rest[i] for i in tr_va[tr]] + chain
val = [rest[i] for i in tr_va[va]]
test = [rest[i] for i in te]
for name, rows in (("train", train), ("val", val), ("test", test)):
    write_jsonl(SPLIT_DIR / f"{name}.jsonl", rows)

Y_train, Y_val, Y_test = (np.array([multi_hot(r["labels"]) for r in rows]) for rows in (train, val, test))
table = pd.DataFrame({"train": Y_train.sum(0), "val": Y_val.sum(0), "test": Y_test.sum(0)}, index=LABEL_LIST).astype(int)
table.loc["(sentences)"] = [len(train), len(val), len(test)]
table.loc["(companies)"] = [len({r["cik"] for r in train}), len({r["cik"] for r in val}), len({r["cik"] for r in test})]
print(table.to_string())
thin = [l for l, n in zip(LABEL_LIST, Y_val.sum(0)) if n < 10]
if thin:
    print("\nWARNING: fewer than 10 validation positives for", thin, "- thresholds for these labels will stay at 0.5")
''')

md(r'''
## 9. Train the sentence classifier

Multi-label, weighted BCE (rare labels up-weighted, capped at 10x). The best epoch by macro-F1 on validation is kept.
''')

code(r'''
import torch
from datasets import Dataset
from transformers import AutoTokenizer, AutoModelForSequenceClassification, TrainingArguments, Trainer, DataCollatorWithPadding, set_seed
from sklearn.metrics import f1_score, precision_score, recall_score

set_seed(SEED)
device = "cuda" if torch.cuda.is_available() else "cpu"
print("device:", device, "| base:", BASE_CLASSIFIER)

tok = AutoTokenizer.from_pretrained(BASE_CLASSIFIER)

def to_dataset(rows):
    ds = Dataset.from_dict({"text": [r["text"] for r in rows], "labels": [multi_hot(r["labels"]) for r in rows]})
    return ds.map(lambda b: tok(b["text"], truncation=True, max_length=MAX_LEN), batched=True, remove_columns=["text"])

ds_train, ds_val, ds_test = to_dataset(train), to_dataset(val), to_dataset(test)

model = AutoModelForSequenceClassification.from_pretrained(
    BASE_CLASSIFIER, num_labels=len(LABEL_LIST), problem_type="multi_label_classification",
    id2label={i: l for i, l in enumerate(LABEL_LIST)}, label2id={l: i for i, l in enumerate(LABEL_LIST)})

pos = Y_train.sum(0)
pos_weight = torch.tensor(np.clip((len(Y_train) - pos) / np.maximum(pos, 1), 1.0, 10.0), dtype=torch.float32)
print("pos_weight:", dict(zip(LABEL_LIST, np.round(pos_weight.numpy(), 1))))

class WeightedTrainer(Trainer):
    def compute_loss(self, model, inputs, return_outputs=False, **kwargs):
        labels = inputs.pop("labels")
        outputs = model(**inputs)
        loss = torch.nn.functional.binary_cross_entropy_with_logits(outputs.logits.float(), labels.float(), pos_weight=pos_weight.to(outputs.logits.device))
        return (loss, outputs) if return_outputs else loss

def compute_metrics(eval_pred):
    logits, labels = eval_pred
    preds = (1 / (1 + np.exp(-logits)) >= 0.5).astype(int)
    labels = labels.astype(int)
    return {"f1_macro": f1_score(labels, preds, average="macro", zero_division=0), "f1_micro": f1_score(labels, preds, average="micro", zero_division=0)}

def training_args(**kw):
    try:
        return TrainingArguments(**kw)
    except TypeError:            # older transformers
        kw["evaluation_strategy"] = kw.pop("eval_strategy")
        return TrainingArguments(**kw)

args = training_args(
    output_dir=str(CLS_DIR / "runs"), per_device_train_batch_size=BATCH, per_device_eval_batch_size=64,
    learning_rate=LR, num_train_epochs=EPOCHS, warmup_ratio=0.1, weight_decay=0.01,
    eval_strategy="epoch", save_strategy="epoch", load_best_model_at_end=True, metric_for_best_model="f1_macro", greater_is_better=True,
    save_total_limit=1, fp16=(device == "cuda"), logging_steps=50, seed=SEED, report_to="none", dataloader_num_workers=2)

tok_kw = {"processing_class": tok} if "processing_class" in inspect.signature(Trainer.__init__).parameters else {"tokenizer": tok}
trainer = WeightedTrainer(model=model, args=args, train_dataset=ds_train, eval_dataset=ds_val,
                          data_collator=DataCollatorWithPadding(tok), compute_metrics=compute_metrics, **tok_kw)
trainer.train()

CLS_MODEL_DIR = CLS_DIR / "model"
trainer.save_model(str(CLS_MODEL_DIR))
tok.save_pretrained(str(CLS_MODEL_DIR))
print("saved to", CLS_MODEL_DIR)
''')

md(r'''
## 10. Thresholds on validation, report on test

Per label: the threshold with the best F1 among those with precision ≥ `MIN_PRECISION` (default 0.5 if none qualifies or the label has fewer than 10 validation positives). Test numbers are at the tuned thresholds and on unseen companies.
''')

code(r'''
def predict_probs(ds):
    out = trainer.predict(ds)
    return 1 / (1 + np.exp(-out.predictions)), np.array(out.label_ids).astype(int)

P_val, Yv = predict_probs(ds_val)
P_test, Yt = predict_probs(ds_test)

thresholds = {}
for j, l in enumerate(LABEL_LIST):
    best_t, best_f = 0.5, -1.0
    if Yv[:, j].sum() >= 10:
        for t in np.arange(0.20, 0.91, 0.05):
            pred = (P_val[:, j] >= t).astype(int)
            p = precision_score(Yv[:, j], pred, zero_division=0)
            f = f1_score(Yv[:, j], pred, zero_division=0)
            if p >= MIN_PRECISION and f > best_f:
                best_t, best_f = float(t), f
    thresholds[l] = round(best_t if best_f >= 0 else 0.5, 2)

def report(P, Y, thr):
    rows = []
    for j, l in enumerate(LABEL_LIST):
        pred = (P[:, j] >= thr[l]).astype(int)
        rows.append({"label": l, "threshold": thr[l], "precision": precision_score(Y[:, j], pred, zero_division=0),
                     "recall": recall_score(Y[:, j], pred, zero_division=0), "f1": f1_score(Y[:, j], pred, zero_division=0), "support": int(Y[:, j].sum())})
    df = pd.DataFrame(rows).set_index("label")
    df.loc["macro"] = [np.nan, df["precision"].mean(), df["recall"].mean(), df["f1"].mean(), int(df["support"].sum())]
    return df

rep_val, rep_test = report(P_val, Yv, thresholds), report(P_test, Yt, thresholds)
print("VALIDATION\n" + rep_val.round(3).to_string())
print("\nTEST (unseen companies)\n" + rep_test.round(3).to_string())

metrics = {"val": rep_val.round(4).to_dict(orient="index"), "test": rep_test.round(4).to_dict(orient="index"), "macro_f1_test": round(float(rep_test.loc["macro", "f1"]), 4)}
(CLS_DIR / "thresholds.json").write_text(json.dumps(thresholds, indent=2))
(CLS_DIR / "labels.json").write_text(json.dumps({"labels": LABEL_LIST, "definitions": LABELS}, indent=2))
(CLS_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2))
''')

code(r'''
# Read the mistakes: the quickest way to find a bad label definition or a labelling-model habit.
pd.set_option("display.max_colwidth", 160)
for j, l in enumerate(LABEL_LIST):
    pred = P_test[:, j] >= thresholds[l]
    fp = [(round(float(P_test[i, j]), 2), test[i]["text"]) for i in np.where(pred & (Yt[:, j] == 0))[0]]
    fn = [(round(float(P_test[i, j]), 2), test[i]["text"]) for i in np.where(~pred & (Yt[:, j] == 1))[0]]
    fp.sort(reverse=True); fn.sort()
    print(f"\n=== {l}: {len(fp)} false positives, {len(fn)} false negatives (test)")
    for p, t in fp[:3]:
        print(f"  FP {p}: {t[:160]}")
    for p, t in fn[:3]:
        print(f"  FN {p}: {t[:160]}")
''')

md(r'''
## 11. Export the classifier to ONNX (int8) and verify

Checks before anything is shipped:
1. the `tokenizers`-only encoding (what the engine will use: no `transformers`, no `torch`) equals the HF tokenizer's;
2. ONNX fp32 logits match PyTorch;
3. int8 keeps the test macro-F1 within 0.02 of fp32, otherwise the fp32 file is shipped instead;
4. two runs with one thread give bit-identical outputs.
''')

code(r'''
import onnxruntime as ort
import tokenizers
from tokenizers import Tokenizer
from optimum.exporters.onnx import main_export
from optimum.onnxruntime import ORTQuantizer
from optimum.onnxruntime.configuration import AutoQuantizationConfig

CLS_ONNX = EXPORT_DIR / "classifier"
if CLS_ONNX.exists():
    shutil.rmtree(CLS_ONNX)
main_export(model_name_or_path=str(CLS_MODEL_DIR), output=str(CLS_ONNX), task="text-classification", opset=17)
tok.save_pretrained(str(CLS_ONNX))

QCONF = {"arm64": AutoQuantizationConfig.arm64, "avx2": AutoQuantizationConfig.avx2, "avx512_vnni": AutoQuantizationConfig.avx512_vnni}

def quantize(onnx_dir, quantize_embeddings):
    quantizer = ORTQuantizer.from_pretrained(str(onnx_dir), file_name="model.onnx")
    kw = {"is_static": False, "per_channel": False}
    if quantize_embeddings:
        try:
            quantizer.quantize(save_dir=str(onnx_dir), quantization_config=QCONF[TARGET_ARCH](operators_to_quantize=["MatMul", "Add", "Gather"], **kw))
            return "MatMul+Add+Gather"
        except Exception as exc:
            print(f"  embedding quantization refused ({type(exc).__name__}); falling back to MatMul-only")
    quantizer.quantize(save_dir=str(onnx_dir), quantization_config=QCONF[TARGET_ARCH](**kw))
    return "MatMul+Add"

cls_quant_ops = quantize(CLS_ONNX, QUANTIZE_EMBEDDINGS)
for f in ("model.onnx", "model_quantized.onnx"):
    print(f"  {f}: {(CLS_ONNX / f).stat().st_size / 1e6:.0f} MB")

def ort_session(path):
    so = ort.SessionOptions()
    so.intra_op_num_threads = 1
    so.inter_op_num_threads = 1
    so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])

def rust_encode(tk, texts, max_len, pad_id, pad_token):
    tk.enable_truncation(max_len)
    tk.enable_padding(pad_id=pad_id, pad_token=pad_token)
    enc = tk.encode_batch(texts)
    return (np.array([e.ids for e in enc], dtype=np.int64), np.array([e.attention_mask for e in enc], dtype=np.int64), np.array([e.type_ids for e in enc], dtype=np.int64))

def ort_run(sess, ids, mask, types, batch=32):
    names = [i.name for i in sess.get_inputs()]
    outs = []
    for s in range(0, len(ids), batch):
        feed = {"input_ids": ids[s:s + batch], "attention_mask": mask[s:s + batch], "token_type_ids": types[s:s + batch]}
        outs.append(sess.run(None, {n: feed[n] for n in names})[0])
    return np.concatenate(outs)

check_rows = (test if len(test) >= 64 else train)[:512]
texts = [r["text"] for r in check_rows]
Yc = np.array([multi_hot(r["labels"]) for r in check_rows]).astype(int)

# 1. tokenizers-only == HF tokenizer
tk = Tokenizer.from_file(str(CLS_ONNX / "tokenizer.json"))
ids, mask, types = rust_encode(tk, texts, MAX_LEN, tok.pad_token_id, tok.pad_token)
hf = tok(texts, truncation=True, max_length=MAX_LEN, padding=True, return_tensors="np")
same = ids.shape == hf["input_ids"].shape and bool((ids == hf["input_ids"]).all())
print("tokenizers-only encoding equals HF tokenizer:", same)
if not same:
    print("  WARNING: the engine must then use the HF tokenizer or the model must be re-exported; investigate before shipping")

# 2. torch vs ONNX fp32
model_cpu = trainer.model.to("cpu").eval()
with torch.no_grad():
    ref = model_cpu(input_ids=torch.tensor(ids), attention_mask=torch.tensor(mask)).logits.numpy()
fp32 = ort_run(ort_session(CLS_ONNX / "model.onnx"), ids, mask, types)
print(f"max |torch - onnx fp32| = {np.abs(ref - fp32).max():.5f}")

# 3. int8 accuracy
sess_q = ort_session(CLS_ONNX / "model_quantized.onnx")
int8 = ort_run(sess_q, ids, mask, types)
thr_vec = np.array([thresholds[l] for l in LABEL_LIST])
f1_fp32 = f1_score(Yc, (1 / (1 + np.exp(-fp32)) >= thr_vec).astype(int), average="macro", zero_division=0)
f1_int8 = f1_score(Yc, (1 / (1 + np.exp(-int8)) >= thr_vec).astype(int), average="macro", zero_division=0)
print(f"macro-F1 on {len(texts)} sentences: fp32 {f1_fp32:.3f} | int8 {f1_int8:.3f}")
CLS_SHIP = "model_quantized.onnx" if f1_fp32 - f1_int8 <= 0.02 else "model.onnx"
print("shipping:", CLS_SHIP)

# 4. determinism
again = ort_run(sess_q, ids, mask, types)
print("bit-identical across two runs (1 thread):", bool(np.array_equal(int8, again)))

(CLS_ONNX / "inference.json").write_text(json.dumps({
    "file": CLS_SHIP, "max_length": MAX_LEN, "pad_id": tok.pad_token_id, "inputs": [i.name for i in sess_q.get_inputs()],
    "output": "logits", "activation": "sigmoid", "intra_op_num_threads": 1, "quantized_ops": cls_quant_ops, "target_arch": TARGET_ARCH}, indent=2))
shutil.copy(CLS_DIR / "labels.json", CLS_ONNX / "labels.json")
shutil.copy(CLS_DIR / "thresholds.json", CLS_ONNX / "thresholds.json")
''')

md(r'''
## 12. Retriever: zero-shot baseline

For each label, the questions in `QUERIES` are embedded and each test sentence scored by its best match. Recall@k tells what share of the label's sentences land in the top k of a pool of a few thousand unseen sentences — a stand-in for "top 20 passages of one filing".
''')

code(r'''
from sentence_transformers import SentenceTransformer

def retriever_eval(st_model, rows, Y, ks=(20, 50, 100)):
    emb = st_model.encode([r["text"] for r in rows], normalize_embeddings=True, batch_size=128, show_progress_bar=False)
    out = {}
    for l in RETRIEVAL_LABELS:
        j = LABEL_LIST.index(l)
        rel = Y[:, j].astype(bool)
        if rel.sum() == 0:
            continue
        q = st_model.encode([QUERY_PREFIX + s for s in QUERIES[l]], normalize_embeddings=True, show_progress_bar=False)
        scores = (emb @ q.T).max(1)
        order = np.argsort(-scores)
        out[l] = {f"recall@{k}": round(float(rel[order[:k]].sum() / rel.sum()), 3) for k in ks} | {"support": int(rel.sum())}
    df = pd.DataFrame(out).T
    df.loc["mean"] = df.mean()
    return df

base_retriever = SentenceTransformer(BASE_RETRIEVER, device=device)
zs_val = retriever_eval(base_retriever, val, Y_val)
zs_test = retriever_eval(base_retriever, test, Y_test)
print("ZERO-SHOT, validation\n" + zs_val.round(3).to_string())
print("\nZERO-SHOT, test\n" + zs_test.round(3).to_string())
''')

md(r'''
## 13. Retriever: fine-tune (optional) and keep only if it helps

Triplets (question, positive sentence, hard negative). Hard negatives are the sentences the zero-shot model ranks highly for a question although they do not carry the label — exactly the mistakes we want it to stop making. If validation recall@20 does not improve, the zero-shot model is kept.
''')

code(r'''
RET_MODEL_DIR = RET_DIR / "model"
chosen_retriever, retriever_finetuned = base_retriever, False

if TRAIN_RETRIEVER and len(train) >= 200:
    from datasets import Dataset as HFDataset
    from sentence_transformers import SentenceTransformerTrainer, SentenceTransformerTrainingArguments, losses
    from sentence_transformers.training_args import BatchSamplers

    rng = random.Random(SEED)
    train_texts = [r["text"] for r in train]
    train_emb = base_retriever.encode(train_texts, normalize_embeddings=True, batch_size=128, show_progress_bar=False)
    anchors, positives, negatives = [], [], []
    for l in RETRIEVAL_LABELS:
        j = LABEL_LIST.index(l)
        pos_idx = np.where(Y_train[:, j] == 1)[0]
        if len(pos_idx) < 5:
            continue
        q = base_retriever.encode([QUERY_PREFIX + s for s in QUERIES[l]], normalize_embeddings=True, show_progress_bar=False)
        scores = (train_emb @ q.T).max(1)
        order = np.argsort(-scores)
        hard = [i for i in order[: max(50, 3 * len(pos_idx))] if Y_train[i, j] == 0]
        easy = [i for i in np.where(Y_train[:, j] == 0)[0]]
        for i in pos_idx:
            neg_pool = hard if (hard and rng.random() < 0.8) else easy
            anchors.append(QUERY_PREFIX + rng.choice(QUERIES[l]))
            positives.append(train_texts[i])
            negatives.append(train_texts[rng.choice(neg_pool)])
    print(f"{len(anchors)} triplets")

    ft_model = SentenceTransformer(BASE_RETRIEVER, device=device)
    ft_args = SentenceTransformerTrainingArguments(
        output_dir=str(RET_DIR / "runs"), num_train_epochs=1, per_device_train_batch_size=32, learning_rate=2e-5, warmup_ratio=0.1,
        fp16=(device == "cuda"), batch_sampler=BatchSamplers.NO_DUPLICATES, seed=SEED, report_to="none", save_strategy="no", logging_steps=50)
    ft_trainer = SentenceTransformerTrainer(model=ft_model, args=ft_args, train_dataset=HFDataset.from_dict({"anchor": anchors, "positive": positives, "negative": negatives}),
                                            loss=losses.MultipleNegativesRankingLoss(ft_model))
    ft_trainer.train()

    ft_val = retriever_eval(ft_model, val, Y_val)
    print("FINE-TUNED, validation\n" + ft_val.round(3).to_string())
    if ft_val.loc["mean", "recall@20"] > zs_val.loc["mean", "recall@20"]:
        chosen_retriever, retriever_finetuned = ft_model, True
        print(f"\nkeeping the fine-tuned retriever (val recall@20 {ft_val.loc['mean', 'recall@20']:.3f} > {zs_val.loc['mean', 'recall@20']:.3f})")
    else:
        print("\nfine-tuning did not help on validation; keeping the zero-shot model")
else:
    print("retriever fine-tuning skipped (TRAIN_RETRIEVER is False or too little data)")

if RET_MODEL_DIR.exists():
    shutil.rmtree(RET_MODEL_DIR)
chosen_retriever.save(str(RET_MODEL_DIR))
ret_test = retriever_eval(chosen_retriever, test, Y_test)
print("\nCHOSEN RETRIEVER, test\n" + ret_test.round(3).to_string())
''')

md(r'''
## 14. Export the retriever to ONNX (int8) and verify

The engine will take the CLS vector of `last_hidden_state` and L2-normalise it (that is what bge does). Checked here against sentence-transformers' own embeddings.
''')

code(r'''
RET_ONNX = EXPORT_DIR / "retriever"
if RET_ONNX.exists():
    shutil.rmtree(RET_ONNX)
main_export(model_name_or_path=str(RET_MODEL_DIR), output=str(RET_ONNX), task="feature-extraction", opset=17)
ret_tok = AutoTokenizer.from_pretrained(str(RET_MODEL_DIR))
ret_tok.save_pretrained(str(RET_ONNX))
ret_quant_ops = quantize(RET_ONNX, QUANTIZE_EMBEDDINGS)
for f in ("model.onnx", "model_quantized.onnx"):
    print(f"  {f}: {(RET_ONNX / f).stat().st_size / 1e6:.0f} MB")

RET_MAX_LEN = int(chosen_retriever.max_seq_length)
rtk = Tokenizer.from_file(str(RET_ONNX / "tokenizer.json"))
r_ids, r_mask, r_types = rust_encode(rtk, texts, RET_MAX_LEN, ret_tok.pad_token_id, ret_tok.pad_token)
r_hf = ret_tok(texts, truncation=True, max_length=RET_MAX_LEN, padding=True, return_tensors="np")
print("tokenizers-only encoding equals HF tokenizer:", r_ids.shape == r_hf["input_ids"].shape and bool((r_ids == r_hf["input_ids"]).all()))

def ort_embed(sess, ids, mask, types, batch=32):
    names = [i.name for i in sess.get_inputs()]
    outs = []
    for s in range(0, len(ids), batch):
        feed = {"input_ids": ids[s:s + batch], "attention_mask": mask[s:s + batch], "token_type_ids": types[s:s + batch]}
        hidden = sess.run(None, {n: feed[n] for n in names})[0]
        cls = hidden[:, 0, :]
        outs.append(cls / np.linalg.norm(cls, axis=1, keepdims=True))
    return np.concatenate(outs)

ref_emb = chosen_retriever.encode(texts, normalize_embeddings=True, batch_size=64, show_progress_bar=False)
for f in ("model.onnx", "model_quantized.onnx"):
    sess_r = ort_session(RET_ONNX / f)
    emb = ort_embed(sess_r, r_ids, r_mask, r_types)
    cos = (emb * ref_emb).sum(1)
    print(f"  {f}: cosine to sentence-transformers min {cos.min():.4f} mean {cos.mean():.4f}")
    if f == "model_quantized.onnx":
        print("  bit-identical across two runs (1 thread):", bool(np.array_equal(emb, ort_embed(sess_r, r_ids, r_mask, r_types))))
        RET_SHIP = "model_quantized.onnx" if cos.min() > 0.97 else "model.onnx"
print("shipping:", RET_SHIP)

(RET_ONNX / "queries.json").write_text(json.dumps({"query_prefix": QUERY_PREFIX, "queries": QUERIES}, indent=2))
(RET_ONNX / "inference.json").write_text(json.dumps({
    "file": RET_SHIP, "max_length": RET_MAX_LEN, "pad_id": ret_tok.pad_token_id, "inputs": [i.name for i in sess_r.get_inputs()],
    "output": "last_hidden_state", "pooling": "cls", "normalize": True, "intra_op_num_threads": 1, "quantized_ops": ret_quant_ops, "target_arch": TARGET_ARCH}, indent=2))
''')

md(r'''
## 15. Package: model card + zip

Everything the engine needs, with a SHA-256 per file. The engine will refuse a model folder whose hashes do not match the card.
''')

code(r'''
import transformers, sentence_transformers, optimum

PKG = EXPORT_DIR / f"filing_tagger_v{VERSION}" / "filing_tagger"
if PKG.parent.exists():
    shutil.rmtree(PKG.parent)
(PKG / "classifier").mkdir(parents=True)
(PKG / "retriever").mkdir(parents=True)

for f in (CLS_SHIP, "tokenizer.json", "labels.json", "thresholds.json", "inference.json"):
    shutil.copy(CLS_ONNX / f, PKG / "classifier" / f)
for f in (RET_SHIP, "tokenizer.json", "queries.json", "inference.json"):
    shutil.copy(RET_ONNX / f, PKG / "retriever" / f)

files = {str(p.relative_to(PKG)): {"sha256": sha256_file(p), "bytes": p.stat().st_size} for p in sorted(PKG.rglob("*")) if p.is_file()}
card = {
    "name": "chainstox-filing-tagger",
    "version": VERSION,
    "created_at": now_iso(),
    "smoke_test": SMOKE_TEST,
    "purpose": "Selects sentences from SEC filing text for the review and write-up roles. Produces no readings, no scores and nothing in the track record.",
    "classifier": {"base_model": BASE_CLASSIFIER, "labels": LABEL_LIST, "thresholds": thresholds, "max_length": MAX_LEN, "file": f"classifier/{CLS_SHIP}",
                   "metrics_test": metrics["test"], "macro_f1_test": metrics["macro_f1_test"]},
    "retriever": {"base_model": BASE_RETRIEVER, "fine_tuned": retriever_finetuned, "pooling": "cls", "normalize": True, "query_prefix": QUERY_PREFIX,
                  "max_length": RET_MAX_LEN, "file": f"retriever/{RET_SHIP}", "metrics_test": ret_test.round(4).to_dict(orient="index")},
    "training": {"seed": SEED, "sources": {"edgar_corpus": {"years": YEARS, "filings_per_year": FILINGS_PER_YEAR}, "chainstox_mdna_sentences": len(chain_rows), "chainstox_seed_quotes": len(seed_rows)},
                 "label_model": f"{LABEL_PROVIDER}:{LABEL_MODEL}", "n_llm_labelled": len(llm_rows), "n_gold": len(gold_ids), "n_human_corrected": n_corr,
                 "split": "grouped by CIK; CHAINSTOX sentences train-only", "n_train": len(train), "n_val": len(val), "n_test": len(test),
                 "epochs": EPOCHS, "learning_rate": LR, "batch_size": BATCH, "min_precision_for_thresholds": MIN_PRECISION},
    "quantization": {"type": "dynamic int8", "target_arch": TARGET_ARCH, "classifier_ops": cls_quant_ops, "retriever_ops": ret_quant_ops},
    "runtime": {"onnxruntime": ort.__version__, "tokenizers": tokenizers.__version__, "intra_op_num_threads": 1,
                "exported_with": {"transformers": transformers.__version__, "optimum": optimum.__version__, "sentence_transformers": sentence_transformers.__version__}},
    "files": files,
}
(PKG / "model_card.json").write_text(json.dumps(card, indent=2))

zip_path = shutil.make_archive(str(EXPORT_DIR / f"filing_tagger_v{VERSION}"), "zip", root_dir=str(PKG.parent))
print("package:", zip_path, f"({Path(zip_path).stat().st_size / 1e6:.0f} MB)")
for name, info in files.items():
    print(f"  {info['bytes'] / 1e6:7.1f} MB  {info['sha256'][:12]}  {name}")
print("\nclassifier macro-F1 (test):", metrics["macro_f1_test"], "| retriever mean recall@20 (test):", round(float(ret_test.loc["mean", "recall@20"]), 3))
''')

md(r'''
## 16. Next steps

1. Download `export/filing_tagger_v<version>.zip` from Drive and unpack it into the repo as `models/filing_tagger/` (keep the folder name; the engine will check `model_card.json` hashes).
2. `engine/filing_tagger.py` (next PR) loads the two ONNX files with `onnxruntime` + `tokenizers` only, tags a filing's sentences, caches the result under `.cache/filing_tags/{accession}.json`, and `filing_reviewer.latest_mdna` picks the passages from the tags instead of cutting the text at 60,000 characters. No reading changes; no model folder → the pipeline behaves exactly as today.
3. If a label's test precision is poor, look at the false positives above first: in practice it is almost always the label definition or the labelling model's habit, not the classifier. Fix the definition, re-label only that label's pool, re-train.
''')


# ---------------------------------------------------------------------------------------------------------------------
def main() -> int:
    for n, (kind, src) in enumerate(cells):
        if kind == "code" and not src.startswith("!"):
            try:
                ast.parse(src)
            except SyntaxError as exc:
                print(f"syntax error in code cell {n}: {exc}", file=sys.stderr)
                return 1
    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "colab": {"provenance": [], "gpuType": "T4", "name": "train_filing_tagger.ipynb"},
            "kernelspec": {"name": "python3", "display_name": "Python 3"},
            "language_info": {"name": "python"},
            "accelerator": "GPU",
        },
        "cells": [],
    }
    for n, (kind, src) in enumerate(cells):
        cell: dict = {"cell_type": kind, "id": f"cell-{n:02d}", "metadata": {}, "source": src}
        if kind == "code":
            cell["execution_count"] = None
            cell["outputs"] = []
        nb["cells"].append(cell)
    OUT.write_text(json.dumps(nb, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT.name} with {len(cells)} cells")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
