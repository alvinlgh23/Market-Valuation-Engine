import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { v1 } from "../../../../lib/api-v1";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../../lib/api-v1";

// GET /api/v1/companies: the companies with saved research, the ones the company routes answer for.
export const GET = v1(async () => {
  const root = path.resolve(process.cwd(), "..", ".cache");
  // index.json in company_economics is the shared profile index, not a company called INDEX.
  const list = async (dir: string) => (await readdir(path.join(root, dir)).catch(() => [] as string[])).filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5).toUpperCase());
  const [cards, profiles] = await Promise.all([list("verdicts"), list("company_economics")]);
  const tickers = Array.from(new Set([...cards, ...profiles])).filter((t) => /^[A-Z][A-Z0-9.^=-]{0,11}$/.test(t)).sort();
  const companies = await Promise.all(tickers.map(async (ticker) => {
    let name: string | null = null, generated_on: string | null = null;
    try {
      const card = JSON.parse(await readFile(path.join(root, "verdicts", `${ticker}.json`), "utf8")) as { name?: unknown; generated_on?: unknown };
      name = typeof card.name === "string" ? card.name : null;
      generated_on = typeof card.generated_on === "string" ? card.generated_on : null;
    } catch { /* profile only */ }
    return { ticker, name, verdict_on: generated_on, has_verdict: cards.includes(ticker) };
  }));
  return { data: { count: companies.length, companies }, source: "SAVED_RESEARCH" };
});
