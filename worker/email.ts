import type { Env } from "./env";

export interface Email {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Where replies go (Resend's reply_to). */
  replyTo?: string;
}

/**
 * Emails sent without a provider configured (local development and tests). They are printed
 * to the console so you can click the link, and kept here (latest 50) for tests to read.
 */
export const outbox: Email[] = [];

/**
 * Sends through Resend's HTTP API when RESEND_API_KEY is set; otherwise logs the email.
 * Never throws for a delivery problem: sign-up or invites shouldn't fail because email did.
 */
export async function sendEmail(env: Env, email: Email): Promise<void> {
  if (!env.RESEND_API_KEY) {
    outbox.push(email);
    if (outbox.length > 50) outbox.shift();
    console.log(`\n[email] To: ${email.to}\n[email] Subject: ${email.subject}\n${email.text}\n`);
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM || "Waystrider <onboarding@resend.dev>",
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
    });
    if (!res.ok) console.error(`Email to ${email.to} failed: ${res.status} ${await res.text()}`);
  } catch (e) {
    console.error(`Email to ${email.to} failed:`, e);
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A plain, readable email with one button. */
export function actionEmail(to: string, subject: string, intro: string, action: string, url: string, outro?: string): Email {
  const text = `${intro}\n\n${action}: ${url}\n${outro ? `\n${outro}\n` : ""}`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#16161a;max-width:520px">
<p>${esc(intro).replace(/\n/g, "<br>")}</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#16161a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:4px">${esc(action)}</a></p>
<p style="color:#4a4a52;font-size:13px">Or paste this link into your browser:<br>${esc(url)}</p>
${outro ? `<p style="color:#4a4a52;font-size:13px">${esc(outro)}</p>` : ""}
</div>`;
  return { to, subject, text, html };
}
