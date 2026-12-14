import { notSaved, savedDataUnavailable, tickerParam, v1 } from "../../../../../../lib/api-v1";
import { hasSavedResearch } from "../../../../../../lib/stored";
import { readSavedValuation } from "../../../../../../lib/saved-research";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../../../lib/api-v1";

// GET /api/v1/companies/{ticker}/valuation: the saved intrinsic valuation (scenarios, reverse DCF, assumptions) on the
// default assumptions. Read from disk only: a request never starts a valuation or reaches a market-data provider.
export const GET = v1<{ ticker: string }>(async ({ params }) => {
  const ticker = tickerParam(params.ticker);
  if (!(await hasSavedResearch(ticker))) notSaved(ticker);
  const saved = await readSavedValuation(ticker);
  if (!saved) savedDataUnavailable(`valuation for ${ticker}`);
  const report = saved.data;
  const availability = report.validation?.status === "FAILED" ? "INSUFFICIENT_DATA" : null;
  return { data: { availability, data_state: saved.data_state, saved_on: saved.data_date, report }, as_of: report.company?.as_of ?? saved.data_date, source: "SAVED_VALUATION" };
});
