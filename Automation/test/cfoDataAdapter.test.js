import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CFO_OFFLINE, NO_RECONCILED_DATA, loadCfoData } from "../src/services/cfoDataAdapter.js";
import { renderCfoCommand } from "../src/services/cfoMorning.js";

test("missing snapshot returns the local CFO offline message", async () => {
  const result = await loadCfoData({ CFO_SNAPSHOT_PATH: join(tmpdir(), "missing-cfo-snapshot.json") });
  assert.equal(result.status, "offline");
  assert.equal(result.message, CFO_OFFLINE);
});

test("cloud mode never reads a CFO snapshot", async () => {
  const path = await snapshotFile(snapshot({}));
  const result = await loadCfoData({ AGENT_MODE: "cloud", CFO_SNAPSHOT_PATH: path });
  assert.equal(result.status, "offline");
  assert.equal(result.message, CFO_OFFLINE);
});

test("demo or unreconciled data returns the reconciliation gate", async () => {
  const path = await snapshotFile(snapshot({ data_mode: "DEMO_MODE", reconciled: 0 }));
  const result = await loadCfoData({ CFO_SNAPSHOT_PATH: path });
  assert.equal(result.message, NO_RECONCILED_DATA);
});

test("stale snapshot returns the local CFO offline message", async () => {
  const path = await snapshotFile(snapshot({ generated_at: "2026-06-18T00:00:00Z" }));
  const result = await loadCfoData({ CFO_SNAPSHOT_PATH: path, CFO_SNAPSHOT_MAX_AGE_HOURS: "24" }, { now: new Date("2026-06-20T12:00:00Z") });
  assert.equal(result.status, "offline");
  assert.equal(renderCfoCommand("morning", result), CFO_OFFLINE);
});

test("partial reconciled coverage is explicit", async () => {
  const path = await snapshotFile(snapshot({ coverage_status: "partial", holdings: "unavailable" }));
  const result = await loadCfoData({ CFO_SNAPSHOT_PATH: path }, { now: new Date("2026-06-20T13:00:00Z") });
  const message = renderCfoCommand("morning", result);
  assert.equal(result.status, "partial");
  assert.match(message, /Coverage: Partial/);
  assert.match(message, /Review missing coverage/);
  assert.doesNotMatch(message, /buy|sell|Korea|WAT|travel/iu);
});

test("all CFO commands avoid account identifiers", async () => {
  const path = await snapshotFile(snapshot({}));
  const result = await loadCfoData({ CFO_SNAPSHOT_PATH: path }, { now: new Date("2026-06-20T13:00:00Z") });
  for (const command of ["morning", "portfolio", "cashflow", "risk", "data"]) {
    const message = renderCfoCommand(command, result);
    assert.ok(message.length > 20);
    assert.doesNotMatch(message, /item-|account-|access_token/iu);
  }
});

async function snapshotFile(value) {
  const directory = await mkdtemp(join(tmpdir(), "cfo-adapter-"));
  const path = join(directory, "snapshot.json");
  await writeFile(path, JSON.stringify(value));
  return path;
}

function snapshot(overrides) {
  const reconciled = overrides.reconciled ?? 1;
  return {
    schema_version: 1, generated_at: overrides.generated_at || "2026-06-20T12:00:00Z", currency: "USD", data_mode: overrides.data_mode || "LIVE_MODE",
    net_worth: { total: 10000, cash: 4000, investments: 6000, crypto: 0, liabilities: 0 },
    cash_flow: { monthly_income: 3000, monthly_spending: 1500, savings_rate: 20, investment_rate: 16.7, investment_transfers: 500, uncategorized_transaction_count: 0, emergency_fund_months: 6, period: "current_month", period_label: "June 2026" },
    allocation: { cash_percent: 40, etf_percent: 60, individual_stocks_percent: 0, crypto_percent: 0, single_asset_concentration_percent: 30 },
    portfolio_health: { liquidity_status: "healthy", diversification_status: "no concentration warning", risk_status: "within configured limits", concentration_warning: false, crypto_warning: false },
    data_coverage: { coverage_status: overrides.coverage_status || "complete", connected_institution_count: reconciled, reconciled_institution_count: reconciled, excluded_value_count: 0, last_sync_at: "2026-06-20T11:55:00Z", institutions: reconciled ? [{ institution_name: "Chase", status: "Reconciled", coverage: { balances: "available", transactions: "available", holdings: overrides.holdings || "available", crypto: "available" }, warnings: [] }] : [] },
  };
}
