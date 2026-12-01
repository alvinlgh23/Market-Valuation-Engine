"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { axisTone, TONE_GLYPH, type Tone } from "../../lib/judgment-tone.mjs";
import { AGREE, AXIS_LABEL, CompanyHero, useJudgmentCard, ValueRange, type Card, type ReadingRun } from "./JudgmentCard";
import { PriceDriversPanel } from "./PriceDrivers";
import { OperatingSignals, type Operating } from "./StoredProfileReads";

// Thesis-check flow (owner-approved 2026-11-30). The company overview reads top to bottom like an investor checking a
// thesis: what the price assumes, whether the business is delivering it, what changed, what moved the price, and what
// would break it. Every reading is the judgment card's own; the only thing added is each reading's run from the
// recorded cards (engine reading_history): "same since <date>" or "changed <date>, was <reading>". No step is scored,
// and the six-axis card stays below, separate.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

function pct(v: number | null, digits = 0, signed = true) {
  if (v == null) return "—";
  const r = Number((v * 100).toFixed(digits));
  if (r === 0) return "0%";
  return `${r < 0 ? "−" : signed ? "+" : ""}${Math.abs(r).toFixed(digits)}%`;
}
function pts(v: number | null) {
  if (v == null) return "—";
  const r = Number((v * 100).toFixed(1));
  return r === 0 ? "0 pts" : `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(1)} pts`;
}
function money(v: number | null) {
  return v == null ? "—" : `$${v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 })}`;
}
function day(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value ?? "—";
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** A reading that changed within this many days of the card shows as changed; older runs show "same since". */
const RECENT_DAYS = 7;
const KIND_WORDS: Record<string, string> = {
  noise: "company part within its normal range", watch: "some company-specific move", fundamentals: "company move with estimates following",
  company: "company move, estimates not following", unknown: "not scored",
};

export type RunState = { kind: "same" | "changed" | "rules" | "none"; text: string; detail?: string };

/** "Same since", "changed", or "rules changed" for one recorded reading; words only, from the stored run. */
export function runState(run: ReadingRun | undefined, today: string, words: (state: string) => string = (s) => s): RunState {
  if (!run) return { kind: "none", text: "No history yet" };
  const prev = run.previous;
  const recent = prev != null && daysBetween(run.since, today) <= RECENT_DAYS;
  if (recent && prev.origin === "RULES") return { kind: "rules", text: `Rules updated ${day(run.since)}`, detail: `Was “${words(prev.state)}” until ${day(prev.last_shown)}; the card's rules changed, not the company.` };
  if (recent) return { kind: "changed", text: `Changed ${day(run.since)}`, detail: `Was “${words(prev.state)}” until ${day(prev.last_shown)}.${prev.origin === "UNKNOWN" ? " Recorded before rule versions were kept, so a rule change cannot be ruled out." : ""}` };
  if (run.since === today && !run.last_checked) return { kind: "none", text: "First check today" };
  return {
    kind: "same",
    text: run.since_first_record ? `Same since records began, ${day(run.since)}` : `Same since ${day(run.since)}`,
    detail: prev ? `Before that: “${words(prev.state)}” until ${day(prev.last_shown)}.` : undefined,
  };
}

export function Pill({ state }: { state: RunState }) {
  return <span className={`tf-pill is-${state.kind}`} title={state.detail}>{state.text}</span>;
}

export function Reading({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <strong className={`tf-reading tone-${tone}`}><em aria-hidden>{TONE_GLYPH[tone]}</em>{children}</strong>;
}

export function Step({ n, title, status, reading, children, links, detail }: {
  n: number; title: string; status: ReactNode; reading: ReactNode; children?: ReactNode; links: Array<[string, string]>; detail?: ReactNode;
}) {
  return <li className="tf-step">
    <span className="tf-n" aria-hidden>{String(n).padStart(2, "0")}</span>
    <div className="tf-body">
      <header><h3>{title}</h3>{status}</header>
      {reading}
      {children}
      {detail}
      <nav className="tf-links" aria-label={`${title}: detail`}>{links.map(([label, href]) => <Link key={href} href={href} scroll={href.startsWith("#") ? false : undefined}>{label} →</Link>)}</nav>
    </div>
  </li>;
}

function valuationLine(card: Card): string {
  const d = card.axes.valuation?.detail ?? {};
  const implied = num(d.implied_5y_revenue_cagr);
  const band = obj(d.growth_band);
  const bank = obj(d.bank_implied_roe);
  if (num(bank.implied_roe) != null && num(bank.latest_roe) != null) {
    return `At ${money(num(d.price))} the price assumes a ${pct(num(bank.implied_roe), 1, false)} return on equity; the bank earned ${pct(num(bank.latest_roe), 1, false)} in the latest year.`;
  }
  if (implied != null) {
    const refs = [num(band.consensus_2y_faded), num(band.history_3y_faded)].filter((v): v is number => v != null).sort((a, b) => a - b);
    const shows = refs.length ? ` Analysts' estimates and past growth, both faded to year 5, show ${pct(refs[0])}${refs.length > 1 && Math.abs(refs[1] - refs[0]) >= 0.005 ? ` to ${pct(refs[1])}` : ""}.` : "";
    const verb = implied < -0.0005 ? `shrink ${pct(-implied, 1, false)}` : `grow ${pct(implied)}`;   // CRM 2026-12-01: −0.6%
    return `At ${money(num(d.price))} the price assumes sales ${verb} a year for five years.${shows}`;
  }
  return card.axes.valuation?.evidence?.[0] ?? card.axes.valuation?.missing?.[0] ?? "No single valuation reading.";
}

function quarterLine(card: Card): string | null {
  const q = obj(card.axes.fundamentals?.detail?.quarterly);
  if (q.status !== "AVAILABLE") return null;
  const parts = [
    num(q.revenue_yoy) != null ? `sales ${pct(num(q.revenue_yoy))} y/y` : null,
    num(q.operating_margin) != null ? `operating margin ${pct(num(q.operating_margin), 0, false)} (${pts(num(q.margin_change))} y/y)` : null,
    num(q.eps_surprise) != null ? `EPS ${pct(num(q.eps_surprise))} against the forecast${q.eps_surprise_outsized ? " (gap this large usually means a one-off item)" : ""}` : null,
  ].filter(Boolean);
  const unfiled = str(q.newer_results_unfiled);
  const stale = unfiled ? ` Newer results were reported (${day(unfiled)}) but are not in the statements yet, so this is the quarter before.` : "";
  return parts.length ? `Quarter to ${day(str(q.quarter))}: ${parts.join(", ")}.${stale}` : null;
}

/** Without a quarterly read (banks), the filed operating lines and the card's sales-growth sentence, not the raw rule trace. */
function noQuarterLine(card: Card): string {
  const operating = card.operating as Operating | undefined;
  const signals = operating?.status === "AVAILABLE" ? operating.signals : [];
  const filed = signals.length ? `From filings to ${day(signals[0].as_of)}: ${signals.map((s) => `${s.label.toLowerCase()} ${pct(s.change)} (${s.reading.toLowerCase()})`).join(", ")}.` : null;
  const growth = card.axes.fundamentals?.evidence?.find((line) => /growth/i.test(line) && /\d/.test(line));
  return [filed, growth].filter(Boolean).join(" ") || "No quarterly reading in the stored filings.";
}

export function ThesisFlow({ card, ticker }: { card: Card; ticker: string }) {
  const today = card.generated_on;
  const history = card.history ?? {};
  const base = `/company/${ticker}`;
  const axisRun = (axis: string) => runState(history[axis], today);
  const fundamentals = card.axes.fundamentals;
  const valuation = card.axes.valuation;
  const expectations = card.axes.expectations;
  const ed = expectations?.detail ?? {};
  const trend = obj(ed.eps_trend_next_year);
  const eps90 = num(trend.current) != null && num(trend["90daysAgo"]) ? num(trend.current)! / num(trend["90daysAgo"])! - 1 : null;
  const conclusion = obj(card.conclusion);
  const agree = AGREE[str(conclusion.agreement) ?? ""] ?? null;
  const operating = card.operating as Operating | undefined;
  const w3 = card.attribution?.windows?.["3M"];
  const priceRun = runState(history.price_reading, today, (kind) => KIND_WORDS[kind] ?? kind);

  // Step 3: every axis whose reading changed recently, with where the change came from.
  const changed = Object.keys(card.axes)
    .map((axis) => ({ axis, state: axisRun(axis) }))
    .filter((item) => item.state.kind === "changed" || item.state.kind === "rules");
  const companyChanges = changed.filter((item) => item.state.kind === "changed");
  const lastChecked = Object.values(history).map((run) => run?.last_checked).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;
  const step3: RunState = !Object.keys(history).length ? { kind: "none", text: "No history yet" }
    : companyChanges.length ? { kind: "changed", text: `${companyChanges.length} reading${companyChanges.length > 1 ? "s" : ""} changed` }
      : changed.length ? { kind: "rules", text: "Only the rules changed" }
        : { kind: "same", text: `No reading changed in ${RECENT_DAYS} days` };
  const review = obj(obj(card.ai).review);
  const reviewNotes = arr(review.notes).length;
  const quarter = str(obj(fundamentals?.detail?.quarterly).quarter);
  const nextEarnings = card.next_catalysts.earnings;
  const lastEarnings = card.next_catalysts.last_earnings ?? null;

  // Step 5: the card's own falsification lines, contradictions and missing inputs.
  const tests = card.falsification ?? [];
  const missing = Object.entries(card.axes).flatMap(([name, axis]) => axis.missing.map((item) => `${AXIS_LABEL[name] ?? name}: ${item}`));

  return <section className="thesis-flow" aria-label="Thesis check">
    <CompanyHero card={card} />
    <p className="tf-intro">Check the thesis top to bottom. Each step shows the card&apos;s reading and whether it is the same as on the last recorded card{lastChecked ? ` (${day(lastChecked)})` : ""}. Nothing here is scored.</p>
    <ol className="tf-steps">
      <Step n={1} title="What the price assumes" status={<Pill state={axisRun("valuation")} />}
        reading={valuation ? <Reading tone={axisTone("valuation", valuation.state) as Tone}>{valuation.state}</Reading> : <Reading tone="unknown">No reading</Reading>}
        links={[["Valuation and what-if", `/valuation/${ticker}?view=overview&from=company`], ["What the price assumes", `/valuation/${ticker}?view=reverse-dcf&from=company`]]}
        detail={<details className="tf-detail"><summary>Model range</summary><ValueRange card={card} /></details>}>
        <p>{valuationLine(card)}</p>
      </Step>

      <Step n={2} title="Is the business delivering it" status={<Pill state={axisRun("fundamentals")} />}
        reading={fundamentals ? <Reading tone={axisTone("fundamentals", fundamentals.state) as Tone}>{fundamentals.state}</Reading> : <Reading tone="unknown">No reading</Reading>}
        links={[["Economic map", `${base}?view=economics`], ["Financials", `${base}?view=financials`]]}
        detail={operating?.status === "AVAILABLE" ? <details className="tf-detail"><summary>Operating signals <small>{operating.summary}</small></summary><OperatingSignals operating={operating} /></details> : null}>
        <p>{quarterLine(card) ?? noQuarterLine(card)}</p>
        {str(obj(conclusion.short).business) ? <p className="tf-sub">Card&apos;s business read: {String(obj(conclusion.short).business).toLowerCase()}; analysts: {String(expectations?.state ?? "estimates unavailable").toLowerCase()}.</p> : null}
      </Step>

      <Step n={3} title="What changed since the last check" status={<Pill state={step3} />}
        reading={null}
        links={[["Analysts and money flow", `${base}?view=positioning`], ["Evidence", `${base}?view=evidence`]]}>
        <ul className="tf-list">
          {changed.length ? changed.map(({ axis, state }) => <li key={axis} className={`is-${state.kind}`}><b>{AXIS_LABEL[axis] ?? axis}</b> now “{card.axes[axis].state}”. {state.detail}</li>)
            : <li>No reading changed{lastChecked ? ` since the last recorded card (${day(lastChecked)})` : ""}.</li>}
          <li><b>Estimates</b> {num(ed.revisions_up_30d) != null ? `${num(ed.revisions_up_30d)} up, ${num(ed.revisions_down_30d) ?? 0} down in 30 days` : "revisions unavailable"}{eps90 != null ? `; next-year EPS estimate ${pct(eps90, 1)} in 90 days` : ""}.</li>
          <li><b>Filings</b> {quarter ? `latest quarter on file ended ${day(quarter)}` : "no quarterly filing read"}{lastEarnings ? `; last reported ${day(lastEarnings)}` : ""}{nextEarnings ? `; next earnings ${day(nextEarnings)}` : ""}.</li>
          {reviewNotes ? <li><b>Filing review</b> {reviewNotes} AI note{reviewNotes > 1 ? "s" : ""} on the latest filing, in the card&apos;s AI write-up below (not counted in any reading).</li> : null}
        </ul>
      </Step>

      <Step n={4} title="What moved the price" status={<Pill state={priceRun} />}
        reading={card.price_reading ? <Reading tone={card.price_reading.kind === "noise" ? "unknown" : "mixed"}>{card.price_reading.label}</Reading> : <Reading tone="unknown">No price split</Reading>}
        links={[["Price split, 1 and 3 months", `${base}?view=positioning`]]}
        detail={card.price_reading ? <details className="tf-detail"><summary>Price split</summary><PriceDriversPanel attribution={card.attribution} reading={card.price_reading} lastEarnings={lastEarnings} /></details> : null}>
        <p>{w3 ? `${pct(w3.price_change, 1)} over 3 months: company ${pct(w3.parts.company, 1)}, market ${pct(w3.parts.market, 1)}, sector ${pct(w3.parts.sector, 1)}, macro ${pct(w3.parts.macro, 1)}.` : card.price_reading?.detail ?? ""}</p>
        {agree ? <p className="tf-sub">Price against the business: <span className={`tdy-agree is-${agree.tone}`}>{agree.label}</span></p> : null}
      </Step>

      <Step n={5} title="What would break or confirm it" status={<Pill state={nextEarnings ? { kind: "same", text: `Next test ${day(nextEarnings)}` } : { kind: "none", text: "Next earnings date not set" }} />}
        reading={null}
        links={[["All six readings", "#judgment-card"]]}
        detail={missing.length ? <details className="tf-detail"><summary>Missing inputs <small>{missing.length}</small></summary><ul>{missing.map((item) => <li key={item}>{item}</li>)}</ul></details> : null}>
        <ul className="tf-list">
          {tests.filter((item) => !/^Next test:/.test(item)).map((item) => <li key={item}>{item}</li>)}
          {card.contradictions.map((item) => <li key={item} className="is-tension"><b>Tension</b> {item}</li>)}
        </ul>
      </Step>
    </ol>
  </section>;
}

/** Loads the card (saved first, then live, the same loaders as the judgment card) and draws the flow. */
export function ThesisCheck({ ticker }: { ticker: string }) {
  const { card, refreshing } = useJudgmentCard(ticker);
  if (!card) return <section className="thesis-flow thesis-flow-empty" aria-busy={refreshing}><p>{refreshing ? "Loading the thesis check…" : "No card for this company yet."}</p></section>;
  return <ThesisFlow card={card} ticker={ticker} />;
}
