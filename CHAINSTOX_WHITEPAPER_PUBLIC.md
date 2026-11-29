# CHAINSTOX: Measuring What the Market Price Assumes

**A Deterministic, Self-Auditing Architecture for Macro-to-Micro Equity Research**

---

## Executive Summary

Conventional equity research tools and modern financial AI assistants suffer from four structural defects. They compress incompatible time horizons—one-month market flows, six-month earnings revisions, and five-year cash-flow valuations—into a single black-box score. They publish forward discounted cash flow (DCF) price targets whose terminal values swing by 25% to 45% under minor input changes, disguising subjective guesses as cent-level precision. They repeat plausible macro stories—such as chasing recent sector winners or treating high volatility as bearish—without testing whether those rules ever worked out of sample. Worst of all, many newer tools delegate financial arithmetic and investment commentary to probabilistic large language models (LLMs), introducing unverified math, silent hallucinations, and irreproducible conclusions.

**CHAINSTOX** takes the opposite approach. Instead of guessing what a stock will trade at, the system treats valuation as an expectations-inversion problem: given today's share price and observable cash-flow economics, **what multi-year growth rate is the market already pricing in, and does the business actually support it?** Every number, regression, and verdict is computed deterministically by fixed, versioned rules. Every macro and sector signal must survive out-of-sample falsification or be automatically pruned. And where language models are used to read SEC filings and summarize findings, they operate strictly as a read-only translation layer behind a six-gate deterministic verification wall—never computing math and never altering a single analytical reading.

---

## 1. Four Structural Flaws in Modern Equity Research & AI Finance

When an analyst or individual investor asks the two central questions of equity research—*what growth is embedded in a company's current share price?* and *how much of its recent move reflects real business fundamentals versus market noise?*—existing platforms fail in four predictable ways:

1. **Horizon Compression and Double-Counting**
   One-month sector crowding, six-month analyst estimate revisions, and five-year intrinsic value answer completely different questions. Summing momentum, valuation multiples, and macro readings into a composite "78/100 Buy" score conflates tactical positioning with long-term capital allocation and counts a single price rally multiple times.

2. **Target-Price Theater**
   In a standard five-year DCF, terminal value routinely accounts for 60% to 80% of total enterprise value. Shifting perpetual growth by half a percentage point or the discount rate by one percentage point can move fair value by 25% to 45%. Presenting a single point target (such as "$142.30") dresses fragile terminal assumptions in false precision.

3. **Unfalsified Macro Storytelling**
   Financial commentary is filled with intuitive claims—*back the strongest sectors from the last six months*, *tight liquidity causes bigger market swings next month*, *high volatility is bearish*—that collapse under historical replay. Without an automated empirical gate, disproven priors permanently distort research conclusions.

4. **Unconstrained Financial LLMs**
   Autoregressive language models do not obey accounting conservation laws. Letting an LLM compute growth spreads, compare capital expenditures directly against free cash flow that is already net of capital spending, or invent directional ratings breaks auditability, repeatability, and regulatory compliance.

---

## 2. Five First-Principles Invariants

CHAINSTOX is governed by five non-negotiable engineering rules across every calculation and screen:

- **Principle 1 — Reverse Expectations Over Point Forecasts:** Rather than predicting a future share price, fix observable cost-of-capital and margin anchors and invert today's market price into an implied five-year sales growth hurdle—then compare that hurdle directly against historical execution and analyst consensus.
- **Principle 2 — Six Horizon-Separated Axes, Never Summed:** Research outputs are partitioned into **Tactical (1–3 months):** Sector Flow and Crowding; **Cyclical (6–12 months):** Macro Exposure, Analyst Estimates, and Fundamentals; and **Structural (3–5 years):** Valuation. No composite score exists anywhere in the system.
- **Principle 3 — Dual-Route Accounting & Fail-Closed Discipline:** Baseline free cash flow to the firm (FCFF) is derived independently from both the Income Statement and the Cash-Flow Statement. If inputs are missing or accounting bases diverge materially, missing data is never coerced to zero—the system either computes both bases transparently or withholds the reading.
- **Principle 4 — Empirical Self-Pruning:** Every macro, sector, and timing hypothesis is tested out of sample. Signals that fail statistical significance or flip sign are automatically stripped from active readings and labeled honestly.
- **Principle 5 — Deterministic Computation, Sandboxed AI:** 100% of arithmetic, regressions, and verdict labels are executed by deterministic rules. Language models only extract filing caveats and translate verified card data into plain language behind automated verbatim and numeric checks.

---

## 3. System Architecture at a Glance

CHAINSTOX is organized as a five-layer pipeline flowing from raw regulatory and market feeds down to a calm, decision-first research interface. Importantly, macro conditions flow downward as **context and measured statistical exposure**, never as fabricated causal claims.

```mermaid
flowchart TD
    L1["1. Public Filings and Market Feeds\nSEC 10-K / 10-Q / 20-F · Market Quotes and Consensus\nFRED Macro and Inflation · Cross-Border Policy Feeds"]
    L2["2. Deterministic Analytical Engines\nGlobal Macro and 27-Metric Inflation · Equal-Weight Return Attribution\nDual-Route DCF and Reverse DCF · Bank ROE and ADR FX Bridges"]
    L3["3. Empirical Self-Pruning and Governance\nOut-of-Sample Signal Scorecard · 20-Year Walk-Forward Gate\nAppend-Only Live Track Record"]
    L4["4. Six-Axis Judgment and Visual Grammar\nGap Bars · Price-vs-Business Triage · Economic Chains\nPlain / Pro Dual Register · Institutional PDF Notes"]
    L5["5. Six-Gate Verified AI Layer\nVerbatim SEC Quote Match · Numeric Grounding\nAnti-Mental-Arithmetic and Accounting Sanity Checks"]

    L1 --> L2
    L2 --> L3
    L3 --> L4
    L2 --> L5
    L5 -. "Read-only filing notes\n(zero impact on readings)" .-> L4
```

**Figure 1:** *CHAINSTOX end-to-end architecture. All numbers and verdicts originate in deterministic engines and empirical gates (Layers 2–3); the AI layer (Layer 5) is strictly read-only.*

---

## 4. Four Core Mechanisms in Practice

### 4.1 Reverse Expectations & The Gap Bar (Valuation Without Target-Price Theater)

Standard valuation models ask, *"What is this stock worth?"* CHAINSTOX asks, **"What does today's price assume, and how does that compare to what the business has shown?"**

- **How the hurdle is solved:** The engine computes a live cost of capital from Treasury yields, a self-calculated two-year weekly equity beta against the S&P 500, embedded debt cost (with explicit recognition of operating-lease-only balance sheets), and a fixed 4.5% equity risk premium. For profitable, cash-generative companies, it projects revenue growth fading smoothly toward a 2.5% long-run terminal rate—blending five-year and ten-year horizons smoothly for high-growth non-cyclicals while strictly capping cyclical companies at historical cycle averages so boom peaks are never extrapolated. An 80-step bisection solver then finds the exact Year-1 and five-year compound revenue growth rate that makes intrinsic value equal today's market price.
- **Fair comparison via identical decay:** Because a fast-growing company's two-year analyst consensus or three-year historical growth cannot last forever, CHAINSTOX fades both benchmarks toward 2.5% over five years using the exact same decay geometry before comparing them against market-implied growth.
- **Dual-route accounting reconciliation:** Historical FCFF is calculated independently via both Operating Profit (NOPAT) and Operating Cash Flow (CFO), paired with a strict anti-double-counting rule linking stock-based compensation to share dilution. When the two accounting routes disagree beyond tolerance, the system runs the entire valuation twice and reports *"Depends on which cash-flow measure"* rather than silently picking one.
- **Specialized routing for non-standard businesses (live examples):**
  - **Operating-lease software & valuation ceilings (PLTR):** Palantir's reported `$229M` debt consists entirely of operating lease obligations with zero interest-bearing borrowings. CHAINSTOX verifies this directly in SEC filings to avoid artificial interest add-backs. When the share price exceeds even a 50% Year-1 growth ceiling, the solver refuses to fabricate an impossible target and reports the gap transparently as **`4.9×` the model's ceiling case**.
  - **Banks (JPM):** Financial institutions treat debt as raw inventory, making industrial FCFF meaningless. CHAINSTOX routes banks to a Justified Price-to-Book model that solves directly for **market-implied return on equity (ROE)**: at `2.46×` book value, JPMorgan's price implies **`20.2%` sustainable ROE** against **`16.7%` actually earned**.
  - **Cross-currency foreign ADRs (TSM):** For companies trading in US dollars per depository share while reporting financials in local currency (New Taiwan Dollars across ordinary shares), CHAINSTOX translates market capitalization into reporting currency at live spot FX before running the cash-flow model, preventing unit-mismatch errors.

---

### 4.2 Two-Stage Equal-Weight Return Attribution (Separating Company Moves From Noise)

When a semiconductor leader drops 30%, naive attribution blames "tech" or "macro." Two statistical traps cause this error: first, market indexes like the S&P 500 already absorb macro shocks, stealing explanatory power from interest rates or the dollar; second, mega-caps make up over 20% of cap-weighted sector ETFs, meaning NVDA ends up "explaining away" its own move.

CHAINSTOX solves both problems in two stages over a strict 104-week pre-window (zero look-ahead):

1. **Stage 1 — Orthogonalize benchmarks:** Strip confirmed macro factors out of both the S&P 500 and an **equal-weight** sector peer benchmark so market and sector residuals represent pure equity and industry moves.
2. **Stage 2 — Four-way stock decomposition:** Regress the stock's weekly returns against macro factors, macro-cleaned market residuals, and macro-cleaned equal-weight sector residuals. Contributions are scaled cleanly so simple percentage breakdowns over 1-month and 3-month windows sum exactly to the stock's actual return, complemented by a live post-Friday daily bridge for intra-week moves and a statistical significance test (*z*-score) on the company-specific residual.

> **Live Case — NVIDIA (NVDA):**
>
> In its latest quarterly read, NVIDIA posted `+106%` year-over-year sales growth, a `66%` operating margin (`+5.4 pts`), and `7` upward versus `0` downward analyst revisions in 30 days. Yet over three months, the share price fell **`−41.5%`**.
>
> Two-stage attribution isolated **`−24.2%`** as a statistically significant **company-specific drop**—not explained by the broader market (`−10.2%`), equal-weight chip peers (`−1.1%`), or macro headwinds (`−5.9%`, led by the semiconductor cycle)—followed by a **`+18.9%`** post-window rebound after November 20. Meanwhile, Reverse DCF showed the market price assumed `+35.6%/yr` five-year growth, roughly matching faded analyst and historical growth (`+40% to +47%`), while automated SEC XBRL checks flagged receivables growing faster than sales (`+127%` vs `+106%`) and supply commitments doubling from `$119B` to `$279B`.
>
> **Bottom line:** *Business accelerating, price down sharply on company-specific sentiment/flows, expectations roughly matched.*

---

### 4.3 Empirical Self-Pruning & Epistemic Honesty (What Failed Our Own Tests)

Most financial platforms quietly bury indicators that fail in backtests. CHAINSTOX treats out-of-sample failure as a first-class product feature:

| Signal / Strategy Tested | Test Scope & Sample | Empirical Result | Automated System Action |
|---|---|---|---|
| **Macro-analog market timing (3M)** | Walk-forward since 2005 (`242` periods) | `71.1%` hit rate vs `73.6%` "always say up" baseline | **Failed — Suppressed** |
| **Macro-analog top-3 sector picks** | Walk-forward since 2005 (`81` periods) | `50.4%` beat share (`t = 0.45`) | **Failed — Suppressed** |
| **Sector momentum chasing (1M–6M)** | 6 horizon variants (`105–317` periods) | All 6 failed; 1M-held-3M inverted (`44.8%`, `t = −2.46`) | **Failed — Suppressed** |
| **34-ETF cross-sectional flow signals** | 34 sector & theme ETFs | 1M strength passed (`IC = +0.086`, `t = 2.32`); 3M/6M strength & 50D/200D breadth carried no standalone signal (`\|t\| < 1.0`) | **Automatically Pruned From Flow Axis** |
| **Volatility (VIX) as a bearish signal** | 3-year time-series scorecard | High VIX preceded *higher*, not lower, next-month S&P 500 returns (`r = +0.44`, `t = +2.78`) | **Demoted From Headwind to Context Only** |

In addition, every daily company verdict is recorded in an **append-only live ledger** tagged with its rule version. A `±3pp` hysteresis buffer prevents noisy day-to-day label flipping near thresholds, and rule updates are isolated from genuine company changes so users never receive false alerts. Crucially, CHAINSTOX enforces a **zero-backfill track record**: spells mature strictly forward at 1, 3, 6, and 12 months against the S&P 500 and remain labeled `Collecting` until at least 20 independent spells across 10 companies have run their full course.

---

### 4.4 The Six-Gate Deterministic AI Wall (Zero-Hallucination Financial Translation)

Accounting rules miss context buried in footnotes, while unconstrained AI invents numbers. CHAINSTOX resolves this tension by putting every LLM output—whether extracting KPIs from 10-K/10-Q filings or writing plain-English research notes—behind **six deterministic verification gates**:

1. **Strict Schema & Length Gate:** Outputs must parse cleanly into constrained JSON fields.
2. **Verbatim Quote Gate:** Every cited management statement must match a continuous, whitespace-normalized substring of at least 20 characters in the official SEC filing.
3. **Numeric Grounding Gate:** Every number emitted in prose must match an approved figure on the deterministic judgment card or inside a verified filing quote (within display rounding).
4. **Anti-Mental-Arithmetic Gate:** Automated checks compute pairwise differences, sums, and ratios across numbers appearing in the same sentence; any spread or percentage calculated "in the model's head" without existing in verified inputs is rejected.
5. **Accounting Sanity Gate:** Blocks common LLM accounting blunders—such as claiming capital expenditures "exceed" free cash flow when free cash flow is already net of capital spending.
6. **Formatting Hygiene Gate:** Rejects unformatted raw decimals or technical artifacts.

Any output failing a gate gets one retry with the exact violation; if it fails again, the system discards it cleanly and falls back to deterministic, rule-built prose.

> **Live Production Case — Meta Platforms (META):**
>
> Deterministic rules flagged META's 20-percentage-point operating margin drop as deteriorating fundamentals. Behind the verification wall, the filing reviewer surfaced four verbatim-backed caveats from META's 10-Q that headline metrics missed: a one-time **`$9.89B`** multistate legal charge explaining most of the margin drop, **`$5.3B`** in unrecorded contingent legal amounts, **`$355.73B`** in uncommenced data-center lease obligations, and **`$454.52B`** in non-cancelable commitments.
>
> On that very same production run, the verification wall **caught and stripped** an AI note that compared full-year CapEx guidance (`$135–145B`) against negative quarterly free cash flow (an accounting error), and forced a retry when a draft narrative invented an unverified percentage-point spread.

---

## 5. From Analytical Engine to 30-Second Human Clarity

A research engine is only useful if a human can grasp the core tension in seconds rather than hunting through spreadsheets:

- **Today (Exception Triage):** Instead of repeating an entire watchlist, the opening view surfaces only what changed under the same rules, where price and business disagree, and upcoming 21-day catalysts paired with explicit falsification conditions.
- **The Gap Bar & Gap Ladder:** A single visual grammar shared across the platform plots **what the price assumes** alongside **what the business shows** on one horizontal track—allowing a reader to scan an entire portfolio's expectations gap in half a second without ever inventing a composite score.
- **Plain / Pro Dual Register:** Everyday investors see plain-English diagnoses by default (*"The few big winners are falling; the rest of the market is holding up"*), while institutional users toggle **Pro view** for Treasury yield curves, CFTC leveraged-fund positioning, 27-metric inflation pipelines, and full provenance chains.
- **Single-Source Institutional PDF Notes:** Every company workspace exports directly into a sell-side-style A4 research note generated from the exact same verified tables shown on screen.

---

## 6. Methodological Boundaries & Research Scope

Transparency requires stating clearly what CHAINSTOX does **not** claim to solve:

1. **Valuation Model Assumptions:** Fixing a 4.5% equity risk premium preserves cross-period consistency, though fair values sit systematically below market prices when market-implied risk premia compress. One-dimensional Reverse DCF solves for top-line revenue growth while holding target margins and discount rates constant, and linear fade trajectories do not model step-function pharmaceutical patent cliffs or explicit maintenance-versus-growth capital expenditure splits.
2. **Asset-Class and Filing Coverage:** REITs, insurers, and pre-profit companies are intentionally withheld from industrial cash-flow DCFs rather than forced through inappropriate formulas. Non-GAAP operating KPIs (such as SaaS net revenue retention or semiconductor fab utilization) are not standardized in XBRL and remain `Unknown` unless backed by verified documentary sources.
3. **Statistical Horizon & Cold-Start Discipline:** Three-year core macro history contains a limited number of independent tail-risk regimes, and the live forward track record strictly refuses historical backfill—maturing only as calendar time elapses.
4. **Data-Feed Modularity:** The public preview operates on audited public sources (SEC EDGAR, FRED, Yahoo Finance, CFTC) across a curated benchmark universe. The deterministic rules engine, verification wall, and visual grammar are architected to connect directly to commercial institutional data feeds (FactSet, S&P Capital IQ, Bloomberg) for full-universe production deployment.

---

## Conclusion

CHAINSTOX replaces target-price theater, black-box ratings, and unconstrained AI commentary with an auditable financial state machine. Dual-route cash-flow reconciliation sanitizes noisy filings; Reverse DCF and the Gap Bar reframe valuation into an objective measurement of market expectations; two-stage equal-weight attribution separates genuine company moves from market beta; empirical gates prune disproven indicators; and six deterministic checks keep language models strictly grounded in verified reality. Every reading is reproducible, traceable to its source, and explicitly falsifiable.

---

*Research Infrastructure Disclaimer: CHAINSTOX is an analytical and educational research system, not an investment advisor. It does not issue price targets, expected returns, or buy/sell recommendations.*
