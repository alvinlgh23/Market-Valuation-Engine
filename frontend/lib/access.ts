import { createHash, timingSafeEqual } from "node:crypto";

// Public launch (owner-approved 2026-11-27).
// 1. Owner key: CHAINSTOX_OWNER_KEY on the server. The owner signs in once at /owner (an httpOnly cookie holds a hash
//    of the key, never the key); the daily cron sends the key in the x-chainstox-key header. With no key configured
//    (local development) everyone counts as the owner, so nothing changes on the owner's Mac.
// 2. Limits on work a visitor can start: "build" (new company page, live judgment card, valuation, PDF) is capped per
//    visitor per hour and per day for the whole site; both classes run a limited number of Python jobs at a time.

export const OWNER_COOKIE = "chainstox_owner";
const KEY = process.env.CHAINSTOX_OWNER_KEY?.trim() ?? "";
const PRODUCTION = process.env.NODE_ENV === "production";

function digest(value: string) { return createHash("sha256").update(`chainstox-owner:${value}`).digest("hex"); }
export function ownerCookieValue(key: string) { return digest(key); }

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Open mode: no key configured and not a production build (the owner's local machine). */
export function openMode() { return !KEY && !PRODUCTION; }

export function keyMatches(candidate: string | null | undefined) {
  return Boolean(KEY && candidate && same(digest(candidate), digest(KEY)));
}

export type HeaderSource = { headers: Headers; cookies?: { get(name: string): { value: string } | undefined } };

/** The request comes from the owner: open mode, the header key, or the sign-in cookie. */
export function isOwner(request: HeaderSource) {
  if (openMode()) return true;
  if (!KEY) return false;   // production without a key: locked
  if (keyMatches(request.headers.get("x-chainstox-key"))) return true;
  const cookie = request.cookies?.get(OWNER_COOKIE)?.value;
  return Boolean(cookie && same(cookie, digest(KEY)));
}

/** Same check for server pages, from the cookie value alone. */
export function ownerFromCookie(value: string | undefined) {
  if (openMode()) return true;
  return Boolean(KEY && value && same(value, digest(KEY)));
}

export function clientIp(headers: Headers) {
  // Behind Cloudflare Tunnel (local hosting) CF-Connecting-IP is the visitor; Cloudflare keeps a visitor-sent
  // X-Forwarded-For and appends to it, so its first entry could be forged there. Caddy (Oracle) drops any
  // CF-Connecting-IP a visitor sends and overwrites X-Forwarded-For. The app port is never exposed directly.
  return (headers.get("cf-connecting-ip") || headers.get("x-forwarded-for")?.split(",")[0] || headers.get("x-real-ip") || "local").trim();
}

const num = (name: string, fallback: number) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : fallback; };
export const LIMITS = {
  buildPerIpHour: num("CHAINSTOX_BUILDS_PER_HOUR", 12),
  buildPerDay: num("CHAINSTOX_BUILDS_PER_DAY", 300),
  buildConcurrent: num("CHAINSTOX_BUILD_CONCURRENCY", 2),
  readConcurrent: num("CHAINSTOX_READ_CONCURRENCY", 4),
  queueMax: num("CHAINSTOX_QUEUE_MAX", 12),
};

class Gate {
  private running = 0;
  private waiting: Array<() => void> = [];
  private readonly size: number;
  private readonly queueMax: number;
  constructor(size: number, queueMax: number) { this.size = size; this.queueMax = queueMax; }
  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running >= this.size) {
      if (this.waiting.length >= this.queueMax) throw new LimitError("BUSY", "The server is busy right now. Please try again in a minute.");
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.running += 1;
    try { return await job(); }
    finally { this.running -= 1; this.waiting.shift()?.(); }
  }
}

export class LimitError extends Error {
  readonly code: "BUSY" | "VISITOR_LIMIT" | "DAILY_LIMIT" | "OWNER_ONLY";
  constructor(code: LimitError["code"], message: string) { super(message); this.code = code; }
  get status() { return this.code === "OWNER_ONLY" ? 403 : this.code === "BUSY" ? 503 : 429; }
}

const buildGate = new Gate(LIMITS.buildConcurrent, LIMITS.queueMax);
const readGate = new Gate(LIMITS.readConcurrent, LIMITS.queueMax * 2);
const perIp = new Map<string, number[]>();
let day = "", dayCount = 0;

const HOUR = 3_600_000;

/** Count one build for a visitor; throws when a cap is reached. Owners are not counted. Returns an undo for a build
 *  that never ran. The hourly window is per visitor and rolls on its own; only the site's daily count resets at 00:00 UTC. */
export function countBuild(ip: string, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) {
    day = today; dayCount = 0;
    perIp.forEach((times, key) => { const kept = times.filter((t) => now - t < HOUR); if (kept.length) perIp.set(key, kept); else perIp.delete(key); });
  }
  const recent = (perIp.get(ip) ?? []).filter((t) => now - t < HOUR);
  if (recent.length >= LIMITS.buildPerIpHour) throw new LimitError("VISITOR_LIMIT", `You've opened ${LIMITS.buildPerIpHour} new analyses in the last hour. Saved pages still open; please try a new one later.`);
  if (dayCount >= LIMITS.buildPerDay) throw new LimitError("DAILY_LIMIT", "Today's limit for new analyses on this site has been reached. Saved pages still open.");
  recent.push(now); perIp.set(ip, recent); dayCount += 1;
  const counted = day;
  return () => {
    const times = perIp.get(ip); const at = times?.lastIndexOf(now) ?? -1;
    if (times && at >= 0) times.splice(at, 1);
    if (counted === day && dayCount > 0) dayCount -= 1;
  };
}

/** Run a visitor-started build of something not saved yet: counted (unless owner) and limited to a few at a time.
 *  A build turned away because the server is busy is not counted. */
export async function guardBuild<T>(request: HeaderSource, job: () => Promise<T>): Promise<T> {
  const undo = isOwner(request) ? null : countBuild(clientIp(request.headers));
  try { return await buildGate.run(job); }
  catch (error) { if (error instanceof LimitError && error.code === "BUSY") undo?.(); throw error; }
}

/** Heavy work on saved research (live judgment card, PDF print): not counted, but shares the build slots. */
export function guardHeavy<T>(job: () => Promise<T>): Promise<T> { return buildGate.run(job); }

/** Saved work: counted only when `saved` is false. Lets one route serve saved and new companies with the same code. */
export function guardWork<T>(request: HeaderSource, saved: boolean, job: () => Promise<T>): Promise<T> {
  return saved ? guardHeavy(job) : guardBuild(request, job);
}

/** Run a Python read of saved data: not counted, limited to a few at a time. */
export function guardRead<T>(job: () => Promise<T>): Promise<T> { return readGate.run(job); }

export function requireOwner(request: HeaderSource, what: string) {
  if (!isOwner(request)) throw new LimitError("OWNER_ONLY", `Only the site owner can ${what}.`);
}

/** Test hook. */
export function resetLimits() { perIp.clear(); day = ""; dayCount = 0; }
