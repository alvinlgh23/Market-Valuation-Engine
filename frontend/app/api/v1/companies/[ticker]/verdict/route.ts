import { notSaved, tickerParam, v1 } from "../../../../../../lib/api-v1";
import { readCachedVerdict } from "../../../../../../lib/research-readers";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../../../lib/api-v1";

// GET /api/v1/companies/{ticker}/verdict: the saved judgment card (valuation, fundamentals, macro, flow, crowding axes).
export const GET = v1<{ ticker: string }>(async ({ params }) => {
  const ticker = tickerParam(params.ticker);
  const saved = await readCachedVerdict(ticker);
  if (saved.status !== "OK" || !saved.card) notSaved(ticker);
  const card = saved.card as { generated_on?: unknown };
  return { data: saved.card, as_of: typeof card.generated_on === "string" ? card.generated_on : null, source: saved.source };
});
