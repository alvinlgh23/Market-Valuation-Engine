import { notSaved, tickerParam, v1 } from "../../../../../../lib/api-v1";
import { loadReportData } from "../../../../../../lib/report-data";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../../../lib/api-v1";

// GET /api/v1/companies/{ticker}/report: the figures behind the research note (same data as the PDF), without the chart.
export const GET = v1<{ ticker: string }>(async ({ params }) => {
  const ticker = tickerParam(params.ticker);
  const report = await loadReportData(ticker, { chart: false, savedOnly: true });
  if (!report) notSaved(ticker);
  return { data: report, as_of: report.valuation?.company?.as_of ?? null, source: "SAVED_RESEARCH" };
});
