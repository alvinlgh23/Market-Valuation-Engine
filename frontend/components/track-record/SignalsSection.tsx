import type { RegimeCell, SignalHorizon, SignalRow, SignalScorecard } from "../../lib/track-record-types";
import { month, pct, share, signalName, signed, verdictOf } from "./words";

const sortRows = (rows: SignalRow[]) => rows.map((r, i) => ({ r, i })).sort((a, b) => verdictOf(a.r.verdict).order - verdictOf(b.r.verdict).order || a.i - b.i).map((x) => x.r);

function Chip({ verdict }: { verdict: string }) {
  const v = verdictOf(verdict);
  return <span className={`trk-chip trk-chip-${v.tone}`}><b>{v.chip}</b>{v.gloss ? <i>{v.gloss}</i> : null}</span>;
}

function Horizon({ h, statLabel }: { h: SignalHorizon | null; statLabel: string }) {
  if (!h) return <td className="trk-due">—</td>;
  return (
    <td>
      <strong>{statLabel} {signed(h.stat)}</strong>
      <small>t {signed(h.t, 1)} · hit rate {share(h.hitRate)}</small>
      <small>{h.samples ?? "—"} {h.pairs != null ? "dates" : "samples"}{h.samples != null && h.samples < 15 ? " · small sample" : ""}</small>
    </td>
  );
}

function Family({ title, lead, rows, statLabel }: { title: string; lead: string; rows: SignalRow[]; statLabel: string }) {
  const first = rows.map((r) => r.first).filter((x): x is string => !!x).sort()[0], last = rows.map((r) => r.last).filter((x): x is string => !!x).sort().slice(-1)[0];
  return (
    <>
      <h3 className="trk-h3">{title}</h3>
      <p className="trk-note">{lead}</p>
      <div className="trk-scroll">
        <table className="trk-table trk-signals">
          <thead><tr><th>Signal</th><th>Verdict</th><th>Next 1 month</th><th>Next 3 months</th><th>Period</th></tr></thead>
          <tbody>
            {sortRows(rows).map((r) => (
              <tr key={r.key} className={`trk-row-${verdictOf(r.verdict).tone}`}>
                <th scope="row">{signalName(r.key)}</th>
                <td><Chip verdict={r.verdict} /></td>
                <Horizon h={r.oneMonth} statLabel={statLabel} />
                <Horizon h={r.threeMonth} statLabel={statLabel} />
                <td className="trk-due">{month(r.first)} to {month(r.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="trk-asof">Backtest period {month(first)} to {month(last)}</p>
    </>
  );
}

function Regime({ cell }: { cell: RegimeCell | null }) {
  if (!cell || cell.mean == null) return <td className="trk-due">—</td>;
  const few = (cell.samples ?? 0) < 5;
  return few ? (
    <td className="trk-grey"><strong>Too few cases to read</strong><small>{cell.days ?? "—"} days · {cell.samples ?? 0} non-overlapping samples</small></td>
  ) : (
    <td><strong>{pct(cell.mean, 1)}</strong><small>{cell.days} days · {cell.samples} non-overlapping samples</small></td>
  );
}

export function SignalsSection({ signals }: { signals: SignalScorecard | null }) {
  return (
    <>
      <section className="trk-section" aria-labelledby="trk-signals">
        <header><span>B · MARKET AND SECTOR SIGNALS</span><h2 id="trk-signals">Did each signal say anything about what came next?</h2>
          <p>A backtest on stored history. Every signal is shown, including the ones that failed. A signal with no information was removed from the company cards; one that works backwards stays on the card but must not be read as &ldquo;more is better&rdquo;.</p></header>
        {!signals ? <p className="trk-missing">The signal scorecard has not been stored yet.</p> : (
          <>
            <Family title="Sector signals" lead="Rank correlation (IC) between the signal and how each sector fund did against the S&P 500 afterwards. Above zero means the signal pointed the right way." rows={signals.sector} statLabel="IC" />
            <Family title="Market signals" lead="Correlation between the signal and what the S&P 500 did afterwards, using samples that do not overlap." rows={signals.macro} statLabel="corr" />
            <div className="trk-lists">
              <p><b>Removed from cards (no information):</b> {signals.cardRemovals.length ? signals.cardRemovals.map(signalName).join(", ") : "none"}</p>
              <p><b>Works backwards:</b> {signals.reversed.length ? signals.reversed.map(signalName).join(", ") : "none"}</p>
            </div>
          </>
        )}
      </section>
      {signals ? (
        <section className="trk-section" aria-labelledby="trk-regimes">
          <header><span>C · MARKET REGIMES</span><h2 id="trk-regimes">What the S&amp;P 500 did after each market regime</h2>
            <p>Average S&amp;P 500 return over the next month and three months, for each regime the site has called. Regimes with fewer than 5 non-overlapping cases are greyed out.</p></header>
          <div className="trk-scroll">
            <table className="trk-table trk-regimes">
              <thead><tr><th>Regime</th><th>Next 1 month</th><th>Next 3 months</th></tr></thead>
              <tbody>
                {signals.regimes.map((r) => (
                  <tr key={r.regime} className={(r.oneMonth?.samples ?? 0) < 5 && (r.threeMonth?.samples ?? 0) < 5 ? "trk-row-grey" : undefined}>
                    <th scope="row">{r.regime}</th><Regime cell={r.oneMonth} /><Regime cell={r.threeMonth} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="trk-asof">Backtest period {month(signals.first)} to {month(signals.last)} · neighbouring days overlap, so only the non-overlapping samples count as independent evidence</p>
        </section>
      ) : null}
    </>
  );
}
