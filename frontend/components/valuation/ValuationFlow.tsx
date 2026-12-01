"use client";

import { useState, type ReactNode } from "react";
import { axisTone, type Tone } from "../../lib/judgment-tone.mjs";
import { gapFromCard } from "../../lib/headline";
import { headlineFairValues, assumption, hasScenarios, type ValuationReport } from "../../lib/valuation-research";
import { GapBar } from "../ui/GapBar";
import { useJudgmentCard, type Card } from "../company/JudgmentCard";
import { Pill, Reading, runState, Step } from "../company/ThesisFlow";

// Valuation pages in the thesis-check style (owner, 2026-11-30: "the flow is new but the two tabs it links to feel old").
// "Valuation and what-if" and "What the price assumes" read top to bottom like the company page: one question per step,
// the same numbers the company card uses, the run of the card's valuation reading, and links to the detail tabs. Nothing
// here is scored; the model range is shown as the model's output, not a target.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function pct(v: number | null | undefined, digits = 1) {
  if (v == null || !Number.isFinite(v)) return "—";
  const r = Number((v * 100).toFixed(digits));
  return r === 0 ? "0%" : `${r < 0 ? "−" : ""}${Math.abs(r).toFixed(digits)}%`;
}
export function moneyIn(currency?: string) {
  const prefix = !currency || currency === "USD" ? "$" : `${currency} `;
  return (v: number | null | undefined) => {
    if (v == null || !Number.isFinite(v)) return "—";
    const size = Math.abs(v), sign = v < 0 ? "−" : "";
    if (size >= 1e12) return `${sign}${prefix}${(size / 1e12).toFixed(2)}T`;
    if (size >= 1e9) return `${sign}${prefix}${(size / 1e9).toFixed(2)}B`;
    if (size >= 1e6) return `${sign}${prefix}${(size / 1e6).toFixed(1)}M`;
    return `${sign}${prefix}${size.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  };
}

/** The reverse DCF behind the headline: the phased (five/ten-year blend) solve when the model is phased. */
export function headlineReverse(report: ValuationReport): Json {
  return report.fair_value?.method === "PHASED" && report.fair_value.reverse_dcf ? report.fair_value.reverse_dcf : report.reverse_dcf;
}

export function isBankReport(report: ValuationReport) {
  return report.data_quality?.status === "BANK_IMPLIED_ROE" || Boolean(report.fallback?.required_specialized_framework);
}

/** Every number both pages quote, read once from the report so the two pages and the company card agree. */
export function valuationFacts(report: ValuationReport) {
  const hb = report.historical_base;
  const fv = report.fair_value;
  const rev = headlineReverse(report);
  const phased = fv?.method === "PHASED";
  const weight = phased ? num(fv?.extended_weight) ?? 1 : 0;
  const latestRevenue = num(hb.latest_annual_revenue);
  const tenRows = fv?.ten_year_forecast ?? [];
  const fiveRows = hasScenarios(report) ? (report.scenarios as Record<string, { forecast: Array<{ revenue: number; revenue_growth: number }> }>).base.forecast : [];
  const cagr = (revenue: number | null | undefined) => latestRevenue && revenue ? Math.pow(revenue / latestRevenue, 1 / 5) - 1 : null;
  const tenCagr = cagr(tenRows[4]?.revenue), fiveCagr = cagr(fiveRows[4]?.revenue);
  const modelCagr = phased ? (tenCagr != null && fiveCagr != null ? (1 - weight) * fiveCagr + weight * tenCagr : tenCagr) : fiveCagr;
  const prior = num(hb.prior_annual_revenue);
  return {
    price: report.company.current_market_price,
    status: String(rev.status ?? "UNAVAILABLE"),
    implied5y: num(rev.required_5y_revenue_cagr),
    impliedY1: num(rev.required_year_1_revenue_growth),
    highCaseValue: num(rev.high_case_value) ?? num(report.reverse_dcf?.high_case_value),
    fiveYearHigh: num(report.reverse_dcf?.high_case_value),
    fiveYearStatus: String(report.reverse_dcf?.status ?? ""),
    observed: num(fv?.observed_growth) ?? num(hb.current_provider_revenue_growth),
    growthBasis: typeof (fv as Json | undefined)?.growth_basis === "string" ? String((fv as Json).growth_basis) : null,
    fiscalYear: num(fv?.growth_inputs?.fiscal_year_growth) ?? (latestRevenue && prior ? latestRevenue / prior - 1 : null),
    threeYear: num(hb.three_year_revenue_cagr),
    // Phased: the ten-year model's weight rises from 0 at the type's growth cap to 1 at cap + band. Quote the model that
    // carries most of the weight, so a 7% ten-year weight is not described as a ten-year forecast.
    phased, weight, years: phased && weight >= 0.5 ? 10 : 5,
    typeCap: num(fv?.type_cap) ?? num(fv?.cap),
    band: num((fv as Json | undefined)?.phase_in_band) ?? 0.1,
    fiveY1: num(fiveRows[0]?.revenue_growth) ?? num(assumption(report, "year_1_revenue_growth")?.value),
    tenY1: num(tenRows[0]?.revenue_growth),
    modelY1: phased && weight >= 0.5 ? num(tenRows[0]?.revenue_growth) : num(fiveRows[0]?.revenue_growth) ?? num(assumption(report, "year_1_revenue_growth")?.value),
    modelCagr,
    currentMargin: num(hb.fcff_margin),
    targetMargin: num(assumption(report, "year_5_fcff_margin")?.value),
    wacc: num(assumption(report, "wacc")?.value),
    terminal: num(assumption(report, "terminal_growth")?.value) ?? 0.025,
    dilution: num(assumption(report, "annual_dilution")?.value),
    shares: num(hb.diluted_shares),
    netDebt: num(hb.debt) != null && num(hb.cash) != null ? num(hb.debt)! - num(hb.cash)! : null,
    values: hasScenarios(report) ? headlineFairValues(report) : null,
    spreadSource: String(obj((report as unknown as Json).scenario_spreads).source ?? ""),
  };
}
type Facts = ReturnType<typeof valuationFacts>;

function cardBits(card: Card | null) {
  const axis = card?.axes.valuation;
  const d = axis?.detail ?? {};
  const band = obj(d.growth_band);
  return {
    axis, bank: obj(d.bank_implied_roe),
    consensus: num(band.consensus_2y), consensusFaded: num(band.consensus_2y_faded),
    history: num(band.history_3y), historyFaded: num(band.history_3y_faded),
    run: card ? runState(card.history?.valuation, card.generated_on) : null,
  };
}

function ValuationReading({ card }: { card: Card | null }) {
  const axis = card?.axes.valuation;
  return axis ? <Reading tone={axisTone("valuation", axis.state) as Tone}>{axis.state}</Reading> : <Reading tone="unknown">Reading the company card…</Reading>;
}

/** Step 1 on both pages: the price's assumption against the business, in the company card's own terms. */
function PriceAssumesLine({ facts, card, money }: { facts: Facts; card: Card | null; money: (v: number | null | undefined) => string }) {
  const c = cardBits(card);
  if (facts.status === "NO_ECONOMIC_SOLUTION") return <>
    <p>At {money(facts.price)} the price is above anything the cash-flow model reaches: even 50% sales growth in the first year gives {money(facts.highCaseValue)} a share.</p>
    <p className="tf-sub">So no growth rate can be named. Sales grew {pct(facts.observed)} over the last 12 months.</p>
  </>;
  if (facts.implied5y == null) return <p>The model could not solve for the growth today&apos;s price needs.</p>;
  return <>
    <p>At {money(facts.price)} the price assumes sales {facts.implied5y < -0.0005 ? "shrink" : "grow"} <b>{pct(Math.abs(facts.implied5y))} a year for the next five years</b>.</p>
    {card ? <GapBar gap={gapFromCard(card as unknown as Json)} /> : null}
    <ul className="tf-list vf-compare">
      {c.consensus != null ? <li><b>Analysts</b> expect {pct(c.consensus)} a year for two years{c.consensusFaded != null ? `; slowed in a straight line to 2.5% by year five, that averages ${pct(c.consensusFaded)} a year` : ""}.</li> : null}
      {c.history != null ? <li><b>Past three years</b> {pct(c.history)} a year{c.historyFaded != null ? `; slowed the same way, ${pct(c.historyFaded)} a year` : ""}.</li> : null}
      <li><b>Last 12 months</b> {pct(facts.observed)}{facts.fiscalYear != null ? `; latest fiscal year ${pct(facts.fiscalYear)}` : ""}.</li>
    </ul>
    <p className="tf-sub">Fast growth usually slows, so the company page compares the price with these slowed figures (the green band), not with the last 12 months alone.{facts.implied5y > 0.02 ? ` The price needs the full ${pct(facts.implied5y)} every year.` : " Here the price needs almost no growth at all."}</p>
  </>;
}

// ---------------------------------------------------------------------------------------------------------------
// Banks: no cash-flow model. The price is read as the return on equity it needs (justified price-to-book).

type Bank = { price_to_book?: number; latest_roe?: number; implied_roe?: number; cost_of_equity?: number; long_run_growth?: number };

function bankOf(card: Card | null): Bank | null {
  const b = cardBits(card).bank as Bank;
  return typeof b.implied_roe === "number" && typeof b.latest_roe === "number" ? b : null;
}

function BankLine({ bank, price, money }: { bank: Bank; price: number | null; money: (v: number | null | undefined) => string }) {
  const gap = bank.implied_roe! - bank.latest_roe!;
  const reading = Math.abs(gap) <= 0.02 ? "roughly what the bank earns" : gap > 0 ? "more than the bank earns" : "less than the bank earns";
  return <>
    <p>At {money(price)} the price assumes the bank earns <b>{pct(bank.implied_roe)} on its equity, year after year</b>. It earned {pct(bank.latest_roe)} in the latest year: {reading}.</p>
    <GapBar gap={{ implied: null, refLow: null, refHigh: null, impliedRoe: bank.implied_roe, latestRoe: bank.latest_roe }} />
  </>;
}

/** Fair price-to-book = (ROE − g) / (cost of equity − g); value = book per share × that. */
function BankWhatIf({ bank, price, money }: { bank: Bank; price: number | null; money: (v: number | null | undefined) => string }) {
  const g = bank.long_run_growth ?? 0.025, pb = bank.price_to_book ?? null;
  const book = price != null && pb ? price / pb : null;
  const [roe, setRoe] = useState(bank.latest_roe ?? 0.12);
  const [coe, setCoe] = useState(bank.cost_of_equity ?? 0.1);
  if (book == null) return <p className="tf-sub">Book value per share is not on file, so there is no what-if.</p>;
  const value = coe > g ? book * (roe - g) / (coe - g) : null;
  return <div className="valuation-sandbox vf-sandbox">
    <div className="sandbox-grid">
      <div className="sandbox-controls">
        <label><div><span>Return on equity, long run</span><strong>{pct(roe)}</strong></div>
          <input type="range" min={0.04} max={0.3} step={0.0025} value={roe} onChange={(e) => setRoe(Number(e.target.value))} />
          <small>Latest year: {pct(bank.latest_roe)} · price needs: {pct(bank.implied_roe)}</small></label>
        <label><div><span>Cost of equity</span><strong>{pct(coe)}</strong></div>
          <input type="range" min={Math.max(g + 0.01, 0.06)} max={0.16} step={0.0025} value={coe} onChange={(e) => setCoe(Number(e.target.value))} />
          <small>Model: {pct(bank.cost_of_equity)} · long-run growth {pct(g)}</small></label>
      </div>
      <div className="sandbox-result">
        <span>VALUE AT THESE ASSUMPTIONS</span>
        <strong>{money(value)}</strong>
        <p className="neutral">Today&apos;s price is {money(price)} ({pb!.toFixed(2)}× book value of {money(book)} a share).</p>
        <small>Fair price-to-book = (return on equity − {pct(g)}) ÷ (cost of equity − {pct(g)}).</small>
      </div>
    </div>
  </div>;
}

// ---------------------------------------------------------------------------------------------------------------

/** Valuation and what-if: what the price assumes → what the model gives → what if → where the model differs. */
export function ValuationOverviewFlow({ report, range, sandbox, comparison }: { report: ValuationReport; range: ReactNode; sandbox: ReactNode; comparison: ReactNode }) {
  const ticker = report.company.ticker;
  const { card } = useJudgmentCard(ticker);
  const money = moneyIn(report.company.currency);
  const facts = valuationFacts(report);
  const c = cardBits(card);
  const root = `/valuation/${ticker}`;
  const bank = isBankReport(report);
  const bankRead = bankOf(card);

  return <section className="thesis-flow valuation-flow" aria-label="Valuation and what-if">
    <p className="tf-intro">{bank ? "Top to bottom: what today's price assumes about the bank's return on equity, why there is no cash-flow model, and what the value is at other assumptions." : "Three questions, top to bottom: what today's price assumes, what the cash-flow model gives on its own assumptions, and which assumption would have to change. The model's values are not price targets."}</p>
    <ol className="tf-steps">
      <Step n={1} title="What the price assumes" status={c.run ? <Pill state={c.run} /> : null} reading={<ValuationReading card={card} />}
        links={[["How this number is worked out", `${root}?view=reverse-dcf&from=company`], ["Company thesis check", `/company/${ticker}`]]}>
        {bank ? (bankRead ? <BankLine bank={bankRead} price={facts.price} money={money} /> : <p className="tf-sub">Reading the bank&apos;s return on equity…</p>)
          : <PriceAssumesLine facts={facts} card={card} money={money} />}
      </Step>

      <Step n={2} title={bank ? "Why there is no cash-flow model" : "What the model gives on its own assumptions"} status={null}
        reading={facts.values ? <Reading tone="unknown">Middle case {money(facts.values.base)} · today {money(facts.price)}</Reading> : null}
        links={facts.values ? [["Cash-flow model, year by year", `${root}?view=dcf`], ["Why each assumption", `${root}?view=assumptions`], ["Checks", `${root}?view=validation`]] : [["Checks", `${root}?view=validation`]]}>
        {facts.values ? <ModelPath facts={facts} /> : <p>{bank ? "Banks are not valued on cash flow: deposits and loans are the business, so the cash-flow model does not apply. The bank is read by the return on equity its price needs (step 1)." : report.fallback?.why_standard_dcf_is_inappropriate ?? report.data_quality.reason}</p>}
        {bank ? null : range}
      </Step>

      <Step n={3} title="What if" status={null} reading={null}
        links={facts.values ? [["What-if table: discount rate × long-run growth", `${root}?view=sensitivity`]] : []}>
        <p className="tf-sub">{bank ? "Change the long-run return on equity or the cost of equity and see the value next to today's price." : "Change one assumption at a time and see the model's value next to today's price. When they differ, the useful question is which assumption the market sees differently, not how far the price should move."}</p>
        {bank ? (bankRead ? <BankWhatIf bank={bankRead} price={facts.price} money={money} /> : null) : sandbox}
      </Step>

      {facts.values ? <Step n={4} title="Where the model differs from the business" status={null} reading={null}
        links={[["Business vs model", `${root}?view=economics-model`]]}>
        {comparison}
      </Step> : null}
    </ol>
  </section>;
}

function ModelPath({ facts }: { facts: Facts }) {
  const tenShare = Math.round(facts.weight * 100);
  const cap = facts.typeCap != null ? `${pct(facts.typeCap, 0)} a year, the limit a five-year forecast uses for this type of company` : "the five-year limit for this type of company";
  const capped = facts.observed != null && facts.tenY1 != null && facts.tenY1 < facts.observed - 0.005;
  const why = !facts.phased ? null
    : facts.weight >= 0.995 ? `Sales grew ${pct(facts.observed)} over the last 12 months, well above ${cap}, so the model looks ten years out.`
      : `Sales grew ${pct(facts.observed)} over the last 12 months, ${facts.observed != null && facts.typeCap != null && facts.observed - facts.typeCap < 0.02 ? "just" : ""} above ${cap}. The ten-year forecast gets more weight the further growth is above that limit (full weight at ${pct((facts.typeCap ?? 0) + facts.band, 0)}), so here it counts ${tenShare}% and the five-year forecast ${100 - tenShare}%.`;
  return <>
    {facts.phased && facts.weight < 0.995
      ? <p>Middle case, two forecasts blended: the five-year one ({100 - tenShare}%) starts sales growth at {pct(facts.fiveY1)} and slows it to about {pct(facts.terminal)} by year 5; the ten-year one ({tenShare}%) starts at {pct(facts.tenY1)}{capped ? ` (the last 12 months' ${pct(facts.observed)}, capped at 50%)` : ""} and slows to {pct(facts.terminal)} by year 10. Together about {pct(facts.modelCagr)} a year over the first five. The cash-flow margin moves from {pct(facts.currentMargin)} to {pct(facts.targetMargin)}; future cash is discounted at {pct(facts.wacc)} a year.</p>
      : <p>Middle case: sales growth starts at {pct(facts.modelY1)}{facts.phased ? (capped ? ` (the last 12 months' ${pct(facts.observed)}, capped at 50%)` : " (the last 12 months)") : ""} and slows in a straight line to {pct(facts.terminal)} by year {facts.years}, about {pct(facts.modelCagr)} a year over the first five; the cash-flow margin moves from {pct(facts.currentMargin)} to {pct(facts.targetMargin)}; future cash is discounted at {pct(facts.wacc)} a year.</p>}
    <p className="tf-sub">
      {why ? `${why} ` : ""}
      {facts.spreadSource === "COMPANY_HISTORY" ? "Low and high cases move growth and margin by the company's own past swings." : "Low and high cases move growth, margin and discount rate by set steps."}
    </p>
  </>;
}

/** What the price assumes: the answer → how it is worked out → why this model → what moves it. */
export function PriceAssumesFlow({ report, solver }: { report: ValuationReport; solver: ReactNode }) {
  const ticker = report.company.ticker;
  const { card } = useJudgmentCard(ticker);
  const money = moneyIn(report.company.currency);
  const facts = valuationFacts(report);
  const c = cardBits(card);
  const root = `/valuation/${ticker}`;
  const bank = isBankReport(report);
  const bankRead = bankOf(card);

  if (bank) return <section className="thesis-flow valuation-flow" aria-label="What the price assumes">
    <ol className="tf-steps">
      <Step n={1} title="The answer" status={c.run ? <Pill state={c.run} /> : null} reading={<ValuationReading card={card} />}
        links={[["Valuation and what-if", `${root}?view=overview`], ["Company thesis check", `/company/${ticker}`]]}>
        {bankRead ? <BankLine bank={bankRead} price={facts.price} money={money} /> : <p className="tf-sub">Reading the bank&apos;s return on equity…</p>}
      </Step>
      {bankRead ? <Step n={2} title="How it is worked out" status={null} reading={null} links={[]}>
        <ol className="vf-how">
          <li>Today&apos;s price is {bankRead.price_to_book?.toFixed(2)}× the bank&apos;s book value (its equity per share).</li>
          <li>A bank that earns exactly its cost of equity ({pct(bankRead.cost_of_equity)}) is worth 1× book. Every point it earns above that is worth more, growing at {pct(bankRead.long_run_growth)} a year.</li>
          <li>Fair price-to-book = (return on equity − growth) ÷ (cost of equity − growth). Solving for the return on equity at today&apos;s price-to-book gives {pct(bankRead.implied_roe)}.</li>
        </ol>
        <p className="tf-sub">Only one year of return on equity is on file, so the comparison is with the latest year, not an average.</p>
      </Step> : null}
    </ol>
  </section>;

  const noSolution = facts.status === "NO_ECONOMIC_SOLUTION";
  return <section className="thesis-flow valuation-flow" aria-label="What the price assumes">
    <ol className="tf-steps">
      <Step n={1} title="The answer" status={c.run ? <Pill state={c.run} /> : null} reading={<ValuationReading card={card} />}
        links={[["Company thesis check", `/company/${ticker}`]]}>
        <PriceAssumesLine facts={facts} card={card} money={money} />
      </Step>

      <Step n={2} title="How it is worked out" status={null} reading={null}
        links={[["Cash-flow model, year by year", `${root}?view=dcf`], ["Why each assumption", `${root}?view=assumptions`]]}>
        <ol className="vf-how">
          <li>Start from today&apos;s price, {money(facts.price)} a share{facts.shares ? ` (${(facts.shares / 1e9).toFixed(2)}B shares` : ""}{facts.shares && facts.netDebt != null ? `, ${facts.netDebt >= 0 ? "net debt" : "net cash"} ${money(Math.abs(facts.netDebt))})` : facts.shares ? ")" : ""}.</li>
          <li>Keep the model&apos;s other assumptions as they are: cash-flow margin moving to {pct(facts.targetMargin)}, discount rate {pct(facts.wacc)}, long-run growth {pct(facts.terminal)}, new shares {pct(facts.dilution)} a year.</li>
          {noSolution
            ? <li>Try every first-year sales growth from −20% to 50%. Even 50%, slowing to {pct(facts.terminal)} by year {facts.years}, gives {money(facts.highCaseValue)} a share, below today&apos;s price. So there is no growth answer.</li>
            : <li>Find the first-year sales growth at which the model&apos;s value equals the price: <b>{pct(facts.impliedY1)}</b>, then slowing in a straight line to {pct(facts.terminal)} by year {facts.years}.</li>}
          {noSolution ? null : <li>Averaged over the first five years, that path is <b>{pct(facts.implied5y)} a year</b>: the number in step 1 and on the company page. The model&apos;s own middle case averages {pct(facts.modelCagr)}.</li>}
        </ol>
      </Step>

      {facts.phased ? <Step n={3} title={facts.weight >= 0.5 ? "Why a ten-year forecast" : "Why two forecasts are blended"} status={null} reading={null} links={[]}>
        <p>Sales grew {pct(facts.observed)} over the last 12 months, above the {pct(facts.typeCap, 0)} a year a five-year forecast uses for this type of company. Five years can be too short for growth that fast to slow down, so a ten-year forecast is blended in: it gets more weight the further growth is above that limit (full weight at {pct((facts.typeCap ?? 0) + facts.band, 0)}). Here it counts {Math.round(facts.weight * 100)}%{facts.weight < 0.995 ? ` and the five-year forecast ${Math.round((1 - facts.weight) * 100)}%` : ""}.</p>
        {facts.fiveYearStatus === "NO_ECONOMIC_SOLUTION" && facts.fiveYearHigh != null ? <p className="tf-sub">On the five-year forecast alone, even 50% first-year growth gives {money(facts.fiveYearHigh)} a share, below today&apos;s price.</p> : null}
      </Step> : null}

      <Step n={facts.phased ? 4 : 3} title="What would change the answer" status={null} reading={null}
        links={[["Try it in what-if", `${root}?view=overview#what-if`], ["What-if table", `${root}?view=sensitivity`]]}>
        <ul className="tf-list">
          <li><b>Higher cash-flow margin</b> or a <b>lower discount rate</b>: each future dollar is worth more, so the price needs less growth.</li>
          <li><b>Lower margin</b>, a <b>higher discount rate</b> or <b>more new shares</b>: the price needs more growth.</li>
          <li>The discount rate uses a fixed {pct(num(report.discount_rate.equity_risk_premium) ?? 0.045)} extra return asked of stocks. If the market asks less, the same price needs less growth.</li>
        </ul>
        {solver}
      </Step>
    </ol>
  </section>;
}
