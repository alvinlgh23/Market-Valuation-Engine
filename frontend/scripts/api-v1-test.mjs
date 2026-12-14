// Public API v1 (2026-12-10): key issue/list/revoke script, key lookup and per-key limits.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "api-v1-"));
process.env.CHAINSTOX_API_KEYS_FILE = path.join(dir, "keys.json");
const k = await import("../lib/api-keys.ts");
const run = (...args) => execFileSync(process.execPath, [path.join(import.meta.dirname, "api-key.mjs"), ...args], { env: process.env, encoding: "utf8" });

// No file: nothing is valid.
assert.equal(k.findApiKey("cx_abcdefgh_" + "x".repeat(32)), null);

// Issue through the script; the printed key works, only its hash is stored.
const out = run("issue", "Partner", "X", "--per-minute", "2", "--per-day", "3");
const key = out.match(/(cx_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,})/)[1];
const stored = readFileSync(process.env.CHAINSTOX_API_KEYS_FILE, "utf8");
assert.ok(!stored.includes(key), "raw key must not be stored");
assert.equal((statSync(process.env.CHAINSTOX_API_KEYS_FILE).mode & 0o777), 0o600);
const entry = k.findApiKey(key);
assert.equal(entry?.name, "Partner X");
assert.equal(k.findApiKey(key.slice(0, -1) + (key.endsWith("a") ? "b" : "a")), null);   // one character off
assert.equal(k.findApiKey("not-a-key"), null);

// Header forms.
assert.equal(k.keyFromHeaders(new Headers({ authorization: `Bearer ${key}` })), key);
assert.equal(k.keyFromHeaders(new Headers({ "x-api-key": key })), key);
assert.equal(k.keyFromHeaders(new Headers()), "");

// Library-issued keys pass the same check as script-issued ones (same hashing).
const lib = k.newApiKey("lib");
assert.equal(lib.entry.hash, k.hashApiKey(lib.key));
assert.match(lib.key, /^cx_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,}$/);

// Limits: 2 a minute, 3 a day.
const t0 = Date.parse("2026-12-10T10:00:00Z");
assert.equal(k.takeRate(entry, t0).ok, true);
assert.equal(k.takeRate(entry, t0 + 1).ok, true);
const minute = k.takeRate(entry, t0 + 2);
assert.equal(minute.ok, false); assert.equal(minute.scope, "minute"); assert.ok(minute.retryAfter >= 59);
assert.equal(k.takeRate(entry, t0 + 61_000).ok, true);                       // third of the day
const day = k.takeRate(entry, t0 + 200_000);
assert.equal(day.ok, false); assert.equal(day.scope, "day");
assert.equal(k.takeRate(entry, Date.parse("2026-12-11T00:00:01Z")).ok, true);  // next UTC day

// Revoke takes effect at once (file re-read on change).
await new Promise((r) => setTimeout(r, 20));
run("revoke", entry.id);
assert.equal(k.findApiKey(key), null);
assert.match(run("list"), /REVOKED/);

// Overlapping changes: a revoke racing several issues must stay revoked, and no issued key may be lost.
{
  const { execFile } = await import("node:child_process");
  const runAsync = (...args) => new Promise((resolve, reject) => execFile(process.execPath, [path.join(import.meta.dirname, "api-key.mjs"), ...args], { env: process.env }, (error, stdout) => (error ? reject(error) : resolve(stdout))));
  const victim = run("issue", "Victim").match(/Issued (cx_[A-Za-z0-9_-]{8})/)[1];
  const before = JSON.parse(readFileSync(process.env.CHAINSTOX_API_KEYS_FILE, "utf8")).keys.length;
  await Promise.all([runAsync("revoke", victim), ...Array.from({ length: 8 }, (_, i) => runAsync("issue", `Racer ${i}`))]);
  const after = JSON.parse(readFileSync(process.env.CHAINSTOX_API_KEYS_FILE, "utf8")).keys;
  assert.equal(after.length, before + 8, "every concurrent issue is kept");
  assert.equal(after.find((x) => x.id === victim)?.revoked, true, "a concurrent update must not undo a revoke");
  assert.equal(existsSync(`${process.env.CHAINSTOX_API_KEYS_FILE}.lock`), false, "the lock is released");
}

// Public origin: never the container's bind address.
{
  const { publicOrigin } = await import("../lib/api-origin.ts");
  const req = (headers, origin = "http://0.0.0.0:3000") => ({ headers: new Headers(headers), nextUrl: { origin } });
  const saved = process.env.CHAINSTOX_DOMAIN;
  delete process.env.CHAINSTOX_DOMAIN;
  assert.equal(publicOrigin(req({ host: "chainstox.alvin-lim.com" })), "https://chainstox.alvin-lim.com");                       // tunnel keeps the Host
  assert.equal(publicOrigin(req({ host: "0.0.0.0:3000", "x-forwarded-host": "chainstox.alvin-lim.com", "x-forwarded-proto": "https" })), "https://chainstox.alvin-lim.com");
  assert.equal(publicOrigin(req({ host: "localhost:3100" }, "http://localhost:3100")), "http://localhost:3100");                   // local development
  assert.doesNotMatch(publicOrigin(req({ host: "0.0.0.0:3000" })), /0\.0\.0\.0/);
  process.env.CHAINSTOX_DOMAIN = "https://site.example/";
  assert.equal(publicOrigin(req({ host: "0.0.0.0:3000" })), "https://site.example");
  if (saved === undefined) delete process.env.CHAINSTOX_DOMAIN; else process.env.CHAINSTOX_DOMAIN = saved;
}

// Saved results only: the readers never build anything, and say how old the saved copy is.
{
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const savedRoot = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "api-v1-saved-"));
  process.env.CHAINSTOX_SAVED_ROOT = savedRoot;
  const s = await import("../lib/saved-research.ts");
  const now = new Date("2026-12-15T09:00:00Z");
  assert.equal(await s.readSavedValuation("AAPL", now), null);                                   // nothing saved: null, no build
  assert.equal(await s.readSavedMarketStory(now), null);
  const report = { report_type: "intrinsic_valuation", company: { ticker: "AAPL", as_of: "2026-12-12" }, validation: { status: "PASSED" } };
  await s.saveValuation("AAPL", report, new Date("2026-12-12T22:00:00Z"));
  const v = await s.readSavedValuation("aapl", now);
  assert.equal(v.data.company.ticker, "AAPL"); assert.equal(v.data_date, "2026-12-12"); assert.equal(v.data_state, "CURRENT"); assert.equal(v.age_days, 3);
  assert.equal((await s.readSavedValuation("AAPL", new Date("2026-12-20T09:00:00Z"))).data_state, "STALE");
  writeFileSync(path.join(savedRoot, ".cache", "valuations", "MSFT.json"), JSON.stringify({ data_date: "2026-12-12", report }));   // wrong ticker inside
  assert.equal(await s.readSavedValuation("MSFT", now), null);
  mkdirSync(path.join(savedRoot, ".cache", "daily"), { recursive: true });
  writeFileSync(path.join(savedRoot, ".cache", "daily", "market_story.json"), JSON.stringify({ data_date: "2026-12-14", computed_at: "x", data: { story: { headline: "h" } } }));
  const story = await s.readSavedMarketStory(now);
  assert.equal(story.data.story.headline, "h"); assert.equal(story.data_date, "2026-12-14"); assert.equal(story.data_state, "CURRENT");
  delete process.env.CHAINSTOX_SAVED_ROOT;
  // The v1 routes read only these files.
  for (const route of ["companies/[ticker]/valuation", "markets/story"]) {
    const source = readFileSync(path.join(import.meta.dirname, "..", "app", "api", "v1", ...route.split("/"), "route.ts"), "utf8");
    assert.doesNotMatch(source, /analyzeValuation|runMarketStory|runPython/, `${route} must not build live`);
  }
  assert.match(readFileSync(path.join(import.meta.dirname, "..", "app", "api", "v1", "companies", "[ticker]", "report", "route.ts"), "utf8"), /savedOnly: true/);
}

// Macro: the state comes from what the engine returned, never a default CURRENT.
{
  const { macroState, macroAsOf } = await import("../lib/api-v1-macro.ts");
  const research = (core, world = "CACHED", fallback = false) => ({ data: { modules: { core_market: core }, world: { data_state: world }, dashboard: {} }, meta: { fallback } });
  const good = { state: "CACHED", payload: { data_quality: { state: "AVAILABLE" }, macro: { tnx_observed_at: "2026-12-12", dxy_observed_at: "2026-12-11T21:00:00Z", vix_level: 15 } } };
  assert.equal(macroState(research(good)), "CURRENT");
  assert.equal(macroAsOf(research(good)), "2026-12-12");
  assert.equal(macroState(research({ state: "UNAVAILABLE", payload: null })), "UNAVAILABLE");               // no snapshot yet
  assert.equal(macroAsOf(research({ state: "UNAVAILABLE", payload: null })), null);
  assert.equal(macroState(research({ state: "CACHED", payload: { data_quality: { state: "INSUFFICIENT" }, macro: {} } })), "INSUFFICIENT");
  assert.equal(macroState(research(good, "UNAVAILABLE")), "PARTIAL");
  assert.equal(macroState(research(good, "CACHED", true)), "STALE");
}

console.log("api-v1 tests passed");
