import { ResearchShell } from "../../components/research/ResearchShell";
import { TrackRecordView } from "../../components/track-record/TrackRecordView";
import { loadTrackRecord } from "../../lib/track-record-server";

export const dynamic = "force-dynamic";

export default async function TrackRecordPage() {
  const data = await loadTrackRecord();
  const today = new Date().toLocaleDateString("en-CA");
  return <ResearchShell active="track-record" dataState="CACHED"><TrackRecordView data={data} today={today} /></ResearchShell>;
}
