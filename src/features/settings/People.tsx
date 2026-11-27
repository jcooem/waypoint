import { useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link2, Mail, RotateCw, Trash2, UserPlus, X } from "lucide-react";
import type { Role, User } from "@shared/types";
import { fmtDate } from "@shared/dates";
import { DS_KEY, isManager, useDS } from "@/lib/data";
import { authClient, must, useAuthConfig } from "@/lib/auth";
import { relTime } from "@/lib/format";
import { Avatar, Button, Section, Select, Tip, cx } from "@/components/ui";

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", editor: "Editor", viewer: "Viewer" };
export const ROLE_HINT: Record<Role, string> = {
  owner: "Everything, including making other owners. A workspace always keeps at least one.",
  admin: "Plans, settings, people and invitations, import and reset.",
  editor: "Creates and changes all planning data.",
  viewer: "Sees everything, changes nothing. Good for board members.",
};

/** Members of the workspace, their roles, and invitations. */
/** The link an invited person opens to join. Shareable by hand when the site can't send email. */
const inviteLink = (id: string) => `${window.location.origin}/invite/${id}`;

async function copyInviteLink(id: string, email: string) {
  try {
    await navigator.clipboard.writeText(inviteLink(id));
    toast.success(`Link for ${email} copied. Send it to them; it expires in 7 days.`);
  } catch {
    window.prompt(`Copy this link and send it to ${email}:`, inviteLink(id));
  }
}

export function People() {
  const ds = useDS();
  const qc = useQueryClient();
  const nav = useNavigate();
  const emailOn = useAuthConfig().data?.email ?? true;
  const manager = isManager(ds);
  const iAmOwner = ds.me.role === "owner";
  const owners = ds.users.filter((u) => u.role === "owner").length;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [busy, setBusy] = useState(false);
  const orgId = ds.workspace.id;
  const refresh = () => qc.invalidateQueries({ queryKey: DS_KEY });

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast.success(ok);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!to) return;
    if (ds.users.some((u) => u.email === to)) return toast.error(`${to} is already in this workspace.`);
    setBusy(true);
    try {
      const inv = await must(authClient.organization.inviteMember({ email: to, role, organizationId: orgId }));
      const id = (inv as { id?: string } | null)?.id;
      toast.success(emailOn ? `Invitation sent to ${to}` : `Invitation created for ${to}. Copy the link and send it to them.`, {
        action: id ? { label: "Copy link", onClick: () => void copyInviteLink(id, to) } : undefined,
        duration: emailOn ? 4000 : 12000,
      });
      setEmail("");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
    setBusy(false);
  };

  const roleOptions = (u: User) =>
    (["owner", "admin", "editor", "viewer"] as Role[]).filter((r) => r !== "owner" || iAmOwner || u.role === "owner").map((r) => ({ value: r, label: ROLE_LABEL[r] }));

  const canChange = (u: User) => manager && u.id !== ds.me.id && (u.role !== "owner" || iAmOwner);

  return (
    <Section title="People" aside={ds.demo ? "Demo mode" : `${ds.users.length} ${ds.users.length === 1 ? "member" : "members"}`}>
      <p className="mb-3 max-w-[70ch] text-[13px] text-ink-2">
        Everyone here can see this workspace’s plans. {ROLE_LABEL.owner}s and {ROLE_LABEL.admin.toLowerCase()}s manage people and settings; {ROLE_LABEL.editor.toLowerCase()}s change plans; {ROLE_LABEL.viewer.toLowerCase()}s only read.
      </p>

      <ul className="divide-y divide-rule border-y border-rule">
        {ds.users.map((u) => (
          <li key={u.id} className="grid grid-cols-[1fr_auto_140px_32px] items-center gap-3 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar name={u.name ?? u.email} size={26} />
              <div className="min-w-0">
                <div className="truncate text-[13.5px]">
                  {u.name ?? u.email} {u.id === ds.me.id && <span className="text-[12px] text-ink-3">(you)</span>}
                </div>
                <div className="truncate text-[12px] text-ink-3">{u.email}</div>
              </div>
            </div>
            <span className="text-[12px] text-ink-3">{u.lastSeenAt ? `seen ${relTime(u.lastSeenAt)}` : "not seen yet"}</span>
            <Tip content={ROLE_HINT[u.role]} side="left">
              <span>
                <Select
                  value={u.role}
                  onChange={(v) =>
                    v && v !== u.role && run(() => must(authClient.organization.updateMemberRole({ memberId: u.memberId!, role: v, organizationId: orgId })), `${u.name ?? u.email} is now ${ROLE_LABEL[v as Role].toLowerCase()}`)
                  }
                  options={roleOptions(u)}
                  disabled={!canChange(u)}
                />
              </span>
            </Tip>
            {canChange(u) ? (
              <Button
                size="iconSm"
                variant="quiet"
                aria-label={`Remove ${u.email}`}
                onClick={() =>
                  confirm(`Remove ${u.name ?? u.email} from ${ds.workspace.name}? They lose access straight away.`) &&
                  run(() => must(authClient.organization.removeMember({ memberIdOrEmail: u.memberId!, organizationId: orgId })), `Removed ${u.email}`)
                }
              >
                <Trash2 size={13} />
              </Button>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>

      {manager && !ds.demo && (
        <form onSubmit={invite} className="mt-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1">
            <Mail size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input className="field pl-8" type="email" required placeholder="colleague@company.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to invite" />
          </div>
          <div className="w-[130px]">
            <Select value={role} onChange={(v) => v && setRole(v as Role)} options={(["admin", "editor", "viewer"] as Role[]).concat(iAmOwner ? ["owner"] : []).map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
          </div>
          <Button type="submit" variant="primary" disabled={busy}>
            <UserPlus size={14} /> {busy ? "Inviting…" : "Invite"}
          </Button>
          <p className="w-full text-[12px] text-ink-3">
            {ROLE_HINT[role]} {emailOn ? "They’ll get an email with a link; it expires in 7 days." : "This site can’t send email yet: copy the invitation link and send it to them yourself. It expires in 7 days."}
          </p>
        </form>
      )}

      {manager && ds.invitations.length > 0 && (
        <div className="mt-5">
          <div className="eyebrow mb-1.5">Invited, not yet joined</div>
          <ul className="divide-y divide-rule border-y border-rule">
            {ds.invitations.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate">{i.email}</span>
                <span className="text-[12px] text-ink-3">{ROLE_LABEL[i.role] ?? i.role}</span>
                <span className="w-[110px] text-right text-[12px] text-ink-3">expires {fmtDate(i.expiresAt.slice(0, 10), false)}</span>
                <Button size="sm" variant="ghost" aria-label={`Copy invitation link for ${i.email}`} onClick={() => void copyInviteLink(i.id, i.email)}>
                  <Link2 size={12} /> Copy link
                </Button>
                <Tip content={emailOn ? "Send again (and extend 7 days)" : "Extend 7 days (same link)"}>
                  <Button size="iconSm" variant="quiet" aria-label={`Resend to ${i.email}`} onClick={() => run(() => must(authClient.organization.inviteMember({ email: i.email, role: i.role, organizationId: orgId, resend: true })), emailOn ? `Sent again to ${i.email}` : `Extended for 7 days`)}>
                    <RotateCw size={12} />
                  </Button>
                </Tip>
                <Tip content="Cancel invitation">
                  <Button size="iconSm" variant="quiet" aria-label={`Cancel invitation to ${i.email}`} onClick={() => run(() => must(authClient.organization.cancelInvitation({ invitationId: i.id })), "Invitation cancelled")}>
                    <X size={13} />
                  </Button>
                </Tip>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!ds.demo && (
        <div className={cx("mt-5 flex items-center gap-3 text-[12.5px] text-ink-3")}>
          <Button
            variant="ghost"
            disabled={ds.me.role === "owner" && owners <= 1}
            onClick={() =>
              confirm(`Leave ${ds.workspace.name}? You'll need a new invitation to come back.`) &&
              run(async () => {
                await must(authClient.organization.leave({ organizationId: orgId }));
                qc.removeQueries({ queryKey: DS_KEY });
                nav("/");
              }, `You left ${ds.workspace.name}`)
            }
          >
            Leave workspace
          </Button>
          {ds.me.role === "owner" && owners <= 1 && <span>You’re the only owner. Make someone else an owner first.</span>}
        </div>
      )}
    </Section>
  );
}
