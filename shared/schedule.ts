import { addDays, diffDays, type ISODate } from "./dates";

export interface SchedItem {
  id: number;
  startDate: ISODate;
  endDate: ISODate;
  /** items sharing a group get their own project end (e.g. initiative) */
  group?: number;
}

export interface SchedDep {
  fromId: number;
  toId: number;
  type: string; // FS | SS | FF | SF
  lagDays: number;
}

const dur = (i: SchedItem) => diffDays(i.endDate, i.startDate); // 0 for a one-day task

/** Earliest start the successor may have, given one predecessor link. */
function earliestStartFor(pred: SchedItem, succ: SchedItem, dep: SchedDep): ISODate {
  const lag = dep.lagDays || 0;
  switch (dep.type) {
    case "SS":
      return addDays(pred.startDate, lag);
    case "FF":
      return addDays(pred.endDate, lag - dur(succ));
    case "SF":
      return addDays(pred.startDate, lag - dur(succ));
    case "FS":
    default:
      return addDays(pred.endDate, lag + 1);
  }
}

/** Would adding from→to create a cycle? */
export function wouldCreateCycle(deps: SchedDep[], fromId: number, toId: number): boolean {
  if (fromId === toId) return true;
  const out = new Map<number, number[]>();
  deps.forEach((d) => out.set(d.fromId, [...(out.get(d.fromId) ?? []), d.toId]));
  const stack = [toId];
  const seen = new Set<number>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === fromId) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    (out.get(n) ?? []).forEach((m) => stack.push(m));
  }
  return false;
}

/**
 * After some items moved, push successors later so no dependency is violated.
 * Never pulls work earlier. Durations are preserved. Returns only the items that changed.
 */
export function propagate(items: SchedItem[], deps: SchedDep[], changedIds: number[]): Map<number, { startDate: ISODate; endDate: ISODate }> {
  const byId = new Map(items.map((i) => [i.id, { ...i }]));
  const outgoing = new Map<number, SchedDep[]>();
  deps.forEach((d) => outgoing.set(d.fromId, [...(outgoing.get(d.fromId) ?? []), d]));
  const incoming = new Map<number, SchedDep[]>();
  deps.forEach((d) => incoming.set(d.toId, [...(incoming.get(d.toId) ?? []), d]));

  const changes = new Map<number, { startDate: ISODate; endDate: ISODate }>();
  const queue = [...changedIds];
  let guard = 0;
  while (queue.length && guard++ < 10_000) {
    const id = queue.shift()!;
    for (const d of outgoing.get(id) ?? []) {
      const succ = byId.get(d.toId);
      if (!succ) continue;
      // Respect every predecessor of the successor, not only the one that moved.
      let earliest = succ.startDate;
      for (const pd of incoming.get(succ.id) ?? []) {
        const pred = byId.get(pd.fromId);
        if (!pred) continue;
        const e = earliestStartFor(pred, succ, pd);
        if (e > earliest) earliest = e;
      }
      if (earliest > succ.startDate) {
        const shift = diffDays(earliest, succ.startDate);
        succ.startDate = earliest;
        succ.endDate = addDays(succ.endDate, shift);
        changes.set(succ.id, { startDate: succ.startDate, endDate: succ.endDate });
        queue.push(succ.id);
      }
    }
  }
  return changes;
}

/** Which dependency links are currently violated (successor starts too early). */
export function violations(items: SchedItem[], deps: SchedDep[]): SchedDep[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return deps.filter((d) => {
    const p = byId.get(d.fromId);
    const s = byId.get(d.toId);
    return p && s && earliestStartFor(p, s, d) > s.startDate;
  });
}

/**
 * Critical path on the schedule as drawn: an item is critical when it has no float,
 * i.e. delaying it by a day pushes out its group's (initiative's) finish date.
 * Returns float in days per item.
 */
export function criticalPath(items: SchedItem[], deps: SchedDep[]): { float: Map<number, number>; critical: Set<number> } {
  const byId = new Map(items.map((i) => [i.id, i]));
  const groupEnd = new Map<number | undefined, ISODate>();
  items.forEach((i) => {
    const cur = groupEnd.get(i.group);
    if (!cur || i.endDate > cur) groupEnd.set(i.group, i.endDate);
  });

  const outgoing = new Map<number, SchedDep[]>();
  deps.forEach((d) => {
    if (byId.has(d.fromId) && byId.has(d.toId)) outgoing.set(d.fromId, [...(outgoing.get(d.fromId) ?? []), d]);
  });

  // Latest finish, computed recursively with memoisation (graph is a DAG; cycles are blocked on insert).
  const lf = new Map<number, ISODate>();
  const visiting = new Set<number>();
  const latestFinish = (id: number): ISODate => {
    const known = lf.get(id);
    if (known) return known;
    const item = byId.get(id)!;
    let result = groupEnd.get(item.group)!;
    if (visiting.has(id)) return result; // defensive: break cycles
    visiting.add(id);
    for (const d of outgoing.get(id) ?? []) {
      const succ = byId.get(d.toId)!;
      const sLF = latestFinish(succ.id);
      const sLS = addDays(sLF, -dur(succ));
      const lag = d.lagDays || 0;
      let cand: ISODate;
      switch (d.type) {
        case "SS":
          cand = addDays(sLS, -lag + dur(item));
          break;
        case "FF":
          cand = addDays(sLF, -lag);
          break;
        case "SF":
          cand = addDays(sLF, -lag + dur(item));
          break;
        default:
          cand = addDays(sLS, -lag - 1);
      }
      if (cand < result) result = cand;
    }
    visiting.delete(id);
    lf.set(id, result);
    return result;
  };

  const float = new Map<number, number>();
  const critical = new Set<number>();
  items.forEach((i) => {
    const f = diffDays(latestFinish(i.id), i.endDate);
    float.set(i.id, f);
    if (f <= 0) critical.add(i.id);
  });
  return { float, critical };
}
