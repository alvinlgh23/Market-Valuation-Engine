// Telegram sending rules with a mocked fetch: OFF, once per market date, quiet days, dry run, token never leaks,
// state written only after ok:true. No real request is made.
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runDigest, scrub } from "../lib/telegram-send.ts";

const TOKEN = "123456:SECRET-token_abc";
const dir = await mkdtemp(path.join(os.tmpdir(), "tgdigest-"));
let n = 0;
const stateFile = () => path.join(dir, `state-${++n}.json`);
const holding = (ticker, extra = {}) => ({
  ticker, cardDate: "2026-12-01", earnings: null, lastEarnings: null, short: null, watch: [], last5d: null, z5d: null, flips: [], estimates: null, aiNotes: null,
  day: { to: "2026-11-30", from: "2026-11-27", tradingDays: 1, stock: 0.01, spy: 0.006, normal: 0.02 }, ...extra,
});
const flipped = holding("NVDA", { flips: [{ axis: "valuation", from: "Fair value withheld", to: "Price roughly matches observed/consensus growth", on: "2026-11-30", origin: "COMPANY" }] });
const env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "42", CHAINSTOX_DOMAIN: "site.example" };
const base = (over = {}) => ({ env, stateFile: stateFile(), today: "2026-12-01", loadHoldings: async () => [flipped], loadFomc: async () => "2026-12-03", loadRegime: async () => "healthy rotation", ...over });
const mock = (reply = { ok: true }, status = 200) => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { status, json: async () => reply }; };
  return { calls, fetchImpl };
};

// OFF: either variable missing sends nothing
for (const e of [{ ...env, TELEGRAM_BOT_TOKEN: "" }, { ...env, TELEGRAM_CHAT_ID: undefined }]) {
  const m = mock();
  assert.deepEqual(await runDigest(base({ env: e, fetchImpl: m.fetchImpl })), { status: "OFF" });
  assert.equal(m.calls.length, 0);
}

// send: HTML mode, no preview, site URL from CHAINSTOX_DOMAIN, state written after ok
const file = stateFile();
let m = mock();
let result = await runDigest(base({ stateFile: file, fetchImpl: m.fetchImpl, now: () => new Date("2026-12-01T22:30:00Z") }));
assert.deepEqual(result, { status: "SENT", marketDate: "2026-11-30", quiet: false });
assert.equal(m.calls.length, 1);
assert.equal(m.calls[0].url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
assert.equal(m.calls[0].body.parse_mode, "HTML");
assert.deepEqual(m.calls[0].body.link_preview_options, { is_disabled: true });
assert.equal(m.calls[0].body.chat_id, "42");
assert.ok(m.calls[0].body.text.includes("https://site.example/company/NVDA") && m.calls[0].body.text.includes("Fed decision Dec 3"));
assert.ok(m.calls[0].body.text.includes("S&amp;P +0.6% · Regime: healthy rotation"));
assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { lastSentMarketDate: "2026-11-30", lastSentAt: "2026-12-01T22:30:00.000Z" });

// the same market date again (restart, redeploy): no second message
m = mock();
assert.deepEqual(await runDigest(base({ stateFile: file, fetchImpl: m.fetchImpl })), { status: "SKIPPED", reason: "already sent" });
assert.equal(m.calls.length, 0);

// next market date: lastSeen is the last sent date, so the old flip is no longer new -> quiet line
const next = holding("NVDA", { ...flipped, day: { ...flipped.day, to: "2026-12-01" } });
m = mock();
result = await runDigest(base({ stateFile: file, loadHoldings: async () => [next], fetchImpl: m.fetchImpl }));
assert.deepEqual(result, { status: "SENT", marketDate: "2026-12-01", quiet: true });
assert.equal(m.calls[0].body.text, "Dec 1 close: nothing new since Nov 30. Readings unchanged.");

// quiet days: skip mode sends nothing and keeps the old state
const skipFile = stateFile();
await writeFile(skipFile, JSON.stringify({ lastSentMarketDate: "2026-11-30", lastSentAt: "x" }));
m = mock();
assert.deepEqual(await runDigest(base({ env: { ...env, TELEGRAM_QUIET_DAYS: "skip" }, stateFile: skipFile, loadHoldings: async () => [next], fetchImpl: m.fetchImpl })), { status: "SKIPPED", reason: "quiet day" });
assert.equal(m.calls.length, 0);
assert.equal(JSON.parse(await readFile(skipFile, "utf8")).lastSentMarketDate, "2026-11-30");

// Telegram refuses: FAILED, no state, the token is nowhere in the answer
const badFile = stateFile();
m = mock({ ok: false, description: `Unauthorized for bot${TOKEN}` }, 401);
result = await runDigest(base({ stateFile: badFile, fetchImpl: m.fetchImpl }));
assert.equal(result.status, "FAILED");
assert.ok(!JSON.stringify(result).includes("SECRET") && !JSON.stringify(result).includes(TOKEN));
await assert.rejects(readFile(badFile, "utf8"), "state is not written when Telegram did not say ok");

// network error carrying the token in its message
result = await runDigest(base({ stateFile: badFile, fetchImpl: async (url) => { throw new Error(`connect failed for ${url}`); } }));
assert.equal(result.status, "FAILED");
assert.ok(!JSON.stringify(result).includes("SECRET") && !JSON.stringify(result).includes("123456"));
await assert.rejects(readFile(badFile, "utf8"));
assert.equal(scrub(`x ${encodeURIComponent(TOKEN)} y`, TOKEN), "x *** y");

// dry run: returns the text, sends nothing, writes nothing, works without a token, ignores "already sent"
const dryFile = stateFile();
m = mock();
result = await runDigest(base({ env: {}, stateFile: dryFile, fetchImpl: m.fetchImpl }), { dry: true });
assert.equal(result.status, "DRY");
assert.ok(result.text.includes("NVDA") && !result.quiet);
assert.equal(m.calls.length, 0);
await assert.rejects(readFile(dryFile, "utf8"));
assert.equal((await runDigest(base({ stateFile: file, fetchImpl: m.fetchImpl }), { dry: true, since: "2026-11-20" })).status, "DRY");

// no state and no cards
assert.deepEqual(await runDigest(base({ loadHoldings: async () => [] })), { status: "SKIPPED", reason: "no market data" });
// failing optional loaders do not stop the digest
result = await runDigest(base({ loadFomc: async () => { throw new Error("x"); }, loadRegime: async () => { throw new Error("x"); }, fetchImpl: mock().fetchImpl }));
assert.equal(result.status, "SENT");

console.log("telegram send tests passed");
