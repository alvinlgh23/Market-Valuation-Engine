// Public launch (2026-11-27): owner key, sign-in cookie, visitor build caps and the busy queue.
import assert from "node:assert/strict";

process.env.CHAINSTOX_OWNER_KEY = "test-owner-key";
process.env.CHAINSTOX_BUILDS_PER_HOUR = "3";
process.env.CHAINSTOX_BUILDS_PER_DAY = "5";
process.env.CHAINSTOX_BUILD_CONCURRENCY = "1";
process.env.CHAINSTOX_QUEUE_MAX = "1";
const a = await import("../lib/access.ts");

const req = (headers = {}, cookie) => ({ headers: new Headers(headers), cookies: { get: (n) => (cookie && n === a.OWNER_COOKIE ? { value: cookie } : undefined) } });
assert.equal(a.openMode(), false);
assert.equal(a.isOwner(req()), false);
assert.equal(a.isOwner(req({ "x-chainstox-key": "wrong" })), false);
assert.equal(a.isOwner(req({ "x-chainstox-key": "test-owner-key" })), true);
assert.equal(a.isOwner(req({}, a.ownerCookieValue("test-owner-key"))), true);
assert.equal(a.isOwner(req({}, "test-owner-key")), false);                 // the raw key is not a valid cookie
assert.throws(() => a.requireOwner(req(), "change the watchlist"), (e) => e.code === "OWNER_ONLY" && e.status === 403);

// Visitor caps: 3 per hour per visitor, 5 a day for the site; owners are not counted.
a.resetLimits();
const t0 = Date.parse("2026-11-27T10:00:00Z");
for (let i = 0; i < 3; i += 1) a.countBuild("1.1.1.1", t0 + i);
assert.throws(() => a.countBuild("1.1.1.1", t0 + 10), (e) => e.code === "VISITOR_LIMIT" && e.status === 429);
a.countBuild("1.1.1.1", t0 + 3_600_001);                                     // an hour later it frees up
a.countBuild("2.2.2.2", t0 + 3_600_002);
assert.throws(() => a.countBuild("3.3.3.3", t0 + 3_600_003), (e) => e.code === "DAILY_LIMIT");
a.countBuild("3.3.3.3", t0 + 86_400_000);                                    // next day resets
assert.equal(a.clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" })), "9.9.9.9");
// Cloudflare Tunnel: a forged X-Forwarded-For is ignored in favour of CF-Connecting-IP.
assert.equal(a.clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 9.9.9.9", "cf-connecting-ip": "9.9.9.9" })), "9.9.9.9");

// Busy queue: one running, one waiting, the third is turned away.
a.resetLimits();
let release;
const owner = req({ "x-chainstox-key": "test-owner-key" });
const first = a.guardBuild(owner, () => new Promise((r) => { release = r; }));
const second = a.guardBuild(owner, async () => "second");
await assert.rejects(a.guardBuild(owner, async () => "third"), (e) => e.code === "BUSY" && e.status === 503);
release("first");
assert.equal(await first, "first");
assert.equal(await second, "second");
console.log("Access: owner key, cookie, visitor and daily caps, busy queue passed.");
