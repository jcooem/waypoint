import { describe, expect, it } from "vitest";
import { initiativeHealth, planHealth } from "../shared/health";
import { scoreItem, SCORECARD_TEMPLATES } from "../shared/scoring";
import { criticalPath, propagate, violations, wouldCreateCycle } from "../shared/schedule";
import { addDays, quarterOf, yearOf, halfOf, workingDays, startOfWeek } from "../shared/dates";
import { buildSampleData } from "../worker/seed";
import { boardUpdate, dashboard, enrichInitiatives, goalActiveInPeriod, strategySummary, capacityGrid, monthsBetween, itemProgress, leafTasks, rollup } from "../shared/derive";
import { facilityIssues, phaseOf, phaseSpans } from "../shared/facility";
import { packSlides } from "../src/features/report/slideLayout";
import { DEFAULT_SETTINGS, type Dataset, type FacilityBlackout, type Initiative, type WorkItem } from "../shared/types";

const today = "2026-06-15";

describe("dates", () => {
  it("computes calendar and fiscal quarters", () => {
    expect(quarterOf("2026-05-10")).toMatchObject({ start: "2026-04-01", end: "2026-06-30", label: "Q2 2026" });
    expect(quarterOf("2026-05-10", 7)).toMatchObject({ start: "2026-04-01", end: "2026-06-30", label: "Q4 FY26" });
    expect(quarterOf("2026-08-10", 7)).toMatchObject({ start: "2026-07-01", label: "Q1 FY27" });
    expect(yearOf("2026-03-01", 4)).toMatchObject({ start: "2025-04-01", end: "2026-03-31", label: "FY26" });
    expect(halfOf("2026-09-01")).toMatchObject({ start: "2026-07-01", end: "2026-12-31", label: "H2 2026" });
  });
  it("counts working days and weeks", () => {
    expect(workingDays("2026-06-15", "2026-06-21")).toBe(5); // Mon..Sun
    expect(startOfWeek("2026-06-18")).toBe("2026-06-15");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});

describe("initiative health", () => {
  const base = { status: "in_progress", startDate: "2026-06-01", endDate: "2026-06-30", progress: 50 };
  it("is on track when progress keeps up with time", () => {
    expect(initiativeHealth(base, today).health).toBe("on_track");
  });
  it("flags at risk and off track by variance", () => {
    expect(initiativeHealth({ ...base, progress: 35 }, today).health).toBe("at_risk");
    expect(initiativeHealth({ ...base, progress: 10 }, today).health).toBe("off_track");
  });
  it("is off track when past end date and incomplete", () => {
    const r = initiativeHealth({ ...base, endDate: "2026-06-10", progress: 95 }, today);
    expect(r.health).toBe("off_track");
    expect(r.reason).toMatch(/5 days/);
  });
  it("respects manual override and ignores proposed/cancelled", () => {
    expect(initiativeHealth({ ...base, healthOverride: "off_track" }, today).source).toBe("manual");
    expect(initiativeHealth({ ...base, status: "proposed" }, today).health).toBeNull();
    expect(initiativeHealth({ ...base, status: "cancelled" }, today).health).toBeNull();
  });
});

describe("plan health", () => {
  it("weights by budget", () => {
    const r = planHealth(
      [
        { title: "a", health: "on_track", weight: 100 },
        { title: "b", health: "off_track", weight: 400 },
      ],
      [],
    );
    expect(r.health).toBe("off_track");
  });
  it("is on track when issues are small", () => {
    const r = planHealth(
      [
        { title: "a", health: "on_track", weight: 900 },
        { title: "b", health: "at_risk", weight: 100 },
      ],
      [],
    );
    expect(r.health).toBe("on_track");
  });
  it("is off track when a board-critical milestone was missed", () => {
    expect(planHealth([{ title: "a", health: "on_track", weight: 1 }], [{ title: "Launch", date: "2026-06-01" }]).health).toBe("off_track");
  });
});

describe("scoring", () => {
  const [weighted, rice, wsjf] = SCORECARD_TEMPLATES;
  it("weighted favours high value, low cost", () => {
    const good = scoreItem(weighted, { alignment: 5, value: 5, risk: 5, urgency: 5, effort: 1, cost: 1 });
    const bad = scoreItem(weighted, { alignment: 1, value: 1, risk: 1, urgency: 1, effort: 5, cost: 5 });
    expect(good.total).toBeGreaterThan(80);
    expect(bad.total).toBeLessThan(20);
    expect(good.complete).toBe(true);
  });
  it("RICE and WSJF compute ratios", () => {
    expect(scoreItem(rice, { reach: 1000, impact: 2, confidence: 50, effort: 4 }).total).toBe(250);
    expect(scoreItem(wsjf, { bv: 8, tc: 5, rr: 3, size: 8 }).total).toBe(2);
  });
  it("reports missing criteria", () => {
    expect(scoreItem(weighted, { alignment: 3 }).missing.length).toBe(5);
  });
});

describe("schedule", () => {
  const items = [
    { id: 1, startDate: "2026-06-01", endDate: "2026-06-05", group: 1 },
    { id: 2, startDate: "2026-06-06", endDate: "2026-06-12", group: 1 },
    { id: 3, startDate: "2026-06-01", endDate: "2026-06-03", group: 1 },
  ];
  const deps = [{ fromId: 1, toId: 2, type: "FS", lagDays: 0 }];
  it("detects cycles", () => {
    expect(wouldCreateCycle(deps, 2, 1)).toBe(true);
    expect(wouldCreateCycle(deps, 3, 1)).toBe(false);
  });
  it("pushes successors when a predecessor moves later", () => {
    const moved = items.map((i) => (i.id === 1 ? { ...i, startDate: "2026-06-06", endDate: "2026-06-10" } : i));
    const changes = propagate(moved, deps, [1]);
    expect(changes.get(2)).toEqual({ startDate: "2026-06-11", endDate: "2026-06-17" });
    expect(violations(moved, deps).length).toBe(1);
  });
  it("finds the critical path", () => {
    const { critical, float } = criticalPath(items, deps);
    expect(critical.has(1)).toBe(true);
    expect(critical.has(2)).toBe(true);
    expect(critical.has(3)).toBe(false);
    expect(float.get(1)).toBe(0);
    expect(float.get(3)).toBe(9); // ends 3rd, project ends 12th
  });
});

describe("work item progress", () => {
  const wi = (id: number, parentId: number | null, start: string, end: string, progress: number, kind = "task") =>
    ({ id, initiativeId: 1, parentId, kind, title: `w${id}`, startDate: start, endDate: end, progress, resourceId: null, sortOrder: id }) as unknown as WorkItem;
  const items = [
    wi(1, null, "2026-06-01", "2026-07-10", 90), // parent: its own stored value is ignored
    wi(2, 1, "2026-06-01", "2026-06-10", 100), // 10 days, done
    wi(3, 1, "2026-06-11", "2026-07-10", 0), // 30 days, not started
    wi(4, 1, "2026-07-10", "2026-07-10", 0, "milestone"), // ignored
    wi(5, null, "2026-06-01", "2026-06-05", 40), // leaf
  ];
  it("rolls a parent up from its subtasks, weighted by duration", () => {
    expect(itemProgress(items[0], items)).toBe(25);
    expect(itemProgress(items[4], items)).toBe(40);
    expect(leafTasks(items[0], items).map((w) => w.id)).toEqual([2, 3]);
  });
  it("matches the initiative roll-up", () => {
    const ini = { id: 1, status: "in_progress", startDate: null, endDate: null, progress: 0 } as unknown as Initiative;
    // Leaves: 2 (10d, 100%), 3 (30d, 0%), 5 (5d, 40%) → (1000 + 0 + 200) / 45 = 26.7
    expect(rollup(ini, items).progress).toBe(27);
  });
});

describe("phases and facilities", () => {
  const settings = { ...DEFAULT_SETTINGS, facilityLabel: { singular: "Lab", plural: "Labs" } };
  const wi = (id: number, initiativeId: number, start: string, end: string, phase: string, facilityId: number | null, progress = 0) =>
    ({ id, initiativeId, parentId: null, kind: "task", title: `w${id}`, startDate: start, endDate: end, progress, resourceId: null, sortOrder: id, phase, facilityId }) as unknown as WorkItem;
  const ini = (id: number, title: string) => ({ id, title, status: "in_progress" }) as unknown as Initiative;
  const base = {
    settings,
    initiatives: [ini(1, "Portal"), ini(2, "Mobile")],
    facilities: [{ id: 1, name: "Brantford lab", capacity: 1, active: true, sortOrder: 0 }],
    facilityBlackouts: [] as FacilityBlackout[],
  };

  it("treats unknown phase keys as build", () => {
    expect(phaseOf({ phase: "nonsense" }, settings).kind).toBe("build");
    expect(phaseOf({ phase: "testing" }, settings).kind).toBe("facility");
  });

  it("flags overbooking beyond capacity, naming the other initiative", () => {
    const workItems = [wi(1, 1, "2026-03-02", "2026-03-13", "testing", 1), wi(2, 2, "2026-03-09", "2026-03-20", "training", 1)];
    const issues = facilityIssues({ ...base, workItems });
    expect(issues.get(1)?.[0].kind).toBe("overbooked");
    expect(issues.get(1)?.[0].message).toMatch(/Brantford lab overbooked 9 Mar–13 Mar \(with Mobile\)/);
    expect(issues.get(2)?.[0].message).toMatch(/with Portal/);
    // Capacity 2 fits both.
    const roomy = facilityIssues({ ...base, facilities: [{ ...base.facilities[0], capacity: 2 }], workItems });
    expect(roomy.size).toBe(0);
  });

  it("ignores weekend-only overlaps and finished work", () => {
    const fri = wi(1, 1, "2026-03-02", "2026-03-07", "testing", 1); // Mon → Sat
    const sat = wi(2, 2, "2026-03-07", "2026-03-08", "testing", 1); // Sat → Sun
    expect(facilityIssues({ ...base, workItems: [fri, sat] }).size).toBe(0);
    const done = wi(3, 2, "2026-03-02", "2026-03-06", "testing", 1, 100);
    expect(facilityIssues({ ...base, workItems: [fri, done] }).size).toBe(0);
  });

  it("flags blackouts and unbooked facility work", () => {
    const workItems = [wi(1, 1, "2026-12-20", "2026-12-24", "testing", 1), wi(2, 1, "2026-03-02", "2026-03-06", "training", null)];
    const issues = facilityIssues({ ...base, workItems, facilityBlackouts: [{ id: 1, facilityId: null, name: "Peak season", startDate: "2026-12-15", endDate: "2027-01-05" }] });
    expect(issues.get(1)?.[0]).toMatchObject({ kind: "blackout" });
    expect(issues.get(1)?.[0].message).toMatch(/Peak season/);
    expect(issues.get(2)?.[0]).toMatchObject({ kind: "unassigned", message: "No lab booked" });
  });

  it("splits build-complete from facility time", () => {
    const items = [wi(1, 1, "2026-01-05", "2026-02-27", "build", null), wi(2, 1, "2026-03-02", "2026-03-20", "testing", 1), wi(3, 1, "2026-03-23", "2026-03-27", "training", 1)];
    expect(phaseSpans(items, settings)).toEqual({ buildComplete: "2026-02-27", facilityStart: "2026-03-02", facilityDone: "2026-03-27" });
  });

  it("puts on-track work at risk when its facility slot clashes", () => {
    const today = "2026-02-02";
    const workItems = [
      wi(1, 1, "2026-01-05", "2026-01-30", "build", null, 100), // code done, ahead of the straight line
      wi(2, 1, "2026-03-02", "2026-03-13", "testing", 1),
      wi(3, 2, "2026-03-09", "2026-03-20", "testing", 1),
    ];
    const ds = { ...buildSampleData(today, { empty: true }), ...base, workItems, allocations: [], risks: [], initiativeGoals: [], goals: [], resources: [], workstreams: [] } as unknown as Dataset;
    ds.initiatives = [
      { ...ini(1, "Portal"), healthOverride: null, budgetCapex: 0, budgetOpex: 0 } as Initiative,
      { ...ini(2, "Mobile"), healthOverride: "on_track", healthReason: "Vendor confirmed", budgetCapex: 0, budgetOpex: 0 } as Initiative,
    ];
    const [portal, mobile] = enrichInitiatives(ds, today);
    expect(portal.hr.health).toBe("at_risk");
    expect(portal.hr.reason).toMatch(/overbooked/);
    expect(mobile.hr.health).toBe("on_track"); // manual override wins
  });
});

describe("sample data", () => {
  const data = buildSampleData(today);
  const ds: Dataset = {
    me: { id: "me", email: "me@x", name: "Me", role: "owner", createdAt: "", lastSeenAt: null },
    workspace: { id: "ws", name: "Sample", slug: "sample" },
    workspaces: [],
    users: [],
    invitations: [],
    ...data,
    settings: data.settings!,
  } as Dataset;
  const inits = enrichInitiatives(ds, today);
  const period = quarterOf(today);

  it("has a believable mix of health", () => {
    const by = (id: number) => inits.find((i) => i.id === id)!.hr.health;
    expect(by(5)).toBe("off_track"); // legacy billing past end date
    expect(by(3)).not.toBe("on_track"); // observability slipping
    expect(by(9)).toBe("on_track");
    // Portal v2 is on schedule but its integration testing clashes with observability in the lab.
    const portal = inits.find((i) => i.id === 1)!;
    expect(portal.hr.health).toBe("at_risk");
    expect(portal.hr.reason).toMatch(/Integration lab overbooked/);
    expect(portal.buildComplete).toBeTruthy();
    expect(portal.facilityDone! > portal.buildComplete!).toBe(true);
  });

  it("produces dashboard and strategy summaries", () => {
    const d = dashboard(ds, inits, period, today);
    expect(d.active.length).toBeGreaterThan(5);
    expect(["on_track", "at_risk", "off_track"]).toContain(d.plan.health);
    const s = strategySummary(ds, inits, yearOf(today));
    expect(s.goals.length).toBe(6);
    expect(s.narrative.length).toBeGreaterThan(1);
    expect(s.goals.every((g) => g.contributors.length > 0)).toBe(true);
  });

  it("builds the board update: plan status, goals, initiatives and done flags", () => {
    const year = yearOf(today);
    const b = boardUpdate(ds, inits, year, today);
    const d = dashboard(ds, inits, year, today);
    expect(b.plan.health).toBe(d.plan.health);
    expect(b.goals.map((g) => g.goal?.id)).toEqual([1, 2, 4, 3, 5, 6]); // weight, then sort order
    expect(b.counts.active).toBe(d.active.length);
    expect(b.counts.done).toBe(d.active.filter((i) => i.status === "done").length);
    expect(b.counts.done).toBeGreaterThan(0);
    const all = b.goals.flatMap((g) => g.initiatives);
    expect(all.filter((r) => r.done).every((r) => r.pct === 100 && r.ini.status === "done")).toBe(true);
    // Done first, then by end date.
    b.goals.forEach((g) => {
      const firstOpen = g.initiatives.findIndex((r) => !r.done);
      if (firstOpen >= 0) expect(g.initiatives.slice(firstOpen).every((r) => !r.done)).toBe(true);
      expect(g.done).toBe(g.initiatives.filter((r) => r.done).length);
    });
    // Goal spend adds up to the aligned share of the period's planned spend.
    const sum = b.goals.reduce((s, g) => s + g.investment, 0);
    expect(sum).toBeLessThanOrEqual(b.totalInvestment + 1);
    expect(sum).toBeGreaterThan(0);
  });

  it("rolls initiatives linked to sub-goals up into their top-level goal", () => {
    const sub = { ...ds.goals[2], id: 99, parentId: 3, title: "Sub-goal", sortOrder: 9 };
    const target = inits.find((i) => i.goalLinks.every((l) => l.goal.id !== 3) && i.status !== "cancelled" && i.boardVisible)!;
    const ds2: Dataset = { ...ds, goals: [...ds.goals, sub], initiativeGoals: [...ds.initiativeGoals, { initiativeId: target.id, goalId: 99, strength: 2, rationale: null }] } as Dataset;
    const b = boardUpdate(ds2, enrichInitiatives(ds2, today), yearOf(today), today);
    expect(b.goals.some((g) => g.goal?.id === 99)).toBe(false);
    const card = b.goals.find((g) => g.goal?.id === 3)!;
    expect(card.initiatives.some((r) => r.ini.id === target.id)).toBe(true);
    // Shown as a sub-goal heading with its initiative directly under it, and only once in the card.
    const at = card.lines.findIndex((l) => l.type === "subgoal" && l.goal.id === 99);
    expect(at).toBeGreaterThan(-1);
    expect(card.lines[at]).toMatchObject({ depth: 1, total: 1 });
    expect(card.lines[at + 1]).toMatchObject({ type: "initiative", depth: 1 });
    expect((card.lines[at + 1] as { row: { ini: { id: number } } }).row.ini.id).toBe(target.id);
    expect(card.lines.filter((l) => l.type === "initiative" && l.row.ini.id === target.id)).toHaveLength(1);
    // Initiatives in the card appear exactly once each.
    expect(card.lines.filter((l) => l.type === "initiative")).toHaveLength(card.initiatives.length);
  });

  it("lists every goal the board summary lists, as a card or a sub-goal heading", () => {
    const year = yearOf(today);
    const extra = [
      { ...ds.goals[0], id: 97, parentId: 1, title: "Sub-goal without work", sortOrder: 1 },
      { ...ds.goals[1], id: 96, parentId: 97, title: "Sub-sub-goal", sortOrder: 1 },
    ];
    const ds2 = { ...ds, goals: [...ds.goals, ...extra] } as Dataset;
    const inits2 = enrichInitiatives(ds2, today);
    const b = boardUpdate(ds2, inits2, year, today);
    const listed = new Set(b.goals.flatMap((g) => [g.goal?.id, ...g.lines.flatMap((l) => (l.type === "subgoal" ? [l.goal.id] : []))]));
    ds2.goals.filter((g) => goalActiveInPeriod(g, year)).forEach((g) => expect(listed.has(g.id)).toBe(true));
    const card = b.goals.find((g) => g.goal?.id === 1)!;
    expect(card.lines.find((l) => l.type === "subgoal" && l.goal.id === 96)).toMatchObject({ depth: 2, total: 0 });
    const shown = new Set(b.goals.flatMap((g) => g.initiatives.map((r) => r.ini.id)));
    dashboard(ds2, inits2, year, today).active.forEach((i) => expect(shown.has(i.id)).toBe(true));
  });

  it("shows every active initiative: goals dated outside the period, sub-goals of inactive goals, and unlinked work", () => {
    const q = quarterOf(today);
    const out = { start: addDays(q.end, 200), end: addDays(q.end, 500) };
    const [g1, g2] = ds.goals;
    const lone = inits.find((i) => i.id === 3)!; // active this quarter
    const goals = [
      { ...g1, startDate: out.start, endDate: out.end }, // dated after the period, but has active work
      { ...g2, startDate: out.start, endDate: out.end }, // parent dated after the period…
      { ...g2, id: 98, parentId: g2.id, title: "Sub-goal in period", startDate: q.start, endDate: q.end }, // …with a sub-goal in it
      ...ds.goals.slice(2),
    ];
    const links = ds.initiativeGoals.filter((l) => l.initiativeId !== lone.id).map((l) => (l.goalId === g2.id ? { ...l, goalId: 98 } : l));
    const ds2 = { ...ds, goals, initiativeGoals: links } as Dataset;
    const inits2 = enrichInitiatives(ds2, today);
    const b = boardUpdate(ds2, inits2, q, today);
    const d = dashboard(ds2, inits2, q, today);
    const shown = new Set(b.goals.flatMap((g) => g.initiatives.map((r) => r.ini.id)));
    expect([...shown].sort()).toEqual(d.active.map((i) => i.id).sort());
    expect(b.goals.some((g) => g.goal?.id === g1.id)).toBe(true);
    expect(b.goals.some((g) => g.goal?.id === g2.id)).toBe(true);
    const unlinked = b.goals.at(-1)!;
    expect(unlinked.goal).toBeNull();
    expect(unlinked.initiatives.map((r) => r.ini.id)).toEqual([lone.id]);
  });

  it("flags over-allocated people", () => {
    const grid = capacityGrid(ds.resources, ds.allocations, monthsBetween(today, 3));
    expect(grid.some((r) => r.cells.some((c) => c.utilization > 1))).toBe(true);
  });
});

describe("board update slide layout", () => {
  it("puts goals that fit on one slide, spread evenly across columns", () => {
    const slides = packSlides([3, 2, 4, 1, 2, 3], 3, 17);
    expect(slides).toHaveLength(1);
    expect(slides[0].columns).toHaveLength(3);
    const order = slides[0].columns.flat().map((b) => b.goal);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    slides[0].columns.forEach((c) => expect(c.reduce((s, b, i) => s + b.units + (i ? 1 : 0), 0)).toBeLessThanOrEqual(17));
  });
  it("uses fewer, wider columns for a small portfolio", () => {
    expect(packSlides([2], 3, 17)[0].columns).toHaveLength(1);
    expect(packSlides([], 3, 17)[0].columns).toHaveLength(0);
  });
  it("continues a long goal in the next column and adds slides when needed", () => {
    const slides = packSlides([30, 10, 10, 10], 3, 17);
    const blocks = slides.flatMap((s) => s.columns.flat());
    const first = blocks.filter((b) => b.goal === 0);
    expect(first.length).toBe(3); // 14 + 14 + 2 rows
    expect(first.map((b) => b.cont)).toEqual([false, true, true]);
    expect(first.map((b) => b.more)).toEqual([true, true, false]);
    expect(first.reduce((s, b) => s + (b.to - b.from), 0)).toBe(30);
    expect(slides.length).toBe(2);
    slides.forEach((s) => s.columns.forEach((c) => expect(c.reduce((t, b, i) => t + b.units + (i ? 1 : 0), 0)).toBeLessThanOrEqual(17)));
  });
});
