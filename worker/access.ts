/**
 * "Sign up" on the public site: a request-access form, checked by Cloudflare Turnstile, that
 * emails whoever runs Waystrider (SIGNUP_NOTIFY_TO). Nothing is stored.
 */
import { Hono } from "hono";
import { z } from "zod";
import { appUrl } from "./auth";
import { actionEmail, sendEmail } from "./email";
import type { AppEnv, Env } from "./env";

/** Cloudflare's published test keys: the widget always passes. Used on localhost (any hostname works with them). */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA";

const isLocal = (env: Env) => appUrl(env).startsWith("http://localhost");

export function turnstileSiteKey(env: Env) {
  return isLocal(env) ? TURNSTILE_TEST_SITE_KEY : env.TURNSTILE_SITE_KEY || null;
}

export const TEAM_SIZES = ["1–10", "11–50", "51–200", "200+"] as const;

const requestSchema = z.object({
  name: z.string().trim().min(1, "Please tell us your name.").max(120),
  email: z.string().trim().email("That email address doesn't look right.").max(200),
  company: z.string().trim().min(1, "Please tell us your company.").max(160),
  teamSize: z.enum(TEAM_SIZES).optional().or(z.literal("")),
  message: z.string().trim().max(1000).optional().default(""),
  token: z.string().min(1, "Please complete the human check."),
  /** Honeypot: hidden from people, filled in by bots. */
  website: z.string().optional().default(""),
});

async function verifyTurnstile(secret: string, token: string, ip: string | undefined) {
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export const access = new Hono<AppEnv>().post("/access-request", async (c) => {
  const env = c.env;
  const to = env.SIGNUP_NOTIFY_TO || (isLocal(env) ? "requests@localhost" : "");
  const secret = isLocal(env) ? TURNSTILE_TEST_SECRET : env.TURNSTILE_SECRET_KEY || "";
  if (!to || !secret) return c.json({ error: "Requests aren't open yet. Please try again later." }, 503);

  const parsed = requestSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, 400);
  const r = parsed.data;
  if (r.website) return c.json({ ok: true }); // a bot: say thanks, send nothing

  if (!(await verifyTurnstile(secret, r.token, c.req.header("CF-Connecting-IP")))) {
    return c.json({ error: "The human check didn't go through. Please try again." }, 403);
  }

  const lines = [
    `Name: ${r.name}`,
    `Email: ${r.email}`,
    `Company: ${r.company}`,
    `Team size: ${r.teamSize || "not given"}`,
    `What they'd use it for: ${r.message || "not given"}`,
  ];
  const email = actionEmail(
    to,
    `Access request: ${r.name}, ${r.company}`,
    `${r.name} at ${r.company} asked for access to Waystrider.\n\n${lines.join("\n")}`,
    "Invite them from Settings → People",
    `${appUrl(env)}/settings`,
    "Reply to this email to answer them directly.",
  );
  await sendEmail(env, { ...email, replyTo: r.email });
  return c.json({ ok: true });
});
