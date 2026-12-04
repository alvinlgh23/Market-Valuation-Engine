# Crypto on-chain facts on the Markets page (owner-approved 2026-12-04)

Source idea: the owner's side project `On-chain-analysis/` (Dune pipeline + regime engine). We keep a few of its
measurements, named for what they really measure, and drop the scoring. Do not import or copy that folder
(it stays outside the app, see .dockerignore); read it only for reference.

## Why not reuse its Dune query as is

Its columns are mislabelled (read `On-chain-analysis/sql/btc_classifier_compact_evm_exchange.sql`):

| column            | what it actually is                                                                 |
|-------------------|-------------------------------------------------------------------------------------|
| `sopr`            | daily BTC fees ÷ 30-day average, rescaled to sit near 1 — not SOPR                   |
| `rhodl_ratio`     | average block size ÷ 30-day average, rescaled to sit near 1000 — not RHODL           |
| `miner_puell_multiple` | miner revenue **in BTC** ÷ 365-day average — real Puell is in USD             |
| `exchange_net_flow` | net USD flow into exchanges of **all Ethereum tokens**, divided by BTC price — not bitcoin flows |
| `lth/sth_supply_change_pct` | day-over-day change in the share of *spent* BTC that was ≥ 22,320 blocks (~155 days) old — not supply |

It also `COALESCE`s missing days to 0 (looks like data) and includes today's unfinished UTC day.
CHAINSTOX rule: every line is a true, dated fact under its true name. So we use our own query.

## Our Dune query (owner pastes it into Dune once)

Write `engine/sql/onchain_daily.sql`: one row per **completed** UTC day (`day < CURRENT_DATE`), last 400 days,
raw columns only, no scaling, no COALESCE-to-zero (leave NULL):

- `day`
- `fees_btc` — `SUM(total_fees)` from `bitcoin.blocks`
- `miner_revenue_btc` — `SUM(total_reward)` from `bitcoin.blocks`
- `btc_price_usd` — daily average from `prices.day` (symbol BTC)
- `spent_btc`, `spent_btc_old` — `SUM(value)` from `bitcoin.inputs` (non-coinbase), all and with
  `block_height - spent_block_height >= 22320` (~155 days, the usual long-term-holder line)
- `eth_cex_stable_net_usd` — net inflow (Inflow − Outflow, `amount_usd`) into centralised exchanges on Ethereum for
  stablecoins (USDT, USDC, DAI, FDUSD, PYUSD, USDe — list them in the SQL), from `cex.flows`
- `eth_cex_other_net_usd` — the same for every other token

Keep the SQL readable with a header comment explaining each column. The engine fails loudly (state
`SCHEMA_MISMATCH`) if the result lacks these columns, so the old query can never be read by mistake.

## Facts shown (computed in Python from the rows; each with its date and source)

From Dune (needs `DUNE_API_KEY` and `CHAINSTOX_DUNE_QUERY_ID`):
1. **Miner revenue vs its 1-year average (USD)** — `miner_revenue_btc × btc_price_usd` ÷ its 365-day average.
   This one may be called "Puell multiple". Plain line: "Miners earned 0.8× their 1-year average yesterday."
2. **Fees vs their 30-day average** — `fees_btc` 7-day average ÷ 30-day average. "Network fees are 1.4× their
   30-day average (busier than usual)."
3. **Old coins moving** — 7-day share of spent BTC that was ≥ ~155 days old, `spent_btc_old / spent_btc`.
   "28% of the bitcoin moved this week had been held over ~155 days (high end of its past year)."
4. **Stablecoins into exchanges (Ethereum)** — 7-day sum of `eth_cex_stable_net_usd`. "Net $1.2B of stablecoins
   went into exchanges on Ethereum over 7 days." Label clearly: Ethereum only; not bitcoin; not all exchanges.

Free, no key:
5. **Stablecoin supply** — total USD stablecoin market cap from DefiLlama (`https://stablecoins.llama.fi/stablecoincharts/all`),
   with 30-day change. "Stablecoin supply $X, +2.1% over 30 days."
6. **Bitcoin dominance** — BTC share of total crypto market cap from CoinGecko `/api/v3/global` (current only);
   append one row per day to `data/history/crypto_dominance.csv` so a range builds over time. Until 90 days exist,
   show only the value and its date.

For 1–4 also show where today's value sits within its own past 365 days ("high end / middle / low end of its past
year", from the percentile: ≥ 80 high, ≤ 20 low) — computed from the 400 rows, nothing stored.

## Not in scope (from the side project — dropped on purpose)

`score`, `max_score`, `market_state`, "STRONG BUY"/"BULLISH TREND"/"DISTRIBUTION", conviction, the regime engine,
ontology, confidence scoring, transition probabilities, historical regime matching, scenario sliders, narrative
heatmap, Etherscan gas / Cardano / Solana block freshness, `--demo` data (never shown, ever), the macro-liquidity
layer (Compass already covers macro). No combined crypto score of any kind.

## Engine

- New `engine/onchain.py`:
  - `refresh(now) -> dict`: Dune — run the saved query at most once per UTC day (`POST /api/v1/query/{id}/execute`,
    poll status, max 240 s), else read the latest stored result (`GET /api/v1/query/{id}/results`). Header
    `X-Dune-API-Key`. Free sources fetched each time. Write `.cache/daily/onchain.json` with rows, fetched_at,
    execution id/ended_at, per-source state. A failed source keeps its last good data and says so.
  - `build(cache) -> dict`: the six facts above; pure, no network. Each fact:
    `{id, label, value, unit, as_of, sentence, range_position, source, source_url, state}`; `state` one of
    `OK`, `STALE` (as_of older than 3 days), `NOT_SET_UP` (no key/query id), `FAILED`, `SCHEMA_MISMATCH`.
  - Never print or log the API key.
- `engine/research_system.py`: call `onchain.refresh` inside `refresh_market` like `rotation.refresh_baskets`
  (try/except, never blocks); add `onchain` to the system payload next to rotation via an `isolated_*` style helper
  that reads the cache only.
- `deploy/env.example`: add `DUNE_API_KEY=` and `CHAINSTOX_DUNE_QUERY_ID=` with a comment (paste
  `engine/sql/onchain_daily.sql` into Dune, save, copy the query id).

## Frontend

- In `frontend/components/markets/MarketsOverview.tsx`, after "Themes and assets": a card **"Crypto: on-chain"**
  (`tdy-card` style), one row per fact: label · value · plain sentence · "high end of its past year" chip ·
  date · source link. A row with `NOT_SET_UP` reads "Needs a Dune key — see deploy/env.example"; STALE in amber.
- Small footnote: "Single measurements, not a signal. Bitcoin's own exchange flows are not covered."
- Types in the research-system types file. No new colours.

## Checklist

- [x] `engine/sql/onchain_daily.sql` with header comments.
- [x] `engine/onchain.py` refresh + build; never logs the key; one Dune execution per UTC day at most.
- [x] `tests/test_onchain.py` with fixtures: normal rows, NULL days, schema mismatch, stale, no key,
      DefiLlama/CoinGecko down, dominance history under 90 days, wording has no buy/sell/score/signal words.
      Tests never hit the network.
- [x] Hook into `refresh_market` and the system payload, failure-safe.
- [x] Markets card + types.
- [x] `deploy/env.example` entries.
- [x] `pytest` (new + existing) and `npm run build -- --webpack` green.
- [x] Run the free sources live once (no key needed) and paste the build() excerpt in the report. Do not use any
      Dune key; leave the Dune facts as NOT_SET_UP locally.
