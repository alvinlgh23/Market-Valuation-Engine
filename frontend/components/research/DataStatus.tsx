"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ResearchSystem } from "../../lib/research-system-types";

export type DataStatusInfo = {
  source: string;
  snapshotId: string;
  state: string;
  retained: boolean;
  error?: string | null;
  refreshing?: boolean;
};

function latestObservation(system: ResearchSystem) {
  const rows = system.modules.core_market.payload?.sectors;
  if (!Array.isArray(rows)) return null;
  return rows.reduce<string | null>((latest, row) => {
    const date = typeof row?.as_of === "string" ? row.as_of : null;
    return date && (!latest || date > latest) ? date : latest;
  }, null);
}

const STATE_WORD: Record<string, string> = { LIVE: "Refreshed", CACHED: "Saved data", STALE: "Out of date", PARTIAL: "Partial", INSUFFICIENT: "Partial", UNAVAILABLE: "No data" };

function dayMonth(day: string) {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : `${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`;
}

const WARNING_WORDS = new Set(["Out of date", "Partial", "No data", "Unknown"]);

/**
 * The single place on a page where data provenance is shown. One visible line ("Data to 4 Dec", plus a warning
 * word only when the data is stale or partial) and the Refresh button; source, snapshot, generation time and
 * module freshness are folded into "Data details", closed by default. Nothing is removed, only folded.
 */
export function DataStatus({ system, info, onRefresh }: { system: ResearchSystem; info: DataStatusInfo; onRefresh: () => void }) {
  const asOf = latestObservation(system);
  const word = info.error ? "Out of date" : STATE_WORD[String(info.state).toUpperCase()] ?? "Unknown";
  const rows = system.modules.core_market.payload?.sectors;
  return <div className="data-status" data-research-status role="status">
    <span className="data-status-line">{asOf ? `Data to ${dayMonth(asOf)}` : "Data date unavailable"}{WARNING_WORDS.has(word) ? <> · <span className="data-status-warn">{word}</span></> : null}</span>
    <details className="data-status-details">
      <summary>Data details</summary>
      <dl>
        <div><dt>State</dt><dd>{word}</dd></div>
        {asOf ? <div><dt>Market data as of</dt><dd>{asOf}</dd></div> : null}
        <div><dt>Source</dt><dd>{info.retained ? "Retained previous snapshot" : info.source}</dd></div>
        <div><dt>Snapshot</dt><dd>Core snapshot {info.snapshotId}</dd></div>
        <div><dt>Sector rows</dt><dd>{Array.isArray(rows) ? rows.length : 0}</dd></div>
        <div><dt>Generated</dt><dd>{system.generated_at?.replace("T", " ")} (generation time, not an observation date)</dd></div>
        {info.error ? <div><dt>Problem</dt><dd>{info.error}</dd></div> : null}
      </dl>
      <ul aria-label="Module freshness">{system.dashboard.freshness.map((item) => <li key={String(item.module)}><span>{item.module}</span><span>{String(item.state || "UNAVAILABLE")}</span><span>{String(item.as_of || "date unavailable")}</span></li>)}</ul>
    </details>
    <button type="button" className="pill-button" onClick={onRefresh} disabled={info.refreshing} aria-label="Refresh measurements">{info.refreshing ? "Refreshing…" : "Refresh"}</button>
  </div>;
}

/** DataStatus for server-rendered pages that do not run the client research runtime. */
export function PageDataStatus({ system, meta }: { system: ResearchSystem; meta?: { source?: string; core_snapshot_id?: string; error?: string; fallback?: boolean } }) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(meta?.error ?? null);
  const info: DataStatusInfo = {
    source: meta?.source || "Python research",
    snapshotId: meta?.core_snapshot_id || "unidentified",
    state: meta?.fallback ? "STALE" : system.modules.core_market.state,
    retained: false,
    error,
    refreshing,
  };
  const refresh = () => {
    setRefreshing(true);
    fetch("/api/research?scope=full&refresh=1", { cache: "no-store" })
      .then(async response => {
        const result = await response.json();
        // A visitor is told the refresh is owner-only (403 LIMITED) instead of the message silently clearing.
        if (!response.ok && result.status === "LIMITED") { setError(result.error ?? "Refresh unavailable."); return; }
        setError(result.meta?.error ?? null); router.refresh();
      })
      .catch(failure => setError(`Refresh unavailable; retaining displayed historical snapshot: ${failure instanceof Error ? failure.message : String(failure)}`))
      .finally(() => setRefreshing(false));
  };
  return <DataStatus system={system} info={info} onRefresh={refresh} />;
}
