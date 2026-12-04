// Watchlist board (2026-12-04): groups by the card's business reading, order inside a group, one flag, company-axis changes.
import assert from "node:assert/strict";
import { groupBoard, priceAsk, businessFacts, rowFlag, changedThisWeek, digestLine, boardKey } from "../lib/watchlist-board.ts";

const base = { implied: null, refLow: null, refHigh: null, priceToMax: null, impliedRoe: null, latestRoe: null, states: {} };
const c = (extra) => ({ ...base, ...extra, states: { ...(extra.states ?? {}) } });
const h = (ticker, business, compare, extra = {}) => ({ ticker, business, compare: compare ? c(compare) : undefined, flips: [], strain: null, aiNotes: null, earnings: null, ...extra });
const BEYOND = "Price implies growth above what the model can reach";

// Price asks: four fixed sentence kinds
assert.equal(priceAsk(c({ implied: 0.227, refLow: 0.03, refHigh: 0.08 })).text, "Prices in +23%/yr; the business shows +3% to +8%");
assert.equal(priceAsk(c({ implied: 0.364, refLow: 0.4, refHigh: 0.4 })).text, "Prices in +36%/yr; the business shows +40%");
assert.equal(priceAsk(c({ priceToMax: 5.6, states: { valuation: BEYOND } })).text, "Above anything the model reaches: 5.6× its best case");
assert.equal(priceAsk(c({ impliedRoe: 0.207, latestRoe: 0.167 })).text, "Prices in 20.7% ROE; earns 16.7%");
assert.equal(priceAsk(c({ priceToMax: 1.06, states: { valuation: "Depends on which cash-flow measure" } })).text, "No single reading: depends on the cash-flow measure");
assert.equal(priceAsk(undefined).kind, "none");

// Business line: facts after the colon; analyst-only lead keeps its wording; capped
assert.equal(businessFacts("The business is getting better: sales +17% from a year earlier, operating margin up 3.1 points."), "Sales +17% from a year earlier, operating margin up 3.1 points");
assert.match(businessFacts("The filings held steady and analysts are raising estimates: sales +39% from a year earlier."), /^The filings held steady and analysts are raising estimates/);
assert.equal(businessFacts("The business is getting better."), "The business is getting better");
assert.ok(businessFacts(`The business is getting better: ${"word ".repeat(60)}`).length <= 141);
assert.equal(businessFacts(null), null);

// Groups and order: core first, then beyond (highest multiple), growth gap (largest), ROE gap, rest by ticker
const list = [
  h("AA", "BETTER", { implied: 0.1, refLow: 0.05, refHigh: 0.08 }),            // gap +0.02
  h("BB", "BETTER", { implied: 0.3, refLow: 0.05, refHigh: 0.08 }),            // gap +0.22
  h("CC", "BETTER", { priceToMax: 2, states: { valuation: BEYOND } }),
  h("DD", "BETTER", { priceToMax: 6, states: { valuation: BEYOND } }),
  h("EE", "BETTER", { impliedRoe: 0.2, latestRoe: 0.15 }),
  h("FF", "BETTER", {}), h("GG", "BETTER", undefined),
  h("HH", "WORSE", { implied: 0.1, refLow: 0.2, refHigh: 0.3 }),
  h("II", "MIXED", {}),
  h("JJ", null, {}),
];
const tickers = [...list.map((x) => x.ticker), "KK"];
let g = groupBoard(list, tickers, () => false);
assert.deepEqual(g.BETTER, ["DD", "CC", "BB", "AA", "EE", "FF", "GG"]);
assert.deepEqual(g.MIXED, ["II"]); assert.deepEqual(g.WORSE, ["HH"]);
assert.deepEqual(g.UNKNOWN, ["JJ", "KK"]);                                       // null business and no card at all
g = groupBoard(list, tickers, (t) => t === "AA");
assert.equal(g.BETTER[0], "AA");
assert.equal(boardKey(undefined), "UNKNOWN");
assert.equal(digestLine(13, { BETTER: 8, MIXED: 2, WORSE: 3, UNKNOWN: 0 }), "13 companies · 8 business better · 2 mixed · 3 weaker");

// One flag, first that applies
const today = "2026-12-04";
const ai = { notes: [{ axis: "fundamentals", note: "Margin note", quote: "q" }] };
const strain = { label: "Receivables", reading: "Building up faster than sales" };
assert.equal(rowFlag(h("A", "BETTER", null, { strain, aiNotes: ai, earnings: "2026-12-10" }), today).kind, "strain");
assert.equal(rowFlag(h("A", "BETTER", null, { aiNotes: ai, earnings: "2026-12-10" }), today).kind, "ai");
assert.match(rowFlag(h("A", "BETTER", null, { aiNotes: ai }), today).title, /^AI · from the filing: Margin note/);
assert.equal(rowFlag(h("A", "BETTER", null, { earnings: "2026-12-18" }), today).kind, "earnings");
assert.equal(rowFlag(h("A", "BETTER", null, { earnings: "2026-12-19" }), today), null);
assert.equal(rowFlag(h("A", "BETTER", null, { earnings: "2026-12-03" }), today), null);
assert.equal(rowFlag(h("A", "BETTER", null, { strain }), today).text, "Receivables: building up faster than sales");

// Changed this week: company axes only, not RULES, within 7 days
const flip = (axis, on, origin) => h("A", "BETTER", null, { flips: [{ axis, from: "x", to: "y", on, origin }] });
assert.equal(changedThisWeek(flip("fundamentals", "2026-12-01", "COMPANY"), today), true);
assert.equal(changedThisWeek(flip("valuation", "2026-11-27", "UNKNOWN"), today), true);
assert.equal(changedThisWeek(flip("valuation", "2026-11-26", "UNKNOWN"), today), false);
assert.equal(changedThisWeek(flip("expectations", "2026-12-02", "RULES"), today), false);
for (const axis of ["crowding", "flow", "macro", "price_reading"]) assert.equal(changedThisWeek(flip(axis, "2026-12-03", "COMPANY"), today), false);
console.log("Watchlist board: groups, order, price asks, business line, one flag, changed-this-week passed.");
assert.equal(businessFacts("The filings held steady and analysts' estimates are steady: sales +11% from a year earlier, analysts held next year's estimates (7 up, 1 down in 30 days)."),
  "The filings held steady and analysts' estimates are steady: sales +11% from a year earlier…");
