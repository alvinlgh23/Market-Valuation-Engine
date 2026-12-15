import { loadCfoData } from "./cfoDataAdapter.js";

export async function generateMorningCfoBrief({ env } = {}) { return renderCfoCommand("morning", await loadCfoData(env)); }
export async function generatePortfolioSnapshot({ env } = {}) { return renderCfoCommand("portfolio", await loadCfoData(env)); }
export async function generateCashFlowSnapshot({ env } = {}) { return renderCfoCommand("cashflow", await loadCfoData(env)); }
export async function generateRiskSnapshot({ env } = {}) { return renderCfoCommand("risk", await loadCfoData(env)); }
export async function generateDataStatus({ env } = {}) { return renderCfoCommand("data", await loadCfoData(env)); }

export function renderCfoCommand(command, result) {
  if (!result.snapshot) return result.message;
  if (command === "portfolio") return portfolio(result.snapshot, result);
  if (command === "cashflow") return cashflow(result.snapshot, result);
  if (command === "risk") return risk(result.snapshot, result);
  if (command === "data") return dataStatus(result.snapshot, result);
  return morning(result.snapshot, result);
}

function morning(snapshot, result) {
  const nw = snapshot.net_worth, flow = snapshot.cash_flow, allocation = snapshot.allocation, health = snapshot.portfolio_health;
  return [
    "🌅 Morning CFO Brief", statusNotice(result), "",
    "1. Net Worth", `Total reconciled net worth: ${money(nw.total)}`, `Coverage: ${coverageLabel(snapshot)}`, "",
    `2. Cash Flow (${flow.period_label || "Current month"})`, `Income: ${money(flow.monthly_income)}`, `Spending: ${money(flow.monthly_spending)}`, `Savings rate: ${pct(flow.savings_rate)}`, `Investment transfers: ${money(flow.investment_transfers)}`, "",
    "3. Portfolio Structure", `Cash: ${pct(allocation.cash_percent)}`, `ETF: ${pct(allocation.etf_percent)}`, `Individual stocks: ${pct(allocation.individual_stocks_percent)}`, `Crypto: ${pct(allocation.crypto_percent)}`, `Concentration warning: ${health.concentration_warning ? "Yes" : "No"}`, "",
    "4. Portfolio Health", `Liquidity: ${title(health.liquidity_status)}`, `Diversification: ${title(health.diversification_status)}`, `Risk: ${title(health.risk_status)}`, "",
    "5. Data Coverage", ...institutionLines(snapshot), `Last sync: ${timestamp(snapshot.data_coverage.last_sync_at)}`, "",
    "6. CFO Read", cfoRead(snapshot, result), "", "7. Next Action", nextAction(snapshot, result),
  ].filter((line) => line !== null).join("\n");
}

function portfolio(snapshot, result) {
  const a = snapshot.allocation;
  return ["Portfolio Snapshot", statusNotice(result), `Net worth: ${money(snapshot.net_worth.total)}`, `Allocation: Cash ${pct(a.cash_percent)} | ETF ${pct(a.etf_percent)} | Stocks ${pct(a.individual_stocks_percent)} | Crypto ${pct(a.crypto_percent)}`, `Holdings coverage: ${holdingsCoverage(snapshot)}`, `Concentration: ${snapshot.portfolio_health.concentration_warning ? "Warning triggered" : "No warning triggered"}`, `Coverage: ${coverageLabel(snapshot)}`].filter(Boolean).join("\n");
}

function cashflow(snapshot, result) {
  const f = snapshot.cash_flow;
  return [`Cash Flow (${f.period_label || "Current month"})`, statusNotice(result), `Income: ${money(f.monthly_income)}`, `Spending: ${money(f.monthly_spending)}`, `Transfer-adjusted savings rate: ${pct(f.savings_rate)}`, `Investment transfers: ${money(f.investment_transfers)}`, `Uncategorized transactions: ${integer(f.uncategorized_transaction_count)}`].filter(Boolean).join("\n");
}

function risk(snapshot, result) {
  const a = snapshot.allocation, h = snapshot.portfolio_health;
  return ["Risk Snapshot", statusNotice(result), `Concentration: ${pct(a.single_asset_concentration_percent)} (${h.concentration_warning ? "warning" : "within configured limit"})`, `Cash exposure: ${pct(a.cash_percent)}`, `Crypto exposure: ${pct(a.crypto_percent)} (${h.crypto_warning ? "warning" : "within configured limit"})`, `Missing data: ${coverageWarnings(snapshot)}`, `Reconciliation: ${reconciliationSummary(snapshot)}`].filter(Boolean).join("\n");
}

function dataStatus(snapshot, result) {
  return ["Data Coverage", statusNotice(result), ...institutionLines(snapshot), `Last sync: ${timestamp(snapshot.data_coverage.last_sync_at)}`, `Coverage warnings: ${coverageWarnings(snapshot)}`].filter(Boolean).join("\n");
}

function cfoRead(snapshot, result) {
  if (result.status === "stale") return "The available reconciled data is stale, so current conditions cannot be assessed with confidence.";
  if (result.status === "partial") return "The reconciled data is usable but incomplete. Portfolio and cash-flow conclusions remain provisional until missing coverage is resolved.";
  if (snapshot.portfolio_health.concentration_warning) return "Portfolio risk is being driven by concentration rather than broad allocation balance.";
  if (snapshot.allocation.cash_percent > 40) return "A large share of assets is held in cash. This lowers volatility but may reduce long-term market exposure.";
  if (snapshot.cash_flow.monthly_income >= snapshot.cash_flow.monthly_spending) return "Cash flow remains positive this month, with no material concentration alert triggered.";
  return "Current-month spending exceeds income, while the reconciled portfolio data does not indicate a concentration alert.";
}

function nextAction(snapshot, result) {
  if (result.status === "stale") return "Review missing coverage";
  if ((snapshot.data_coverage.institutions || []).some((item) => item.status !== "Reconciled")) return "Reconcile institution data";
  if (result.status === "partial" || coverageWarnings(snapshot) !== "None") return "Review missing coverage";
  if (snapshot.portfolio_health.concentration_warning) return "Review concentration risk";
  if (Number(snapshot.cash_flow.uncategorized_transaction_count) > 0) return "Review duplicate/uncategorized transactions";
  if (snapshot.cash_flow.monthly_spending > snapshot.cash_flow.monthly_income) return "Review cash flow anomaly";
  return "No action required";
}

function institutionLines(snapshot) {
  const items = snapshot.data_coverage.institutions || [];
  if (!items.length) return ["Connected institutions: None"];
  return [`Connected institutions: ${items.map((item) => item.institution_name).join(", ")}`, ...items.map((item) => `${item.institution_name}: ${item.status}; balances ${coverage(item, "balances")}, transactions ${coverage(item, "transactions")}, holdings ${coverage(item, "holdings")}, crypto ${coverage(item, "crypto")}`)];
}

function holdingsCoverage(snapshot) { const values = (snapshot.data_coverage.institutions || []).map((item) => coverage(item, "holdings")); return values.length ? [...new Set(values)].join(", ") : "Unavailable"; }
function coverageWarnings(snapshot) {
  const warnings = [];
  if (snapshot.data_coverage.excluded_value_count > 0) warnings.push(`${snapshot.data_coverage.excluded_value_count} value(s) excluded`);
  for (const item of snapshot.data_coverage.institutions || []) {
    for (const warning of item.warnings || []) warnings.push(`${item.institution_name}: ${warning}`);
    for (const [field, value] of Object.entries(item.coverage || {})) if (["partial", "unavailable"].includes(value)) warnings.push(`${item.institution_name} ${field}: ${value}`);
  }
  return warnings.length ? warnings.join("; ") : "None";
}
function reconciliationSummary(s) { return `${s.data_coverage.reconciled_institution_count} of ${s.data_coverage.connected_institution_count} institutions reconciled`; }
function coverageLabel(s) { return s.data_coverage.coverage_status === "complete" ? "Complete" : "Partial"; }
function statusNotice(r) { return r.status === "stale" ? "Warning: snapshot is stale. Values below are from the last reconciled export." : r.status === "partial" ? "Warning: data coverage is partial." : null; }
function coverage(item, key) { return title(item.coverage?.[key] || "unavailable"); }
function money(v) { return Number.isFinite(Number(v)) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v)) : "Not available"; }
function pct(v) { return Number.isFinite(Number(v)) ? `${Number(v).toFixed(1)}%` : "Not available"; }
function integer(v) { return Number.isFinite(Number(v)) ? String(Math.trunc(Number(v))) : "Not available"; }
function timestamp(v) { return v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toISOString() : "Not available"; }
function title(v) { const text = String(v || "not available"); return text.charAt(0).toUpperCase() + text.slice(1); }
