"use client";
import { StatusBadge } from "./StatusBadge";
import { MarketsOverview } from "../markets/MarketsOverview";
import { isRotation } from "../markets/RotationReading";
import { isOnchain } from "../markets/OnchainCard";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { integrateSectorEngineRows, type SectorEngineRow, type SectorFlowRow, type SectorResearchObject } from "../../lib/market-research";
import { SectorPage } from "../markets/SectorPage";
import type { ResearchSystem } from "../../lib/research-system-types";
import { MacroOverviewSurface } from "../macro/MacroOverviewSurface";
import { ValuationSearch } from "../valuation/ValuationSearch";

function title(value: string) { return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function Badge({ value }: { value: string }) { return <StatusBadge value={value} />; }

export function ObjectHeader({ eyebrow, title: heading, summary }: { eyebrow: string; title: string; summary: string; state?: string }) {
  return <header className="engine-module-header object-page-header"><div><span>{eyebrow}</span><h1>{heading}</h1>{summary ? <p>{summary}</p> : null}</div></header>;
}


export function MacroOverview({ system }: { system: ResearchSystem }) {
  return <MacroOverviewSurface system={system} />;
}

export function MarketsResearch({ system }: { section: string; system: ResearchSystem }) {
  const params = useSearchParams();
  const sectorParam = params.get("sector");
  const core = system.modules.core_market.payload ?? {};
  const sectorList = integrateSectorEngineRows((core.sectors ?? []) as SectorEngineRow[], system.modules.core_market.state, system.sector_flow);
  // Checklist 19.2: with no sector chosen, Markets is the whole-market overview.
  if (!sectorParam) return <MarketsOverview sectorList={sectorList} asOf={sectorList.map((item) => item.lastUpdated).filter((day) => /^\d{4}-/.test(day)).sort().pop()} rotation={isRotation(system.rotation) ? system.rotation : null} onchain={isOnchain(system.onchain) ? system.onchain : null} />;
  return <MarketsRotationSurface sectorList={sectorList} selectedSector={sectorParam} flow={system.sector_flow} />;
}

export function SectorResearch({ sector, system }: { sector: string; system: ResearchSystem }) {
  const core = system.modules.core_market.payload ?? {};
  const sectorList = integrateSectorEngineRows((core.sectors ?? []) as SectorEngineRow[], system.modules.core_market.state, system.sector_flow);
  return <MarketsRotationSurface sectorList={sectorList} selectedSector={sector} flow={system.sector_flow} />;
}

const SECTOR_SLUG_ALIASES: Record<string, string> = {
  "information-technology": "technology",
  "health-care": "healthcare",
  "communication": "xlc",
  "communication-services": "xlc",
  "consumer-discretionary": "xly",
  "consumer-staples": "xlp",
  "materials": "xlb",
  "real-estate": "xlre",
  "financial": "financials",
  "industrial": "industrials",
};

/** One sector's page (rebuilt 2026-11-27). The old rotation map and 34-row table now live on the overview's Map view. */
function MarketsRotationSurface({ sectorList, selectedSector, flow }: { sectorList: SectorResearchObject[]; selectedSector?: string | null; flow?: Record<string, SectorFlowRow> }) {
  const rawSlug = (selectedSector || "").toLowerCase().replaceAll("_", "-");
  const normalized = SECTOR_SLUG_ALIASES[rawSlug] ?? rawSlug;
  const selected = sectorList.find((sector) => sector.slug === normalized || sector.name.toLowerCase() === normalized || sector.ticker.toLowerCase() === normalized);
  if (!selected) return <section className="valuation-framework-state"><h1>Sector unavailable</h1><p>No sector matches {selectedSector}.</p><Link href="/markets">Back to all sectors →</Link></section>;
  return <div className="engine-module markets-research-surface"><SectorPage sector={{ ...selected, flow: flow?.[selected.ticker] }} sectorList={sectorList} /></div>;
}

export function ValuationIndex() {
  return <div className="engine-module valuation-index"><ObjectHeader eyebrow="VALUATION / ECONOMICS VS EXPECTATIONS" title="Intrinsic valuation" summary="Start with economic reality versus market expectations, then inspect assumptions, DCF mechanics, reverse DCF, sensitivity, validation, and evidence inside one valuation object." /><ValuationSearch /><section className="research-launch-grid">{[["MSFT", "Microsoft", "Dynamic benchmark"], ["GOOG", "Alphabet", "FCFF/SBC reconciliation benchmark"], ["PLTR", "Palantir", "No-solution market-implied state"], ["JPM", "JPMorgan", "Framework required"]].map(([symbol, name, note]) => <Link href={`/valuation/${symbol}`} key={symbol}><span>{symbol}</span><strong>{name}</strong><p>{note}</p><i>Open valuation →</i></Link>)}</section><section className="object-section"><header><div><span>VALUATION OBJECT MODEL</span><h2>Company economics → model assumptions → market-implied expectations</h2></div></header><div className="research-depth-row">{["Snapshot", "Economics vs Model", "DCF", "Reverse DCF", "Sensitivity", "Validation", "Evidence"].map((item, index) => <article key={item}><span>{String(index + 1).padStart(2, "0")}</span><strong>{item}</strong><small>Deep-linkable view</small></article>)}</div></section></div>;
}

export function LabsSurface({ section, system }: { section: string; system: ResearchSystem }) {
  return <div className="engine-module"><ObjectHeader eyebrow={`LABS / ${section.toUpperCase()}`} title={title(section)} summary="Access to cached and prior research states where currently available. Future history is not fabricated." state="PARTIAL" /><section className="engine-ledger"><header><h2>Available snapshots</h2><span>Last-valid cache</span></header>{system.dashboard.freshness.map((item, index) => <article key={index}><strong>{item.label ?? item.module ?? "Research engine"}</strong><Badge value={String(item.state ?? "CACHED")} /><span>{String(item.as_of ?? item.context ?? "Timestamp unavailable")}</span></article>)}</section></div>;
}

