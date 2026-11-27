/**
 * Runs the real migrations, sample data, per-workspace restore/export and the migration that
 * turned the single-workspace database into workspaces, against Postgres (PGlite).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync, mkdtempSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "../worker/db/schema";
import { exportAll, loadAll, restore } from "../worker/data";
import { buildSampleData } from "../worker/seed";
import { enrichInitiatives, dashboard } from "../shared/derive";
import { quarterOf } from "../shared/dates";
import type { Dataset } from "../shared/types";
import { createTestDb } from "./helpers";

const today = "2026-06-15";
let db: any;

async function newWorkspace(name: string) {
  const id = `ws_${name.toLowerCase()}_${Math.random().toString(36).slice(2, 8)}`;
  await db.insert(schema.organization).values({ id, name, slug: id });
  return id;
}

beforeAll(async () => {
  ({ db } = await createTestDb());
}, 60_000);

describe("database", () => {
  let A: string;
  let B: string;

  it("loads the sample portfolio into a workspace without constraint errors", async () => {
    A = await newWorkspace("A");
    await restore(db, A, buildSampleData(today));
    const all = await loadAll(db, A);
    expect(all.initiatives.length).toBe(17);
    expect(all.goals.length).toBe(6);
    expect(all.workItems.length).toBeGreaterThan(20);
    expect(all.initiativeGoals.length).toBeGreaterThan(20);
    expect(all.settings.defaultScorecardId).toBe(all.scorecards[0].id);
  });

  it("keeps workspaces apart and rewrites ids consistently", async () => {
    B = await newWorkspace("B");
    await restore(db, B, buildSampleData(today));
    const a = await loadAll(db, A);
    const b = await loadAll(db, B);
    expect(b.initiatives.length).toBe(17);
    // No shared ids between the two copies…
    const aIds = new Set(a.initiatives.map((i) => i.id));
    expect(b.initiatives.some((i) => aIds.has(i.id))).toBe(false);
    // …and every reference in B points inside B.
    const bInit = new Set(b.initiatives.map((i) => i.id));
    const bItems = new Set(b.workItems.map((w) => w.id));
    const bGoals = new Set(b.goals.map((g) => g.id));
    expect(b.workItems.every((w) => bInit.has(w.initiativeId) && (w.parentId == null || bItems.has(w.parentId)))).toBe(true);
    expect(b.dependencies.every((d) => bItems.has(d.fromId) && bItems.has(d.toId))).toBe(true);
    expect(b.initiativeGoals.every((l) => bInit.has(l.initiativeId) && bGoals.has(l.goalId))).toBe(true);
    for (const base of b.baselines) {
      expect(Object.keys(base.data.initiatives).every((id) => bInit.has(Number(id)))).toBe(true);
      expect(Object.keys(base.data.workItems).every((id) => bItems.has(Number(id)))).toBe(true);
    }
    expect(b.settings.defaultScorecardId).toBe(b.scorecards[0].id);
    const comments = await db.select().from(schema.comments).where(eq(schema.comments.workspaceId, B));
    expect(comments.every((c: any) => bInit.has(c.entityId))).toBe(true);
  });

  it("round-trips export → restore without touching other workspaces", async () => {
    const aBefore = await exportAll(db, A);
    const before = await exportAll(db, B);
    await restore(db, B, buildSampleData(today, { empty: true }));
    expect((await loadAll(db, B)).initiatives.length).toBe(0);
    await restore(db, B, before);
    const after = await loadAll(db, B);
    expect(after.initiatives.length).toBe(before.initiatives.length);
    expect(after.dependencies.length).toBe(before.dependencies.length);
    expect(after.initiatives.map((i) => i.scores)).toEqual(before.initiatives.map((i) => i.scores));
    const aAfter = await exportAll(db, A);
    expect(aAfter.initiatives).toEqual(aBefore.initiatives);
    expect(aAfter.workItems).toEqual(aBefore.workItems);
  });

  it("cascades deletes from initiatives to their schedule", async () => {
    const all = await loadAll(db, A);
    const ini = all.initiatives[0];
    await db.delete(schema.initiatives).where(and(eq(schema.initiatives.id, ini.id), eq(schema.initiatives.workspaceId, A)));
    const after = await loadAll(db, A);
    expect(after.workItems.some((w) => w.initiativeId === ini.id)).toBe(false);
    expect(after.initiativeGoals.some((l) => l.initiativeId === ini.id)).toBe(false);
  });

  it("removes a workspace's data when the workspace is deleted", async () => {
    const C = await newWorkspace("C");
    await restore(db, C, buildSampleData(today));
    await db.delete(schema.organization).where(eq(schema.organization.id, C));
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.initiatives).where(eq(schema.initiatives.workspaceId, C));
    expect(n).toBe(0);
  });

  it("produces a dashboard from what the database returns", async () => {
    await restore(db, A, buildSampleData(today));
    const all = await loadAll(db, A);
    const ds = { me: { id: "x", email: "x", name: "x", role: "owner", createdAt: "", lastSeenAt: null }, ...all } as unknown as Dataset;
    const d = dashboard(ds, enrichInitiatives(ds, today), quarterOf(today), today);
    expect(d.active.length).toBeGreaterThan(5);
  });
});

describe("migration to workspaces (0002)", () => {
  it("turns the existing single workspace, its people and settings into the first workspace", async () => {
    // Migrate a fresh database only up to 0001 (the old single-workspace layout)…
    const dir = mkdtempSync(join(tmpdir(), "mig-"));
    mkdirSync(join(dir, "meta"));
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
    const old = journal.entries.filter((e: any) => e.idx <= 1);
    writeFileSync(join(dir, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: old }));
    for (const f of readdirSync("drizzle")) if (f.endsWith(".sql") && old.some((e: any) => f.startsWith(e.tag))) copyFileSync(join("drizzle", f), join(dir, f));
    const { db: legacy, pg } = await createTestDb(dir);

    // …with data in it, as Cloudflare Access users would have left it.
    await legacy.execute(sql`INSERT INTO users (email, name, role) VALUES ('boss@co.test', 'Boss', 'admin'), ('ed@co.test', NULL, 'editor'), ('vi@co.test', 'Vi', 'viewer')`);
    await legacy.execute(sql`INSERT INTO settings (key, value) VALUES ('app', '{"orgName":"Fluid Co","currency":"CAD"}'::jsonb)`);
    await legacy.execute(sql`INSERT INTO goals (title) VALUES ('Grow')`);
    await legacy.execute(sql`INSERT INTO initiatives (title) VALUES ('Do the thing')`);
    await legacy.execute(sql`INSERT INTO initiative_goals (initiative_id, goal_id) VALUES (1, 1)`);

    // Then apply everything after 0001.
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(pg, { migrationsFolder: "drizzle" });

    const orgs = await legacy.select().from(schema.organization);
    expect(orgs).toHaveLength(1);
    expect(orgs[0].name).toBe("Fluid Co");
    const ws = orgs[0].id;
    const members = await legacy.select({ email: schema.user.email, role: schema.member.role, verified: schema.user.emailVerified, name: schema.user.name }).from(schema.member).innerJoin(schema.user, eq(schema.user.id, schema.member.userId));
    expect(members.sort((a: any, b: any) => a.email.localeCompare(b.email))).toEqual([
      { email: "boss@co.test", role: "owner", verified: true, name: "Boss" },
      { email: "ed@co.test", role: "editor", verified: true, name: "ed" },
      { email: "vi@co.test", role: "viewer", verified: true, name: "Vi" },
    ]);
    const data = await loadAll(legacy, ws);
    expect(data.goals.map((g) => g.title)).toEqual(["Grow"]);
    expect(data.initiatives.map((i) => i.title)).toEqual(["Do the thing"]);
    expect(data.initiativeGoals).toHaveLength(1);
    expect(data.settings.currency).toBe("CAD");
    // The old tables are gone.
    const left = await legacy.execute(sql`SELECT to_regclass('public.users') AS u, to_regclass('public.settings') AS s`);
    expect(left.rows[0]).toEqual({ u: null, s: null });
  });

  it("creates no workspace for a brand-new empty database", async () => {
    const { db: fresh } = await createTestDb();
    expect(await fresh.select().from(schema.organization)).toHaveLength(0);
  });
});
