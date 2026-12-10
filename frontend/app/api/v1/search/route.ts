import { ApiError, v1 } from "../../../../lib/api-v1";
import { searchTickers } from "../../../../lib/research-readers";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../lib/api-v1";

// GET /api/v1/search?q=nvidia: tickers and names from the SEC company list (any listed US company, covered or not).
export const GET = v1(async ({ request }) => {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (!q || q.length > 40) throw new ApiError(400, "INVALID_QUERY", "Send a search text of 1 to 40 characters as ?q=.");
  return { data: { query: q, results: await searchTickers(q) }, source: "SEC_COMPANY_LIST" };
});
