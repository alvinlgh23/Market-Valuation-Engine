// Where the money went (owner-approved 2026-12-01). The sentences come from engine/rotation.py with fixed rules;
// nothing is worked out here. Price against the S&P 500, never a score or a recommendation.

export type RotationPair = { from: string; to: string; from_name: string; to_name: string; state: string; sentence: string };
export type RotationHorizon = { metric: string; label: string; pairs: RotationPair[]; went: { gained: Array<{ etf: string; name: string; value: number }> }; went_sentence: string; basket_pairs?: RotationPair[]; size_notes?: string[] };
export type RotationBasket = { group: string; name: string; size: number | null; members: string[]; as_of: string | null; rel_1m: number | null; rel_3m: number | null };
export type Rotation = { rule: string; as_of: string | null; group: string | null; groups: Array<{ etf: string; name: string; rel_1m: number | null; rel_3m: number | null }>; horizons: RotationHorizon[]; baskets?: RotationBasket[]; basket_rule?: string };

const STATE_WORD: Record<string, string> = { INTO: "In", NOT_INTO: "Not in", NO_ROTATION: "No rotation", UNAVAILABLE: "No reading" };

function signed(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1)}%` : "—";
}

export function isRotation(value: unknown): value is Rotation {
  return !!value && typeof value === "object" && Array.isArray((value as Rotation).horizons) && Array.isArray((value as Rotation).groups);
}

/** `compact`: the company Market view - only this company's group, its pairs and where the money went. */
export function RotationReading({ rotation, compact = false }: { rotation: Rotation; compact?: boolean }) {
  const groups = compact ? rotation.groups.filter((g) => g.etf === rotation.group) : rotation.groups;
  const baskets = rotation.baskets ?? [];
  return <div className={`rot${compact ? " rot-compact" : ""}`}>
    {groups.length ? <table className="rot-table">
      <thead><tr><th>Against the S&amp;P 500</th><th>1 month</th><th>3 months</th></tr></thead>
      <tbody>{groups.map((g) => <tr key={g.etf} className={g.etf === rotation.group && !compact ? "rot-mine" : undefined}>
        <td>{g.name} <small>{g.etf}</small></td>
        <td className={(g.rel_1m ?? 0) < 0 ? "down" : "up"}>{signed(g.rel_1m)}</td>
        <td className={(g.rel_3m ?? 0) < 0 ? "down" : "up"}>{signed(g.rel_3m)}</td>
      </tr>)}</tbody>
    </table> : null}
    {baskets.length ? <table className="rot-table rot-baskets">
      <thead><tr><th>Grouped by what they do <small>equal weight</small></th><th>1 month</th><th>3 months</th></tr></thead>
      <tbody>{baskets.map((b) => <tr key={b.group} title={b.members.join(", ")}>
        <td>{b.name} <small>{b.size ?? b.members.length} companies</small></td>
        <td className={(b.rel_1m ?? 0) < 0 ? "down" : "up"}>{signed(b.rel_1m)}</td>
        <td className={(b.rel_3m ?? 0) < 0 ? "down" : "up"}>{signed(b.rel_3m)}</td>
      </tr>)}</tbody>
    </table> : null}
    <div className="rot-horizons">{rotation.horizons.map((h) => <div key={h.metric} className="rot-horizon">
      <span className="rot-when">{h.label}</span>
      {[...h.pairs, ...(h.basket_pairs ?? [])].map((p) => <p key={`${p.from}-${p.to}`} className={`rot-pair rot-${p.state.toLowerCase()}`}>
        <b>{p.from_name} → {p.to_name}</b> <em>{STATE_WORD[p.state] ?? p.state}</em> {p.sentence}
      </p>)}
      {(h.size_notes ?? []).map((note) => <p key={note} className="rot-went">{note}</p>)}
      <p className="rot-went">{h.went_sentence}</p>
    </div>)}</div>
    <p className="mv-foot">{rotation.rule}{rotation.basket_rule && baskets.length ? ` ${rotation.basket_rule}` : ""}{rotation.as_of ? ` Prices to ${rotation.as_of}.` : ""} A description, not a recommendation.</p>
  </div>;
}
