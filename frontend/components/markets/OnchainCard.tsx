// Crypto: on-chain (owner-approved 2026-12-04). Single, dated measurements from engine/onchain.py; every sentence is
// written there. Nothing is worked out, scored or combined here, and a missing value stays missing.

export type OnchainRange = { percentile?: number; label?: string; days: number; low?: number; high?: number };
export type OnchainFact = {
  id: string; label: string; value: number | null; unit: string | null; as_of: string | null; sentence: string | null;
  range_position: OnchainRange | null; source: string; source_url: string;
  state: "OK" | "STALE" | "NOT_SET_UP" | "FAILED" | "SCHEMA_MISMATCH" | "MISSING";
};
export type Onchain = { facts: OnchainFact[]; fetched_at: string | null; note?: string };

export function isOnchain(value: unknown): value is Onchain {
  return !!value && typeof value === "object" && Array.isArray((value as Onchain).facts) && (value as Onchain).facts.length > 0;
}

function shown(fact: OnchainFact) {
  const value = fact.value;
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (fact.unit === "x") return `${value.toFixed(2)}×`;
  if (fact.unit === "pct") return `${(fact.id === "old_coins" ? value * 100 : value).toFixed(1)}%`;
  const abs = Math.abs(value), sign = value < 0 ? "−" : "";
  return abs >= 1e12 ? `${sign}$${(abs / 1e12).toFixed(2)}T` : abs >= 1e9 ? `${sign}$${(abs / 1e9).toFixed(1)}B` : abs >= 1e6 ? `${sign}$${(abs / 1e6).toFixed(0)}M` : `${sign}$${abs.toFixed(0)}`;
}

const STATE_NOTE: Partial<Record<OnchainFact["state"], string>> = {
  STALE: "Older than 3 days", FAILED: "Latest refresh failed", SCHEMA_MISMATCH: "Wrong Dune query", MISSING: "Missing",
};

export function OnchainCard({ onchain }: { onchain: Onchain }) {
  // Facts whose source is not connected yet are left out and named once, instead of a row each.
  const pending = onchain.facts.filter((fact) => fact.state === "NOT_SET_UP");
  const facts = onchain.facts.filter((fact) => fact.state !== "NOT_SET_UP");
  return <section className="tdy-card mkt-onchain" aria-label="Crypto: on-chain">
    <header><h2>Crypto: on-chain</h2><small>Single measurements, each with its date and source</small></header>
    <ul>{facts.map((fact) => {
      const rangeChip = fact.range_position?.label;
      return <li key={fact.id} className={`mkt-onchain-row ${fact.state.toLowerCase()}`}>
        <span className="mkt-onchain-label">{fact.label}</span>
        <b>{shown(fact)}</b>
        <p>{fact.sentence}</p>
        <span className="mkt-onchain-meta">
          {rangeChip ? <i className="mkt-onchain-chip">{rangeChip}</i> : null}
          {STATE_NOTE[fact.state] ? <i className="mkt-onchain-chip warn">{STATE_NOTE[fact.state]}</i> : null}
          {fact.as_of ? <small>{fact.as_of}</small> : null}
          <a href={fact.source_url} target="_blank" rel="noreferrer">{fact.source}</a>
        </span>
      </li>;
    })}</ul>
    {pending.length ? <p className="mkt-onchain-note">Not connected yet: {pending.map((fact) => fact.label.charAt(0).toLowerCase() + fact.label.slice(1)).join(", ")}.</p> : null}
    <p className="mkt-onchain-note">Single measurements, not a signal. Bitcoin&apos;s own exchange flows are not covered.</p>
  </section>;
}
