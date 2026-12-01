import { pct as signedPct } from "../../lib/compare-model";
import type { Horizon, ReadingGroup } from "../../lib/track-record-types";

export const pct = signedPct;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null; };

/** "Dec 22", or "Dec 22, 2027" when the year differs from `today`. */
export function day(iso: string | null | undefined, today?: string): string {
  const p = iso ? parts(iso) : null;
  if (!p || !iso) return "—";
  const ty = today ? parts(today)?.y : undefined;
  return `${MONTHS[p.m - 1]} ${p.d}${ty && ty !== p.y ? `, ${p.y}` : ""}`;
}
export function month(iso: string | null | undefined): string {
  const p = iso ? parts(iso) : null;
  return p ? `${MONTHS[p.m - 1]} ${p.y}` : "—";
}
export function daysUntil(iso: string, today: string): number | null {
  const a = parts(iso), b = parts(today);
  return a && b ? Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400000) : null;
}
export function inDays(iso: string, today: string): string {
  const n = daysUntil(iso, today);
  return n == null ? "" : n < 0 ? "due" : n === 0 ? "today" : n === 1 ? "in 1 day" : `in ${n} days`;
}

export const signed = (v: number | null | undefined, digits = 2) => (v == null || !Number.isFinite(v) ? "—" : `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(v).toFixed(digits)}`);
export const plain = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(digits));
export const share = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${Math.round(v * 100)}%`);

export const HORIZON_LABEL: Record<Horizon, string> = { "1m": "1 month", "3m": "3 months", "6m": "6 months", "12m": "12 months" };

export const GROUP_LABEL: Record<ReadingGroup, string> = { RICH: "Price assumes more than the business has shown", MATCHES: "Roughly matches", CHEAP: "Assumes less" };
export const GROUP_EXPECTED: Record<ReadingGroup, string> = {
  RICH: "Price assumes more than the business has shown: we expect these to lag the S&P 500.",
  MATCHES: "Roughly matches: we expect these to stay within 5 points of the S&P 500, either way.",
  CHEAP: "Assumes less: we expect these to lead the S&P 500."
};
export const GROUP_SHORT: Record<ReadingGroup, string> = { RICH: "Assumes more", MATCHES: "Matches", CHEAP: "Assumes less" };

// Plain names for the stored signal keys (no earlier plain names existed for these).
export const SIGNAL_NAMES: Record<string, string> = {
  rel_1m: "Sector ahead of the market, last 1 month", rel_3m: "Sector ahead of the market, last 3 months", rel_6m: "Sector ahead of the market, last 6 months",
  breakout: "Price breakout", score: "Sector strength score", breadth_50: "Holdings above their 50-day average", breadth_200: "Holdings above their 200-day average",
  dollar_volume_z: "Unusually heavy trading", updown_volume_20d: "Buying vs selling volume, 20 days", rs_persistence_63: "Staying ahead of the market, 63 days",
  crowding_state: "Crowding",
  liquidity_score: "Market liquidity", risk_score: "Risk appetite", macro_score: "Macro backdrop", rate_score: "Long-term interest rates", front_rate_score: "Short-term interest rates",
  usd_score: "US dollar", curve_score: "Yield curve", vix_score: "Fear gauge (VIX), as scored on the card", credit_score: "Credit conditions",
  tnx_3m: "10-year yield, 3-month change", dxy_3m: "Dollar, 3-month change", hyg_ief: "Risky vs safe bonds", vix_level: "Fear gauge (VIX) level", usdjpy_3m: "Yen, 3-month change"
};
export function signalName(key: string) { return SIGNAL_NAMES[key] ?? key.replaceAll("_", " "); }

export const VERDICT: Record<string, { chip: string; gloss: string; tone: "pass" | "weak" | "fail"; order: number }> = {
  INFORMATIVE: { chip: "INFORMATIVE", gloss: "passed", tone: "pass", order: 0 },
  WEAK: { chip: "WEAK", gloss: "not enough evidence", tone: "weak", order: 1 },
  NO_INFORMATION: { chip: "NO INFORMATION", gloss: "removed from cards", tone: "fail", order: 2 },
  REVERSED: { chip: "REVERSED", gloss: "works backwards", tone: "fail", order: 2 }
};
export const verdictOf = (v: string) => VERDICT[v] ?? { chip: v.replaceAll("_", " "), gloss: "", tone: "weak" as const, order: 1 };

const TITLE_CASE_SKIP = new Set(["AI"]);
export function groupName(key: string): string {
  const sector = /^SECTOR_([A-Z]+)$/.exec(key);
  if (sector) return `Sector fund ${sector[1]}`;
  const words = key.toLowerCase().split("_").map((w) => (TITLE_CASE_SKIP.has(w.toUpperCase()) ? w.toUpperCase() : w));
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
