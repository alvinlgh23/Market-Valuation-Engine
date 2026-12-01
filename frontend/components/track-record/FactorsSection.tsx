import type { FactorPattern } from "../../lib/track-record-types";
import { day, signed } from "./words";

export function FactorsSection({ factors, today }: { factors: FactorPattern[] | null; today: string }) {
  const sorted = factors ? [...factors].sort((a, b) => Number(b.predictive) - Number(a.predictive)) : [];
  const asOf = sorted.map((f) => f.asOf).filter((x): x is string => !!x).sort().slice(-1)[0] ?? null;
  const passed = sorted.filter((f) => f.predictive).length;
  return (
    <section className="trk-section" aria-labelledby="trk-factors">
      <header><span>D · MARKET FACTOR PATTERNS</span><h2 id="trk-factors">Patterns such as &ldquo;fear is high&rdquo;</h2>
        <p>Each pattern is a condition the site reads in the market. Here is whether that condition has ever been followed by a different next month for the S&amp;P 500. A pattern from the past is not a promise.</p></header>
      {!factors ? <p className="trk-missing">No factor patterns with a stored record are available right now.</p> : (
        <>
          <p className="trk-asof">{asOf ? `Readings as of ${day(asOf, today)} · ` : ""}{passed} of {sorted.length} patterns have predicted anything in our tests</p>
          <ul className="trk-factor-list">
            {sorted.map((f) => (
              <li key={f.id} className={f.predictive ? "trk-factor-pass" : "trk-factor-none"}>
                <div>
                  <strong>{f.name}</strong>
                  <span className={`trk-chip ${f.predictive ? (f.verdict === "REVERSED" ? "trk-chip-fail" : "trk-chip-pass") : "trk-chip-weak"}`}>
                    <b>{f.verdict === "NOT_TESTED" ? "NOT TESTED" : f.verdict.replaceAll("_", " ")}</b>
                    <i>{f.predictive ? (f.verdict === "REVERSED" ? "works backwards" : "predictive") : f.verdict === "NOT_TESTED" ? "no test yet" : "not predictive"}</i>
                  </span>
                </div>
                <p>{f.text}</p>
                <small>
                  {f.state ? `Reads now: ${f.state}. ` : ""}
                  {f.corr != null && f.tStat != null ? `Next ${f.horizon === "1M" ? "month" : (f.horizon ?? "month")}: corr ${signed(f.corr)}, t ${signed(f.tStat, 1)}${f.samples != null ? `, ${f.samples} non-overlapping samples${f.samples < 15 ? " (small sample)" : ""}` : ""}.` : ""}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
