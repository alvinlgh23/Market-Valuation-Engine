# Track record page (owner-approved 2026-12-01)

## Why

Broker apps have far more information than CHAINSTOX. What they never show is whether their signals were right.
This site's edge is that every signal has to pass its own test, so the record (failures included) should be one
click away, in plain words. The page answers: "Which readings on this site have earned trust, which failed, and
which are still waiting for their first check?"

Rules for the page:
- Show the failures as clearly as the passes.
- Never round a weak result up. Small samples are labelled small.
- Show no result that has not matured: no "so far" returns.
- No composite score across signals.

## What is already stored (read-only; nothing new to compute except item 1)

| Section | File | Key fields |
|---|---|---|
| Live record of card valuation readings, forward only and with no backfill | `data/history/track_record.json` (mounted state; written by `engine/track_record.py`) | `groups.{RICH,MATCHES,CHEAP}`: spells, companies, since, and `horizons.{1m,3m,6m,12m}` {matured, companies, tested, next_check, median_excess?, share_as_expected?}. Also `min_spells`, `min_tickers`, `method` |
| Market and sector signal scorecard (backtest 2023-11 → 2026-09) | `data/signal_validation.json` | `sector.<signal>` and `macro.<signal>`: {horizons {1M,3M}: mean_ic/corr, t_stat, sample_dates/samples, pairs, hit_rate, first, last}, verdict. Also `card_removals` (list), `reversed` (list), `risk_regime_forward_spy.{1M,3M}.<regime>` {mean_forward_return, days, non_overlapping_samples}, `method` |
| Company factor exposures | `data/exposure_validation.json` | `thresholds`; `results.<ticker?>.<factor>` {status, direction, proxy_etf, beta, t_stat, rolling_sign_agreement, weeks, first_week, last_week}. Inspect the real shape first |
| Macro scenarios | `data/scenario_validation.json` | `pass_rule`, `methods`, `conditions`, `condition_rules`. Inspect the real shape first |
| Market factor patterns (e.g. "Fear is high") | `environment.factors.<name>.track_record` in the research system that `loadResearchSystem()` returns | see how `frontend/lib/alerts.mjs` reads `track_record.predictive` and `track(...)` |

## Checklist

### 1. Engine: per-spell list in `engine/track_record.py`
- [ ] Add `"spells"` to the results: one row per spell, holding `{ticker, date, label, group, due: {1m,3m,6m,12m}, excess: {<h>: value or null}}`.
      `excess` is filled only for horizons that have matured (computed the same way as now). Do not add interim or "so far" returns.
- [ ] Keep every existing field exactly as it is, because other code reads them (`for_label`, `today-server.ts`).
- [ ] Add a test to the existing Python tests for track_record (find them under `tests/`). It checks that spells are listed,
      that unmatured horizons have null excess, and that the old fields are unchanged.
      Run it in docker from the worktree root:
      `docker run --rm -v "$PWD":/app -w /app --entrypoint python3 chainstox:latest -m pytest tests -q -k track_record`

### 2. Server loader: `frontend/lib/track-record-server.ts`
- [ ] `loadTrackRecord()` reads the four JSON files above. Each is optional: a missing file gives null for its section, never a crash.
- [ ] Factor patterns come from `loadResearchSystem()`.
- [ ] Resolve paths the same way other server loaders do (`ROOT`, as in `lib/today-server.ts`).
- [ ] Return a typed payload. Put the types in `frontend/lib/track-record-types.ts`.

### 3. Page: `frontend/app/track-record/page.tsx` (server component, `dynamic = "force-dynamic"`) + `frontend/components/track-record/*`
The page starts with a header line in plain words:
"Every signal on this site has to pass a test fixed before we look at the result. Here is each test, including the ones that failed."
Then these sections, in this order:
- [ ] **A. Live record: the valuation reading on company cards.**
  - Three rows, one per group: "Price assumes more than the business has shown" (RICH), "Roughly matches" (MATCHES) and "Assumes less" (CHEAP).
  - Columns: the four horizons. Each cell shows one of two things:
    - Not tested yet: "Not tested yet · X of 20 runs matured · first check <date>".
    - Tested: the median return vs the S&P 500, the share that went the expected way, and n runs / n companies.
  - One line explains what "expected" means for each group (RICH should lag, CHEAP should lead, MATCHES stays within ±5%).
  - Show a countdown to the next check date, e.g. "First 1-month check: Dec 22 (in 21 days)".
  - Expandable list of spells: ticker (linked to `/company/<T>`), first day, reading, due dates, and the result per horizon when matured.
- [ ] **B. Market and sector signals (backtest).**
  - One table per family: sector signals (IC), then macro signals (correlation).
  - Columns: signal name in plain words, verdict, 1M and 3M (IC or corr, t, hit rate, samples), and the period.
  - Verdict chips:
    - INFORMATIVE: passed.
    - WEAK: not enough evidence.
    - NO INFORMATION: removed from cards; list them from `card_removals`.
    - REVERSED: "works backwards"; list them from `reversed`.
  - Sort passed first, then weak, then failed. Every row stays visible.
  - Reuse existing plain-word names for signals if they exist (search `frontend/lib` for the signal keys, e.g. `breadth_200`, `vix_score`). Otherwise write short ones.
- [ ] **C. Market regimes.** Mean S&P 500 return over the next 1M/3M for each regime, with days and non-overlapping samples.
      Any regime with fewer than 5 non-overlapping samples is greyed out and says "too few cases to read".
- [ ] **D. Market factor patterns.** The factor patterns with a `track_record`: which ones are predictive, and what the stored record says.
      Use the same wording `alerts.mjs` uses where possible.
- [ ] **E. Company factor exposures and macro scenarios.** A compact summary from the two validation files:
      how many confirmed, weak or downgraded; the pass rule; and an expandable full table. Read the real shapes before designing this.
- [ ] **F. Method.** A collapsed `<details>` with the `method` texts from the files, verbatim.
- [ ] Every section shows its data date ("as of …" or the backtest period).
- [ ] Every number is formatted the way the site already formats them. Look for helpers in `frontend/lib`.
- [ ] Navigation: add "Track record" to the primary nav in `frontend/components/research/ResearchShell.tsx`, after "Market context".
      Keep the change to that one entry: another branch adds safe-area padding to the shell.
- [ ] Styles go in `frontend/app/globals.css` under a new `trk-` prefix, using existing tokens and the card styles the site already has.
      It must work at 375px: wide tables sit in a horizontal scroller, and the page itself never scrolls sideways.

### 4. Checks before done
- [ ] In `frontend/`: `npm run typecheck`, `npm run lint` and `npm run build -- --webpack` pass. The plain `npm run build` fails with the symlinked node_modules; that is expected here.
- [ ] Check the loader against the real files (read-only): the repo's `data/*.json` and `~/chainstox/state/data/history/track_record.json` on the Oracle server.
- [ ] The Python test above passes.
- [ ] Commit on `feat/track-record-page`. Do not push, deploy or touch `main`.

## Out of scope
- New backtests or changes to any test rule or threshold.
- Linking Today's "First 1-month check" timeline item to this page. That happens after both branches merge.
