import { and, asc, desc, eq, getTableName, gt, sql } from "drizzle-orm";
import type { DB } from "./db/client";
import * as s from "./db/schema";
import { DEFAULT_SETTINGS, type AppSettings, type Comment, type Dataset, type Invite, type Role, type User, type WorkspaceRef } from "../shared/types";
import { todayISO } from "../shared/dates";
import { buildSampleData } from "./seed";
import { ENTITY_TYPES, ID_TABLES, REFS, TABLES, inWs, type DataKey, type IdTable } from "./scope";
import type { Me, Workspace } from "./env";

export { TABLES, type DataKey };
export type PortableData = { [K in DataKey]: Dataset[K] } & { settings?: AppSettings; comments?: Comment[] };

/* ───────────────────────── Settings ───────────────────────── */

export async function getSettings(db: DB, ws: string): Promise<AppSettings> {
  const [row] = await db.select().from(s.workspaceSettings).where(eq(s.workspaceSettings.workspaceId, ws));
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<AppSettings>) ?? {}) };
}

export async function saveSettings(db: DB, ws: string, value: AppSettings) {
  await db
    .insert(s.workspaceSettings)
    .values({ workspaceId: ws, value })
    .onConflictDoUpdate({ target: s.workspaceSettings.workspaceId, set: { value } });
}

/* ───────────────────────── Loading ───────────────────────── */

/** Every planning collection of one workspace, in a single round trip. */
export async function loadAll(db: DB, ws: string) {
  const q = <T extends DataKey>(k: T, ...order: any[]) => {
    const t = TABLES[k] as any;
    return db.select().from(t).where(eq(t.workspaceId, ws)).orderBy(...(order.length ? order : [asc(t.id)]));
  };
  const results = await db.batch([
    db.select().from(s.workspaceSettings).where(eq(s.workspaceSettings.workspaceId, ws)),
    q("workstreams", asc(s.workstreams.sortOrder), asc(s.workstreams.id)),
    q("goals", asc(s.goals.sortOrder), asc(s.goals.id)),
    q("keyResults", asc(s.keyResults.sortOrder), asc(s.keyResults.id)),
    q("krCheckins", asc(s.krCheckins.date)),
    q("initiatives"),
    db.select().from(s.initiativeGoals).where(eq(s.initiativeGoals.workspaceId, ws)),
    q("workItems", asc(s.workItems.sortOrder), asc(s.workItems.id)),
    q("dependencies"),
    q("milestones", asc(s.milestones.date)),
    q("baselines"),
    q("resources", asc(s.resources.name)),
    q("allocations"),
    q("ideas"),
    db.select().from(s.ideaVotes).where(eq(s.ideaVotes.workspaceId, ws)),
    q("brainstormSessions"),
    q("brainstormNotes"),
    q("scorecards"),
    q("statusReports", asc(s.statusReports.date)),
    q("risks"),
    q("facilities", asc(s.facilities.sortOrder), asc(s.facilities.id)),
    q("facilityBlackouts", asc(s.facilityBlackouts.startDate)),
  ] as any);
  const [settingsRows, workstreams, goals, keyResults, krCheckins, initiatives, initiativeGoals, workItems, dependencies, milestones, baselines, resources, allocations, ideas, ideaVotes, brainstormSessions, brainstormNotes, scorecards, statusReports, risks, facilities, facilityBlackouts] =
    results as any[];
  return {
    settings: { ...DEFAULT_SETTINGS, ...((settingsRows[0]?.value as Partial<AppSettings>) ?? {}) } as AppSettings,
    workstreams,
    goals,
    keyResults,
    krCheckins,
    initiatives,
    initiativeGoals,
    workItems,
    dependencies,
    milestones,
    baselines,
    resources,
    allocations,
    ideas,
    ideaVotes,
    brainstormSessions,
    brainstormNotes,
    scorecards,
    statusReports,
    risks,
    facilities,
    facilityBlackouts,
  } as { settings: AppSettings } & { [K in DataKey]: Dataset[K] };
}

const iso = (d: Date | string | null | undefined) => (d == null ? null : typeof d === "string" ? d : d.toISOString());

/** Members, the person's workspaces and pending invitations, for the bootstrap payload. */
export async function loadPeople(db: DB, me: Me, ws: string) {
  const [members, mine, invites] = await db.batch([
    db
      .select({ memberId: s.member.id, role: s.member.role, lastSeenAt: s.member.lastSeenAt, createdAt: s.member.createdAt, id: s.user.id, email: s.user.email, name: s.user.name })
      .from(s.member)
      .innerJoin(s.user, eq(s.user.id, s.member.userId))
      .where(eq(s.member.organizationId, ws))
      .orderBy(asc(s.member.createdAt)),
    db
      .select({ id: s.organization.id, name: s.organization.name, slug: s.organization.slug, role: s.member.role })
      .from(s.member)
      .innerJoin(s.organization, eq(s.organization.id, s.member.organizationId))
      .where(eq(s.member.userId, me.id))
      .orderBy(asc(s.organization.name)),
    db
      .select({ id: s.invitation.id, email: s.invitation.email, role: s.invitation.role, status: s.invitation.status, expiresAt: s.invitation.expiresAt })
      .from(s.invitation)
      .where(and(eq(s.invitation.organizationId, ws), eq(s.invitation.status, "pending"), gt(s.invitation.expiresAt, new Date())))
      .orderBy(desc(s.invitation.createdAt)),
  ] as any);
  const users: User[] = (members as any[]).map((m) => ({ id: m.id, memberId: m.memberId, email: m.email, name: m.name, role: m.role as Role, createdAt: iso(m.createdAt)!, lastSeenAt: iso(m.lastSeenAt) }));
  const workspaces: WorkspaceRef[] = (mine as any[]).map((w) => ({ id: w.id, name: w.name, slug: w.slug, role: w.role as Role }));
  const canManage = me.role === "owner" || me.role === "admin";
  const invitations: Invite[] = canManage ? (invites as any[]).map((i) => ({ id: i.id, email: i.email, role: (i.role ?? "editor") as Role, status: i.status, expiresAt: iso(i.expiresAt)! })) : [];
  return { users, workspaces, invitations };
}

export async function loadDataset(db: DB, me: Me, ws: Workspace): Promise<Dataset> {
  const [data, people] = await Promise.all([loadAll(db, ws.id), loadPeople(db, me, ws.id)]);
  return {
    me: { id: me.id, email: me.email, name: me.name, role: me.role, createdAt: me.createdAt, lastSeenAt: null, memberId: me.memberId },
    workspace: ws,
    ...people,
    ...data,
    // The workspace name is the organisation name everywhere.
    settings: { ...data.settings, orgName: ws.name },
  };
}

/* ───────────────────────── Export / restore ───────────────────────── */

const strip = <T extends Record<string, any>>(rows: T[]) => rows.map(({ workspaceId: _w, ...r }) => r);

export async function exportAll(db: DB, ws: string): Promise<PortableData & { exportedAt: string; version: 1 }> {
  const all = await loadAll(db, ws);
  const comments = await db.select().from(s.comments).where(eq(s.comments.workspaceId, ws));
  const out: Record<string, unknown> = { version: 1, exportedAt: new Date().toISOString(), settings: all.settings };
  for (const k of Object.keys(TABLES) as DataKey[]) out[k] = strip(all[k] as any[]);
  out.comments = strip(comments);
  return out as any;
}

/** Default settings and scorecards for a brand-new workspace. */
export async function initWorkspace(db: DB, ws: string, name?: string) {
  const empty = buildSampleData(todayISO(), { empty: true });
  await restore(db, ws, { ...empty, settings: { ...DEFAULT_SETTINGS, ...(name ? { orgName: name } : {}), defaultScorecardId: 1 } });
}

/**
 * Wipe one workspace's planning data but keep its configuration (names, phases, thresholds…).
 * The default scorecards are recreated.
 */
export async function resetWorkspace(db: DB, ws: string) {
  const current = await getSettings(db, ws);
  const empty = buildSampleData(todayISO(), { empty: true });
  await restore(db, ws, { ...empty, settings: { ...current, defaultScorecardId: 1 } });
}

const CHUNK = 200;

/**
 * Replace one workspace's planning data with `data` (a backup, the sample portfolio, or the
 * empty defaults). Other workspaces are untouched. Rows get new ids from the database and
 * every reference is rewritten to match, so a backup can be loaded into any workspace.
 * Members, invitations and the workspace itself are kept.
 */
export async function restore(db: DB, ws: string, data: Partial<PortableData>) {
  // 1. New ids for every row that has one, allocated up front so references can be rewritten.
  const want = (Object.keys(ID_TABLES) as IdTable[]).map((k) => ({ k, rows: ((k === "comments" ? data.comments : data[k as DataKey]) ?? []) as any[] }));
  const alloc = want.filter((w) => w.rows.length);
  const maps = new Map<IdTable, Map<number, number>>();
  if (alloc.length) {
    // One statement: `SELECT 'goals' AS k, nextval(...) FROM generate_series(1, n) UNION ALL …`
    const q = alloc
      .map(({ k, rows }) => `SELECT '${k}' AS k, nextval(pg_get_serial_sequence('"${getTableName(ID_TABLES[k])}"', 'id'))::int AS id FROM generate_series(1, ${rows.length})`)
      .join(" UNION ALL ");
    const res: any = await db.execute(sql.raw(q));
    const byTable = new Map<string, number[]>();
    for (const r of (res.rows ?? res) as { k: string; id: number }[]) {
      if (!byTable.has(r.k)) byTable.set(r.k, []);
      byTable.get(r.k)!.push(Number(r.id));
    }
    for (const { k, rows } of alloc) {
      const ids = byTable.get(k) ?? [];
      maps.set(k, new Map(rows.map((r, j) => [Number(r.id), ids[j]])));
    }
  }
  const mapId = (to: IdTable, id: unknown) => (id == null ? undefined : maps.get(to)?.get(Number(id)));

  // 2. Rewrite rows: new id, this workspace, references through the maps. Rows whose required
  //    reference can't be resolved (a broken backup) are dropped rather than failing the load.
  const remap = (key: DataKey | "comments", rows: any[]) =>
    rows.flatMap((row) => {
      const { workspaceId: _w, ...r } = row;
      const out: any = { ...r, workspaceId: ws };
      if ("id" in r && key !== "initiativeGoals" && key !== "ideaVotes") out.id = mapId(key as IdTable, r.id);
      for (const [field, ref] of Object.entries(REFS[key as DataKey] ?? {})) {
        if (r[field] == null) continue;
        const v = mapId(ref.to, r[field]);
        if (v === undefined) {
          if (ref.required) return [];
          out[field] = null;
        } else out[field] = v;
      }
      if (key === "comments") {
        const to = ENTITY_TYPES[r.entityType];
        const v = to ? mapId(to, r.entityId) : undefined;
        if (v === undefined) return [];
        out.entityId = v;
      }
      if (key === "baselines" && r.data) {
        const re = (m: Record<string, unknown> | undefined, to: IdTable) =>
          Object.fromEntries(Object.entries(m ?? {}).flatMap(([id, v]) => (mapId(to, id) === undefined ? [] : [[String(mapId(to, id)), v]])));
        out.data = { initiatives: re(r.data.initiatives, "initiatives"), workItems: re(r.data.workItems, "workItems") };
      }
      return [out];
    });

  // 3. Clear this workspace (children first), then insert in foreign-key order, in one batch.
  const ops: any[] = [
    db.delete(s.activity).where(eq(s.activity.workspaceId, ws)),
    db.delete(s.comments).where(eq(s.comments.workspaceId, ws)),
    ...(Object.keys(TABLES) as DataKey[])
      .reverse()
      .map((k) => db.delete(TABLES[k] as any).where(inWs(TABLES[k], ws))),
  ];
  for (const key of [...(Object.keys(TABLES) as DataKey[]), "comments" as const]) {
    const rows = remap(key, ((key === "comments" ? data.comments : data[key]) ?? []) as any[]);
    const t = key === "comments" ? s.comments : (TABLES[key] as any);
    for (let i = 0; i < rows.length; i += CHUNK) ops.push(db.insert(t).values(rows.slice(i, i + CHUNK)));
  }
  if (data.settings) {
    const settings = { ...data.settings, defaultScorecardId: mapId("scorecards", data.settings.defaultScorecardId) ?? null };
    ops.push(db.insert(s.workspaceSettings).values({ workspaceId: ws, value: settings }).onConflictDoUpdate({ target: s.workspaceSettings.workspaceId, set: { value: settings } }));
  }
  await db.batch(ops as [any, ...any[]]);
}
