# CHAINSTOX: A Deterministic, Self-Auditing Macro-to-Micro Market Intelligence and Reverse-Expectations Valuation Protocol

**Technical System Specification, Mathematical Algorithms, Runtime Architecture, and Empirical Failure Boundaries**

---

## Abstract

Existing equity research platforms and financial AI systems suffer from four structural defects: (1) compressing incompatible decision horizons—short-term price momentum, macro indicators, and multi-year valuation multiples—into a single black-box composite score (e.g., `78/100 Buy`), double-counting correlated price movements; (2) relying on forward discounted cash flow (DCF) point targets whose terminal values swing wildly under minor discount-rate or perpetual-growth perturbations, disguising subjective input guesses as cent-level output precision; (3) treating untested macro narratives (such as "rising rates mechanically compress tech multiples" or "high VIX predicts negative forward returns") as permanent axioms without out-of-sample falsification; and (4) delegating financial arithmetic and directional judgment to stochastic large language models (LLMs), introducing numeric hallucination and irreproducible reasoning.

This paper introduces **CHAINSTOX**, a strictly deterministic, self-auditing market intelligence and company valuation protocol operating end-to-end from global central-bank liquidity transmission down to single-security unit economics and market-implied expectations. Its core architectural rule is simple: **deterministic code executes all arithmetic and state transitions, out-of-sample statistical tests prune dead signals, the valuation engine solves for the growth rate implied by the current market price rather than guessing a target price, and language models operate strictly behind a cryptographic-style verbatim and numeric verification wall.** We specify the complete data topology, every mathematical and econometric algorithm in production, the hybrid Next.js/Python execution runtime, and an unvarnished audit of structural, accounting, statistical, data-feed, and infrastructure limitations grounded in live production logs.

---

## 1. Problem Statement & First Principles

Conventional financial terminals supply raw data without an auditable reasoning chain, whereas modern "AI equity copilot" wrappers typically layer prompt templates directly over market APIs. When answering the central question of equity research—*what expectations are embedded in a company's current share price, and how much of its recent price move reflects genuine company fundamentals versus macro and sector beta?*—existing systems fail across four dimensions:

1. **Horizon Compression and Collinear Double-Counting**: One-month sector crowding, six-month earnings estimate revisions, and five-year intrinsic cash-flow valuation answer orthogonal questions. Linearly summing price momentum, valuation percentiles, and macro scores conflates tactical positioning with structural capital allocation while counting a single price rally three separate times.
2. **False Precision of Forward DCF Target Prices**: In a standard 5-year DCF, terminal value routinely accounts for $60\% \sim 80\%$ of enterprise value (EV). Shifting perpetual growth $g_\infty$ by $0.5\text{pp}$ or $\text{WACC}$ by $1.0\text{pp}$ routinely alters fair value by $25\% \sim 45\%$. Publishing a single forward point target (e.g., \$142.30) presents arbitrary terminal assumptions as objective measurement.
3. **Unverified Macro Storytelling**: Financial commentary relies heavily on plausible-sounding relationships—such as using 6-month sector momentum to forecast next-quarter winners or using cap-weighted sector ETFs to measure mega-cap alpha—that fail out-of-sample significance tests. Without an automated falsification loop, invalid priors permanently corrupt downstream conclusions.
4. **Stochastic LLM Numeric Corruption**: Autoregressive language models lack accounting conservation laws. Allowing an LLM to compute growth spreads, compare capital expenditures ($\text{CapEx}$) directly against post-CapEx free cash flow ($\text{FCF}$), or alter analytical verdicts destroys auditability and repeatability.

CHAINSTOX enforces five non-negotiable engineering invariants:

- **Principle 1 — Reverse Expectations Over Point Forecasts**: Rather than guessing what a stock *will* trade at, the valuation engine fixes observable cost of capital and steady-state margin anchors, then applies numerical root-finding to invert the current market price into an **implied 5-year revenue CAGR**, comparing that required hurdle against a faded reference band of historical execution and analyst consensus.
- **Principle 2 — Six Horizon-Separated Axes, Never Summed**: Analytical output is partitioned across Tactical (1–3M: `flow`, `crowding`), Cyclical (6–12M: `macro`, `expectations`, `fundamentals`), and Structural (3–5Y: `valuation`) axes. No composite score exists anywhere in the schema.
- **Principle 3 — Dual-Route Reconciliation and Fail-Closed Gates**: Core cash-flow figures ($\text{FCFF}$) are derived independently from both the income statement (NOPAT route) and cash-flow statement (CFO route). Missing inputs, currency/share-unit mismatches, or monotonicity violations immediately halt publication (`FAILED` / `WITHHELD`); missing values are never silently coerced to zero.
- **Principle 4 — Empirical Self-Pruning**: Every technical, macro, and analog signal is subjected to out-of-sample Spearman Rank IC and non-overlapping $t$-tests. Signals showing zero predictive power or inverted signs are automatically removed or demoted to non-voting context by production code.
- **Principle 5 — Deterministic Computation, Sandboxed Language**: $100\%$ of arithmetic, regressions, and verdict labels are computed deterministically in Python. LLMs are confined to a read-only translation layer where every emitted number and filing quotation must pass six deterministic verification checks or fall back immediately to rule-built prose.

---

## 2. System Architecture & Data Topology

CHAINSTOX is structured as a **six-layer deterministic computation pipeline paired with a hybrid Next.js/Python runtime**. Heterogeneous regulatory, macro, and market feeds are ingested at Layer 0, processed through specialist econometric sub-engines, company economics ontologies, dual-route valuation solvers, and two-stage orthogonalized return attribution, synthesized into a 6-axis judgment card in [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py), and served via [research_system.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/research_system.py) and the Next.js subprocess bridge [python-runtime.ts](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/frontend/lib/python-runtime.ts).

```mermaid
flowchart TD
    subgraph L0["Layer 0: Multi-Source Data Ingestion"]
        D1["SEC EDGAR XBRL API (10-K / 10-Q / 20-F)"]
        D2["Yahoo Finance Quotes, Charts & Consensus"]
        D3["FRED / Atlanta Fed / Zillow Macro Series"]
        D4["CFTC COT / BoJ / KRX Cross-Market Feeds"]
        D5["Verified Operational Series (operational_series.json)"]
    end

    subgraph L1["Layer 1: Specialist Macro, Liquidity & Cross-Border Engines"]
        M1["Core Market Scores & Vol-Adjusted Sector Tiers (Valuation_model.py)"]
        M2["Global Central Bank Compass & Liquidity (Centralbank-Compass)"]
        M3["US 27-Metric Inflation Pipeline (inflation_pressure.py)"]
        M4["KOSPI Wavelet-Granger-GARCH Monitor (KOSPI_Backend_v2.py)"]
        M5["MAS Shadow S$NEER SLSQP Engine (NEER)"]
        M6["Risk Regime v2 & Sector Crowding (risk_regime.py / sector_flow.py)"]
        M7["S&P 500 Earnings Breadth & FedWatch Pricing (market_earnings.py / market_story.py)"]
    end

    subgraph L2["Layer 2: Unified Environment & Orthogonalized Attribution"]
        E1["11-Factor Percentile Environment & Yen Carry Switch (environment.py)"]
        E2["16-Archetype Empirical Exposure Gate (exposure_map.py)"]
        E3["Two-Stage Orthogonalized OLS Price Attribution (price_attribution.py)"]
    end

    subgraph L3["Layer 3: Company Economics Ontology & Epistemic Contracts"]
        C1["16-Archetype Classifier & Incremental Margins (company_economics.py)"]
        C2["Phase 7 Epistemic Sufficiency State Machine (evidence_contracts.py)"]
        C3["Phase 8 Comparability & Shapley Revenue Bridge (operational_research.py)"]
        C4["SEC XBRL Operating Signals & Quarterly Reader (operating_metrics.py / quarterly_read.py)"]
    end

    subgraph L4["Layer 4: Intrinsic Valuation & Reverse-Expectations Solver"]
        V1["Security Classification & Hygiene Gates (intrinsic_valuation.py)"]
        V2["Dual-Route NOPAT vs CFO FCFF Reconciliation & Two-Base Fallback"]
        V3["Derived Weekly OLS Beta & Bounded WACC (market_inputs.py)"]
        V4["5-Year Linear Fade & 10-Year Phased High-Growth DCF (growth_inputs.py)"]
        V5["80-Step Bisection Reverse DCF, Bank Implied ROE & ADR FX Bridge"]
    end

    subgraph L5["Layer 5: 6-Axis Judgment Synthesis & Self-Falsification Loop"]
        S1["Signal IC Pruner & Walk-Forward Scenario Gate (signal_validation / scenario_validation)"]
        S2["6-Axis Judgment Card & 3pp Hysteresis Filter (company_verdict.py)"]
        S3["Append-Only SignalStore & Spell-Deduplicated Track Record (track_record.py)"]
    end

    subgraph L6["Layer 6: Deterministic AI Verification & Hybrid Runtime"]
        R1["6-Gate Anti-Hallucination LLM Gateway (llm_gateway.py / ai_checks.py)"]
        R2["Autonomous Daily Refresh Daemon (daily_refresh.py)"]
        R3["Next.js 3-Tier SWR Subprocess Bridge & PDF Renderer (python-runtime.ts)"]
    end

    D1 & D2 --> C1 & C4 & V1
    D5 --> C3
    D2 & D3 & D4 --> M1 & M2 & M3 & M4 & M5 & M6 & M7
    M1 & M2 & M3 & M6 & M7 --> E1
    E1 --> E2 --> E3
    C1 --> E2
    C1 & C2 & C3 & C4 --> S2
    V1 --> V2 --> V3 --> V4 --> V5 --> S2
    E3 & S1 --> S2
    S2 --> S3 & R1
    R1 & R2 --> R3
```

---

## 3. Single-Company Valuation Engine: Mathematical Specification from Raw Filings to Reverse DCF

Single-company valuation is executed by [intrinsic_valuation.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/intrinsic_valuation.py) in coordination with [market_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_inputs.py), [growth_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/growth_inputs.py), [security_units.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/security_units.py), and [valuation_what_if.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/valuation_what_if.py). Below is the exact sequence of gates, reconciliations, and equations executed for every ticker.

### 3.1 Security Classification and Valuation Routing (`classify_security`)

Industrial free-cash-flow-to-firm (FCFF) models are invalid for balance-sheet intermediaries (where debt is raw inventory rather than financing) and loss-making startups. `classify_security()` routes every ticker through a deterministic decision tree:

1. **Non-Operating Vehicles**: Tickers with `quoteType` in `{"ETF", "MUTUALFUND", "FUND"}` route to `ETF_OR_FUND`; blank-check or shell entities route to `SPAC_OR_SHELL`.
2. **Real Estate Investment Trusts**: Industry or name matching `REIT` routes to `REIT` (gated out of industrial DCF; requires NAV/AFFO).
3. **Financial Institutions and the Payment-Network Carve-Out**: Banks, insurers, capital markets, and credit services default to `FINANCIAL_INSTITUTION` and route to the **Bank Justified P/B Implied ROE Engine** (Section 3.8). However, asset-light payment rails such as Visa and Mastercard are classified under `"Credit Services"` by standard data vendors. `is_payment_network()` explicitly carves them back into industrial DCF if and only if the business summary contains `"transaction processing"`, `"payments technology company"`, or `"payment network"` while excluding balance-sheet lending markers (`"deposits"`, `"loan portfolio"`, `"net interest income"`, `"bank holding"`, `"national association"`).
4. **Pre-Profit Gate**: Operating companies with `operatingMargins < 0` or `freeCashflow < 0` route to `PRE_PROFIT_COMPANY` (industrial DCF withheld).
5. **Operating DCF Archetypes**: Profitable, cash-generative operating businesses map to one of three parameter regimes:
   - `CYCLICAL_COMPANY`: Ticker `MU` or industries matching `("memory", "steel", "copper", "aluminum", "oil & gas", "commodity", "mining", "semiconductor equipment")`.
   - `GROWTH_SOFTWARE_COMPANY`: Sector/industry matching `"software"`, gross margin $\ge 45\%$ (or unreported), observed revenue growth $\ge 15\%$, $\text{FCF} > 0$, and operating margin $< 30\%$.
   - `MATURE_OPERATING_COMPANY`: All remaining cash-generative operating companies.

### 3.2 Data Hygiene, Dual SEC XBRL Failover, and Derived Market Inputs

Commercial market feeds frequently emit incomplete stub columns right after a fiscal year ends (before the 10-K is filed) and routinely omit stock-based compensation (SBC) or interest expense. Five hygiene algorithms clean raw inputs prior to valuation:

1. **Synchronized Unfiled-Column Stripping (`drop_unfiled_periods`)**: Any annual column lacking a finite number in `Total Revenue` or `Operating Cash Flow` is stripped simultaneously across the income statement, balance sheet, and cash-flow statement so index `[0]` always represents a complete, filed fiscal year. Row extraction (`_row`) strictly forbids compacting older periods into `[0]` when the latest year is `NaN`.
2. **Targeted SEC XBRL Patching and Full SEC Failover (`_sec_fallback` & [sec_company.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data_sources/sec_company.py))**:
   - On the primary path (Yahoo + SEC patch), missing `sbc` or `interest_expense` (common on `CAT`, `WMT`, `CRM`) triggers a direct lookup into SEC EDGAR `companyfacts` for matching `10-K` `us-gaap` tags spanning `[350, 380]` days. Unfiled values remain `None`, never coerced to `0`.
   - When Yahoo rate-limits or `CHAINSTOX_COMPANY_PROVIDER=sec` is set, `FailoverStructuredCompanyProvider` ([company_research.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_research.py)) fails over to the native SEC XBRL engine [sec_company.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data_sources/sec_company.py). It detects `us-gaap` (`10-K`) vs `ifrs-full` (`20-F`), selects the highest-priority single concept reaching the latest fiscal year-end (never splicing disparate tags across years), enforces `330..380`-day flow durations, wipes stale share tags whose dates lag latest revenue, extracts `StatementBusinessSegmentsAxis` segment breakdowns, and caches primary 10-K/20-F HTML blobs immutably by SHA-256 ([sec_filings.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data_sources/sec_filings.py)).
3. **Operating-Lease-Only Debt Recognition (`lease_only_debt`)**: Debt-free software companies (e.g., `PLTR`) often show positive `Total Debt` solely from ASC 842 `OperatingLeaseLiability` with no `Interest Expense` line. Rather than failing closed for missing interest or blindly assuming zero, `lease_only_debt()` inspects SEC XBRL: if $|\text{OperatingLeaseLiability} - \text{TotalDebt}| \le 0.01 \cdot \text{TotalDebt}$ and all 14 `INTEREST_BEARING_DEBT` concepts are zero or absent, after-tax interest add-back is explicitly set to $0.0$ because operating lease cost is already expensed inside EBIT.
4. **SEC Discrete-Quarter TTM Revenue Growth ([growth_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/growth_inputs.py))**: Single-quarter YoY growth is distorted by seasonality. The system pulls discrete `80..120`-day quarters from `10-Q`/`10-K` filings and derives unfiled standalone fourth quarters by subtracting Q1–Q3 from `[330, 380]`-day full-year revenue:
   $$Q_4 = \text{Rev}_{\text{FY}} - (Q_1 + Q_2 + Q_3)$$
   Given 8 consecutive quarters with the latest quarter aged $\le 200$ days, trailing-twelve-month YoY revenue growth is:
   $$g_{\text{TTM}} = \frac{\sum_{i=1}^{4} Q_i}{\sum_{i=5}^{8} Q_i} - 1$$
   Foreign 20-F filers lacking quarterly US-GAAP facts fall back cleanly to latest annual fiscal growth with explicit basis disclosure.
5. **Self-Computed 2-Year Weekly OLS Beta ([market_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_inputs.py))**: Rather than trusting opaque vendor betas, the system aligns 2 years of weekly (`YYYY-Www` ISO week) close returns between the stock and `SPY` (requiring $\ge 52$ overlapping weeks), computes the OLS slope, and clamps to economically sensible bounds (falling back to $1.0$ if history is insufficient):
   $$\beta_{\text{raw}} = \frac{\text{Cov}(r_{s,w}, r_{m,w})}{\text{Var}(r_{m,w})}, \quad \beta = \text{clamp}(\beta_{\text{raw}}, 0.25, 3.0)$$

### 3.3 Dual-Route Historical FCFF Reconciliation and Two-Base Protocol

CHAINSTOX derives baseline historical free cash flow to the firm ($\text{FCFF}_0$) via two independent accounting paths—an **Income-Statement (NOPAT) Route** and a **Cash-Flow-Statement (CFO) Route**—requiring all 10 constituent accounting fields to be finite numbers.

Effective tax rate $\tau$ is bounded to $[0, 35\%]$ when pretax income is positive (else statutory fallback $21\%$), and cash-flow working capital is sign-inverted to balance-sheet convention $\Delta\text{WC} = -\text{CF}_{\text{WorkingCapital}}$:

$$\tau = \begin{cases} \text{clamp}\left(\dfrac{\text{TaxProvision}}{\text{PretaxIncome}},\, 0,\, 0.35\right), & \text{PretaxIncome} > 0 \\ 0.21, & \text{PretaxIncome} \le 0 \end{cases}$$

- **Route 1 (NOPAT Route)**:
  $$\text{FCFF}_{\text{NOPAT, pre-SBC}} = \text{EBIT}(1 - \tau) + \text{D\&A} - \text{CapEx} - \Delta\text{WC} + (\text{DeferredTax} + \text{OtherNonCash})$$
  *Note: `Operating Gains Losses` are explicitly excluded so non-operating asset-sale or mark-to-market reversals below EBIT are not double-counted.*

- **Route 2 (CFO Route)**:
  $$\text{FCFF}_{\text{CFO, acct}} = \text{OCF} - \text{CapEx} + |\text{InterestExpense}|(1 - \tau)$$

Two mutually exclusive **Stock-Based Compensation (SBC) policies** are supported, locked by an anti-double-counting invariant linking cash-flow deduction to forecast share dilution:

| SBC Policy | NOPAT Route $\text{FCFF}_{\text{NOPAT}}$ | CFO Route $\text{FCFF}_{\text{CFO}}$ | Forecast Annual Share Dilution $d$ |
| :--- | :--- | :--- | :--- |
| `accounting-fcff` (default) | $\text{FCFF}_{\text{NOPAT, pre-SBC}} + \text{SBC}$ | $\text{FCFF}_{\text{CFO, acct}}$ | `0.5%/yr` growth software; `0.1%/yr` others |
| `owner-earnings` | $\text{FCFF}_{\text{NOPAT, pre-SBC}}$ (SBC expensed) | $\text{FCFF}_{\text{CFO, acct}} - \text{SBC}$ | **Forced to `0.0%/yr`** (prevents double penalty) |

The **Reconciliation Tolerance Gate** requires the two routes to agree within the greater of $5\%$ of the larger FCFF figure or $1\%$ of latest revenue:

$$|\text{FCFF}_{\text{NOPAT}} - \text{FCFF}_{\text{CFO}}| \le \max\Big(0.05 \cdot \max(|\text{FCFF}_{\text{NOPAT}}|, |\text{FCFF}_{\text{CFO}}|),\; 0.01 \cdot |\text{Rev}_0|\Big)$$

- **Two-Base Fallback (`_two_base_report`)**: When all 10 inputs are present and both routes yield positive cash flow but diverge beyond tolerance, CHAINSTOX neither discards the company nor averages conflicting accounting definitions. Instead, it runs the **entire DCF and Reverse DCF engine twice**—once on the `nopat` base and once on the `cfo` base—downgrading status to `PROVISIONAL` (`CASH_FLOW_MEASURES_DIFFER`). Downstream, [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py) publishes a directional valuation reading **only if both bases independently produce the exact same verdict**; otherwise it outputs `"Depends on which cash-flow measure"`.
- If any required input is missing or either FCFF base is $\le 0$, valuation fails closed (`FAILED_FCFF_RECONCILIATION`).

### 3.4 Cost of Capital (WACC) Construction

Weighted average cost of capital combines live Treasury yields, derived beta, embedded debt cost, and market-value capital weights:

1. **Risk-Free Rate $R_f$**: Latest 5-day close of 10-year US Treasury yield index `^TNX` divided by 100 (fallback $4.3\%$).
2. **Equity Risk Premium ($\text{ERP}$) and Cost of Equity $K_e$**: Primary valuation uses a fixed policy $\text{ERP}_{\text{policy}} = 4.5\%$, giving $K_e = R_f + 0.045\beta$. Simultaneously, live market-implied ERP ($\text{ERP}_{\text{mkt}} = \frac{1}{\text{PE}_{\text{SPY, fwd}}} - R_f$) and a $-1\text{pp}$ ERP sensitivity case are computed for context.
3. **After-Tax Cost of Debt $K_d$**: Pre-tax debt cost is bounded to $[2.5\%, 12.0\%]$ (fallback $5.5\%$):
   $$K_{d,\text{pre}} = \text{clamp}\left(\frac{|\text{InterestExpense}|}{\text{TotalDebt}},\, 0.025,\, 0.12\right), \quad K_d = K_{d,\text{pre}}(1 - \tau)$$
4. **Capital Weights and Clamped WACC**: With market capitalization $E$ and debt $D = \max(0, \text{TotalDebt})$, weights are $w_d = \frac{D}{D + E}$ and $w_e = 1 - w_d$. Base WACC is clamped to $[6.5\%, 15.0\%]$ (Bear/Bull scenarios clamped to $[5.5\%, 18.0\%]$):
   $$\text{WACC}_{\text{base}} = \text{clamp}(w_e K_e + w_d K_d,\; 0.065,\; 0.150)$$

### 3.5 Archetype Anchors, 5-Year Linear-Fade DCF, and Company-History Volatility Spreads

Base-case Year-1 growth $g_1$, Year-5 target FCFF margin $m_5$, cross-check exit multiple $M_{\text{exit}}$, and annual dilution $d$ are parameterized by security archetype (with base perpetual growth $g_\infty = 2.5\%$):

| Security Archetype | Base Year-1 Growth $g_1$ | Base Year-5 FCFF Margin $m_5$ | Exit EV/FCFF $M_{\text{exit}}$ | Annual Dilution $d$ |
| :--- | :--- | :--- | :--- | :--- |
| `GROWTH_SOFTWARE_COMPANY` | $\text{clamp}(g_{\text{obs}}, 10\%, 35\%)$ | $\text{clamp}(\max(m_0, m_{\text{prov}}) + 5\text{pp}, 12\%, 32\%)$ | $22\times$ | $0.5\%$ |
| `CYCLICAL_COMPANY` | $\text{clamp}(g_{\text{hist, 3y}}, -2\%, 8\%)$ | $\text{clamp}\left(\frac{\text{median}(m_{\text{op}})(1-\tau) + m_0}{2},\, 3\%,\, 30\%\right)$ | $10\times$ | $0.1\%$ |
| `MATURE_OPERATING_COMPANY` | $\text{clamp}(g_{\text{obs}}, 2\%, 18\%)$ | $\text{clamp}(m_0 + \mathbb{I}(g_1 > 8\%)\cdot 2\text{pp},\, 5\%,\, 40\%)$ | $16\times$ | $0.1\%$ |

*Note: `CYCLICAL_COMPANY` anchors strictly to 3-year historical revenue CAGR and mean-reverts toward median historical after-tax operating margin so cycle-peak booms are never extrapolated.*

Across the **5-year explicit forecast** ($y = 1, \dots, 5$), revenue growth fades linearly from $g_1$ to $g_\infty + 1\text{pp}$ ($3.5\%$ in Base) while FCFF margin converges linearly from current margin $m_0 = \text{FCFF}_0 / \text{Rev}_0$ to $m_5$:

$$g_y = g_1 + \frac{y - 1}{4}\big((g_\infty + 0.01) - g_1\big), \quad m_y = m_0 + \frac{y}{5}(m_5 - m_0)$$

$$\text{Rev}_y = \text{Rev}_{y-1}(1 + g_y), \quad \text{FCFF}_y = \text{Rev}_y \cdot m_y$$

Explicit present value, Gordon Growth terminal value, enterprise-to-equity bridge, and diluted per-share fair value $\text{FV}_5$ follow:

$$\text{PV}_{\text{explicit}} = \sum_{y=1}^{5} \frac{\text{FCFF}_y}{(1 + \text{WACC})^y}, \quad \text{TV}_{\text{Gordon}} = \frac{\text{FCFF}_5 (1 + g_\infty)}{\text{WACC} - g_\infty}, \quad \text{PV}_{\text{TV}} = \frac{\text{TV}_{\text{Gordon}}}{(1 + \text{WACC})^5}$$

$$\text{EV} = \text{PV}_{\text{explicit}} + \text{PV}_{\text{TV}}, \quad \text{EquityValue} = \text{EV} + \text{Cash} - \text{TotalDebt} - \text{SeniorClaims}$$

$$\text{Shares}_5 = \text{Shares}_0 (1 + d)^5, \quad \text{FV}_5 = \frac{\text{EquityValue}}{\text{Shares}_5}$$

An exit-multiple terminal value $\text{TV}_{\text{mult}} = \text{FCFF}_5 \cdot M_{\text{exit}}$ is computed in parallel as a sanity cross-check.

**Company-Specific Volatility Scenario Spreads (`company_scenario_spreads`)**: Instead of applying an arbitrary $\pm 4\text{pp}$ band equally to regulated utilities and fabless chipmakers, any company with $\ge 4$ annual filings derives Bear/Bull growth and margin spreads directly from its own historical sample standard deviations $\sigma_g$ (YoY revenue growth) and $\sigma_m$ (FCFF margin):

$$\Delta g_{\text{spread}} = \text{clamp}(\sigma_g,\, 0.02,\, 0.10), \quad \Delta m_{\text{spread}} = \text{clamp}(\sigma_m,\, 0.02,\, 0.08)$$

Bear and Bull scenarios shift $(g_1, m_5)$ by $\mp(\Delta g_{\text{spread}}, \Delta m_{\text{spread}})$, shift $\text{WACC}$ by $\pm 1.0\text{pp}$, and shift $g_\infty$ by $\mp 0.5\text{pp}$.

### 3.6 10-Year Extended Horizon and Smooth Phase-In Blending (`phased_fair_value`)

High-margin hyper-scalers and AI leaders (such as `NVDA` growing $>60\%$ TTM while classified as `MATURE_OPERATING_COMPANY` with an $18\%$ 5-year cap) would be systematically undervalued by a 5-year fade, whereas a binary switch to a 10-year DCF at $g_{\text{TTM}} = 18\%$ creates a discontinuous valuation cliff.

When a non-cyclical company's SEC TTM revenue growth $g_{\text{TTM}}$ exceeds its archetype cap $g_{\text{cap}}$ ($18\%$ Mature, $35\%$ Growth Software; **strictly disabled (`w = 0`) for `CYCLICAL_COMPANY`**), CHAINSTOX runs an **Extended 10-Year DCF** starting at $g_{1,10} = \min(g_{\text{TTM}}, 50\%)$ and decaying linearly to $g_\infty$ over 10 years:

$$g_{y,10} = g_{1,10} + \frac{y - 1}{9}(g_\infty - g_{1,10}), \quad m_{y,10} = m_0 + \frac{y}{10}(m_5 - m_0), \quad \text{Shares}_{10} = \text{Shares}_0(1 + d)^{10}$$

Headline fair value blends the 5-year and 10-year models smoothly across a $10\text{pp}$ ramp ($18\% \to 28\%$ for Mature; $35\% \to 45\%$ for Software):

$$w = \text{clamp}\left(\frac{g_{\text{TTM}} - g_{\text{cap}}}{0.10},\; 0,\; 1\right), \quad \text{FV}_{\text{headline}} = (1 - w)\,\text{FV}_5 + w\,\text{FV}_{10}$$

### 3.7 80-Iteration Bisection Reverse DCF Solver and Stretch Multiple

To invert market price $P_{\text{mkt}}$ into implied growth expectations (`_reverse_dcf` and `_blended_reverse`), the solver holds Base $\text{WACC}$, $m_5$, $g_\infty$, and $d$ fixed, treating valuation $V(g_1) = (1 - w)\text{FV}_5(g_1) + w\text{FV}_{10}(g_1)$ as a continuous monotonic function of Year-1 revenue growth $g_1$ over $[-0.20, +0.50]$:

$$f(g_1^*) = V(g_1^*) - P_{\text{mkt}} = 0, \quad g_1^* \in [-0.20,\; +0.50]$$

1. **Bracket Test and Ceiling Stretch Multiple**: If $f(-0.20) \cdot f(+0.50) > 0$, the solver returns analytical state `NO_ECONOMIC_SOLUTION` rather than crashing. When $P_{\text{mkt}} > V(+0.50)$, [company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py) computes the **ceiling stretch multiple** (`price_to_max_case`):
   $$M_{\text{stretch}} = \frac{P_{\text{mkt}}}{V(+0.50)}$$
   quantifying how many multiples of the model's maximum $50\%$ first-year growth ceiling the market is paying (e.g., $4.9\times$ on `PLTR`).
2. **80-Step Bisection**: When bracketed, bisection runs up to 80 iterations until $|V(g_{\text{mid}}) - P_{\text{mkt}}| \le \$0.005/\text{share}$ (interval width $0.70 / 2^{80} \approx 5.8 \times 10^{-25}$). Convergence within $10^{-6}$ of either bound flags `BOUNDARY_SOLUTION`.
3. **Implied 5-Year CAGR**: Solved $g_1^*$ maps directly to `required_5y_revenue_cagr` $= (\text{Rev}_5 / \text{Rev}_0)^{1/5} - 1$ (blended by $w$ in phased mode).

### 3.8 Specialized Bridges: Bank Implied ROE, Cross-Currency ADRs, and What-If Sandbox

1. **Financial Institutions — Justified P/B Implied ROE (`bank_implied_roe`)**:
   For banks and balance-sheet lenders (`JPM`, `BAC`), single-stage Gordon equity valuation relates price-to-book $P/B$ to sustainable return on equity ($\text{ROE}$), cost of equity $K_e = R_f + 0.045\beta$, and perpetual growth $g = 2.5\%$:
   $$\frac{P}{B} = \frac{\text{ROE} - g}{K_e - g} \implies \text{ROE}_{\text{implied}} = g + \frac{P}{B}(K_e - g)$$
   Implied ROE is compared against earned $\text{ROE}_{\text{latest}} = \frac{\text{NetIncome}_0}{(\text{Equity}_0 + \text{Equity}_{-1})/2}$ within a $\pm 2.0\text{pp}$ tolerance band (`ROE_BAND = 0.02`).

2. **Cross-Currency ADR Company-Level FX Bridge (`_company_level_bridge` & [security_units.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/security_units.py))**:
   Foreign ADRs such as `TSM` trade in USD per ADS (1 ADS = 5 ordinary shares) while reporting financial statements in TWD across ~25.9B ordinary shares. `valuation_unit_gate()` blocks raw per-share division whenever `financialCurrency != quoteCurrency`. `_company_level_bridge()` fetches live spot FX ($\text{FX}_{\text{fin}\to\text{quote}}$), translates quoted market cap into reporting currency ($\text{MCap}_{\text{fin}} = \text{MCap}_{\text{quote}} / \text{FX}$), derives `price_per_model_share` $= \text{MCap}_{\text{fin}} / \text{Shares}_{\text{stmt}}$, executes DCF natively in reporting currency, and scales per-share outputs back into USD ADS units via `quote_per_model_share` $= P_{\text{quote}} / \text{price\_per\_model\_share}$.

3. **Interactive Parameter Sandbox ([valuation_what_if.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/valuation_what_if.py))**:
   Exposes bounded user overrides ($g_1 \in [-20\%, 50\%]$, $m_5 \in [2\%, 50\%]$, $\text{WACC} \in [5.5\%, 18\%]$, $g_\infty \in [0\%, 4.5\%]$, horizon $5$ or $10$ years) calibrated by `unit_factor = headline_base / raw_default`, recomputing both custom fair value and custom implied growth in real time.

### 3.9 Fail-Closed Internal Invariant Gate (`_validate`)

Before any valuation report is published, `_validate()` verifies eight mathematical invariants: (1) explicit PV summation accuracy ($\le \$0.01$), (2) Gordon terminal value identity, (3) EV-to-equity bridge conservation, (4) positive share counts, (5) strict scenario monotonicity ($\text{FV}_{\text{Bear}} \le \text{FV}_{\text{Base}} \le \text{FV}_{\text{Bull}}$), (6) $\text{WACC} > g_\infty$, (7) 20-cell $5 \times 4$ sensitivity grid monotonicity, and (8) zero SBC/dilution double-counting. Any critical failure sets `status = "FAILED"` and strips all fair-value outputs.

---

## 4. Company Economics Ontology, Epistemic Contracts, and SEC Operating Signals

Valuation math sees historical accounting dollars but is blind to physical scaling constraints. CHAINSTOX pairs DCF with a strictly read-only (`mutates_dcf_inputs = False`) economic diagnostic engine.

### 4.1 16-Archetype Business Classifier and Incremental Margin Diagnostics ([company_economics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_economics.py))

`BusinessModelClassifier` scores industry patterns (`+3`), business summary phrases (`+2`), gated sector signals (`+1`), margin/CapEx intensity reinforcements (`+1` only when metadata already matched), semiconductor foundry vs fabless disambiguation, and declarative overrides (`COMPANY_ECONOMICS_OVERRIDES`, zero ticker-specific functions allowed) across **16 archetypes** defined in [company_economics_registry.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_economics_registry.py).

Incremental operating and FCF margins are computed strictly when $\Delta\text{Rev} > 0$ (preventing negative-over-negative ratio mirages during revenue contractions):

$$m_{\text{EBIT, inc}} = \frac{\text{EBIT}_0 - \text{EBIT}_{-1}}{\text{Rev}_0 - \text{Rev}_{-1}}, \quad m_{\text{FCF, inc}} = \frac{\text{FCF}_0 - \text{FCF}_{-1}}{\text{Rev}_0 - \text{Rev}_{-1}} \quad (\text{for } \text{Rev}_0 > \text{Rev}_{-1})$$

alongside archetype-specific diagnostics such as $(g_{\text{Inventory}} - g_{\text{Revenue}})$ for hardware/semiconductors and $(g_{\text{Revenue}} - g_{\text{CapEx}})$ for cloud hyperscalers, auditing DCF margin assumptions (`SUPPORTED`, `TOO_AGGRESSIVE`, `TOO_CONSERVATIVE` at $\pm 5\text{pp}$).

### 4.2 Phase 7 Epistemic Sufficiency State Machine ([evidence_contracts.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/evidence_contracts.py))

Equity narratives routinely commit the fallacy of asserting causal physical bottlenecks from indirect accounting proxies (e.g., inferring "capacity-constrained" solely from rising CapEx). `EvidenceEnvelope` separates provenance (`OBSERVED_LIVE`, `DOCUMENTARY_VERIFIED`, `MACHINE_EXTRACTED`, `PROXY`, `FIXTURE`), provider health, and constraint sufficiency (`assess_constraint_claim`):
- Financial proxies (`proxy_ids` without verified direct KPIs) resolve strictly to `ConstraintStatus.EVIDENCE_INSUFFICIENT` and at most `POSSIBLY_*`.
- Unreviewed LLM filing extractions (`direct_verified = False`) are capped at `POTENTIALLY_BINDING` and can **never** establish `OBSERVED_BINDING`.
- Without attested bottleneck-direction facts, `primary_constraint` defaults safely to `ConstraintType.UNKNOWN`.

### 4.3 Phase 8 Operational Comparability and Exact Shapley Revenue Bridge ([operational_research.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/operational_research.py))

Curated KPI time series in [operational_series.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/operational_series.json) must pass **10 comparability checks** (issuer, metric, period basis, definition version, scope, measurement, unit, currency, duration within $8$ days, and adjacent fiscal cadence) and unit-aware differencing (suppressing relative `%` growth on share/ratio units so a $69\% \to 74\%$ node-mix shift is reported as $+5\text{pp}$, not $+7.2\%$).

For multiplicative revenue identities $R = N \times \text{ARPC}$, naive first-order attribution leaves an interaction residual $\Delta N \cdot \Delta\text{ARPC}$. CHAINSTOX applies **exact two-factor symmetric Shapley decomposition** (midpoint weights), guaranteeing zero-residual additivity:

$$\Delta R_{\text{Volume}} = (N_1 - N_0)\,\frac{\text{ARPC}_0 + \text{ARPC}_1}{2}, \quad \Delta R_{\text{Price/Mix}} = (\text{ARPC}_1 - \text{ARPC}_0)\,\frac{N_0 + N_1}{2}$$

$$\Delta R_{\text{Volume}} + \Delta R_{\text{Price/Mix}} \equiv N_1 \text{ARPC}_1 - N_0 \text{ARPC}_0 = R_1 - R_0$$

### 4.4 SEC XBRL Operating Strain Signals and Dynamic Quarterly Reader ([operating_metrics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/operating_metrics.py) & [quarterly_read.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/quarterly_read.py))

1. **Tag-Switch-Aware XBRL Operating Signals (`operating_metrics.py`)**: Extracts 8 US-GAAP concepts (RPO/backlog, deferred revenue/customer prepayments, inventory, receivables, bank deposits, bank loans, CapEx, R&D), dynamically selecting the concept reaching the newest filing date. Comparing YoY metric growth against matched-period sales growth (`GAP = 10pp`): backlog/prepayments outgrowing sales by $> +10\text{pp}$ flags `Demand building`; inventory or receivables outgrowing sales by $> +10\text{pp}$ flags `Building up faster than sales` alongside days-of-sales $\text{Days} = \frac{\text{Balance}}{\text{QuarterSales}} \times 91.25$; banks compare loan growth directly against deposit growth.
2. **Proportional Quarterly Acceleration Reader (`quarterly_read.py`)**: Evaluates balance-sheet health (`STRONG` when TTM $\text{FCF} > 0$ and net cash or $\text{NetDebt}/\text{EBITDA} < 2.0\times$; `WEAK` when $\text{FCF} < 0$ or $\text{NetDebt}/\text{EBITDA} > 4.0\times$). To avoid flagging a hyper-grower easing from $55\%$ to $51\%$ as "deteriorating," a fundamental revenue shift requires exceeding both a $3\text{pp}$ floor and $20\%$ of prior growth (or $\pm 1\text{pp}$ YoY operating margin change):
   $$|\Delta g_{\text{sales}}| > \max\big(0.03,\; 0.20 \cdot |g_{\text{sales, prior}}|\big) \quad \text{or} \quad |\Delta m_{\text{op, YoY}}| > 0.01$$
   EPS beats $\ge 50\%$ (`OUTSIZED_SURPRISE = 0.50`) are automatically flagged as probable one-off tax or accounting items.

---

## 5. Two-Stage Orthogonalized Price Attribution and Empirical Exposure Gate

Decomposing a stock's 1-month or 3-month return via naive regression on macro factors, `SPY`, and cap-weighted sector ETFs (`XLK`, `SMH`) fails for two econometric reasons: (1) `SPY` and sector ETFs already embed macro shocks, stealing explanatory credit from macro variables; and (2) mega-caps like `NVDA` or `AAPL` constitute $>20\%$ of cap-weighted ETFs, regressing the stock on itself.

### 5.1 Empirical Macro Exposure Validation ([exposure_map.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/exposure_map.py))

Prior exposure hypotheses across all 16 archetypes are tested over 5 years (`261` completed Friday `W-FRI` weeks) and 53 rolling 52-week windows by regressing **equal-weight archetype ETFs** (`RSPT`, `XSD`, `XSW`, `RSPF`) minus equal-weight S&P 500 (`RSP`) against 11 macro series:
- **`CONFIRMED`**: Sign matches economic prior, $|t| \ge 2.0$, and rolling 52-week sign consistency $\ge 60\%$.
- **`DOWNGRADED` (Excluded)**: $|t| \ge 2.0$ with **opposite** sign. In [exposure_validation.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/exposure_validation.json), `COMMODITY_PRODUCER -> usd` ($t = +3.00$) and `SECTOR_XLRE -> credit` ($t = -5.13$) were empirically falsified and automatically stripped from downstream voting and attribution; linear `long_rates` betas on software, semis, and hyperscalers scored `WEAK` due to regime instability.

### 5.2 Two-Stage Orthogonalized OLS Return Decomposition ([price_attribution.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/price_attribution.py))

Attribution operates on completed Friday (`W-FRI`) weekly log returns (bridging post-Friday intra-week days via `_recent_daily_move`), replaces all cap-weighted sector ETFs with **equal-weight peers** (`XLK -> RSPT`, `SMH -> XSD`), excludes simultaneous `volatility` (`VIX`), and fits strictly **out-of-window on the 104 weeks prior** to the 13-week attribution window (`MIN_FIT_WEEKS = 80`).

Let $F_t \in \mathbb{R}^k$ denote non-downgraded macro factor returns, $M_t$ denote `SPY` log return, and $D_t = S_{\text{EW}, t} - M_t$ denote equal-weight sector active log return:

- **Stage 1 — Benchmark Macro Orthogonalization**:
  Regress $M_t$ and $D_t$ on $F_t$ over the 104-week pre-window to extract pure macro-cleaned market and sector residuals $M_{\text{clean}, t}$ and $S_{\text{clean}, t}$:
  $$M_t = \alpha_M + F_t^\top \gamma_M + M_{\text{clean}, t}, \quad D_t = \alpha_S + F_t^\top \gamma_S + S_{\text{clean}, t}$$

- **Stage 2 — Four-Way Stock Decomposition**:
  Regress stock weekly log return $r_{i,t}$ on $[F_t, M_{\text{clean}, t}, S_{\text{clean}, t}]$ over the fit window to obtain $\hat{\beta}$ and weekly idiosyncratic residual volatility $\hat{\sigma}_\varepsilon$:
  $$r_{i,t} = \alpha_i + F_t^\top \hat{\beta}_{i,F} + \hat{\beta}_{i,M} M_{\text{clean}, t} + \hat{\beta}_{i,S} S_{\text{clean}, t} + \varepsilon_{i,t}$$

- **Exact Simple-Return Scaling and Idiosyncratic Z-Score**:
  Summing log contributions over $W \in \{4\text{w}, 13\text{w}\}$ gives $C_{\text{macro}} + C_{\text{market}} + C_{\text{sector}} + C_{\text{company}} = R_{\text{log}}$. Display shares are scaled by $\kappa$ so simple percentages sum identically to $R_{\text{simple}} = e^{R_{\text{log}}} - 1$:
  $$\kappa = \frac{e^{R_{\text{log}}} - 1}{R_{\text{log}}}, \quad \text{DisplayShare}_k = \kappa \cdot C_k \quad \implies \sum_k \text{DisplayShare}_k \equiv R_{\text{simple}}$$
  Idiosyncratic statistical significance is evaluated via:
  $$z = \frac{C_{\text{company}}}{\hat{\sigma}_\varepsilon \sqrt{W}}$$
  where $|z| < 1.0$ denotes normal noise (`"noise"`), $1.0 \le |z| < 2.0$ denotes `"watch"`, and $|z| \ge 2.0$ confirms a statistically significant company-specific move—classified as `"fundamentals"` if 90-day analyst EPS revisions moved in the same direction, else `"company"` sentiment/positioning. Fit $R^2 < 0.30$ is explicitly badged as low explanatory power.

---

## 6. Macro, Liquidity, Sector Flow, and Cross-Border Econometric Engines

### 6.1 Core Market Scoring and Tracking-Error-Adjusted Sector Tiers ([Valuation_model.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Valuation_model.py))

Bounded linear scoring $\mathcal{S}(x, s) = \text{clamp}\left(50 + \frac{\pm x}{s}\cdot 50,\, 0,\, 100\right)$ combines 63-day rate, USD, curve, credit (`HYG - IEF`), and VIX readings into price-based market liquidity and macro scores:

$$S_{\text{Liq}} = 0.30 S_{\text{10Y}} + 0.15 S_{\text{FrontEnd}} + 0.25 S_{\text{USD}} + 0.10 S_{\text{Curve}} + 0.20 S_{\text{Credit}}$$

$$S_{\text{Risk}} = 0.55 S_{\text{VIX}} + 0.45 S_{\text{Credit}}, \quad S_{\text{Macro}} = 0.60 S_{\text{Liq}} + 0.40 S_{\text{Risk}}$$

Calendar-keyed `latest_yoy()` matches `YYYY-MM` strings rather than row offsets (preventing missing monthly observations from silently stretching 12 rows into 13 months). Across 34 ETFs partitioned into four peer tiers (`GICS_SECTOR`, `INDUSTRY`, `THEME`, `ASSET`), intra-tier rank uses tracking-error-normalized relative return across $w \in \{21, 63, 126\}$ days:

$$\text{VolAdjScore} = 0.35\frac{\text{RS}_{21}}{\sigma_{21}} + 0.40\frac{\text{RS}_{63}}{\sigma_{63}} + 0.25\frac{\text{RS}_{126}}{\sigma_{126}}, \quad \sigma_w = \text{std}(r_{\text{ETF}, d} - r_{\text{SPY}, d})\sqrt{w}$$

### 6.2 Sector Participation Breadth and Crowding Gate ([sector_flow.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/sector_flow.py))

For each sector ETF's top-10 holdings, `sector_flow.py` computes 50D/200D SMA breadth (`breadth_50`, `breadth_200`), 20D dollar-volume own-history percentile (`dollar_vol_pct`), and 20D up/down volume ratio. A sector is flagged **`CROWDED`** when all three heat conditions hold simultaneously (`EXTENDED` if 2 of 3):

$$\text{Breadth}_{50\text{D}} \ge 0.80 \quad \land \quad \text{DollarVolPct}_{20\text{D}} \ge 0.80 \quad \land \quad \text{RelStrengthPct}_{3\text{M}} \ge 0.67$$

### 6.3 Cross-Asset Risk Regime v2 ([risk_regime.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/risk_regime.py))

Evaluating 12 cross-asset 20D groups (`SPY`, `RSP`, momentum basket, `SMH/SOXX`, defensives, global ex-US, `EWL`, `HYG - LQD`, `^VIX`, `TLT/IEF`, `GLD`, `UUP`, requiring $\ge 55\%$ coverage), a deterministic priority cascade classifies regimes into: (1) `Liquidity / Inflation Stress` (stocks and bonds falling together with USD stress), (2) `Broad Risk-Off`, (3) `Narrow Leadership Unwind`, (4) `Healthy Rotation`, and (5) **`No Dominant Stress`**—an explicit calm override introduced in v2 after backtests revealed v1 defaulted $88\%$ of calm trading days into `"Healthy Rotation"`.

### 6.4 Central Bank Compass, Policy Liquidity, and Adaptive Real-Yield Trends (`Centralbank-Compass/`)

1. **5-Block Reaction Function and Realism Gate ([scoring.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/scoring.py), [policy_signal.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/policy_signal.py))**: Scores `inflation`, `-labor`, `-growth`, `-financial`, and `currency` across `US`, `EZ`, `JP`, `SG`, and `CN`. `TIGHTENING` (`policy_score > 30`) is gated by a strict realism check requiring `inflation == HIGH`, accelerating 3M trend, **and** `LOW` weakness across labor, growth, and financial stress simultaneously; otherwise it downgrades to `HOLD (Hawkish)`.
2. **Expanding-Window L2 Multinomial Logistic Regression ([probability_model.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/probability_model.py))**: Standardizes 23 monthly US macro series via expanding Z-scores (`min_periods = 24`) and trains a 3-class (`EASING`, `HOLD`, `TIGHTENING` at $\pm 12.5\text{bps}$ forward `FEDFUNDS` threshold) L2-regularized multinomial logit via 700 batch gradient-descent epochs ($\eta = 0.08, \lambda = 0.02$), averaging 3M and 6M probability vectors (with Z-score heuristic fallback and a dedicated threshold-logit softmax model for BoJ normalization in [japan_pressure.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/Centralbank-Compass/central-bank-compass/src/japan_pressure.py)). Policy Liquidity (`liquidity.py`, weighted `0.40 US, 0.25 CN, 0.15 EZ, 0.15 JP, 0.05 SG`) is displayed side-by-side with price-based Market Liquidity without merging.
3. **Adaptive Volatility-Scaled Real-Yield & Dollar-Tide Confirmation (`real_yield.py`, `dollar_tide.py`)**: Decomposes 10Y nominal yields via TIPS real yields (`DFII10`) and breakevens (`T10YIE`). Trend confirmation requires aligned 1M and 3M moves exceeding an adaptive volatility threshold derived from the trailing 120-month median absolute 1M change:
   $$\Delta_{\text{material, rates}} = \max\Big(0.05\text{pp},\; 0.75 \cdot \text{median}_{120\text{M}}(|\Delta_{1\text{M}}|)\Big)$$

### 6.5 US 27-Metric Inflation Pipeline, S&P 500 Profit Concentration, and CME FedWatch

1. **5-Pipeline Inflation Separation ([inflation_pressure.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/inflation_pressure.py))**: Tracks 27 series across `Wages` (Atlanta Fed Wage Tracker, ECI, AHE, ULC), `Shelter` (Zillow ZORI, CPI Rent/OER), `Services`, `Energy`, and `Goods` plus 4 headline/core CPI & PCE anchors, separating 1–3M momentum from 3–6M upstream pipeline pressure (`Easing`, `Sticky`, `Reaccelerating`, `Mixed / Two-sided`).
2. **CIK-Deduplicated S&P 500 Earnings Breadth and FedWatch Futures Math ([market_earnings.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_earnings.py), [market_story.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_story.py))**: Aggregates quarterly normalized income across ~500 S&P 500 constituents deduplicated by SEC `CIK` (preventing dual-share classes like `GOOGL/GOOG` from double-counting profits), measures `k50`/`k80` profit concentration, decomposes index log return into profit share $\frac{\ln(1 + g_{\text{profit}})}{\ln(1 + r_{\text{index}})}$ (`>=60%` `PROFIT_LED`, `<=40%` `STORY_LED`), and prices next-FOMC rate probabilities directly from day-weighted 30-Day Fed Funds futures (`ZQ`).

### 6.6 KOSPI Wavelet-Granger-GARCH Monitor ([KOSPI_Backend_v2.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/KOSPI/KOSPI_Backend_v2.py))

Applies level-3 Daubechies-4 (`db4`) discrete wavelet denoising (`pywt.wavedec`, zeroing detail levels $D_1..D_3$, computing $\text{SNR} = \text{Var}(\text{Signal})/\text{Var}(\text{Noise})$), tests 7-lag Granger causality against `^KS11` with **Bonferroni multiple-testing correction**:

$$p_{\text{adj}} = \min\Big(7 \cdot \min_{l \in \{1..7\}} p_l,\; 1.0\Big)$$

scores lead-lag strength via $\big(\text{Pts}_{\text{Granger}} + \text{Pts}_{\text{Corr}} + \text{Pts}_{R^2}\big)(1 - p_{\text{adj}})$, and monitors `GARCH(1,1)` conditional volatility clustering ($\sigma_t > 1.3\bar{\sigma}$, persistence $\alpha_1 + \beta_1$).

### 6.7 MAS Shadow S\$NEER Constrained Basket Inference (`NEER/`)

Because the Monetary Authority of Singapore (MAS) manages SGD against an undisclosed trade-weighted basket, [basket_inference.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/NEER/basket_inference.py) implements **Frankel-Wei constrained SLSQP regression** using Swiss Franc (`CHF`) numeraire weekly log returns across 12 partner currencies over rolling 104-week windows lagged by $+1$ day (zero look-ahead) into a chain-linked geometric index against a piecewise log-linear MPS policy band ($\pm 2.0\%$):

$$\min_{c,\, w} \sum_{t} \left( \Delta \ln(\text{CHF/SGD})_t - c - \sum_{k=1}^{12} w_k \Delta \ln(\text{CHF/CCY}_k)_t \right)^2 \quad \text{s.t.} \quad w_k \ge 0,\; \sum_{k=1}^{12} w_k = 1$$

When [neer_safe_haven.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/neer_safe_haven.py) tested Shadow S\$NEER over 252 weeks, it found pro-cyclical behavior ($r_{\text{VIX}} = -0.20, r_{\text{SPY}} = +0.17$), falsifying the safe-haven hypothesis and removing SGD from the global environment layer.

### 6.8 Unified Environment and Yen Carry "Fuel + Trigger" Switch ([environment.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/environment.py))

Normalizes 11 macro factors into own-history terciles ($\ge 0.67$ rising, $\le 0.33$ falling, min $60$ obs) and models Yen Carry tail risk via a non-linear binary switch (`UNWIND_RISK` if `USD/JPY 3M < -3%` or `VIX > 24`) paired with a **Fuel + Trigger early-warning detector** (Fuel: US–JP 10Y spread $\ge 2.0\text{pp}$, CFTC leveraged funds net short JPY, `USD/JPY 3M >= +3%`; Trigger: BoJ MPM within $\le 21$ days, spread compression $\le -0.30\text{pp}$, JPY surge).

---

## 7. The 6-Axis Judgment Card and Empirical Self-Pruning Loop

### 7.1 Six Orthogonal Axes Across Four Information Families ([company_verdict.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_verdict.py))

| Decision Horizon | Axis ID | Information Family | Core Signal & Rule Logic |
| :--- | :--- | :--- | :--- |
| **Tactical (1–3M)** | `flow` | `price` | Pruned to validated 1M sector relative strength `rel_1m` ($\ge 6/10$ day persistence) |
| **Tactical (1–3M)** | `crowding` | `price` | Chase-risk heat, 5Y own-history P/S percentile, 200DMA distance & RSI |
| **Cyclical (6–12M)** | `macro` | `macro_data` | Net balance of `CONFIRMED` archetype exposures + Yen Carry switch on liquidity-sensitive names |
| **Cyclical (6–12M)** | `expectations` | `fundamentals` | Dynamic forward FY (`0y` if $\ge 182.5$ days left in FY, else `+1y`) 90-day net EPS revisions |
| **Cyclical (6–12M)** | `fundamentals` | `fundamentals` | Proportional quarterly sales/margin inflection, Net Debt/EBITDA health & XBRL strain signals |
| **Structural (3–5Y)** | `valuation` | `valuation` | Reverse DCF implied 5Y revenue CAGR vs faded 5-year consensus & historical reference band |

### 7.2 Faded 5-Year Reference Growth Band and `±3pp` Hysteresis (`steady_reading`)

To compare Reverse DCF's 5-year implied CAGR fairly against 2-year analyst consensus $r_{\text{cons}}$ and 3-year historical CAGR $r_{\text{hist}}$, both reference rates are linearly faded to $2.5\%$ over 5 years under the identical decay geometry:

$$r_{\text{faded}}(r) = \left[ \prod_{t=0}^{4} \left(1 + r + \frac{t}{4}(0.025 - r)\right) \right]^{1/5} - 1$$

Implied growth is judged against $[\min(r_{\text{faded}}) - 5\text{pp},\; \max(r_{\text{faded}}) + 5\text{pp}]$. To prevent daily price noise near a boundary from flipping labels back and forth, `steady_reading()` enforces a **`3.0pp` hysteresis buffer (`HOLD_PP = 3.0`)** whenever the prior day's snapshot shares the same `VERDICT_RULES_VERSION`, explicitly tagging transitions as `change_origin = "COMPANY"` vs `"RULES"`.

### 7.3 Three Self-Falsifying Empirical Gates

1. **Cross-Sectional & Time-Series Signal Pruning (`signal_validation.py` / [signal_validation.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/signal_validation.json))**: Cross-sectional Spearman IC across 34 ETFs confirmed `rel_1m` ($\text{IC} = +0.086, t = 2.32$) but proved `rel_3m`, `rel_6m`, `breadth_50`, and `breadth_200` carry `NO_INFORMATION` ($|t| < 1.0$, hit rate $0.47 \sim 0.53$)—automatically removing them from `flow_axis`. Time-series tests found `vix_score` was `REVERSED` ($r = -0.35, t = -2.17$; raw VIX level positively predicted next-month SPY returns $r = +0.44, t = +2.78$), automatically demoting `volatility` to non-voting `context`.
2. **2005–2026 Walk-Forward Scenario Suppression (`scenario_validation.py` / [scenario_validation.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/scenario_validation.json))**: Zero of 8 macro-analog and sector-momentum rules beat naive baselines out-of-sample (`analog_market` hit $71.1\%$ vs $73.6\%$ always-up base rate), suppressing directional sector forecasts in [market_story.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/market_story.py).
3. **Zero-Backfill Spell-Deduplicated Forward Ledger ([track_record.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/track_record.py))**: Collapses consecutive identical daily verdicts into single independent `spells` scored at 21, 63, 126, and 252 trading days vs `SPY` using strictly `LIVE` records, locking status to `COLLECTING` until $\ge 20$ matured spells across $\ge 10$ companies exist.

---

## 8. System Operations, Hybrid Runtime, and Deterministic AI Guardrails

### 8.1 Autonomous Daily Refresh Lifecycle ([daily_refresh.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/daily_refresh.py)) and Append-Only `SignalStore`

```mermaid
sequenceDiagram
    participant Cron as "daily_refresh.py Daemon"
    participant Core as "Macro & Core Market Engines"
    participant Card as "company_verdict.py Valuation & Attribution"
    participant Gate as "llm_gateway.py + ai_checks.py"
    participant Disk as ".cache/ & Immutable SignalStore"
    participant Web as "Next.js python-runtime.ts"

    Cron->>Disk: 1. Backup core-market.json to core-market.prev.json
    Cron->>Core: 2. Refresh cross-asset prices, macro pipelines, risk regime & S&P earnings
    Core->>Disk: Atomic write (.tmp -> rename) & update mtimeMs
    Cron->>Card: 3. Compute DCF, Reverse DCF, 2-stage attribution & 6-axis cards for watchlist
    Card->>Disk: Append immutable LIVE records to data/history/*.jsonl
    Cron->>Gate: 4. Extract SEC MD&A prose & invoke sandboxed LLM writeup
    Gate->>Gate: Enforce 6 deterministic anti-hallucination & anti-arithmetic checks
    Gate->>Disk: Persist verified AI notes (or deterministic Python fallback)
    Cron->>Disk: 5. Settle matured spells in track_record.py
    Web->>Disk: 6. Detect core-market.json mtimeMs shift -> invalidate L1 RAM cache (<10ms SWR)
```

Every disk snapshot uses **write-to-`.tmp` followed by POSIX atomic `rename`**, streaming progress every $4\text{s}$ to `.cache/daily/status.json`. `signal_history.py` persists partitioned append-only JSONL files (`data/history/`), separating `LIVE` from `BACKFILL` so historical daily calls can never be overwritten retroactively.

### 8.2 Hybrid Next.js / Python Subprocess Sandbox and `<10ms` 3-Tier Cache ([python-runtime.ts](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/frontend/lib/python-runtime.ts))

1. **Allowlisted Shell-Free Execution**: Next.js invokes only allowlisted scripts (principally [research_system.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/research_system.py)) via `execFile("python3", ["-B", scriptPath, ...args])` with regex-validated tickers, eliminating shell-injection surfaces.
2. **Three-Tier `mtimeMs`-Invalidated Cache**: L1 in-memory Node RAM cache checks `fs.stat(".cache/research/core-market.json").mtimeMs` on each request to auto-invalidate across processes; L2 `.cache/` JSON snapshots serve `loadToday`, `readCachedVerdict`, and `searchTickers` directly in TypeScript in **`<10ms` with zero Python interpreter startup**; L3 bundled snapshots guarantee offline structural boot.
3. **Atomic Client Snapshot Reconciliation, Plain/Pro Dual Register, and PDF Export**: Global `snapshotKey` matching prevents cross-panel staleness tearing; every payload carries Plain (jargon-free) and Pro (institutional) text registers; `/api/report/[ticker]` renders print-grade A4 PDFs via headless Playwright Chromium.

### 8.3 Two-Path Sandboxed AI Architecture and Six Deterministic Verification Gates ([ai_checks.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/ai_checks.py))

LLMs never compute numbers or alter axis verdicts:
- **Path A — Human-Gated Qualitative Extraction ([qualitative_evidence.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/qualitative_evidence.py))**: Uses native Gemini structured output (`seed=0`) to extract filing KPI candidates, enforcing 5 deterministic checks (catalog membership, $\ge 20$-char verbatim substring match, $0.5\%$ numeric-to-quote match including word-numbers/scales, ISO date bounds, and $1.5\%$ conflict detection) and holding candidates in `PENDING_REVIEW` (`MACHINE_EXTRACTED`) until human CLI `evidence accept`.
- **Path B — Six-Gate Filing & Card Translator ([llm_gateway.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/llm_gateway.py), [filing_reviewer.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/filing_reviewer.py), [company_writeup.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_writeup.py))**: Routes OpenRouter (`Nemotron 3 Ultra`) $\to$ Groq (`Qwen 3.8 27B`) under daily call caps. Every response must pass six deterministic gates in [ai_checks.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/ai_checks.py):
  1. Strict JSON schema and length bounds;
  2. **Verbatim $\ge 20$-char SEC MD&A substring verification** (whitespace-normalized exact match);
  3. **`unchecked_numbers`**: Every emitted number ($>12$, excluding years and glossary examples) must match an approved input card or quote number within display rounding;
  4. **`calculated_numbers` (Anti-Mental-Arithmetic Gate)**: Computes pairwise $|a - b|$, $a + b$, and $a / b$ across co-occurring numbers in each sentence and **rejects any response where the LLM performed unverified mental arithmetic**;
  5. **`compares_capex_with_fcf`**: Blocks accounting-illiterate comparisons claiming CapEx "exceeds" FCF (since FCF is already net of CapEx);
  6. **`raw_fractions`**: Rejects unformatted $\ge 3$-decimal floats.
  Failed outputs retry once with the exact rejection reason, then fall back cleanly to Python's deterministic 4-sentence `company_conclusion()`.

---

## 9. System Limitations, Boundary Conditions, and Open Failure Modes

### 9.1 Valuation and Financial Modeling Limitations

1. **Embedded Historical Debt Cost vs Marginal Refinancing Yield**: $K_{d,\text{pre}} = |\text{InterestExpense}| / \text{TotalDebt}$ divides annual interest flow by ending debt stock (including operating lease liabilities in the denominator) rather than market YTM on marginal debt issuance, understating marginal debt cost for issuers holding legacy low-coupon bonds in a $4.3\%+$ rate regime.
2. **Static $4.5\%$ Policy ERP vs Negative Market-Implied ERP**: Fixing $\text{ERP} = 4.5\%$ preserves cross-period consistency, but when live SPY forward earnings yield implies $\text{ERP}_{\text{mkt}} \approx -0.8\%$, forward DCF fair values sit systematically below prevailing market clearing prices.
3. **Mechanical Linear Fade vs Competitive Advantage Duration**: Both 5-year and 10-year models decay growth and margins along straight lines, unable to represent S-curve adoption, step-function capacity unlocks, or pharmaceutical patent cliffs.
4. **Static Share Dilution Schedule**: Modeling ongoing equity dilution at static $0.5\%/\text{yr}$ or $0.1\%/\text{yr}$ under `accounting-fcff` ignores massive net share cannibalization via buybacks (`AAPL`, money-center banks) as well as $3\% \sim 5\%$ annual dilution overhangs at high-SBC issuers.
5. **Unseparated Maintenance vs Growth CapEx**: Forecast cash flows converge linearly from current $m_0 = \text{FCFF}_0 / \text{Rev}_0$. Companies undergoing historic front-loaded AI infrastructure buildouts (`MSFT`, `AMZN`, `META`) suffer depressed $m_0$ without an explicit maintenance-vs-growth CapEx normalization schedule, and R&D is never capitalized.
6. **1D Conditional Reverse DCF Coupling**: Solving strictly for $g_1 \in [-20\%, +50\%]$ while holding Base $m_5$ and $\text{WACC}$ fixed attributes all valuation premium to top-line revenue growth, misdiagnosing stocks priced primarily for margin expansion.
7. **Gated Non-DCF Asset Classes and Low-Margin Retail FCFF Tolerance Loophole**: `REIT`, insurance, diversified financials, and `PRE_PROFIT_COMPANY` cohorts are gated out without dedicated NAV/AFFO, float, or rNPV models; `bank_implied_roe` uses a single year of ROE without CET1 capital or credit-provisioning adjustments. Furthermore, the FCFF reconciliation tolerance $\max(5\% \cdot |\text{FCFF}|,\, 1\% \cdot |\text{Rev}|)$ allows a $1.5\%$-margin grocery retailer—where $1\%$ of revenue equals **$67\%$ of FCFF**—to pass reconciliation despite massive divergence between NOPAT and CFO cash flows. Historical 5Y P/S percentiles in `relative_scales.py` also multiply historical prices by *today's* share count.
8. **Yield Fractional-Return vs Basis-Point Distortion in Core Macro Scoring**: `Valuation_model.py:compute_macro()` computes 63-day Treasury yield moves via fractional return $\frac{y_t}{y_{t-63}} - 1$ rather than basis-point change $y_t - y_{t-63}$, causing a $+50\text{bps}$ move from $1.0\% \to 1.5\%$ ($+50\%$) to saturate `scale=0.12` while an identical $+50\text{bps}$ move from $4.5\% \to 5.0\%$ ($+11.1\%$) barely registers ( alongside an off-by-one 19-interval slice on `iloc[-20]`).

### 9.2 Epistemic, Accounting, and SEC Filing Coverage Limitations

1. **Structural `ConstraintType.UNKNOWN` Ceiling**: Because `direct_direction` and `proxy_direction` are intentionally set to `None` in [company_economics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/company_economics.py) pending approved sufficiency rules, live companies without manually attested bottleneck-direction facts universally resolve `primary_constraint` to `UNKNOWN`.
2. **US-GAAP XBRL Blindness to Non-GAAP KPIs and Documentary Zero-Debt Tag Gaps**: Standard XBRL lacks SaaS NRR, ARPU, fab utilization, or store counts, while [operational_series.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/data/operational_series.json) covers only 3 benchmark tickers (`PLTR`, `TSM`, `NVDA`) and `operational_evidence.json` covers 11 tickers. Moreover, when a debt-free issuer stops tagging `LongTermDebt*` years after retiring debt (`PLTR`'s last XBRL debt tag dates to FY2021), `sec_company._select_debt` flags unaligned legacy tags as `PARTIAL`, blocking SEC-only DCF despite prose confirming zero debt. Transition fiscal years outside `330..380` days are also dropped.
3. **20-F Foreign Issuer `us-gaap`/`USD` Hardcoding and SEC-Failover ADR Deadlock**: [growth_inputs.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/growth_inputs.py), [operating_metrics.py](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/operating_metrics.py), and `_sec_fallback` inspect only `us-gaap` `USD` facts, leaving `20-F` IFRS filers (`TSM`) without SEC TTM growth or XBRL strain signals. On the SEC-only failover path, `market_inputs.py` withholds `market_cap` when quote currency (`USD`) $\ne$ reporting currency (`TWD`), starving `_company_level_bridge` and failing closed with `SECURITY_UNIT_AMBIGUITY`. Meanwhile, `filing_reviewer.py` hits `NO_SOURCE` on foreign filers lacking 10-Qs (`TSM`) and certain `10-Q Item 2` layouts (`AMD`, `JPM`), and `8-K Exhibit 99` earnings call transcripts are not ingested.

### 9.3 Statistical Power and Econometric Sample Limitations

1. **Short 2–3 Year Backfill Horizon**: Core history spans ~753 trading days ($n = 35$ non-overlapping 1M windows, $n = 11$ 3M windows), containing only **1 independent `Broad Risk-Off` episode** and leaving 13 of 14 macro scores rated `WEAK`.
2. **Central Bank Compass Underperformance and Silent Offline Heuristic Degradation**: US policy probability backtests achieved $14\%$ (3M) and $24\%$ (6M) hit rates versus $79\%$ and $69\%$ naive "always hold" baselines (prompting `market_story.py` to bypass Compass for CME `ZQ` futures). Furthermore, `probability_model.py:fetch_policy_series()` returns empty whenever `FRED_API_KEY` is unset—ignoring cached `.cache/compass_fred/FEDFUNDS.csv`—forcing keyless runs into heuristic fallback $100\%$ of the time, while all 5 `treasury_flows.py` adapters remain `TODO` stubs.
3. **Yen Carry Switch VIX Coincidence**: Triggering `UNWIND_RISK` on `VIX > 24` lights the switch on **$25.1\%$ of all trading days**, firing `0/3` times on the start day of $-5\%$ SPY drawdowns (`1/3` in the prior 10 days) and acting primarily as a coincident volatility flag.
4. **KOSPI Index-Weight Endogeneity and Full-Sample Wavelet Look-Ahead**: Samsung Electronics and SK Hynix represent $>30\%$ of `^KS11` market cap, creating mechanical endogeneity, while running two-sided `db4` `pywt.wavedec` across the full window introduces boundary look-ahead into Granger causality rankings. In addition, `sector_flow.py:crowding_state()` still references `breadth_50` and `rel_3m` internally despite their `NO_INFORMATION` scorecard status.
5. **Track-Record Cold Start**: Zero-backfill discipline keeps `track_record.py` in `COLLECTING` status until natural calendar time matures $\ge 20$ live spells across 21–252 trading days.

### 9.4 External Data Provider Fragility and Discontinued Macro Series

1. **Unauthenticated Yahoo Rate-Limiting**: Price charts, `.info` metadata, and 500-ticker quarterly earnings sweeps (`market_earnings.py`, limited to Yahoo's 5–7 retained quarters and 1-hour process-local RAM cache) remain exposed to HTTP `429` throttling.
2. **Discontinued FRED International Series and Missing Keys**: In `.cache/compass_fred/`, OECD Japan Core CPI (`JPNCPIALLMINMEI`) stopped in **June 2021** (forcing `environment.py` to suppress BoJ probabilities), Eurozone M2 stopped in **March 2017**, China M2 stopped in **August 2019**, and LBMA Gold (`GOLDAMGBD228NLBM`) was delisted from FRED. Live Korean customs semiconductor exports (`DATA_GO_KR_SERVICE_KEY`), `pykrx` foreign flows, and 4 of 27 US inflation series remain unconnected.
3. **Hardcoded Policy Calendars and Regex HTML Scrapers**: `NEER/mps_calendar.py` hardcodes MAS policy dates/slopes and is disconnected from `research_system.py`, while BoJ MPM dates, FOMC calendars, ISM PMI prose, Wikipedia S&P 500 constituents, and CFTC column indices (`14, 15`) rely on brittle regex/HTML parsing.

### 9.5 Sandboxed AI Latency, Quota, and Verification Edge Cases

1. **$23\times$ Daily Refresh Latency Inflation**: Production logs (`.cache/daily/refresh.log`) show deterministic refresh completes in **`80s`**, whereas enabling sequential free-tier LLM calls inflates runtime to **`1,846s` (`30.8 min`)**, capped by `daily_limit: 12` calls/day.
2. **High Rejection Rates and `raw_fractions` False Positives**: Strict checking frequently drops 1–4 notes per filing or exhausts both retries (`CAT`). Converting `$321,982 thousand` into `$321.982 million` (`NET`) triggers a false-positive `raw_fractions` rejection due to 3 decimal places, and `card_qa` is enabled in [config/llm_models.json](file:///Users/alvinlim/Desktop/Startup-Insight-AI/Valuation-model/config/llm_models.json) ahead of module implementation.
3. **Existence vs Semantic Context**: Verbatim quote matching proves a 20-character substring exists in the 10-K, not that the model avoided quoting historical or competitor context out of scope.

### 9.6 Runtime and Distributed Scalability Limits

1. **Cold Subprocess & Headless Browser Spawning**: Cache-miss ticker lookups spawn cold Python interpreters (`180s–900s` timeouts), and each PDF export launches headless Playwright Chromium.
2. **Single-Host POSIX Filesystem Coupling**: Process-local Node L1 caches, local `.cache/` snapshots, append-only `data/history/*.jsonl` files without distributed locks, and split backend surfaces (`api/main.py` vs Next.js `/api/research`) preclude stateless multi-container horizontal scaling without migrating state to PostgreSQL and Redis.

---

## 10. Conclusion

CHAINSTOX replaces target-price theater, black-box composite scores, and unconstrained AI storytelling with an auditable financial state machine. Dual-route FCFF reconciliation, derived market inputs, and fail-closed invariants sanitize noisy accounting data; smooth 5Y/10Y high-growth blending and 80-step bisection Reverse DCF reframe valuation into objective measurement of market-implied expectations; two-stage orthogonalized OLS isolates true company-specific events from macro and cap-weighted index distortion; empirical validation harnesses automatically prune dead signals; and six deterministic verification gates confine language models strictly to zero-hallucination translation. Every published judgment is reproducible, provenance-tracked, and empirically falsifiable.
