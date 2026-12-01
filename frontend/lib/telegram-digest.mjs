// Telegram daily digest text (owner-approved 2026-12-01). Pure: takes the items buildFeed made (today-feed.mjs) and
// returns Telegram HTML. Same rules as the Today page: dated facts from the stored cards, no score, no invented
// causes. Only items new since the last digest are listed; the quiet day is one line.

export const TELEGRAM_LIMIT = 4096;
/** A line adds its reason only when the whole line stays at or under this many characters. */
export const SHORT_LINE = 220;

export function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const oneLine = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function shortDay(day) {
  if (!day) return "";
  const d = new Date(`${String(day).slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(day) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function signed(value, digits = 1) {
  if (value == null || !Number.isFinite(value)) return null;
  const text = `${Math.abs(value * 100).toFixed(digits)}%`;
  return Number(text.slice(0, -1)) === 0 ? `${(0).toFixed(digits)}%` : value < 0 ? `−${text}` : `+${text}`;
}

const base = (siteUrl) => String(siteUrl ?? "").replace(/\/+$/, "");
const companyLink = (siteUrl, ticker) => `${base(siteUrl)}/company/${encodeURIComponent(ticker)}`;
const linkedTicker = (siteUrl, ticker) => `<a href="${escapeHtml(companyLink(siteUrl, ticker))}"><b>${escapeHtml(ticker)}</b></a>`;

/** Escape a sentence and turn the named tickers into links (first mention only), bold. */
function linkText(text, tickers, siteUrl) {
  const names = [...new Set(tickers.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length) return escapeHtml(text);
  const pattern = new RegExp(`(^|[^A-Za-z0-9.^=-])(${names.map(escapeRegExp).join("|")})(?![A-Za-z0-9.^=-])`, "g");
  const done = new Set();
  let out = "", last = 0, match;
  while ((match = pattern.exec(text))) {
    if (done.has(match[2])) continue;
    done.add(match[2]);
    const start = match.index + match[1].length;
    out += escapeHtml(text.slice(last, start)) + linkedTicker(siteUrl, match[2]);
    last = start + match[2].length;
  }
  return out + escapeHtml(text.slice(last));
}

// Short reasons only: boilerplate sentences that read the same every day stay on the Today page.
function shortWhy(item) {
  const why = oneLine(item.why);
  if (item.kind === "move") {
    if (/^No filing/.test(why)) return "No company news on record.";
    const same = why.match(/^Same window: (.*?)\./);
    return same ? `Same window: ${same[1]}.` : "";
  }
  return ["earnings-soon", "earnings-reported", "flip"].includes(item.kind) ? why : "";
}

function itemLine(item, siteUrl) {
  const headline = oneLine(item.headline), why = shortWhy(item);
  const tickers = item.tickers?.length ? item.tickers : item.ticker ? [item.ticker] : [];
  const full = why ? `${headline} ${why}` : headline;
  return `• ${linkText(full.length <= SHORT_LINE ? full : headline, tickers, siteUrl)}`;
}

function upcomingLine(upcoming, items) {
  const listed = new Set(items.filter((i) => i.kind === "earnings-soon" && i.ticker).map((i) => i.ticker));
  const parts = (upcoming ?? []).flatMap((u) => {
    if (!u?.date) return [];
    if (u.kind === "fed") return [`Fed decision ${shortDay(u.date)}`];
    if (u.kind === "earnings" && u.ticker && !listed.has(u.ticker)) return [`${u.ticker} earnings ${shortDay(u.date)}`];
    return [];
  });
  return parts.length ? `Upcoming: ${parts.map(escapeHtml).join(" · ")}` : null;
}

/**
 * @param {{ items: Array<{ id: string, kind: string, ticker: string | null, tickers?: string[], headline: string, why: string, isNew: boolean }>,
 *   quietLine?: string | null, marketDate?: string | null, lastSeen?: string | null, spy?: number | null, regime?: string | null,
 *   upcoming?: Array<{ kind: "earnings" | "fed", ticker?: string, date: string }>, siteUrl: string, maxLength?: number }} input
 * @returns {{ text: string, quiet: boolean }}
 */
export function formatDigest({ items, quietLine = null, marketDate = null, lastSeen = null, spy = null, regime = null, upcoming = [], siteUrl, maxLength = TELEGRAM_LIMIT }) {
  // Market-driven reading changes (crowding, flow, macro, price) follow prices; they stay on Today, not in a push.
  const fresh = (items ?? []).filter((item) => item.isNew === true && item.kind !== "market-flips");
  const closeLabel = marketDate ? `${shortDay(marketDate)} close` : "Latest close";
  if (!fresh.length) {
    const since = lastSeen ? shortDay(lastSeen) : "the last digest";
    void quietLine;
    return { text: escapeHtml(`${closeLabel}: nothing new since ${since}. Readings unchanged.`), quiet: true };
  }

  const sp = signed(spy);
  const sub = [sp ? `S&amp;P ${sp}` : null, regime ? `Regime: ${escapeHtml(regime)}` : null].filter(Boolean).join(" · ");
  const head = `CHAINSTOX · ${escapeHtml(closeLabel)}${sub ? `\n${sub}` : ""}`;
  const upcomingText = upcomingLine(upcoming, fresh);
  const todayUrl = `${base(siteUrl)}/`;
  const link = `Today → <a href="${escapeHtml(todayUrl)}">${escapeHtml(todayUrl)}</a>`;
  const lines = fresh.map((item) => itemLine(item, siteUrl));

  const assemble = (shown) => {
    const more = lines.length - shown;
    const body = lines.slice(0, shown);
    if (more > 0) body.push(`…and ${more} more on <a href="${escapeHtml(todayUrl)}">Today →</a>`);
    const footer = [upcomingText, link].filter(Boolean).join("\n\n");
    return `${head}\n\n${body.join("\n")}\n\n${footer}`;
  };
  let shown = lines.length;
  while (shown > 0 && assemble(shown).length > maxLength) shown -= 1;
  return { text: assemble(shown), quiet: false };
}
