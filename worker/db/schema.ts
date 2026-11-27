import { pgTable, integer, text, date, doublePrecision, boolean, jsonb, timestamp, primaryKey, index } from "drizzle-orm/pg-core";

const id = () => integer("id").primaryKey().generatedByDefaultAsIdentity();
const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull();
const day = (name: string) => date(name, { mode: "string" });
const ts = (name: string) => timestamp(name, { withTimezone: true });

/* ───────────────────────── Sign-in and workspaces (Better Auth) ─────────────────────────
   Column layout follows Better Auth's core schema plus its organization plugin.
   An "organization" is what the app calls a workspace. */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: ts("created_at").notNull().defaultNow(),
  metadata: text("metadata"),
});

export const member = pgTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("editor"), // owner | admin | editor | viewer
    createdAt: ts("created_at").notNull().defaultNow(),
    /** Set by the app (not Better Auth) when the member uses the workspace. */
    lastSeenAt: ts("last_seen_at"),
  },
  (t) => [index("member_org_idx").on(t.organizationId), index("member_user_idx").on(t.userId)],
);

export const invitation = pgTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").notNull().default("pending"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("invitation_org_idx").on(t.organizationId), index("invitation_email_idx").on(t.email)],
);

/** Every planning row belongs to exactly one workspace. */
const workspaceId = () =>
  text("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

/** Per-workspace settings (fiscal year, thresholds, phases, labels...). */
export const workspaceSettings = pgTable("workspace_settings", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  value: jsonb("value").notNull(),
});

export const workstreams = pgTable(
  "workstreams",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color").notNull().default("#5B6B7A"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("workstreams_ws_idx").on(t.workspaceId)],
);

export const goals = pgTable(
  "goals",
  {
    id: id(),
    workspaceId: workspaceId(),
    title: text("title").notNull(),
    description: text("description"),
    parentId: integer("parent_id"),
    owner: text("owner"),
    startDate: day("start_date"),
    endDate: day("end_date"),
    weight: integer("weight").notNull().default(3), // 1..5 strategic importance
    status: text("status").notNull().default("active"), // active | achieved | dropped
    color: text("color"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("goals_ws_idx").on(t.workspaceId)],
);

export const keyResults = pgTable(
  "key_results",
  {
    id: id(),
    workspaceId: workspaceId(),
    goalId: integer("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    unit: text("unit"),
    baseline: doublePrecision("baseline").notNull().default(0),
    target: doublePrecision("target").notNull().default(100),
    current: doublePrecision("current").notNull().default(0),
    dueDate: day("due_date"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("key_results_ws_idx").on(t.workspaceId), index("kr_goal_idx").on(t.goalId)],
);

export const krCheckins = pgTable(
  "kr_checkins",
  {
    id: id(),
    workspaceId: workspaceId(),
    keyResultId: integer("key_result_id")
      .notNull()
      .references(() => keyResults.id, { onDelete: "cascade" }),
    date: day("date").notNull(),
    value: doublePrecision("value").notNull(),
    note: text("note"),
    author: text("author"),
  },
  (t) => [index("kr_checkins_ws_idx").on(t.workspaceId)],
);

export const initiatives = pgTable(
  "initiatives",
  {
    id: id(),
    workspaceId: workspaceId(),
    title: text("title").notNull(),
    summary: text("summary"),
    description: text("description"),
    workstreamId: integer("workstream_id").references(() => workstreams.id, {
      onDelete: "set null",
    }),
    owner: text("owner"),
    status: text("status").notNull().default("planned"), // proposed | planned | in_progress | on_hold | done | cancelled
    startDate: day("start_date"),
    endDate: day("end_date"),
    progress: integer("progress").notNull().default(0),
    healthOverride: text("health_override"), // on_track | at_risk | off_track | null
    healthReason: text("health_reason"),
    budgetCapex: doublePrecision("budget_capex").notNull().default(0),
    budgetOpex: doublePrecision("budget_opex").notNull().default(0),
    actualCost: doublePrecision("actual_cost").notNull().default(0),
    scores: jsonb("scores").$type<Record<string, number>>().notNull().default({}),
    rank: integer("rank"),
    bucket: text("bucket"), // now | next | later
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    boardVisible: boolean("board_visible").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("initiatives_ws_idx").on(t.workspaceId)],
);

export const initiativeGoals = pgTable(
  "initiative_goals",
  {
    workspaceId: workspaceId(),
    initiativeId: integer("initiative_id")
      .notNull()
      .references(() => initiatives.id, { onDelete: "cascade" }),
    goalId: integer("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    strength: integer("strength").notNull().default(2), // 1 supporting, 2 significant, 3 primary
    rationale: text("rationale"),
  },
  (t) => [index("initiative_goals_ws_idx").on(t.workspaceId), primaryKey({ columns: [t.initiativeId, t.goalId] })],
);

export const resources = pgTable(
  "resources",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    role: text("role"),
    team: text("team"),
    kind: text("kind").notNull().default("employee"), // employee | contractor | vendor | team
    capacityHours: doublePrecision("capacity_hours").notNull().default(40), // per week
    costRate: doublePrecision("cost_rate").notNull().default(0), // per hour
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    active: boolean("active").notNull().default(true),
  },
  (t) => [index("resources_ws_idx").on(t.workspaceId)],
);

/**
 * Shared places or environments that some phases of work need (labs, test environments,
 * sites, production lines...). What they are called is configured in settings.
 */
export const facilities = pgTable(
  "facilities",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    capacity: integer("capacity").notNull().default(1), // activities it can host at the same time
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("facilities_ws_idx").on(t.workspaceId)],
);

/** Periods when a facility (or every facility, when facilityId is null) can't be booked. */
export const facilityBlackouts = pgTable(
  "facility_blackouts",
  {
    id: id(),
    workspaceId: workspaceId(),
    facilityId: integer("facility_id").references(() => facilities.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
  },
  (t) => [index("facility_blackouts_ws_idx").on(t.workspaceId)],
);

export const workItems = pgTable(
  "work_items",
  {
    id: id(),
    workspaceId: workspaceId(),
    initiativeId: integer("initiative_id")
      .notNull()
      .references(() => initiatives.id, { onDelete: "cascade" }),
    parentId: integer("parent_id"),
    title: text("title").notNull(),
    kind: text("kind").notNull().default("task"), // task | milestone
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
    progress: integer("progress").notNull().default(0),
    resourceId: integer("resource_id").references(() => resources.id, {
      onDelete: "set null",
    }),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Key of a phase type in settings.phases; unknown keys are treated as build work. */
    phase: text("phase").notNull().default("build"),
    facilityId: integer("facility_id").references(() => facilities.id, {
      onDelete: "set null",
    }),
  },
  (t) => [index("work_items_ws_idx").on(t.workspaceId), index("wi_initiative_idx").on(t.initiativeId)],
);

export const dependencies = pgTable(
  "dependencies",
  {
    id: id(),
    workspaceId: workspaceId(),
    fromId: integer("from_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    toId: integer("to_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("FS"), // FS | SS | FF | SF
    lagDays: integer("lag_days").notNull().default(0),
  },
  (t) => [index("dependencies_ws_idx").on(t.workspaceId)],
);

export const milestones = pgTable(
  "milestones",
  {
    id: id(),
    workspaceId: workspaceId(),
    title: text("title").notNull(),
    date: day("date").notNull(),
    kind: text("kind").notNull().default("release"), // release | go_live | board | external
    workstreamId: integer("workstream_id").references(() => workstreams.id, {
      onDelete: "set null",
    }),
    initiativeId: integer("initiative_id").references(() => initiatives.id, {
      onDelete: "set null",
    }),
    boardCritical: boolean("board_critical").notNull().default(false),
    achievedDate: day("achieved_date"),
  },
  (t) => [index("milestones_ws_idx").on(t.workspaceId)],
);

export const baselines = pgTable(
  "baselines",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    data: jsonb("data")
      .$type<{
        initiatives: Record<string, { start: string | null; end: string | null }>;
        workItems: Record<string, { start: string; end: string }>;
      }>()
      .notNull(),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("baselines_ws_idx").on(t.workspaceId)],
);

export const allocations = pgTable(
  "allocations",
  {
    id: id(),
    workspaceId: workspaceId(),
    resourceId: integer("resource_id")
      .notNull()
      .references(() => resources.id, { onDelete: "cascade" }),
    initiativeId: integer("initiative_id")
      .notNull()
      .references(() => initiatives.id, { onDelete: "cascade" }),
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
    percent: integer("percent").notNull().default(50),
  },
  (t) => [index("allocations_ws_idx").on(t.workspaceId)],
);

export const ideas = pgTable(
  "ideas",
  {
    id: id(),
    workspaceId: workspaceId(),
    title: text("title").notNull(),
    description: text("description"),
    source: text("source").notNull().default("team"), // team | business | vendor | board | customer
    category: text("category"),
    status: text("status").notNull().default("new"), // new | reviewing | promoted | parked | rejected
    workstreamId: integer("workstream_id").references(() => workstreams.id, {
      onDelete: "set null",
    }),
    goalId: integer("goal_id").references(() => goals.id, {
      onDelete: "set null",
    }),
    scores: jsonb("scores").$type<Record<string, number>>().notNull().default({}),
    submittedBy: text("submitted_by"),
    promotedInitiativeId: integer("promoted_initiative_id").references(() => initiatives.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("ideas_ws_idx").on(t.workspaceId)],
);

export const ideaVotes = pgTable(
  "idea_votes",
  {
    workspaceId: workspaceId(),
    ideaId: integer("idea_id")
      .notNull()
      .references(() => ideas.id, { onDelete: "cascade" }),
    userEmail: text("user_email").notNull(),
  },
  (t) => [index("idea_votes_ws_idx").on(t.workspaceId), primaryKey({ columns: [t.ideaId, t.userEmail] })],
);

export const brainstormSessions = pgTable(
  "brainstorm_sessions",
  {
    id: id(),
    workspaceId: workspaceId(),
    title: text("title").notNull(),
    prompt: text("prompt"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("brainstorm_sessions_ws_idx").on(t.workspaceId)],
);

export const brainstormNotes = pgTable(
  "brainstorm_notes",
  {
    id: id(),
    workspaceId: workspaceId(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => brainstormSessions.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    color: text("color").notNull().default("paper"),
    x: doublePrecision("x").notNull().default(40),
    y: doublePrecision("y").notNull().default(40),
    cluster: text("cluster"),
    votes: integer("votes").notNull().default(0),
    author: text("author"),
    ideaId: integer("idea_id").references(() => ideas.id, {
      onDelete: "set null",
    }),
  },
  (t) => [index("brainstorm_notes_ws_idx").on(t.workspaceId)],
);

export const scorecards = pgTable(
  "scorecards",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("weighted"), // weighted | rice | wsjf
    criteria: jsonb("criteria")
      .$type<
        {
          key: string;
          label: string;
          weight: number;
          direction: "benefit" | "cost";
          max: number;
          hint?: string;
        }[]
      >()
      .notNull(),
    isDefault: boolean("is_default").notNull().default(false),
  },
  (t) => [index("scorecards_ws_idx").on(t.workspaceId)],
);

export const statusReports = pgTable(
  "status_reports",
  {
    id: id(),
    workspaceId: workspaceId(),
    initiativeId: integer("initiative_id")
      .notNull()
      .references(() => initiatives.id, { onDelete: "cascade" }),
    date: day("date").notNull(),
    health: text("health").notNull(),
    summary: text("summary").notNull(),
    accomplishments: text("accomplishments"),
    nextSteps: text("next_steps"),
    blockers: text("blockers"),
    author: text("author"),
  },
  (t) => [index("status_reports_ws_idx").on(t.workspaceId)],
);

export const risks = pgTable(
  "risks",
  {
    id: id(),
    workspaceId: workspaceId(),
    initiativeId: integer("initiative_id").references(() => initiatives.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    likelihood: integer("likelihood").notNull().default(3), // 1..5
    impact: integer("impact").notNull().default(3), // 1..5
    mitigation: text("mitigation"),
    owner: text("owner"),
    status: text("status").notNull().default("open"), // open | mitigating | closed
  },
  (t) => [index("risks_ws_idx").on(t.workspaceId)],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    workspaceId: workspaceId(),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    body: text("body").notNull(),
    author: text("author"),
    createdAt: createdAt(),
  },
  (t) => [index("comments_ws_idx").on(t.workspaceId), index("comments_entity_idx").on(t.entityType, t.entityId)],
);

export const activity = pgTable(
  "activity",
  {
    id: id(),
    workspaceId: workspaceId(),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    action: text("action").notNull(), // created | updated | deleted
    detail: text("detail"),
    actor: text("actor"),
    createdAt: createdAt(),
  },
  (t) => [index("activity_ws_idx").on(t.workspaceId), index("activity_entity_idx").on(t.entityType, t.entityId)],
);
