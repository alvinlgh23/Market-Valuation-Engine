"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { groupedColumns, pairRows, sortHoldings, type Cell, type Tone } from "../../lib/compare-model";
import { loadTodayHoldings } from "../../lib/today-client";
import { GapBar, gapMode } from "../ui/GapBar";
import type { TodayHolding } from "../../lib/today-model";

// Watchlist Compare: every holding side by side by number. Click a heading to sort (again to reverse).

const TONE_WORD: Record<Tone, string> = { supportive: "works for the company", against: "works against the company", mixed: "mixed", unknown: "no reading" };

export function CompareTable({ reloadKey, core, moveText }: { reloadKey: number; core: Record<string, string>; moveText?: (usd: number | undefined) => string }) {
  const [holdings, setHoldings] = useState<TodayHolding[] | null>(null);
  const [sort, setSort] = useState<{ key: string; direction: 1 | -1 }>({ key: "price", direction: -1 });
  useEffect(() => {
    let active = true;
    loadTodayHoldings().then((data) => { if (active) setHoldings(data?.holdings ?? []); });
    return () => { active = false; };
  }, [reloadKey]);
  const rows = useMemo(() => (holdings ? sortHoldings(holdings, sort.key, sort.direction) : []), [holdings, sort]);
  const groups = useMemo(() => groupedColumns(), []);
  const [pair, setPair] = useState<[string | null, string | null]>([null, null]);
  if (!holdings) return <p className="cmp-empty">Reading the stored cards…</p>;
  if (!holdings.length) return <p className="cmp-empty">No stored cards yet; they are built by the daily update.</p>;
  const toggle = (key: string) => setSort((s) => (s.key === key ? { key, direction: s.direction === 1 ? -1 : 1 } : { key, direction: -1 }));
  return <div className="cmp">
    <p className="cmp-legend">
      <span><i className="tone-supportive" />works for the company</span>
      <span><i className="tone-against" />works against it</span>
      <span><i className="tone-mixed" />mixed</span>
      <span className="cmp-legend-note">Dots are each card&apos;s own reading on that measure. Click a heading to sort.</span>
    </p>
    <div className="cmp-scroll">
      <table className="cmp-table">
        <thead>
        <tr className="cmp-group-head">
          <th aria-hidden="true" className="cmp-sticky" />
          {groups.map((g) => <th scope="colgroup" colSpan={g.columns.length} key={g.label} className="cmp-group-start">{g.label}</th>)}
        </tr>
        <tr>
          <th scope="col" className="cmp-sticky">Company</th>
          {groups.flatMap((g) => g.columns.map((c, i) => ({ c, start: i === 0 }))).map(({ c, start }) => <th scope="col" key={c.key} className={start ? "cmp-group-start" : undefined} aria-sort={sort.key === c.key ? (sort.direction === 1 ? "ascending" : "descending") : "none"}>
            <button type="button" onClick={() => toggle(c.key)} title={c.hint}>{c.label}<i aria-hidden>{sort.key === c.key ? (sort.direction === 1 ? "↑" : "↓") : "↕"}</i></button>
          </th>)}
        </tr></thead>
        <tbody>{rows.map((h) => <tr key={h.ticker}>
          <th scope="row" className="cmp-sticky"><Link href={`/company/${h.ticker}`}>{core[h.ticker] === "core" ? <em title="Core holding">★</em> : null}<b>{h.ticker}</b><small>{h.name}</small></Link></th>
          {groups.flatMap((g) => g.columns.map((c, i) => ({ c, start: i === 0 }))).map(({ c, start }) => {
            const cls = start ? "cmp-group-start" : "";
            if (!h.compare) return <td key={c.key} className={cls}>—</td>;
            const cell = c.cell(h.compare, h);
            // Colour by sign only where there is no reading dot; otherwise the dot alone carries the tone.
            const signClass = cell.tone || cell.sign == null ? "" : cell.sign < -0.0005 ? " down" : cell.sign > 0.0005 ? " up" : "";
            if (cell.text === "—") return <td key={c.key} className={cls || undefined}><span className="cmp-val cmp-na">—</span>{cell.sub ? <small>{cell.sub}</small> : null}</td>;
            if (c.key === "price") return <td key={c.key} className={`cmp-price${cls ? ` ${cls}` : ""}`} title={c.label}>
              <span className="cmp-val">{cell.tone && cell.tone !== "unknown" ? <i className={`cmp-dot tone-${cell.tone}`} aria-hidden /> : null}{cell.text}</span>
              {cell.sub ? <small>{cell.sub}</small> : null}
              {gapMode({ ...h.compare, valuationState: h.compare.states.valuation }) !== "none" && gapMode({ ...h.compare, valuationState: h.compare.states.valuation }) !== "beyond" ? <GapBar gap={{ ...h.compare, valuationState: h.compare.states.valuation }} compact label={false} /> : null}
            </td>;
            return <td key={c.key} className={cls || undefined} title={cell.tone ? `${c.label}: ${TONE_WORD[cell.tone]}${c.axis && h.compare.states[c.axis] ? ` (${h.compare.states[c.axis]})` : ""}` : c.label}>
              <span className={`cmp-val${signClass}`}>{cell.tone && cell.tone !== "unknown" ? <i className={`cmp-dot tone-${cell.tone}`} aria-hidden /> : null}{c.key === "move" && moveText ? moveText(h.compare.move3m ?? undefined) : cell.text}</span>
              {cell.sub ? <small>{cell.sub}</small> : null}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {holdings.length >= 2 ? <TwoSideBySide holdings={holdings} pair={pair} setPair={setPair} /> : null}
    <p className="cmp-foot">From each company&apos;s stored judgment card; hover a heading for how it is measured. A side-by-side description, not a ranking or a recommendation.</p>
  </div>;
}

function PairCell({ cell, state }: { cell: Cell | null; state: string | null }) {
  if (!cell) return <td><span className="cmp-val cmp-na">—</span><small>no stored card</small></td>;
  return <td>
    <span className="cmp-val">{cell.tone && cell.tone !== "unknown" ? <i className={`cmp-dot tone-${cell.tone}`} aria-hidden /> : null}{cell.text}</span>
    {cell.sub ? <small>{cell.sub}</small> : null}
    {state ? <small className="cmp-state">{state}</small> : null}
  </td>;
}

/** Owner-approved 2026-12-01: holding A against holding B, measure by measure - what you give up, what you take on. */
function TwoSideBySide({ holdings, pair, setPair }: { holdings: TodayHolding[]; pair: [string | null, string | null]; setPair: (p: [string | null, string | null]) => void }) {
  const tickers = holdings.map((h) => h.ticker);
  const aTicker = pair[0] && tickers.includes(pair[0]) ? pair[0] : tickers[0];
  const bTicker = pair[1] && tickers.includes(pair[1]) && pair[1] !== aTicker ? pair[1] : tickers.find((t) => t !== aTicker)!;
  const a = holdings.find((h) => h.ticker === aTicker)!, b = holdings.find((h) => h.ticker === bTicker)!;
  const pick = (label: string, value: string, set: (t: string) => void) => <label className="cmp-pick"><span>{label}</span>
    <select value={value} onChange={(e) => set(e.target.value)}>{tickers.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>;
  return <section className="cmp-pair" aria-label="Two holdings side by side">
    <header>
      <h3>Two side by side</h3>
      <div>{pick("You hold", aTicker, (t) => setPair([t, t === bTicker ? aTicker : bTicker]))}<span aria-hidden>→</span>{pick("Instead", bTicker, (t) => setPair([t === aTicker ? bTicker : aTicker, t]))}</div>
    </header>
    <table className="cmp-pair-table">
      <thead><tr><th scope="col">Measure</th><th scope="col">{aTicker} <small>what you give up</small></th><th scope="col">{bTicker} <small>what you take on</small></th></tr></thead>
      <tbody>{pairRows(a, b).map((row) => <tr key={row.key}><th scope="row" title={row.hint}>{row.label}</th><PairCell cell={row.a} state={row.aState} /><PairCell cell={row.b} state={row.bState} /></tr>)}</tbody>
    </table>
    <p className="cmp-foot">Each row is the two stored cards&apos; own numbers and readings, unchanged. Nothing is added up, and no side is preferred.</p>
  </section>;
}
