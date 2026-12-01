import Link from "next/link";
import type { Horizon, LiveCell, LiveGroup, LiveRecord, LiveSpell } from "../../lib/track-record-types";
import { HORIZON_KEYS } from "../../lib/track-record-types";
import { GROUP_EXPECTED, GROUP_LABEL, GROUP_SHORT, HORIZON_LABEL, day, inDays, pct, share } from "./words";

function Cell({ cell, record, today }: { cell: LiveCell; record: LiveRecord; today: string }) {
  if (!cell.tested || cell.medianExcess == null) {
    return (
      <td className="trk-cell trk-untested">
        <strong>Not tested yet</strong>
        <small>{cell.matured} of {record.minSpells} runs matured{cell.nextCheck ? ` · ${cell.matured ? "next" : "first"} check ${day(cell.nextCheck, today)}` : ""}</small>
      </td>
    );
  }
  const worse = cell.shareAsExpected != null && cell.shareAsExpected < 0.5;
  const small = cell.matured < record.minSpells * 2 || cell.companies < record.minTickers * 2;
  return (
    <td className={`trk-cell ${worse ? "trk-fail" : "trk-tested"}`}>
      <strong>{pct(cell.medianExcess, 1)} vs the S&amp;P 500</strong>
      <small>median return · {share(cell.shareAsExpected)} went the expected way{worse ? " (worse than a coin flip)" : ""}</small>
      <small>{cell.matured} runs · {cell.companies} companies{small ? " · small sample" : ""}</small>
    </td>
  );
}

function Countdown({ groups, today }: { groups: LiveGroup[]; today: string }) {
  const firstMatured = groups.some((g) => g.horizons["1m"].matured > 0);
  const dates = groups.map((g) => g.horizons["1m"].nextCheck).filter((d): d is string => !!d).sort();
  if (!dates.length) return null;
  return <p className="trk-countdown"><b>{firstMatured ? "Next" : "First"} 1-month check: {day(dates[0], today)}</b> ({inDays(dates[0], today)})</p>;
}

function SpellList({ spells, today }: { spells: LiveSpell[]; today: string }) {
  const rows = [...spells].sort((a, b) => (a.date === b.date ? a.ticker.localeCompare(b.ticker) : b.date.localeCompare(a.date)));
  return (
    <details className="trk-details">
      <summary>Every reading counted so far ({rows.length})</summary>
      <p className="trk-note">Each run of one reading for one company counts once, on its first day. A result appears only when its window has fully passed; until then only the due date is shown.</p>
      <div className="trk-scroll">
        <table className="trk-table trk-spells">
          <thead><tr><th>Company</th><th>First day</th><th>Reading</th>{HORIZON_KEYS.map((h) => <th key={h}>{HORIZON_LABEL[h]}</th>)}</tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={`${s.ticker}-${s.date}`}>
                <th scope="row"><Link href={`/company/${s.ticker}`}>{s.ticker}</Link></th>
                <td>{day(s.date, today)}</td>
                <td>{GROUP_SHORT[s.group]}</td>
                {HORIZON_KEYS.map((h: Horizon) => {
                  const v = s.excess[h];
                  return v != null ? <td key={h}>{pct(v, 1)}</td> : <td key={h} className="trk-due">due {day(s.due[h], today)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function LiveRecordSection({ live, today }: { live: LiveRecord | null; today: string }) {
  return (
    <section className="trk-section" aria-labelledby="trk-live">
      <header><span>A · LIVE RECORD</span><h2 id="trk-live">The valuation reading on company cards</h2>
        <p>Each company card says whether the price assumes more or less than the business has shown. We keep score forward only, with no backfill, because earlier readings cannot be rebuilt without hindsight.</p></header>
      {!live ? <p className="trk-missing">The live record has not been written yet.</p> : (
        <>
          <p className="trk-asof">As of {day(live.asOf, today)}{live.groups.some((g) => g.since) ? ` · readings stored since ${day(live.groups.map((g) => g.since).filter((d): d is string => !!d).sort()[0], today)}` : ""} · returns are against the S&amp;P 500</p>
          <Countdown groups={live.groups} today={today} />
          <div className="trk-scroll">
            <table className="trk-table trk-live-table">
              <thead><tr><th>Reading</th>{HORIZON_KEYS.map((h) => <th key={h}>After {HORIZON_LABEL[h]}</th>)}</tr></thead>
              <tbody>
                {live.groups.map((g) => (
                  <tr key={g.key}>
                    <th scope="row">{GROUP_LABEL[g.key]}<small>{g.spells} readings · {g.companies} companies</small></th>
                    {HORIZON_KEYS.map((h) => <Cell key={h} cell={g.horizons[h]} record={live} today={today} />)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="trk-expect">{live.groups.map((g) => <li key={g.key}>{GROUP_EXPECTED[g.key]}</li>)}</ul>
          <p className="trk-note">A result is shown only once {live.minSpells} readings from {live.minTickers} companies have run their full window.</p>
          {live.spells ? <SpellList spells={live.spells} today={today} /> : <p className="trk-note">The list of individual readings appears after the next daily update.</p>}
        </>
      )}
    </section>
  );
}
