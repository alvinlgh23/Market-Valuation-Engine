import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ValuationReport } from "./valuation-research";

// Results saved to disk by the daily refresh (engine/daily_refresh.py) and by the site's own default valuations.
// The public API reads only these; it never starts a valuation or a market-story build for a request.

const root = () => process.env.CHAINSTOX_SAVED_ROOT?.trim() || path.resolve(process.cwd(), "..");
const TICKER = /^[A-Z][A-Z0-9.^=-]{0,11}$/;
/** Saved more than this many days ago: still served, but labelled STALE (covers weekends without a refresh). */
export const SAVED_STALE_AFTER_DAYS = 4;

export type Saved<T> = { data: T; data_date: string; saved_at: string | null; age_days: number | null; data_state: "CURRENT" | "STALE" };

function dated<T>(data: T, dataDate: unknown, savedAt: unknown, now: Date): Saved<T> | null {
  if (typeof dataDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dataDate)) return null;
  const age = Math.floor((Date.parse(now.toISOString().slice(0, 10)) - Date.parse(dataDate)) / 86_400_000);
  const age_days = Number.isFinite(age) ? Math.max(0, age) : null;
  return { data, data_date: dataDate, saved_at: typeof savedAt === "string" ? savedAt : null, age_days, data_state: age_days != null && age_days <= SAVED_STALE_AFTER_DAYS ? "CURRENT" : "STALE" };
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch { return null; }
}

export async function readSavedValuation(tickerInput: string, now = new Date()): Promise<Saved<ValuationReport> | null> {
  const ticker = tickerInput.trim().toUpperCase();
  if (!TICKER.test(ticker)) return null;
  const saved = await readJson(path.join(root(), ".cache", "valuations", `${ticker}.json`));
  const report = saved?.report as ValuationReport | undefined;
  if (!report || report.report_type !== "intrinsic_valuation" || report.company?.ticker !== ticker) return null;
  return dated(report, saved?.data_date, saved?.saved_at, now);
}

/** Keep a default-assumption valuation the site just built, so the API can serve it later. Never throws. */
export async function saveValuation(ticker: string, report: ValuationReport, now = new Date()) {
  try {
    const dir = path.join(root(), ".cache", "valuations");
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `${ticker}.json`);
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify({ ticker, data_date: now.toISOString().slice(0, 10), saved_at: now.toISOString(), report }));
    await rename(temporary, file);
  } catch (error) {
    console.error(`[saved-research] could not save the ${ticker} valuation: ${(error as Error).message}`);
  }
}

export async function readSavedMarketStory(now = new Date()): Promise<Saved<Record<string, unknown>> | null> {
  const saved = await readJson(path.join(root(), ".cache", "daily", "market_story.json"));
  const story = saved?.data as Record<string, unknown> | undefined;
  if (!story || typeof story !== "object" || !("story" in story)) return null;
  return dated(story, saved?.data_date, saved?.computed_at, now);
}
