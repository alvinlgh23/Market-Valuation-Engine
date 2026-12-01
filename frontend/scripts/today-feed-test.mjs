// Today change feed: rule edges for each kind, RULES exclusion, market grouping, isNew, quietLine, sort order.
import assert from "node:assert/strict";
import { buildFeed, KIND_RULES } from "../lib/today-feed.mjs";

const today = "2026-12-01", lastSeen = "2026-11-28";
const base = (ticker, extra = {}) => ({
  ticker, cardDate: today, earnings: null, lastEarnings: null, short: { business: "Filings steady", value: "price 5.6x the model's best case" },
  watch: [], day: null, last5d: null, z5d: null, flips: [], estimates: null, aiNotes: null, ...extra,
});
const feed = (holdings, seen = lastSeen) => buildFeed(holdings, { today, lastSeen: seen });
const kinds = (holdings) => feed(holdings).items.map((i) => i.kind);

// 1. earnings-soon: 0-3 days, not 4, not past
assert.deepEqual(kinds([base("A", { earnings: "2026-12-01" })]), ["earnings-soon"]);
assert.deepEqual(kinds([base("A", { earnings: "2026-12-04" })]), ["earnings-soon"]);
assert.deepEqual(kinds([base("A", { earnings: "2026-12-05" })]), []);
assert.deepEqual(kinds([base("A", { earnings: "2026-11-30" })]), []);
const soon = feed([base("CRM", { earnings: "2026-12-02", watch: ["Fundamentals: x", "Valuation: price assumes -1%."] })]).items[0];
assert.equal(soon.headline, "CRM reports tomorrow (Dec 2).");
assert.match(soon.why, /5\.6x the model's best case/);
assert.equal(soon.detail, "Valuation: price assumes -1%.");

// 2. earnings-reported: within 7 days, with flips on or after the date
const flipOf = (axis, from, to, on, origin = "COMPANY") => ({ axis, from, to, on, origin });
const rep = feed([base("COST", { lastEarnings: "2026-11-24", flips: [flipOf("fundamentals", "Improving", "Mixed", "2026-11-25"), flipOf("expectations", "Estimates falling", "Estimates stable or mixed", "2026-11-20")] })]).items;
assert.equal(rep.find((i) => i.kind === "earnings-reported").headline, "COST reported Nov 24.");
assert.equal(rep.find((i) => i.kind === "earnings-reported").why, "Readings since: filings Improving → Mixed.");
assert.equal(feed([base("X", { lastEarnings: "2026-11-24" })]).items[0].why, "No reading has changed since.");
assert.deepEqual(kinds([base("X", { lastEarnings: "2026-11-24" })]), ["earnings-reported"]);
assert.deepEqual(kinds([base("X", { lastEarnings: "2026-11-23" })]), [], "8 days ago is outside the window");

// 3. flips: company axes only, RULES origin excluded, window edge
const val = feed([base("NVDA", { flips: [flipOf("valuation", "Price implies less growth than observed/consensus", "Price roughly matches observed/consensus growth", "2026-11-27", "RULES")] })]);
assert.equal(val.items.length, 0, "RULES-origin flip is excluded");
const v2 = feed([base("NVDA", { flips: [flipOf("valuation", "Price implies less growth than observed/consensus", "Price roughly matches observed/consensus growth", "2026-11-27", "UNKNOWN")] })]).items;
assert.equal(v2[0].headline, "NVDA valuation: price now roughly matches growth (was: implies less).");
assert.deepEqual(kinds([base("A", { flips: [flipOf("fundamentals", "Mixed", "Improving", "2026-11-24")] })]), ["flip"]);
assert.deepEqual(kinds([base("A", { flips: [flipOf("fundamentals", "Mixed", "Improving", "2026-11-23")] })]), []);

// market flips: grouped per day, never their own per-ticker item
const mk = feed([
  base("NET", { flips: [flipOf("crowding", "Chase Risk Not Excessive", "High Chase Risk", "2026-12-01"), flipOf("flow", "Money flowing out", "Money flowing in", "2026-12-01", "RULES")] }),
  base("COST", { flips: [flipOf("crowding", "Low Chase Risk", "High Chase Risk", "2026-12-01"), flipOf("price_reading", "a", "b", "2026-11-30")] }),
]).items;
assert.equal(mk.filter((i) => i.kind === "market-flips").length, 2, "one per day");
const day1 = mk.find((i) => i.id === "market-flips-2026-12-01");
assert.equal(day1.headline, "Market-driven readings changed for COST, NET (crowding).");
assert.deepEqual(day1.tickers, ["COST", "NET"]);
assert.ok(!mk.some((i) => i.kind === "flip"));

// 4. moves: day rule strict >2x, 5-day rule only when day rule did not fire
const day = (stock, spy, normal = 0.02, to = "2026-11-30", tradingDays = 1) => ({ from: "2026-11-27", to, tradingDays, stock, spy, normal });
assert.deepEqual(kinds([base("A", { day: day(0.05, 0.01) })]), [], "exactly 2x does not fire");
assert.deepEqual(kinds([base("A", { day: day(0.0501, 0.01) })]), ["move"]);
assert.deepEqual(kinds([base("A", { day: day(-0.06, 0.0) })]), ["move"], "falls count too");
assert.deepEqual(kinds([base("A", { day: day(0.2, 0.0, null) })]), [], "no normal range, no day rule");
const both = feed([base("NET", { day: day(0.12, 0.006, 0.0254), last5d: { to: "2026-11-30", stock: 0.21, spy: 0.06 }, z5d: 2.3 })]).items;
assert.equal(both.length, 1, "5-day rule does not fire when the day rule did");
assert.match(both[0].headline, /^NET \+12% on Nov 30, S&P \+1%: about 4\.5× its normal daily range\.$/);
const five = feed([base("NET", { day: day(0.01, 0.006, 0.0254), last5d: { to: "2026-11-30", stock: 0.21, spy: 0.06 }, z5d: 2.3 })]).items;
assert.equal(five[0].headline, "NET +21% in 5 days, S&P +6%: about 2.3× its normal range.");
assert.deepEqual(kinds([base("A", { last5d: { to: "2026-11-30", stock: 0.2, spy: 0.0 }, z5d: 1.99 })]), []);
assert.deepEqual(kinds([base("A", { last5d: { to: "2026-11-30", stock: -0.2, spy: 0.0 }, z5d: -2 })]), ["move"]);
assert.match(five[0].why, /^No filing, estimate or earnings change on record/);
const named = feed([base("NET", { last5d: { to: "2026-11-30", stock: 0.21, spy: 0.06 }, z5d: 2.3, earnings: "2026-12-02" })]).items.find((i) => i.kind === "move");
assert.match(named.why, /earnings Dec 2/);
assert.doesNotMatch(named.why, /No filing/);
assert.match(feed([base("A", { day: day(0.2, 0, 0.02, "2026-11-30", 3) })]).items[0].headline, /since Nov 27 close/);
assert.deepEqual(kinds([base("A", { day: day(0.05, 0, 0.02, "2026-11-30", 1) })]), ["move"], "5% vs a 2% range fires over one session");
assert.deepEqual(kinds([base("A", { day: day(0.05, 0, 0.02, "2026-11-30", 3) })]), [], "but not over three sessions (range 3.5%)");

// 5. estimates
const est = (change7d, up30, down30, change30d = null) => base("A", { estimates: { change7d, change30d, up30, down30 } });
assert.deepEqual(kinds([est(0.03, 0, 0)]), ["estimates"]);
assert.deepEqual(kinds([est(0.0299, 0, 0)]), []);
assert.deepEqual(kinds([est(-0.03, 0, 0)]), ["estimates"]);
assert.deepEqual(kinds([est(0, 25, 3)]), [], "a one-sided run of revisions alone is not news");
assert.equal(feed([est(0.04, 7, 0)]).items[0].headline, "Analysts raised A's next-year EPS 4% in a week (7 up, 0 down in 30 days).");
assert.match(feed([est(-0.05, 1, 4)]).items[0].headline, /^Analysts cut A's/);

// 6. filing within the window
const ai = (filingDate) => base("CAT", { aiNotes: { notes: [{ axis: "fundamentals", note: "One-off tariff recoveries of $520M.", quote: "q" }, { axis: "macro", note: "second", quote: null }], filingDate, form: "10-Q", url: "u", reviewDate: today, model: "m" } });
assert.equal(feed([ai("2026-11-26")]).items[0].headline, "CAT filed its 10-Q (Nov 26). AI read: One-off tariff recoveries of $520M.");
assert.equal(feed([ai("2026-11-26")]).items[0].ai.quote, "q");
assert.match(feed([ai("2026-11-26")]).items[0].why, /Not counted in any reading/);
assert.deepEqual(kinds([ai("2026-11-24")]), ["filing"]);
assert.deepEqual(kinds([ai("2026-11-23")]), []);
assert.deepEqual(kinds([ai("2026-12-02")]), [], "future filing dates are ignored");

// isNew and quietLine
const f1 = feed([ai("2026-11-26"), base("B", { flips: [flipOf("valuation", "Fair value withheld", "Price roughly matches observed/consensus growth", "2026-11-29")] })]);
assert.deepEqual(f1.items.map((i) => [i.kind, i.isNew]), [["flip", true], ["filing", false]]);
assert.equal(f1.quietLine, null);
const quiet = feed([ai("2026-11-26")], "2026-11-30");
assert.equal(quiet.quietLine, "Nothing new since your last look on Nov 30. All readings are where they were.");
assert.equal(feed([ai("2026-11-26")], "2026-11-26").quietLine !== null, true, "same-day is not new");
assert.equal(feed([]).items.length, 0);
assert.ok(feed([]).quietLine);

// sort: newest first, then kind order, then ticker
const order = feed([
  base("ZZZ", { lastEarnings: "2026-11-30", day: day(0.2, 0), flips: [flipOf("fundamentals", "Mixed", "Improving", "2026-11-30")] }),
  base("AAA", { day: day(0.2, 0), flips: [flipOf("valuation", "Fair value withheld", "Price implies more growth than observed/consensus", "2026-11-30")] }),
  base("MMM", { earnings: "2026-12-03" }),
]).items.map((i) => `${i.date} ${i.kind} ${i.ticker}`);
assert.deepEqual(order, [
  "2026-12-03 earnings-soon MMM", "2026-11-30 earnings-reported ZZZ", "2026-11-30 flip AAA", "2026-11-30 flip ZZZ", "2026-11-30 move AAA", "2026-11-30 move ZZZ",
]);

// every kind has a rule to show
for (const k of ["earnings-soon", "earnings-reported", "flip", "market-flips", "move", "estimates", "filing"]) assert.ok(KIND_RULES[k]?.length > 20);
console.log("today-feed tests passed");
