import { addDays, diffDays, type ISODate } from "../shared/dates";
import { SCORECARD_TEMPLATES } from "../shared/scoring";
import { DEFAULT_SETTINGS } from "../shared/types";
import type { PortableData } from "./data";

/**
 * A realistic technology portfolio for a VP of Technology: software delivery and
 * infrastructure/IT side by side. Every date is relative to `today` so the sample
 * always looks like a live plan.
 */
export function buildSampleData(today: ISODate, opts: { empty?: boolean } = {}): PortableData {
  const T = (n: number) => addDays(today, n);
  const now = new Date().toISOString();

  const scorecards: PortableData["scorecards"] = SCORECARD_TEMPLATES.map((t, i) => ({
    id: i + 1,
    name: t.name,
    kind: t.kind,
    criteria: t.criteria,
    isDefault: i === 0,
  }));

  const workstreams: PortableData["workstreams"] = [
    { id: 1, name: "Software Development", description: "Customer-facing products, platforms and delivery tooling", color: "#2E6F73", sortOrder: 0 },
    { id: 2, name: "Infrastructure & IT", description: "Cloud, network, security, end-user services and internal systems", color: "#9A6B3F", sortOrder: 1 },
  ];

  if (opts.empty) {
    return {
      settings: { ...DEFAULT_SETTINGS, defaultScorecardId: 1 },
      workstreams,
      scorecards,
      goals: [], keyResults: [], krCheckins: [], resources: [], initiatives: [], initiativeGoals: [], workItems: [],
      dependencies: [], milestones: [], baselines: [], allocations: [], ideas: [], ideaVotes: [], brainstormSessions: [],
      brainstormNotes: [], statusReports: [], risks: [], facilities: [], facilityBlackouts: [],
    };
  }

  const yearStart = `${today.slice(0, 4)}-01-01`;
  const yearEnd = `${today.slice(0, 4)}-12-31`;
  const nextYearEnd = `${Number(today.slice(0, 4)) + 1}-12-31`;

  /* ── Goals & key results ── */
  const goals: PortableData["goals"] = [
    { id: 1, title: "Cut the cost to run technology by 15%", description: "Reduce run-rate spend on hosting, licences and support contracts without cutting capability. Savings are reinvested in delivery.", parentId: null, owner: "VP Technology", startDate: yearStart, endDate: nextYearEnd, weight: 5, status: "active", color: null, sortOrder: 0, createdAt: now },
    { id: 2, title: "99.95% availability on customer-facing platforms", description: "Customers and field teams can rely on the portal, APIs and integrations. Fewer incidents, faster recovery.", parentId: null, owner: "Head of Platform", startDate: yearStart, endDate: yearEnd, weight: 5, status: "active", color: null, sortOrder: 1, createdAt: now },
    { id: 3, title: "Ship customer features twice as fast", description: "Halve lead time from idea to production while keeping change failure rate flat.", parentId: null, owner: "Director of Engineering", startDate: yearStart, endDate: nextYearEnd, weight: 4, status: "active", color: null, sortOrder: 2, createdAt: now },
    { id: 4, title: "Pass SOC 2 Type II and close critical security gaps", description: "Independent assurance for enterprise customers; no critical vulnerabilities older than 30 days.", parentId: null, owner: "Security Lead", startDate: yearStart, endDate: nextYearEnd, weight: 5, status: "active", color: null, sortOrder: 3, createdAt: now },
    { id: 5, title: "Make operational data usable for decisions", description: "Leaders answer their own questions from trusted, governed data instead of spreadsheets.", parentId: null, owner: "Head of Data", startDate: yearStart, endDate: nextYearEnd, weight: 3, status: "active", color: null, sortOrder: 4, createdAt: now },
    { id: 6, title: "A modern, secure workplace for every employee", description: "Current devices, single sign-on everywhere, and a service desk that resolves issues the same day.", parentId: null, owner: "IT Service Manager", startDate: yearStart, endDate: yearEnd, weight: 2, status: "active", color: null, sortOrder: 5, createdAt: now },
  ];

  const keyResults: PortableData["keyResults"] = [
    { id: 1, goalId: 1, title: "Monthly hosting & licence run-rate", unit: "$k", baseline: 410, target: 350, current: 382, dueDate: nextYearEnd, sortOrder: 0 },
    { id: 2, goalId: 1, title: "SaaS applications retired", unit: "apps", baseline: 0, target: 25, current: 11, dueDate: yearEnd, sortOrder: 1 },
    { id: 3, goalId: 2, title: "Platform availability (rolling 90 days)", unit: "%", baseline: 99.7, target: 99.95, current: 99.86, dueDate: yearEnd, sortOrder: 0 },
    { id: 4, goalId: 2, title: "Mean time to restore", unit: "min", baseline: 95, target: 30, current: 52, dueDate: yearEnd, sortOrder: 1 },
    { id: 5, goalId: 3, title: "Lead time for changes", unit: "days", baseline: 34, target: 14, current: 21, dueDate: nextYearEnd, sortOrder: 0 },
    { id: 6, goalId: 3, title: "Production deploys per week", unit: "deploys", baseline: 3, target: 15, current: 9, dueDate: nextYearEnd, sortOrder: 1 },
    { id: 7, goalId: 4, title: "SOC 2 controls implemented and evidenced", unit: "controls", baseline: 41, target: 112, current: 84, dueDate: T(80), sortOrder: 0 },
    { id: 8, goalId: 4, title: "Critical vulnerabilities open > 30 days", unit: "vulns", baseline: 37, target: 0, current: 9, dueDate: yearEnd, sortOrder: 1 },
    { id: 9, goalId: 5, title: "Self-serve dashboards in active use", unit: "dashboards", baseline: 4, target: 40, current: 12, dueDate: nextYearEnd, sortOrder: 0 },
    { id: 10, goalId: 6, title: "Laptops under 4 years old", unit: "%", baseline: 30, target: 100, current: 66, dueDate: yearEnd, sortOrder: 0 },
    { id: 11, goalId: 6, title: "Median ticket resolution time", unit: "hrs", baseline: 26, target: 8, current: 14, dueDate: yearEnd, sortOrder: 1 },
  ];

  // Four check-ins per KR moving from baseline toward current.
  const krCheckins: PortableData["krCheckins"] = [];
  let ck = 1;
  keyResults.forEach((kr) => {
    const steps = [0, 0.35, 0.7, 1];
    steps.forEach((f, i) => {
      const wobble = i === 2 ? (kr.current - kr.baseline) * 0.06 : 0;
      const value = Math.round((kr.baseline + (kr.current - kr.baseline) * f - wobble) * 100) / 100;
      krCheckins.push({ id: ck++, keyResultId: kr.id, date: T(-150 + i * 50), value, note: i === 3 ? "Latest monthly review" : null, author: null });
    });
  });

  /* ── Resources ── */
  const R = (id: number, name: string, role: string, team: string, kind: string, rate: number, skills: string[], capacityHours = 40) => ({
    id, name, role, team, kind, capacityHours, costRate: rate, skills, active: true,
  });
  const resources: PortableData["resources"] = [
    R(1, "Priya Nair", "Engineering Manager", "Platform", "employee", 95, ["leadership", "kubernetes", "delivery"]),
    R(2, "Marcus Webb", "Senior Backend Engineer", "Product Engineering", "employee", 85, ["node", "postgres", "payments"]),
    R(3, "Lena Fischer", "Frontend Lead", "Product Engineering", "employee", 85, ["react", "design systems", "accessibility"]),
    R(4, "Tomás Ruiz", "Mobile Engineer", "Product Engineering", "employee", 80, ["react native", "offline sync"]),
    R(5, "Aisha Okafor", "Data Engineer", "Data", "employee", 85, ["dbt", "spark", "python"]),
    R(6, "Daniel Kim", "Site Reliability Engineer", "Platform", "employee", 90, ["observability", "terraform", "incident response"]),
    R(7, "Grace Liu", "QA Lead", "Product Engineering", "employee", 70, ["test automation", "playwright"]),
    R(8, "Northbound Studio", "UX & research agency", "Product Engineering", "vendor", 120, ["ux research", "ui design"], 20),
    R(9, "Owen Hughes", "Cloud Architect", "Cloud & Infrastructure", "employee", 100, ["azure", "networking", "landing zones"]),
    R(10, "Sofia Marin", "Security Lead", "Security", "employee", 100, ["soc 2", "iam", "zero trust"]),
    R(11, "Ben Carter", "Network Engineer", "Cloud & Infrastructure", "employee", 80, ["sd-wan", "firewalls"]),
    R(12, "Hannah Brooks", "IT Service Manager", "End-user Services", "employee", 70, ["itil", "service desk"]),
    R(13, "Ravi Shah", "Systems Engineer", "Cloud & Infrastructure", "employee", 80, ["windows server", "backup", "vmware"]),
    R(14, "Harbor MSP", "Managed service partner", "Cloud & Infrastructure", "vendor", 65, ["24x7 ops", "migration factory"], 80),
    R(15, "Chloe Martin", "Endpoint Engineer", "End-user Services", "contractor", 75, ["intune", "autopilot"]),
  ];

  /* ── Initiatives ── */
  type I = PortableData["initiatives"][number];
  const ini = (o: Partial<I> & Pick<I, "id" | "title" | "workstreamId" | "status">): I => ({
    summary: null, description: null, owner: null, startDate: null, endDate: null, progress: 0, healthOverride: null, healthReason: null,
    budgetCapex: 0, budgetOpex: 0, actualCost: 0, scores: {}, rank: null, bucket: null, tags: [], boardVisible: true, createdAt: now, updatedAt: now, ...o,
  });

  const initiatives: PortableData["initiatives"] = [
    ini({ id: 1, title: "Customer portal v2", workstreamId: 1, status: "in_progress", owner: "Lena Fischer", startDate: T(-120), endDate: T(62), summary: "Rebuild the customer portal with self-service ordering, results history and online payments.", description: "The current portal is a 2016 monolith with no mobile support and a 6-week release cycle. v2 is a React front end over a new API layer, launched behind feature flags to a pilot group first.", budgetCapex: 420_000, budgetOpex: 60_000, actualCost: 268_000, scores: { alignment: 5, value: 5, risk: 2, urgency: 4, effort: 4, cost: 4 }, rank: 1, bucket: "now", tags: ["customer", "revenue"] }),
    ini({ id: 2, title: "CI/CD platform & trunk-based delivery", workstreamId: 1, status: "in_progress", owner: "Priya Nair", startDate: T(-95), endDate: T(30), summary: "One pipeline for every service: automated tests, security scans and progressive rollout.", budgetCapex: 140_000, budgetOpex: 35_000, actualCost: 118_000, scores: { alignment: 5, value: 4, risk: 3, urgency: 4, effort: 3, cost: 2 }, rank: 3, bucket: "now", tags: ["platform", "devex"] }),
    ini({ id: 3, title: "Observability & SLOs", workstreamId: 1, status: "in_progress", owner: "Daniel Kim", startDate: T(-60), endDate: T(75), summary: "OpenTelemetry tracing, SLOs for the top 12 user journeys, and on-call alerting tied to error budgets.", budgetCapex: 90_000, budgetOpex: 190_000, actualCost: 88_000, scores: { alignment: 5, value: 3, risk: 5, urgency: 4, effort: 3, cost: 3 }, rank: 4, bucket: "now", tags: ["reliability"] }),
    ini({ id: 4, title: "Field technician mobile app", workstreamId: 1, status: "planned", owner: "Tomás Ruiz", startDate: T(30), endDate: T(210), summary: "Offline-first app for sample collection, barcode scanning and job sign-off.", budgetCapex: 360_000, budgetOpex: 40_000, scores: { alignment: 4, value: 4, risk: 1, urgency: 3, effort: 4, cost: 4 }, rank: 8, bucket: "next", tags: ["customer", "mobile"] }),
    ini({ id: 5, title: "Legacy billing decommission", workstreamId: 1, status: "in_progress", owner: "Marcus Webb", startDate: T(-200), endDate: T(-12), progress: 84, summary: "Move the last invoice runs off the 2009 billing system and switch it off.", healthReason: null, budgetCapex: 210_000, budgetOpex: 140_000, actualCost: 371_000, scores: { alignment: 4, value: 4, risk: 4, urgency: 5, effort: 3, cost: 3 }, rank: 2, bucket: "now", tags: ["cost", "tech debt"] }),
    ini({ id: 6, title: "Data platform & self-serve BI", workstreamId: 1, status: "in_progress", owner: "Aisha Okafor", startDate: T(-45), endDate: T(150), progress: 23, summary: "Governed lakehouse, a shared metrics layer and self-serve dashboards for operations and finance.", budgetCapex: 260_000, budgetOpex: 120_000, actualCost: 61_000, scores: { alignment: 4, value: 4, risk: 2, urgency: 3, effort: 4, cost: 3 }, rank: 6, bucket: "now", tags: ["data"] }),
    ini({ id: 7, title: "Feature flags & experimentation", workstreamId: 1, status: "done", owner: "Priya Nair", startDate: T(-190), endDate: T(-70), progress: 100, summary: "Flag every customer-facing change; decouple deploy from release.", budgetCapex: 30_000, budgetOpex: 24_000, actualCost: 49_000, scores: { alignment: 4, value: 3, risk: 3, urgency: 3, effort: 2, cost: 1 }, tags: ["devex"] }),
    ini({ id: 8, title: "AI assistant for support agents", workstreamId: 1, status: "proposed", owner: "Lena Fischer", startDate: T(100), endDate: T(250), summary: "Suggested replies and knowledge-base search for the support team, grounded in our own documentation.", budgetCapex: 120_000, budgetOpex: 80_000, scores: { alignment: 3, value: 4, risk: 1, urgency: 2, effort: 3, cost: 3 }, rank: 14, bucket: "later", tags: ["ai", "customer"] }),

    ini({ id: 9, title: "Azure landing zone & datacenter exit", workstreamId: 2, status: "in_progress", owner: "Owen Hughes", startDate: T(-150), endDate: T(120), summary: "Migrate 140 workloads out of the co-located datacenter before the lease ends.", description: "Landing zone built with policy-as-code. Migration runs in five waves with Harbor MSP as the migration factory. Lease exit date is fixed.", budgetCapex: 900_000, budgetOpex: 300_000, actualCost: 590_000, scores: { alignment: 5, value: 5, risk: 4, urgency: 5, effort: 5, cost: 5 }, rank: 1, bucket: "now", tags: ["cloud", "cost"] }),
    ini({ id: 10, title: "SOC 2 Type II readiness", workstreamId: 2, status: "in_progress", owner: "Sofia Marin", startDate: T(-100), endDate: T(80), summary: "Implement and evidence the remaining controls ahead of the audit observation window.", budgetCapex: 60_000, budgetOpex: 320_000, actualCost: 170_000, scores: { alignment: 5, value: 4, risk: 5, urgency: 5, effort: 3, cost: 3 }, rank: 2, bucket: "now", tags: ["security", "compliance"] }),
    ini({ id: 11, title: "Zero-trust access (replace VPN)", workstreamId: 2, status: "in_progress", owner: "Sofia Marin", startDate: T(-30), endDate: T(90), progress: 22, summary: "Identity-aware access to internal apps; retire the legacy VPN concentrators.", budgetCapex: 45_000, budgetOpex: 85_000, actualCost: 31_000, scores: { alignment: 4, value: 3, risk: 5, urgency: 3, effort: 2, cost: 2 }, rank: 5, bucket: "now", tags: ["security"] }),
    ini({ id: 12, title: "Endpoint refresh & Intune rollout", workstreamId: 2, status: "in_progress", owner: "Hannah Brooks", startDate: T(-80), endDate: T(40), progress: 61, summary: "Replace 420 laptops over four years old and enrol every device in Intune with Autopilot.", budgetCapex: 520_000, budgetOpex: 30_000, actualCost: 335_000, scores: { alignment: 3, value: 3, risk: 3, urgency: 3, effort: 3, cost: 4 }, rank: 6, bucket: "now", tags: ["workplace"] }),
    ini({ id: 13, title: "Backup & disaster recovery overhaul", workstreamId: 2, status: "planned", owner: "Ravi Shah", startDate: T(20), endDate: T(140), summary: "Immutable backups, a tested 4-hour RTO for tier-1 systems, and quarterly DR drills.", budgetCapex: 110_000, budgetOpex: 70_000, scores: { alignment: 4, value: 3, risk: 5, urgency: 4, effort: 3, cost: 3 }, rank: 7, bucket: "next", tags: ["reliability", "security"] }),
    ini({ id: 14, title: "Service desk platform consolidation", workstreamId: 2, status: "done", owner: "Hannah Brooks", startDate: T(-170), endDate: T(-45), progress: 100, summary: "Three ticketing tools merged into one, with a self-service portal and SLAs.", budgetCapex: 40_000, budgetOpex: 55_000, actualCost: 88_000, scores: { alignment: 3, value: 3, risk: 2, urgency: 2, effort: 2, cost: 2 }, tags: ["workplace", "cost"] }),
    ini({ id: 15, title: "SD-WAN network refresh", workstreamId: 2, status: "planned", owner: "Ben Carter", startDate: T(70), endDate: T(240), summary: "Replace MPLS circuits at 18 sites with SD-WAN; dual links at labs.", budgetCapex: 340_000, budgetOpex: 90_000, scores: { alignment: 3, value: 3, risk: 3, urgency: 2, effort: 4, cost: 4 }, rank: 10, bucket: "next", tags: ["network", "cost"] }),
    ini({ id: 16, title: "SaaS licence rationalisation", workstreamId: 2, status: "in_progress", owner: "Hannah Brooks", startDate: T(-25), endDate: T(70), progress: 30, summary: "Audit 180 SaaS subscriptions, retire duplicates, right-size seats at renewal.", budgetCapex: 0, budgetOpex: 25_000, actualCost: 9_000, scores: { alignment: 5, value: 4, risk: 1, urgency: 4, effort: 1, cost: 1 }, rank: 3, bucket: "now", tags: ["cost"] }),
    ini({ id: 17, title: "Identity governance & access reviews", workstreamId: 2, status: "proposed", owner: "Sofia Marin", startDate: T(150), endDate: T(260), summary: "Automated joiner/mover/leaver and quarterly access certification.", budgetCapex: 70_000, budgetOpex: 60_000, scores: { alignment: 4, value: 2, risk: 4, urgency: 2, effort: 3, cost: 3 }, rank: 15, bucket: "later", tags: ["security"] }),
  ];

  const L = (initiativeId: number, goalId: number, strength: number, rationale: string) => ({ initiativeId, goalId, strength, rationale });
  const initiativeGoals: PortableData["initiativeGoals"] = [
    L(1, 3, 3, "Self-service ordering removes the manual order desk step; new front end ships weekly instead of every 6 weeks."),
    L(1, 2, 1, "Moves the portal off the single-server monolith onto the resilient platform."),
    L(2, 3, 3, "Automated pipelines are the main lever on lead time and deploy frequency."),
    L(2, 2, 2, "Progressive rollout and automatic rollback cut change-related incidents."),
    L(3, 2, 3, "SLOs and tracing directly reduce time to detect and restore."),
    L(3, 3, 1, "Error budgets let teams ship faster when the platform is healthy."),
    L(4, 3, 2, "Replaces paper job sheets, removing a two-day lag before results are logged."),
    L(5, 1, 3, "Switching off the legacy billing system saves $38k/month in hosting and support."),
    L(5, 4, 1, "Removes an unpatched system that fails three SOC 2 controls."),
    L(6, 5, 3, "Delivers the governed data layer and the first 30 self-serve dashboards."),
    L(6, 1, 1, "Replaces two reporting tools and their licences."),
    L(7, 3, 2, "Decoupling deploy from release was a prerequisite for daily deploys."),
    L(8, 3, 1, "Frees agent time; secondary benefit to customer turnaround."),
    L(8, 5, 2, "First production use of our knowledge base as structured data."),
    L(9, 1, 3, "Datacenter exit removes $1.1M/yr in lease, power and hardware refresh."),
    L(9, 2, 2, "Zone-redundant hosting for tier-1 workloads."),
    L(10, 4, 3, "The audit itself; enterprise renewals depend on the report."),
    L(11, 4, 3, "Closes remote-access findings and enforces device posture checks."),
    L(11, 6, 1, "No more VPN client; faster sign-in for staff."),
    L(12, 6, 3, "Every employee on a supported, managed device."),
    L(12, 4, 2, "Device compliance is evidence for 9 SOC 2 controls."),
    L(13, 2, 2, "Tested recovery for tier-1 systems within 4 hours."),
    L(13, 4, 2, "Immutable backups address the ransomware scenario in the risk register."),
    L(14, 6, 3, "One service desk, one portal, measured SLAs."),
    L(14, 1, 1, "Retired two ticketing licences."),
    L(15, 1, 2, "MPLS contracts cost 40% more than equivalent SD-WAN."),
    L(15, 2, 1, "Dual links at lab sites remove single points of failure."),
    L(16, 1, 3, "Target: retire 25 apps and save $400k/yr at renewal."),
    L(17, 4, 2, "Automates evidence for access-review controls."),
  ];

  /* ── Work items (Gantt detail) ── */
  const workItems: PortableData["workItems"] = [];
  const dependencies: PortableData["dependencies"] = [];
  let wid = 1;
  let did = 1;
  const slipBy: Record<number, number> = { 1: -6, 2: -4, 3: -28, 9: -5, 10: -24, 5: 0 };
  /* ── Shared facilities (labs, pilot sites) that some phases of work need ── */
  const facilities: PortableData["facilities"] = [
    { id: 1, name: "Integration lab", capacity: 1, active: true, sortOrder: 0 },
    { id: 2, name: "Pilot site", capacity: 2, active: true, sortOrder: 1 },
  ];
  const facilityBlackouts: PortableData["facilityBlackouts"] = [
    { id: 1, facilityId: null, name: "Change freeze", startDate: T(58), endDate: T(66) },
    { id: 2, facilityId: 1, name: "Lab hardware upgrade", startDate: T(110), endDate: T(120) },
  ];

  const task = (
    initiativeId: number,
    title: string,
    s: number,
    e: number,
    o: { res?: number; kind?: "task" | "milestone"; parent?: number; late?: number; after?: number[]; phase?: string; fac?: number } = {},
  ) => {
    const start = T(s);
    const end = T(e);
    const dur = Math.max(1, diffDays(end, start) + 1);
    const elapsed = diffDays(today, start) + 1;
    let progress: number;
    if (e < 0) progress = o.late ?? 100;
    else if (s > 0) progress = 0;
    else progress = Math.max(0, Math.min(100, Math.round((elapsed / dur) * 100 + (slipBy[initiativeId] ?? 0))));
    if (o.kind === "milestone") progress = e < 0 ? 100 : 0;
    const id = wid++;
    workItems.push({
      id, initiativeId, parentId: o.parent ?? null, title, kind: o.kind ?? "task", startDate: start, endDate: end, progress,
      resourceId: o.res ?? null, sortOrder: id, phase: o.phase ?? "build", facilityId: o.fac ?? null,
    });
    (o.after ?? []).forEach((from) => dependencies.push({ id: did++, fromId: from, toId: id, type: "FS", lagDays: 0 }));
    return id;
  };

  // Customer portal v2
  const p1 = task(1, "Discovery & service design", -120, -92, { res: 8 });
  const p2 = task(1, "API layer & auth", -91, -40, { res: 2, after: [p1] });
  const p3 = task(1, "Front-end build", -60, 25, { res: 3, after: [p1] });
  const p3a = task(1, "Ordering & checkout", -60, -5, { res: 3, parent: p3 });
  task(1, "Results history & downloads", -4, 25, { res: 3, parent: p3, after: [p3a] });
  const p4 = task(1, "Payments integration", -20, 20, { res: 2, after: [p2] });
  const pi = task(1, "Integration testing", 26, 38, { res: 7, after: [p3, p4], phase: "testing", fac: 1 });
  const p5 = task(1, "UAT with pilot customers", 39, 52, { res: 7, after: [pi], phase: "testing", fac: 2 });
  const pt = task(1, "Train order desk & support", 53, 60, { res: 7, after: [p5], phase: "training", fac: 2 });
  task(1, "Public launch", 62, 62, { kind: "milestone", after: [pt] });

  // CI/CD
  const c1 = task(2, "Pipeline templates & runners", -95, -55, { res: 1 });
  const c2 = task(2, "Migrate 40 services", -54, 10, { res: 6, after: [c1] });
  task(2, "Security scanning gates", -30, 5, { res: 10 });
  task(2, "Progressive rollout & auto-rollback", 11, 30, { res: 6, after: [c2] });

  // Observability
  const o1 = task(3, "OpenTelemetry collectors", -60, -20, { res: 6, late: 85 });
  const o2 = task(3, "Define SLOs for top 12 journeys", -30, 20, { res: 1, after: [] });
  task(3, "Tracing in portal & APIs", -19, 40, { res: 6, after: [o1] });
  task(3, "Error-budget alerting & on-call", 41, 75, { res: 6, after: [o2] });
  task(3, "Load-test tracing overhead", 30, 36, { res: 6, phase: "testing", fac: 1 }); // clashes with the portal's lab slot

  // Azure landing zone & DC exit
  const a1 = task(9, "Landing zone & policy-as-code", -150, -110, { res: 9 });
  const a2 = task(9, "Wave 1: non-production", -109, -70, { res: 14, after: [a1] });
  const a3 = task(9, "Wave 2: internal apps", -69, -25, { res: 14, after: [a2] });
  const a4 = task(9, "Wave 3: lab systems", -24, 12, { res: 14, after: [a3] });
  const a4v = task(9, "Validate migrated lab systems", 13, 24, { res: 14, after: [a4], phase: "testing", fac: 1 });
  const a5 = task(9, "Wave 4: tier-1 & databases", 31, 95, { res: 13, after: [a4v] });
  const a6 = task(9, "Decommission & hand back cage", 96, 118, { res: 13, after: [a5] });
  task(9, "Datacenter lease exit", 120, 120, { kind: "milestone", after: [a6] });

  // SOC 2
  const s1 = task(10, "Gap assessment", -100, -80, { res: 10 });
  const s2 = task(10, "Policies & risk register", -79, -40, { res: 10, after: [s1] });
  task(10, "Technical controls (logging, MFA, encryption)", -60, 30, { res: 9, after: [s1] });
  const s4 = task(10, "Evidence collection automation", -20, 50, { res: 10, after: [s2] });
  task(10, "Readiness review with auditor", 55, 70, { res: 10, after: [s4] });
  task(10, "Observation window opens", 80, 80, { kind: "milestone" });

  // Legacy billing (late)
  const b1 = task(5, "Migrate customer accounts", -200, -120, { res: 2 });
  const b2 = task(5, "Parallel invoice runs", -119, -40, { res: 2, after: [b1] });
  task(5, "Final reconciliation & switch-off", -39, -12, { res: 2, after: [b2], late: 45 });

  /* ── Milestones ── */
  const milestones: PortableData["milestones"] = [
    { id: 1, title: "Quarterly board meeting", date: T(35), kind: "board", workstreamId: null, initiativeId: null, boardCritical: false, achievedDate: null },
    { id: 2, title: "Customer portal v2 public launch", date: T(62), kind: "go_live", workstreamId: 1, initiativeId: 1, boardCritical: true, achievedDate: null },
    { id: 3, title: "SOC 2 observation window opens", date: T(80), kind: "external", workstreamId: 2, initiativeId: 10, boardCritical: true, achievedDate: null },
    { id: 4, title: "Datacenter lease exit", date: T(120), kind: "go_live", workstreamId: 2, initiativeId: 9, boardCritical: true, achievedDate: null },
    { id: 5, title: "Legacy billing switched off", date: T(-12), kind: "release", workstreamId: 1, initiativeId: 5, boardCritical: false, achievedDate: null },
    { id: 6, title: "CI/CD live for pilot teams", date: T(-35), kind: "release", workstreamId: 1, initiativeId: 2, boardCritical: false, achievedDate: T(-31) },
    { id: 7, title: "Service desk cutover", date: T(-45), kind: "go_live", workstreamId: 2, initiativeId: 14, boardCritical: false, achievedDate: T(-48) },
    { id: 8, title: "Wave 2 migration complete", date: T(-25), kind: "release", workstreamId: 2, initiativeId: 9, boardCritical: false, achievedDate: T(-28) },
    { id: 9, title: "Endpoint refresh complete", date: T(40), kind: "release", workstreamId: 2, initiativeId: 12, boardCritical: false, achievedDate: null },
    { id: 10, title: "Mobile app beta", date: T(150), kind: "release", workstreamId: 1, initiativeId: 4, boardCritical: false, achievedDate: null },
  ];

  /* ── Allocations ── */
  const A = (resourceId: number, initiativeId: number, s: number, e: number, percent: number) => ({ resourceId, initiativeId, startDate: T(s), endDate: T(e), percent });
  const allocations: PortableData["allocations"] = [
    A(3, 1, -120, 62, 80), A(2, 1, -91, 20, 50), A(8, 1, -120, -92, 100), A(7, 1, 0, 50, 60),
    A(1, 2, -95, 30, 50), A(6, 2, -54, 30, 60), A(10, 2, -30, 5, 20),
    A(6, 3, -60, 75, 60), A(1, 3, -30, 20, 30),
    A(4, 4, 30, 210, 100), A(3, 4, 30, 90, 30), A(7, 4, 120, 210, 40),
    A(2, 5, -200, -12, 50), A(2, 5, -11, 30, 40),
    A(5, 6, -45, 150, 90), A(1, 6, -45, 0, 20),
    A(9, 9, -150, 120, 70), A(14, 9, -109, 95, 100), A(13, 9, 31, 118, 60), A(11, 9, -24, 30, 30),
    A(10, 10, -100, 80, 70), A(9, 10, -60, 30, 25),
    A(10, 11, -30, 90, 30), A(11, 11, -30, 90, 40),
    A(15, 12, -80, 40, 100), A(12, 12, -80, 40, 30),
    A(13, 13, 20, 140, 50), A(11, 15, 70, 240, 70), A(12, 16, -25, 70, 40),
  ].map((a, i) => ({ id: i + 1, ...a }));

  /* ── Ideas & brainstorming ── */
  const ideas: PortableData["ideas"] = [
    { id: 1, title: "Customer status page with live incident updates", description: "Public status page fed by our SLOs so customers stop calling the support line during incidents.", source: "customer", category: "Reliability", status: "reviewing", workstreamId: 1, goalId: 2, scores: { alignment: 4, value: 3, risk: 2, urgency: 3, effort: 1, cost: 1 }, submittedBy: "support lead", promotedInitiativeId: null, createdAt: T(-40) + "T09:00:00Z" },
    { id: 2, title: "FinOps dashboard per team", description: "Show each team its cloud spend weekly with anomalies flagged.", source: "team", category: "Cost", status: "new", workstreamId: 2, goalId: 1, scores: { alignment: 5, value: 4, risk: 1, urgency: 3, effort: 2, cost: 1 }, submittedBy: "owen hughes", promotedInitiativeId: null, createdAt: T(-20) + "T09:00:00Z" },
    { id: 3, title: "Passwordless sign-in for staff", description: "Passkeys + device-bound credentials; kills most phishing risk.", source: "team", category: "Security", status: "new", workstreamId: 2, goalId: 4, scores: { alignment: 4, value: 2, risk: 5, urgency: 2, effort: 2, cost: 2 }, submittedBy: "sofia marin", promotedInitiativeId: null, createdAt: T(-18) + "T09:00:00Z" },
    { id: 4, title: "Results API for enterprise customers", description: "Customers want to pull results into their own maintenance systems instead of downloading PDFs.", source: "business", category: "Product", status: "reviewing", workstreamId: 1, goalId: 3, scores: { alignment: 4, value: 5, risk: 1, urgency: 4, effort: 3, cost: 2 }, submittedBy: "head of sales", promotedInitiativeId: null, createdAt: T(-55) + "T09:00:00Z" },
    { id: 5, title: "Replace desk phones with Teams calling", description: "", source: "team", category: "Workplace", status: "parked", workstreamId: 2, goalId: 6, scores: {}, submittedBy: "hannah brooks", promotedInitiativeId: null, createdAt: T(-90) + "T09:00:00Z" },
    { id: 6, title: "AI assistant for support agents", description: "Suggested replies grounded in the knowledge base.", source: "board", category: "Product", status: "promoted", workstreamId: 1, goalId: 3, scores: { alignment: 3, value: 4, risk: 1, urgency: 2, effort: 3, cost: 3 }, submittedBy: "ceo", promotedInitiativeId: 8, createdAt: T(-120) + "T09:00:00Z" },
    { id: 7, title: "Chaos testing game days", description: "Quarterly failure-injection exercises on the platform.", source: "team", category: "Reliability", status: "new", workstreamId: 1, goalId: 2, scores: {}, submittedBy: "daniel kim", promotedInitiativeId: null, createdAt: T(-8) + "T09:00:00Z" },
    { id: 8, title: "Vendor-managed print fleet", description: "Move 60 printers to a per-page contract.", source: "vendor", category: "Cost", status: "rejected", workstreamId: 2, goalId: 1, scores: { alignment: 2, value: 1, risk: 1, urgency: 1, effort: 1, cost: 2 }, submittedBy: "hannah brooks", promotedInitiativeId: null, createdAt: T(-140) + "T09:00:00Z" },
  ];
  const ideaVotes: PortableData["ideaVotes"] = [
    [1, "a"], [1, "b"], [1, "c"], [1, "d"], [2, "a"], [2, "b"], [2, "c"], [2, "d"], [2, "e"], [3, "a"], [3, "b"], [4, "a"], [4, "b"], [4, "c"], [4, "d"], [4, "e"], [4, "f"], [7, "a"],
  ].map(([ideaId, u]) => ({ ideaId: ideaId as number, userEmail: `${u}@sample.local` }));

  const brainstormSessions: PortableData["brainstormSessions"] = [
    { id: 1, title: "Next year: infrastructure & IT", prompt: "What would most reduce cost or risk in infrastructure and IT next year?", createdBy: null, createdAt: T(-14) + "T14:00:00Z" },
  ];
  const N = (id: number, text: string, cluster: string, x: number, y: number, votes: number, color = "paper") => ({ id, sessionId: 1, text, color, x, y, cluster, votes, author: null, ideaId: null });
  const brainstormNotes: PortableData["brainstormNotes"] = [
    N(1, "Reserved instances for steady-state workloads after migration", "Cost", 60, 90, 4, "amber"),
    N(2, "Kill the second data warehouse", "Cost", 260, 110, 3, "amber"),
    N(3, "FinOps showback per team", "Cost", 120, 230, 5, "amber"),
    N(4, "Immutable backups — ransomware is our #1 risk", "Risk", 520, 80, 6, "rose"),
    N(5, "DR test we actually run, not a document", "Risk", 720, 120, 4, "rose"),
    N(6, "Passkeys for everyone", "Risk", 600, 240, 2, "rose"),
    N(7, "Self-service laptop swaps (lockers)", "Employee experience", 980, 90, 3, "sage"),
    N(8, "One login for every app", "Employee experience", 1080, 220, 2, "sage"),
    N(9, "Chat-based IT help", "Employee experience", 930, 260, 1, "sage"),
    N(10, "Who owns the lab network?", "Open questions", 300, 420, 0),
    N(11, "Do we need a second cloud region?", "Open questions", 520, 440, 1),
  ];

  /* ── Status reports ── */
  const SR = (id: number, initiativeId: number, d: number, health: string, summary: string, accomplishments: string, nextSteps: string, blockers: string | null = null) => ({
    id, initiativeId, date: T(d), health, summary, accomplishments, nextSteps, blockers, author: null,
  });
  const statusReports: PortableData["statusReports"] = [
    SR(1, 1, -21, "on_track", "Ordering flow feature-complete; payments integration started.", "Checkout and order history merged; accessibility audit passed.", "Finish payments sandbox testing; recruit 12 pilot customers."),
    SR(2, 1, -7, "on_track", "Payments in test; results history build underway.", "Payment provider sandbox green; 9 of 12 pilot customers confirmed.", "Results downloads; performance testing."),
    SR(3, 3, -7, "at_risk", "Tracing slipped ~3 weeks. Collector rollout stalled on legacy hosts.", "SLOs drafted for 8 of 12 journeys.", "Decide whether to skip legacy hosts that move in wave 4 anyway.", "SRE capacity split with CI/CD migration."),
    SR(4, 5, -5, "off_track", "Switch-off missed. Reconciliation found 312 accounts with mismatched balances.", "Root cause found: rounding in the 2014 tariff table.", "Fix, re-run reconciliation, new switch-off date in 4 weeks.", "Finance sign-off needed on write-off threshold."),
    SR(5, 9, -10, "on_track", "Wave 3 under way; 92 of 140 workloads migrated.", "Wave 2 complete 3 days early.", "Wave 4 runbooks; database cutover rehearsal."),
    SR(6, 10, -6, "at_risk", "Evidence automation behind; auditor fieldwork date fixed.", "Policies approved by the exec team.", "Add contractor to evidence collection for 6 weeks.", "Logging retention change needs budget approval."),
  ];

  /* ── Risks ── */
  const risks: PortableData["risks"] = [
    { id: 1, initiativeId: 9, title: "Tier-1 database cutover exceeds maintenance window", likelihood: 3, impact: 5, mitigation: "Two full rehearsals; log shipping to shrink final sync.", owner: "Owen Hughes", status: "mitigating" },
    { id: 2, initiativeId: 10, title: "Evidence gaps found during the observation window", likelihood: 3, impact: 4, mitigation: "Readiness review with the auditor 4 weeks before the window opens.", owner: "Sofia Marin", status: "open" },
    { id: 3, initiativeId: 3, title: "SRE capacity over-committed across CI/CD and observability", likelihood: 4, impact: 3, mitigation: "Shift Daniel off CI/CD once rollout work begins; MSP covers on-call.", owner: "Priya Nair", status: "open" },
    { id: 4, initiativeId: 5, title: "Billing write-offs need finance approval", likelihood: 4, impact: 3, mitigation: "Threshold proposal to CFO this week.", owner: "Marcus Webb", status: "open" },
    { id: 5, initiativeId: 1, title: "Payment provider certification takes longer than planned", likelihood: 2, impact: 4, mitigation: "Started certification paperwork in parallel with the build.", owner: "Marcus Webb", status: "mitigating" },
    { id: 6, initiativeId: 12, title: "Laptop supply delays", likelihood: 2, impact: 2, mitigation: "Second supplier approved.", owner: "Hannah Brooks", status: "closed" },
  ];

  /* ── Baseline: board-approved plan ── */
  const baselineData = {
    initiatives: Object.fromEntries(
      initiatives.map((i) => [String(i.id), { start: i.startDate, end: i.id === 5 ? T(-40) : i.id === 3 ? T(60) : i.endDate }]),
    ),
    workItems: Object.fromEntries(
      workItems.map((w) => [String(w.id), { start: w.initiativeId === 3 ? addDays(w.startDate, -10) : w.startDate, end: w.initiativeId === 3 || w.initiativeId === 5 ? addDays(w.endDate, -14) : w.endDate }]),
    ),
  };
  const baselines: PortableData["baselines"] = [
    { id: 1, name: "Board-approved plan", data: baselineData, createdBy: null, createdAt: T(-90) + "T10:00:00Z" },
  ];

  return {
    settings: { ...DEFAULT_SETTINGS, orgName: "Technology", defaultScorecardId: 1 },
    workstreams, scorecards, goals, keyResults, krCheckins, resources, initiatives, initiativeGoals, workItems, dependencies,
    milestones, baselines, allocations, ideas, ideaVotes, brainstormSessions, brainstormNotes, statusReports, risks,
    facilities, facilityBlackouts,
    comments: [
      { id: 1, entityType: "initiative", entityId: 5, body: "Can we get a decision on the write-off threshold before the board pack goes out?", author: "cfo@sample.local", createdAt: T(-3) + "T16:20:00Z" },
      { id: 2, entityType: "initiative", entityId: 9, body: "Wave 3 looks good. Keep the database rehearsal on the critical path.", author: "vp@sample.local", createdAt: T(-9) + "T11:05:00Z" },
    ],
  };
}
