// Public API v1 (2026-12-10): key issue/list/revoke script, key lookup and per-key limits.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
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

console.log("api-v1 tests passed");
