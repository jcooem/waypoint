/** Sign-up, sign-in, workspaces, invitations and roles through the real /api/auth endpoints. */
import { beforeAll, describe, expect, it } from "vitest";
import { Client, baseEnv, createApp, createTestDb, outbox } from "./helpers";
import { checkNewUser } from "../worker/auth";
import type { Env } from "../worker/env";

let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  const { db } = await createTestDb();
  app = createApp(db);
}, 60_000);

describe("sign-in and workspaces", () => {
  it("rejects the API when not signed in", async () => {
    const anon = new Client(app);
    expect((await anon.get("/bootstrap")).status).toBe(401);
  });

  it("tells the sign-in page whether email can be sent, and whether this is the first account", async () => {
    const off = await new Client(app).get("/auth-config");
    expect(off.json).toMatchObject({ signup: "open", providers: [], email: false, firstAccount: true });
    const on = await new Client(app, { ...baseEnv, RESEND_API_KEY: "re_test" }).get("/auth-config");
    expect(on.json.email).toBe(true);
  });

  it("signs up, asks for a workspace, then loads it", async () => {
    const jo = new Client(app);
    const up = await jo.signUp("jo@acme.test", "Jo Acme");
    expect(up.status).toBe(200);
    const none = await jo.get("/bootstrap");
    expect(none.status).toBe(409);
    expect(none.json.code).toBe("no_workspace");

    const ws = await jo.createWorkspace("Acme");
    const boot = await jo.get("/bootstrap");
    expect(boot.status).toBe(200);
    expect(boot.json.workspace).toMatchObject({ id: ws.id, name: "Acme" });
    expect(boot.json.me).toMatchObject({ email: "jo@acme.test", role: "owner" });
    expect(boot.json.workspaces).toHaveLength(1);
    // A new workspace starts empty, with default settings and scorecards.
    expect(boot.json.initiatives).toHaveLength(0);
    expect(boot.json.scorecards.length).toBeGreaterThan(0);
    expect(boot.json.settings.defaultScorecardId).toBe(boot.json.scorecards[0].id);
    expect(boot.json.settings.orgName).toBe("Acme");
  });

  it("stops offering first-account sign-up once someone has signed up", async () => {
    expect((await new Client(app).get("/auth-config")).json.firstAccount).toBe(false);
  });

  it("signs out", async () => {
    const c = new Client(app);
    await c.signUp("out@acme.test");
    await c.createWorkspace("Out");
    expect((await c.get("/bootstrap")).status).toBe(200);
    await c.post("/auth/sign-out");
    expect((await c.get("/bootstrap")).status).toBe(401);
    expect((await c.signIn("out@acme.test")).status).toBe(200);
    expect((await c.get("/bootstrap")).status).toBe(200);
  });

  it("requires email verification when it is on", async () => {
    const c = new Client(app, { ...baseEnv, REQUIRE_EMAIL_VERIFICATION: "true" });
    outbox.length = 0;
    await c.signUp("verify@acme.test");
    expect((await c.get("/bootstrap")).status).toBe(401);
    const mail = outbox.find((m) => m.to === "verify@acme.test");
    expect(mail?.subject).toMatch(/Confirm your email/);
    const link = new URL(mail!.text.match(/https?:\/\/\S+/)![0]);
    const res = await c.call("GET", link.pathname.replace(/^\/api/, "") + link.search);
    expect([200, 302]).toContain(res.status);
    await c.createWorkspace("Verified");
    expect((await c.get("/bootstrap")).status).toBe(200);
  });

  it("emails a confirmation link to an account made while confirmation was off, when it next signs in", async () => {
    await new Client(app).signUp("early@acme.test"); // confirmation off: no link needed
    const later = new Client(app, { ...baseEnv, REQUIRE_EMAIL_VERIFICATION: "true" });
    outbox.length = 0;
    const res = await later.signIn("early@acme.test");
    expect(res.status).toBe(403);
    expect(res.json.code).toBe("EMAIL_NOT_VERIFIED");
    expect(outbox.find((m) => m.to === "early@acme.test")?.subject).toMatch(/Confirm your email/);
  });
});

describe("invitations and roles", () => {
  let owner: Client;
  let ws: { id: string };

  beforeAll(async () => {
    owner = new Client(app);
    await owner.signUp("owner@team.test", "Olivia Owner");
    ws = await owner.createWorkspace("Team");
  });

  async function invite(email: string, role: string) {
    outbox.length = 0;
    const r = await owner.post("/auth/organization/invite-member", { email, role, organizationId: ws.id });
    expect(r.status).toBe(200);
    const mail = outbox.find((m) => m.to === email)!;
    expect(mail.subject).toMatch(/invited you to Team/);
    return mail.text.match(/\/invite\/([\w-]+)/)![1];
  }

  it("invites a viewer who can read but not write", async () => {
    const id = await invite("val@team.test", "viewer");
    const info = await new Client(app).get(`/invitations/${id}`);
    expect(info.json).toMatchObject({ workspace: "Team", email: "val@team.test", role: "viewer", status: "pending", inviter: "Olivia Owner" });

    const val = new Client(app);
    await val.signUp("val@team.test", "Val");
    expect((await val.post("/auth/organization/accept-invitation", { invitationId: id })).status).toBe(200);
    const boot = await val.get("/bootstrap");
    expect(boot.json.me.role).toBe("viewer");
    expect(boot.json.workspace.id).toBe(ws.id);
    expect((await val.post("/goals", { title: "Nope" })).status).toBe(403);
    // Pending invitations are only shown to owners and admins.
    expect(boot.json.invitations).toEqual([]);
  });

  it("lets editors plan but not change settings, import or invite", async () => {
    const id = await invite("ed@team.test", "editor");
    const ed = new Client(app);
    await ed.signUp("ed@team.test", "Ed");
    await ed.post("/auth/organization/accept-invitation", { invitationId: id });
    expect((await ed.post("/goals", { title: "Editor goal" })).status).toBe(201);
    const boot = await ed.get("/bootstrap");
    expect((await ed.call("PUT", "/admin/settings", boot.json.settings)).status).toBe(403);
    expect((await ed.post("/admin/import", { version: 1 })).status).toBe(403);
    expect((await ed.post("/auth/organization/invite-member", { email: "x@team.test", role: "editor", organizationId: ws.id })).status).not.toBe(200);
  });

  it("owners change roles; the last owner can't leave or be demoted", async () => {
    const boot = await owner.get("/bootstrap");
    const val = boot.json.users.find((u: any) => u.email === "val@team.test");
    expect((await owner.post("/auth/organization/update-member-role", { memberId: val.memberId, role: "editor", organizationId: ws.id })).status).toBe(200);
    expect((await owner.get("/bootstrap")).json.users.find((u: any) => u.email === "val@team.test").role).toBe("editor");

    expect((await owner.post("/auth/organization/leave", { organizationId: ws.id })).status).not.toBe(200);
    const me = boot.json.users.find((u: any) => u.email === "owner@team.test");
    expect((await owner.post("/auth/organization/update-member-role", { memberId: me.memberId, role: "admin", organizationId: ws.id })).status).not.toBe(200);
  });

  it("switches between workspaces", async () => {
    const other = await owner.createWorkspace("Second");
    await owner.use(other.id);
    let boot = await owner.get("/bootstrap");
    expect(boot.json.workspace.name).toBe("Second");
    expect(boot.json.workspaces.map((w: any) => w.name).sort()).toEqual(["Second", "Team"]);
    await owner.use(ws.id);
    boot = await owner.get("/bootstrap");
    expect(boot.json.workspace.name).toBe("Team");
  });
});

describe("deleting a workspace", () => {
  it("only owners can, and it removes that workspace's data and memberships but nothing else", async () => {
    const { db, pglite } = await createTestDb();
    const app3 = createApp(db);
    const owner = new Client(app3);
    await owner.signUp("boss@del.test");
    const doomed = await owner.createWorkspace("Doomed");
    await owner.post("/admin/sample", { today: "2026-11-30" });
    const kept = await owner.createWorkspace("Kept");
    await owner.use(kept.id);
    await owner.post("/admin/sample", { today: "2026-11-30" });
    const count = async (table: string, ws: string) => Number((await pglite.query<{ n: number }>(`select count(*)::int n from ${table} where workspace_id = $1`, [ws])).rows[0].n);
    expect(await count("initiatives", doomed.id)).toBeGreaterThan(0);
    const keptBefore = await count("initiatives", kept.id);

    // An admin of the doomed workspace (and nowhere else) can't delete it.
    outbox.length = 0;
    await owner.post("/auth/organization/invite-member", { email: "admin@del.test", role: "admin", organizationId: doomed.id });
    const invitationId = outbox.find((m) => m.to === "admin@del.test")!.text.match(/\/invite\/([\w-]+)/)![1];
    const admin = new Client(app3);
    await admin.signUp("admin@del.test");
    await admin.post("/auth/organization/accept-invitation", { invitationId });
    expect((await admin.post("/auth/organization/delete", { organizationId: doomed.id })).status).toBe(403);
    expect(await count("initiatives", doomed.id)).toBeGreaterThan(0);

    // The owner can: data, settings and memberships go with it; the other workspace is untouched.
    expect((await owner.post("/auth/organization/delete", { organizationId: doomed.id })).status).toBe(200);
    for (const t of ["initiatives", "goals", "work_items", "workspace_settings"]) expect(await count(t, doomed.id)).toBe(0);
    expect(Number((await pglite.query<{ n: number }>(`select count(*)::int n from member where organization_id = $1`, [doomed.id])).rows[0].n)).toBe(0);
    expect(await count("initiatives", kept.id)).toBe(keptBefore);

    // The admin has no workspace left; the owner still has "Kept".
    expect((await admin.get("/bootstrap")).status).toBe(409);
    expect((await owner.get("/bootstrap")).json.workspace.name).toBe("Kept");
  });
});

describe("invite-only sign-up", () => {
  it("blocks uninvited sign-up but allows invited people", async () => {
    const { db } = await createTestDb();
    const app2 = createApp(db);
    const env = { ...baseEnv, SIGNUP_MODE: "invite" };
    const first = new Client(app2, env);
    expect((await first.signUp("founder@co.test")).status).toBe(200); // the very first account is allowed
    const ws = await first.createWorkspace("Co");

    const stranger = new Client(app2, env);
    const r = await stranger.signUp("stranger@co.test");
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.json)).toMatch(/invitation only/);

    outbox.length = 0;
    await first.post("/auth/organization/invite-member", { email: "friend@co.test", role: "editor", organizationId: ws.id });
    const friend = new Client(app2, env);
    expect((await friend.signUp("friend@co.test")).status).toBe(200);
  });

  it("only lets Microsoft or Google sign people up with an email the provider verified", async () => {
    const { db } = await createTestDb();
    const env = { ...baseEnv, SIGNUP_MODE: "invite" } as unknown as Env;
    const first = new Client(createApp(db), env as never);
    await first.signUp("lead@org.test");
    const ws = await first.createWorkspace("Org");
    await first.post("/auth/organization/invite-member", { email: "colleague@org.test", role: "editor", organizationId: ws.id });
    const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { body?: { code?: string } }) => e.body?.code ?? String(e));

    // A Microsoft tenant admin can type any address into `email`: unverified means no, even if invited.
    expect(await code(checkNewUser(db, env, { email: "colleague@org.test", emailVerified: false }, "/callback/:id"))).toBe("EMAIL_UNVERIFIED_BY_PROVIDER");
    expect(await code(checkNewUser(db, { ...env, SIGNUP_MODE: "open" }, { email: "anyone@else.test", emailVerified: false }, "/callback/:id"))).toBe(
      "EMAIL_UNVERIFIED_BY_PROVIDER",
    );
    // Verified and invited: fine. Verified but not invited: still invitation-only.
    expect(await code(checkNewUser(db, env, { email: "Colleague@org.test", emailVerified: true }, "/callback/:id"))).toBe("ok");
    expect(await code(checkNewUser(db, env, { email: "nobody@org.test", emailVerified: true }, "/callback/:id"))).toBe("NOT_INVITED");
    // Email-and-password sign-up confirms the address by email afterwards, so it isn't verified yet.
    expect(await code(checkNewUser(db, env, { email: "colleague@org.test", emailVerified: false }, "/sign-up/email"))).toBe("ok");
  });
});
