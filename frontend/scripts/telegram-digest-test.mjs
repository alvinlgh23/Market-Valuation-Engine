// Telegram digest text: escaping, length cut, quiet line, ticker links, only isNew items.
import assert from "node:assert/strict";
import { buildFeed } from "../lib/today-feed.mjs";
import { escapeHtml, formatDigest, TELEGRAM_LIMIT } from "../lib/telegram-digest.mjs";

const siteUrl = "https://chainstox.example";
const item = (ticker, extra = {}) => ({ id: `x-${ticker}`, date: "2026-11-30", ticker, kind: "move", headline: `${ticker} +21% in 5 days, S&P +6% (2.3× normal).`, why: "No filing, estimate or earnings change on record.", isNew: true, href: `/company/${ticker}`, ...extra });
const digest = (items, extra = {}) => formatDigest({ items, quietLine: "q", marketDate: "2026-11-30", lastSeen: "2026-11-28", spy: 0.006, regime: "healthy rotation", upcoming: [], siteUrl, ...extra });

// layout, links, escaping of data
const one = digest([item("NET")]);
assert.equal(one.quiet, false);
assert.equal(one.text, [
  "CHAINSTOX · Nov 30 close", "S&amp;P +0.6% · Regime: healthy rotation", "",
  `• <a href="${siteUrl}/company/NET"><b>NET</b></a> +21% in 5 days, S&amp;P +6% (2.3× normal). No company news on record.`, "",
  `Today → <a href="${siteUrl}/">${siteUrl}/</a>`,
].join("\n"));
assert.equal(escapeHtml("a&b<c>d"), "a&amp;b&lt;c&gt;d");
const nasty = digest([item("AB", { headline: "AB <script>&x</script> moved.", why: "" })], { regime: "a<b&c" });
assert.ok(!/<script>/.test(nasty.text) && nasty.text.includes("&lt;script&gt;&amp;x"));
assert.ok(nasty.text.includes("Regime: a&lt;b&amp;c"));

// ticker links: each ticker once, whole word only, special characters in the URL, market-flip groups
const linked = digest([item("A", { headline: "A and AA and A again." })]).text;
assert.equal((linked.match(/<a href="[^"]*\/company\/A">/g) ?? []).length, 1);
assert.ok(!linked.includes("/company/AA"));
assert.ok(digest([item("BRK.B", { headline: "BRK.B +9% on Nov 30." })]).text.includes(`/company/BRK.B"><b>BRK.B</b>`));
const group = digest([item(null, { kind: "market-flips", tickers: ["AMD", "NVDA"], headline: "Market-driven readings changed for AMD, NVDA (crowding).", why: "These follow prices." })]);
assert.equal(group.quiet, true, "market-driven reading changes alone are not pushed");
assert.ok(!digest([item("NET"), item(null, { kind: "market-flips", tickers: ["AMD"], headline: "Market-driven readings changed for AMD (price).", why: "" })]).text.includes("Market-driven"));
const est = digest([item("NVDA", { kind: "estimates", headline: "Analysts raised NVDA's next-year EPS 4% in a week.", why: "From analysts' published estimates as of Dec 1." })]).text;
assert.ok(!est.includes("published estimates"), "boilerplate reasons stay on Today");

// a long reason is dropped, the headline stays
const longWhy = digest([item("CRM", { headline: "CRM reports tomorrow (Dec 2).", why: "x".repeat(300) })]).text;
assert.ok(longWhy.includes("reports tomorrow") && !longWhy.includes("xxx"));

// only isNew items
const mixed = digest([item("NEW"), item("OLD", { isNew: false })]).text;
assert.ok(mixed.includes("NEW") && !mixed.includes("OLD"));
const allOld = digest([item("OLD", { isNew: false }), item("OLD2", { isNew: undefined })]);
assert.equal(allOld.quiet, true);
assert.ok(!allOld.text.includes("OLD"));

// quiet line
const quiet = digest([]);
assert.deepEqual(quiet, { text: "Nov 30 close: nothing new since Nov 28. Readings unchanged.", quiet: true });
assert.equal(digest([], { marketDate: null, lastSeen: null }).text, "Latest close: nothing new since the last digest. Readings unchanged.");

// upcoming: Fed and earnings not already listed
const up = digest([item("CRM", { kind: "earnings-soon", headline: "CRM reports tomorrow (Dec 2).", why: "" })], {
  upcoming: [{ kind: "earnings", ticker: "CRM", date: "2026-12-02" }, { kind: "earnings", ticker: "ORCL", date: "2026-12-03" }, { kind: "fed", date: "2026-12-03" }],
}).text;
assert.ok(up.includes("Upcoming: ORCL earnings Dec 3 · Fed decision Dec 3"));
assert.ok(!up.includes("CRM earnings"));
assert.ok(!digest([item("A")]).text.includes("Upcoming"));

// length cut: whole items, with a pointer to Today, always within the limit
const many = Array.from({ length: 200 }, (_, i) => item(`T${i}`, { headline: `T${i} moved &&&&& ${"word ".repeat(30)}`, why: "" }));
const cut = digest(many, { upcoming: [{ kind: "fed", date: "2026-12-03" }] });
assert.ok(cut.text.length <= TELEGRAM_LIMIT, `length ${cut.text.length}`);
const shown = (cut.text.match(/^•/gm) ?? []).length;
assert.ok(shown > 0 && shown < 200);
assert.ok(cut.text.includes(`…and ${200 - shown} more on <a href="${siteUrl}/">Today →</a>`));
assert.ok(cut.text.includes("Fed decision") && cut.text.endsWith(`${siteUrl}/</a>`), "footer survives the cut");
assert.ok(!/&[a-z]*$/.test(cut.text.split("\n").find((l) => l.startsWith("•")) ?? ""), "no item is cut mid-way");
const small = digest([item("A"), item("B"), item("C")], { maxLength: 400 });
assert.ok(small.text.length <= 400);

// with the real feed builder: new flips only
const holding = (ticker, extra = {}) => ({ ticker, cardDate: "2026-12-01", earnings: null, lastEarnings: null, short: null, watch: [], day: null, last5d: null, z5d: null, flips: [], estimates: null, aiNotes: null, ...extra });
const feed = buildFeed([holding("NVDA", { flips: [{ axis: "valuation", from: "Price implies less growth than observed/consensus", to: "Price roughly matches observed/consensus growth", on: "2026-11-30", origin: "COMPANY" }] })], { today: "2026-12-01", lastSeen: "2026-11-29" });
const real = formatDigest({ ...feed, marketDate: "2026-11-30", lastSeen: "2026-11-29", siteUrl });
assert.ok(real.text.includes("valuation: price now roughly matches growth (was: implies less)"));
const none = buildFeed([holding("NVDA", { flips: [{ axis: "valuation", from: "Fair value withheld", to: "Price roughly matches observed/consensus growth", on: "2026-11-30", origin: "COMPANY" }] })], { today: "2026-12-01", lastSeen: "2026-11-30" });
assert.equal(formatDigest({ ...none, marketDate: "2026-11-30", lastSeen: "2026-11-30", siteUrl }).quiet, true);

console.log("telegram digest tests passed");
