"use client";

import Link from "next/link";
import { computeInteractiveFairValue } from "../../lib/what-if.mjs";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { CompanyEconomicsPayload } from "../../lib/company-economics-types";
import { humanize } from "../../lib/companyEconomicsAdapter";
import {
  assumption,
  baseAssumptions,
  hasScenarios,
  valuationState,
  headlineFairValues,
  type ForecastRow,
  type ScenarioResult,
  type ValuationReport,
  type ValuationView
} from "../../lib/valuation-research";
import { ResearchShell, type ResearchDataState } from "../research/ResearchShell";
import { fairValueCoordinates } from "../../lib/fair-value-scale.mjs";
import { headlineReverse, PriceAssumesFlow, ValuationOverviewFlow, valuationFacts } from "./ValuationFlow";

function moneyFormatter(currency?: string) {
  const prefix = !currency || currency === "USD" ? "$" : `${currency} `;
  return (value: unknown) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const size = Math.abs(value);
    if (size < 0.005) return `${prefix}0`;
    const sign = value < 0 ? "−" : "";
    if (size >= 1e12) return `${sign}${prefix}${(size / 1e12).toFixed(2)}T`;
    if (size >= 1e9) return `${sign}${prefix}${(size / 1e9).toFixed(2)}B`;
    if (size >= 1e6) return `${sign}${prefix}${(size / 1e6).toFixed(1)}M`;
    return `${sign}${prefix}${size.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  };
}
function sharesFormatter(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const size = Math.abs(value);
  if (size >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (size >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
function pct(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Number((value * 100).toFixed(1));
  if (rounded === 0) return "0.0%";
  return `${rounded < 0 ? "−" : ""}${Math.abs(rounded).toFixed(1)}%`;
}
function number(value: unknown) { return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: 1 }) : "—"; }
function stateClass(value?: string) { return (value || "unavailable").toLowerCase().replaceAll("_", "-").replaceAll(" ", "-"); }

const SOURCE_LABELS: Record<string, string> = {
  historical_company_data_and_model_policy: "Filed financials + model policy",
  company_type_policy: "Business-type policy default",
  historical_company_data_or_fallback: "Filed tax rate (21% statutory fallback)",
  user_override: "Your custom assumption",
  user_override_with_scenario_spread: "Your assumption ± scenario spread"
};
function cleanSource(source?: string) {
  if (!source) return "Unavailable";
  return SOURCE_LABELS[source] ?? humanize(source);
}

function ValueBadge({ value }: { value?: string }) {
  return <span className={`valuation-badge valuation-badge-${stateClass(value)}`}>{humanize(value || "UNAVAILABLE")}</span>;
}

function ViewNav({ ticker, view, fixture }: { ticker: string; view: ValuationView; fixture: boolean }) {
  const params = useSearchParams();
  const views: Array<[ValuationView, string]> = [["overview", "Overview"], ["reverse-dcf", "What the price assumes"], ["economics-model", "Business vs model"], ["dcf", "Cash-flow model"], ["assumptions", "Assumptions"], ["sensitivity", "What-if table"], ["validation", "Checks"], ["evidence", "Evidence"], ["report", "Full report"]];
  return <nav className="valuation-view-nav" aria-label="Valuation views">{views.map(([key, label]) => { const query = new URLSearchParams(params.toString()); query.set("view", key); query.delete("refresh"); if (fixture) query.set("fixture", "1"); return <Link className={view === key ? "active" : ""} href={`/valuation/${ticker}?${query}`} key={key}>{label}</Link>; })}</nav>;
}


// P20 item 12: lead with what the price assumes, the same reading as the company card; the bear/base/bull
// range is the model's output under fixed assumptions and is shown second, not as a target.
function pricedGrowth(report: ValuationReport): { headline: string; detail: string } {
  if (report.fallback?.required_specialized_framework) return { headline: "Read by return on equity, not cash flow", detail: "Banks are valued on what their equity earns; see the return-on-equity reading above." };
  const rev = headlineReverse(report);
  const implied = typeof rev.required_5y_revenue_cagr === "number" ? rev.required_5y_revenue_cagr : null;
  const observed = report.fair_value?.observed_growth ?? report.historical_base.current_provider_revenue_growth ?? null;
  if (rev.status === "NO_ECONOMIC_SOLUTION") return { headline: "Price is above the model's best case", detail: "Even 50% first-year sales growth at the base margin and discount rate does not reach today's price." };
  if (implied == null) return { headline: "No reading of what the price assumes", detail: "The model could not solve for the growth the price needs." };
  return { headline: implied < -0.0005 ? `Prices in sales shrinking ${pct(-implied)} a year for 5 years` : `Prices in ${pct(implied)} sales growth a year for 5 years`, detail: observed != null ? `Sales grew ${pct(observed)} over the last 12 months. The company page compares this with analysts' and past growth, both faded to year 5.` : "The company page compares this with analysts' and past growth, both faded to year 5." };
}

const RANGE_WORDS: Record<string, string> = {
  "Market Below Bear": "Price below the model's low case", "Within Bear/Base": "Price between the model's low and middle cases",
  "Near Base": "Price near the model's middle case", "Within Base/Bull": "Price between the model's middle and high cases",
  "Market Above Bull": "Price above the model's high case",
};

/** Exact replica of intrinsic_valuation.py _dcf / _dcf_extended for instant 60fps interactive slider feedback. */
export function InteractiveValuationSandbox({ report, inFlow = false }: { report: ValuationReport; inFlow?: boolean }) {
  const money = moneyFormatter(report.company.currency);
  const baseGrowth = assumption(report, "year_1_revenue_growth")?.value;
  const baseMargin = assumption(report, "year_5_fcff_margin")?.value;
  const baseWacc = assumption(report, "wacc")?.value;
  const terminal = Number(assumption(report, "terminal_growth")?.value ?? 0.025);
  const dilution = Number(assumption(report, "annual_dilution")?.value ?? 0.001);
  const extWeight = Number(report.fair_value?.extended_weight ?? 0);
  const observedGrowth = Number(report.fair_value?.observed_growth ?? baseGrowth ?? 0.1);
  const defaultGrowth = extWeight > 0 ? Math.min(observedGrowth, 0.50) : Number(baseGrowth ?? 0.1);
  const defaultMargin = Number(baseMargin ?? 0.2);
  const defaultWacc = Number(baseWacc ?? 0.095);

  const [growth, setGrowth] = useState(defaultGrowth);
  const [margin, setMargin] = useState(defaultMargin);
  const [wacc, setWacc] = useState(defaultWacc);

  const hb = report.historical_base;
  const revenue = Number(hb.latest_annual_revenue ?? 0);
  const currentMargin = Number(hb.fcff_margin ?? defaultMargin);
  const cash = Number(hb.cash ?? 0);
  const debt = Number(hb.debt ?? 0);
  const shares = Number(hb.diluted_shares ?? 0);
  const price = report.company.current_market_price;
  const revSolved = Number(headlineReverse(report).required_year_1_revenue_growth);
  const canSnapToPrice = Number.isFinite(revSolved) && revSolved >= -0.15 && revSolved <= 0.55;
  const fiscalGrowth = valuationFacts(report).fiscalYear;

  // Calibrate unit factor so default sliders match report's exact base value (handles ADR / rounding seamlessly).
  const scenariosAvailable = hasScenarios(report);
  const headlineBase = scenariosAvailable ? headlineFairValues(report).base : null;
  const rawDefault = useMemo(() => computeInteractiveFairValue({
    revenue, currentMargin, cash, debt, shares,
    growth0: defaultGrowth, targetMargin: defaultMargin, wacc: defaultWacc,
    terminalGrowth: terminal, dilution, extendedWeight: extWeight, unitFactor: 1
  }), [revenue, currentMargin, cash, debt, shares, defaultGrowth, defaultMargin, defaultWacc, terminal, dilution, extWeight]);
  const unitFactor = rawDefault && headlineBase && Number.isFinite(headlineBase) && Math.abs(rawDefault) > 1e-6 ? headlineBase / rawDefault : 1;

  const simulated = computeInteractiveFairValue({
    revenue, currentMargin, cash, debt, shares,
    growth0: growth, targetMargin: margin, wacc,
    terminalGrowth: terminal, dilution, extendedWeight: extWeight, unitFactor
  });

  if (!scenariosAvailable || !(revenue > 0) || !(shares > 0)) return null;
  const isModified = Math.abs(growth - defaultGrowth) > 0.001 || Math.abs(margin - defaultMargin) > 0.001 || Math.abs(wacc - defaultWacc) > 0.001;
  const deltaVsPrice = simulated != null && price && price > 0 ? simulated / price - 1 : null;

  return (
    <section className={`valuation-sandbox${inFlow ? " vf-sandbox" : ""}`} id="what-if" aria-label="What if">
      <header>
        {inFlow ? <div /> : <div>
          <span>What if</span>
          <h2>Test what the share price requires</h2>
          <p>Drag any assumption to see how model value compares with today&apos;s market price ({money(price)}). Baseline report figures remain untouched.</p>
        </div>}
        <div className="sandbox-presets">
          {canSnapToPrice ? (
            <button type="button" onClick={() => { setGrowth(revSolved); setMargin(defaultMargin); setWacc(defaultWacc); }}>
              Growth that matches today&apos;s price ({pct(revSolved)})
            </button>
          ) : null}
          {fiscalGrowth != null && Math.abs(fiscalGrowth - defaultGrowth) > 0.005 ? (
            <button type="button" onClick={() => { setGrowth(fiscalGrowth); setMargin(defaultMargin); setWacc(defaultWacc); }}>
              Growth as in the latest fiscal year ({pct(fiscalGrowth)})
            </button>
          ) : null}
          <button type="button" onClick={() => setWacc(Math.max(0.055, defaultWacc - 0.01))}>
            Discount rate 1 point lower
          </button>
          {isModified ? (
            <button type="button" className="reset" onClick={() => { setGrowth(defaultGrowth); setMargin(defaultMargin); setWacc(defaultWacc); }}>
              Reset to model base
            </button>
          ) : null}
        </div>
      </header>
      <div className="sandbox-grid">
        <div className="sandbox-controls">
          <label>
            <div><span>First-year sales growth</span><strong>{pct(growth)}</strong></div>
            <input type="range" min={-0.10} max={0.55} step={0.005} value={growth} onChange={(e) => setGrowth(Number(e.target.value))} />
            <small>Model: {pct(defaultGrowth)}, slowing to {pct(terminal)} by year {extWeight >= 0.5 ? 10 : 5}{Number.isFinite(observedGrowth) ? ` · last 12 months: ${pct(observedGrowth)}` : ""}</small>
          </label>
          <label>
            <div><span title="Free cash flow to the firm as a share of sales">Long-run cash-flow margin</span><strong>{pct(margin)}</strong></div>
            <input type="range" min={0.04} max={0.55} step={0.005} value={margin} onChange={(e) => setMargin(Number(e.target.value))} />
            <small>Model: {pct(defaultMargin)} by year {extWeight >= 0.5 ? 10 : 5} · latest fiscal year: {pct(currentMargin)}</small>
          </label>
          <label>
            <div><span title="Weighted average cost of capital">Discount rate</span><strong>{pct(wacc)}</strong></div>
            <input type="range" min={Math.max(terminal + 0.01, 0.055)} max={0.16} step={0.0025} value={wacc} onChange={(e) => setWacc(Number(e.target.value))} />
            <small>Model: {pct(defaultWacc)} (includes a fixed 4.5% extra return asked of stocks) · long-run growth {pct(terminal)}</small>
          </label>
        </div>
        <div className="sandbox-result">
          <span>{isModified ? "MODEL VALUE WITH YOUR ASSUMPTIONS" : "MODEL VALUE, MIDDLE CASE"}</span>
          <strong>{money(simulated)}</strong>
          {price != null && deltaVsPrice != null ? (
            <p className="neutral">Today&apos;s price is {money(price)}. {Math.abs(deltaVsPrice) < 0.02 ? "These assumptions roughly reproduce it." : inFlow ? `These assumptions give a value ${pct(Math.abs(deltaVsPrice))} ${deltaVsPrice >= 0 ? "above" : "below"} it.` : `These assumptions give a ${deltaVsPrice >= 0 ? "higher" : "lower"} value; ask which assumption the market disagrees with, not how far the price “should” move.`}</p>
          ) : null}
          <small>{extWeight > 0 ? (extWeight >= 0.995 ? "Ten-year forecast, then 2.5% a year." : `Ten-year forecast weighted ${Math.round(extWeight * 100)}%, five-year ${Math.round((1 - extWeight) * 100)}%.`) : "Five years of forecast cash flow, then 2.5% a year."}</small>
        </div>
      </div>
    </section>
  );
}

function FairValueRange({ report, inFlow = false }: { report: ValuationReport; inFlow?: boolean }) {
  const money = moneyFormatter(report.company.currency);
  const params = useSearchParams();
  if (report.validation.status === "FAILED" || (!hasScenarios(report) && !report.fallback?.required_specialized_framework)) return <section className="valuation-framework-state"><ValueBadge value={report.validation.status === "FAILED" ? "FAILED" : "INSUFFICIENT_DATA"} /><h2>Fair value withheld</h2><p>{report.validation.reasons?.join(" ") || report.data_quality.reason}</p><p>Inspect Validation and the historical FCFF reconciliation for diagnostic detail.</p></section>;
  if (!hasScenarios(report)) return <section className="valuation-framework-state"><ValueBadge value="FRAMEWORK_REQUIRED" /><h2>No cash-flow model range for this company type</h2><p>{report.fallback?.why_standard_dcf_is_inappropriate || report.data_quality.reason}</p><dl><div><dt>Company type</dt><dd>{report.company.company_type}</dd></div><div><dt>Required framework</dt><dd>{report.fallback?.required_specialized_framework || report.selected_method}</dd></div><div><dt>Needed for a full residual-income model</dt><dd>{report.fallback?.missing_data?.join(", ") || report.data_quality.missing?.join(", ") || "Unavailable"}</dd></div></dl></section>;
  const values = headlineFairValues(report);
  const { bear, base, bull } = values;
  const price = report.company.current_market_price;
  const phased = report.fair_value?.method === "PHASED";
  const scale = fairValueCoordinates({ bear, base, bull, market: price });
  if (!scale.valid) return <section className="valuation-framework-state"><ValueBadge value="INSUFFICIENT_DATA" /><h2>Fair-value range unavailable</h2><p>Scenario values are missing or not economically ordered.</p></section>;
  const compressed = price != null && bull != null && bear != null && (scale.positions.bull - scale.positions.bear < 24);
  const modelSpan = bull != null && bear != null ? Math.max(bull - bear, 1e-6) : 1;
  const pointLeft = (key: "bear" | "base" | "bull") => compressed && bear != null && values[key] != null ? 8 + ((values[key]! - bear) / modelSpan) * 52 : scale.positions[key];
  const marketLeft = compressed ? 88 : scale.positions.market;
  const rev = headlineReverse(report);
  const filteredReasons = (report.validation.reasons ?? []).filter(
    (r) => !(phased && rev.status === "CONVERGED" && r.toLowerCase().includes("reverse dcf"))
  );
  return <section className="valuation-range-surface" aria-label="Fair value range">
    <header><span title="What the cash-flow model gives under its low, middle and high assumptions. Not a price target.">MODEL RANGE · NOT A TARGET</span><ValueBadge value={report.validation.status} /><small className="valuation-range-words">{RANGE_WORDS[valuationState(report)] ?? valuationState(report)}</small></header>
    {report.validation.status === "PROVISIONAL" ? <p>{filteredReasons.length ? filteredReasons.join(" ") : "Headline 10-year reverse DCF converged; 5-year fixed-horizon check exceeded the 50% Year-1 cap."} <Link href={`/valuation/${report.company.ticker}?${new URLSearchParams({ ...Object.fromEntries(params), view: "validation" })}`}>Inspect validation →</Link></p> : null}
    <div className={`valuation-range-track${compressed ? " is-compressed" : ""}`}>
      <div className="valuation-range-line" />
      {(["bear", "base", "bull"] as const).map((key) => <div className={`valuation-range-point ${key}`} key={key} style={{ left: `${pointLeft(key)}%` }}><i /><span>{key}</span><strong>{money(values[key])}</strong></div>)}
      {price != null ? <div className="valuation-market-marker" style={{ left: `${marketLeft}%` }}><i>▲</i><span>Market {money(price)}{compressed && bull ? ` (${(price / bull).toFixed(1)}× bull)` : ""}</span></div> : null}
    </div>
    <footer><span>Bear {money(bear)}</span><span>Base {money(base)}</span><span>Bull {money(bull)}</span></footer>
    {phased && !inFlow ? <p>{report.fair_value?.reason}</p> : null}
  </section>;
}

// Owner 2026-11-30: one table, three plain columns (the business / the model / the price), the same numbers as the
// flow above, and a note per row on how far the model is from the business. Dilution is compared in half points, not
// three: a 1.7-point gap in the share count is not a match.
function EconomicsModelMarket({ report, inFlow = false }: { report: ValuationReport; inFlow?: boolean }) {
  const f = valuationFacts(report);
  const observedShares = observedDilution(report.historical_base.diluted_share_history);
  const compare = (business: number | null, model: number | null, tolerance: number) =>
    business == null || model == null ? "Not enough data" : Math.abs(business - model) < tolerance ? "Model close to the business" : model > business ? "Model above the business" : "Model below the business";
  const rows = [
    { label: "Sales growth", business: f.observed, businessNote: "last 12 months", model: f.modelY1, modelNote: `first year, then slowing to ${pct(f.terminal)} by year ${f.years} (${pct(f.modelCagr)} a year over five)`,
      price: f.implied5y, priceNote: f.status === "NO_ECONOMIC_SOLUTION" ? "above the model's reach" : `a year for five years (first year ${pct(f.impliedY1)})`, review: compare(f.observed, f.modelY1, 0.02) },
    { label: "Cash-flow margin", business: f.currentMargin, businessNote: "latest fiscal year: after-tax operating profit plus depreciation, minus capital spending, as a share of sales (Financials' free-cash-flow margin is measured from the cash-flow statement, so it can differ)", model: f.targetMargin, modelNote: `by year ${f.years}`,
      price: f.targetMargin, priceNote: "kept at the model's figure", review: compare(f.currentMargin, f.targetMargin, 0.03) },
    { label: "New shares a year", business: observedShares, businessNote: observedShares != null && observedShares < 0 ? `${dilutionPeriod(report.historical_base.diluted_share_history).toLowerCase()} (buybacks)` : dilutionPeriod(report.historical_base.diluted_share_history).toLowerCase(),
      model: f.dilution, modelNote: "every year", price: f.dilution, priceNote: "kept at the model's figure", review: compare(observedShares, f.dilution, 0.005) },
  ];
  return <section className={`valuation-triad${inFlow ? " in-flow" : ""}`}>
    {inFlow ? null : <header><span>Business vs model</span><h2>What the business shows, what the model assumes, what the price needs</h2></header>}
    <div className="valuation-triad-table"><header><span>Measure</span><span>The business</span><span>The model</span><span>The price needs</span><span>Model vs business</span></header>{rows.map((row) => {
      const scale = Math.max(Math.abs(row.business || 0), Math.abs(row.model || 0), Math.abs(row.price || 0), 0.01);
      const cell = (value: number | null, note: string) => <div><b style={{ width: `${Math.max(4, Math.abs((value || 0) / scale) * 100)}%` }} />{pct(value)}<small>{note}</small></div>;
      return <article key={row.label}><strong>{row.label}</strong>{cell(row.business, row.businessNote)}{cell(row.model, row.modelNote)}{cell(row.price, row.priceNote)}<ValueBadge value={row.review} /></article>;
    })}</div>
    <p className="valuation-triad-note">Only sales growth is solved from the price; the margin and share count are held at the model&apos;s figures while solving. The company page reads the price against analysts&apos; and past growth, both slowed to year five.</p>
  </section>;
}

// Gap scan 2026-11-27: the filings give four years of diluted share counts (newest first); the yearly change in them is
// the observed dilution (negative = buybacks shrank the share count).
function shareHistory(raw: unknown): number[] {
  return Array.isArray(raw) ? raw.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0) : [];
}
function observedDilution(raw: unknown): number | null {
  const history = shareHistory(raw);
  if (history.length < 2) return null;
  return Math.pow(history[0] / history[history.length - 1], 1 / (history.length - 1)) - 1;
}
function dilutionPeriod(raw: unknown): string {
  const years = shareHistory(raw).length - 1;
  return years >= 1 ? `Yearly change in diluted shares, last ${years} ${years === 1 ? "year" : "years"}` : "Share count history not in the filings";
}



function DcfWorkspace({ report }: { report: ValuationReport }) {
  const money = moneyFormatter(report.company.currency);
  const tenYearForecast = report.fair_value?.ten_year_forecast;
  const phased = report.fair_value?.method === "PHASED" && Array.isArray(tenYearForecast) && tenYearForecast.length > 0;
  const [horizonMode, setHorizonMode] = useState<"headline" | "five">("headline");
  if (!hasScenarios(report)) return <><FairValueRange report={report} /><FcffReconciliation report={report} /></>;
  const scenarios = report.scenarios as Record<"bear" | "base" | "bull", ScenarioResult>;
  const base = scenarios.base;
  const showingTen = phased && horizonMode === "headline";
  const forecastRows: ForecastRow[] = showingTen ? (tenYearForecast as ForecastRow[]) : base.forecast;

  return <div className="valuation-workspace-page">
    <section className="valuation-section"><header><span>Historical base</span><h2>Operating base and period consistency</h2></header><div className="valuation-kpi-grid">{[["Revenue", money(report.historical_base.latest_annual_revenue)], ["3Y revenue CAGR", pct(report.historical_base.three_year_revenue_cagr)], ["Operating margin", pct(report.historical_base.operating_margin)], ["FCFF margin", pct(report.historical_base.fcff_margin)], ["OCF", money(report.historical_base.operating_cash_flow)], ["Capex", money(report.historical_base.capital_expenditure)], ["Cash", money(report.historical_base.cash)], ["Debt", money(report.historical_base.debt)], ["Shares", sharesFormatter(report.historical_base.diluted_shares)]].map(([k, v]) => <article key={k}><span>{k}</span><strong>{v}</strong></article>)}</div><p>{String(report.historical_base.period_consistency || "Period consistency unavailable.")}</p></section>
    <FcffReconciliation report={report} />
    <section className="valuation-section">
      <header>
        <div>
          <span>Forecast</span>
          <h2>{showingTen ? "Ten-year extended revenue and FCFF path (headline model)" : "Five-year revenue and FCFF path"}</h2>
        </div>
        {phased ? (
          <div className="mkt-horizons" role="tablist" aria-label="Forecast horizon">
            <button type="button" role="tab" aria-selected={showingTen} className={showingTen ? "active" : ""} onClick={() => setHorizonMode("headline")}>10Y Headline ({Math.round((report.fair_value?.extended_weight ?? 1) * 100)}% weight)</button>
            <button type="button" role="tab" aria-selected={!showingTen} className={!showingTen ? "active" : ""} onClick={() => setHorizonMode("five")}>5Y Standard</button>
          </div>
        ) : null}
      </header>
      <ForecastTable rows={forecastRows} currency={report.company.currency} />
    </section>
    <DiscountTerminal report={report} />
    <ScenarioComparison report={report} useHeadline={showingTen} />
  </div>;
}

function FcffReconciliation({ report }: { report: ValuationReport }) {
  const money = moneyFormatter(report.company.currency);
  const r = report.historical_fcff_reconciliation;
  return <section className="valuation-section fcff-reconciliation"><header><span>FCFF reconciliation</span><h2>{humanize(String(r.status || "Unavailable"))}</h2><ValueBadge value={String(r.status || "UNAVAILABLE")} /></header><div className="fcff-bridge">{[["NOPAT", r.nopat], ["+ D&A", r.depreciation_and_amortization], ["- Capex", r.capex], ["− Change in Working Capital", r.change_in_working_capital], ["± Other Adjustments", r.other_adjustments], ["+ SBC Addback", r.sbc_addback], ["= Calculated FCFF", r.calculated_fcff], ["After-tax Interest (CFO bridge)", r.after_tax_interest], ["Operating Cash Flow minus Capex", r.operating_cash_flow_minus_capex], ["Difference vs OCF minus Capex", r.difference_vs_operating_cash_flow_minus_capex], ["CFO-based FCFF", r.cfo_based_fcff], ["Reconciliation Difference", r.reconciliation_difference]].map(([label, value]) => <article key={String(label)}><span>{String(label)}</span><strong>{money(value)}</strong></article>)}</div><p>{String(r.reason || "No reconciliation detail available.")}</p><small>{String(r.sbc_treatment || "")} {String(r.tolerance_policy || "")}</small></section>;
}

function ForecastTable({ rows, currency }: { rows: ForecastRow[]; currency?: string }) {
  const money = moneyFormatter(currency);
  return <div className="valuation-table forecast-table"><header><span>Year</span><span>Revenue Growth</span><span>Revenue</span><span>FCFF Margin</span><span>FCFF</span><span>PV</span></header>{rows.map((row) => <article key={row.year}><strong>Y{row.year}</strong><span>{pct(row.revenue_growth)}</span><span>{money(row.revenue)}</span><span>{pct(row.fcff_margin)}</span><span>{money(row.fcff)}</span><span>{money(row.present_value)}</span></article>)}</div>;
}

function DiscountTerminal({ report }: { report: ValuationReport }) {
  const money = moneyFormatter(report.company.currency);
  if (!hasScenarios(report)) return null;
  const scenarios = report.scenarios as Record<"bear" | "base" | "bull", ScenarioResult>;
  const base = scenarios.base;
  const terminalShare = base.pv_terminal_value / base.enterprise_value;
  return <section className="valuation-section discount-terminal"><header><span>Discount rate / terminal value</span><h2>WACC and terminal dependence</h2></header><div className="valuation-kpi-grid">{[["Risk-free rate", pct(report.discount_rate.risk_free_rate)], ["ERP", pct(report.discount_rate.equity_risk_premium)], ["Beta", number(report.discount_rate.beta)], ["Cost of equity", pct(report.discount_rate.cost_of_equity)], ["After-tax debt", pct(report.discount_rate.after_tax_cost_of_debt)], ["Debt weight", pct(report.discount_rate.debt_weight)], ["WACC", pct(report.discount_rate.wacc)], ["Terminal growth", pct(assumption(report, "terminal_growth")?.value)], ["PV terminal / EV (5Y)", pct(terminalShare)], ["Exit multiple cross-check", `${number(base.exit_multiple)}x`], ["Exit value (5Y)", money(base.exit_fair_value_per_share)], ["Gordon vs exit", money(base.terminal_method_difference)]].map(([k, v]) => <article key={k}><span>{k}</span><strong>{v}</strong></article>)}</div><p>{(report.discount_rate.fallbacks as string[] | undefined)?.length ? `Fallbacks used: ${(report.discount_rate.fallbacks as string[]).join(", ")}` : "No discount-rate fallbacks are used in this benchmark fixture."}</p></section>;
}

function ScenarioComparison({ report, useHeadline = false }: { report: ValuationReport; useHeadline?: boolean }) {
  const money = moneyFormatter(report.company.currency);
  if (!hasScenarios(report)) return null;
  const scenarios = report.scenarios as Record<"bear" | "base" | "bull", ScenarioResult>;
  const headlineVals = headlineFairValues(report);
  return <section className="valuation-section"><header><span>Scenario comparison</span><h2>Assumptions behind Bear / Base / Bull{useHeadline ? " (Headline 10Y blend)" : ""}</h2></header><div className="valuation-table scenario-table"><header><span>Scenario</span><span>Y1 Growth</span><span>Target Margin</span><span>Wacc</span><span>Terminal</span><span>Dilution</span><span>Fair Value</span></header>{(["bear", "base", "bull"] as const).map((name) => {
    const items = report.assumptions[name] as Array<{ name: string; value: number }>;
    const get = (key: string) => items.find((item) => item.name === key)?.value;
    const fv = useHeadline && headlineVals[name] != null ? headlineVals[name] : scenarios[name].fair_value_per_share;
    return <article key={name}><strong>{name}</strong><span>{pct(get("year_1_revenue_growth"))}</span><span>{pct(get("year_5_fcff_margin"))}</span><span>{pct(get("wacc"))}</span><span>{pct(get("terminal_growth"))}</span><span>{pct(get("annual_dilution"))}</span><span>{money(fv)}</span></article>;
  })}</div></section>;
}

function Assumptions({ report }: { report: ValuationReport }) {
  return <section className="valuation-section"><header><span>Assumption inspector</span><h2>Why each base-case number is here</h2></header><div className="assumption-inspector-list">{baseAssumptions(report).map((item) => <article key={item.name}><span>{humanize(item.name)}</span><strong>{item.unit === "multiple" ? `${number(item.value)}x` : item.unit === "decimal" ? pct(item.value) : String(item.value)}</strong><dl><div><dt>Source</dt><dd>{cleanSource(item.source)}</dd></div><div><dt>Basis</dt><dd>{item.basis}</dd></div><div><dt>Confidence</dt><dd>{humanize(item.confidence)}</dd></div><div><dt>Period</dt><dd>{item.period}</dd></div><div><dt>Override</dt><dd>{item.overridden ? "User override" : "Model default"}</dd></div></dl></article>)}</div></section>;
}

/** The solver's raw output, folded under the plain flow for anyone checking the arithmetic. */
function SolverDetails({ report }: { report: ValuationReport }) {
  const money = moneyFormatter(report.company.currency);
  const reverse = headlineReverse(report);
  const bounds = (reverse.search_bounds ?? report.reverse_dcf.search_bounds) as Record<string, number[]> | undefined;
  const rows: Array<[string, string]> = [["Result", humanize(String(reverse.status || "Unavailable"))], ["Solved for", String(reverse.solved_variable || "First-year sales growth")],
    ["First-year growth tried", Array.isArray(bounds?.year_1_revenue_growth) ? `${pct(bounds.year_1_revenue_growth[0])} to ${pct(bounds.year_1_revenue_growth[1])}` : "−20.0% to 50.0%"],
    ["First-year growth found", pct(reverse.required_year_1_revenue_growth)], ["Five-year average", pct(reverse.required_5y_revenue_cagr)],
    ...(reverse.five_year_model_5y_cagr != null ? [["Five-year model's average", pct(reverse.five_year_model_5y_cagr)], ["Ten-year model's first five years", pct(reverse.ten_year_model_first_5y_cagr)]] as Array<[string, string]> : []),
    ["Value at 50% first-year growth", money(reverse.high_case_value)], ["Gap left to the price", money(reverse.residual_per_share)]];
  return <details className="tf-detail"><summary>Solver details</summary><dl className="vf-solver">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{reverse.reason ? <p className="tf-sub">{String(reverse.reason)}</p> : null}</details>;
}

function Sensitivity({ report, cell, fixture = false }: { report: ValuationReport; cell?: string; fixture?: boolean }) {
  const money = moneyFormatter(report.company.currency);
  if (!hasScenarios(report)) return <FairValueRange report={report} />;
  const [rowIndex, colIndex] = (cell || "2-2").split("-").map((part) => Number(part));
  const selected = report.sensitivity.values?.[rowIndex]?.[colIndex];
  const selectedWacc = report.sensitivity.wacc?.[rowIndex];
  const selectedTerminal = report.sensitivity.terminal_growth?.[colIndex];
  return <section className="valuation-section sensitivity-workspace"><header><span>What-if table</span><h2>Discount rate × long-run growth</h2>{report.fair_value?.method === "PHASED" ? <p>This table re-runs the five-year forecast only, so its middle cell ({money(report.sensitivity.values?.[2]?.[2])}) is below the headline middle case ({money(headlineFairValues(report).base)}), which looks ten years out. Read it for how much each point moves the value, not for the level.</p> : null}</header><div className="sensitivity-layout"><div className="sensitivity-matrix"><header><span>WACC \ Terminal</span>{report.sensitivity.terminal_growth?.map((terminal) => <strong key={terminal}>{pct(terminal)}</strong>)}</header>{report.sensitivity.wacc?.map((wacc, r) => <article key={wacc}><strong>{pct(wacc)}</strong>{report.sensitivity.values?.[r]?.map((value, c) => <Link className={r === rowIndex && c === colIndex ? "active" : ""} href={`/valuation/${report.company.ticker}?view=sensitivity&cell=${r}-${c}${fixture ? "&fixture=1" : ""}`} key={`${r}-${c}`}>{money(value)}</Link>)}</article>)}</div><aside className="sensitivity-inspector"><span>Cell inspector</span><h3>{money(selected)}</h3><dl><div><dt>WACC</dt><dd>{pct(selectedWacc)}</dd></div><div><dt>Terminal growth</dt><dd>{pct(selectedTerminal)}</dd></div><div><dt>Delta vs market</dt><dd>{typeof selected === "number" && report.company.current_market_price ? pct(selected / report.company.current_market_price - 1) : "—"}</dd></div></dl><p>{report.sensitivity.calculation}</p></aside></div></section>;
}

function Validation({ report }: { report: ValuationReport }) {
  const checks = Object.entries(report.validation.checks || {});
  return <section className="valuation-section validation-workspace"><header><span>Validation</span><h2>{humanize(report.validation.status)}</h2><ValueBadge value={report.validation.status} /></header><div className="validation-check-grid">{checks.map(([key, check]) => <article key={key}><ValueBadge value={check.passed ? "PASSED" : "PROVISIONAL"} /><strong>{humanize(key)}</strong><p>{check.detail}</p></article>)}</div>{report.validation.reasons?.length ? <div className="valuation-explain-list">{report.validation.reasons.map((reason) => <p key={reason}>{reason}</p>)}</div> : null}</section>;
}

function EvidenceQuality({ report }: { report: ValuationReport }) {
  return <div className="valuation-workspace-page"><section className="valuation-section"><header><span>Data quality</span><h2>{humanize(report.data_quality.status)}</h2></header><p>{report.data_quality.reason}</p><dl className="valuation-quality-dl"><div><dt>As of</dt><dd>{report.company.as_of}</dd></div><div><dt>Financial periods</dt><dd>{Object.values((report.historical_base.period_basis || {}) as Record<string, unknown>).slice(0, 4).join(" / ") || "Unavailable"}</dd></div><div><dt>Fallbacks</dt><dd>{(report.discount_rate.fallbacks as string[] | undefined)?.join(", ") || "None in benchmark fixture"}</dd></div><div><dt>Missing</dt><dd>{report.data_quality.missing?.join(", ") || "None disclosed"}</dd></div></dl></section><Assumptions report={report} /></div>;
}

function FullReport({ report }: { report: ValuationReport }) {
  return <div className="valuation-report-mode"><section><span>Full valuation report</span><h2>{report.company.ticker} intrinsic valuation</h2><p>{report.final_interpretation.text || report.data_quality.reason}</p></section><DcfWorkspace report={report} /><PriceAssumesFlow report={report} solver={<SolverDetails report={report} />} /><Sensitivity report={report} /><Validation report={report} /></div>;
}

export function ValuationResearchPage({ report, view = "overview", dataState = "FIXTURE", from, cell }: { report: ValuationReport; company: CompanyEconomicsPayload | null; view?: ValuationView; dataState?: ResearchDataState; from?: string; cell?: string }) {
  const money = moneyFormatter(report.company.currency);
  if (report.validation.status === "FAILED") report = { ...report, scenarios: {}, sensitivity: {}, reverse_dcf: { status: "VALIDATION_FAILED" }, final_interpretation: { text: `Fair value withheld: ${report.validation.reasons?.join(" ") || report.data_quality.reason || "Critical validation failed."}` } };
  return <ResearchShell active="valuation" ticker={report.company.ticker} dataState={dataState}>
    <div className="valuation-research-surface">
      <header className="valuation-object-header">
        <div>
          <div className="valuation-crumb-row">
            <Link className="valuation-back" href={`/company/${report.company.ticker}`}>← {report.company.ticker} company page</Link>
            <span>VALUATION / {report.company.ticker}{from ? ` · FROM ${from.toUpperCase()}` : ""}</span>
          </div>
          <h1>{report.company.name}</h1>
          <p title={report.selected_method}>Cash-flow model, checked against cash-flow yield and trading multiples</p>
        </div>
        <aside><strong>{money(report.company.current_market_price)}</strong><small>{pricedGrowth(report).headline}</small></aside>
      </header>
      <ViewNav ticker={report.company.ticker} view={view} fixture={dataState === "FIXTURE"} />
      {report.unit_bridge?.note ? <p className="valuation-unit-note">{report.unit_bridge.note} Quoted price {report.unit_bridge.quote_price != null ? `$${report.unit_bridge.quote_price.toFixed(2)}` : "—"}.</p> : null}
      <p className="valuation-meta-strip" role="status"><ValueBadge value={report.validation.status} /> Source: {dataState} · Report as of: {report.company.as_of || "unavailable"} · <Link href={`/company/${report.company.ticker}?view=economics${dataState === "FIXTURE" ? "&fixture=1" : ""}`}>Company Economics →</Link></p>
      {view === "overview" ? <ValuationOverviewFlow report={report} range={<FairValueRange report={report} inFlow />} sandbox={<InteractiveValuationSandbox report={report} inFlow />} comparison={<EconomicsModelMarket report={report} inFlow />} /> : null}
      {view === "economics-model" ? <EconomicsModelMarket report={report} /> : null}
      {view === "dcf" ? <DcfWorkspace report={report} /> : null}
      {view === "assumptions" ? <Assumptions report={report} /> : null}
      {view === "reverse-dcf" ? <PriceAssumesFlow report={report} solver={<SolverDetails report={report} />} /> : null}
      {view === "sensitivity" ? <Sensitivity report={report} cell={cell} fixture={dataState === "FIXTURE"} /> : null}
      {view === "validation" ? <><Validation report={report} /><FcffReconciliation report={report} /></> : null}
      {view === "evidence" ? <EvidenceQuality report={report} /> : null}
      {view === "report" ? <FullReport report={report} /> : null}
    </div>
  </ResearchShell>;
}
