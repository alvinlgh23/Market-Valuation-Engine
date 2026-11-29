# CHAINSTOX

**Measuring what the market price assumes.** CHAINSTOX is a deterministic, self-auditing equity research system. It follows money from global macro and liquidity down through sectors to single companies. For each company it asks two questions: *what growth is today's share price assuming, and does the business support it?* and *how much of the recent move is the company itself, and how much is the market, the sector or macro?*

Live site: **https://chainstox.alvin-lim.com**

CHAINSTOX is a research and education tool, not an investment adviser. It gives no price targets, no expected returns and no buy or sell calls.

## Design rules

1. **Reverse expectations, not target prices.** The valuation engine solves for the growth rate that today's price implies, then compares it with what the business has shown and what analysts expect.
2. **Six separate axes, never added up.** Each company gets a judgment card with six readings on three horizons:
   - **1–3 months:** sector flow and crowding.
   - **6–12 months:** macro exposure, analyst estimates and fundamentals.
   - **3–5 years:** valuation.

   There is no composite score anywhere in the system.
3. **Two accounting routes, fail closed.** Free cash flow to the firm is computed from both the income statement and the cash-flow statement. When they disagree, both results are shown. Missing data is never treated as zero.
4. **Signals must pass their own tests.** Macro, sector and timing rules are tested out of sample. A rule that fails is removed from the live readings and labelled as failed. Every daily verdict is written to an append-only track record that is never backfilled.
5. **Code does the maths, AI only translates.** Every number, regression and label comes from fixed, versioned rules. Language models only pull caveats out of SEC filings and write plain-language notes. Each output must pass six deterministic checks before it is shown: schema, verbatim quote, numeric grounding, no mental arithmetic, accounting sense and formatting.

The full method is in the whitepapers: [English](CHAINSTOX_WHITEPAPER_EN.md), [中文](CHAINSTOX_WHITEPAPER.md) and a [short public version](CHAINSTOX_WHITEPAPER_PUBLIC.md).

## What it covers

| Area | What it does |
|---|---|
| **Valuation** | Dual-route FCFF; WACC built from Treasury yields, a two-year weekly beta and embedded debt cost; 5Y/10Y blended DCF; reverse DCF solved by 80-step bisection. Banks use justified price-to-book (market-implied ROE). ADRs are converted to their reporting currency at spot FX. Cyclical companies are capped at cycle averages. |
| **Price attribution** | Two-stage regression over a 104-week window. Stage 1 strips macro out of the S&P 500 and an equal-weight sector benchmark. Stage 2 splits the stock's 1M and 3M return into market, sector, macro and company-specific parts, with a significance test on the company part. |
| **Company economics** | Business-model archetypes, growth equation, candidate constraints and evidence from SEC 10-K, 10-Q and 20-F filings, plus quarterly reads and receivables, commitment and dilution checks. |
| **Macro** | World map and country views for the US, Japan, South Korea, Singapore and the Euro Area. Fed path read from fed funds futures, a 27-metric US inflation pressure engine, liquidity, yen carry and the KOSPI semiconductor cycle. Central Bank Compass, the Shadow S$NEER and the KOSPI tracker run as nested engines. |
| **Markets** | 34 sector and theme ETFs ranked within tiers with volatility adjustment. Money flow measured by breadth, volume, persistence and crowding. Also covers the risk regime, the market story and the S&P 500 profit breakdown. |
| **Governance** | Signal scorecard, walk-forward tests, live track record (1/3/6/12-month spells against SPY) and rule-version tagging with hysteresis, so a rule change is never reported as a company change. |

## The site

- **Today:** the market story, what changed, and the holdings worth a look, each with its judgment card.
- **Watchlist:** the owner's companies with drivers, events and alerts.
- **Company and valuation pages:** the judgment card, the gap bar (implied growth against observed growth and consensus), price attribution, filing notes and a what-if valuation. A PDF research note can be exported.
- **Market context:** the macro world map, sectors, the risk regime and the Fed path.

Visitors can open any US-listed company. New companies are built on demand, and visitor limits apply. Only the owner, signed in with the owner key, can change the watchlist or start a refresh.

## Repository layout

```text
engine/        Python research engines (valuation, attribution, macro, sectors, verdicts, daily refresh)
engine/data_sources/  adapters for SEC, FRED, market history, Atlanta Fed and more
frontend/      Next.js 16 + React 18 site; calls the engines through a restricted Python runner
data/          reference data, signal history (data/history/*.csv) and the watchlist
config/        AI model roles (all off until a model is chosen)
deploy/        Docker hosting: Mac mini + Cloudflare Tunnel (deploy/local) and Oracle Cloud
tests/         Python tests
scripts/       helper scripts (Compass data seeding, fixture export)
docs/archive/  older notes kept for reference
Centralbank-Compass/, KOSPI/, NEER/   nested engine repositories
```

## Running it locally

Python 3.10 or newer (3.13 is tested) and Node 22.

```bash
pip install -r requirements-runtime.txt
```

```bash
npm --prefix frontend ci && npm --prefix frontend run dev
```

The site serves cached results first and refreshes from live sources when asked. Set `CHAINSTOX_PYTHON_EXECUTABLE` if the Python with these packages is not `python3`. API keys (Gemini, OpenRouter, Groq, data.go.kr) are optional. They go in a git-ignored `.env` and are never written into config files.

Command line examples:

```bash
python engine/model.py valuation NVDA --json
```

```bash
python engine/company_verdict.py NVDA --json
```

```bash
python engine/market_story.py --json
```

```bash
python engine/model.py sectors
```

```bash
python engine/daily_refresh.py --status
```

Tests:

```bash
python -m pytest
```

## Deployment

The public site runs as a single Docker image (Next.js with the Python engines) on a Mac mini behind Cloudflare Tunnel. Rebuild and restart with:

```bash
deploy/local/run.sh
```

See [deploy/local/LOCAL.md](deploy/local/LOCAL.md). The Oracle Cloud setup is in [deploy/LAUNCH.md](deploy/LAUNCH.md). A weekday refresh runs at 06:00 Singapore time, after the US close.

## Project notes

- [PROGRESS.md](PROGRESS.md): current status and progress log (Chinese).
- [docs/archive/CHAINSTOX_OPUS_HANDOFF.md](docs/archive/CHAINSTOX_OPUS_HANDOFF.md): the change checklist and the reasoning behind each item.
- [CHAINSTOX_AI_MODELS_PLAN.md](CHAINSTOX_AI_MODELS_PLAN.md): how the AI roles are split.
- [CHAINSTOX_VALUATION_METHOD_GOVERNANCE.md](CHAINSTOX_VALUATION_METHOD_GOVERNANCE.md): where each valuation assumption comes from.
- [docs/archive/documentation.md](docs/archive/documentation.md) and [docs/archive/changelog.md](docs/archive/changelog.md): the older full reference and history.
