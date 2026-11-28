import { ValuationResearchPage } from "../../../components/valuation/ValuationResearchPage";
import { getValuationCompany, getValuationReport, type ValuationView } from "../../../lib/valuation-research";
import { guardedValuation } from "../../../lib/valuation-service";
import { ResearchShell } from "../../../components/research/ResearchShell";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { LimitError, OWNER_COOKIE, ownerFromCookie } from "../../../lib/access";

export default async function ValuationCompanyPage({
  params,
  searchParams
}: {
  params: Promise<{ ticker: string }>;
  searchParams: Promise<{ view?: string; from?: string; cell?: string; fixture?: string; refresh?: string }>;
}) {
  const { ticker } = await params;
  const query = await searchParams;
  const fixture = query.fixture === "1" ? getValuationReport(ticker) : null;
  // A forced refresh is owner-only (public launch, 2026-11-27). A company the site has not saved is a counted build,
  // the same as through the API; every run waits its turn with the other Python jobs.
  const jar = await cookies();
  const refresh = query.refresh === "1" && ownerFromCookie(jar.get(OWNER_COOKIE)?.value);
  let limited: LimitError | null = null;
  const result = fixture ? null : await guardedValuation({ headers: await headers(), cookies: jar }, ticker, { refresh })
    .catch((error: unknown) => { if (error instanceof LimitError) limited = error; return null; });
  const report = fixture || result?.report;
  if (!report && limited) return <ResearchShell active="valuation" ticker={ticker.toUpperCase()} dataState="FAILED"><section className="valuation-framework-state"><span>VALUATION / {ticker.toUpperCase()}</span><h1>{(limited as LimitError).code === "BUSY" ? "Server busy" : "Limit reached"}</h1><p>{(limited as LimitError).message}</p><Link href={`/company/${ticker.toUpperCase()}`}>Open available Company Economics →</Link></section></ResearchShell>;
  if (!report) return <ResearchShell active="valuation" ticker={ticker.toUpperCase()} dataState="FAILED"><section className="valuation-framework-state"><span>VALUATION / {ticker.toUpperCase()} · {result?.status}</span><h1>Valuation unavailable</h1><p>{result?.meta.error_code} {result?.meta.error || "The security could not be resolved or required financial statement coverage is incomplete."}</p><Link href={`/company/${ticker.toUpperCase()}`}>Open available Company Economics →</Link></section></ResearchShell>;
  const allowed: ValuationView[] = ["overview", "economics-model", "dcf", "assumptions", "reverse-dcf", "sensitivity", "validation", "evidence", "report"];
  const view = allowed.includes(query.view as ValuationView) ? query.view as ValuationView : "overview";
  const dataState = fixture ? "FIXTURE" : result?.meta.data_state === "UNAVAILABLE" ? "FAILED" : result?.meta.data_state || "FAILED";
  return <ValuationResearchPage report={report} company={fixture ? getValuationCompany(ticker) : null} view={view} from={query.from} cell={query.cell} dataState={dataState} />;
}
