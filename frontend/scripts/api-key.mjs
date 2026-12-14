#!/usr/bin/env node
// Issue, list and revoke public API v1 keys (owner only: run on the server, never over the web).
//
//   node scripts/api-key.mjs issue "Name or project" [--per-minute 30] [--per-day 2000]
//   node scripts/api-key.mjs list
//   node scripts/api-key.mjs revoke cx_ab12cd34
//
// On the Oracle server:  docker compose exec app node scripts/api-key.mjs issue "Partner X"
// The key is printed once; only its hash is stored. Changes take effect without a restart.
// Hashing must match lib/api-keys.ts (hashApiKey / newApiKey).
import { createHash, randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const file = process.env.CHAINSTOX_API_KEYS_FILE?.trim() || path.resolve(process.cwd(), "..", ".cache", "api_keys.json");
const hash = (key) => createHash("sha256").update(`chainstox-api:${key}`).digest("hex");

function load() {
  try { const raw = JSON.parse(readFileSync(file, "utf8")); return Array.isArray(raw.keys) ? raw.keys : []; }
  catch (error) { if (error.code === "ENOENT") return []; throw new Error(`Cannot read ${file}: ${error.message}`); }
}
function save(keys) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ keys }, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
}

// Every change is read-modify-write under one exclusive lock file, so two overlapping runs cannot write back an older
// registry over a finished revoke (which would let a revoked key authenticate again). A lock left by a crashed run is
// cleared after LOCK_STALE_MS; a live one is waited for, up to LOCK_WAIT_MS.
const LOCK_WAIT_MS = 10_000;
const LOCK_STALE_MS = 30_000;
function change(update) {
  mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const deadline = Date.now() + LOCK_WAIT_MS;
  let fd;
  for (;;) {
    try { fd = openSync(lock, "wx", 0o600); break; }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      try { if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) { unlinkSync(lock); continue; } } catch { continue; }
      if (Date.now() > deadline) throw new Error(`Another key change is running (${lock}). Try again, or remove the lock if no other run is active.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    const keys = load();
    const result = update(keys);
    save(keys);
    return result;
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
function flag(args, name, fallback) {
  const at = args.indexOf(name);
  if (at < 0) return fallback;
  const value = Number(args[at + 1]);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} needs a positive whole number.`);
  args.splice(at, 2);
  return value;
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "issue") {
    const perMinute = flag(args, "--per-minute", 30);
    const perDay = flag(args, "--per-day", 2000);
    const name = args.join(" ").trim();
    if (!name) throw new Error('Give a name: issue "Partner X"');
    const id = `cx_${randomBytes(6).toString("base64url").slice(0, 8)}`;
    const key = `${id}_${randomBytes(24).toString("base64url")}`;
    change((keys) => { keys.push({ id, name, hash: hash(key), created: new Date().toISOString().slice(0, 10), per_minute: perMinute, per_day: perDay }); });
    console.log(`Issued ${id} for "${name}" (${perMinute}/min, ${perDay}/day).\n\n  ${key}\n\nSend this key privately. It is not stored and cannot be shown again.`);
  } else if (command === "list") {
    const keys = load();
    if (!keys.length) console.log(`No keys in ${file}.`);
    for (const k of keys) console.log(`${k.id}  ${k.revoked ? "REVOKED" : "active "}  ${k.created}  ${k.per_minute ?? 30}/min ${k.per_day ?? 2000}/day  ${k.name}`);
  } else if (command === "revoke") {
    const id = args[0];
    const entry = change((keys) => {
      const found = keys.find((k) => k.id === id);
      if (!found) throw new Error(`No key ${id}. Run "list" to see the ids.`);
      found.revoked = true;
      found.revoked_on = new Date().toISOString().slice(0, 10);
      return found;
    });
    console.log(`Revoked ${id} (${entry.name}).`);
  } else {
    console.log('Usage: node scripts/api-key.mjs issue "Name" [--per-minute N] [--per-day N] | list | revoke <id>');
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
