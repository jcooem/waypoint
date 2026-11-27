import type { DB } from "./db/client";
import type { Auth } from "./auth";
import type { Role } from "../shared/types";

export interface Env {
  DATABASE_URL: string;
  /** Long random string used to sign sessions: `npx wrangler secret put BETTER_AUTH_SECRET`. */
  BETTER_AUTH_SECRET?: string;
  /** Public address of the app, e.g. https://waystrider.com (http://localhost:5173 locally). */
  APP_URL?: string;
  /** "open": anyone can sign up. "invite" (default): only invited emails, plus the very first account. */
  SIGNUP_MODE?: string;
  /** "false" lets people sign in before confirming their email (local development only). */
  REQUIRE_EMAIL_VERIFICATION?: string;
  /** Resend API key for sending email. Without it, emails are printed to the console. */
  RESEND_API_KEY?: string;
  /** e.g. "Waystrider <noreply@waystrider.com>" (a domain verified in Resend). */
  EMAIL_FROM?: string;
  /** Optional "Continue with Microsoft". */
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  /** Entra tenant id to allow only your organisation, or "common" (default) for any work/personal account. */
  MICROSOFT_TENANT_ID?: string;
  /** Optional "Continue with Google". */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Cloudflare Turnstile (human check on the "Sign up" request form). The site key is public. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Where "Sign up" access requests are emailed. A secret, so the address stays out of the repo. */
  SIGNUP_NOTIFY_TO?: string;
}

/** The signed-in person in the current workspace. */
export interface Me {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  memberId: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
}

export interface AppVars {
  db: DB;
  auth: Auth;
  user: Me;
  ws: Workspace;
}

export type AppEnv = { Bindings: Env; Variables: AppVars };
