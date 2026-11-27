import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import type { AppEnv } from "./env";
import { createAuth } from "./auth";
import { auth } from "./middleware/auth";
import { loadDataset } from "./data";
import { crud } from "./routes/crud";
import { admin } from "./routes/admin";
import { buildSampleData } from "./seed";
import { access, turnstileSiteKey } from "./access";
import { invitation, organization, user } from "./db/schema";

const app = new Hono<AppEnv>().basePath("/api");

/**
 * Demo mode (DATABASE_URL="demo"): serves the sample portfolio from memory, read-only, with no
 * sign-in. Handy for a first look before you've created a database. Never use in production.
 */
app.use("*", async (c, next) => {
  if (c.env.DATABASE_URL !== "demo") return next();
  const path = c.req.path.replace(/^\/api/, "");
  if (c.req.method === "GET" && path === "/bootstrap") {
    const today = new Date().toISOString().slice(0, 10);
    const data = buildSampleData(today);
    const me = { id: "demo", email: "demo@example.com", name: "Demo User", role: "owner" as const, createdAt: today, lastSeenAt: null };
    const workspace = { id: "demo", name: data.settings!.orgName, slug: "demo" };
    return c.json({ ...data, settings: data.settings, workspace, workspaces: [{ ...workspace, role: "owner" }], users: [me], invitations: [], me, comments: undefined, demo: true });
  }
  if (c.req.method === "GET" && path.startsWith("/feed/")) return c.json({ comments: [], activity: [] });
  if (c.req.method === "GET" && path === "/health") return c.json({ ok: true, demo: true });
  if (c.req.method === "GET" && path === "/auth-config") return c.json({ signup: "invite", firstAccount: false, providers: [], email: false, turnstileSiteKey: null, demo: true });
  return c.json({ error: "Demo mode is read-only. Set DATABASE_URL in .dev.vars to a Neon connection string to save changes." }, 403);
});

app.use("*", async (c, next) => {
  // Tests inject their own database; production builds one per request (neon-http is stateless).
  if (!c.get("db")) c.set("db", getDb(c.env.DATABASE_URL));
  c.set("auth", createAuth(c.env, c.get("db")));
  await next();
});

/* ── Public ── */
app.get("/health", (c) => c.json({ ok: true }));

// Sign-up, sign-in, sessions, workspaces, members and invitations (Better Auth).
app.on(["GET", "POST"], "/auth/*", (c) => c.get("auth").handler(c.req.raw));

/** What the sign-in page should offer. */
app.get("/auth-config", async (c) =>
  c.json({
    signup: (c.env.SIGNUP_MODE ?? "invite") === "open" ? "open" : "invite",
    // A new install has no accounts yet: the first one can always sign up, even when invite-only.
    firstAccount: (await c.get("db").select({ id: user.id }).from(user).limit(1)).length === 0,
    providers: [c.env.MICROSOFT_CLIENT_ID && c.env.MICROSOFT_CLIENT_SECRET ? "microsoft" : null, c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET ? "google" : null].filter(Boolean),
    // Without an email provider, emails go to the server log instead (see worker/email.ts).
    email: Boolean(c.env.RESEND_API_KEY),
    // Human check on the "Sign up" request form (public key).
    turnstileSiteKey: turnstileSiteKey(c.env),
  }),
);

// "Sign up": ask for access. Emailed to whoever runs Waystrider.
app.route("/", access);

/** Enough about an invitation to show "Jo invited you to Acme" before the person signs in. */
app.get("/invitations/:id", async (c) => {
  const [row] = await c
    .get("db")
    .select({ email: invitation.email, role: invitation.role, status: invitation.status, expiresAt: invitation.expiresAt, workspace: organization.name, inviter: user.name, inviterEmail: user.email })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .innerJoin(user, eq(user.id, invitation.inviterId))
    .where(and(eq(invitation.id, c.req.param("id"))));
  if (!row) return c.json({ error: "This invitation doesn't exist. Ask for a new one." }, 404);
  const expired = new Date(row.expiresAt).getTime() < Date.now();
  return c.json({ ...row, inviter: row.inviter || row.inviterEmail, inviterEmail: undefined, status: expired && row.status === "pending" ? "expired" : row.status });
});

/* ── Signed in ── */
app.use("*", auth);

app.get("/bootstrap", async (c) => c.json(await loadDataset(c.get("db"), c.get("user"), c.get("ws"))));
app.route("/admin", admin);
app.route("/", crud);

app.notFound((c) => c.json({ error: "Not found" }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.res ? err.getResponse() : c.json({ error: err.message }, err.status);
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return c.json({ error: `${first.path.join(".") || "input"}: ${first.message}`, issues: err.issues }, 400);
  }
  console.error(err);
  const msg = err instanceof Error ? err.message : String(err);
  // Surface DB setup problems clearly during local development.
  if (/DATABASE_URL|relation .* does not exist/i.test(msg)) return c.json({ error: msg }, 500);
  return c.json({ error: "Something went wrong on the server." }, 500);
});

export default app;
