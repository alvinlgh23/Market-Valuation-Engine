declare module "*alerts.mjs" {
  export type AlertTrack = { predictive: boolean; verdict: string; text: string };
  export type AlertCriteria = { rule: string; now: string; exposure: string | null; asOf: string | null; track: AlertTrack | null; notes: string[] };
  export type AlertHolding = { ticker: string; value: number };
  export type Alert = {
    id: string;
    kind: "macro" | "carry" | "liquidity" | "company" | "earnings" | "reported" | "fomc" | "estimates" | "card" | "pattern";
    tone: "against" | "warning" | "info" | "tested";
    factor?: string;
    ticker?: string;
    title: string;
    metric: string;
    holdings?: AlertHolding[];
    more?: number;
    holdingsLabel?: string | null;
    holdingsNote?: string;
    score?: number;
    order?: number;
    criteria: AlertCriteria;
    href: string;
  };
  export type MarketRead = { chip: string | null; tone: string; headline: string; note: string };
  export const FACTOR_NAMES: Record<string, string>;
  export const FACTOR_RULES: Record<string, string>;
  export const EXPOSURE_RULE: string;
  export const CARRY_EXPOSURE_RULE: string;
  export const MIN_EFFECT: number;
  export function pct(value: number, digits?: number): string;
  export function historySentence(id: string, factor: unknown): string | null;
  export function plainTitle(id: string, factor: unknown): string;
  export function factorFigure(id: string, factor: unknown): string | null;
  export function factorEffects(drivers: unknown[] | undefined, factor: string): AlertHolding[];
  export function buildAlerts(input?: { environment?: unknown; drivers?: unknown[]; summary?: unknown[] }): Alert[];
  export function marketRead(alerts: Alert[], environment?: unknown): MarketRead;
  export function attentionItems(input: { events?: unknown; summary?: unknown[]; environment?: unknown; today: string }): Alert[];
  export function dataAge(asOf: string | null | undefined, today: string | null | undefined): { days: number | null; stale: boolean };
}

declare module "*today-feed.mjs" {
  export const FEED_DAYS: number;
  export const KIND_ORDER: string[];
  export const KIND_RULES: Record<string, string>;
  export const KIND_LABEL: Record<string, string>;
  export function buildFeed(holdings: unknown[], when: { today: string; lastSeen: string }): { items: unknown[]; quietLine: string | null };
}

declare module "*telegram-digest.mjs" {
  export const TELEGRAM_LIMIT: number;
  export const SHORT_LINE: number;
  export function escapeHtml(value: unknown): string;
  export function shortDay(day: string | null | undefined): string;
  export type DigestItem = { id: string; kind: string; ticker: string | null; tickers?: string[]; headline: string; why: string; isNew: boolean };
  export function formatDigest(input: {
    items: DigestItem[]; quietLine?: string | null; marketDate?: string | null; lastSeen?: string | null; spy?: number | null; regime?: string | null;
    upcoming?: Array<{ kind: "earnings" | "fed"; ticker?: string; date: string }>; siteUrl: string; maxLength?: number;
  }): { text: string; quiet: boolean };
}
