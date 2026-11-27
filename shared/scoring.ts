import type { Scorecard, ScoreCriterion } from "./types";

export interface ScoreResult {
  /** Headline score. Weighted: 0–100. RICE / WSJF: the raw ratio. */
  total: number;
  /** Benefit side, normalised 0–100 for charts. */
  value: number;
  /** Cost / effort side, normalised 0–100 for charts (higher = more effort). */
  effort: number;
  /** All criteria have a score. */
  complete: boolean;
  missing: string[];
}

type Card = Pick<Scorecard, "kind" | "criteria">;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function scoreItem(card: Card, scores: Record<string, number> | null | undefined): ScoreResult {
  const s = scores ?? {};
  const missing = card.criteria.filter((c) => typeof s[c.key] !== "number").map((c) => c.label);
  const v = (c: ScoreCriterion) => clamp(typeof s[c.key] === "number" ? s[c.key] : 0, 0, c.max);

  const benefit = card.criteria.filter((c) => c.direction === "benefit");
  const cost = card.criteria.filter((c) => c.direction === "cost");

  const norm = (list: ScoreCriterion[]) => {
    const w = list.reduce((a, c) => a + c.weight, 0);
    if (!w) return 0;
    return (list.reduce((a, c) => a + (c.weight * v(c)) / c.max, 0) / w) * 100;
  };

  const value = norm(benefit);
  const effort = norm(cost);

  let total: number;
  if (card.kind === "rice" || card.kind === "wsjf") {
    // Ratio: product (RICE) or sum (WSJF) of benefit criteria over the cost criteria.
    const num =
      card.kind === "rice"
        ? benefit.reduce((a, c) => a * (c.key === "confidence" ? v(c) / 100 : v(c)), 1)
        : benefit.reduce((a, c) => a + v(c) * c.weight, 0);
    const den = cost.reduce((a, c) => a + v(c), 0);
    total = den > 0 ? num / den : 0;
  } else {
    // Weighted: benefit criteria score as-is, cost criteria score inverted (cheaper = better).
    const all = card.criteria;
    const w = all.reduce((a, c) => a + c.weight, 0) || 1;
    total =
      (all.reduce((a, c) => {
        const n = v(c) / c.max;
        return a + c.weight * (c.direction === "benefit" ? n : 1 - n);
      }, 0) /
        w) *
      100;
  }

  return { total: Math.round(total * 10) / 10, value: Math.round(value), effort: Math.round(effort), complete: missing.length === 0, missing };
}

export const SCORECARD_TEMPLATES: { name: string; kind: Scorecard["kind"]; criteria: ScoreCriterion[] }[] = [
  {
    name: "Strategic value",
    kind: "weighted",
    criteria: [
      { key: "alignment", label: "Strategic alignment", weight: 3, direction: "benefit", max: 5, hint: "How directly it moves a stated goal" },
      { key: "value", label: "Business value", weight: 3, direction: "benefit", max: 5, hint: "Revenue, savings or productivity" },
      { key: "risk", label: "Risk reduction", weight: 2, direction: "benefit", max: 5, hint: "Security, compliance, resilience" },
      { key: "urgency", label: "Time criticality", weight: 1, direction: "benefit", max: 5, hint: "Cost of waiting a quarter" },
      { key: "effort", label: "Effort", weight: 2, direction: "cost", max: 5, hint: "People and calendar time" },
      { key: "cost", label: "Cost", weight: 1, direction: "cost", max: 5, hint: "Cash spend, licences, vendors" },
    ],
  },
  {
    name: "RICE",
    kind: "rice",
    criteria: [
      { key: "reach", label: "Reach", weight: 1, direction: "benefit", max: 10000, hint: "Users or systems affected per quarter" },
      { key: "impact", label: "Impact", weight: 1, direction: "benefit", max: 3, hint: "0.25 minimal … 3 massive" },
      { key: "confidence", label: "Confidence %", weight: 1, direction: "benefit", max: 100, hint: "50, 80 or 100" },
      { key: "effort", label: "Effort (person-months)", weight: 1, direction: "cost", max: 60, hint: "Total person-months" },
    ],
  },
  {
    name: "WSJF",
    kind: "wsjf",
    criteria: [
      { key: "bv", label: "Business value", weight: 1, direction: "benefit", max: 20, hint: "Fibonacci 1–20" },
      { key: "tc", label: "Time criticality", weight: 1, direction: "benefit", max: 20, hint: "Fibonacci 1–20" },
      { key: "rr", label: "Risk reduction / opportunity", weight: 1, direction: "benefit", max: 20, hint: "Fibonacci 1–20" },
      { key: "size", label: "Job size", weight: 1, direction: "cost", max: 20, hint: "Fibonacci 1–20" },
    ],
  },
];
