/**
 * Sign-in, sessions, workspaces (Better Auth "organizations"), members and invitations.
 *
 * Compatibility notes (checked with better-auth 1.7.25):
 * - Runs inside the Worker with `nodejs_compat` (already enabled in wrangler.jsonc).
 * - Uses the Drizzle adapter on the same neon-http connection as the rest of the app.
 *   neon-http has no interactive transactions, so the adapter's `transaction` option stays off
 *   (its default) and multi-step writes run sequentially.
 * - A new instance is created per request because configuration comes from the request's env.
 */
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization as organizationPlugin } from "better-auth/plugins/organization";
import { and, count, eq, gt } from "drizzle-orm";
import type { DB } from "./db/client";
import { account, invitation, member, organization, session, user, verification } from "./db/schema";
import { actionEmail, sendEmail } from "./email";
import type { Env } from "./env";
import { initWorkspace } from "./data";
import { ac, roles } from "../shared/roles";

export { roles };


export function appUrl(env: Env) {
  return (env.APP_URL || "http://localhost:5173").replace(/\/+$/, "");
}

/**
 * Whether a new account may be created. Throws a readable APIError if not.
 *
 * - Microsoft or Google sign-up must come with an email the provider has verified. Any Microsoft
 *   tenant admin can set a user's `email` to anything, so an unverified one proves nothing.
 * - In invite-only mode, the email needs a pending invitation (except the very first account).
 */
export async function checkNewUser(db: DB, env: Env, u: { email: string; emailVerified?: boolean | null }, path?: string) {
  const social = !!path && (path.startsWith("/callback/") || path === "/sign-in/social");
  if (social && !u.emailVerified) {
    throw new APIError("FORBIDDEN", {
      code: "EMAIL_UNVERIFIED_BY_PROVIDER",
      message: "That account's email isn't verified by its organisation, so it can't be used to join. Sign up with your email instead.",
    });
  }
  if ((env.SIGNUP_MODE ?? "invite") === "open") return;
  const email = String(u.email).toLowerCase();
  const [{ n: users }] = await db.select({ n: count() }).from(user);
  if (users === 0) return; // the very first account sets the service up
  const [{ n: invites }] = await db
    .select({ n: count() })
    .from(invitation)
    .where(and(eq(invitation.email, email), eq(invitation.status, "pending"), gt(invitation.expiresAt, new Date())));
  if (invites === 0) throw new APIError("FORBIDDEN", { code: "NOT_INVITED", message: "Sign-up is by invitation only. Ask a workspace admin to invite you." });
}

export function createAuth(env: Env, db: DB) {
  const url = appUrl(env);
  // e.g. "Microsoft or Google": the work accounts people can join with, for the invitation email.
  const social = [env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET ? "Microsoft" : "", env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? "Google" : ""].filter(Boolean).join(" or ");

  return betterAuth({
    appName: "Waystrider",
    baseURL: url,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET || (url.startsWith("http://localhost") ? "local-development-secret-change-me-0123456789" : undefined),
    trustedOrigins: [url],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification, organization, member, invitation },
    }),

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION !== "false",
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: u, url: link }) => {
        await sendEmail(env, actionEmail(u.email, "Reset your Waystrider password", "Someone asked to reset the password for your Waystrider account.", "Choose a new password", link, "If that wasn't you, ignore this email; your password won't change."));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Someone who signed up while confirmation was off gets the link when they next sign in.
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user: u, url: link }) => {
        await sendEmail(env, actionEmail(u.email, "Confirm your email for Waystrider", `Welcome to Waystrider${u.name ? `, ${u.name}` : ""}. Confirm your email address to finish signing up.`, "Confirm email", link));
      },
    },

    socialProviders: {
      ...(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET
        ? { microsoft: { clientId: env.MICROSOFT_CLIENT_ID, clientSecret: env.MICROSOFT_CLIENT_SECRET, tenantId: env.MICROSOFT_TENANT_ID || "common" } }
        : {}),
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } } : {}),
    },
    // Same email from another provider = same person, e.g. signing in with Microsoft after being
    // invited by email. Microsoft is deliberately NOT trusted outright: it links only when Microsoft
    // says the email is verified (the verified_primary_email / verified_secondary_email optional
    // claims on the app registration). Google always verifies the emails it hands out.
    account: { accountLinking: { enabled: true, trustedProviders: ["google", "email-password"] } },

    databaseHooks: {
      user: {
        create: {
          before: async (u, ctx) => {
            await checkNewUser(db, env, u, ctx?.path);
          },
        },
      },
    },

    plugins: [
      organizationPlugin({
        ac,
        roles,
        creatorRole: "owner",
        allowUserToCreateOrganization: true,
        invitationExpiresIn: 7 * 24 * 60 * 60,
        cancelPendingInvitationsOnReInvite: true,
        sendInvitationEmail: async ({ id, email, role, organization: org, inviter }) => {
          const who = inviter.user.name || inviter.user.email;
          await sendEmail(
            env,
            actionEmail(
              email,
              `${who} invited you to ${org.name} on Waystrider`,
              `${who} invited you to join the ${org.name} workspace on Waystrider as ${role === "admin" ? "an admin" : `a${role === "editor" ? "n" : ""} ${role}`}.`,
              "Accept invitation",
              `${url}/invite/${id}`,
              `${social ? `You can join with your ${social} work account for ${email}, or set a password. ` : ""}The invitation expires in 7 days.`,
            ),
          );
        },
        organizationHooks: {
          // New workspaces start with default settings and scorecards.
          afterCreateOrganization: async ({ organization: org }) => {
            await initWorkspace(db, org.id, org.name);
          },
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
