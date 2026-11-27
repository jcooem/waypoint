import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { asc, eq } from "drizzle-orm";
import { member, organization, session as sessionTable } from "../db/schema";
import type { AppEnv } from "../env";
import type { Role } from "../../shared/types";

const SEEN_EVERY_MS = 5 * 60_000;

/**
 * Resolves the signed-in person and their current workspace (the session's active workspace,
 * or their first one), and blocks writes for viewers.
 *
 * 401 when not signed in; 409 { code: "no_workspace" } when signed in without any workspace yet
 * (the app then offers to create one, or to accept an invitation).
 */
export const auth = createMiddleware<AppEnv>(async (c, next) => {
  const result = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!result) throw new HTTPException(401, { message: "Please sign in." });
  const { user, session } = result;
  const db = c.get("db");

  const memberships = await db
    .select({ memberId: member.id, role: member.role, lastSeenAt: member.lastSeenAt, createdAt: member.createdAt, id: organization.id, name: organization.name, slug: organization.slug })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, user.id))
    .orderBy(asc(member.createdAt));

  if (!memberships.length) {
    throw new HTTPException(409, { res: Response.json({ error: "You're not in a workspace yet.", code: "no_workspace" }, { status: 409 }) });
  }

  const active = (session as { activeOrganizationId?: string | null }).activeOrganizationId;
  const m = memberships.find((x) => x.id === active) ?? memberships[0];
  if (m.id !== active) {
    await db.update(sessionTable).set({ activeOrganizationId: m.id }).where(eq(sessionTable.id, session.id));
  }
  if (!m.lastSeenAt || Date.now() - new Date(m.lastSeenAt).getTime() > SEEN_EVERY_MS) {
    await db.update(member).set({ lastSeenAt: new Date() }).where(eq(member.id, m.memberId));
  }

  const role = m.role as Role;
  c.set("user", { id: user.id, email: user.email.toLowerCase(), name: user.name || null, role, memberId: m.memberId, createdAt: new Date(user.createdAt).toISOString() });
  c.set("ws", { id: m.id, name: m.name, slug: m.slug });

  if (c.req.method !== "GET" && role === "viewer") {
    throw new HTTPException(403, { message: "Viewers can't make changes. Ask a workspace admin for editor access." });
  }
  await next();
});

/** Owners and admins only. */
export const adminOnly = createMiddleware<AppEnv>(async (c, next) => {
  const role = c.get("user").role;
  if (role !== "owner" && role !== "admin") throw new HTTPException(403, { message: "Only workspace owners and admins can do that." });
  await next();
});
