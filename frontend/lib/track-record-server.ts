import { readFile } from "node:fs/promises";
import path from "node:path";
import { FACTOR_NAMES } from "./alerts.mjs";
import { loadResearchSystem } from "./research-server";
import { HORIZON_KEYS } from "./track-record-types";
import type {
  ExposureRow, ExposureSummary, FactorPattern, Horizon, LiveCell, LiveGroup, LiveRecord, LiveSpell, ReadingGroup, RegimeCell, RegimeRow,
  ScenarioSummary, SignalHorizon, SignalRow, SignalScorecard, TrackRecordPayload
} from "./track-record-types";

// The track record page reads only what the engines already stored. Each file is optional: a missing or unreadable
// file gives null for its section and nothing else changes.

const ROOT = path.resolve(process.cwd(), "..");
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

async function readJson(...parts: string[]): Promise<Json | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path.join(ROOT, ...parts), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Json) : null;
  } catch { return null; }
}

const GROUPS: ReadingGroup[] = ["RICH", "MATCHES", "CHEAP"];
const isGroup = (v: unknown): v is ReadingGroup => GROUPS.includes(v as ReadingGroup);

export function parseLive(raw: Json | null): LiveRecord | null {
  if (!raw || !raw.groups) return null;
  const groups: LiveGroup[] = GROUPS.map((key) => {
    const g = obj(obj(raw.groups)[key]);
    const horizons = {} as Record<Horizon, LiveCell>;
    for (const h of HORIZON_KEYS) {
      const c = obj(obj(g.horizons)[h]);
      horizons[h] = { matured: num(c.matured) ?? 0, companies: num(c.companies) ?? 0, tested: c.tested === true, nextCheck: str(c.next_check),
        medianExcess: num(c.median_excess), shareAsExpected: num(c.share_as_expected) };
    }
    return { key, spells: num(g.spells) ?? 0, companies: num(g.companies) ?? 0, since: str(g.since), horizons };
  });
  const spells: LiveSpell[] | null = Array.isArray(raw.spells)
    ? raw.spells.map(obj).filter((s) => str(s.ticker) && str(s.date) && isGroup(s.group)).map((s) => {
        const due: LiveSpell["due"] = {}, excess: LiveSpell["excess"] = {};
        for (const h of HORIZON_KEYS) { const d = str(obj(s.due)[h]); if (d) due[h] = d; excess[h] = num(obj(s.excess)[h]); }
        return { ticker: String(s.ticker), date: String(s.date), label: str(s.label) ?? "", group: s.group as ReadingGroup, due, excess };
      })
    : null;
  return { asOf: str(raw.as_of), minSpells: num(raw.min_spells) ?? 20, minTickers: num(raw.min_tickers) ?? 10, benchmark: str(raw.benchmark) ?? "SPY",
    method: str(raw.method), groups, spells };
}

function signalHorizon(v: unknown, statKey: "mean_ic" | "corr", samplesKey: "sample_dates" | "samples"): SignalHorizon | null {
  const h = obj(v);
  if (!Object.keys(h).length) return null;
  return { stat: num(h[statKey]), t: num(h.t_stat), hitRate: num(h.hit_rate), samples: num(h[samplesKey]), pairs: num(h.pairs) };
}

function signalRows(family: "sector" | "macro", raw: unknown): SignalRow[] {
  const statKey = family === "sector" ? "mean_ic" : "corr", samplesKey = family === "sector" ? "sample_dates" : "samples";
  return Object.entries(obj(raw)).map(([key, value]) => {
    const e = obj(value), h = obj(e.horizons);
    const stamps = Object.values(h).map(obj);
    const firsts = stamps.map((x) => str(x.first)).filter((x): x is string => !!x).sort();
    const lasts = stamps.map((x) => str(x.last)).filter((x): x is string => !!x).sort();
    return { key, family, verdict: str(e.verdict) ?? "WEAK", oneMonth: signalHorizon(h["1M"], statKey, samplesKey), threeMonth: signalHorizon(h["3M"], statKey, samplesKey),
      first: firsts[0] ?? null, last: lasts[lasts.length - 1] ?? null };
  });
}

function regimeCell(v: unknown): RegimeCell | null {
  const c = obj(v);
  return Object.keys(c).length ? { mean: num(c.mean_forward_return), days: num(c.days), samples: num(c.non_overlapping_samples) } : null;
}

export function parseSignals(raw: Json | null): SignalScorecard | null {
  if (!raw || !raw.sector || !raw.macro) return null;
  const sector = signalRows("sector", raw.sector), macro = signalRows("macro", raw.macro);
  const forward = obj(raw.risk_regime_forward_spy);
  const names = Array.from(new Set([...Object.keys(obj(forward["1M"])), ...Object.keys(obj(forward["3M"]))]));
  const regimes: RegimeRow[] = names.map((regime) => ({ regime, oneMonth: regimeCell(obj(forward["1M"])[regime]), threeMonth: regimeCell(obj(forward["3M"])[regime]) }));
  const all = [...sector, ...macro];
  const firsts = all.map((r) => r.first).filter((x): x is string => !!x).sort(), lasts = all.map((r) => r.last).filter((x): x is string => !!x).sort();
  return { sector, macro, cardRemovals: arr(raw.card_removals).map(String), reversed: arr(raw.reversed).map(String), regimes,
    first: firsts[0] ?? null, last: lasts[lasts.length - 1] ?? null, method: str(raw.method) };
}

export function parseFactors(environment: unknown): FactorPattern[] | null {
  const factors = obj(obj(environment).factors);
  const out: FactorPattern[] = [];
  for (const id of Object.keys(FACTOR_NAMES)) {
    const f = obj(factors[id]), t = obj(f.track_record);
    if (!Object.keys(f).length || !Object.keys(t).length) continue;
    out.push({ id, name: FACTOR_NAMES[id], state: str(f.state), asOf: str(f.as_of) ?? str(obj(environment).as_of), predictive: t.predictive === true,
      verdict: str(t.verdict) ?? "NOT_TESTED", text: str(t.text) ?? "Not tested against market returns yet.", corr: num(t.corr), tStat: num(t.t_stat),
      samples: num(t.samples), horizon: str(t.horizon) });
  }
  return out.length ? out : null;
}

export function parseExposures(raw: Json | null): ExposureSummary | null {
  if (!raw || !raw.results) return null;
  const rows: ExposureRow[] = [];
  const counts: Record<string, number> = {};
  const weeks: string[] = [], lasts: string[] = [];
  const results = obj(raw.results);
  for (const [group, factors] of Object.entries(results)) {
    for (const [factor, value] of Object.entries(obj(factors))) {
      const e = obj(value), status = str(e.status) ?? "UNTESTED";
      counts[status] = (counts[status] ?? 0) + 1;
      if (str(e.first_week)) weeks.push(String(e.first_week));
      if (str(e.last_week)) lasts.push(String(e.last_week));
      rows.push({ group, factor, status, direction: num(e.direction), proxy: str(e.proxy_etf), beta: num(e.beta), tStat: num(e.t_stat),
        agreement: num(e.rolling_sign_agreement), weeks: num(e.weeks), reason: str(e.reason) });
    }
  }
  const thresholds = Object.fromEntries(Object.entries(obj(raw.thresholds)).map(([k, v]) => [k, String(v)]));
  return { thresholds, counts, groups: Object.keys(results).length, rows, first: weeks.sort()[0] ?? null, last: lasts.sort().slice(-1)[0] ?? null, method: str(raw.method) };
}

export function parseScenarios(raw: Json | null): ScenarioSummary | null {
  if (!raw || !raw.methods) return null;
  const methods = Object.entries(obj(raw.methods)).map(([key, v]) => {
    const m = obj(v);
    return { key, what: str(m.what) ?? key, verdict: str(m.verdict) ?? "FAILED", periods: num(m.periods), tStat: num(m.t_stat), beatShare: num(m.beat_share),
      baselineShare: num(m.baseline_share), baseline: str(m.baseline) };
  });
  const links = Object.entries(obj(raw.links)).map(([key, v]) => {
    const l = obj(v);
    return { key, claim: str(l.claim) ?? key, verdict: str(l.verdict) ?? "NO_LINK", samples: num(l.samples), corr: num(l.corr), tStat: num(l.t_stat) };
  });
  return { generatedOn: str(raw.generated_on), passRule: str(raw.pass_rule), methods, links, method: str(raw.method) };
}

export async function loadTrackRecord(): Promise<TrackRecordPayload> {
  const [live, signals, exposures, scenarios, factors] = await Promise.all([
    readJson("data", "history", "track_record.json"),
    readJson("data", "signal_validation.json"),
    readJson("data", "exposure_validation.json"),
    readJson("data", "scenario_validation.json"),
    loadResearchSystem().then((r) => parseFactors((r.data as unknown as { environment?: unknown }).environment)).catch(() => null)
  ]);
  return { live: parseLive(live), signals: parseSignals(signals), factors, exposures: parseExposures(exposures), scenarios: parseScenarios(scenarios) };
}
