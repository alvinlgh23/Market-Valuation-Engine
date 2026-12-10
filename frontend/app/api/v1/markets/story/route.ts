import { v1 } from "../../../../../lib/api-v1";
import { guardRead } from "../../../../../lib/access";
import { runMarketStory } from "../../../../../lib/research-readers";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../../lib/api-v1";

// GET /api/v1/markets/story: the market story, S&P 500 profit breakdown and scenarios.
export const GET = v1(async () => {
  const story = await guardRead(() => runMarketStory()) as Record<string, unknown>;
  const asOf = story.generated_on ?? story.as_of ?? null;
  return { data: story, as_of: typeof asOf === "string" ? asOf : null, source: "MARKET_STORY" };
});
