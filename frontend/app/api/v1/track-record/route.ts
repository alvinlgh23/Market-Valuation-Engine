import { v1 } from "../../../../lib/api-v1";
import { loadTrackRecord } from "../../../../lib/track-record-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../lib/api-v1";

// GET /api/v1/track-record: how past readings did (live record, signal tests, exposures, scenario checks).
export const GET = v1(async () => {
  const record = await loadTrackRecord();
  return { data: record, as_of: record.live?.asOf ?? null, source: "TRACK_RECORD" };
});
