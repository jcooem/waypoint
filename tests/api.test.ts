/** HTTP-level tests of the Hono API against in-process Postgres (PGlite), signed in as real users. */
import { beforeAll, describe, expect, it } from "vitest";
import { Client, createApp, createTestDb } from "./helpers";

let app: ReturnType<typeof createApp>;
let me: Client;
let boot: any;

const refresh = async (c = me) => (await c.get("/bootstrap")).json;

beforeAll(async () => {
  const { db } = await createTestDb();
  app = createApp(db);
  me = new Client(app);
  await me.signUp("vp@example.com", "Vic President");
  await me.createWorkspace("Example Co");
  expect((await me.post("/admin/sample", { today: "2026-06-15" })).status).toBe(200);
  boot = await refresh();
}, 60_000);

describe("api", () => {
  it("bootstraps the workspace with the sample portfolio", () => {
    expect(boot.me.role).toBe("owner");
    expect(boot.initiatives.length).toBe(17);
    expect(boot.settings.orgName).toBe("Example Co"); // the sample keeps the workspace's own name
  });

  it("creates, updates and logs an initiative", async () => {
    const c = await me.post("/initiatives", { title: "Replace file servers", status: "planned", budgetCapex: 120000 });
    expect(c.status).toBe(201);
    const id = c.json.id;
    const u = await me.call("PATCH", `/initiatives/${id}`, { progress: 40, status: "in_progress" });
    expect(u.json.progress).toBe(40);
    const feed = await me.get(`/feed/initiative/${id}`);
    expect(feed.json.activity.map((a: any) => a.action)).toEqual(expect.arrayContaining(["created", "updated"]));
  });

  it("validates input", async () => {
    expect((await me.post("/initiatives", { title: "", progress: 500 })).status).toBe(400);
    expect((await me.post("/nope", { title: "x" })).status).toBe(404);
  });

  it("links goals with strength and rationale (upsert)", async () => {
    const ini = boot.initiatives[3].id;
    const goal = boot.goals[4].id;
    await me.call("PUT", "/initiativeGoals", { initiativeId: ini, goalId: goal, strength: 1, rationale: "first" });
    const r = await me.call("PUT", "/initiativeGoals", { initiativeId: ini, goalId: goal, strength: 3, rationale: "updated" });
    expect(r.json.strength).toBe(3);
    const b = await refresh();
    expect(b.initiativeGoals.filter((l: any) => l.initiativeId === ini && l.goalId === goal)).toHaveLength(1);
    expect((await me.call("DELETE", `/initiativeGoals/${ini}/${goal}`)).status).toBe(200);
  });

  it("refuses circular dependencies", async () => {
    const d = boot.dependencies[0];
    const r = await me.post("/dependencies", { fromId: d.toId, toId: d.fromId });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/circular/);
  });

  it("applies batch updates", async () => {
    const w = boot.workItems[0].id;
    const r = await me.post("/batch", {
      ops: [
        { entity: "workItems", id: w, patch: { startDate: "2026-02-01", endDate: "2026-03-01" } },
        { entity: "initiatives", id: boot.initiatives[1].id, patch: { rank: 1 } },
      ],
    });
    expect(r.json.updated).toBe(2);
    expect((await refresh()).workItems.find((x: any) => x.id === w).startDate).toBe("2026-02-01");
  });

  it("deletes a work item with its subtasks", async () => {
    const b = await refresh();
    const parent = b.workItems.find((w: any) => b.workItems.some((c: any) => c.parentId === w.id));
    const r = await me.call("DELETE", `/workItems/${parent.id}`);
    expect(r.json.deleted.length).toBeGreaterThan(1);
  });

  it("records KR check-ins and updates the current value", async () => {
    const kr = boot.keyResults[0].id;
    await me.post("/krCheckins", { keyResultId: kr, date: "2026-06-15", value: 371 });
    expect((await refresh()).keyResults.find((k: any) => k.id === kr).current).toBe(371);
  });

  it("toggles idea votes per user", async () => {
    const idea = boot.ideas[0].id;
    expect((await me.post(`/ideas/${idea}/vote`)).json.voted).toBe(true);
    expect((await me.post(`/ideas/${idea}/vote`)).json.voted).toBe(false);
  });

  it("manages facilities and books work into them", async () => {
    const f = await me.post("/facilities", { name: "Dallas lab", capacity: 2 });
    expect(f.status).toBe(201);
    const bo = await me.post("/facilityBlackouts", { facilityId: f.json.id, name: "Audit", startDate: "2026-09-01", endDate: "2026-09-05" });
    expect(bo.status).toBe(201);
    const wid = boot.workItems[1].id;
    const w = await me.call("PATCH", `/workItems/${wid}`, { phase: "training", facilityId: f.json.id });
    expect(w.json).toMatchObject({ phase: "training", facilityId: f.json.id });
    await me.call("DELETE", `/facilities/${f.json.id}`);
    const b2 = await refresh();
    expect(b2.workItems.find((x: any) => x.id === wid).facilityId).toBeNull();
    expect(b2.facilityBlackouts.some((x: any) => x.name === "Audit")).toBe(false);
  });

  it("validates settings and renames the workspace from them", async () => {
    const good = { ...boot.settings, orgName: "Example Company", buildCompleteLabel: "Code complete", facilityLabel: { singular: "Lab", plural: "Labs" } };
    expect((await me.call("PUT", "/admin/settings", good)).status).toBe(200);
    const b = await refresh();
    expect(b.workspace.name).toBe("Example Company");
    expect(b.settings.buildCompleteLabel).toBe("Code complete");
    const noBuild = { ...good, phases: [{ key: "alpha", label: "Alpha", color: "#000", kind: "facility" }] };
    expect((await me.call("PUT", "/admin/settings", noBuild)).status).toBe(400);
  });

  it("saves baselines", async () => {
    const r = await me.post("/baselines", { name: "Q3 plan" });
    expect(Object.keys(r.json.data.workItems).length).toBeGreaterThan(0);
  });

  it("exports and re-imports a backup", async () => {
    const exp = await me.get("/admin/export");
    expect(exp.json.version).toBe(1);
    expect(exp.json.initiatives[0].workspaceId).toBeUndefined();
    expect((await me.post("/admin/import", exp.json)).status).toBe(200);
    expect((await refresh()).initiatives.length).toBe(exp.json.initiatives.length);
    expect((await me.post("/admin/import", { hello: 1 })).status).toBe(400);
  });
});

describe("workspace isolation", () => {
  let a: any; // workspace A's data, as its owner sees it
  let mallory: Client; // owner of workspace B, trying to reach A

  beforeAll(async () => {
    a = await refresh();
    mallory = new Client(app);
    await mallory.signUp("mallory@evil.test");
    await mallory.createWorkspace("Evil");
    await mallory.post("/admin/sample", { today: "2026-06-15" });
  });

  const aSnapshot = async () => {
    const b = await refresh();
    const { me: _m, workspaces: _w, users: _u, invitations: _i, ...rest } = b;
    return JSON.stringify(rest);
  };

  it("never returns another workspace's data", async () => {
    const m = await refresh(mallory);
    const ids = new Set(a.initiatives.map((i: any) => i.id));
    expect(m.initiatives.length).toBe(17);
    expect(m.initiatives.some((i: any) => ids.has(i.id))).toBe(false);
    expect(m.users.map((u: any) => u.email)).toEqual(["mallory@evil.test"]);
  });

  it("refuses every route aimed at another workspace's records", async () => {
    const before = await aSnapshot();
    const ini = a.initiatives[0].id;
    const goal = a.goals[0].id;
    const item = a.workItems.find((w: any) => w.kind === "task").id;
    const idea = a.ideas[0].id;
    const fac = a.facilities[0]?.id;

    const attempts: [string, string, unknown?][] = [
      ["PATCH", `/initiatives/${ini}`, { title: "pwned" }],
      ["DELETE", `/initiatives/${ini}`],
      ["DELETE", `/workItems/${item}`],
      ["DELETE", `/goals/${goal}`],
      ["POST", "/workItems", { initiativeId: ini, title: "x", startDate: "2026-01-01", endDate: "2026-01-02" }],
      ["POST", "/keyResults", { goalId: goal, title: "x" }],
      ["POST", "/comments", { entityType: "initiative", entityId: ini, body: "hi" }],
      ["POST", "/dependencies", { fromId: item, toId: item }],
      ["PUT", "/initiativeGoals", { initiativeId: ini, goalId: goal }],
      ["DELETE", `/initiativeGoals/${ini}/${goal}`],
      ["POST", `/ideas/${idea}/vote`],
      ["POST", "/batch", { ops: [{ entity: "initiatives", id: ini, patch: { title: "pwned" } }] }],
    ];
    if (fac) attempts.push(["PATCH", `/facilities/${fac}`, { name: "pwned" }]);

    for (const [method, path, body] of attempts) {
      const r = await mallory.call(method, path, body);
      if (method === "DELETE" && path.startsWith("/initiativeGoals")) expect(r.status).toBe(200); // idempotent delete that matches nothing
      else expect([403, 404], `${method} ${path} → ${r.status}`).toContain(r.status);
    }

    // Pointing one of Mallory's own records at A's data is refused too.
    const mine = (await refresh(mallory)).workItems[0].id;
    expect((await mallory.call("PATCH", `/workItems/${mine}`, { initiativeId: ini })).status).toBe(404);
    expect((await mallory.post("/batch", { ops: [{ entity: "workItems", id: mine, patch: { facilityId: fac ?? 999999 } }] })).status).toBe(404);

    // Feeds are scoped, and nothing in A changed.
    expect((await mallory.get(`/feed/initiative/${ini}`)).json).toEqual({ comments: [], activity: [] });
    expect(await aSnapshot()).toBe(before);
  });

  it("keeps import, sample data and reset to the caller's own workspace", async () => {
    const before = await aSnapshot();
    const backup = (await me.get("/admin/export")).json;
    expect((await mallory.post("/admin/import", backup)).status).toBe(200);
    expect((await mallory.post("/admin/reset")).status).toBe(200);
    expect((await mallory.post("/admin/sample", {})).status).toBe(200);
    expect(await aSnapshot()).toBe(before);
  });

  it("can't switch into a workspace you don't belong to", async () => {
    const r = await mallory.use(a.workspace.id);
    expect(r.status).not.toBe(200);
    expect((await refresh(mallory)).workspace.name).toBe("Evil");
  });
});
