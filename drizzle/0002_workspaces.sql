CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"inviter_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'editor' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"metadata" text,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"active_organization_id" text,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "allocations" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "baselines" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "brainstorm_notes" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "brainstorm_sessions" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "dependencies" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "facilities" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "facility_blackouts" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "idea_votes" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "ideas" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "initiative_goals" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "initiatives" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "key_results" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "kr_checkins" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "milestones" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "risks" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "scorecards" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "status_reports" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "workstreams" ADD COLUMN "workspace_id" text;--> statement-breakpoint
-- Existing single-workspace data becomes the first workspace. People keep their access:
-- the first admin becomes the owner, everyone else keeps their role. They sign in again
-- with "Forgot password" (email + password) or Microsoft/Google, matched by email.
DO $$
DECLARE
  ws text;
  owner_id integer;
BEGIN
  IF EXISTS (SELECT 1 FROM "users") OR EXISTS (SELECT 1 FROM "initiatives") OR EXISTS (SELECT 1 FROM "goals") OR EXISTS (SELECT 1 FROM "settings") THEN
    ws := replace(gen_random_uuid()::text, '-', '');
    INSERT INTO "organization" (id, name, slug, created_at)
    VALUES (
      ws,
      COALESCE(NULLIF(trim((SELECT value->>'orgName' FROM "settings" WHERE key = 'app')), ''), 'My workspace'),
      'workspace-' || substr(ws, 1, 8),
      now()
    );

    INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
    SELECT replace(gen_random_uuid()::text, '-', ''), COALESCE(NULLIF(u.name, ''), split_part(u.email, '@', 1)), lower(u.email), true, u.created_at, now()
    FROM "users" u;

    owner_id := COALESCE((SELECT min(id) FROM "users" WHERE role = 'admin'), (SELECT min(id) FROM "users"));
    INSERT INTO "member" (id, organization_id, user_id, role, created_at, last_seen_at)
    SELECT replace(gen_random_uuid()::text, '-', ''), ws, nu.id,
           CASE WHEN u.id = owner_id THEN 'owner' WHEN u.role IN ('admin', 'editor', 'viewer') THEN u.role ELSE 'editor' END,
           u.created_at, u.last_seen_at
    FROM "users" u JOIN "user" nu ON nu.email = lower(u.email);

    INSERT INTO "workspace_settings" (workspace_id, value)
    SELECT ws, value FROM "settings" WHERE key = 'app';

    UPDATE "activity" SET workspace_id = ws;
    UPDATE "allocations" SET workspace_id = ws;
    UPDATE "baselines" SET workspace_id = ws;
    UPDATE "brainstorm_notes" SET workspace_id = ws;
    UPDATE "brainstorm_sessions" SET workspace_id = ws;
    UPDATE "comments" SET workspace_id = ws;
    UPDATE "dependencies" SET workspace_id = ws;
    UPDATE "facilities" SET workspace_id = ws;
    UPDATE "facility_blackouts" SET workspace_id = ws;
    UPDATE "goals" SET workspace_id = ws;
    UPDATE "idea_votes" SET workspace_id = ws;
    UPDATE "ideas" SET workspace_id = ws;
    UPDATE "initiative_goals" SET workspace_id = ws;
    UPDATE "initiatives" SET workspace_id = ws;
    UPDATE "key_results" SET workspace_id = ws;
    UPDATE "kr_checkins" SET workspace_id = ws;
    UPDATE "milestones" SET workspace_id = ws;
    UPDATE "resources" SET workspace_id = ws;
    UPDATE "risks" SET workspace_id = ws;
    UPDATE "scorecards" SET workspace_id = ws;
    UPDATE "status_reports" SET workspace_id = ws;
    UPDATE "work_items" SET workspace_id = ws;
    UPDATE "workstreams" SET workspace_id = ws;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "activity" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "allocations" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "baselines" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "brainstorm_notes" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "brainstorm_sessions" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "dependencies" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "facilities" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "facility_blackouts" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "idea_votes" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ideas" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "initiative_goals" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "initiatives" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "key_results" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "kr_checkins" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "milestones" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "resources" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "risks" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "scorecards" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "status_reports" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workstreams" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_user_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "invitation_org_idx" ON "invitation" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "invitation_email_idx" ON "invitation" USING btree ("email");--> statement-breakpoint
CREATE INDEX "member_org_idx" ON "member" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "member_user_idx" ON "member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "baselines" ADD CONSTRAINT "baselines_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brainstorm_notes" ADD CONSTRAINT "brainstorm_notes_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brainstorm_sessions" ADD CONSTRAINT "brainstorm_sessions_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dependencies" ADD CONSTRAINT "dependencies_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facility_blackouts" ADD CONSTRAINT "facility_blackouts_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_votes" ADD CONSTRAINT "idea_votes_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ideas" ADD CONSTRAINT "ideas_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "initiative_goals" ADD CONSTRAINT "initiative_goals_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "initiatives" ADD CONSTRAINT "initiatives_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_results" ADD CONSTRAINT "key_results_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kr_checkins" ADD CONSTRAINT "kr_checkins_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risks" ADD CONSTRAINT "risks_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecards" ADD CONSTRAINT "scorecards_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_reports" ADD CONSTRAINT "status_reports_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workstreams" ADD CONSTRAINT "workstreams_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_ws_idx" ON "activity" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "allocations_ws_idx" ON "allocations" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "baselines_ws_idx" ON "baselines" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "brainstorm_notes_ws_idx" ON "brainstorm_notes" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "brainstorm_sessions_ws_idx" ON "brainstorm_sessions" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "comments_ws_idx" ON "comments" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "dependencies_ws_idx" ON "dependencies" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "facilities_ws_idx" ON "facilities" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "facility_blackouts_ws_idx" ON "facility_blackouts" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "goals_ws_idx" ON "goals" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "idea_votes_ws_idx" ON "idea_votes" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ideas_ws_idx" ON "ideas" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "initiative_goals_ws_idx" ON "initiative_goals" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "initiatives_ws_idx" ON "initiatives" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "key_results_ws_idx" ON "key_results" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "kr_checkins_ws_idx" ON "kr_checkins" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "milestones_ws_idx" ON "milestones" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "resources_ws_idx" ON "resources" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "risks_ws_idx" ON "risks" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "scorecards_ws_idx" ON "scorecards" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "status_reports_ws_idx" ON "status_reports" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "work_items_ws_idx" ON "work_items" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "workstreams_ws_idx" ON "workstreams" USING btree ("workspace_id");