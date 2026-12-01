import type { TrackRecordPayload } from "../../lib/track-record-types";
import { FactorsSection } from "./FactorsSection";
import { LiveRecordSection } from "./LiveRecordSection";
import { SignalsSection } from "./SignalsSection";
import { TestsSection } from "./TestsSection";

function Method({ data }: { data: TrackRecordPayload }) {
  const blocks: Array<[string, string | null | undefined]> = [
    ["Live record of card readings", data.live?.method],
    ["Market and sector signals", data.signals?.method],
    ["Company factor exposures", data.exposures?.method],
    ["Macro scenarios", data.scenarios?.method]
  ];
  const present = blocks.filter((b): b is [string, string] => !!b[1]);
  return (
    <section className="trk-section" aria-labelledby="trk-method">
      <header><span>F · METHOD</span><h2 id="trk-method">How each test works</h2></header>
      <details className="trk-details">
        <summary>Method, as stored with each test</summary>
        {present.length ? present.map(([title, text]) => <div key={title} className="trk-method"><h3 className="trk-h3">{title}</h3><pre>{text}</pre></div>) : <p className="trk-missing">No method text is stored yet.</p>}
      </details>
    </section>
  );
}

export function TrackRecordView({ data, today }: { data: TrackRecordPayload; today: string }) {
  return (
    <div className="trk">
      <header className="trk-head">
        <span>TRACK RECORD</span>
        <h1>Which readings have earned trust?</h1>
        <p>Every signal on this site has to pass a test fixed before we look at the result. Here is each test, including the ones that failed.</p>
      </header>
      <LiveRecordSection live={data.live} today={today} />
      <SignalsSection signals={data.signals} />
      <FactorsSection factors={data.factors} today={today} />
      <TestsSection exposures={data.exposures} scenarios={data.scenarios} today={today} />
      <Method data={data} />
    </div>
  );
}
