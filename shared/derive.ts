import {
  addDays,
  addMonths,
  diffDays,
  endOfMonth,
  maxDate,
  minDate,
  overlapDays,
  overlaps,
  startOfMonth,
  workingDays,
  type ISODate,
  type Period,
} from "./dates";
import { initiativeHealth, planHealth, type HealthResult, type PlanHealthResult } from "./health";
import { facilityIssues, isHealthIssue, phaseSpans, type FacilityIssue } from "./facility";
import { DEFAULT_SETTINGS, type AppSettings } from "./types";
import type {
  Allocation,
  Dataset,
  Goal,
  Health,
  Initiative,
  KeyResult,
  Milestone,
  Resource,
  Risk,
  WorkItem,
  Workstream,
} from "./types";

/* ───────────────────────── Initiative roll-ups ───────────────────────── */

export interface Rollup {
  start: ISODate | null;
  end: ISODate | null;
  progress: number;
  rolledUp: boolean;
  itemCount: number;
  /** End of the last build-phase task (e.g. "code complete"). */
  buildComplete: ISODate | null;
  /** Span of facility-phase work (lab time, test environment...). */
  facilityStart: ISODate | null;
  facilityDone: ISODate | null;
}

/** Initiative dates/progress, rolled up from its work items when it has any. */
export function rollup(ini: Initiative, items: WorkItem[], settings: Pick<AppSettings, "phases"> = DEFAULT_SETTINGS): Rollup {
  const own = items.filter((w) => w.initiativeId === ini.id);
  if (!own.length) {
    return { start: ini.startDate, end: ini.endDate, progress: ini.progress, rolledUp: false, itemCount: 0, buildComplete: null, facilityStart: null, facilityDone: null };
  }
  const parents = new Set(own.map((w) => w.parentId).filter(Boolean));
  const leaves = own.filter((w) => !parents.has(w.id) && w.kind !== "milestone");
  const weightOf = (w: WorkItem) => Math.max(1, diffDays(w.endDate, w.startDate) + 1);
  const totalW = leaves.reduce((s, w) => s + weightOf(w), 0);
  const progress = totalW ? Math.round(leaves.reduce((s, w) => s + weightOf(w) * w.progress, 0) / totalW) : ini.progress;
  return {
    start: minDate(...own.map((w) => w.startDate)),
    end: maxDate(...own.map((w) => w.endDate)),
    progress: ini.status === "done" ? 100 : progress,
    rolledUp: true,
    itemCount: own.length,
    ...phaseSpans(own, settings),
  };
}

/**
 * A work item's progress. A leaf task uses its own value; a parent is the duration-weighted
 * average of the leaf tasks beneath it (milestones excluded), matching how `rollup` weighs them.
 */
export function itemProgress(item: WorkItem, items: WorkItem[]): number {
  const byParent = new Map<number, WorkItem[]>();
  for (const w of items) if (w.parentId) byParent.set(w.parentId, [...(byParent.get(w.parentId) ?? []), w]);
  if (!byParent.has(item.id)) return item.progress;
  const leaves: WorkItem[] = [];
  const seen = new Set<number>();
  const walk = (id: number) => {
    for (const c of byParent.get(id) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (byParent.has(c.id)) walk(c.id);
      else if (c.kind !== "milestone") leaves.push(c);
    }
  };
  walk(item.id);
  const weightOf = (w: WorkItem) => Math.max(1, diffDays(w.endDate, w.startDate) + 1);
  const totalW = leaves.reduce((s, w) => s + weightOf(w), 0);
  return totalW ? Math.round(leaves.reduce((s, w) => s + weightOf(w) * w.progress, 0) / totalW) : item.progress;
}

/** Leaf tasks (not milestones) under a work item, or the item itself if it has none. */
export function leafTasks(item: WorkItem, items: WorkItem[]): WorkItem[] {
  const kids = items.filter((w) => w.parentId === item.id);
  if (!kids.length) return item.kind === "milestone" ? [] : [item];
  return kids.flatMap((k) => leafTasks(k, items));
}

export interface GoalLink {
  goal: Goal;
  strength: number;
  rationale: string | null;
}

export interface EnrichedInitiative extends Initiative {
  start: ISODate | null;
  end: ISODate | null;
  pct: number;
  rolledUp: boolean;
  itemCount: number;
  hr: HealthResult;
  budget: number;
  workstream: Workstream | undefined;
  goalLinks: GoalLink[];
  openRisks: number;
  allocatedCost: number;
  fteMonths: number;
  buildComplete: ISODate | null;
  facilityStart: ISODate | null;
  facilityDone: ISODate | null;
  /** Facility clashes (overbooking, blackouts) on this initiative's work, worst first. */
  facilityIssues: FacilityIssue[];
}

const WORKDAYS_PER_MONTH = 21.7;

export function allocationHours(a: Allocation, r: Resource | undefined, from?: ISODate, to?: ISODate): number {
  if (!r) return 0;
  const s = from ? (a.startDate > from ? a.startDate : from) : a.startDate;
  const e = to ? (a.endDate < to ? a.endDate : to) : a.endDate;
  if (s > e) return 0;
  return (r.capacityHours / 5) * (a.percent / 100) * workingDays(s, e);
}

export function enrichInitiatives(ds: Dataset, today: ISODate): EnrichedInitiative[] {
  const wsById = new Map(ds.workstreams.map((w) => [w.id, w]));
  const goalById = new Map(ds.goals.map((g) => [g.id, g]));
  const resById = new Map(ds.resources.map((r) => [r.id, r]));
  const settings = { ...DEFAULT_SETTINGS, ...ds.settings };
  const issuesByItem = facilityIssues({ ...ds, settings, facilities: ds.facilities ?? [], facilityBlackouts: ds.facilityBlackouts ?? [] });
  const order = { overbooked: 0, blackout: 1, unassigned: 2 } as const;
  return ds.initiatives.map((ini) => {
    const r = rollup(ini, ds.workItems, settings);
    const facIssues = ds.workItems
      .filter((w) => w.initiativeId === ini.id)
      .flatMap((w) => issuesByItem.get(w.id) ?? [])
      .filter(isHealthIssue)
      .sort((a, b) => order[a.kind] - order[b.kind]);
    let hr = initiativeHealth(
      { status: ini.status, startDate: r.start, endDate: r.end, progress: r.progress, healthOverride: ini.healthOverride, healthReason: ini.healthReason },
      today,
      settings.thresholds,
    );
    // A clash over a shared facility puts otherwise on-track work at risk. Manual overrides still win.
    if (facIssues.length && hr.source === "computed" && hr.health === "on_track" && ini.status !== "done") {
      hr = { ...hr, health: "at_risk", reason: facIssues[0].message };
    }
    const allocs = ds.allocations.filter((a) => a.initiativeId === ini.id);
    const allocatedCost = allocs.reduce((s, a) => s + allocationHours(a, resById.get(a.resourceId)) * (resById.get(a.resourceId)?.costRate ?? 0), 0);
    const fteMonths = allocs.reduce((s, a) => s + ((a.percent / 100) * workingDays(a.startDate, a.endDate)) / WORKDAYS_PER_MONTH, 0);
    return {
      ...ini,
      start: r.start,
      end: r.end,
      pct: r.progress,
      rolledUp: r.rolledUp,
      itemCount: r.itemCount,
      hr,
      budget: (ini.budgetCapex || 0) + (ini.budgetOpex || 0),
      workstream: ini.workstreamId ? wsById.get(ini.workstreamId) : undefined,
      goalLinks: ds.initiativeGoals
        .filter((l) => l.initiativeId === ini.id)
        .map((l) => ({ goal: goalById.get(l.goalId)!, strength: l.strength, rationale: l.rationale }))
        .filter((l) => l.goal)
        .sort((a, b) => b.strength - a.strength),
      openRisks: ds.risks.filter((k) => k.initiativeId === ini.id && k.status !== "closed").length,
      allocatedCost,
      fteMonths,
      buildComplete: r.buildComplete,
      facilityStart: r.facilityStart,
      facilityDone: r.facilityDone,
      facilityIssues: facIssues,
    };
  });
}

export function activeInPeriod(i: { start: ISODate | null; end: ISODate | null; status: string }, p: Period): boolean {
  if (i.status === "cancelled") return false;
  if (!i.start || !i.end) return false;
  return overlaps(i.start, i.end, p.start, p.end);
}

/** Share of an item's duration that falls inside the period (0..1). */
export function periodShare(start: ISODate | null, end: ISODate | null, p: Period): number {
  if (!start || !end) return 0;
  const total = diffDays(end, start) + 1;
  return total > 0 ? overlapDays(start, end, p.start, p.end) / total : 0;
}

/* ───────────────────────── Goals & key results ───────────────────────── */

export function krAttainment(kr: KeyResult): number {
  const span = kr.target - kr.baseline;
  if (span === 0) return kr.current >= kr.target ? 1 : 0;
  return Math.max(0, Math.min(1, (kr.current - kr.baseline) / span));
}

export function goalProgress(goal: Goal, krs: KeyResult[], inits: EnrichedInitiative[]): { value: number; basis: "key results" | "initiatives" | "none" } {
  const own = krs.filter((k) => k.goalId === goal.id);
  if (own.length) {
    return { value: Math.round((own.reduce((s, k) => s + krAttainment(k), 0) / own.length) * 100), basis: "key results" };
  }
  const linked = inits.filter((i) => i.status !== "cancelled" && i.goalLinks.some((l) => l.goal.id === goal.id));
  if (!linked.length) return { value: 0, basis: "none" };
  let w = 0;
  let s = 0;
  linked.forEach((i) => {
    const st = i.goalLinks.find((l) => l.goal.id === goal.id)!.strength;
    w += st;
    s += st * i.pct;
  });
  return { value: Math.round(s / w), basis: "initiatives" };
}

export function goalActiveInPeriod(g: Goal, p: Period): boolean {
  if (g.status === "dropped") return false;
  if (!g.startDate && !g.endDate) return true;
  return overlaps(g.startDate ?? "0000-01-01", g.endDate ?? "9999-12-31", p.start, p.end);
}

/* ───────────────────────── Strategy summary ───────────────────────── */

export interface GoalSummary {
  goal: Goal;
  progress: number;
  progressBasis: string;
  keyResults: { kr: KeyResult; attainment: number }[];
  contributors: { ini: EnrichedInitiative; strength: number; rationale: string | null; investment: number }[];
  investment: number;
  investmentShare: number;
  fteMonths: number;
  health: Health | null;
  healthCounts: Record<Health, number>;
}

export interface StrategySummary {
  period: Period;
  goals: GoalSummary[];
  orphans: EnrichedInitiative[];
  gaps: Goal[];
  activeInitiatives: EnrichedInitiative[];
  totalInvestment: number;
  alignedInvestment: number;
  narrative: string[];
}

export function strategySummary(ds: Dataset, inits: EnrichedInitiative[], period: Period, fmtMoney: (n: number) => string = (n) => String(Math.round(n))): StrategySummary {
  const active = inits.filter((i) => activeInPeriod(i, period));
  const goals = ds.goals.filter((g) => goalActiveInPeriod(g, period)).sort((a, b) => b.weight - a.weight || a.sortOrder - b.sortOrder);

  const investInPeriod = (i: EnrichedInitiative) => i.budget * periodShare(i.start, i.end, period);
  const totalInvestment = active.reduce((s, i) => s + investInPeriod(i), 0);

  const summaries: GoalSummary[] = goals.map((goal) => {
    const contributors = active
      .map((ini) => {
        const link = ini.goalLinks.find((l) => l.goal.id === goal.id);
        if (!link) return null;
        const totalStrength = ini.goalLinks.reduce((s, l) => s + l.strength, 0) || 1;
        return { ini, strength: link.strength, rationale: link.rationale, investment: (investInPeriod(ini) * link.strength) / totalStrength, fteShare: link.strength / totalStrength };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.strength - a.strength || b.investment - a.investment);

    const healthCounts: Record<Health, number> = { on_track: 0, at_risk: 0, off_track: 0 };
    contributors.forEach((c) => c.ini.hr.health && healthCounts[c.ini.hr.health]++);
    const investment = contributors.reduce((s, c) => s + c.investment, 0);
    const gp = goalProgress(goal, ds.keyResults, inits);
    const health: Health | null = !contributors.length
      ? null
      : healthCounts.off_track > 0 && healthCounts.off_track >= healthCounts.on_track
        ? "off_track"
        : healthCounts.off_track + healthCounts.at_risk > 0
          ? "at_risk"
          : "on_track";

    return {
      goal,
      progress: gp.value,
      progressBasis: gp.basis,
      keyResults: ds.keyResults.filter((k) => k.goalId === goal.id).sort((a, b) => a.sortOrder - b.sortOrder).map((kr) => ({ kr, attainment: krAttainment(kr) })),
      contributors: contributors.map(({ fteShare: _f, ...c }) => c),
      investment,
      investmentShare: totalInvestment ? investment / totalInvestment : 0,
      fteMonths: contributors.reduce((s, c) => s + c.ini.fteMonths * c.fteShare * periodShare(c.ini.start, c.ini.end, period), 0),
      health,
      healthCounts,
    };
  });

  const orphans = active.filter((i) => i.goalLinks.length === 0);
  const gaps = summaries.filter((s) => s.contributors.length === 0).map((s) => s.goal);
  const alignedInvestment = active.filter((i) => i.goalLinks.length).reduce((s, i) => s + investInPeriod(i), 0);

  // Plain-language narrative for board papers.
  const narrative: string[] = [];
  if (!active.length) {
    narrative.push(`No initiatives are scheduled in ${period.label}.`);
  } else {
    const delivering = active.filter((i) => i.end && i.end >= period.start && i.end <= period.end && i.status !== "cancelled");
    narrative.push(
      `In ${period.label}, ${active.length} initiative${active.length === 1 ? " is" : "s are"} active across ${goals.length} strategic goal${goals.length === 1 ? "" : "s"}, ` +
        `with ${fmtMoney(totalInvestment)} of planned investment falling in the period. ` +
        `${Math.round((alignedInvestment / (totalInvestment || 1)) * 100)}% of that spend is tied directly to a goal.`,
    );
    const top = [...summaries].sort((a, b) => b.investment - a.investment)[0];
    if (top && top.investment > 0) {
      narrative.push(
        `The largest share (${Math.round(top.investmentShare * 100)}%) supports “${top.goal.title}”, led by ${top.contributors
          .slice(0, 2)
          .map((c) => c.ini.title)
          .join(" and ")}.`,
      );
    }
    const off = summaries.filter((s) => s.health === "off_track");
    const behind = summaries.filter((s) => s.health === "off_track" || s.health === "at_risk");
    if (behind.length === 1) {
      narrative.push(`“${behind[0].goal.title}” has contributing work behind plan.`);
    } else if (behind.length > 1) {
      narrative.push(
        `${behind.length} of ${summaries.length} goals have contributing work behind plan` +
          (off.length ? `, most seriously “${off[0].goal.title}”.` : "."),
      );
    }
    if (delivering.length) {
      narrative.push(`${delivering.length} initiative${delivering.length === 1 ? " is" : "s are"} due to complete in the period: ${delivering.slice(0, 4).map((d) => d.title).join(", ")}${delivering.length > 4 ? " and others" : ""}.`);
    }
    if (gaps.length) narrative.push(`No funded work currently supports ${gaps.map((g) => `“${g.title}”`).join(", ")}.`);
    if (orphans.length) narrative.push(`${orphans.length} active initiative${orphans.length === 1 ? " is" : "s are"} not linked to any goal and should be justified or re-scoped.`);
  }

  return { period, goals: summaries, orphans, gaps, activeInitiatives: active, totalInvestment, alignedInvestment, narrative };
}

/* ───────────────────────── Capacity ───────────────────────── */

export interface CapacityCell {
  month: ISODate;
  allocated: number; // hours
  capacity: number; // hours
  utilization: number; // 0..n
}

export function monthsBetween(start: ISODate, count: number): ISODate[] {
  return Array.from({ length: count }, (_, i) => addMonths(startOfMonth(start), i));
}

export function capacityGrid(resources: Resource[], allocations: Allocation[], months: ISODate[]) {
  return resources
    .filter((r) => r.active)
    .map((r) => {
      const mine = allocations.filter((a) => a.resourceId === r.id);
      const cells: CapacityCell[] = months.map((m) => {
        const end = endOfMonth(m);
        const capacity = (r.capacityHours / 5) * workingDays(m, end);
        const allocated = mine.reduce((s, a) => s + allocationHours(a, r, m, end), 0);
        return { month: m, allocated, capacity, utilization: capacity ? allocated / capacity : 0 };
      });
      return { resource: r, cells };
    });
}

export function teamCapacity(grid: ReturnType<typeof capacityGrid>, months: ISODate[]) {
  const teams = new Map<string, { team: string; cells: CapacityCell[]; people: number }>();
  grid.forEach((row) => {
    const key = row.resource.team || "Unassigned";
    if (!teams.has(key)) teams.set(key, { team: key, people: 0, cells: months.map((m) => ({ month: m, allocated: 0, capacity: 0, utilization: 0 })) });
    const t = teams.get(key)!;
    t.people++;
    row.cells.forEach((c, i) => {
      t.cells[i].allocated += c.allocated;
      t.cells[i].capacity += c.capacity;
    });
  });
  const out = [...teams.values()];
  out.forEach((t) => t.cells.forEach((c) => (c.utilization = c.capacity ? c.allocated / c.capacity : 0)));
  return out.sort((a, b) => a.team.localeCompare(b.team));
}

/* ───────────────────────── Board dashboard ───────────────────────── */

export interface DashboardData {
  plan: PlanHealthResult;
  active: EnrichedInitiative[];
  byWorkstream: { workstream: Workstream | null; counts: Record<Health | "none", number>; items: EnrichedInitiative[] }[];
  upcoming: (Milestone & { overdue: boolean })[];
  recent: (Milestone & { met: boolean })[];
  missedCritical: Milestone[];
  budget: { planned: number; actual: number; capex: number; opex: number; plannedToDate: number };
  topRisks: (Risk & { score: number; initiative?: EnrichedInitiative })[];
  utilization: number;
  overAllocated: number;
  completed: EnrichedInitiative[];
  attention: EnrichedInitiative[];
}

export function dashboard(ds: Dataset, inits: EnrichedInitiative[], period: Period, today: ISODate): DashboardData {
  const active = inits.filter((i) => activeInPeriod(i, period) && i.boardVisible);
  const missedCritical = ds.milestones.filter((m) => m.boardCritical && !m.achievedDate && m.date < today && m.date >= period.start && m.date <= period.end);

  const plan = planHealth(
    active.map((i) => ({ title: i.title, health: i.hr.health, weight: i.budget })),
    missedCritical.map((m) => ({ title: m.title, date: m.date })),
    ds.settings.thresholds,
  );

  const wsList: (Workstream | null)[] = [...[...ds.workstreams].sort((a, b) => a.sortOrder - b.sortOrder), null];
  const byWorkstream = wsList
    .map((ws) => {
      const items = active.filter((i) => (ws ? i.workstreamId === ws.id : !i.workstreamId));
      const counts: Record<Health | "none", number> = { on_track: 0, at_risk: 0, off_track: 0, none: 0 };
      items.forEach((i) => counts[i.hr.health ?? "none"]++);
      return { workstream: ws, counts, items };
    })
    .filter((g) => g.workstream || g.items.length);

  const in90 = addDays(today, 90);
  const ago90 = addDays(today, -90);
  const upcoming = ds.milestones
    .filter((m) => (!m.achievedDate && m.date >= today && m.date <= in90) || (!m.achievedDate && m.date < today && m.date >= ago90))
    .map((m) => ({ ...m, overdue: m.date < today }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const recent = ds.milestones
    .filter((m) => m.achievedDate && m.achievedDate >= ago90 && m.achievedDate <= today)
    .map((m) => ({ ...m, met: !!m.achievedDate && m.achievedDate <= m.date }))
    .sort((a, b) => (b.achievedDate ?? "").localeCompare(a.achievedDate ?? ""));

  const share = (i: EnrichedInitiative) => periodShare(i.start, i.end, period);
  const toDateShare = (i: EnrichedInitiative) => {
    if (!i.start || !i.end) return 0;
    const cut: Period = { ...period, end: today < period.end ? today : period.end };
    return cut.end < cut.start ? 0 : periodShare(i.start, i.end, cut);
  };
  const budget = {
    planned: active.reduce((s, i) => s + i.budget * share(i), 0),
    capex: active.reduce((s, i) => s + i.budgetCapex * share(i), 0),
    opex: active.reduce((s, i) => s + i.budgetOpex * share(i), 0),
    plannedToDate: active.reduce((s, i) => s + i.budget * toDateShare(i), 0),
    actual: active.reduce((s, i) => s + i.actualCost * share(i), 0),
  };

  const byId = new Map(inits.map((i) => [i.id, i]));
  const topRisks = ds.risks
    .filter((r) => r.status !== "closed")
    .map((r) => ({ ...r, score: r.likelihood * r.impact, initiative: r.initiativeId ? byId.get(r.initiativeId) : undefined }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const months = monthsBetween(today, 3);
  const grid = capacityGrid(ds.resources, ds.allocations, months);
  const cap = grid.reduce((s, r) => s + r.cells.reduce((a, c) => a + c.capacity, 0), 0);
  const alloc = grid.reduce((s, r) => s + r.cells.reduce((a, c) => a + c.allocated, 0), 0);
  const overAllocated = grid.filter((r) => r.cells.some((c) => c.utilization > 1.0001)).length;

  const completed = inits.filter((i) => i.status === "done" && i.end && i.end >= period.start && i.end <= period.end);
  const attention = active
    .filter((i) => i.hr.health === "off_track" || i.hr.health === "at_risk")
    .sort((a, b) => (a.hr.health === b.hr.health ? b.budget - a.budget : a.hr.health === "off_track" ? -1 : 1));

  return { plan, active, byWorkstream, upcoming, recent, missedCritical, budget, topRisks, utilization: cap ? alloc / cap : 0, overAllocated, completed, attention };
}

/* ───────────────────────── Board update (one-slide report) ───────────────────────── */

export interface BoardUpdateInitiative {
  ini: EnrichedInitiative;
  done: boolean;
  pct: number;
  health: Health | null;
  end: ISODate | null;
  /** Total budget of the initiative (capex + opex). */
  budget: number;
}

export type ProgressBasis = "key results" | "initiatives" | "none";

/** One fixed-height line in a goal card: an initiative, or a sub-goal heading. */
export type BoardUpdateLine =
  | { type: "initiative"; row: BoardUpdateInitiative; depth: number }
  | { type: "subgoal"; goal: Goal; depth: number; progress: number; progressBasis: ProgressBasis; health: Health | null; done: number; total: number };

export interface BoardUpdateGoal {
  /** null for the "Not linked to a goal" group. */
  goal: Goal | null;
  title: string;
  health: Health | null;
  progress: number;
  progressBasis: ProgressBasis;
  done: number;
  total: number;
  /** Planned spend inside the period attributed to this goal (split across an initiative's goals by link strength). */
  investment: number;
  investmentShare: number;
  /** Every initiative in the card once, including those under sub-goals. */
  initiatives: BoardUpdateInitiative[];
  /** What the card shows, in order: the goal's own initiatives, then each sub-goal followed by its initiatives. */
  lines: BoardUpdateLine[];
}

export interface BoardUpdateData {
  plan: PlanHealthResult;
  budget: DashboardData["budget"];
  counts: { active: number; done: number; on_track: number; at_risk: number; off_track: number };
  goals: BoardUpdateGoal[];
  totalInvestment: number;
}

/**
 * Plan status plus each top-level strategic goal, with its sub-goals and the initiatives behind them.
 * Uses the same initiative set as the board summary (active in the period and visible to the board),
 * and shows every goal the board summary would list for the period.
 */
export function boardUpdate(ds: Dataset, inits: EnrichedInitiative[], period: Period, today: ISODate): BoardUpdateData {
  const d = dashboard(ds, inits, period, today);
  const active = d.active;

  // Dropped goals are left out of the tree; a goal whose parent is dropped (or missing) becomes top-level.
  const live = ds.goals.filter((g) => g.status !== "dropped");
  const liveIds = new Set(live.map((g) => g.id));
  const byOrder = (a: Goal, b: Goal) => a.sortOrder - b.sortOrder || a.id - b.id;
  const children = new Map<number, Goal[]>();
  live.forEach((g) => {
    if (g.parentId != null && liveIds.has(g.parentId)) children.set(g.parentId, [...(children.get(g.parentId) ?? []), g]);
  });
  children.forEach((list) => list.sort(byOrder));
  const tops = live
    .filter((g) => g.parentId == null || !liveIds.has(g.parentId))
    .sort((a, b) => b.weight - a.weight || byOrder(a, b));

  const investInPeriod = (i: EnrichedInitiative) => i.budget * periodShare(i.start, i.end, period);
  const totalInvestment = active.reduce((s, i) => s + investInPeriod(i), 0);

  const row = (ini: EnrichedInitiative): BoardUpdateInitiative => {
    const done = ini.status === "done";
    return { ini, done, pct: done ? 100 : ini.pct, health: ini.hr.health, end: ini.end, budget: ini.budget };
  };
  const byDoneThenEnd = (a: BoardUpdateInitiative, b: BoardUpdateInitiative) =>
    Number(b.done) - Number(a.done) || (a.end ?? "9999").localeCompare(b.end ?? "9999") || a.ini.title.localeCompare(b.ini.title);
  const worst = (rows: BoardUpdateInitiative[]): Health | null =>
    rows.some((r) => r.health === "off_track") ? "off_track" : rows.some((r) => r.health === "at_risk") ? "at_risk" : rows.length ? "on_track" : null;
  /** The usual goal progress rule; when a goal has neither key results nor direct links, fall back to the work shown under it. */
  const progressOf = (goal: Goal, rows: { pct: number; strength: number }[]): { value: number; basis: ProgressBasis } => {
    const gp = goalProgress(goal, ds.keyResults, inits);
    if (gp.basis !== "none" || !rows.length) return gp;
    const w = rows.reduce((s, r) => s + r.strength, 0) || 1;
    return { value: Math.round(rows.reduce((s, r) => s + r.strength * r.pct, 0) / w), basis: "initiatives" };
  };

  const placed = new Set<number>();

  const goals: BoardUpdateGoal[] = tops.flatMap((top) => {
    // The card's goal tree, with each goal's depth (top = 0).
    const depth = new Map<number, number>();
    const walkTree = (g: Goal, dpt: number) => {
      depth.set(g.id, dpt);
      (children.get(g.id) ?? []).forEach((c) => {
        if (depth.has(c.id)) return;
        walkTree(c, dpt + 1);
      });
    };
    walkTree(top, 0);

    // Each initiative appears once, under the most specific goal it is linked to (deepest; then strongest link).
    const rowsByGoal = new Map<number, (BoardUpdateInitiative & { strength: number })[]>();
    const all: (BoardUpdateInitiative & { strength: number })[] = [];
    let investment = 0;
    active.forEach((ini) => {
      const links = ini.goalLinks.filter((l) => depth.has(l.goal.id));
      if (!links.length) return;
      const totalStrength = ini.goalLinks.reduce((s, l) => s + l.strength, 0) || 1;
      investment += (investInPeriod(ini) * links.reduce((s, l) => s + l.strength, 0)) / totalStrength;
      const best = [...links].sort((a, b) => depth.get(b.goal.id)! - depth.get(a.goal.id)! || b.strength - a.strength || byOrder(a.goal, b.goal))[0];
      const r = { ...row(ini), strength: Math.max(...links.map((l) => l.strength)) };
      all.push(r);
      rowsByGoal.set(best.goal.id, [...(rowsByGoal.get(best.goal.id) ?? []), r]);
      placed.add(ini.id);
    });
    rowsByGoal.forEach((list) => list.sort(byDoneThenEnd));
    all.sort(byDoneThenEnd);

    // Rows homed anywhere in a goal's subtree.
    const subtreeRows = (id: number): (BoardUpdateInitiative & { strength: number })[] => [
      ...(rowsByGoal.get(id) ?? []),
      ...(children.get(id) ?? []).flatMap((c) => subtreeRows(c.id)),
    ];
    // A sub-goal is shown when it is active in the period, has work in it, or has a shown sub-goal.
    const shown = (g: Goal): boolean =>
      goalActiveInPeriod(g, period) || (rowsByGoal.get(g.id)?.length ?? 0) > 0 || (children.get(g.id) ?? []).some(shown);

    const lines: BoardUpdateLine[] = [];
    const emit = (g: Goal) => {
      const dpt = depth.get(g.id)!;
      (rowsByGoal.get(g.id) ?? []).forEach(({ strength: _s, ...r }) => lines.push({ type: "initiative", row: r, depth: dpt }));
      (children.get(g.id) ?? []).filter(shown).forEach((c) => {
        const rows = subtreeRows(c.id);
        const gp = progressOf(c, rows);
        lines.push({
          type: "subgoal",
          goal: c,
          depth: dpt + 1,
          progress: gp.value,
          progressBasis: gp.basis,
          health: worst(rows),
          done: rows.filter((r) => r.done).length,
          total: rows.length,
        });
        emit(c);
      });
    };
    emit(top);

    if (!all.length && !shown(top)) return [];
    const gp = progressOf(top, all);
    return {
      goal: top,
      title: top.title,
      health: worst(all),
      progress: gp.value,
      progressBasis: gp.basis,
      done: all.filter((r) => r.done).length,
      total: all.length,
      investment,
      investmentShare: totalInvestment ? investment / totalInvestment : 0,
      initiatives: all.map(({ strength: _s, ...r }) => r),
      lines,
    };
  });

  // Active work not tied to any (live) goal still belongs on the board's page.
  const loose = active.filter((i) => !placed.has(i.id));
  if (loose.length) {
    const unlinked = loose.map(row).sort(byDoneThenEnd);
    const investment = loose.reduce((s, i) => s + investInPeriod(i), 0);
    goals.push({
      goal: null,
      title: "Not linked to a goal",
      health: worst(unlinked),
      progress: Math.round(unlinked.reduce((s, r) => s + r.pct, 0) / unlinked.length),
      progressBasis: "initiatives",
      done: unlinked.filter((r) => r.done).length,
      total: unlinked.length,
      investment,
      investmentShare: totalInvestment ? investment / totalInvestment : 0,
      initiatives: unlinked,
      lines: unlinked.map((r) => ({ type: "initiative" as const, row: r, depth: 0 })),
    });
  }

  const open = active.filter((i) => i.status !== "done");
  const counts = {
    active: active.length,
    done: active.length - open.length,
    on_track: open.filter((i) => i.hr.health === "on_track").length,
    at_risk: open.filter((i) => i.hr.health === "at_risk").length,
    off_track: open.filter((i) => i.hr.health === "off_track").length,
  };

  return { plan: d.plan, budget: d.budget, counts, goals, totalInvestment };
}
