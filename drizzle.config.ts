import { defineConfig } from "drizzle-kit";

// Only used for `npm run db:generate` (offline SQL generation).
// Migrations are applied by scripts/migrate.ts so no env tooling is needed on Windows.
export default defineConfig({
  schema: "./worker/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
});
