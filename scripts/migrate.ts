import { migrate } from "drizzle-orm/neon-http/migrator";
import { getDb } from "../worker/db/client";
import { loadDatabaseUrl } from "./env";

const { url, target } = loadDatabaseUrl();
console.log(`Applying migrations to ${target} …`);
await migrate(getDb(url), { migrationsFolder: "drizzle" });
console.log("Done.");
