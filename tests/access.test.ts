/** "Sign up" request-access form: human check, honeypot, validation, and the email it sends. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Client, baseEnv, createApp, createTestDb, outbox } from "./helpers";

let app: ReturnType<typeof createApp>;
const PROD = { ...baseEnv, APP_URL: "https://waystrider.com", TURNSTILE_SECRET_KEY: "real-secret", SIGNUP_NOTIFY_TO: "owner@waystrider.test" };
const good = { name: "Ana Lima", email: "ana@acme.test", company: "Acme", teamSize: "11–50", message: "Board roadmap", token: "tok", website: "" };

/** Stub Cloudflare's siteverify; everything else goes to the real fetch. */
function turnstileSays(success: boolean) {
  const real = globalThis.fetch;
  const calls: FormData[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input).includes("challenges.cloudflare.com")) {
      calls.push(init?.body as FormData);
      return new Response(JSON.stringify({ success }), { headers: { "content-type": "application/json" } });
    }
    return real(input, init);
  });
  return calls;
}

beforeAll(async () => {
  const { db } = await createTestDb();
  app = createApp(db);
}, 60_000);

afterEach(() => {
  vi.restoreAllMocks();
  outbox.length = 0;
});

describe("request access", () => {
  it("checks the human-verification token, then emails the request with reply-to the requester", async () => {
    const calls = turnstileSays(true);
    const r = await new Client(app, PROD).post("/access-request", good);
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].get("secret")).toBe("real-secret");
    expect(calls[0].get("response")).toBe("tok");
    const mail = outbox.find((m) => m.to === "owner@waystrider.test");
    expect(mail?.subject).toBe("Access request: Ana Lima, Acme");
    expect(mail?.replyTo).toBe("ana@acme.test");
    expect(mail?.text).toMatch(/Team size: 11–50/);
  });

  it("refuses when the human check fails, and sends nothing", async () => {
    turnstileSays(false);
    const r = await new Client(app, PROD).post("/access-request", good);
    expect(r.status).toBe(403);
    expect(outbox).toHaveLength(0);
  });

  it("quietly drops bots that fill the hidden field", async () => {
    const calls = turnstileSays(true);
    const r = await new Client(app, PROD).post("/access-request", { ...good, website: "http://spam.test" });
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(0);
    expect(outbox).toHaveLength(0);
  });

  it("validates the form", async () => {
    turnstileSays(true);
    const c = new Client(app, PROD);
    expect((await c.post("/access-request", { ...good, email: "not-an-email" })).status).toBe(400);
    expect((await c.post("/access-request", { ...good, token: "" })).status).toBe(400);
    expect(outbox).toHaveLength(0);
  });

  it("is closed in production until it's configured", async () => {
    const r = await new Client(app, { ...baseEnv, APP_URL: "https://waystrider.com" }).post("/access-request", good);
    expect(r.status).toBe(503);
  });

  it("hands the sign-up page the public site key (a test key on localhost)", async () => {
    expect((await new Client(app, { ...PROD, TURNSTILE_SITE_KEY: "0xPUBLIC" }).get("/auth-config")).json.turnstileSiteKey).toBe("0xPUBLIC");
    expect((await new Client(app).get("/auth-config")).json.turnstileSiteKey).toBe("1x00000000000000000000AA");
  });
});
