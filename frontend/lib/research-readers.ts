import { readFile } from "node:fs/promises";
import path from "node:path";
import { PythonRuntimeError, runPythonJson } from "./python-runtime";

// Saved-data readers shared by the site's own /api/research route and the public /api/v1 API.

const STORY_CACHE_MS = 15 * 60 * 1000;

/** The watchlist changed: the story's holdings step follows the list. */
export function clearMarketStory() { storyCache = null; }

/** Instant (<10ms) saved card reader for Stale-While-Revalidate UI rendering before live Python finishes. */
export async function readCachedVerdict(ticker: string, memory?: (key: string) => unknown) {
  if (!/^[A-Za-z0-9.^=-]{1,12}$/.test(ticker) || ticker.startsWith("-")) return { status: "EMPTY", card: null, source: null };
  const key = ticker.toUpperCase();
  const mem = memory?.(key);
  if (mem) return { status: "OK", card: mem, source: "LIVE" };
  const root = path.resolve(process.cwd(), "..");
  try {
    const saved = JSON.parse(await readFile(path.join(root, ".cache", "verdicts", `${key}.json`), "utf8"));
    if (saved && typeof saved === "object" && saved.axes) return { status: "OK", card: saved, source: "SAVED_CARD" };
  } catch { /* fall back to recorded summary + attribution */ }
  try {
    const csv = await readFile(path.join(root, "data", "history", "verdict.csv"), "utf8");
    const axes: Record<string, { state: string; direction: null; confidence: string; evidence: string[]; missing: string[]; families: string[]; detail: Record<string, unknown> }> = {};
    let lastDate: string | null = null;
    for (const line of csv.split(/\r?\n/).slice(1)) {
      if (!line.startsWith(`verdict.${key}.`)) continue;
      const parts = line.split(",");
      const axisName = parts[0]?.slice(`verdict.${key}.`.length);
      const obsDate = parts[1] || null;
      const valNum = parts[2] ? Number(parts[2]) : null;
      const label = parts[3] || "";
      if (!axisName || !label) continue;
      axes[axisName] = {
        state: label,
        direction: null,
        confidence: "MODERATE",
        evidence: [],
        missing: [],
        families: [],
        detail: axisName === "valuation" && valNum != null && Number.isFinite(valNum) ? { price_to_max_case: valNum } : {}
      };
      if (obsDate && (!lastDate || obsDate > lastDate)) lastDate = obsDate;
    }
    if (!Object.keys(axes).length) return { status: "EMPTY", card: null, source: null };
    let attrFile: Record<string, unknown> | null = null;
    try { attrFile = JSON.parse(await readFile(path.join(root, ".cache", "attribution", `${key}.json`), "utf8")); } catch { attrFile = null; }
    let econName: string = key;
    let archetype = String(attrFile?.archetype ?? "GENERIC_OPERATING_COMPANY");
    try {
      const econ = JSON.parse(await readFile(path.join(root, ".cache", "company_economics", `${key}.json`), "utf8"));
      econName = econ?.company?.name || key;
      archetype = econ?.company_economics?.classification?.primary_archetype || archetype;
    } catch { /* optional */ }
    return {
      status: "OK",
      source: "SAVED_SUMMARY",
      card: {
        ticker: key,
        name: econName,
        archetype,
        sector_etf: attrFile?.sector_etf ?? null,
        generated_on: lastDate ?? "saved",
        axes,
        horizons: {
          tactical: { window: "1-3 months", axes: ["flow", "crowding"] },
          cyclical: { window: "6-12 months", axes: ["macro", "expectations", "fundamentals"] },
          structural: { window: "3-5 years", axes: ["valuation"] }
        },
        contradictions: [],
        changes: [],
        falsification: [],
        next_catalysts: { earnings: null, fomc: null },
        disclaimer: "Saved reading shown immediately while live company data refreshes.",
        attribution: attrFile?.attribution ?? undefined,
        price_reading: attrFile?.reading ?? undefined
      }
    };
  } catch {
    return { status: "EMPTY", card: null, source: null };
  }
}

let storyCache: { at: number; value: unknown } | null = null;
let storyInflight: Promise<unknown> | null = null;

/** Checklists 15-17: the market story, S&P 500 profit breakdown and scenario gate (market_story.py). */
export async function runMarketStory() {
  if (storyCache && Date.now() - storyCache.at < STORY_CACHE_MS) return storyCache.value;
  storyInflight ??= runPythonJson<Record<string, unknown>>(["-B", "market_story.py", "--json"], 300_000)
    .then((value) => { if (!value || typeof value !== "object" || !("story" in value)) throw new PythonRuntimeError("INVALID_JSON", "The market story returned no data."); storyCache = { at: Date.now(), value }; return value; })
    .finally(() => { storyInflight = null; });
  return storyInflight;
}

// Checklist 19.1: ticker suggestions for adding to the watchlist, from the cached SEC company list.
type TickerRow = { ticker: string; name: string };
let tickerIndex: TickerRow[] | null = null;
export async function searchTickers(query: string) {
  if (!tickerIndex) {
    try {
      const raw = JSON.parse(await readFile(path.resolve(process.cwd(), "..", ".cache", "sec_company", "company_tickers.json"), "utf8")) as Record<string, { ticker: string; title: string }>;
      tickerIndex = Object.values(raw).map((row) => ({ ticker: String(row.ticker).toUpperCase(), name: String(row.title) }));
    } catch { tickerIndex = []; }
  }
  const q = query.trim().toUpperCase();
  if (!q) return [];
  // Walkthrough 2026-11-26: names match at the start of a word only ("XLE" no longer finds "Oxley"); share-class,
  // warrant and foreign over-the-counter listings rank after primary listings; one row per company name.
  const word = new RegExp(`(^|[^A-Z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  const secondary = (ticker: string) => /[-.]/.test(ticker) || (ticker.length === 5 && /[FYWUR]$/.test(ticker));
  const exact = tickerIndex.filter((row) => row.ticker === q);
  const prefix = tickerIndex.filter((row) => row.ticker !== q && row.ticker.startsWith(q));
  const named = q.length >= 2 ? tickerIndex.filter((row) => !row.ticker.startsWith(q) && word.test(row.name.toUpperCase())) : [];
  const rank = (rows: TickerRow[]) => [...rows].sort((a, b) => Number(secondary(a.ticker)) - Number(secondary(b.ticker)) || a.ticker.length - b.ticker.length);
  const seen = new Set<string>();
  return [...exact, ...rank(prefix), ...rank(named)]
    .filter((row) => { const key = row.name.toUpperCase(); if (seen.has(key)) return false; seen.add(key); return true; })
    .slice(0, 8)
    .map((row) => ({ ticker: row.ticker, name: cleanCompanyName(row.name) }));
}

/** SEC titles are often upper case with suffixes ("COSTCO WHOLESALE CORP /NEW"); show them as people write them. */
function cleanCompanyName(raw: string) {
  let name = raw.replace(/\s*\/[A-Z]{2,}\/?\s*$/i, "").replace(/,?\s*\b(INC|CORP|CORPORATION|CO|LTD|PLC|N\.V|HOLDINGS?)\.?\s*$/i, "").trim();
  if (name === name.toUpperCase() && name.length > 4) {
    name = name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
    name = name.replace(/\bAdr\b/g, "ADR").replace(/\bAb\b/g, "AB").replace(/\bNv\b/g, "NV")
      .replace(/\bJpmorgan\b/g, "JPMorgan").replace(/\bNvidia\b/g, "NVIDIA").replace(/\bAmd\b/g, "AMD").replace(/\bIbm\b/g, "IBM");
  }
  return name.replace(/\s*&$/, " & Co.");
}
