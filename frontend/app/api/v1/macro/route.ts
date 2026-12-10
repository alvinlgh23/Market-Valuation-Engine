import { v1 } from "../../../../lib/api-v1";
import { guardRead } from "../../../../lib/access";
import { loadResearchSystem } from "../../../../lib/research-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../lib/api-v1";

// GET /api/v1/macro: the market dashboard and the world macro view from the latest daily snapshot.
export const GET = v1(async () => {
  const result = await guardRead(() => loadResearchSystem());
  const meta = result.meta as { source?: string; generated_at?: string; data_state?: string };
  return { data: { data_state: meta.data_state ?? "CURRENT", dashboard: result.data.dashboard, world: result.data.world }, as_of: meta.generated_at ?? null, source: meta.source ?? null };
});
