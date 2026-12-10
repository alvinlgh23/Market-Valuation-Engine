import { ApiError, notSaved, tickerParam, v1 } from "../../../../../../lib/api-v1";
import { guardRead } from "../../../../../../lib/access";
import { hasSavedResearch } from "../../../../../../lib/stored";
import { analyzeValuation } from "../../../../../../lib/valuation-service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../../../lib/api-v1";

// GET /api/v1/companies/{ticker}/valuation: the intrinsic valuation (scenarios, reverse DCF, assumptions) for a
// covered company. Default assumptions only; never a forced refresh.
export const GET = v1<{ ticker: string }>(async ({ params }) => {
  const ticker = tickerParam(params.ticker);
  if (!(await hasSavedResearch(ticker))) notSaved(ticker);
  const result = await guardRead(() => analyzeValuation(ticker));
  if (result.status === "PROVIDER_ERROR" || !result.report) throw new ApiError(502, "UPSTREAM_ERROR", "The valuation could not be built right now. Please try again later.");
  return { data: { availability: result.status, data_state: result.meta.data_state, report: result.report }, as_of: result.meta.as_of ?? null, source: result.meta.source };
});
