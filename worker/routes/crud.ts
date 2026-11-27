import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { and, desc, eq, inArray } from "drizzle-orm";
import * as s from "../db/schema";
import { schemas, batchSchema, type EntityName } from "../../shared/schemas";
import { wouldCreateCycle } from "../../shared/schedule";
import type { AppEnv } from "../env";
import { assertRefs, byId, inWs } from "../scope";

/** Entities with a plain integer `id` primary key that the generic routes handle. */
const ENTITIES = {
  workstreams: { table: s.workstreams },
  goals: { table: s.goals, log: "goal" },
  keyResults: { table: s.keyResults },
  krCheckins: { table: s.krCheckins, author: "author" },
  initiatives: { table: s.initiatives, log: "initiative" },
  workItems: { table: s.workItems },
  facilities: { table: s.facilities },
  facilityBlackouts: { table: s.facilityBlackouts },
  dependencies: { table: s.dependencies },
  milestones: { table: s.milestones, log: "milestone" },
  resources: { table: s.resources },
  allocations: { table: s.allocations },
  ideas: { table: s.ideas, author: "submittedBy", log: "idea" },
  brainstormSessions: { table: s.brainstormSessions, author: "createdBy" },
  brainstormNotes: { table: s.brainstormNotes, author: "author" },
  scorecards: { table: s.scorecards },
  statusReports: { table: s.statusReports, author: "author" },
  risks: { table: s.risks },
  comments: { table: s.comments, author: "author" },
} as const satisfies Partial<Record<EntityName, { table: any; author?: string; log?: string }>>;

type Generic = keyof typeof ENTITIES;

function entityOf(name: string): Generic {
  if (!(name in ENTITIES)) throw new HTTPException(404, { message: `Unknown entity "${name}"` });
  return name as Generic;
}

function describe(patch: Record<string, unknown>): string {
  const keys = Object.keys(patch).filter((k) => !["updatedAt"].includes(k));
  const nice: Record<string, string> = {
    status: "status",
    startDate: "start date",
    endDate: "end date",
    progress: "progress",
    healthOverride: "health",
    owner: "owner",
    budgetCapex: "capex budget",
    budgetOpex: "opex budget",
    actualCost: "actual cost",
    bucket: "Now/Next/Later bucket",
    rank: "rank",
    title: "title",
  };
  const parts = keys.map((k) => (k in nice ? `${nice[k]}${typeof patch[k] !== "object" ? ` → ${patch[k] ?? "none"}` : ""}` : k));
  return `Changed ${parts.join(", ")}`;
}

export const crud = new Hono<AppEnv>()
  /* ── special: initiative ↔ goal links (composite key) ── */
  .put("/initiativeGoals", async (c) => {
    const body = schemas.initiativeGoals.parse(await c.req.json());
    const db = c.get("db");
    const ws = c.get("ws").id;
    await assertRefs(db, ws, "initiativeGoals", body);
    const [row] = await db
      .insert(s.initiativeGoals)
      .values({ ...body, workspaceId: ws })
      .onConflictDoUpdate({
        target: [s.initiativeGoals.initiativeId, s.initiativeGoals.goalId],
        set: { strength: body.strength ?? 2, rationale: body.rationale ?? null },
      })
      .returning();
    return c.json(row);
  })
  .delete("/initiativeGoals/:initiativeId/:goalId", async (c) => {
    const db = c.get("db");
    await db
      .delete(s.initiativeGoals)
      .where(
        inWs(s.initiativeGoals, c.get("ws").id, eq(s.initiativeGoals.initiativeId, Number(c.req.param("initiativeId"))), eq(s.initiativeGoals.goalId, Number(c.req.param("goalId")))),
      );
    return c.json({ ok: true });
  })

  /* ── special: idea votes toggle ── */
  .post("/ideas/:id/vote", async (c) => {
    const db = c.get("db");
    const ideaId = Number(c.req.param("id"));
    const email = c.get("user").email;
    const ws = c.get("ws").id;
    await assertRefs(db, ws, "ideaVotes", { ideaId });
    const mine = and(eq(s.ideaVotes.workspaceId, ws), eq(s.ideaVotes.ideaId, ideaId), eq(s.ideaVotes.userEmail, email));
    const existing = await db.select().from(s.ideaVotes).where(mine);
    if (existing.length) {
      await db.delete(s.ideaVotes).where(mine);
      return c.json({ voted: false });
    }
    await db.insert(s.ideaVotes).values({ ideaId, userEmail: email, workspaceId: ws });
    return c.json({ voted: true });
  })

  /* ── special: baseline snapshot of current dates ── */
  .post("/baselines", async (c) => {
    const db = c.get("db");
    const { name } = (await c.req.json()) as { name?: string };
    const ws = c.get("ws").id;
    const [inits, items] = await db.batch([
      db.select({ id: s.initiatives.id, start: s.initiatives.startDate, end: s.initiatives.endDate }).from(s.initiatives).where(eq(s.initiatives.workspaceId, ws)),
      db.select({ id: s.workItems.id, start: s.workItems.startDate, end: s.workItems.endDate }).from(s.workItems).where(eq(s.workItems.workspaceId, ws)),
    ]);
    const data = {
      initiatives: Object.fromEntries(inits.map((i) => [String(i.id), { start: i.start, end: i.end }])),
      workItems: Object.fromEntries(items.map((i) => [String(i.id), { start: i.start, end: i.end }])),
    };
    const [row] = await db
      .insert(s.baselines)
      .values({ workspaceId: ws, name: name?.trim() || `Baseline ${new Date().toISOString().slice(0, 10)}`, data, createdBy: c.get("user").email })
      .returning();
    return c.json(row);
  })
  .delete("/baselines/:id", async (c) => {
    await c.get("db").delete(s.baselines).where(eq(s.baselines.id, Number(c.req.param("id"))));
    return c.json({ ok: true });
  })

  /* ── comments & activity for one record ── */
  .get("/feed/:entityType/:entityId", async (c) => {
    const db = c.get("db");
    const type = c.req.param("entityType");
    const eid = Number(c.req.param("entityId"));
    const ws = c.get("ws").id;
    const [comments, activity] = await db.batch([
      db.select().from(s.comments).where(inWs(s.comments, ws, eq(s.comments.entityType, type), eq(s.comments.entityId, eid))).orderBy(desc(s.comments.createdAt)),
      db.select().from(s.activity).where(inWs(s.activity, ws, eq(s.activity.entityType, type), eq(s.activity.entityId, eid))).orderBy(desc(s.activity.createdAt)).limit(100),
    ]);
    return c.json({ comments, activity });
  })

  /* ── batch patches (Gantt drag + auto-schedule, drag-to-rank) ── */
  .post("/batch", async (c) => {
    const { ops } = batchSchema.parse(await c.req.json());
    if (!ops.length) return c.json({ updated: 0 });
    const db = c.get("db");
    const ws = c.get("ws").id;
    const parsed = ops.map((op) => {
      const e = entityOf(op.entity);
      const patch = schemas[e].partial().parse(op.patch) as Record<string, unknown>;
      if (e === "initiatives") patch.updatedAt = new Date().toISOString();
      return { e, id: op.id, patch };
    });
    // Every row being changed must be in this workspace, and so must every id it points to.
    const byEntity = new Map<Generic, Set<number>>();
    parsed.forEach((p) => byEntity.set(p.e, (byEntity.get(p.e) ?? new Set()).add(p.id)));
    const owned = await db.batch(
      [...byEntity].map(([e, ids]) => {
        const t = ENTITIES[e].table as typeof s.initiatives;
        return db.select({ id: t.id }).from(t).where(inWs(t, ws, inArray(t.id, [...ids])));
      }) as [any, ...any[]],
    );
    [...byEntity].forEach(([, ids], i) => {
      if ((owned[i] as unknown[]).length !== ids.size) throw new HTTPException(404, { message: "Not found" });
    });
    for (const p of parsed) await assertRefs(db, ws, p.e, p.patch);
    const queries = parsed.map(({ e, id, patch }) => {
      const t = ENTITIES[e].table as typeof s.initiatives;
      return db.update(t).set(patch).where(byId(t, ws, id));
    });
    await db.batch(queries as [any, ...any[]]);
    return c.json({ updated: ops.length });
  })

  /* ── generic create / update / delete ── */
  .post("/:entity", async (c) => {
    const e = entityOf(c.req.param("entity"));
    const db = c.get("db");
    const user = c.get("user");
    const ws = c.get("ws").id;
    const values = schemas[e].parse(await c.req.json()) as Record<string, unknown>;
    const def = ENTITIES[e] as { table: typeof s.initiatives; author?: string; log?: string };
    if (def.author) values[def.author] = user.email;
    await assertRefs(db, ws, e, values);
    values.workspaceId = ws;

    if (e === "dependencies") {
      const deps = await db.select().from(s.dependencies).where(eq(s.dependencies.workspaceId, ws));
      if (wouldCreateCycle(deps, values.fromId as number, values.toId as number)) {
        throw new HTTPException(400, { message: "That link would create a circular dependency." });
      }
    }

    const [row] = await db.insert(def.table).values(values as any).returning();

    if (e === "krCheckins") {
      await db.update(s.keyResults).set({ current: values.value as number }).where(byId(s.keyResults, ws, values.keyResultId as number));
    }
    if (def.log) {
      await db.insert(s.activity).values({ workspaceId: ws, entityType: def.log, entityId: (row as any).id, action: "created", detail: `Created “${(row as any).title}”`, actor: user.email });
    }
    if (e === "comments") {
      await db.insert(s.activity).values({ workspaceId: ws, entityType: values.entityType as string, entityId: values.entityId as number, action: "commented", detail: null, actor: user.email });
    }
    return c.json(row, 201);
  })
  .patch("/:entity/:id", async (c) => {
    const e = entityOf(c.req.param("entity"));
    const id = Number(c.req.param("id"));
    const db = c.get("db");
    const ws = c.get("ws").id;
    const patch = schemas[e].partial().parse(await c.req.json()) as Record<string, unknown>;
    const def = ENTITIES[e] as { table: typeof s.initiatives; log?: string };
    await assertRefs(db, ws, e, patch);
    if (e === "initiatives") patch.updatedAt = new Date().toISOString();
    const [row] = await db.update(def.table).set(patch).where(byId(def.table, ws, id)).returning();
    if (!row) throw new HTTPException(404, { message: "Not found" });
    if (def.log) {
      await db.insert(s.activity).values({ workspaceId: ws, entityType: def.log, entityId: id, action: "updated", detail: describe(patch), actor: c.get("user").email });
    }
    return c.json(row);
  })
  .delete("/:entity/:id", async (c) => {
    const e = entityOf(c.req.param("entity"));
    const id = Number(c.req.param("id"));
    const db = c.get("db");
    const ws = c.get("ws").id;
    const def = ENTITIES[e] as { table: typeof s.initiatives; log?: string };

    // Child work items have no FK on parent_id; remove the subtree explicitly.
    if (e === "workItems") {
      const all = await db.select({ id: s.workItems.id, parentId: s.workItems.parentId }).from(s.workItems).where(eq(s.workItems.workspaceId, ws));
      if (!all.some((w) => w.id === id)) throw new HTTPException(404, { message: "Not found" });
      const doomed = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const w of all) if (w.parentId && doomed.has(w.parentId) && !doomed.has(w.id)) (doomed.add(w.id), (grew = true));
      }
      await db.delete(s.workItems).where(inWs(s.workItems, ws, inArray(s.workItems.id, [...doomed])));
      return c.json({ ok: true, deleted: [...doomed] });
    }
    if (e === "goals") {
      await db.update(s.goals).set({ parentId: null }).where(inWs(s.goals, ws, eq(s.goals.parentId, id)));
    }

    const [row] = await db.delete(def.table).where(byId(def.table, ws, id)).returning();
    if (!row) throw new HTTPException(404, { message: "Not found" });
    if (def.log) {
      await db.insert(s.activity).values({ workspaceId: ws, entityType: def.log, entityId: id, action: "deleted", detail: `Deleted “${(row as any).title}”`, actor: c.get("user").email });
    }
    return c.json({ ok: true });
  });
