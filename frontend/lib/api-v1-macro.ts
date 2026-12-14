import type { LoadedResearch } from "./research-server";

export type MacroState = "CURRENT" | "STALE" | "PARTIAL" | "INSUFFICIENT" | "UNAVAILABLE";

/** The state of the data, from what the engine actually returned (never assumed CURRENT):
 *  a fallback to an older copy is STALE; a market module without a usable snapshot is UNAVAILABLE or INSUFFICIENT;
 *  a world view the engine marks stale or unavailable lowers a CURRENT market to PARTIAL. */
export function macroState(result: LoadedResearch): MacroState {
  if (result.meta.fallback) return "STALE";
  const core = result.data.modules?.core_market as { state?: string; payload?: { data_quality?: { state?: string } } | null } | undefined;
  const market = String(core?.state ?? "UNAVAILABLE").toUpperCase();
  if (market === "UNAVAILABLE" || !core?.payload) return "UNAVAILABLE";
  if (market === "STALE") return "STALE";
  if (market === "INSUFFICIENT" || core.payload.data_quality?.state !== "AVAILABLE") return "INSUFFICIENT";
  const world = String((result.data.world as { data_state?: string } | undefined)?.data_state ?? "UNAVAILABLE").toUpperCase();
  if (market === "PARTIAL" || !["LIVE", "CACHED", "CURRENT"].includes(world)) return "PARTIAL";
  return "CURRENT";
}

/** The newest observation date behind the market numbers, or null when none is known (never the assembly time). */
export function macroAsOf(result: LoadedResearch): string | null {
  const macro = (result.data.modules?.core_market as { payload?: { macro?: Record<string, unknown> } | null } | undefined)?.payload?.macro ?? {};
  const dates = Object.entries(macro).filter(([k, v]) => /(_observed_at|_as_of|_date)$/.test(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)).map(([, v]) => String(v));
  return dates.length ? dates.sort().at(-1)! : null;
}
