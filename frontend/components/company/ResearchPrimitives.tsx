import type { ReactNode } from "react";
import { confidenceLabel, directionLabel } from "../../lib/companyEconomicsAdapter";

export function EvidenceTypeBadge({ type }: { type: "Direct" | "Proxy" | "Inference" | "Fixture" }) {
  return <span className={`evidence-badge evidence-${type.toLowerCase()}`}>{type === "Fixture" ? "Fixture · Synthetic" : type === "Direct" ? "Fact · Direct" : type === "Proxy" ? "Proxy · Calculated" : "Inference · Model"}</span>;
}

export function ConfidenceLabel({ value }: { value: string }) {
  return <span className="status-label status-neutral">{confidenceLabel(value)}</span>;
}

export function DirectionLabel({ value }: { value: string }) {
  const label = directionLabel(value);
  const tone = value === "EASING" ? "positive" : value === "TIGHTENING" ? "negative" : value === "MIXED" ? "caution" : "neutral";
  return <span className={`status-label status-${tone}`}>{label}</span>;
}

export function ResearchLabel({ children }: { children: ReactNode }) {
  return <span className="research-label">{children}</span>;
}

export function Unavailable({ reason = "Direct KPI unavailable" }: { reason?: string }) {
  return (
    <span className="unavailable-value">
      <strong>—</strong>
      <small>{reason}</small>
    </span>
  );
}
