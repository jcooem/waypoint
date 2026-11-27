import { neon, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/**
 * Optional fully-offline mode: `docker compose up -d` runs Postgres plus Neon's
 * HTTP proxy, reachable as db.localtest.me (which resolves to 127.0.0.1).
 * Any other host is treated as a real Neon endpoint over HTTPS.
 */
const neonDefaultEndpoint = neonConfig.fetchEndpoint;
neonConfig.fetchEndpoint = (host, port, options) =>
  host === "db.localtest.me"
    ? `http://${host}:4444/sql`
    : typeof neonDefaultEndpoint === "function"
      ? neonDefaultEndpoint(host, port, options)
      : neonDefaultEndpoint;

export function getDb(databaseUrl: string) {
  if (!databaseUrl) throw new Error("DATABASE_URL is not set. Copy .dev.vars.example to .dev.vars and add your Neon connection string.");
  return drizzle(neon(databaseUrl), { schema });
}

export type DB = ReturnType<typeof getDb>;
