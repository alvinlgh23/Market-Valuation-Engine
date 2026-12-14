import { savedDataUnavailable, v1 } from "../../../../../lib/api-v1";
import { readSavedMarketStory } from "../../../../../lib/saved-research";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../../lib/api-v1";

// GET /api/v1/markets/story: the market story, S&P 500 profit breakdown and scenarios, as saved by the daily refresh.
// Read from disk only: a request never runs the story engine or downloads earnings data.
export const GET = v1(async () => {
  const saved = await readSavedMarketStory();
  if (!saved) savedDataUnavailable("market story");
  const asOf = saved.data.generated_on ?? saved.data.as_of ?? saved.data_date;
  return { data: { ...saved.data, data_state: saved.data_state, saved_on: saved.data_date }, as_of: typeof asOf === "string" ? asOf : saved.data_date, source: "SAVED_MARKET_STORY" };
});
