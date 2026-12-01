import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { formatDigest } from "./telegram-digest.mjs";
import { buildFeed } from "./today-feed.mjs";
import type { TodayHolding } from "./today-model";

// Telegram daily digest (owner-approved 2026-12-01): the same "since your last look" feed Today shows, sent once per
// market date to the owner's chat. Kept free of Next and Python imports so a test can run it with a mocked fetch.

export const DEFAULT_SITE = "https://chainstox.alvin-lim.com";
export const SEND_TIMEOUT_MS = 15_000;
export type DigestState = { lastSentMarketDate: string | null; lastSentAt: string | null };
export type DigestResult =
  | { status: "OFF" } | { status: "DRY"; text: string; quiet: boolean }
  | { status: "SKIPPED"; reason: string } | { status: "SENT"; marketDate: string; quiet: boolean }
  | { status: "FAILED"; error: string };

export type DigestDeps = {
  env: Record<string, string | undefined>;
  stateFile: string;
  today: string;                                  // ISO date, server local
  loadHoldings: () => Promise<TodayHolding[]>;
  loadFomc: () => Promise<string | null>;         // next FOMC decision date
  loadRegime: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Strip the token (raw and URL-encoded) from any text that could leave this module. */
export function scrub(text: string, token: string) {
  let out = text;
  for (const secret of [token, encodeURIComponent(token)]) if (secret) out = out.split(secret).join("***");
  return out.replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot***");
}

export async function readState(file: string): Promise<DigestState> {
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as Partial<DigestState>;
    return { lastSentMarketDate: typeof raw.lastSentMarketDate === "string" && ISO.test(raw.lastSentMarketDate) ? raw.lastSentMarketDate : null, lastSentAt: typeof raw.lastSentAt === "string" ? raw.lastSentAt : null };
  } catch { return { lastSentMarketDate: null, lastSentAt: null }; }
}

async function writeState(file: string, state: DigestState) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(state, null, 2));
  await rename(`${file}.tmp`, file);
}

export function siteUrl(env: DigestDeps["env"]) {
  const domain = env.CHAINSTOX_DOMAIN?.trim();
  return domain ? `https://${domain.replace(/^https?:\/\//, "").replace(/\/+$/, "")}` : DEFAULT_SITE;
}

/** Build and (unless dry) send today's digest. `since` is for dry runs only: pretend the last digest was that date. */
export async function runDigest(deps: DigestDeps, options: { dry?: boolean; since?: string | null } = {}): Promise<DigestResult> {
  const { env } = deps;
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "", chat = env.TELEGRAM_CHAT_ID?.trim() ?? "";
  if (!options.dry && (!token || !chat)) return { status: "OFF" };

  const holdings = await deps.loadHoldings();
  const dated = holdings.filter((h) => h.day?.to);
  const first = dated.sort((a, b) => ((a.day!.to as string) < (b.day!.to as string) ? 1 : -1))[0];
  const marketDate = first?.day?.to?.slice(0, 10) ?? null;
  if (!marketDate) return { status: "SKIPPED", reason: "no market data" };

  const state = await readState(deps.stateFile);
  if (!options.dry && state.lastSentMarketDate === marketDate) return { status: "SKIPPED", reason: "already sent" };
  const since = options.dry && options.since && ISO.test(options.since) ? options.since : null;
  const lastSeen = since ?? state.lastSentMarketDate ?? addDays(marketDate, -7);

  const feed = buildFeed(holdings, { today: deps.today, lastSeen }) as { items: Parameters<typeof formatDigest>[0]["items"]; quietLine: string | null };
  const [fomc, regime] = await Promise.all([deps.loadFomc().catch(() => null), deps.loadRegime().catch(() => null)]);
  const within3 = (date: string | null | undefined) => { const n = date ? daysBetween(deps.today, date.slice(0, 10)) : NaN; return n >= 0 && n <= 3; };
  const upcoming = [
    ...holdings.filter((h) => within3(h.earnings)).map((h) => ({ kind: "earnings" as const, ticker: h.ticker, date: h.earnings as string })),
    ...(within3(fomc) ? [{ kind: "fed" as const, date: fomc as string }] : []),
  ];
  const { text, quiet } = formatDigest({ ...feed, marketDate, lastSeen, spy: first?.day?.spy ?? null, regime, upcoming, siteUrl: siteUrl(env) });

  if (options.dry) return { status: "DRY", text, quiet };
  if (quiet && (env.TELEGRAM_QUIET_DAYS?.trim().toLowerCase() === "skip")) return { status: "SKIPPED", reason: "quiet day" };

  try {
    const response = await (deps.fetchImpl ?? fetch)(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
    });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!body?.ok) return { status: "FAILED", error: scrub(`Telegram refused the message (HTTP ${response.status}${body?.description ? `: ${body.description}` : ""}).`, token) };
  } catch (error) {
    return { status: "FAILED", error: scrub(`Telegram request failed: ${error instanceof Error ? error.message : String(error)}`, token) };
  }
  try {
    await writeState(deps.stateFile, { lastSentMarketDate: marketDate, lastSentAt: (deps.now?.() ?? new Date()).toISOString() });
  } catch (error) {
    return { status: "FAILED", error: scrub(`Sent, but could not save the state: ${error instanceof Error ? error.message : String(error)}`, token) };
  }
  return { status: "SENT", marketDate, quiet };
}
