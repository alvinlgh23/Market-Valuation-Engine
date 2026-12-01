# Today: from a page of states to a feed of changes (owner-approved 2026-12-01)

## Why

The owner stopped reading Today. On the live page (2026-12-01):

- "What deserves a look today" picks 7 of 13 holdings. "Price and business disagree" is a state that lasts weeks
  (CAT is there every day), so the same names show up daily.
- The lead card (COST) is there because its *crowding* reading flipped. Crowding is price-driven, yet it counts as a
  "company reason" because `origin` only separates data changes from rule-version changes.
- Card headlines are templates ("Business mixed. The price rose 20% in 3 months.") that read the same tomorrow.
- The useful items (AI filing notes: CAT's $520M one-off tariff recoveries, NET's $162M restructuring, V's $1.6B
  litigation accrual) are hidden under "More".
- No "yesterday" anywhere: three time frames per card (3 months, since a date, 5 days), but not the last session.
- The bottom half (holdings grid, shared exposures) is a 3-month view that barely moves day to day.
- The band says "Regime: healthy rotation" next to "Five conditions have weighed on your holdings".

Borrowed from broker apps (moomoo, Tiger): your own holdings first with the last session's move in colour; news-style
lines that say who, what changed, why and when; earnings as an event with a before and an after.
**Not borrowed:** live tickers, hot lists, community, P&L games, trade buttons, anything built to make the owner open
the page more often. Goal: in 30 seconds the owner knows what changed since the last look, or that nothing did.

House rules still apply: no composite score or ranking of investments; every line is a dated, checkable fact from
the stored card; AI text is labelled, quote-checked, and never counted in a reading.

## Data (all already in the stored card `.cache/verdicts/<T>.json`; no new fetching)

| Need | Field |
|---|---|
| Last session move | `attribution.recent_move.since_window_end` {from, to, trading_days, stock_change, spy_change} and `latest_date` |
| Normal daily range | `attribution.fit.residual_weekly_sd` (daily ≈ weekly / √5) |
| 5-day unusual move | `attribution.recent_move.last_5d.z_5d`, `stock_change`, `spy_change` |
| Reading flips | `history.<axis>` {since, previous: {state, last_shown, origin}} with current `axes.<axis>.state` (and `price_reading.label` for axis `price_reading`) |
| Estimates | `axes.expectations.detail.eps_trend_next_year` {current, 7daysAgo, 30daysAgo}, `revisions_up_30d`, `revisions_down_30d` |
| AI filing notes | `ai.review` {status, date, notes[{axis, note, quote}], model, source {form, filing_date, url}} |
| Earnings | `next_catalysts.earnings`, `next_catalysts.last_earnings`, `falsification` lines, `conclusion.short.value` |

## Checklist

### 1. Server: `frontend/lib/today-server.ts` + `TodayHolding` in `frontend/lib/today-model.ts`
- [ ] Add fields only; do not rename or remove any (the Watchlist Compare table reads `TodayHolding` too).
- [ ] `day`: `{ from, to, tradingDays, stock, spy, normal }` from `since_window_end`; `normal` = `residual_weekly_sd / Math.sqrt(5)`, or null.
- [ ] `z5d` from `last_5d.z_5d`.
- [ ] `flips`: one entry per axis in `history` whose `previous` is not null:
      `{ axis, from: previous.state, to: <current state>, on: since, origin: previous.origin }`.
- [ ] `estimates`: `{ change7d, change30d, up30, down30 }`; changes are `current / 7daysAgo - 1` and `current / 30daysAgo - 1`.
- [ ] `aiNotes`: all notes from `ai.review` when its status is "OK", plus `filingDate`, `form`, `url`, `reviewDate`, and `model`.
      Keep the old `aiNote` field (first note) as it is.

### 2. Feed logic: new pure module `frontend/lib/today-feed.mjs` (plain JS + JSDoc, like `lib/alerts.mjs`)
- [ ] `buildFeed(holdings, { today, lastSeen })` returns `{ items, quietLine }`. Each item is
      `{ id, date, ticker, kind, headline, why, detail?, isNew, href }`, sorted newest first,
      then by kind in the order below, then by ticker.
- [ ] The feed covers the last 7 calendar days; `isNew` is true when the date is after `lastSeen`.
- [ ] Kinds, each with its rule as an exported constant string (shown through `<Criteria>`):
  1. `earnings-soon`: earnings in 0–3 days. Headline example: "CRM reports tomorrow (Dec 2)."
     `why` holds what the price assumes, from `conclusion.short.value`; `detail` holds the first `Valuation:` falsification line.
  2. `earnings-reported`: `lastEarnings` within the last 7 days. Headline: "COST reported Dec 10."
     `why` lists the reading flips dated on or after that day ("Readings since: fundamentals Improving → Mixed"),
     or "No reading has changed since."
  3. `flip`: a reading changed. Only axes `fundamentals`, `expectations` and `valuation`, with origin not "RULES".
     Headline example: "NVDA valuation: price now roughly matches growth (was: implies less)."
     Use the existing plain-word labels; look in `today-model.ts` and `lib/plain-words` before writing new ones.
     Flips of `crowding`, `flow`, `macro` and `price_reading` do NOT get their own item. They are collected into
     a single `market-flips` item per day: "Market-driven readings changed for NET, COST (crowding)." It can be expanded.
  4. `move`: an unusual move. Day rule: `|stock − spy| > 2 × normal`. 5-day rule: `|z5d| ≥ 2`; use it only
     when the day rule did not fire for that ticker.
     Headline example: "NET +21% in 5 days, S&P +6%: about 2.3× its normal range."
     `why` names any other feed item for the same ticker in the window. Otherwise it says
     "No filing, estimate or earnings change on record; the move came from the market or news this site does not read."
     Never invent a cause.
  5. `estimates`: when `|change7d| ≥ 3%`, or when `up30` or `down30` ≥ 5 and one side is at least 3× the other.
     Headline example: "Analysts raised NVDA's next-year EPS 4% in a week (7 up, 0 down in 30 days)."
  6. `filing`: when a new filing was reviewed by AI, meaning `filingDate` falls within the 7-day window.
     Headline: "<T> filed its 10-Q (Nov 26). AI read: <first note>". Label it as an AI note, with the quote under `<Criteria>`.
- [ ] `quietLine`: when the feed has no item with `isNew`, return
      "Nothing new since your last look on <date>. All readings are where they were."
- [ ] Dates are ISO `YYYY-MM-DD`; reuse `daysBetween`/`shortDay` from `today-model.ts`.
      If importing them into `.mjs` is awkward, copy them with a comment.
- [ ] Tests: `frontend/scripts/today-feed-test.mjs`, run as npm script `test:today-feed`, in the style of
      `scripts/alerts-test.mjs`. Cover each kind's rule edges, the RULES-origin exclusion, the market-flips grouping,
      the 5-day rule not firing when the day rule did, `isNew` and `quietLine`, and sort order.

### 3. Page: `frontend/components/today/TodayView.tsx` (new pieces may live in `components/today/`)
Layout, top to bottom:
- [ ] **Holdings strip**, replacing the status band. One chip per holding: ticker plus the last session's move,
      coloured with the existing up/down classes. Unusual movers get the outlined style.
      The label says which session it is ("Nov 30 close" from `day.to`); when `tradingDays > 1`, say "since Nov 26".
      Show the S&P move once, at the start of the strip.
      Keep the regime chip and the "Full market story →" link. Drop the "Five conditions…" sentence from the top.
- [ ] **Since your last look**, the feed. Each item has a date column, a NEW badge, a bold headline with the ticker
      linked to `/company/<T>`, a one-line `why`, and a `<details>` for `detail` or criteria.
      When nothing is new, show `quietLine` in place of the list and collapse the older items under "Earlier this week".
- [ ] **What the filings say**: one row per holding whose AI review has notes, holding the first note in full (not folded),
      the filing form and date, and the existing `<Criteria>` quote check.
      Order: core holdings first, then by ticker. This is reference, not news, so it stays below the feed.
- [ ] **Next three weeks**: keep `Timeline` as it is.
- [ ] **Three-month view**: move `HoldingsGrid`, `SharedExposure`, the old "Five conditions…" read, and a short list
      of holdings where price and business disagree into one `<details>` at the bottom. It is closed by default.
- [ ] Remove the old `Focus` / `FocusCard` section. Delete `focusItems`, `FOCUS_RULE` and `FOCUS_LIMIT` only if
      nothing else imports them; check with grep.
- [ ] **Last seen.** Store `localStorage["chainstox.today.seen"] = { seen: <environment.as_of>, prev: <older seen> }`.
      On load, if the stored `seen` differs from the current `as_of`, set `prev = old seen` and `seen = as_of`.
      `lastSeen` for the feed is `prev`; with nothing stored, use today − 7 days. Wrap all storage access in try/catch.
- [ ] Keep the stale-data banner, the refresh-status line, the footer disclaimer, and the reload on `useDailyRefresh`.
- [ ] CSS goes in `frontend/app/globals.css` under the existing `tdy-` prefix, using existing tokens and
      `glow-card`/`display-h` styles. It must work at 375px width with no sideways scroll.

### 4. Checks before done
- [ ] `npm run typecheck`, `npm run lint`, `npm run test:today-feed` and `npm run test:alerts` pass (in `frontend/`).
- [ ] `npm run build` succeeds.
- [ ] Commit on branch `feat/today-change-feed` with clear messages. Do not push, deploy, or touch `main`.

## Out of scope (later, owner decides)
- Push of the same feed to Telegram or email after the daily refresh. It needs a bot or mail account and the owner's decision.
- Sparklines: no daily price series is stored in the card, and fetching one is a separate change.
