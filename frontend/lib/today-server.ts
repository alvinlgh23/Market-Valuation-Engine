import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CompareNumbers, Flip, TodayHolding, TodayPayload } from "./today-model";
import { watchlistFile } from "./stored";

// Today's per-holding read: only the stored judgment cards (.cache/verdicts) and the track record. No network, no
// Python, nothing recalculated - each field is copied from what the card's fixed rules and checked AI review stored.

const ROOT = path.resolve(process.cwd(), "..");
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

async function readJson(file: string): Promise<Json | null> {
  try { return obj(JSON.parse(await readFile(file, "utf8"))); } catch { return null; }
}

function holding(ticker: string, card: Json): TodayHolding {
  const axes = obj(card.axes);
  const conclusion = obj(card.conclusion);
  const recent = obj(pick(card, "attribution", "recent_move"));
  const since = obj(recent.since_window_end), last5 = obj(recent.last_5d);
  const operating = obj(card.operating);
  const constraint = obj(operating.constraint);
  const review = obj(pick(card, "ai", "review"));
  const note = obj(arr(review.notes)[0]);
  const catalysts = obj(card.next_catalysts);
  return {
    ticker,
    name: str(card.name),
    cardDate: str(card.generated_on),
    agreement: str(conclusion.agreement),
    business: str(conclusion.business),
    businessLine: str(arr(conclusion.sentences)[0]),
    short: obj(conclusion.short) as TodayHolding["short"],
    valuation: str(obj(axes.valuation).state),
    priceChange3m: num(pick(card, "price_reading", "price_change")),
    since: num(since.stock_change) != null ? { from: str(since.from), to: str(since.to), stock: num(since.stock_change), spy: num(since.spy_change) } : null,
    last5d: num(last5.stock_change) != null ? { to: str(recent.latest_date), stock: num(last5.stock_change), spy: num(last5.spy_change) } : null,
    earnings: str(catalysts.earnings),
    lastEarnings: str(catalysts.last_earnings),
    watch: arr(card.falsification).map(String).filter((line) => /^(Valuation|Fundamentals|Estimates):/.test(line)).slice(0, 2),
    strain: str(constraint.label) ? { label: String(constraint.label), reading: str(constraint.reading) ?? "", change: num(constraint.change), sales: num(constraint.sales_change) } : null,
    compare: compareNumbers(card),
    sectorEtf: str(card.sector_etf),
    day: num(since.stock_change) != null ? { from: str(since.from), to: str(since.to), tradingDays: num(since.trading_days), stock: num(since.stock_change), spy: num(since.spy_change), normal: dailyRange(card) } : null,
    z5d: num(last5.z_5d),
    flips: flips(card),
    estimates: estimates(card),
    aiNotes: aiNotes(review),
    aiNote: str(note.note) ? { note: String(note.note), quote: str(note.quote), model: str(review.model), form: str(pick(review, "source", "form")) } : null,
  };
}

// Normal daily range: the weekly residual spread of the card's fit, scaled to one day.
function dailyRange(card: Json): number | null {
  const sd = num(pick(card, "attribution", "fit", "residual_weekly_sd"));
  return sd != null && sd > 0 ? sd / Math.sqrt(5) : null;
}

// One entry per axis the card has changed: the current state, the one before, and the day it changed.
function flips(card: Json): Flip[] {
  const axes = obj(card.axes);
  const out: Flip[] = [];
  for (const [axis, raw] of Object.entries(obj(card.history))) {
    const entry = obj(raw), previous = obj(entry.previous);
    const from = str(previous.state), on = str(entry.since);
    const to = axis === "price_reading" ? str(pick(card, "price_reading", "label")) : str(obj(axes[axis]).state);
    if (!entry.previous || !from || !to || !on) continue;
    out.push({ axis, from, to, on, origin: str(previous.origin) });
  }
  return out;
}

function estimates(card: Json): TodayHolding["estimates"] {
  const detail = obj(pick(card, "axes", "expectations", "detail"));
  const trend = obj(detail.eps_trend_next_year);
  const now = num(trend.current), week = num(trend["7daysAgo"]), month = num(trend["30daysAgo"]);
  const up30 = num(detail.revisions_up_30d), down30 = num(detail.revisions_down_30d);
  const change7d = now != null && week ? now / week - 1 : null, change30d = now != null && month ? now / month - 1 : null;
  return change7d == null && change30d == null && up30 == null && down30 == null ? null : { change7d, change30d, up30, down30 };
}

function aiNotes(review: Json): TodayHolding["aiNotes"] {
  if (review.status !== "OK") return null;
  const notes = arr(review.notes).map(obj).filter((n) => str(n.note)).map((n) => ({ axis: str(n.axis), note: String(n.note), quote: str(n.quote) }));
  if (!notes.length) return null;
  const source = obj(review.source);
  return { notes, filingDate: str(source.filing_date), form: str(source.form), url: str(source.url), reviewDate: str(review.date), model: str(review.model) };
}

function compareNumbers(card: Json): CompareNumbers {
  const axes = obj(card.axes);
  const detail = (axis: string) => obj(obj(axes[axis]).detail);
  const v = detail("valuation"), band = obj(v.growth_band), bank = obj(v.bank_implied_roe);
  const refs = [num(band.consensus_2y_faded), num(band.history_3y_faded)].filter((x): x is number => x != null).sort((a, b) => a - b);
  const w3 = obj(pick(card, "attribution", "windows", "3M"));
  const e = detail("expectations"), trend = obj(e.eps_trend_next_year);
  const now = num(trend.current), then = num(trend["90daysAgo"]);
  const flow = detail("flow"), crowd = detail("crowding"), own = obj(crowd.valuation_in_own_history);
  const states: Record<string, string | null> = {};
  for (const key of ["flow", "crowding", "macro", "expectations", "fundamentals", "valuation"]) states[key] = str(obj(axes[key]).state);
  return {
    implied: num(v.implied_5y_revenue_cagr), refLow: refs[0] ?? null, refHigh: refs[refs.length - 1] ?? null, priceToMax: num(v.price_to_max_case),
    impliedRoe: num(bank.implied_roe), latestRoe: num(bank.latest_roe),
    move3m: num(w3.price_change), macroPart: num(obj(w3.parts).macro),
    eps90: now != null && then ? now / then - 1 : null, revUp: num(e.revisions_up_30d), revDown: num(e.revisions_down_30d),
    qSales: num(pick(axes, "fundamentals", "detail", "quarterly", "revenue_yoy")),
    sectorEtf: str(flow.sector_etf), sectorRel: num(flow.relative_strength),
    dist200: num(crowd.dist_200), psPercentile: own.state === "AVAILABLE" ? num(own.percentile) : null, psState: str(own.state),
    states,
  };
}

function pick(source: unknown, ...keys: string[]): unknown {
  let current: unknown = source;
  for (const key of keys) current = obj(current)[key];
  return current;
}

export async function loadToday(): Promise<TodayPayload> {
  const list = await readJson(watchlistFile());
  const tickers = arr(list?.tickers).map(String).filter((t) => /^[A-Z0-9.^=-]{1,12}$/.test(t));
  const cards = await Promise.all(tickers.map((t) => readJson(path.join(ROOT, ".cache", "verdicts", `${t}.json`))));
  const track = await readJson(path.join(ROOT, "data", "history", "track_record.json"));
  const checks = Object.values(obj(track?.groups)).map((g) => str(pick(g, "horizons", "1m", "next_check"))).filter((d): d is string => !!d).sort();
  return {
    holdings: tickers.flatMap((t, i) => (cards[i] && cards[i]!.axes ? [holding(t, cards[i]!)] : [])),
    missing: tickers.filter((_, i) => !cards[i]?.axes),
    trackCheck: checks[0] ?? null,
  };
}
