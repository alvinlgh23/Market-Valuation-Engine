import type { TodayHolding } from "./today-model";

// Watchlist board (owner-approved 2026-12-04): where each holding stands, grouped by the card's own business reading.
// Display order only, never a score. Every line is the stored card's wording or numbers; nothing is recalculated.

export const BOARD_GROUPS = [
  { key: "BETTER", label: "Business getting better" },
  { key: "MIXED", label: "Business mixed" },
  { key: "WORSE", label: "Business getting weaker" },
  { key: "UNKNOWN", label: "Not enough data yet" },
] as const;
export type BoardKey = (typeof BOARD_GROUPS)[number]["key"];

export function boardKey(h: TodayHolding | undefined): BoardKey {
  return h?.business === "BETTER" || h?.business === "MIXED" || h?.business === "WORSE" ? h.business : "UNKNOWN";
}

const pct = (v: number, digits = 0, signed = true) => {
  const r = Number((v * 100).toFixed(digits));
  return r === 0 ? "0%" : `${r < 0 ? "−" : signed ? "+" : ""}${Math.abs(r).toFixed(digits)}%`;
};

type Num = NonNullable<TodayHolding["compare"]>;
export type PriceAsk = { kind: "growth" | "beyond" | "roe" | "none"; text: string };

/** What the price asks, in one sentence of one of four kinds (same order the gap bar uses). */
export function priceAsk(c: Num | undefined): PriceAsk {
  if (c && c.implied != null && c.refLow != null && c.refHigh != null) {
    const shows = Math.round(c.refLow * 100) === Math.round(c.refHigh * 100) ? pct(c.refLow) : `${pct(c.refLow)} to ${pct(c.refHigh)}`;
    return { kind: "growth", text: `Prices in ${pct(c.implied)}/yr; the business shows ${shows}` };
  }
  if (c && c.impliedRoe != null && c.latestRoe != null) return { kind: "roe", text: `Prices in ${pct(c.impliedRoe, 1, false)} ROE; earns ${pct(c.latestRoe, 1, false)}` };
  if (c && c.priceToMax != null && /model can reach/i.test(c.states.valuation ?? "")) return { kind: "beyond", text: `Above anything the model reaches: ${c.priceToMax.toFixed(1)}× its best case` };
  return { kind: "none", text: /cash-flow/i.test(c?.states.valuation ?? "") ? "No single reading: depends on the cash-flow measure" : "No single reading" };
}

/** Business cell: the card's sentence from the facts after the colon; analyst-only leads keep their wording. */
export const BUSINESS_MAX = 140;
/** Cut at the last clause break outside brackets that fits; a single long clause is cut at a word. */
function shorten(text: string): string {
  let depth = 0, cut = -1;
  for (let i = 0; i < text.length && i <= BUSINESS_MAX; i++) {
    if (text[i] === "(") depth++; else if (text[i] === ")") depth--;
    else if (text[i] === "," && depth === 0 && text[i + 1] === " ") cut = i;
  }
  return cut > 20 ? text.slice(0, cut) : text.slice(0, BUSINESS_MAX).replace(/[\s,;(]+\S*$/, "");
}
export function businessFacts(line: string | null | undefined): string | null {
  if (!line) return null;
  let text = line.trim();
  const colon = text.indexOf(":");
  if (colon > 0 && !/^The filings held steady and analysts/i.test(text)) text = text.slice(colon + 1).trim();
  text = text.replace(/\.$/, "");
  if (text.length > BUSINESS_MAX) text = `${shorten(text)}…`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function bucket(h: TodayHolding): { rank: number; size: number } {
  const c = h.compare, ask = priceAsk(c);
  if (c && ask.kind === "beyond") return { rank: 0, size: c.priceToMax ?? 0 };
  if (c && ask.kind === "growth") return { rank: 1, size: c.implied! - c.refHigh! };
  if (c && ask.kind === "roe") return { rank: 2, size: c.impliedRoe! - c.latestRoe! };
  return { rank: 3, size: 0 };
}

/** Core holdings first; then how far the price is ahead of the business (beyond the model, growth gap, ROE gap), most first. */
export function orderGroup(holdings: TodayHolding[], core: (ticker: string) => boolean): TodayHolding[] {
  return [...holdings].sort((a, b) => {
    const ca = core(a.ticker) ? 0 : 1, cb = core(b.ticker) ? 0 : 1;
    if (ca !== cb) return ca - cb;
    const x = bucket(a), y = bucket(b);
    return x.rank - y.rank || y.size - x.size || a.ticker.localeCompare(b.ticker);
  });
}

export function groupBoard(holdings: TodayHolding[], tickers: string[], core: (ticker: string) => boolean): Record<BoardKey, string[]> {
  const byTicker = new Map(holdings.map((h) => [h.ticker, h]));
  const out: Record<BoardKey, string[]> = { BETTER: [], MIXED: [], WORSE: [], UNKNOWN: [] };
  for (const key of ["BETTER", "MIXED", "WORSE"] as const) {
    const members = holdings.filter((h) => tickers.includes(h.ticker) && boardKey(h) === key);
    out[key] = orderGroup(members, core).map((h) => h.ticker);
  }
  const rest = tickers.filter((t) => boardKey(byTicker.get(t)) === "UNKNOWN");
  out.UNKNOWN = [...rest].sort((a, b) => Number(core(b)) - Number(core(a)) || a.localeCompare(b));
  return out;
}

export function daysFrom(from: string, to: string): number | null {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / 86_400_000);
}

export type Flag = { kind: "strain" | "ai" | "earnings"; text: string; title: string };

/** At most one flag: an operating strain, else the first AI filing note, else earnings within 14 days. */
export function rowFlag(h: TodayHolding, today: string): Flag | null {
  if (h.strain) {
    const text = h.strain.reading ? `${h.strain.label}: ${h.strain.reading.charAt(0).toLowerCase()}${h.strain.reading.slice(1)}` : h.strain.label;
    return { kind: "strain", text, title: text };
  }
  const note = h.aiNotes?.notes[0];
  if (note) return { kind: "ai", text: note.note, title: `AI · from the filing: ${note.note}${note.quote ? `\n"${note.quote}"` : ""}` };
  const days = h.earnings ? daysFrom(today, h.earnings) : null;
  if (h.earnings && days != null && days >= 0 && days <= 14) {
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    return { kind: "earnings", text: `Reports earnings ${when} (${h.earnings.slice(0, 10)})`, title: `Next earnings ${h.earnings.slice(0, 10)}` };
  }
  return null;
}

const COMPANY_AXES = new Set(["fundamentals", "expectations", "valuation"]);
/** A company-axis reading change in the last 7 days (never crowding, flow, macro or price; never a rules-only change). */
export function changedThisWeek(h: TodayHolding, today: string): boolean {
  return (h.flips ?? []).some((f) => COMPANY_AXES.has(f.axis) && f.origin !== "RULES" && (daysFrom(f.on, today) ?? 99) >= 0 && (daysFrom(f.on, today) ?? 99) <= 7);
}

export function digestLine(total: number, counts: Record<BoardKey, number>): string {
  const parts = [`${total} ${total === 1 ? "company" : "companies"}`];
  if (counts.BETTER) parts.push(`${counts.BETTER} business better`);
  if (counts.MIXED) parts.push(`${counts.MIXED} mixed`);
  if (counts.WORSE) parts.push(`${counts.WORSE} weaker`);
  if (counts.UNKNOWN) parts.push(`${counts.UNKNOWN} not enough data yet`);
  return parts.join(" · ");
}
