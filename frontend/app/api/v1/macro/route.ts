import { v1 } from "../../../../lib/api-v1";
import { guardRead } from "../../../../lib/access";
import { loadResearchSystem } from "../../../../lib/research-server";
import { macroAsOf, macroState } from "../../../../lib/api-v1-macro";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../lib/api-v1";

// GET /api/v1/macro: the market dashboard and the world macro view from the latest daily snapshot.
export const GET = v1(async () => {
  const result = await guardRead(() => loadResearchSystem());
  const meta = result.meta as { source?: string };
  const world = result.data.world as { data_state?: string } | undefined;
  return {
    data: { data_state: macroState(result), market_state: String(result.data.modules?.core_market?.state ?? "UNAVAILABLE").toUpperCase(), world_state: world?.data_state ?? null, dashboard: result.data.dashboard, world: result.data.world },
    as_of: macroAsOf(result),
    source: meta.source ?? null,
  };
});
