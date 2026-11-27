import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { diffDays, fmtDate, fmtRange, todayISO } from "@shared/dates";
import { HEALTH_LABEL } from "@shared/health";
import type { Health } from "@shared/types";
import { useDS, useInitiatives, useMutations, usePhases, canEdit } from "@/lib/data";
import { useInitiativeDrawer } from "@/lib/hooks";
import { api } from "@/lib/api";
import { money, moneyFull, num, relTime, STATUS_LABEL } from "@/lib/format";
import {
  Avatar,
  Button,
  CommitInput,
  Drawer,
  DrawerClose,
  Field,
  HEALTH_COLOR,
  HealthLabel,
  HealthMark,
  Menu,
  Meter,
  Select,
  Tabs,
  Tag,
  Toggle,
  confirmDelete,
  cx,
} from "@/components/ui";

type Tab = "overview" | "goals" | "schedule" | "people" | "risks" | "updates" | "discussion";

const STATUS_OPTS = Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }));
const HEALTH_OPTS: { value: Health; label: string }[] = (["on_track", "at_risk", "off_track"] as Health[]).map((h) => ({ value: h, label: HEALTH_LABEL[h] }));

export function InitiativeDrawer() {
  const { openId, close } = useInitiativeDrawer();
  const inits = useInitiatives();
  const ini = inits.find((i) => i.id === openId);
  return (
    <Drawer open={!!ini} onOpenChange={(o) => !o && close()} label={ini?.title ?? "Initiative"}>
      {ini && <DrawerBody id={ini.id} />}
    </Drawer>
  );
}

function DrawerBody({ id }: { id: number }) {
  const ds = useDS();
  const inits = useInitiatives();
  const ini = inits.find((i) => i.id === id)!;
  const m = useMutations();
  const { close } = useInitiativeDrawer();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "overview";
  const setTab = (t: Tab) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set("tab", t);
        return n;
      },
      { replace: true },
    );
  const editable = canEdit(ds);
  const up = (patch: Record<string, unknown>) => m.update("initiatives", id, patch as any);

  const counts = {
    goals: ini.goalLinks.length,
    schedule: ds.workItems.filter((w) => w.initiativeId === id).length,
    people: ds.allocations.filter((a) => a.initiativeId === id).length,
    risks: ds.risks.filter((r) => r.initiativeId === id && r.status !== "closed").length,
    updates: ds.statusReports.filter((r) => r.initiativeId === id).length,
  };

  return (
    <>
      {/* Header */}
      <div className="border-b border-rule px-6 pb-0 pt-4">
        <div className="mb-2 flex items-center gap-2 text-[12px] text-ink-3">
          <span className="num">#{ini.id}</span>
          {ini.workstream && <Tag color={ini.workstream.color}>{ini.workstream.name}</Tag>}
          <div className="ml-auto flex items-center gap-1">
            <Menu
              trigger={
                <Button variant="ghost" size="icon" aria-label="More">
                  <MoreHorizontal size={15} />
                </Button>
              }
              items={[
                { label: "Open in Gantt", onSelect: () => (window.location.href = `/gantt?focus=${id}`) },
                { label: ini.boardVisible ? "Hide from board summary" : "Show on board summary", onSelect: () => up({ boardVisible: !ini.boardVisible }), disabled: !editable },
                "sep",
                {
                  label: "Delete initiative",
                  danger: true,
                  disabled: !editable,
                  onSelect: async () => {
                    if (confirmDelete(`“${ini.title}” and its work items`)) {
                      close();
                      await m.remove("initiatives", id);
                    }
                  },
                },
              ]}
            />
            <DrawerClose asChild>
              <Button variant="ghost" size="icon" aria-label="Close">
                <X size={15} />
              </Button>
            </DrawerClose>
          </div>
        </div>
        <CommitInput
          value={ini.title}
          onCommit={(v) => v.trim() && up({ title: v.trim() })}
          className="field-bare -ml-1.5 h-auto py-0.5 font-serif text-[28px] leading-tight"
          disabled={!editable}
          aria-label="Title"
        />
        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
          <Stat label="Health">
            <HealthLabel health={ini.hr.health} />
          </Stat>
          <Stat label="Progress">
            <div className="flex items-center gap-2">
              <span className="num text-[13px]">{ini.pct}%</span>
              <Meter value={ini.pct} marker={ini.hr.expected} tone={ini.hr.health ?? "ink"} className="max-w-[80px]" />
            </div>
          </Stat>
          <Stat label="Dates">
            <span className="num text-[12.5px]">{fmtRange(ini.start, ini.end)}</span>
          </Stat>
          <Stat label="Budget">
            <span className="num text-[12.5px]">
              {money(ini.actualCost)} <span className="text-ink-3">/ {money(ini.budget)}</span>
            </span>
          </Stat>
        </div>
        <p className="mt-2 text-[12.5px] text-ink-3">{ini.hr.reason}</p>
        <div className="mt-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "overview", label: "Overview" },
              { value: "goals", label: "Goals", count: counts.goals },
              { value: "schedule", label: "Schedule", count: counts.schedule },
              { value: "people", label: "People", count: counts.people },
              { value: "risks", label: "Risks", count: counts.risks },
              { value: "updates", label: "Updates", count: counts.updates },
              { value: "discussion", label: "Discussion" },
            ]}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        {tab === "overview" && <Overview id={id} />}
        {tab === "goals" && <GoalsTab id={id} />}
        {tab === "schedule" && <ScheduleTab id={id} />}
        {tab === "people" && <PeopleTab id={id} />}
        {tab === "risks" && <RisksTab id={id} />}
        {tab === "updates" && <UpdatesTab id={id} />}
        {tab === "discussion" && <Discussion id={id} />}
      </div>
    </>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="eyebrow mb-0.5">{label}</div>
      {children}
    </div>
  );
}

/* ───────── Overview ───────── */
function Overview({ id }: { id: number }) {
  const ds = useDS();
  const ini = useInitiatives().find((i) => i.id === id)!;
  const m = useMutations();
  const ph = usePhases();
  const ed = !canEdit(ds);
  const up = (patch: Record<string, unknown>) => m.update("initiatives", id, patch as any);
  const owners = useMemo(() => [...new Set([...ds.resources.map((r) => r.name), ...ds.initiatives.map((i) => i.owner).filter(Boolean)])] as string[], [ds]);

  return (
    <div className="space-y-5">
      <Field label="Summary" hint="One or two sentences. Shown on the roadmap and board summary.">
        <CommitInput multiline rows={2} value={ini.summary} onCommit={(v) => up({ summary: v || null })} disabled={ed} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Status">
          <Select value={ini.status} onChange={(v) => v && up({ status: v, ...(v === "done" ? { progress: 100 } : {}) })} options={STATUS_OPTS} disabled={ed} />
        </Field>
        <Field label="Workstream">
          <Select value={ini.workstreamId} onChange={(v) => up({ workstreamId: v })} options={ds.workstreams.map((w) => ({ value: w.id, label: w.name }))} placeholder="None" disabled={ed} />
        </Field>
        <Field label="Owner">
          <CommitInput value={ini.owner} onCommit={(v) => up({ owner: v || null })} disabled={ed} placeholder="Name" list="owners" />
          <datalist id="owners">{owners.map((o) => <option key={o} value={o} />)}</datalist>
        </Field>
        <Field label="Now / Next / Later">
          <Select value={ini.bucket} onChange={(v) => up({ bucket: v })} options={[{ value: "now", label: "Now" }, { value: "next", label: "Next" }, { value: "later", label: "Later" }]} placeholder="Not placed" disabled={ed} />
        </Field>
        <Field label="Start" hint={ini.rolledUp ? "Rolled up from work items" : undefined}>
          <CommitInput type="date" value={ini.rolledUp ? ini.start : ini.startDate} onCommit={(v) => up({ startDate: v || null })} disabled={ed || ini.rolledUp} />
        </Field>
        <Field label="End" hint={ini.rolledUp ? "Rolled up from work items" : undefined}>
          <CommitInput type="date" value={ini.rolledUp ? ini.end : ini.endDate} onCommit={(v) => up({ endDate: v || null })} disabled={ed || ini.rolledUp} />
        </Field>
        <Field label="Progress %" hint={ini.rolledUp ? `Weighted from ${ini.itemCount} work items` : undefined}>
          <CommitInput type="number" min={0} max={100} value={ini.pct} onCommit={(v) => up({ progress: Math.max(0, Math.min(100, Number(v) || 0)) })} disabled={ed || ini.rolledUp} />
        </Field>
        <Field label="Health override" hint="Leave on Automatic unless you know something the dates don’t.">
          <Select
            value={ini.healthOverride as Health | null}
            onChange={(v) => up({ healthOverride: v, ...(v ? {} : { healthReason: null }) })}
            options={HEALTH_OPTS}
            placeholder="Automatic"
            disabled={ed}
          />
        </Field>
      </div>
      {ini.healthOverride && (
        <Field label="Why?">
          <CommitInput value={ini.healthReason} onCommit={(v) => up({ healthReason: v || null })} disabled={ed} placeholder="e.g. Vendor slipped delivery by 3 weeks" />
        </Field>
      )}

      {ini.facilityStart && (
        <div className="rule-t pt-4">
          <div className="eyebrow mb-3">
            {ph.buildComplete} vs {ph.fac.singular.toLowerCase()} time
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Stat label={ph.buildComplete}>
              <div className="num text-[14px]">{fmtDate(ini.buildComplete) || "—"}</div>
            </Stat>
            <Stat label={`${ph.fac.singular} from`}>
              <div className="num text-[14px]">{fmtDate(ini.facilityStart)}</div>
            </Stat>
            <Stat label={`${ph.fac.singular} done`}>
              <div className="num text-[14px]">{fmtDate(ini.facilityDone)}</div>
            </Stat>
          </div>
          {ini.buildComplete && ini.facilityDone && (
            <p className="mt-2 text-[12.5px] text-ink-3">
              {diffDays(ini.facilityDone, ini.buildComplete) > 0
                ? `${Math.round(diffDays(ini.facilityDone, ini.buildComplete) / 7)} weeks between ${ph.buildComplete.toLowerCase()} and the end of ${ph.fac.singular.toLowerCase()} work.`
                : null}{" "}
              Set phases and bookings on the Gantt.
            </p>
          )}
          {ini.facilityIssues.length > 0 && (
            <ul className="mt-2 space-y-1">
              {ini.facilityIssues.map((x, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[12.5px] text-bad">
                  <span className="mt-[5px] h-[6px] w-[6px] shrink-0 bg-bad" />
                  {x.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="rule-t pt-4">
        <div className="eyebrow mb-3">Money</div>
        <div className="grid grid-cols-3 gap-4">
          <Field label="Capex budget">
            <CommitInput type="number" min={0} value={ini.budgetCapex} onCommit={(v) => up({ budgetCapex: Number(v) || 0 })} disabled={ed} />
          </Field>
          <Field label="Opex budget">
            <CommitInput type="number" min={0} value={ini.budgetOpex} onCommit={(v) => up({ budgetOpex: Number(v) || 0 })} disabled={ed} />
          </Field>
          <Field label="Actual to date">
            <CommitInput type="number" min={0} value={ini.actualCost} onCommit={(v) => up({ actualCost: Number(v) || 0 })} disabled={ed} />
          </Field>
        </div>
        <div className="mt-2 text-[12px] text-ink-3">
          Total {moneyFull(ini.budget)} · {ini.budget ? Math.round((ini.actualCost / ini.budget) * 100) : 0}% spent · people cost from allocations {money(ini.allocatedCost)} ({num(ini.fteMonths, 1)} FTE-months)
        </div>
      </div>

      <Field label="Detail">
        <CommitInput multiline rows={5} value={ini.description} onCommit={(v) => up({ description: v || null })} disabled={ed} placeholder="Scope, approach, what's out of scope…" />
      </Field>

      <TagEditor tags={ini.tags} onChange={(tags) => up({ tags })} disabled={ed} />

      <Toggle checked={ini.boardVisible} onChange={(v) => up({ boardVisible: v })} label="Include in board summary" />
    </div>
  );
}

function TagEditor({ tags, onChange, disabled }: { tags: string[]; onChange: (t: string[]) => void; disabled?: boolean }) {
  const [v, setV] = useState("");
  return (
    <Field label="Tags">
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <Tag key={t} onRemove={disabled ? undefined : () => onChange(tags.filter((x) => x !== t))}>
            {t}
          </Tag>
        ))}
        {!disabled && (
          <input
            className="field-bare h-[22px] w-32 text-[12px]"
            placeholder="Add tag…"
            value={v}
            onChange={(e) => setV(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && v.trim()) {
                e.preventDefault();
                if (!tags.includes(v.trim().toLowerCase())) onChange([...tags, v.trim().toLowerCase()]);
                setV("");
              }
            }}
          />
        )}
      </div>
    </Field>
  );
}

/* ───────── Goals ───────── */
function GoalsTab({ id }: { id: number }) {
  const ds = useDS();
  const ini = useInitiatives().find((i) => i.id === id)!;
  const m = useMutations();
  const ed = !canEdit(ds);
  const unlinked = ds.goals.filter((g) => !ini.goalLinks.some((l) => l.goal.id === g.id) && g.status !== "dropped");

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-2">
        Say how this initiative moves each goal. The strength and the one-line rationale appear on the Strategy page and in board papers.
      </p>
      {ini.goalLinks.length === 0 && <div className="border border-dashed border-rule-strong px-4 py-5 text-[13px] text-ink-2">Not linked to any goal yet. Unlinked work shows up as a gap on the Strategy page.</div>}
      {ini.goalLinks.map((l) => (
        <div key={l.goal.id} className="border-b border-rule pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="text-[14px] font-medium">{l.goal.title}</div>
            {!ed && (
              <Button variant="quiet" size="iconSm" aria-label="Unlink goal" onClick={() => m.unlinkGoal(id, l.goal.id)}>
                <X size={13} />
              </Button>
            )}
          </div>
          <div className="mt-2 flex items-center gap-3">
            <span className="text-[12px] text-ink-3">Contribution</span>
            <div className="flex gap-1">
              {[1, 2, 3].map((s) => (
                <button
                  key={s}
                  disabled={ed}
                  type="button"
                  onClick={() => m.linkGoal({ initiativeId: id, goalId: l.goal.id, strength: s, rationale: l.rationale })}
                  className={cx("h-6 rounded-[3px] border px-2 text-[12px]", l.strength === s ? "border-ink bg-ink text-bg" : "border-rule-strong text-ink-2 hover:border-ink-3")}
                >
                  {["", "Supporting", "Significant", "Primary"][s]}
                </button>
              ))}
            </div>
          </div>
          <CommitInput
            className="field mt-2"
            value={l.rationale}
            placeholder="How does this move the goal? e.g. “Removes $38k/month in hosting”"
            onCommit={(v) => m.linkGoal({ initiativeId: id, goalId: l.goal.id, strength: l.strength, rationale: v || null })}
            disabled={ed}
          />
        </div>
      ))}
      {!ed && unlinked.length > 0 && (
        <Select
          value={null}
          onChange={(gid) => gid && m.linkGoal({ initiativeId: id, goalId: gid, strength: 2, rationale: null })}
          options={unlinked.map((g) => ({ value: g.id, label: g.title }))}
          placeholder="+ Link to a goal…"
          className="field max-w-[360px]"
        />
      )}
    </div>
  );
}

/* ───────── Schedule ───────── */
function ScheduleTab({ id }: { id: number }) {
  const ds = useDS();
  const items = ds.workItems.filter((w) => w.initiativeId === id);
  const ms = ds.milestones.filter((x) => x.initiativeId === id);
  const res = new Map(ds.resources.map((r) => [r.id, r.name]));
  const m = useMutations();
  const today = todayISO();
  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="eyebrow">Work items</div>
          <Link to={`/gantt?focus=${id}`} className="inline-flex items-center gap-1 text-[12.5px] text-ink-2 hover:text-ink">
            Edit in Gantt <ExternalLink size={12} />
          </Link>
        </div>
        {items.length === 0 ? (
          <div className="border border-dashed border-rule-strong px-4 py-5 text-[13px] text-ink-2">
            No work items. The initiative’s own dates and progress are used. Break it down in the Gantt to get roll-ups and a critical path.
          </div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Dates</th>
                <th>Who</th>
                <th className="text-right">Done</th>
              </tr>
            </thead>
            <tbody>
              {items.map((w) => (
                <tr key={w.id}>
                  <td className={cx(!!w.parentId && "pl-6")}>
                    {w.kind === "milestone" ? "◆ " : ""}
                    {w.title}
                  </td>
                  <td className="num whitespace-nowrap text-[12px] text-ink-2">{w.kind === "milestone" ? fmtDate(w.endDate) : fmtRange(w.startDate, w.endDate)}</td>
                  <td className="text-[12.5px] text-ink-2">{w.resourceId ? res.get(w.resourceId) : "—"}</td>
                  <td className={cx("num text-right text-[12px]", w.endDate < today && w.progress < 100 && "text-bad")}>{w.progress}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="eyebrow">Milestones</div>
          {canEdit(ds) && (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => m.create("milestones", { title: "New milestone", date: today, initiativeId: id, kind: "release", workstreamId: ds.initiatives.find((i) => i.id === id)?.workstreamId ?? null })}
            >
              <Plus size={13} /> Add
            </Button>
          )}
        </div>
        {ms.length === 0 && <div className="text-[13px] text-ink-3">None.</div>}
        {ms.map((x) => (
          <div key={x.id} className="grid grid-cols-[1fr_130px_auto_auto] items-center gap-2 border-b border-rule py-1.5">
            <CommitInput className="field-bare" value={x.title} onCommit={(v) => m.update("milestones", x.id, { title: v })} />
            <CommitInput className="field-bare num text-[12px]" type="date" value={x.date} onCommit={(v) => v && m.update("milestones", x.id, { date: v })} />
            <Toggle checked={x.boardCritical} onChange={(v) => m.update("milestones", x.id, { boardCritical: v })} label="Board-critical" />
            <div className="flex items-center gap-1">
              {x.achievedDate ? (
                <Button size="sm" variant="quiet" onClick={() => m.update("milestones", x.id, { achievedDate: null })} title="Mark not achieved">
                  <span className="text-good">Hit {fmtDate(x.achievedDate, false)}</span>
                </Button>
              ) : (
                <Button size="sm" variant="quiet" onClick={() => m.update("milestones", x.id, { achievedDate: today })}>
                  Mark hit
                </Button>
              )}
              <Button size="iconSm" variant="quiet" aria-label="Delete milestone" onClick={() => m.remove("milestones", x.id)}>
                <Trash2 size={12} />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────── People / allocations ───────── */
function PeopleTab({ id }: { id: number }) {
  const ds = useDS();
  const ini = useInitiatives().find((i) => i.id === id)!;
  const allocs = ds.allocations.filter((a) => a.initiativeId === id);
  const m = useMutations();
  const ed = !canEdit(ds);
  const resOpts = ds.resources.filter((r) => r.active).map((r) => ({ value: r.id, label: `${r.name} · ${r.role ?? r.team ?? ""}` }));
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-2">Who is working on this and how much of their week. Over-allocations show up on the Resources page.</p>
      {allocs.map((a) => (
        <div key={a.id} className="grid grid-cols-[1fr_120px_120px_70px_auto] items-center gap-2">
          <Select value={a.resourceId} onChange={(v) => v && m.update("allocations", a.id, { resourceId: v })} options={resOpts} disabled={ed} />
          <CommitInput type="date" value={a.startDate} onCommit={(v) => v && m.update("allocations", a.id, { startDate: v })} disabled={ed} className="field num text-[12px]" />
          <CommitInput type="date" value={a.endDate} onCommit={(v) => v && m.update("allocations", a.id, { endDate: v })} disabled={ed} className="field num text-[12px]" />
          <div className="relative">
            <CommitInput type="number" min={1} max={200} value={a.percent} onCommit={(v) => m.update("allocations", a.id, { percent: Math.max(1, Math.min(200, Number(v) || 0)) })} disabled={ed} className="field num pr-5 text-right" />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-ink-3">%</span>
          </div>
          {!ed && (
            <Button size="icon" variant="quiet" aria-label="Remove" onClick={() => m.remove("allocations", a.id)}>
              <Trash2 size={13} />
            </Button>
          )}
        </div>
      ))}
      {!ed && (
        <Select
          value={null}
          onChange={(rid) =>
            rid &&
            m.create("allocations", {
              resourceId: rid,
              initiativeId: id,
              startDate: ini.start ?? todayISO(),
              endDate: ini.end ?? todayISO(),
              percent: 50,
            })
          }
          options={resOpts}
          placeholder="+ Assign someone…"
          className="field max-w-[360px]"
        />
      )}
      {allocs.length > 0 && (
        <div className="pt-2 text-[12px] text-ink-3">
          {num(ini.fteMonths, 1)} FTE-months · {money(ini.allocatedCost)} at standard rates
        </div>
      )}
    </div>
  );
}

/* ───────── Risks ───────── */
function RisksTab({ id }: { id: number }) {
  const ds = useDS();
  const risks = ds.risks.filter((r) => r.initiativeId === id);
  const m = useMutations();
  const ed = !canEdit(ds);
  const lvl = [1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }));
  return (
    <div className="space-y-4">
      {risks.length === 0 && <div className="text-[13px] text-ink-3">No risks logged.</div>}
      {risks.map((r) => {
        const score = r.likelihood * r.impact;
        return (
          <div key={r.id} className={cx("border-b border-rule pb-4", r.status === "closed" && "opacity-55")}>
            <div className="flex items-start gap-3">
              <span
                className="num mt-1 inline-flex h-6 w-7 shrink-0 items-center justify-center rounded-[3px] text-[11.5px] font-medium"
                style={{ background: score >= 15 ? "var(--bad-soft)" : score >= 8 ? "var(--warn-soft)" : "var(--surface-2)", color: score >= 15 ? "var(--bad)" : score >= 8 ? "var(--warn)" : "var(--ink-2)" }}
                title="Likelihood × impact"
              >
                {score}
              </span>
              <CommitInput className="field-bare text-[14px] font-medium" value={r.title} onCommit={(v) => m.update("risks", r.id, { title: v })} disabled={ed} />
              {!ed && (
                <Button size="iconSm" variant="quiet" aria-label="Delete risk" onClick={() => m.remove("risks", r.id)}>
                  <Trash2 size={12} />
                </Button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2 pl-10">
              <Field label="Likelihood">
                <Select value={r.likelihood} onChange={(v) => v && m.update("risks", r.id, { likelihood: v })} options={lvl} disabled={ed} />
              </Field>
              <Field label="Impact">
                <Select value={r.impact} onChange={(v) => v && m.update("risks", r.id, { impact: v })} options={lvl} disabled={ed} />
              </Field>
              <Field label="Status">
                <Select value={r.status} onChange={(v) => v && m.update("risks", r.id, { status: v })} options={[{ value: "open", label: "Open" }, { value: "mitigating", label: "Mitigating" }, { value: "closed", label: "Closed" }]} disabled={ed} />
              </Field>
              <Field label="Owner">
                <CommitInput value={r.owner} onCommit={(v) => m.update("risks", r.id, { owner: v || null })} disabled={ed} />
              </Field>
            </div>
            <div className="mt-2 pl-10">
              <CommitInput className="field" value={r.mitigation} placeholder="Mitigation" onCommit={(v) => m.update("risks", r.id, { mitigation: v || null })} disabled={ed} />
            </div>
          </div>
        );
      })}
      {!ed && (
        <Button onClick={() => m.create("risks", { initiativeId: id, title: "New risk", likelihood: 3, impact: 3 })}>
          <Plus size={14} /> Log a risk
        </Button>
      )}
    </div>
  );
}

/* ───────── Status updates ───────── */
function UpdatesTab({ id }: { id: number }) {
  const ds = useDS();
  const ini = useInitiatives().find((i) => i.id === id)!;
  const reports = ds.statusReports.filter((r) => r.initiativeId === id).sort((a, b) => b.date.localeCompare(a.date));
  const m = useMutations();
  const [draft, setDraft] = useState({ health: (ini.hr.health ?? "on_track") as Health, summary: "", accomplishments: "", nextSteps: "", blockers: "" });
  const ed = !canEdit(ds);

  return (
    <div className="space-y-6">
      {!ed && (
        <div className="border border-rule-strong bg-surface p-4">
          <div className="eyebrow mb-3">New update</div>
          <div className="mb-3 flex gap-1">
            {HEALTH_OPTS.map((h) => (
              <button
                key={h.value}
                type="button"
                onClick={() => setDraft({ ...draft, health: h.value })}
                className={cx("flex h-7 items-center gap-1.5 rounded-[3px] border px-2.5 text-[12.5px]", draft.health === h.value ? "border-ink" : "border-rule-strong text-ink-2")}
              >
                <HealthMark health={h.value} /> {h.label}
              </button>
            ))}
          </div>
          <textarea className="field mb-2" rows={2} placeholder="Headline: where are we, in one or two sentences?" value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <textarea className="field" rows={3} placeholder="Done since last update" value={draft.accomplishments} onChange={(e) => setDraft({ ...draft, accomplishments: e.target.value })} />
            <textarea className="field" rows={3} placeholder="Next" value={draft.nextSteps} onChange={(e) => setDraft({ ...draft, nextSteps: e.target.value })} />
            <textarea className="field" rows={3} placeholder="Blockers / decisions needed" value={draft.blockers} onChange={(e) => setDraft({ ...draft, blockers: e.target.value })} />
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-[12px] text-ink-3">Posting also sets the health override if it differs from the computed signal.</span>
            <Button
              variant="primary"
              disabled={!draft.summary.trim()}
              onClick={async () => {
                const row = await m.create("statusReports", {
                  initiativeId: id,
                  date: todayISO(),
                  health: draft.health,
                  summary: draft.summary.trim(),
                  accomplishments: draft.accomplishments || null,
                  nextSteps: draft.nextSteps || null,
                  blockers: draft.blockers || null,
                });
                if (row) {
                  if (draft.health !== ini.hr.health || ini.healthOverride) {
                    await m.update("initiatives", id, draft.health === ini.hr.health && ini.hr.source === "computed" ? { healthOverride: null } : { healthOverride: draft.health, healthReason: draft.summary.trim().slice(0, 240) });
                  }
                  setDraft({ ...draft, summary: "", accomplishments: "", nextSteps: "", blockers: "" });
                }
              }}
            >
              Post update
            </Button>
          </div>
        </div>
      )}
      {reports.length === 0 && <div className="text-[13px] text-ink-3">No updates yet.</div>}
      <ol className="relative space-y-5 border-l border-rule pl-5">
        {reports.map((r) => (
          <li key={r.id} className="relative">
            <span className="absolute -left-[25px] top-1 h-[9px] w-[9px] rounded-[1.5px]" style={{ background: HEALTH_COLOR[r.health as Health] }} />
            <div className="flex items-baseline gap-2 text-[12px] text-ink-3">
              <span className="num">{fmtDate(r.date)}</span>
              <span>{HEALTH_LABEL[r.health as Health]}</span>
              {r.author && <span>· {r.author}</span>}
            </div>
            <div className="mt-0.5 text-[14px]">{r.summary}</div>
            <dl className="mt-1.5 grid gap-1 text-[12.5px] text-ink-2">
              {r.accomplishments && (
                <div>
                  <dt className="inline font-medium text-ink">Done: </dt>
                  <dd className="inline">{r.accomplishments}</dd>
                </div>
              )}
              {r.nextSteps && (
                <div>
                  <dt className="inline font-medium text-ink">Next: </dt>
                  <dd className="inline">{r.nextSteps}</dd>
                </div>
              )}
              {r.blockers && (
                <div>
                  <dt className="inline font-medium text-bad">Blockers: </dt>
                  <dd className="inline">{r.blockers}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ───────── Discussion & activity ───────── */
function Discussion({ id }: { id: number }) {
  const ds = useDS();
  const m = useMutations();
  const feed = useQuery({
    queryKey: ["feed", "initiative", id],
    queryFn: () => api.get<{ comments: any[]; activity: any[] }>(`/feed/initiative/${id}`),
  });
  const [body, setBody] = useState("");
  useEffect(() => setBody(""), [id]);

  const items = [
    ...(feed.data?.comments ?? []).map((c) => ({ kind: "comment" as const, at: c.createdAt, who: c.author, text: c.body, id: `c${c.id}` })),
    ...(feed.data?.activity ?? []).filter((a) => a.action !== "commented").map((a) => ({ kind: "activity" as const, at: a.createdAt, who: a.actor, text: a.detail ?? a.action, id: `a${a.id}` })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div>
      {canEdit(ds) && (
        <div className="mb-5">
          <textarea className="field" rows={3} placeholder="Add a comment…" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="mt-2 flex justify-end">
            <Button
              variant="primary"
              size="sm"
              disabled={!body.trim()}
              onClick={async () => {
                const ok = await m.create("comments" as any, { entityType: "initiative", entityId: id, body: body.trim() });
                if (ok) {
                  setBody("");
                  feed.refetch();
                }
              }}
            >
              Comment
            </Button>
          </div>
        </div>
      )}
      {feed.isPending && <div className="text-[13px] text-ink-3">Loading…</div>}
      <ul className="space-y-3">
        {items.map((it) =>
          it.kind === "comment" ? (
            <li key={it.id} className="flex gap-3">
              <Avatar name={it.who} size={24} />
              <div className="min-w-0 flex-1">
                <div className="text-[12px] text-ink-3">
                  <span className="font-medium text-ink">{it.who?.split("@")[0]}</span> · {relTime(it.at)}
                </div>
                <div className="mt-0.5 whitespace-pre-wrap text-[13.5px]">{it.text}</div>
              </div>
            </li>
          ) : (
            <li key={it.id} className="flex gap-3 pl-[5px] text-[12px] text-ink-3">
              <span className="mt-[6px] h-[5px] w-[5px] shrink-0 rounded-full bg-rule-strong" />
              <span>
                {it.who?.split("@")[0]} · {it.text} · {relTime(it.at)}
              </span>
            </li>
          ),
        )}
      </ul>
      {!feed.isPending && items.length === 0 && <div className="text-[13px] text-ink-3">No discussion yet.</div>}
    </div>
  );
}
