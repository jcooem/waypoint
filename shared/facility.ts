/**
 * Phases and shared facilities.
 *
 * Work items have a phase. "Build" phases are the core delivery work; "facility" phases need time
 * in a shared facility (a lab, a test environment, a site...) that can only host so many activities
 * at once and has blackout periods. Everything here is generic: names come from settings.
 */
import { fmtDate, fromDay, maxDate, minDate, overlaps, toDay, type ISODate } from "./dates";
import { DEFAULT_PHASES, DEFAULT_SETTINGS, type AppSettings, type Dataset, type Facility, type FacilityBlackout, type PhaseType, type WorkItem } from "./types";

type PhaseSettings = Pick<AppSettings, "phases">;

const BUILD_FALLBACK: PhaseType = DEFAULT_PHASES[0];

/** The phase type of a work item. Unknown keys fall back to the first build phase. */
export function phaseOf(item: Pick<WorkItem, "phase">, settings: PhaseSettings = DEFAULT_SETTINGS): PhaseType {
  const phases = settings.phases?.length ? settings.phases : DEFAULT_PHASES;
  return phases.find((p) => p.key === item.phase) ?? phases.find((p) => p.kind === "build") ?? BUILD_FALLBACK;
}

export function isFacilityPhase(item: Pick<WorkItem, "phase">, settings: PhaseSettings = DEFAULT_SETTINGS): boolean {
  return phaseOf(item, settings).kind === "facility";
}

/** Work items that are tasks with no subtasks (the ones that carry real dates and progress). */
export function leafTaskIds(items: WorkItem[]): Set<number> {
  const parents = new Set(items.map((w) => w.parentId).filter((x): x is number => x != null));
  return new Set(items.filter((w) => !parents.has(w.id) && w.kind !== "milestone").map((w) => w.id));
}

/** Build-complete date and facility window for one initiative's work items. */
export function phaseSpans(items: WorkItem[], settings: PhaseSettings = DEFAULT_SETTINGS) {
  const leaves = leafTaskIds(items);
  const build: WorkItem[] = [];
  const facility: WorkItem[] = [];
  for (const w of items) {
    if (!leaves.has(w.id)) continue;
    (isFacilityPhase(w, settings) ? facility : build).push(w);
  }
  return {
    /** End of the last build task; null when there is no build work. */
    buildComplete: maxDate(...build.map((w) => w.endDate)),
    facilityStart: minDate(...facility.map((w) => w.startDate)),
    facilityDone: maxDate(...facility.map((w) => w.endDate)),
  };
}

const isWorkingDay = (day: number) => {
  const dow = (day + 4) % 7; // 0 = Sunday
  return dow !== 0 && dow !== 6;
};

/** Facility-phase leaf tasks on initiatives that are still live. */
export function facilityBookings(ds: Pick<Dataset, "workItems" | "initiatives" | "settings">): WorkItem[] {
  const leaves = leafTaskIds(ds.workItems);
  const dead = new Set(ds.initiatives.filter((i) => i.status === "cancelled").map((i) => i.id));
  return ds.workItems.filter((w) => leaves.has(w.id) && !dead.has(w.initiativeId) && isFacilityPhase(w, ds.settings));
}

export function blackoutsFor(facilityId: number, blackouts: FacilityBlackout[]): FacilityBlackout[] {
  return blackouts.filter((b) => b.facilityId == null || b.facilityId === facilityId);
}

export interface FacilityWeek {
  /** Monday of the week */
  start: ISODate;
  /** Most activities on any working day that week */
  peak: number;
  capacity: number;
  /** Everything booked at some point in the week */
  items: WorkItem[];
  blackout: FacilityBlackout | null;
}

/** Week-by-week load for one facility between two dates (week starts on Monday). */
export function facilityWeeks(facility: Facility, bookings: WorkItem[], blackouts: FacilityBlackout[], from: ISODate, to: ISODate): FacilityWeek[] {
  const mine = bookings.filter((w) => w.facilityId === facility.id);
  const bos = blackoutsFor(facility.id, blackouts);
  const out: FacilityWeek[] = [];
  let d = toDay(from);
  d -= (d + 3) % 7; // back to Monday
  for (; d <= toDay(to); d += 7) {
    const ws = fromDay(d);
    const we = fromDay(d + 6);
    const items = mine.filter((w) => overlaps(w.startDate, w.endDate, ws, we));
    let peak = 0;
    for (let x = d; x < d + 7; x++) {
      if (!isWorkingDay(x)) continue;
      const iso = fromDay(x);
      peak = Math.max(peak, items.filter((w) => w.startDate <= iso && iso <= w.endDate).length);
    }
    out.push({ start: ws, peak, capacity: facility.capacity, items, blackout: bos.find((b) => overlaps(b.startDate, b.endDate, ws, we)) ?? null });
  }
  return out;
}

export interface FacilityIssue {
  kind: "overbooked" | "blackout" | "unassigned";
  message: string;
  facilityId: number | null;
}

/**
 * Problems with facility bookings, keyed by work item id. Finished tasks (100%) are ignored,
 * since a past clash no longer matters. "unassigned" is a nudge, not a health problem.
 */
export function facilityIssues(ds: Pick<Dataset, "workItems" | "initiatives" | "settings" | "facilities" | "facilityBlackouts">): Map<number, FacilityIssue[]> {
  const out = new Map<number, FacilityIssue[]>();
  const add = (id: number, issue: FacilityIssue) => out.set(id, [...(out.get(id) ?? []), issue]);
  const label = ds.settings.facilityLabel ?? DEFAULT_SETTINGS.facilityLabel;
  const iniTitle = new Map(ds.initiatives.map((i) => [i.id, i.title]));
  const facById = new Map(ds.facilities.map((f) => [f.id, f]));
  const open = facilityBookings(ds).filter((w) => w.progress < 100);

  for (const w of open) {
    if (w.facilityId == null || !facById.has(w.facilityId)) {
      add(w.id, { kind: "unassigned", facilityId: null, message: `No ${label.singular.toLowerCase()} booked` });
      continue;
    }
    const f = facById.get(w.facilityId)!;
    for (const b of blackoutsFor(f.id, ds.facilityBlackouts)) {
      if (overlaps(w.startDate, w.endDate, b.startDate, b.endDate)) {
        add(w.id, { kind: "blackout", facilityId: f.id, message: `${f.name}: overlaps ${b.name} (${fmtDate(b.startDate, false)}–${fmtDate(b.endDate, false)})` });
      }
    }
  }

  // Overbooking: walk each facility's working days and find runs where demand exceeds capacity.
  for (const f of ds.facilities) {
    const mine = open.filter((w) => w.facilityId === f.id);
    if (mine.length <= f.capacity) continue;
    const from = toDay(minDate(...mine.map((w) => w.startDate))!);
    const to = toDay(maxDate(...mine.map((w) => w.endDate))!);
    // For each item: first/last overbooked day and who it clashed with.
    const clash = new Map<number, { first: number; last: number; with: Set<number> }>();
    for (let d = from; d <= to; d++) {
      if (!isWorkingDay(d)) continue;
      const iso = fromDay(d);
      const active = mine.filter((w) => w.startDate <= iso && iso <= w.endDate);
      if (active.length <= f.capacity) continue;
      for (const w of active) {
        const c = clash.get(w.id) ?? { first: d, last: d, with: new Set<number>() };
        c.last = d;
        active.forEach((o) => o.id !== w.id && c.with.add(o.id));
        clash.set(w.id, c);
      }
    }
    for (const [id, c] of clash) {
      const others = [...c.with].map((oid) => mine.find((w) => w.id === oid)!);
      const me = mine.find((w) => w.id === id)!;
      const names = [...new Set(others.map((o) => (o.initiativeId === me.initiativeId ? o.title : iniTitle.get(o.initiativeId) ?? o.title)))];
      const shown = names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "");
      add(id, {
        kind: "overbooked",
        facilityId: f.id,
        message: `${f.name} overbooked ${fmtDate(fromDay(c.first), false)}–${fmtDate(fromDay(c.last), false)} (with ${shown})`,
      });
    }
  }
  return out;
}

/** Issues that should count against an initiative's health (not mere nudges). */
export function isHealthIssue(i: FacilityIssue) {
  return i.kind !== "unassigned";
}
