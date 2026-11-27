/**
 * Load the sample portfolio into a workspace, clear one, or create one.
 *
 *   npm run db:seed                                   sample data → the only workspace (lists them if there are several)
 *   npm run db:seed -- --workspace acme               sample data → workspace with slug/id "acme"
 *   npm run db:seed -- --workspace acme --empty       clear its planning data (keeps settings, members)
 *   npm run db:seed -- --create "Acme" --owner jo@acme.com   new workspace with that owner (account created if needed)
 *
 * Add --prod to use .prod.vars instead of .dev.vars.
 */
import { eq } from "drizzle-orm";
import { getDb } from "../worker/db/client";
import { initWorkspace, resetWorkspace, restore } from "../worker/data";
import { member, organization, user } from "../worker/db/schema";
import { buildSampleData } from "../worker/seed";
import { todayISO } from "../shared/dates";
import { loadDatabaseUrl } from "./env";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const id = () => crypto.randomUUID().replace(/-/g, "");

const { url, target } = loadDatabaseUrl();
const db = getDb(url);

const createName = arg("create");
if (createName) {
  const email = arg("owner")?.toLowerCase();
  if (!email) {
    console.error("  --create needs --owner <email>");
    process.exit(1);
  }
  let [owner] = await db.select().from(user).where(eq(user.email, email));
  if (!owner) {
    [owner] = await db.insert(user).values({ id: id(), email, name: email.split("@")[0], emailVerified: true }).returning();
    console.log(`Created account ${email}. They sign in with "Forgot password" (or Microsoft/Google if enabled).`);
  }
  const slug = `${createName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace"}-${id().slice(0, 6)}`;
  const [ws] = await db.insert(organization).values({ id: id(), name: createName, slug }).returning();
  await db.insert(member).values({ id: id(), organizationId: ws.id, userId: owner.id, role: "owner" });
  await initWorkspace(db, ws.id, createName);
  console.log(`Created workspace "${createName}" (${slug}) on ${target}, owned by ${email}.`);
  process.exit(0);
}

const key = arg("workspace");
const all = await db.select().from(organization);
const ws = key ? all.find((w) => w.slug === key || w.id === key) : all.length === 1 ? all[0] : undefined;
if (!ws) {
  if (key) console.error(`\n  No workspace with slug or id "${key}".`);
  else if (!all.length) console.error(`\n  ${target} has no workspaces yet. Sign up in the app, or: npm run db:seed -- --create "Name" --owner you@company.com`);
  else console.error(`\n  ${target} has several workspaces; pick one with --workspace <slug>:`);
  for (const w of all) console.log(`    ${w.slug.padEnd(30)} ${w.name}`);
  process.exit(1);
}

const empty = process.argv.includes("--empty");
console.log(`${empty ? "Clearing" : "Loading sample data into"} "${ws.name}" on ${target} (members are kept${empty ? ", and settings" : ""}) …`);
if (empty) await resetWorkspace(db, ws.id);
else {
  const sample = buildSampleData(todayISO());
  await restore(db, ws.id, { ...sample, settings: { ...sample.settings!, orgName: ws.name } });
}
console.log("Done.");
