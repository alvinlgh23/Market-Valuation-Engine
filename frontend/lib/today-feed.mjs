// Today's "since your last look" feed (owner-approved 2026-12-01). Pure functions over the stored per-holding
// read (TodayHolding in today-model.ts). Every line is a dated fact from the stored card; nothing here scores or
// ranks investments, and no line names a cause the card does not hold. AI text is labelled and never counted.

/**
 * @typedef {{ axis: string, from: string, to: string, on: string, origin: string | null }} Flip
 * @typedef {{
 *   ticker: string, cardDate: string | null, earnings: string | null, lastEarnings: string | null,
 *   short: { business?: string | null, value?: string | null } | null, watch: string[],
 *   day?: { to: string | null, tradingDays: number | null, stock: number | null, spy: number | null, normal: number | null } | null,
 *   last5d: { to: string | null, stock: number | null, spy: number | null } | null, z5d?: number | null,
 *   flips?: Flip[], estimates?: { change7d: number | null, change30d: number | null, up30: number | null, down30: number | null } | null,
 *   aiNotes?: { notes: Array<{ axis: string | null, note: string, quote: string | null }>, filingDate: string | null, form: string | null, url: string | null, reviewDate: string | null, model: string | null } | null,
 * }} FeedHolding
 * @typedef {{
 *   id: string, date: string, ticker: string | null, tickers?: string[], kind: string, headline: string, why: string,
 *   detail?: string, isNew: boolean, href: string,
 *   ai?: { note: string, quote: string | null, model: string | null, form: string | null, url: string | null },
 * }} FeedItem
 */

export const FEED_DAYS = 7;

export const EARNINGS_SOON_RULE = "Shown when a holding reports earnings today or in the next 3 days. It says what the stored reading assumes going in and what would change it.";
export const EARNINGS_REPORTED_RULE = "Shown for 7 days after a holding reports. It lists the readings that changed on or after the report date; it does not say the report caused them.";
export const FLIP_RULE = "Shown when the stored card records a change in the filings, estimates or valuation reading in the last 7 days. Changes caused only by a new version of our rules are left out.";
export const MARKET_FLIPS_RULE = "Crowding, money-flow and macro readings follow prices and markets, not the company's own filings, so they are grouped into one line a day. Changes caused only by a new version of our rules are left out.";
export const MOVE_RULE = "Shown when the last session's move beats the S&P 500 by more than 2 times the stock's normal daily range (scaled up when the gap spans several sessions), or when its last-5-day move is at least 2 times its normal range (only if the day rule did not fire). Normal range comes from the stock's own past two years of moves, not from the news.";
export const ESTIMATES_RULE = "Shown when analysts' next-year EPS estimate moved 3% or more in a week. A one-sided run of revisions alone is not shown: it lasts for weeks and would repeat every day. From published analyst estimates; it does not say why they changed.";
export const FILING_RULE = "Shown for 7 days after a new filing was read by AI. The AI note is checked: its quote must match the filing word for word. It is never counted in any reading.";

export const KIND_ORDER = ["earnings-soon", "earnings-reported", "flip", "market-flips", "move", "estimates", "filing"];
export const KIND_RULES = {
  "earnings-soon": EARNINGS_SOON_RULE, "earnings-reported": EARNINGS_REPORTED_RULE, flip: FLIP_RULE,
  "market-flips": MARKET_FLIPS_RULE, move: MOVE_RULE, estimates: ESTIMATES_RULE, filing: FILING_RULE,
};
export const KIND_LABEL = {
  "earnings-soon": "Earnings", "earnings-reported": "Earnings", flip: "Reading", "market-flips": "Market",
  move: "Move", estimates: "Estimates", filing: "Filing",
};

const COMPANY_AXES = ["fundamentals", "expectations", "valuation"];
const MARKET_AXES = ["crowding", "flow", "macro", "price_reading"];
const AXIS_WORD = { fundamentals: "filings", expectations: "estimates", valuation: "valuation", crowding: "crowding", flow: "money flow", macro: "macro", price_reading: "price" };

// Copied from today-model.ts (a .mjs file cannot import it).
function daysBetween(from, to) {
  if (!from || !to) return null;
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / 86_400_000);
}
function shortDay(day) {
  if (!day) return "—";
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function signed(value) {
  if (value == null || !Number.isFinite(value)) return "—";
  const pct = Math.abs(value * 100);
  const text = `${pct.toFixed(0)}%`;
  return pct < 0.5 ? "0%" : value < 0 ? `−${text}` : `+${text}`;
}
const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

// Plain-word valuation readings: what the price now says, and the short form for "was".
const VALUATION_WORDS = {
  "Price implies less growth than observed/consensus": { now: "price now implies less growth than shown", was: "implies less" },
  "Price implies contraction beyond the model's floor": { now: "price now implies shrinking beyond the model's floor", was: "implies shrinking" },
  "Price roughly matches observed/consensus growth": { now: "price now roughly matches growth", was: "roughly matched" },
  "Price implies more growth than observed/consensus": { now: "price now implies more growth than shown", was: "implies more" },
  "Price implies growth above what the model can reach": { now: "price now implies growth above what the model can reach", was: "above the model's reach" },
  "Fair value withheld": { now: "fair value is now withheld", was: "withheld" },
  "Depends on which cash-flow measure": { now: "the reading now depends on the cash-flow measure", was: "depended on the measure" },
};

const FUNDAMENTALS_WORDS = { Improving: "getting better", Deteriorating: "getting weaker", Mixed: "mixed", "No change": "steady" };

function flipHeadline(ticker, flip) {
  if (flip.axis === "valuation") {
    const to = VALUATION_WORDS[flip.to], from = VALUATION_WORDS[flip.from];
    return `${ticker} valuation: ${to?.now ?? `now ${lower(flip.to)}`} (was: ${from?.was ?? lower(flip.from)}).`;
  }
  if (flip.axis === "expectations") return `${ticker} analyst estimates: ${lower(flip.to.replace(/^Estimates /, ""))} (was: ${lower(flip.from.replace(/^Estimates /, ""))}).`;
  const word = (state) => FUNDAMENTALS_WORDS[state] ?? lower(state);
  return `${ticker} business in the filings: ${word(flip.to)} (was: ${word(flip.from)}).`;
}

function flipWhy(h, flip) {
  if (flip.axis === "valuation") return h.short?.value ? `On the card now: ${h.short.value}.` : "Valuation is the price compared with observed and consensus growth.";
  if (flip.axis === "fundamentals") return h.short?.business ? `On the card now: ${lower(h.short.business)}.` : "Filings reading from the latest reports.";
  const e = h.estimates;
  if (e && (e.up30 != null || e.down30 != null)) return `Analysts in the last 30 days: ${e.up30 ?? 0} revised up, ${e.down30 ?? 0} down.`;
  return "Based on analysts' published estimates.";
}

function inWindow(date, today) {
  const n = daysBetween(date, today);
  return n != null && n >= 0 && n <= FEED_DAYS;
}

// Flips inside the window, minus changes that only came from a new version of our rules.
function realFlips(h, axes, today) {
  return (h.flips ?? []).filter((f) => axes.includes(f.axis) && f.origin !== "RULES" && inWindow(f.on, today));
}

/**
 * @param {FeedHolding[]} holdings
 * @param {{ today: string, lastSeen: string }} when ISO dates (YYYY-MM-DD)
 * @returns {{ items: FeedItem[], quietLine: string | null }}
 */
export function buildFeed(holdings, { today, lastSeen }) {
  const isNew = (date) => date > lastSeen;
  /** @type {FeedItem[]} */
  const items = [];
  const push = (item) => items.push({ ...item, isNew: isNew(item.date) });

  for (const h of holdings) {
    const t = h.ticker, href = `/company/${t}`;

    // 1. Earnings soon
    const ahead = daysBetween(today, h.earnings);
    if (h.earnings && ahead != null && ahead >= 0 && ahead <= 3) {
      const when = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : `in ${ahead} days`;
      push({
        id: `earnings-soon-${t}-${h.earnings}`, date: h.earnings, ticker: t, kind: "earnings-soon", href,
        headline: `${t} reports ${when} (${shortDay(h.earnings)}).`,
        why: h.short?.value ? `Going in: ${h.short.value}.` : "Earnings are the next test of the stored readings.",
        detail: h.watch.find((line) => /^Valuation:/.test(line)),
      });
    }

    // 2. Earnings reported
    if (h.lastEarnings && inWindow(h.lastEarnings, today)) {
      const since = realFlips(h, COMPANY_AXES, today).filter((f) => f.on >= h.lastEarnings);
      push({
        id: `earnings-reported-${t}-${h.lastEarnings}`, date: h.lastEarnings, ticker: t, kind: "earnings-reported", href,
        headline: `${t} reported ${shortDay(h.lastEarnings)}.`,
        why: since.length ? `Readings since: ${since.map((f) => `${AXIS_WORD[f.axis]} ${f.from} → ${f.to}`).join("; ")}.` : "No reading has changed since.",
      });
    }

    // 3. Reading flips
    for (const f of realFlips(h, COMPANY_AXES, today)) {
      push({ id: `flip-${t}-${f.axis}-${f.on}`, date: f.on, ticker: t, kind: "flip", href, headline: flipHeadline(t, f), why: flipWhy(h, f) });
    }

    // 5. Estimates
    const e = h.estimates;
    if (e && h.cardDate && inWindow(h.cardDate, today)) {
      const { change7d, up30, down30 } = e;
      if (change7d != null && Math.abs(change7d) >= 0.03) {
        const counts = up30 != null && down30 != null ? ` (${up30} up, ${down30} down in 30 days)` : "";
        const headline = `Analysts ${change7d > 0 ? "raised" : "cut"} ${t}'s next-year EPS ${Math.abs(change7d * 100).toFixed(0)}% in a week${counts}.`;
        push({ id: `estimates-${t}-${h.cardDate}`, date: h.cardDate, ticker: t, kind: "estimates", href, headline, why: `From analysts' published estimates as of ${shortDay(h.cardDate)}. The data does not say why they changed.` });
      }
    }

    // 6. Filing read by AI
    const ai = h.aiNotes;
    if (ai?.notes.length && ai.filingDate && inWindow(ai.filingDate, today)) {
      const first = ai.notes[0];
      const text = first.note.length > 180 ? `${first.note.slice(0, 177).trimEnd()}…` : first.note;
      push({
        id: `filing-${t}-${ai.filingDate}`, date: ai.filingDate, ticker: t, kind: "filing", href,
        headline: `${t} filed its ${ai.form ?? "filing"} (${shortDay(ai.filingDate)}). AI read: ${text}`,
        why: `AI note${ai.model ? ` (${ai.model})` : ""}, checked against the filing's text. Not counted in any reading.`,
        ai: { note: first.note, quote: first.quote, model: ai.model, form: ai.form, url: ai.url },
      });
    }
  }

  // 3b. Market-driven flips, one line per day
  /** @type {Map<string, Map<string, Set<string>>>} */
  const byDay = new Map();
  for (const h of holdings) {
    for (const f of realFlips(h, MARKET_AXES, today)) {
      const day = byDay.get(f.on) ?? new Map();
      const axes = day.get(h.ticker) ?? new Set();
      axes.add(f.axis);
      day.set(h.ticker, axes);
      byDay.set(f.on, day);
    }
  }
  for (const [day, tickers] of byDay) {
    const names = [...tickers.keys()].sort();
    const axes = [...new Set([...tickers.values()].flatMap((s) => [...s]))].map((a) => AXIS_WORD[a]);
    push({
      id: `market-flips-${day}`, date: day, ticker: null, tickers: names, kind: "market-flips", href: "/companies",
      headline: `Market-driven readings changed for ${names.join(", ")} (${axes.join(", ")}).`,
      why: "These readings follow prices and money flows, not the company's filings.",
      detail: names.map((n) => `${n}: ${[...tickers.get(n)].map((a) => AXIS_WORD[a]).join(", ")}`).join("\n"),
    });
  }

  // 4. Unusual moves; named causes come only from other items on the same ticker
  const others = (t) => items.filter((i) => i.ticker === t || i.tickers?.includes(t));
  for (const h of holdings) {
    const t = h.ticker, d = h.day;
    let move = null;
    // A gap of several sessions (a weekend plus a holiday, a missed refresh) widens the normal range by √sessions.
    const range = d?.normal != null ? d.normal * Math.sqrt(Math.max(1, d.tradingDays ?? 1)) : null;
    if (d?.stock != null && d.spy != null && range != null && d.to && inWindow(d.to, today) && Math.abs(d.stock - d.spy) > 2 * range) {
      const times = Math.abs(d.stock - d.spy) / range;
      const span = d.tradingDays != null && d.tradingDays > 1 ? `since ${shortDay(d.from ?? undefined)} close` : `on ${shortDay(d.to)}`;
      move = { date: d.to, text: `${t} ${signed(d.stock)} ${span}, S&P ${signed(d.spy)}: about ${times.toFixed(1)}× its normal daily range.`, key: "day" };
    } else if (h.last5d?.stock != null && h.z5d != null && Math.abs(h.z5d) >= 2 && h.last5d.to && inWindow(h.last5d.to, today)) {
      move = { date: h.last5d.to, text: `${t} ${signed(h.last5d.stock)} in 5 days, S&P ${signed(h.last5d.spy)}: about ${Math.abs(h.z5d).toFixed(1)}× its normal range.`, key: "5d" };
    }
    if (!move) continue;
    const named = others(t);
    const why = named.length
      ? `Same window: ${[...new Set(named.map((i) => i.kind === "earnings-soon" ? `earnings ${shortDay(i.date)}` : i.kind === "earnings-reported" ? `reported ${shortDay(i.date)}` : i.kind === "flip" ? "a reading changed" : i.kind === "market-flips" ? "a market-driven reading changed" : i.kind === "estimates" ? "estimates moved" : "a new filing"))].join("; ")}. The card does not say if these caused the move.`
      : "No filing, estimate or earnings change on record; the move came from the market or news this site does not read.";
    push({ id: `move-${t}-${move.key}-${move.date}`, date: move.date, ticker: t, kind: "move", href: `/company/${t}`, headline: move.text, why });
  }

  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)
    || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    || (a.ticker ?? "").localeCompare(b.ticker ?? ""));

  const quietLine = items.some((i) => i.isNew) ? null : `Nothing new since your last look on ${shortDay(lastSeen)}. All readings are where they were.`;
  return { items, quietLine };
}
