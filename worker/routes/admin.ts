import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { eq } from "drizzle-orm";
import { settingsSchema } from "../../shared/schemas";
import { todayISO } from "../../shared/dates";
import type { AppEnv } from "../env";
import { adminOnly } from "../middleware/auth";
import { exportAll, resetWorkspace, restore, saveSettings, TABLES, type PortableData } from "../data";
import { organization } from "../db/schema";
import { buildSampleData } from "../seed";

/** Workspace-level actions. Everything here acts on the caller's current workspace only. */
export const admin = new Hono<AppEnv>()
  .put("/settings", adminOnly, async (c) => {
    const value = settingsSchema.parse(await c.req.json());
    const db = c.get("db");
    const ws = c.get("ws");
    await saveSettings(db, ws.id, value);
    // "Organisation name" in Settings is the workspace's name.
    const name = value.orgName.trim();
    if (name && name !== ws.name) await db.update(organization).set({ name }).where(eq(organization.id, ws.id));
    return c.json(value);
  })
  .get("/export", async (c) => {
    const data = await exportAll(c.get("db"), c.get("ws").id);
    const slug = c.get("ws").slug.replace(/[^\w-]+/g, "-");
    c.header("Content-Disposition", `attachment; filename="waystrider-${slug}-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json(data);
  })
  .post("/import", adminOnly, async (c) => {
    const data = (await c.req.json()) as Partial<PortableData> & { version?: number };
    if (data.version !== 1) throw new HTTPException(400, { message: "Not a recognised backup file (missing version: 1)." });
    for (const k of [...Object.keys(TABLES), "comments"]) {
      const v = (data as Record<string, unknown>)[k];
      if (v !== undefined && !Array.isArray(v)) throw new HTTPException(400, { message: `Backup field "${k}" must be a list.` });
    }
    await restore(c.get("db"), c.get("ws").id, data);
    return c.json({ ok: true });
  })
  .post("/sample", adminOnly, async (c) => {
    const { today } = ((await c.req.json().catch(() => ({}))) ?? {}) as { today?: string };
    const db = c.get("db");
    const ws = c.get("ws");
    const sample = buildSampleData(today ?? todayISO());
    // Keep the workspace's own name rather than the sample's.
    await restore(db, ws.id, { ...sample, settings: { ...sample.settings!, orgName: ws.name } });
    return c.json({ ok: true });
  })
  .post("/reset", adminOnly, async (c) => {
    await resetWorkspace(c.get("db"), c.get("ws").id);
    return c.json({ ok: true });
  });
