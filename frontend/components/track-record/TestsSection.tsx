import type { ExposureSummary, ScenarioSummary } from "../../lib/track-record-types";
import { FACTOR_NAMES } from "../../lib/alerts.mjs";
import { groupName, month, plain, share, signed } from "./words";

const STATUS_ORDER = ["CONFIRMED", "WEAK", "DOWNGRADED", "UNTESTED"];
const STATUS_WORD: Record<string, { word: string; tone: string }> = {
  CONFIRMED: { word: "Confirmed", tone: "pass" }, WEAK: { word: "Weak", tone: "weak" }, DOWNGRADED: { word: "Downgraded", tone: "fail" }, UNTESTED: { word: "Not tested", tone: "weak" }
};
const statusWord = (s: string) => STATUS_WORD[s] ?? { word: s.toLowerCase(), tone: "weak" };
const factorName = (id: string) => FACTOR_NAMES[id] ?? id.replaceAll("_", " ");

function Exposures({ data }: { data: ExposureSummary }) {
  const order = (s: string) => { const i = STATUS_ORDER.indexOf(s); return i < 0 ? 9 : i; };
  const rows = data.rows.map((r, i) => ({ r, i })).sort((a, b) => order(a.r.status) - order(b.r.status) || a.i - b.i).map((x) => x.r);
  const total = data.rows.length;
  return (
    <>
      <h3 className="trk-h3">Company factor exposures</h3>
      <p className="trk-note">Does a company type really react to a market factor the way the site assumes? Tested weekly against a proxy fund, {month(data.first)} to {month(data.last)}.</p>
      <ul className="trk-counts">
        {STATUS_ORDER.filter((s) => data.counts[s]).map((s) => <li key={s} className={`trk-count trk-count-${statusWord(s).tone}`}><b>{data.counts[s]}</b> {statusWord(s).word.toLowerCase()}</li>)}
        <li className="trk-count"><b>{total}</b> pairings across {data.groups} company and sector types</li>
      </ul>
      <p className="trk-note"><b>Pass rule.</b> Confirmed: {data.thresholds.confirmed ?? "—"}. Downgraded: {data.thresholds.downgraded ?? "—"}. Anything else is weak.</p>
      <details className="trk-details">
        <summary>Full table ({total})</summary>
        <div className="trk-scroll">
          <table className="trk-table trk-exposures">
            <thead><tr><th>Company type</th><th>Factor</th><th>Result</th><th>Strength (t)</th><th>Held up in rolling windows</th><th>Weeks</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.group}-${r.factor}`} className={`trk-row-${statusWord(r.status).tone}`}>
                  <th scope="row">{groupName(r.group)}</th><td>{factorName(r.factor)}</td>
                  <td><span className={`trk-chip trk-chip-${statusWord(r.status).tone}`}><b>{statusWord(r.status).word}</b></span></td>
                  {r.status === "UNTESTED" ? <td colSpan={3} className="trk-due">{r.reason ?? "not tested"}</td> : <><td>{signed(r.tStat, 1)}</td><td>{share(r.agreement)}</td><td>{r.weeks ?? "—"}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function Scenarios({ data, today }: { data: ScenarioSummary; today: string }) {
  void today;
  const passed = data.methods.filter((m) => m.verdict === "PASSED" || m.verdict === "PASS").length;
  return (
    <>
      <h3 className="trk-h3">Macro scenarios</h3>
      <p className="trk-note">A &ldquo;likely&rdquo; call reaches the page only if it beat chance out of sample, replayed month by month since 2005.</p>
      <ul className="trk-counts">
        <li className={`trk-count trk-count-${passed ? "pass" : "fail"}`}><b>{passed}</b> of {data.methods.length} methods passed</li>
        <li className="trk-count trk-count-fail"><b>{data.methods.length - passed}</b> failed</li>
      </ul>
      {data.passRule ? <p className="trk-note"><b>Pass rule.</b> {data.passRule}</p> : null}
      <div className="trk-scroll">
        <table className="trk-table trk-scenarios">
          <thead><tr><th>Method</th><th>Result</th><th>Periods</th><th>Beat the baseline</th><th>t</th></tr></thead>
          <tbody>
            {data.methods.map((m) => {
              const pass = m.verdict === "PASSED" || m.verdict === "PASS";
              return (
                <tr key={m.key} className={pass ? "trk-row-pass" : "trk-row-fail"}>
                  <th scope="row">{m.what}</th>
                  <td><span className={`trk-chip trk-chip-${pass ? "pass" : "fail"}`}><b>{pass ? "Passed" : "Failed"}</b></span></td>
                  <td>{m.periods ?? "—"}</td>
                  <td>{share(m.beatShare)}{m.baselineShare != null ? <small>{m.baseline ?? "baseline"}: {share(m.baselineShare)}</small> : null}</td>
                  <td>{m.tStat != null ? signed(m.tStat, 1) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.links.map((l) => (
        <p key={l.key} className="trk-note"><b>Link test:</b> &ldquo;{l.claim}&rdquo; — {l.verdict === "NO_LINK" ? "no link found" : l.verdict.replaceAll("_", " ").toLowerCase()}{l.corr != null ? ` (corr ${signed(l.corr)}, t ${plain(l.tStat)}, ${l.samples ?? "—"} months)` : ""}.</p>
      ))}
    </>
  );
}

export function TestsSection({ exposures, scenarios, today }: { exposures: ExposureSummary | null; scenarios: ScenarioSummary | null; today: string }) {
  return (
    <section className="trk-section" aria-labelledby="trk-tests">
      <header><span>E · EXPOSURES AND SCENARIOS</span><h2 id="trk-tests">Company exposures and macro scenarios</h2>
        <p>Two more tests the site runs on itself. Failures are listed with the passes.</p></header>
      {exposures ? <Exposures data={exposures} /> : <p className="trk-missing">The company exposure test has not been stored yet.</p>}
      {scenarios ? <Scenarios data={scenarios} today={today} /> : <p className="trk-missing">The macro scenario test has not been stored yet.</p>}
      {scenarios?.generatedOn ? <p className="trk-asof">Scenario test run {scenarios.generatedOn}</p> : null}
    </section>
  );
}
