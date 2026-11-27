import { diffDays, type ISODate } from "./dates";
import type { Health, HealthThresholds } from "./types";
import { DEFAULT_SETTINGS } from "./types";

export interface HealthInput {
  status: string;
  startDate: ISODate | null;
  endDate: ISODate | null;
  progress: number;
  healthOverride?: string | null;
  healthReason?: string | null;
}

export interface HealthResult {
  /** null when the item doesn't count toward health (proposed, cancelled, unscheduled) */
  health: Health | null;
  source: "manual" | "computed" | "none";
  /** expected % complete by today, given a straight-line plan */
  expected: number | null;
  /** progress − expected, in percentage points */
  variance: number | null;
  reason: string;
}

export const HEALTH_LABEL: Record<Health, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
};

export function initiativeHealth(
  i: HealthInput,
  today: ISODate,
  t: HealthThresholds = DEFAULT_SETTINGS.thresholds,
): HealthResult {
  if (i.status === "cancelled") return { health: null, source: "none", expected: null, variance: null, reason: "Cancelled" };
  if (i.status === "proposed") return { health: null, source: "none", expected: null, variance: null, reason: "Not yet approved" };
  if (i.status === "done") return { health: "on_track", source: "computed", expected: 100, variance: 0, reason: "Delivered" };

  if (i.healthOverride && ["on_track", "at_risk", "off_track"].includes(i.healthOverride)) {
    return {
      health: i.healthOverride as Health,
      source: "manual",
      expected: null,
      variance: null,
      reason: i.healthReason?.trim() || "Set manually by owner",
    };
  }

  if (!i.startDate || !i.endDate) {
    return { health: null, source: "none", expected: null, variance: null, reason: "No dates set" };
  }

  if (i.status === "on_hold") {
    return { health: "at_risk", source: "computed", expected: null, variance: null, reason: "On hold" };
  }

  const duration = Math.max(1, diffDays(i.endDate, i.startDate) + 1);
  const elapsed = diffDays(today, i.startDate) + 1;

  if (elapsed <= 0) {
    return { health: "on_track", source: "computed", expected: 0, variance: i.progress, reason: "Not started yet" };
  }

  if (today > i.endDate && i.progress < 100) {
    const late = diffDays(today, i.endDate);
    return {
      health: "off_track",
      source: "computed",
      expected: 100,
      variance: i.progress - 100,
      reason: `Past end date by ${late} day${late === 1 ? "" : "s"} at ${i.progress}%`,
    };
  }

  const expected = Math.min(100, Math.round((elapsed / duration) * 100));
  const variance = i.progress - expected;
  let health: Health = "on_track";
  if (variance < t.offTrackBelow) health = "off_track";
  else if (variance < t.atRiskBelow) health = "at_risk";

  const reason =
    variance >= 0
      ? `${i.progress}% done, ${expected}% of time used`
      : `${Math.abs(variance)} pts behind plan (${i.progress}% done, ${expected}% of time used)`;
  return { health, source: "computed", expected, variance, reason };
}

export interface PlanHealthInput {
  title: string;
  health: Health | null;
  weight: number;
}

export interface PlanHealthResult {
  health: Health;
  counted: number;
  counts: Record<Health, number>;
  offShare: number;
  riskShare: number;
  reasons: string[];
}

/**
 * Plan-level signal. Weighted by budget (callers pass weight; zero weights fall back to equal weights).
 * Off track if > planOffShare of weight is off track, or a board-critical milestone was missed.
 * At risk if > planRiskShare of weight is at risk or off track.
 */
export function planHealth(
  items: PlanHealthInput[],
  missedCritical: { title: string; date: ISODate }[],
  t: HealthThresholds = DEFAULT_SETTINGS.thresholds,
): PlanHealthResult {
  const counted = items.filter((i) => i.health !== null);
  const counts: Record<Health, number> = { on_track: 0, at_risk: 0, off_track: 0 };
  counted.forEach((i) => counts[i.health!]++);

  const useEqual = counted.every((i) => !i.weight || i.weight <= 0);
  const w = (i: PlanHealthInput) => (useEqual ? 1 : Math.max(0, i.weight || 0));
  const total = counted.reduce((s, i) => s + w(i), 0) || 1;
  const off = counted.filter((i) => i.health === "off_track").reduce((s, i) => s + w(i), 0) / total;
  const risk = counted.filter((i) => i.health !== "on_track").reduce((s, i) => s + w(i), 0) / total;

  const reasons: string[] = [];
  let health: Health = "on_track";
  const basis = useEqual ? "of initiatives" : "of budget";

  if (missedCritical.length) {
    health = "off_track";
    reasons.push(
      missedCritical.length === 1
        ? `Board-critical milestone missed: ${missedCritical[0].title}`
        : `${missedCritical.length} board-critical milestones missed`,
    );
  }
  if (off > t.planOffShare) {
    health = "off_track";
    reasons.push(`${counts.off_track} off-track initiative${counts.off_track === 1 ? "" : "s"} carry ${pct(off)} ${basis}`);
  } else if (risk > t.planRiskShare) {
    if (health === "on_track") health = "at_risk";
    reasons.push(
      `${counts.at_risk + counts.off_track} of ${counted.length} initiatives need attention, ${pct(risk)} ${basis}`,
    );
  }
  if (health === "on_track") {
    reasons.push(
      counted.length
        ? `${counts.on_track} of ${counted.length} active initiatives on track (${pct(1 - risk)} ${basis})`
        : "No active initiatives in this period",
    );
    if (counts.at_risk + counts.off_track > 0) {
      reasons.push(`${counts.at_risk + counts.off_track} to watch, below the ${pct(t.planRiskShare)} alert line`);
    }
  }
  return { health, counted: counted.length, counts, offShare: off, riskShare: risk, reasons };
}

function pct(n: number) {
  return `${Math.round(n * 100)}%`;
}
