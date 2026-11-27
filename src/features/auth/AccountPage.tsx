import { useState } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DS_KEY, useDS } from "@/lib/data";
import { SOCIAL_LABEL, authClient, must, useAuthConfig, type Provider } from "@/lib/auth";
import { Button, CommitInput, Field, PageHeader, Section } from "@/components/ui";
import { ROLE_LABEL } from "../settings/People";

export function AccountPage() {
  const ds = useDS();
  const qc = useQueryClient();
  const nav = useNavigate();
  const cfg = useAuthConfig();
  const accounts = useQuery({ queryKey: ["accounts"], queryFn: () => must(authClient.listAccounts()) });
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);

  const linked = new Set(((accounts.data ?? []) as { providerId: string }[]).map((a) => a.providerId));
  const hasPassword = linked.has("credential");

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await must(authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true }));
      toast.success("Password changed. Other devices have been signed out.");
      setCurrent("");
      setNext("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await authClient.signOut();
    qc.clear();
    nav("/login", { replace: true });
  };

  return (
    <div className="mx-auto max-w-[720px] px-5 py-6 md:px-8">
      <PageHeader eyebrow="You" title="Account" sub={`${ds.me.email} · ${ROLE_LABEL[ds.me.role]} in ${ds.workspace.name}`} actions={<Button onClick={signOut}>Sign out</Button>} />
      <div className="space-y-12 pb-16">
        <Section title="Profile">
          <Field label="Name" hint="Shown to people in your workspaces.">
            <CommitInput
              className="field max-w-[360px]"
              value={ds.me.name ?? ""}
              onCommit={(v) =>
                v.trim() &&
                v.trim() !== ds.me.name &&
                must(authClient.updateUser({ name: v.trim() }))
                  .then(() => qc.invalidateQueries({ queryKey: DS_KEY }))
                  .then(() => toast.success("Name saved"))
                  .catch((e) => toast.error((e as Error).message))
              }
            />
          </Field>
        </Section>

        <Section title="Password">
          {hasPassword ? (
            <form onSubmit={changePassword} className="max-w-[360px] space-y-3">
              <Field label="Current password">
                <input className="field" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
              </Field>
              <Field label="New password" hint="At least 10 characters. Other devices will be signed out.">
                <input className="field" type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
              </Field>
              <Button type="submit" disabled={busy}>
                Change password
              </Button>
            </form>
          ) : (
            <div className="text-[13px] text-ink-2">
              You sign in with {[...linked].map((p) => SOCIAL_LABEL[p as Provider] ?? p).join(" or ") || "a provider"} and have no password.{" "}
              <button
                type="button"
                className="underline"
                onClick={() => authClient.requestPasswordReset({ email: ds.me.email, redirectTo: `${window.location.origin}/reset-password` }).then(() => toast.success("Check your email for a link to set a password."))}
              >
                Set one by email
              </button>
              .
            </div>
          )}
        </Section>

        {(cfg.data?.providers.length ?? 0) > 0 && (
          <Section title="Sign-in methods">
            <ul className="divide-y divide-rule border-y border-rule">
              {(cfg.data?.providers ?? []).map((p) => (
                <li key={p} className="flex items-center justify-between py-2 text-[13.5px]">
                  <span>{SOCIAL_LABEL[p]}</span>
                  {linked.has(p) ? (
                    <span className="text-[12.5px] text-good">Connected</span>
                  ) : (
                    <Button size="sm" onClick={() => authClient.linkSocial({ provider: p, callbackURL: "/account" })}>
                      Connect
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </div>
  );
}
