/** Shared test setup: in-process Postgres (PGlite) with the real migrations, and an API client with a cookie jar. */
import { Hono } from "hono";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../worker/db/schema";
import api from "../worker/index";
import { outbox } from "../worker/email";

export const APP_URL = "http://localhost:5173";

/** neon-http exposes db.batch (one round trip, transactional); emulate it sequentially. */
export function shim(pg: any) {
  return Object.assign(Object.create(pg), {
    batch: async (qs: any[]) => {
      const out = [];
      for (const q of qs) out.push(await q);
      return out;
    },
    execute: (q: any) => pg.execute(q),
  });
}

export async function createTestDb(migrationsFolder = "drizzle") {
  const pglite = new PGlite();
  const pg = drizzle(pglite, { schema });
  await migrate(pg, { migrationsFolder });
  return { db: shim(pg), pglite, pg };
}

export function createApp(db: any) {
  const app = new Hono<any>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    await next();
  });
  app.route("/", api);
  return app;
}

export type TestEnv = Record<string, string>;
export const baseEnv: TestEnv = {
  DATABASE_URL: "test",
  APP_URL,
  BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123",
  REQUIRE_EMAIL_VERIFICATION: "false",
  SIGNUP_MODE: "open",
};

/** A browser-like client: keeps cookies between requests and sends the app's Origin. */
export class Client {
  cookies = new Map<string, string>();
  constructor(
    private app: Hono<any>,
    public env: TestEnv = baseEnv,
  ) {}

  async call(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { origin: APP_URL };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await this.app.request(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }, this.env);
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (!value || /max-age=0/i.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json };
  }

  get = (path: string) => this.call("GET", path);
  post = (path: string, body: unknown = {}) => this.call("POST", path, body);

  async signUp(email: string, name = email.split("@")[0], password = "correct horse battery") {
    return this.post("/auth/sign-up/email", { email, name, password });
  }
  async signIn(email: string, password = "correct horse battery") {
    return this.post("/auth/sign-in/email", { email, password });
  }
  async createWorkspace(name: string, slug = name.toLowerCase().replace(/\W+/g, "-") + "-" + Math.random().toString(36).slice(2, 7)) {
    const r = await this.post("/auth/organization/create", { name, slug });
    if (r.status !== 200) throw new Error(`create workspace failed: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json as { id: string; name: string; slug: string };
  }
  async use(workspaceId: string) {
    return this.post("/auth/organization/set-active", { organizationId: workspaceId });
  }
}

export { outbox };
