import { integrateSectorEngineRows, percent, type SectorEngineRow } from "./market-research";
import type { ResearchRow, ResearchSystem } from "./research-system-types";

export type DashboardLink = {
  label: string;
  state: string;
  detail: string;
  href: string;
};

export type DashboardPriority = {
  rank: number;
  object: string;
  label: string;
  current: string;
  why: string;
  href: string;
  state: string;
};

export type ResearchTension = {
  id: string;
  objects: string;
  stateA: string;
  stateB: string;
  interpretation: string;
  confidence: string;
  href: string;
};

function value(row?: ResearchRow, fallback = "Unavailable") {
  return String(row?.value || row?.current || row?.state || row?.signal || fallback);
}

function detail(row?: ResearchRow, fallback = "No detail supplied.") {
  return String(row?.context || row?.why || row?.threshold || row?.reason || fallback);
}

function href(row?: ResearchRow, fallback = "/") {
  return String(row?.href || fallback);
}

function humanize(value: unknown, fallback = "Unavailable") {
  return String(value || fallback).replaceAll("_", " ");
}

function findRead(system: ResearchSystem, id: string) {
  return system.dashboard.reads.find((read) => read.id === id);
}

function measuredSectors(system: ResearchSystem) {
  const rows = system.modules.core_market.payload?.sectors as SectorEngineRow[] | undefined;
  const order = new Map((Array.isArray(rows) ? rows : []).map((row, index) => [row.ticker, index]));
  return integrateSectorEngineRows(rows, system.modules.core_market.state, system.sector_flow).sort((a, b) => (order.get(a.ticker) ?? Infinity) - (order.get(b.ticker) ?? Infinity));
}

export function dashboardStateStrip(system: ResearchSystem): DashboardLink[] {
  const inflation = findRead(system, "inflation");
  const risk = findRead(system, "risk");
  const liquidity = findRead(system, "liquidity");
  const macro = findRead(system, "us-policy");
  const leadership = measuredSectors(system).find(s => s.rel6m != null);
  const valuation = system.dashboard.valuation_flags.find((flag) => flag.state);
  return [
    { label: "Macro", state: value(macro), detail: detail(macro), href: href(macro, "/macro/world?region=US&detail=policy") },
    { label: "Inflation", state: value(inflation), detail: detail(inflation), href: href(inflation, "/macro/inflation") },
    { label: "Liquidity", state: value(liquidity), detail: detail(liquidity), href: href(liquidity, "/macro/conditions#liquidity") },
    { label: "Risk", state: value(risk), detail: detail(risk), href: href(risk, "/macro/conditions#regime") },
    { label: "Leadership", state: leadership?.name || "Unavailable", detail: leadership ? `${percent(leadership.rel6m)} 6M RS · ${leadership.lastUpdated} · ${leadership.sourceState}. Breadth and crowding unavailable.` : "No validated relative-strength observations in this snapshot.", href: leadership ? `/markets?sector=${leadership.slug}` : "/markets" },
    { label: "Valuation", state: valuation ? humanize(valuation.state) : "No aggregate flag", detail: valuation ? String(valuation.reason) : "Only recent company valuation flags are shown.", href: valuation?.ticker ? `/valuation/${valuation.ticker}` : href(valuation, "/valuation") }
  ];
}

export function marketLeadershipSummary(system: ResearchSystem) {
  return measuredSectors(system).filter(s => s.rel6m != null).slice(0, 4).map((sector) => ({
    ticker: sector.ticker,
    name: sector.name,
    rel6m: percent(sector.rel6m),
    rel6mValue: typeof sector.rel6m === "number" ? sector.rel6m : null,
    breadth: sector.breadth,
    crowding: sector.crowding,
    href: `/markets?sector=${sector.slug}`
  }));
}

/** Today page: sectors by one-month relative strength (the signal the scorecard kept), strongest and weakest. */
export function sectorLeadershipBars(system: ResearchSystem, each = 5) {
  const rows = measuredSectors(system)
    .filter((sector) => typeof sector.rel1m === "number" && Number.isFinite(sector.rel1m))
    .map((sector) => ({ ticker: sector.ticker, name: sector.name, value: sector.rel1m as number, href: `/markets?sector=${sector.slug}` }))
    .sort((a, b) => b.value - a.value);
  if (rows.length <= each * 2) return rows;
  return [...rows.slice(0, each), ...rows.slice(-each)];
}

export type MarketMove = { label: string; value: number; unit: string; text: string; note: string; href: string };

/** Today page: observed changes as numbers grouped by unit (%, bp, other), so bars share a scale only within a unit. */
export function marketMoves(system: ResearchSystem): MarketMove[] {
  return system.dashboard.what_changed.slice(0, 8).flatMap((item) => {
    const text = String(item.value ?? "");
    const match = text.match(/[-+−]?\d+(?:\.\d+)?/);
    if (!match) return [];
    const value = Number(match[0].replace("−", "-"));
    if (!Number.isFinite(value)) return [];
    const unit = /bp/i.test(text) ? "bp" : /%/.test(text) ? "%" : "level";
    const note = [item.period, item.interpretation && item.interpretation !== "Observed market change" ? item.interpretation : null].filter(Boolean).join(" · ");
    return [{ label: String(item.label ?? ""), value, unit, text, note, href: String(item.href || "/macro") }];
  });
}
