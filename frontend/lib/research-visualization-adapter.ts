import type { QuantitativeDatum, RankedResearchItem, TimeSeriesDefinition } from "./visualization-types";

type Json = Record<string, unknown>;

function json(value: unknown): Json { return (value && typeof value === "object" ? value : {}) as Json; }
function number(value: unknown): number | null { return typeof value === "number" && Number.isFinite(value) ? value : null; }

export function normalizeKospiFactors(payload: Json): QuantitativeDatum[] {
  const results = (json(payload.sweep).results || []) as Json[];
  return results.map((factor) => ({ id: String(factor.key), label: String(factor.label), value: Number(factor.score || 0), unit: "score / 10", status: String(factor.strength || "UNAVAILABLE"), confidence: Number(json(factor.detail).obs || 0) > 0 ? "OBSERVED" : "INSUFFICIENT", context: `r=${factor.corr}; adjusted p=${factor.pval}; ${Number(json(factor.detail).obs || 0)} observations.`, scaleGroup: "kospi-factor" }));
}

export function normalizeKospiHistory(payload: Json, factorKey: string): TimeSeriesDefinition | null {
  const factor = ((json(payload.sweep).results || []) as Json[]).find((item) => item.key === factorKey);
  if (!factor) return null;
  const history = (json(factor.detail).history || []) as Json[];
  return { id: `kospi-${factorKey}`, label: `${factor.label} proxy vs KOSPI`, unit: "normalized index", comparisonLabel: "KOSPI", source: String(factor.data_source || ""), points: history.map((point) => ({ date: String(point.t), value: number(point.signal), comparison: number(point.benchmark) })) };
}

export function normalizeKospiVolatility(payload: Json): RankedResearchItem[] {
  const volatility = json(json(payload.sweep).volatility);
  const current = number(volatility.current_vol);
  const average = number(volatility.avg_vol);
  return [
    ...(current === null ? [] : [{ id: "current", rank: 1, label: "Current GARCH volatility", group: "GARCH(1,1) daily volatility", status: String(volatility.regime || "OBSERVED"), current: `${current.toFixed(3)}%`, magnitude: current, unit: "% / day", reason: `Clustering: ${volatility.clustering}; persistence ${volatility.persistence}`, threshold: "Compare with sample average" }]),
    ...(average === null ? [] : [{ id: "average", rank: 2, label: "Average volatility", group: "Sample reference", status: "REFERENCE", current: `${average.toFixed(3)}%`, magnitude: average, unit: "% / day", reason: "Existing engine sample average; not a forecast.", threshold: "Reference" }]),
  ];
}
