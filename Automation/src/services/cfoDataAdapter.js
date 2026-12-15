import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const DEFAULT_SNAPSHOT_PATH = "../investment-portfolio-tracker/data/exports/cfo_snapshot.json";
export const NO_RECONCILED_DATA = "No reconciled live financial data is available yet. Connect and reconcile an institution in Personal CFO Lab first.";
export const CFO_OFFLINE = "Local CFO is offline or snapshot is stale. Start Personal CFO on your Mac first.";

export async function loadCfoData(env = {}, { now = new Date() } = {}) {
  if (env.AGENT_MODE && env.AGENT_MODE !== "local") return { status: "offline", message: CFO_OFFLINE };
  const path = resolve(env.CFO_SNAPSHOT_PATH || DEFAULT_SNAPSHOT_PATH);
  let snapshot;
  try {
    snapshot = JSON.parse(await readFile(path, "utf8"));
  } catch {
    return { status: "offline", message: CFO_OFFLINE };
  }
  const error = validateSnapshot(snapshot);
  if (error) return { status: "invalid", message: error };
  if (snapshot.data_mode !== "LIVE_MODE" || snapshot.data_coverage.reconciled_institution_count < 1) {
    return { status: "unreconciled", message: NO_RECONCILED_DATA };
  }
  const maxAgeHours = positiveNumber(env.CFO_SNAPSHOT_MAX_AGE_HOURS, 36);
  const ageHours = (now.getTime() - new Date(snapshot.generated_at).getTime()) / 3_600_000;
  if (ageHours > maxAgeHours) return { status: "offline", message: CFO_OFFLINE };
  return { status: snapshot.data_coverage.coverage_status === "complete" ? "ready" : "partial", snapshot };
}

function validateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return "Personal CFO snapshot is invalid.";
  if (snapshot.currency !== "USD") return "Personal CFO snapshot is invalid: base currency must be USD.";
  if (snapshot.cash_flow?.period !== "current_month") return "Personal CFO snapshot is invalid: cash flow is not scoped to the current calendar month.";
  if (!snapshot.generated_at || Number.isNaN(new Date(snapshot.generated_at).getTime())) return "Personal CFO snapshot is invalid: generation timestamp is missing.";
  if (!snapshot.net_worth || !snapshot.cash_flow || !snapshot.allocation || !snapshot.portfolio_health || !snapshot.data_coverage) return "Personal CFO snapshot is invalid: required aggregate sections are missing.";
  return null;
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
