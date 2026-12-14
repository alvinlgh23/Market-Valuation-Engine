import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

// Public API v1 keys (owner-approved 2026-12-10). One key per person or project, issued and revoked by the owner with
// scripts/api-key.mjs. The file holds only a hash of each key; the key itself is shown once when it is issued.
// The file is read again whenever it changes, so issuing or revoking a key needs no restart.

export type ApiKeyEntry = {
  id: string;            // public prefix of the key, e.g. "cx_ab12cd34": safe to log and show
  name: string;          // who it is for
  hash: string;          // sha256 of the full key
  created: string;
  revoked?: boolean;
  per_minute?: number;
  per_day?: number;
};

export const DEFAULT_PER_MINUTE = 30;
export const DEFAULT_PER_DAY = 2000;

export function apiKeysFile() {
  return process.env.CHAINSTOX_API_KEYS_FILE?.trim() || path.resolve(process.cwd(), "..", ".cache", "api_keys.json");
}

export function hashApiKey(key: string) { return createHash("sha256").update(`chainstox-api:${key}`).digest("hex"); }

/** A new key and its stored entry. The key is `cx_` + 8 public characters + a 32-character secret. */
export function newApiKey(name: string, now = new Date()) {
  const id = `cx_${randomBytes(6).toString("base64url").slice(0, 8)}`;
  const key = `${id}_${randomBytes(24).toString("base64url")}`;
  const entry: ApiKeyEntry = { id, name, hash: hashApiKey(key), created: now.toISOString().slice(0, 10), per_minute: DEFAULT_PER_MINUTE, per_day: DEFAULT_PER_DAY };
  return { key, entry };
}

let loaded: { file: string; mtime: number; entries: ApiKeyEntry[] } | null = null;

function entries(): ApiKeyEntry[] {
  const file = apiKeysFile();
  let mtime = -1;
  try { mtime = statSync(file).mtimeMs; } catch { return []; }
  if (loaded && loaded.file === file && loaded.mtime === mtime) return loaded.entries;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { keys?: unknown };
    const list = Array.isArray(raw.keys) ? raw.keys.filter((k): k is ApiKeyEntry => Boolean(k && typeof k === "object" && typeof (k as ApiKeyEntry).hash === "string" && typeof (k as ApiKeyEntry).id === "string")) : [];
    loaded = { file, mtime, entries: list };
  } catch { loaded = { file, mtime, entries: [] }; }   // a broken file locks the API rather than opening it
  return loaded.entries;
}

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The key sent with a request: `Authorization: Bearer <key>` or `X-API-Key: <key>`. */
export function keyFromHeaders(headers: Headers) {
  const auth = headers.get("authorization")?.trim() ?? "";
  if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim();
  return headers.get("x-api-key")?.trim() ?? "";
}

export function findApiKey(key: string): ApiKeyEntry | null {
  if (!/^cx_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,}$/.test(key)) return null;
  const hash = hashApiKey(key);
  const entry = entries().find((e) => same(e.hash, hash));
  return entry && !entry.revoked ? entry : null;
}

// Per-key limits, in memory (one server). The minute window rolls; the day count resets at 00:00 UTC.
const minute = new Map<string, number[]>();
const daily = new Map<string, { day: string; count: number }>();

export type RateResult = { ok: true; limit: number; remaining: number; dayRemaining: number } | { ok: false; scope: "minute" | "day"; retryAfter: number; limit: number };

export function takeRate(entry: ApiKeyEntry, now = Date.now()): RateResult {
  const perMinute = entry.per_minute ?? DEFAULT_PER_MINUTE;
  const perDay = entry.per_day ?? DEFAULT_PER_DAY;
  const today = new Date(now).toISOString().slice(0, 10);
  const d = daily.get(entry.id);
  const dayCount = d && d.day === today ? d.count : 0;
  if (dayCount >= perDay) {
    const midnight = Date.parse(`${today}T00:00:00Z`) + 86_400_000;
    return { ok: false, scope: "day", retryAfter: Math.ceil((midnight - now) / 1000), limit: perDay };
  }
  const recent = (minute.get(entry.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) return { ok: false, scope: "minute", retryAfter: Math.max(1, Math.ceil((recent[0] + 60_000 - now) / 1000)), limit: perMinute };
  recent.push(now);
  minute.set(entry.id, recent);
  daily.set(entry.id, { day: today, count: dayCount + 1 });
  return { ok: true, limit: perMinute, remaining: perMinute - recent.length, dayRemaining: perDay - dayCount - 1 };
}

/** Test hook. */
export function resetApiKeys() { minute.clear(); daily.clear(); loaded = null; }
