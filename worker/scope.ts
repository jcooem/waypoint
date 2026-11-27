/**
 * Tenancy: the one place that knows which tables hold workspace data and how rows refer to
 * each other. Every query the API runs is scoped to the caller's workspace, and every id a
 * client sends in a reference field is checked to belong to that workspace before a write.
 */
import { HTTPException } from "hono/http-exception";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import type { DB } from "./db/client";
import * as s from "./db/schema";

/** Planning tables in foreign-key-safe insert order, keyed by their Dataset collection name. */
export const TABLES = {
  workstreams: s.workstreams,
  goals: s.goals,
  keyResults: s.keyResults,
  krCheckins: s.krCheckins,
  resources: s.resources,
  initiatives: s.initiatives,
  initiativeGoals: s.initiativeGoals,
  facilities: s.facilities,
  facilityBlackouts: s.facilityBlackouts,
  workItems: s.workItems,
  dependencies: s.dependencies,
  milestones: s.milestones,
  baselines: s.baselines,
  allocations: s.allocations,
  ideas: s.ideas,
  ideaVotes: s.ideaVotes,
  brainstormSessions: s.brainstormSessions,
  brainstormNotes: s.brainstormNotes,
  scorecards: s.scorecards,
  statusReports: s.statusReports,
  risks: s.risks,
} as const;

export type DataKey = keyof typeof TABLES;
/** Tables with an integer `id` (everything except the two link tables), plus comments. */
export type IdTable = Exclude<DataKey, "initiativeGoals" | "ideaVotes"> | "comments";

export const ID_TABLES: Record<IdTable, any> = {
  ...(Object.fromEntries(Object.entries(TABLES).filter(([k]) => k !== "initiativeGoals" && k !== "ideaVotes")) as Record<Exclude<IdTable, "comments">, any>),
  comments: s.comments,
};

type Ref = { to: IdTable; required?: boolean };

/** Every column that holds another row's id. */
export const REFS: Partial<Record<DataKey | "comments", Record<string, Ref>>> = {
  goals: { parentId: { to: "goals" } },
  keyResults: { goalId: { to: "goals", required: true } },
  krCheckins: { keyResultId: { to: "keyResults", required: true } },
  initiatives: { workstreamId: { to: "workstreams" } },
  initiativeGoals: { initiativeId: { to: "initiatives", required: true }, goalId: { to: "goals", required: true } },
  facilityBlackouts: { facilityId: { to: "facilities" } },
  workItems: {
    initiativeId: { to: "initiatives", required: true },
    parentId: { to: "workItems" },
    resourceId: { to: "resources" },
    facilityId: { to: "facilities" },
  },
  dependencies: { fromId: { to: "workItems", required: true }, toId: { to: "workItems", required: true } },
  milestones: { workstreamId: { to: "workstreams" }, initiativeId: { to: "initiatives" } },
  allocations: { resourceId: { to: "resources", required: true }, initiativeId: { to: "initiatives", required: true } },
  ideas: { workstreamId: { to: "workstreams" }, goalId: { to: "goals" }, promotedInitiativeId: { to: "initiatives" } },
  ideaVotes: { ideaId: { to: "ideas", required: true } },
  brainstormNotes: { sessionId: { to: "brainstormSessions", required: true }, ideaId: { to: "ideas" } },
  statusReports: { initiativeId: { to: "initiatives", required: true } },
  risks: { initiativeId: { to: "initiatives" } },
};

/** Comments and activity point at a record by type name + id. */
export const ENTITY_TYPES: Record<string, IdTable> = {
  initiative: "initiatives",
  goal: "goals",
  idea: "ideas",
  milestone: "milestones",
};

/** `where id = ? and workspace_id = ?` */
export function byId(t: any, ws: string, id: number): SQL {
  return and(eq(t.id, id), eq(t.workspaceId, ws))!;
}

/** `where workspace_id = ? [and …]` */
export function inWs(t: any, ws: string, ...conds: (SQL | undefined)[]): SQL {
  return and(eq(t.workspaceId, ws), ...conds)!;
}

const notFound = () => new HTTPException(404, { message: "Not found" });

/**
 * Throws 404 unless every id referenced by `values` (for the given entity) exists in the
 * workspace. One round trip regardless of how many references there are.
 */
export async function assertRefs(db: DB, ws: string, entity: string, values: Record<string, unknown>): Promise<void> {
  const want = new Map<IdTable, Set<number>>();
  const add = (to: IdTable, v: unknown) => {
    if (v == null) return;
    if (typeof v !== "number") throw notFound();
    if (!want.has(to)) want.set(to, new Set());
    want.get(to)!.add(v);
  };
  for (const [field, ref] of Object.entries(REFS[entity as DataKey] ?? {})) {
    if (field in values) add(ref.to, values[field]);
  }
  if (entity === "comments" && ("entityType" in values || "entityId" in values)) {
    const to = ENTITY_TYPES[String(values.entityType)];
    if (!to) throw new HTTPException(400, { message: "Unknown record type for comment" });
    add(to, values.entityId);
  }
  if (!want.size) return;
  const checks = [...want].map(([to, ids]) => {
    const t = ID_TABLES[to];
    return db.select({ id: t.id }).from(t).where(inWs(t, ws, inArray(t.id, [...ids])));
  });
  const found = await db.batch(checks as [any, ...any[]]);
  [...want].forEach(([, ids], i) => {
    if ((found[i] as { id: number }[]).length !== ids.size) throw notFound();
  });
}
