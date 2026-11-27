# Waystrider

A roadmapping tool for a technology leader who owns both **software delivery** and **infrastructure / IT**. It covers strategy, goals and OKRs, ideas and brainstorming, prioritisation, a detailed Gantt, resource capacity, and a one-page board summary with a plain on-track / at-risk / off-track signal.

It runs on **Cloudflare Workers** (React front end and Hono API in one Worker) with **Neon Postgres**. Both have free tiers that cover an MVP, so hosting costs nothing.

---

## What's in it

| Area | What you can do |
|---|---|
| **Board summary** | One plan signal, budget-weighted, with the reasons in words. Goal progress, health by workstream, what needs attention (with the latest status note), milestones in the next 90 days, spend against plan to date, capacity, top risks. Print-ready (A4 landscape). |
| **Board update** | A 16:9 slide with just the plan status and each strategic goal, its initiatives and their progress, with completed ones marked. Initiatives linked to sub-goals roll up into their top-level goal. Budget figures can be shown or hidden. **Copy as image** pastes straight into PowerPoint; you can also download a PNG (exported at 2×) or print to a slide-sized PDF. Large portfolios continue onto further slides. |
| **Strategy** | Pick any quarter, half, year or custom range. You get a generated summary paragraph to paste into board papers, where the money goes by goal, a goal × initiative alignment matrix, and how each initiative contributes to each goal (strength and a one-line rationale). Gaps and unlinked work are flagged. |
| **Goals & OKRs** | Goals and sub-goals with weights, owners and dates. Key results have baselines, targets and check-ins with trend lines. |
| **Initiatives** | Filterable, groupable list with CSV export. The detail drawer covers status, health override, capex/opex/actuals, Now/Next/Later, goal links, schedule, people, risks, status updates, comments and an activity log. |
| **Roadmap** | Presentation timeline with swimlanes by workstream, goal or owner, coloured by health, workstream or status. Also a Now / Next / Later board. |
| **Gantt** | Work breakdown with subtasks and milestones. Drag to move, resize or set progress. Drag between bars to create dependencies (FS/SS/FF/SF with lag), with cycle protection. Auto-scheduling pushes successors. Critical path, baselines with ghost bars, week to year zoom, CSV export. |
| **Ideas** | Inbox with voting, scoring on your scorecard, and promote to initiative, park or decline. |
| **Brainstorm** | Sticky-note canvas: clusters, dot-voting (with hidden votes), auto-arrange by cluster, and "send to Ideas". |
| **Prioritize** | Weighted, RICE or WSJF scorecards you can edit. Drag-to-rank, value vs effort bubble chart, Now / Next / Later, and a **cut line** that shows what fits a budget or FTE limit and which goals lose all their funded work. |
| **Resources** | Person × month allocation heatmap (over-allocation in red, click a cell for its breakdown), team capacity against demand, people and rates, unstaffed work. |
| **Phases & facilities** | Work items have a phase. *Build* phases end at "build complete"; other phases need time in a shared **facility** (a lab, test environment, site…) with a capacity and blackout dates. The Gantt and Roadmap hatch facility time and tick the build-complete date, a load strip shows overbooking, and clashes put the initiative at risk. Phase names, colours, and what "build complete" and "facility" are called are all set in Settings (e.g. Alpha / Beta / Training in "Labs", ending at "Code complete"). |
| **Workspaces & people** | Sign up with email and password (or Microsoft / Google). Each organisation gets its own **workspace**; its data is completely separate from every other workspace. Invite people by email as **owner**, **admin**, **editor** or **viewer**, switch between workspaces, and manage members in Settings → People. |
| **Settings** | Organisation name, fiscal year start, currency, on-track thresholds, workstreams, scorecards, people and invitations, baselines, JSON backup and restore, load sample data. |

Also: ⌘K / Ctrl+K command palette, light and dark themes.

---

## 1. Run it locally

You need Node 20 or newer.

```powershell
npm install
copy .dev.vars.example .dev.vars
```

**Quick look, no database.** Set `DATABASE_URL="demo"` in `.dev.vars`, then run `npm run dev`. Open http://localhost:5173. You'll see the sample portfolio, read-only.

**With a real database (Neon, free):**

1. Sign up at [neon.tech](https://neon.tech) and create a project (any region close to you).
2. In the project, create a **branch** called `dev`. The default `main` branch is for production.
3. Open **Connect**, choose branch `dev`, and copy the connection string into `DATABASE_URL` in `.dev.vars`.
4. Create the tables and start the app:
   ```powershell
   npm run db:migrate
   npm run dev
   ```
   When you create your workspace you can tick **Start with a sample portfolio** to explore with realistic data (dates relative to today).

Open http://localhost:5173 and **create an account**. Without an email provider configured, the confirmation email (and later, invitations and password resets) is printed in the terminal running `npm run dev`: click the link there. To skip email confirmation locally, set `REQUIRE_EMAIL_VERIFICATION="false"` in `.dev.vars`.

Sign-up is invite-only by default (`SIGNUP_MODE="invite"`): the very first account can always be created, and after that only people invited to a workspace can sign up. Set `SIGNUP_MODE="open"` to let anyone sign up and create their own workspace.

**With a local Postgres in Docker (offline, no Neon account):**

The app talks to Postgres through Neon's HTTP driver, so `docker-compose.yml` runs two containers: Postgres 17 on port 5432, and a small proxy on port 4444 that speaks Neon's HTTP protocol. Any connection string whose host is `db.localtest.me` is routed to that proxy (see `worker/db/client.ts`). `db.localtest.me` is a public name that resolves to 127.0.0.1.

1. Start Docker Desktop.
2. In `.dev.vars`, set:
   ```
   DATABASE_URL="postgres://postgres:postgres@db.localtest.me:5432/roadmap"
   ```
3. Start the containers, create the tables and load the sample data, then run the app:
   ```powershell
   npm run db:local      # = docker compose up -d --wait, then db:migrate
   npm run dev
   ```

After that, `npm run db:up` and `npm run db:down` start and stop the containers. Data is kept in the `roadmap-pg` Docker volume. `docker compose down -v` deletes it.

Troubleshooting:
- **Port 5432 already in use** (Postgres is installed locally): change the mapping in `docker-compose.yml` to `"5433:5432"`. The app only uses port 4444.
- **Can't connect to `db.localtest.me`:** some company DNS servers refuse names that resolve to 127.0.0.1. Add `127.0.0.1 db.localtest.me` to `C:\Windows\System32\drivers\etc\hosts`.

---

## 2. Deploy to Cloudflare (free)

```powershell
npx wrangler login
```

1. **Production database.** Copy `.prod.vars.example` to `.prod.vars` and paste the Neon **main** branch connection string. Then:
   ```powershell
   npm run db:migrate:prod
   # Sample data can be loaded later per workspace from Settings → Data
   ```
2. **Give the Worker the connection string** (stored encrypted, never in the repo):
   ```powershell
   npx wrangler secret put DATABASE_URL
   ```
3. **Sign-in settings.** Sessions are signed with a secret, and emails need a sender:
   ```powershell
   node -e "console.log(crypto.randomUUID()+crypto.randomUUID())"   # copy the output
   npx wrangler secret put BETTER_AUTH_SECRET                        # paste it
   npx wrangler secret put RESEND_API_KEY                            # from resend.com (free tier)
   ```
   In `wrangler.jsonc`, set `APP_URL` to the app's public address (e.g. `https://waypoint-roadmap.<your-subdomain>.workers.dev`) and `EMAIL_FROM` to a sender on a domain you verified in Resend. Keep `SIGNUP_MODE` as `"invite"` until you want public sign-up.
4. **Deploy:**
   ```powershell
   npm run deploy
   ```
   Open the URL and create your account. On an empty database the first account can always sign up; create your workspace, then invite your team from **Settings → People**.

### Deploy automatically on every push to GitHub (recommended)

Cloudflare **Workers Builds** watches the GitHub repo. Each push to `main` runs the type check and tests, migrates the production database, then deploys. If anything fails, nothing is deployed. The free plan includes 3,000 build minutes a month.

1. Push this repo to GitHub (a private repo is fine).
2. In the Cloudflare dashboard: **Workers & Pages → Create → Import a repository**. Connect GitHub, pick the repo, and keep the project name **`waypoint-roadmap`** (it must match `name` in `wrangler.jsonc`).
3. Build settings:
   | Setting | Value |
   |---|---|
   | Build command | `npm run typecheck && npm test && npm run build` |
   | Deploy command | `npm run db:migrate:prod && npx wrangler deploy` |
   | Build variables and secrets | `DATABASE_URL` (secret) = Neon **main** branch connection string, used to run migrations |
4. Under **Settings → Build → Branch control**, turn **off** builds for non-production branches. Preview versions would share production's database.
5. Deploy. The build log ends with the app's URL. Then, under the Worker's **Settings → Variables and Secrets**, add the secrets `DATABASE_URL` (same string) and `BETTER_AUTH_SECRET` (a long random string, see step 3 above).
6. Set `APP_URL` in `wrangler.jsonc` to that URL, commit and push. From now on every push to `main` deploys.

New migrations reach production on the next push. Your dev database you migrate yourself with `npm run db:migrate`.

**Without an email provider** (no `RESEND_API_KEY`), keep `REQUIRE_EMAIL_VERIFICATION: "false"` in `wrangler.jsonc`. Invite people with **Copy link** in **Settings → People** and send the link yourself. Password-reset links are written to the Worker's logs (**Observability**) instead of emailed.

### Optional: "Continue with Microsoft" and "Continue with Google"

The buttons appear on the sign-in page once the keys are set. An account with the same verified email is the same person, however they sign in.

- **Microsoft (Entra ID):** in the Azure portal, **App registrations → New registration**. Supported account types: *any organisational directory and personal accounts* (or only your own tenant). Redirect URI (Web): `<APP_URL>/api/auth/callback/microsoft`. Then **Certificates & secrets → New client secret**. Set `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` and, to allow only your organisation, `MICROSOFT_TENANT_ID` (otherwise `common`).
- **Google:** in Google Cloud console, **APIs & Services → Credentials → Create OAuth client ID** (Web application). Authorised redirect URI: `<APP_URL>/api/auth/callback/google`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Add them with `npx wrangler secret put <NAME>` for production, and in `.dev.vars` (with `http://localhost:5173` redirect URIs) to try them locally.

### Moving an existing install off Cloudflare Access

Earlier versions used Cloudflare Access for sign-in and had one shared workspace. Migration `0002` turns that into the first workspace: its name comes from Settings, everyone who had signed in keeps their access (the first admin becomes the **owner**; other admins, editors and viewers keep their role), and every goal, initiative and setting moves into it. Then `0003` removes the old user table.

1. Rehearse on a copy first: in Neon, create a branch **from** `dev`, point `.dev.vars` at it, run `npm run db:migrate` and `npm run dev`, and sign in (step 3 below). Check your data is there.
2. Migrate dev, then production (`npm run db:migrate:prod`), and deploy with the sign-in settings above.
3. People sign in with **Forgot password** using the same email (this sets a password the first time), or with Microsoft/Google if enabled.
4. **Turn off Cloudflare Access** for the Worker (Workers & Pages → waypoint-roadmap → Settings → Domains & Routes), otherwise invited people outside your Access policy can't reach the sign-in page.

### What it costs

| Service | Free allowance | Typical use for a leadership team |
|---|---|---|
| Cloudflare Workers | 100,000 requests/day; static assets free and unlimited | Hundreds per day |
| Resend (email) | 3,000 emails/month | Invitations and password resets |
| Neon Postgres | 0.5 GB storage; compute scales to zero when idle | A few MB |

There are no paid add-ons in the stack, and nothing auto-upgrades to a paid plan.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite and the Worker in local workerd, with hot reload |
| `npm run build` / `npm run deploy` | Build, or build and deploy to Cloudflare |
| `npm test` | Unit tests, plus API and database tests on in-process Postgres (PGlite) |
| `npm run typecheck` | TypeScript across the client, Worker and scripts |
| `npm run db:generate` | Generate a new SQL migration after editing `worker/db/schema.ts` |
| `npm run db:migrate` / `db:migrate:prod` | Apply migrations to dev (`.dev.vars`) or prod (`.prod.vars`) |
| `npm run db:seed` / `db:seed:prod` | Load the sample portfolio into a workspace: `-- --workspace <slug>` (optional when there's only one), `-- --empty` to clear it, or `-- --create "Name" --owner you@co.com` to create a workspace. Members are kept. |
| `npm run db:local` | Start the local Docker database, migrate and seed it (first run) |
| `npm run db:up` / `db:down` | Start or stop the local Docker database |

---

## How "on track" is decided

**Initiative.** Compare % complete with % of planned time used: variance = progress − elapsed%.

- Variance below −10 points → **at risk**. Below −25 → **off track**.
- Past the end date and not done → **off track**.
- On hold → **at risk**.
- An owner can override with a reason. Posting a status update can set the override.

**Plan (board summary).** Weighted by budget, counting only active initiatives in the period.

- **Off track** if more than 25% of that budget is off track, or a board-critical milestone has been missed.
- **At risk** if more than 20% is at risk or worse.
- Otherwise **on track**.

All thresholds are editable in Settings.

When an initiative has work items in the Gantt, its dates and progress roll up from them. Progress is weighted by duration.

---

## Project layout

```
worker/            Hono API (one Worker also serves the built SPA)
  index.ts         routes, error handling, demo mode
  auth.ts          sign-in, sessions, workspaces, invitations (Better Auth)
  scope.ts         workspace isolation: which tables, which references, cross-workspace checks
  middleware/auth  current person, workspace and role on every request
  routes/          generic CRUD + special routes (links, votes, baselines, batch, admin)
  db/schema.ts     Drizzle schema (source of truth for migrations)
  data.ts          bootstrap load, export, per-workspace restore (renumbers ids)
  seed.ts          sample portfolio
shared/            logic used by client, server and tests
  health.ts  scoring.ts  schedule.ts (critical path, auto-schedule)  derive.ts (dashboard, strategy, capacity)
src/               React app
  components/      shell, UI primitives, command palette
  features/        one folder per page
drizzle/           generated SQL migrations
tests/             vitest: logic, database, API
```

## Backups

Neon's free tier keeps limited history. Use **Settings → Data → Download backup** before big changes. **Restore from file** replaces the current workspace's planning data with a backup (it can come from any workspace); members and roles are kept.
