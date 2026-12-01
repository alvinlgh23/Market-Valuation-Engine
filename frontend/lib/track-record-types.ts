// Types for the Track record page. Every field is copied from a stored file; nothing here is computed from prices.

export type ReadingGroup = "RICH" | "MATCHES" | "CHEAP";
export type Horizon = "1m" | "3m" | "6m" | "12m";
export const HORIZON_KEYS: readonly Horizon[] = ["1m", "3m", "6m", "12m"];

/** Section A: forward-only record of the valuation reading on company cards (data/history/track_record.json). */
export type LiveCell = {
  matured: number;
  companies: number;
  tested: boolean;
  nextCheck: string | null;
  medianExcess: number | null;
  shareAsExpected: number | null;
};
export type LiveGroup = { key: ReadingGroup; spells: number; companies: number; since: string | null; horizons: Record<Horizon, LiveCell> };
export type LiveSpell = {
  ticker: string;
  date: string;
  label: string;
  group: ReadingGroup;
  due: Partial<Record<Horizon, string>>;
  /** Only matured horizons carry a value; the rest are null. */
  excess: Partial<Record<Horizon, number | null>>;
};
export type LiveRecord = {
  asOf: string | null;
  minSpells: number;
  minTickers: number;
  benchmark: string;
  method: string | null;
  groups: LiveGroup[];
  /** Null when the stored file predates the per-spell list (it appears after the next daily run). */
  spells: LiveSpell[] | null;
};

/** Section B and C: the backtest scorecard (data/signal_validation.json). */
export type SignalVerdict = "INFORMATIVE" | "WEAK" | "NO_INFORMATION" | "REVERSED" | string;
export type SignalHorizon = { stat: number | null; t: number | null; hitRate: number | null; samples: number | null; pairs: number | null };
export type SignalRow = {
  key: string;
  family: "sector" | "macro";
  verdict: SignalVerdict;
  oneMonth: SignalHorizon | null;
  threeMonth: SignalHorizon | null;
  first: string | null;
  last: string | null;
};
export type RegimeCell = { mean: number | null; days: number | null; samples: number | null };
export type RegimeRow = { regime: string; oneMonth: RegimeCell | null; threeMonth: RegimeCell | null };
export type SignalScorecard = {
  sector: SignalRow[];
  macro: SignalRow[];
  cardRemovals: string[];
  reversed: string[];
  regimes: RegimeRow[];
  first: string | null;
  last: string | null;
  method: string | null;
};

/** Section D: factor patterns from the research system's environment layer. */
export type FactorPattern = {
  id: string;
  name: string;
  state: string | null;
  asOf: string | null;
  predictive: boolean;
  verdict: string;
  text: string;
  corr: number | null;
  tStat: number | null;
  samples: number | null;
  horizon: string | null;
};

/** Section E: company factor exposures (data/exposure_validation.json). */
export type ExposureRow = {
  group: string;
  factor: string;
  status: string;
  direction: number | null;
  proxy: string | null;
  beta: number | null;
  tStat: number | null;
  agreement: number | null;
  weeks: number | null;
  reason: string | null;
};
export type ExposureSummary = {
  thresholds: Record<string, string>;
  counts: Record<string, number>;
  groups: number;
  rows: ExposureRow[];
  first: string | null;
  last: string | null;
  method: string | null;
};

/** Section E: macro scenario gate (data/scenario_validation.json). */
export type ScenarioMethod = { key: string; what: string; verdict: string; periods: number | null; tStat: number | null; beatShare: number | null; baselineShare: number | null; baseline: string | null };
export type ScenarioLink = { key: string; claim: string; verdict: string; samples: number | null; corr: number | null; tStat: number | null };
export type ScenarioSummary = { generatedOn: string | null; passRule: string | null; methods: ScenarioMethod[]; links: ScenarioLink[]; method: string | null };

export type TrackRecordPayload = {
  live: LiveRecord | null;
  signals: SignalScorecard | null;
  factors: FactorPattern[] | null;
  exposures: ExposureSummary | null;
  scenarios: ScenarioSummary | null;
};
