# Watchlist: where each holding stands (owner-approved 2026-12-04)

## Why

The owner finds the Watchlist cluttered, with no point to it. On the live page (2026-12-04):

- **Group headers that contradict their rows.** The lower group says "No company-specific change — filings and
  analyst estimates unchanged", yet 6 of its 7 rows say "analyst estimates rising", and NVDA shows
  "Some company drop", −31% in 3 months. The upper group is partly triggered by crowding flips (NET, COST).
  Crowding follows prices, so it is not a company reason.
- **Tag soup with two vocabularies for one thing.** "Stock-specific drop" and "Some company drop" both appear,
  plus "Macro-driven", "Normal range", "Sector inflow", "Crowded positioning", "Receivables > sales" and
  "Changed: crowding". Rows carry up to 8 tags.
- **The main valuation column mixes units:** %/yr growth, "× the model's best case", ROE for banks, and
  "No single reading".
- **It answers no question.** An investor opens a watchlist to ask whether the business still supports the price
  of each holding, and which ones moved the wrong way. The current order (attention group, then driver kind) does
  not answer that.
- **Compare is an 8-column number dump.**

Division of work, now that Today is a change feed:
- **Today** = what changed since the last look.
- **Watchlist** = where each holding stands now. It answers one question: **does the business still support the price?**

House rules:
- No composite score or ranking.
- Every line comes from the stored card, unchanged in meaning.
- AI text is labelled and never counted.
- Plain English like the rest of the site.

## Data

Use the per-holding payload Today already uses: `loadTodayHoldings()` → `GET /api/research?action=watchlist-today`
(`frontend/lib/today-server.ts`, type `TodayHolding` in `frontend/lib/today-model.ts`). It already carries:
- `business` (BETTER/MIXED/WORSE/UNKNOWN), `agreement`, `short` {business, price, value} and `valuation` (state);
- `priceChange3m`, `day`, `last5d`, `strain`, `aiNotes`, `flips`, `estimates` and `earnings`;
- `compare` {implied, refLow, refHigh, priceToMax, impliedRoe, latestRoe, eps90, revUp, revDown, qSales, macroPart, …}.

Keep reading what the current page reads for features this payload lacks:
- `watchlist-summary`, for `latest_price`, currency and holdings that have no card yet;
- `watchlist-drivers`, for the 3-month price split.

Do not change what those endpoints return, except for the one additive field below.

## Checklist

### 1. Server: one additive field
- [ ] In `today-server.ts` `holding()`, add `businessLine: string | null`. It is the card's first conclusion sentence,
      `conclusion.sentences[0]`, e.g. "The business is getting better: sales +17% from a year earlier, operating margin
      up 3.1 points, …". Add it to `TodayHolding`. Nothing else changes.

### 2. Overview: group by business direction
Replace the "Needs a closer look" and "No company-specific change" groups with three groups, keyed on the card's own
`business` reading:
- [ ] **Business getting better** (BETTER), **Business mixed** (MIXED), **Business getting weaker** (WORSE).
      Holdings with UNKNOWN or no card go under "Not enough data yet" at the bottom.
- [ ] Group header: the name and the count. No other summary sentence that could contradict its rows.
- [ ] **Order within a group:** core holdings first, then by how far the price is ahead of the business, most first:
  - `priceToMax` (above the model's reach) before growth gaps, highest multiple first;
  - then growth gaps, `implied − refHigh`, largest first;
  - then ROE gaps for banks, `impliedRoe − latestRoe`, largest first;
  - then the rest by ticker.

  This is display order only. The page does not call it a ranking.
- [ ] **One row per holding.** Each row has four fixed cells, and every cell is always in the same unit for the same kind of company.
  1. **Company:** ticker, name, last price, and the pin and remove controls, as today.
  2. **Business:** `businessLine` shortened to the facts after the colon (sales, margin, estimates), max ~110 chars,
     with the full sentence in a title or tooltip. When the card says the reading rests on analysts alone
     (the "filings held steady and analysts …" lead), keep that wording.
  3. **What the price asks:** one sentence, one of four kinds:
     - "Prices in +23%/yr; the business shows +3% to +8%" (growth);
     - "Above anything the model reaches: 5.6× its best case" (priceToMax);
     - "Prices in 20.7% ROE; earns 16.7%" (bank);
     - "No single reading: depends on the cash-flow measure" (otherwise).

     Keep the existing small gap bar where it applies.
  4. **Price, 3 months:** the move and the one word for what drove it, from the drivers' `price_reading`.
     Use ONE vocabulary only, the engine's short tag (`price_reading.short`, e.g. "Some company drop",
     "Macro-driven"). Remove the second wording made by `plainDriverTag`.
- [ ] **At most one flag per row,** the first that applies:
  1. an operating strain ("Receivables rising faster than sales");
  2. the first AI filing note, labelled "AI · from the filing", in one line with the full text on hover;
  3. earnings within 14 days.

  Remove the "Sector inflow", "Crowded positioning" and "Changed: crowding" tags from the Overview.
  Sector and crowding stay in Compare.
- [ ] **Changed this week:** a small dot or link, "Changed this week → Today", when the holding has a company-axis flip
      (fundamentals, expectations or valuation; origin not RULES) in the last 7 days. Never for crowding, flow, macro or price.
- [ ] The page header line becomes "13 companies · 8 business better · 2 mixed · 3 weaker", plus the data date line already shown.
- [ ] Keep the add/open box, pin (core), remove, the currency selector and the Overview/Compare tabs.
      Move the currency selector into the Compare toolbar: it only changes returns.
- [ ] Remove `needsAttention`, `plainDriverTag` and any code or CSS left unused. Check with grep before deleting anything shared.

### 3. Compare: grouped columns
- [ ] Group the existing columns under four headed groups, in this order:
  - **Price:** what the price asks, and P/S vs its own history;
  - **Business:** latest quarter sales;
  - **Expectations:** EPS estimate over 90 days, with revisions;
  - **Market:** the 3-month move, the macro effect, sector vs S&P, and distance from the 200-day average.

  Same numbers, same dots, same sort. Only the order and group headers change.
- [ ] Keep "Two side by side" as it is.

### 4. Checks before done
- [ ] In `frontend/`: `npm run typecheck`, `npm run lint`, `npm run test:today-feed` and `npm run build -- --webpack` pass.
      Plain `npm run build` fails with the symlinked node_modules; that is expected here.
- [ ] Run any existing watchlist or compare test scripts in `frontend/package.json` and keep them passing.
- [ ] Check the page with the real cards, read-only, from `~/chainstox/state/cache/verdicts` on the Oracle server:
  - every holding lands in the right group;
  - no header contradicts its rows;
  - no row has more than one flag;
  - at 375px the page does not scroll sideways.
- [ ] Commit on `feat/watchlist-board`. Do not push, deploy or touch `main`.

## Out of scope
- An owner-written thesis per holding ("my reason to own it") checked against the data. That is a later change.
