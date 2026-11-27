import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** Loads DATABASE_URL from .dev.vars (default) or .prod.vars (--prod). */
export function loadDatabaseUrl(): { url: string; target: string } {
  const prod = process.argv.includes("--prod");
  const file = resolve(process.cwd(), prod ? ".prod.vars" : ".dev.vars");
  if (!process.env.DATABASE_URL) {
    if (!existsSync(file)) {
      console.error(`\n  Missing ${file}\n  Copy ${prod ? ".prod.vars.example" : ".dev.vars.example"} and paste your Neon connection string.\n`);
      process.exit(1);
    }
    process.loadEnvFile(file);
  }
  const url = process.env.DATABASE_URL;
  if (url === "demo") {
    console.error(`\n  ${file} is in demo mode (DATABASE_URL="demo"), which has no database to migrate or seed.\n  Paste a Neon connection string first (see README).\n`);
    process.exit(1);
  }
  if (!url || url.includes("ep-xxxx") || url.includes("ep-yyyy")) {
    console.error(`\n  DATABASE_URL in ${file} is still the placeholder. Paste your Neon connection string.\n`);
    process.exit(1);
  }
  const host = new URL(url.replace(/^postgres(ql)?:/, "http:")).host;
  return { url, target: `${prod ? "PRODUCTION" : "dev"} (${host})` };
}
