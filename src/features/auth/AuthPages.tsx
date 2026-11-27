import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, MailCheck } from "lucide-react";
import { Mark } from "@/components/Mark";
import { Button, Field, Toggle, cx } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { DS_KEY } from "@/lib/data";
import { SOCIAL_LABEL, authClient, must, safeNext, slugFor, useAuthConfig, type Provider } from "@/lib/auth";
import { todayISO } from "@shared/dates";
import type { Role } from "@shared/types";
import { ROLE_HINT, ROLE_LABEL } from "../settings/People";

/* ───────────────────────── Layout ───────────────────────── */

function AuthLayout({ title, sub, children, wide }: { title: ReactNode; sub?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-full overflow-y-auto">
      <div className={cx("m-auto w-full px-5 py-12", wide ? "max-w-[520px]" : "max-w-[400px]")}>
        <Link to="/" className="mb-10 flex items-center gap-2.5">
          <Mark size={22} />
          <span className="display text-[24px] leading-none">Waystrider</span>
        </Link>
        <h1 className="display text-[32px]">{title}</h1>
        {sub && <p className="mt-2 text-[14px] text-ink-2">{sub}</p>}
        <div className="mt-7">{children}</div>
      </div>
    </div>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return children ? <p className="rounded-[var(--radius)] border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">{children}</p> : null;
}

function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[12px] text-ink-3">
      <span className="h-px flex-1 bg-rule" />
      {children}
      <span className="h-px flex-1 bg-rule" />
    </div>
  );
}

/** "Continue with Microsoft / Google". `loginHint` pre-selects that account at the provider. */
function SocialButtons({ next, loginHint, primary }: { next: string; loginHint?: string; primary?: boolean }) {
  const cfg = useAuthConfig();
  const providers = cfg.data?.providers ?? [];
  if (!providers.length) return null;
  const go = (provider: Provider) =>
    authClient.signIn.social({
      provider,
      callbackURL: next,
      newUserCallbackURL: next === "/" ? "/new-workspace" : next,
      errorCallbackURL: `/login?next=${encodeURIComponent(next)}`,
      loginHint,
    });
  return (
    <>
      <div className="space-y-2">
        {providers.map((p, i) => (
          <Button key={p} variant={primary && i === 0 ? "primary" : undefined} className="h-9 w-full" onClick={() => go(p)}>
            Continue with {SOCIAL_LABEL[p]}
          </Button>
        ))}
      </div>
      <Divider>or with email</Divider>
    </>
  );
}

/** Readable text for the ?error= code a Microsoft or Google sign-in comes back with. */
function socialError(code: string | null) {
  switch (code) {
    case null:
      return null;
    case "NOT_INVITED":
      return "That account hasn't been invited. Open the invitation link you were sent and use the same email address.";
    case "EMAIL_UNVERIFIED_BY_PROVIDER":
    case "account_not_linked":
    case "unable_to_link_account":
      return "Microsoft didn't confirm that account's email address, so it can't be used here. Sign in with your email and password instead.";
    case "email_not_found":
      return "That account didn't share an email address. Sign in with your email instead.";
    case "access_denied":
      return "Sign-in was cancelled.";
    default:
      return "Sign-in with that provider didn't work. Try again or use your email.";
  }
}

/** A real <input>, labelled, with the app's field style. */
function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx("field h-9", props.className)} />;
}

/* ───────────────────────── Sign in ───────────────────────── */

export function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const nav = useNavigate();
  const qc = useQueryClient();
  const cfg = useAuthConfig();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(socialError(params.get("error")));
  const [unverified, setUnverified] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await must(authClient.signIn.email({ email: email.trim(), password }));
      qc.removeQueries({ queryKey: DS_KEY });
      nav(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setUnverified((err as { code?: string }).code === "EMAIL_NOT_VERIFIED");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Sign in" sub="Plans, roadmaps and board updates for your technology organisation.">
      <SocialButtons next={next} />
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorLine>{error}</ErrorLine>
        {unverified && (
          <button type="button" className="text-[12.5px] underline" onClick={() => authClient.sendVerificationEmail({ email, callbackURL: next }).then(() => toast.success("Sent. Check your inbox."))}>
            Send the confirmation email again
          </button>
        )}
        <Button type="submit" variant="primary" className="h-9 w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <div className="mt-5 flex justify-between text-[13px] text-ink-2">
        <Link to={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ""}`} className="hover:text-ink hover:underline">
          Forgot password?
        </Link>
        {(cfg.data?.signup === "open" || cfg.data?.firstAccount) && (
          <Link to={`/signup${params.toString() ? `?${params}` : ""}`} className="hover:text-ink hover:underline">
            Create an account
          </Link>
        )}
      </div>
    </AuthLayout>
  );
}

/* ───────────────────────── Sign up ───────────────────────── */

export function SignupPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"), "/new-workspace");
  const invited = params.get("next")?.startsWith("/invite/");
  const cfg = useAuthConfig();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await must(authClient.signUp.email({ name: name.trim(), email: email.trim(), password, callbackURL: next }));
      if ((res as { token?: string | null }).token) {
        qc.removeQueries({ queryKey: DS_KEY });
        nav(next, { replace: true });
      } else setSent(true); // email confirmation required
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout title="Check your inbox" sub={<>We sent a confirmation link to <b>{email}</b>. Open it on this device to finish signing up.</>}>
        <MailCheck size={28} className="text-ink-3" />
        <p className="mt-4 text-[13px] text-ink-2">
          Nothing there?{" "}
          <button type="button" className="underline" onClick={() => authClient.sendVerificationEmail({ email, callbackURL: next }).then(() => toast.success("Sent again"))}>
            Send it again
          </button>{" "}
          or check your spam folder.
        </p>
      </AuthLayout>
    );
  }

  const inviteOnly = cfg.data?.signup === "invite" && !cfg.data.firstAccount && !invited;
  return (
    <AuthLayout title="Create your account" sub={invited ? "You'll join the workspace you were invited to straight after." : "Then set up a workspace for your organisation and invite your team."}>
      {inviteOnly && <p className="mb-4 rounded-[var(--radius)] border border-rule bg-surface-2 px-3 py-2 text-[13px] text-ink-2">Waystrider is invite-only at the moment. If a colleague invited you, use the link in their email.</p>}
      <SocialButtons next={next} />
      <form onSubmit={submit} className="space-y-4">
        <Field label="Your name">
          <Input autoComplete="name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Work email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" hint="At least 10 characters.">
          <Input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorLine>{error}</ErrorLine>
        <Button type="submit" variant="primary" className="h-9 w-full" disabled={busy}>
          {busy ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="mt-5 text-[13px] text-ink-2">
        Already have an account?{" "}
        <Link to={`/login${params.toString() ? `?${params}` : ""}`} className="text-ink underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}

/* ───────────────────────── Password reset ───────────────────────── */

export function ForgotPasswordPage() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const cfg = useAuthConfig();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await authClient.requestPasswordReset({ email: email.trim(), redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    setSent(true);
  };
  return (
    <AuthLayout title="Reset your password" sub={sent ? undefined : "We'll email you a link to choose a new one. This also works if you've never set a password."}>
      {sent && cfg.data?.email === false ? (
        <p className="text-[14px] text-ink-2">
          This site can't send email yet, so the reset link for <b>{email}</b> was written to the server log instead (the terminal running <code className="num">npm run dev</code>, or Workers
          Logs in Cloudflare). Ask whoever runs Waystrider for it. It works for an hour.
        </p>
      ) : sent ? (
        <p className="text-[14px] text-ink-2">
          If there's an account for <b>{email}</b>, a reset link is on its way. It works for an hour.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">
            <Input type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" className="h-9 w-full" disabled={busy}>
            Email me a link
          </Button>
        </form>
      )}
      <p className="mt-5 text-[13px]">
        <Link to="/login" className="text-ink-2 hover:text-ink hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const token = params.get("token");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(params.get("error") ? "That link has expired or was already used. Ask for a new one." : null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError("The two passwords don't match.");
    try {
      await must(authClient.resetPassword({ newPassword: password, token: token! }));
      toast.success("Password changed. Sign in with your new password.");
      nav("/login", { replace: true });
    } catch (err) {
      setError((err as Error).message);
    }
  };
  if (!token) {
    return (
      <AuthLayout title="Link not valid" sub="This reset link is incomplete or has expired.">
        <Link to="/forgot-password" className="text-[13.5px] underline">
          Ask for a new link
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password" hint="At least 10 characters.">
          <Input type="password" autoComplete="new-password" required minLength={10} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Type it again">
          <Input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
        </Field>
        <ErrorLine>{error}</ErrorLine>
        <Button type="submit" variant="primary" className="h-9 w-full">
          Save password
        </Button>
      </form>
    </AuthLayout>
  );
}

/* ───────────────────────── Invitations ───────────────────────── */

type InvitationInfo = { email: string; role: Role; status: string; workspace: string; inviter: string };

export function InvitePage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const session = authClient.useSession();
  const info = useQuery({ queryKey: ["invitation", id], queryFn: () => api.get<InvitationInfo>(`/invitations/${id}`), retry: false });
  const [busy, setBusy] = useState(false);
  const autoJoined = useRef(false);
  const hasSocial = (useAuthConfig().data?.providers.length ?? 0) > 0;
  const here = `/invite/${id}`;
  // Back from "Continue with Microsoft/Google" on this page: join straight away, no extra click.
  const viaSocial = params.get("via") === "social";
  const inv0 = info.data;
  const me0 = session.data?.user;
  const readyToAutoJoin = viaSocial && !!inv0 && inv0.status === "pending" && !!me0 && me0.email.toLowerCase() === inv0.email.toLowerCase();
  useEffect(() => {
    if (readyToAutoJoin && !autoJoined.current) {
      autoJoined.current = true;
      void accept();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyToAutoJoin]);

  if (info.isPending || session.isPending || (readyToAutoJoin && busy)) return <AuthLayout title={readyToAutoJoin ? "Joining…" : "Opening invitation…"}>{null}</AuthLayout>;
  if (info.isError || !info.data) {
    return (
      <AuthLayout title="Invitation not found" sub={info.error instanceof ApiError ? info.error.message : "This link isn't valid."}>
        <Link to="/" className="text-[13.5px] underline">
          Go to Waystrider
        </Link>
      </AuthLayout>
    );
  }
  const inv = info.data;
  const done = inv.status !== "pending";
  const me = session.data?.user;
  const wrongPerson = me && me.email.toLowerCase() !== inv.email.toLowerCase();

  const accept = async () => {
    setBusy(true);
    try {
      const r = await must(authClient.organization.acceptInvitation({ invitationId: id }));
      const orgId = (r as { invitation?: { organizationId?: string } }).invitation?.organizationId;
      if (orgId) await authClient.organization.setActive({ organizationId: orgId });
      qc.removeQueries({ queryKey: DS_KEY });
      toast.success(`Welcome to ${inv.workspace}`);
      nav("/", { replace: true });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={done ? (inv.status === "accepted" ? "Already accepted" : "This invitation has ended") : `Join ${inv.workspace}`}
      sub={done ? (inv.status === "expired" ? `Ask ${inv.inviter} to send a new one.` : undefined) : `${inv.inviter} invited ${inv.email} to the ${inv.workspace} workspace.`}
    >
      {!done && (
        <div className="mb-6 rounded-[var(--radius)] border border-rule bg-surface px-4 py-3">
          <div className="eyebrow">Your role</div>
          <div className="mt-1 text-[15px] font-medium">{ROLE_LABEL[inv.role] ?? inv.role}</div>
          <div className="mt-0.5 text-[12.5px] text-ink-2">{ROLE_HINT[inv.role]}</div>
        </div>
      )}
      {done ? (
        <Link to="/" className="text-[13.5px] underline">
          Go to Waystrider
        </Link>
      ) : !me ? (
        <div className="space-y-2">
          <SocialButtons next={`${here}?via=social`} loginHint={inv.email} primary />
          <Button variant={hasSocial ? undefined : "primary"} className="h-9 w-full" onClick={() => nav(`/signup?next=${encodeURIComponent(here)}&email=${encodeURIComponent(inv.email)}`)}>
            Create your account <ArrowRight size={14} />
          </Button>
          <Button className="h-9 w-full" onClick={() => nav(`/login?next=${encodeURIComponent(here)}&email=${encodeURIComponent(inv.email)}`)}>
            I already have an account
          </Button>
        </div>
      ) : wrongPerson ? (
        <div className="space-y-3 text-[13.5px] text-ink-2">
          <p>
            You're signed in as <b>{me.email}</b>, but this invitation is for <b>{inv.email}</b>.
          </p>
          <Button onClick={() => authClient.signOut().then(() => nav(`/login?next=${encodeURIComponent(here)}&email=${encodeURIComponent(inv.email)}`))}>Sign in as {inv.email}</Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button variant="primary" className="h-9 flex-1" disabled={busy} onClick={accept}>
            {busy ? "Joining…" : `Join ${inv.workspace}`}
          </Button>
          <Button className="h-9" onClick={() => authClient.organization.rejectInvitation({ invitationId: id }).then(() => nav("/"))}>
            Decline
          </Button>
        </div>
      )}
    </AuthLayout>
  );
}

/* ───────────────────────── New workspace ───────────────────────── */

export function NewWorkspacePage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const session = authClient.useSession();
  const [name, setName] = useState("");
  const [sample, setSample] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useQuery({
    queryKey: ["my-invitations"],
    queryFn: () => must(authClient.organization.listUserInvitations()),
    enabled: !!session.data,
  });

  useEffect(() => {
    if (!session.isPending && !session.data) nav(`/login?next=${encodeURIComponent("/new-workspace")}`, { replace: true });
  }, [session.isPending, session.data, nav]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const org = await must(authClient.organization.create({ name: name.trim(), slug: slugFor(name) }));
      await must(authClient.organization.setActive({ organizationId: (org as { id: string }).id }));
      if (sample) await api.post("/admin/sample", { today: todayISO() });
      qc.removeQueries({ queryKey: DS_KEY });
      nav("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const invites = ((pending.data ?? []) as { id: string; organizationName?: string; organizationId: string; status: string }[]).filter((i) => i.status === "pending");

  return (
    <AuthLayout title="Set up a workspace" sub="A workspace holds one organisation's goals, initiatives and plans. You can invite your team next." wide>
      {invites.length > 0 && (
        <div className="mb-6 rounded-[var(--radius)] border border-rule bg-surface px-4 py-3">
          <div className="eyebrow mb-1.5">You've been invited</div>
          {invites.map((i) => (
            <div key={i.id} className="flex items-center justify-between py-1 text-[13.5px]">
              <span>{i.organizationName ?? "A workspace"}</span>
              <Link to={`/invite/${i.id}`} className="underline">
                Open invitation
              </Link>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={create} className="space-y-4">
        <Field label="Organisation name" hint="Usually your company or department, e.g. “Acme Technology”. You can change it later.">
          <Input required autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Toggle checked={sample} onChange={setSample} label="Start with a sample portfolio to explore (you can clear it later)" />
        <ErrorLine>{error}</ErrorLine>
        <Button type="submit" variant="primary" className="h-9 w-full" disabled={busy || !name.trim()}>
          {busy ? "Creating…" : "Create workspace"}
        </Button>
      </form>
      <p className="mt-6 text-[13px] text-ink-3">
        Signed in as {session.data?.user.email}.{" "}
        <button type="button" className="underline hover:text-ink" onClick={() => authClient.signOut().then(() => nav("/login"))}>
          Sign out
        </button>
      </p>
    </AuthLayout>
  );
}
