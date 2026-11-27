import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
const optDate = isoDate.nullable().optional();
const optText = z.string().max(20_000).nullable().optional();
const id = z.number().int().positive();
const optId = id.nullable().optional();
const pct = z.number().int().min(0).max(100);
const health = z.enum(["on_track", "at_risk", "off_track"]);

export const schemas = {
  workstreams: z.object({
    name: z.string().min(1).max(120),
    description: optText,
    color: z.string().max(20).optional(),
    sortOrder: z.number().int().optional(),
  }),
  goals: z.object({
    title: z.string().min(1).max(300),
    description: optText,
    parentId: optId,
    owner: optText,
    startDate: optDate,
    endDate: optDate,
    weight: z.number().int().min(1).max(5).optional(),
    status: z.enum(["active", "achieved", "dropped"]).optional(),
    color: z.string().max(20).nullable().optional(),
    sortOrder: z.number().int().optional(),
  }),
  keyResults: z.object({
    goalId: id,
    title: z.string().min(1).max(300),
    unit: optText,
    baseline: z.number().optional(),
    target: z.number().optional(),
    current: z.number().optional(),
    dueDate: optDate,
    sortOrder: z.number().int().optional(),
  }),
  krCheckins: z.object({
    keyResultId: id,
    date: isoDate,
    value: z.number(),
    note: optText,
  }),
  initiatives: z.object({
    title: z.string().min(1).max(300),
    summary: optText,
    description: optText,
    workstreamId: optId,
    owner: optText,
    status: z.enum(["proposed", "planned", "in_progress", "on_hold", "done", "cancelled"]).optional(),
    startDate: optDate,
    endDate: optDate,
    progress: pct.optional(),
    healthOverride: health.nullable().optional(),
    healthReason: optText,
    budgetCapex: z.number().min(0).optional(),
    budgetOpex: z.number().min(0).optional(),
    actualCost: z.number().min(0).optional(),
    scores: z.record(z.string(), z.number()).optional(),
    rank: z.number().int().nullable().optional(),
    bucket: z.enum(["now", "next", "later"]).nullable().optional(),
    tags: z.array(z.string().max(60)).max(30).optional(),
    boardVisible: z.boolean().optional(),
  }),
  initiativeGoals: z.object({
    initiativeId: id,
    goalId: id,
    strength: z.number().int().min(1).max(3).optional(),
    rationale: optText,
  }),
  workItems: z.object({
    initiativeId: id,
    parentId: optId,
    title: z.string().min(1).max(300),
    kind: z.enum(["task", "milestone"]).optional(),
    startDate: isoDate,
    endDate: isoDate,
    progress: pct.optional(),
    resourceId: optId,
    sortOrder: z.number().int().optional(),
    phase: z.string().min(1).max(40).optional(),
    facilityId: optId,
  }),
  facilities: z.object({
    name: z.string().min(1).max(200),
    capacity: z.number().int().min(1).max(999).optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
  facilityBlackouts: z.object({
    facilityId: optId,
    name: z.string().min(1).max(200),
    startDate: isoDate,
    endDate: isoDate,
  }),
  dependencies: z.object({
    fromId: id,
    toId: id,
    type: z.enum(["FS", "SS", "FF", "SF"]).optional(),
    lagDays: z.number().int().min(-365).max(365).optional(),
  }),
  milestones: z.object({
    title: z.string().min(1).max(300),
    date: isoDate,
    kind: z.enum(["release", "go_live", "board", "external"]).optional(),
    workstreamId: optId,
    initiativeId: optId,
    boardCritical: z.boolean().optional(),
    achievedDate: optDate,
  }),
  resources: z.object({
    name: z.string().min(1).max(200),
    role: optText,
    team: optText,
    kind: z.enum(["employee", "contractor", "vendor", "team"]).optional(),
    capacityHours: z.number().min(0).max(2000).optional(),
    costRate: z.number().min(0).optional(),
    skills: z.array(z.string().max(60)).max(40).optional(),
    active: z.boolean().optional(),
  }),
  allocations: z.object({
    resourceId: id,
    initiativeId: id,
    startDate: isoDate,
    endDate: isoDate,
    percent: z.number().int().min(1).max(200),
  }),
  ideas: z.object({
    title: z.string().min(1).max(300),
    description: optText,
    source: z.enum(["team", "business", "vendor", "board", "customer"]).optional(),
    category: optText,
    status: z.enum(["new", "reviewing", "promoted", "parked", "rejected"]).optional(),
    workstreamId: optId,
    goalId: optId,
    scores: z.record(z.string(), z.number()).optional(),
    promotedInitiativeId: optId,
  }),
  brainstormSessions: z.object({
    title: z.string().min(1).max(200),
    prompt: optText,
  }),
  brainstormNotes: z.object({
    sessionId: id,
    text: z.string().min(1).max(2000),
    color: z.string().max(20).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    cluster: optText,
    votes: z.number().int().min(0).optional(),
    ideaId: optId,
  }),
  scorecards: z.object({
    name: z.string().min(1).max(120),
    kind: z.enum(["weighted", "rice", "wsjf"]).optional(),
    criteria: z
      .array(
        z.object({
          key: z.string().min(1).max(40),
          label: z.string().min(1).max(120),
          weight: z.number().min(0).max(100),
          direction: z.enum(["benefit", "cost"]),
          max: z.number().positive(),
          hint: z.string().max(300).optional(),
        }),
      )
      .min(1),
    isDefault: z.boolean().optional(),
  }),
  statusReports: z.object({
    initiativeId: id,
    date: isoDate,
    health,
    summary: z.string().min(1).max(5000),
    accomplishments: optText,
    nextSteps: optText,
    blockers: optText,
  }),
  risks: z.object({
    initiativeId: optId,
    title: z.string().min(1).max(300),
    likelihood: z.number().int().min(1).max(5).optional(),
    impact: z.number().int().min(1).max(5).optional(),
    mitigation: optText,
    owner: optText,
    status: z.enum(["open", "mitigating", "closed"]).optional(),
  }),
  comments: z.object({
    entityType: z.string().min(1).max(40),
    entityId: id,
    body: z.string().min(1).max(10_000),
  }),
  users: z.object({
    name: optText,
    role: z.enum(["admin", "editor", "viewer"]).optional(),
  }),
} as const;

export type EntityName = keyof typeof schemas;
export type CreateInput<E extends EntityName> = z.infer<(typeof schemas)[E]>;

export const settingsSchema = z.object({
  orgName: z.string().min(1).max(120),
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  thresholds: z.object({
    atRiskBelow: z.number().min(-100).max(0),
    offTrackBelow: z.number().min(-100).max(0),
    planOffShare: z.number().min(0).max(1),
    planRiskShare: z.number().min(0).max(1),
  }),
  defaultScorecardId: z.number().int().nullable(),
  currency: z.string().min(3).max(3),
  phases: z
    .array(
      z.object({
        key: z.string().min(1).max(40).regex(/^[a-z0-9_-]+$/, "Use lowercase letters, numbers, - or _"),
        label: z.string().min(1).max(60),
        color: z.string().max(20),
        kind: z.enum(["build", "facility"]),
      }),
    )
    .min(1)
    .max(20)
    .refine((ps) => new Set(ps.map((p) => p.key)).size === ps.length, "Phase keys must be unique")
    .refine((ps) => ps.some((p) => p.kind === "build"), "Keep at least one build phase"),
  buildCompleteLabel: z.string().min(1).max(60),
  facilityLabel: z.object({ singular: z.string().min(1).max(40), plural: z.string().min(1).max(40) }),
});

export const batchSchema = z.object({
  ops: z
    .array(
      z.object({
        entity: z.string(),
        id: z.number().int(),
        patch: z.record(z.string(), z.unknown()),
      }),
    )
    .max(500),
});
