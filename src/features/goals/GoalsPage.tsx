import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { fmtDate, todayISO } from "@shared/dates";
import { goalProgress, krAttainment } from "@shared/derive";
import type { Goal, KeyResult } from "@shared/types";
import { useDS, useInitiatives, useMutations, canEdit } from "@/lib/data";
import { useInitiativeDrawer, useLocalState } from "@/lib/hooks";
import { num, pct } from "@/lib/format";
import { Button, CommitInput, Empty, Field, HealthMark, Menu, Meter, PageHeader, Popover, Select, Sparkline, Strength, confirmDelete, cx } from "@/components/ui";

export function GoalsPage() {
  const ds = useDS();
  const m = useMutations();
  const loc = useLocation();
  const ed = canEdit(ds);

  const roots = useMemo(() => ds.goals.filter((g) => !g.parentId || !ds.goals.some((p) => p.id === g.parentId)).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id), [ds.goals]);
  const childrenOf = (id: number) => ds.goals.filter((g) => g.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

  // Collapsed goal ids, remembered per browser. A collapsed parent also hides its sub-goals.
  const [collapsedList, setCollapsedList] = useLocalState<number[]>("goals.collapsed", []);
  const collapsed = useMemo(() => new Set(collapsedList.filter((id) => ds.goals.some((g) => g.id === id))), [collapsedList, ds.goals]);
  const setCollapsed = (next: Set<number>) => setCollapsedList([...next]);
  const toggle = (id: number) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
  };
  const expand = (...ids: (number | null | undefined)[]) => {
    const next = new Set(collapsed);
    ids.forEach((id) => id != null && next.delete(id));
    if (next.size !== collapsed.size) setCollapsed(next);
  };
  const allCollapsed = ds.goals.length > 0 && ds.goals.every((g) => collapsed.has(g.id));

  useEffect(() => {
    if (!loc.hash) return;
    // Deep link to a goal: open it (and its parent) before scrolling to it.
    const id = Number(loc.hash.match(/^#goal-(\d+)$/)?.[1]);
    const goal = ds.goals.find((g) => g.id === id);
    if (goal) expand(goal.id, goal.parentId);
    requestAnimationFrame(() => document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.hash]);

  const addGoal = (parentId: number | null = null) => {
    expand(parentId);
    return m.create("goals", {
      title: parentId ? "New sub-goal" : "New goal",
      parentId,
      weight: 3,
      startDate: `${todayISO().slice(0, 4)}-01-01`,
      endDate: `${todayISO().slice(0, 4)}-12-31`,
      sortOrder: ds.goals.length,
    });
  };

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-6 md:px-8">
      <PageHeader
        eyebrow="Plan"
        title="Goals & OKRs"
        sub="The outcomes the plan exists to deliver. Key results measure them; initiatives move them."
        actions={
          <>
            {ds.goals.length > 0 && (
              <div className="flex items-center">
                <Button variant="quiet" onClick={() => setCollapsed(new Set())} disabled={collapsed.size === 0}>
                  <ChevronsUpDown size={14} /> Expand all
                </Button>
                <Button variant="quiet" onClick={() => setCollapsed(new Set(ds.goals.map((g) => g.id)))} disabled={allCollapsed}>
                  <ChevronsDownUp size={14} /> Collapse all
                </Button>
              </div>
            )}
            {ed && (
              <Button variant="primary" onClick={() => addGoal()}>
                <Plus size={14} /> New goal
              </Button>
            )}
          </>
        }
      />
      {roots.length === 0 && (
        <Empty title="No goals yet" action={ed && <Button variant="primary" onClick={() => addGoal()}>Add a goal</Button>}>
          Start with 4–7 outcomes you’d be happy to be judged on at year end, e.g. “Cut cost to run technology by 15%”.
        </Empty>
      )}
      <div className="space-y-2">
        {roots.map((g) => {
          const kids = childrenOf(g.id);
          const open = !collapsed.has(g.id);
          return (
            <div key={g.id}>
              <GoalBlock goal={g} open={open} onToggle={() => toggle(g.id)} hiddenSubGoals={open ? 0 : kids.length} onAddChild={() => addGoal(g.id)} />
              {open &&
                kids.map((c) => (
                  <div key={c.id} className="ml-6 border-l border-rule pl-5">
                    <GoalBlock goal={c} child open={!collapsed.has(c.id)} onToggle={() => toggle(c.id)} />
                  </div>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function GoalBlock({
  goal,
  child,
  open,
  onToggle,
  hiddenSubGoals = 0,
  onAddChild,
}: {
  goal: Goal;
  child?: boolean;
  open: boolean;
  onToggle: () => void;
  hiddenSubGoals?: number;
  onAddChild?: () => void;
}) {
  const ds = useDS();
  const inits = useInitiatives();
  const m = useMutations();
  const drawer = useInitiativeDrawer();
  const ed = !canEdit(ds);
  const krs = ds.keyResults.filter((k) => k.goalId === goal.id).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const linked = inits.filter((i) => i.goalLinks.some((l) => l.goal.id === goal.id) && i.status !== "cancelled");
  const prog = goalProgress(goal, ds.keyResults, inits);
  const up = (patch: Partial<Goal>) => m.update("goals", goal.id, patch);
  const hasChildren = ds.goals.some((g) => g.parentId === goal.id);

  return (
    <section id={`goal-${goal.id}`} className={cx("scroll-mt-6 border-t border-rule-strong pb-5 pt-4", goal.status !== "active" && "opacity-70")}>
      <div className="flex items-start gap-2">
        <button type="button" className="mt-2 text-ink-3 hover:text-ink" onClick={onToggle} aria-label={open ? "Collapse" : "Expand"} aria-expanded={open}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <div className="min-w-0 flex-1">
          <CommitInput
            value={goal.title}
            onCommit={(v) => v.trim() && up({ title: v.trim() })}
            className={cx("field-bare -ml-1.5 h-auto py-0.5 font-serif leading-tight", child ? "text-[22px]" : "text-[28px]")}
            disabled={ed}
            aria-label="Goal title"
          />
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
            <span className="flex items-center gap-2 whitespace-nowrap">
              <span className="block w-[120px]">
                <Meter value={prog.value} />
              </span>
              <span className="num text-ink">{prog.value}%</span>
              <span>from {prog.basis}</span>
            </span>
            <span>{linked.length} initiatives</span>
            {hiddenSubGoals > 0 && (
              <button type="button" onClick={onToggle} className="underline decoration-rule-strong underline-offset-2 hover:text-ink">
                {hiddenSubGoals} sub-goal{hiddenSubGoals === 1 ? "" : "s"} hidden
              </button>
            )}
            <span className="num">
              {fmtDate(goal.startDate)} → {fmtDate(goal.endDate)}
            </span>
            {goal.status !== "active" && <span className="font-medium capitalize text-ink">{goal.status}</span>}
          </div>
        </div>
        {!ed && (
          <Menu
            trigger={
              <Button variant="ghost" size="icon" aria-label="Goal actions">
                <MoreHorizontal size={15} />
              </Button>
            }
            items={[
              ...(onAddChild ? [{ label: "Add sub-goal", onSelect: onAddChild }] : []),
              { label: "Mark achieved", onSelect: () => up({ status: "achieved" }), disabled: goal.status === "achieved" },
              { label: "Mark dropped", onSelect: () => up({ status: "dropped" }), disabled: goal.status === "dropped" },
              { label: "Mark active", onSelect: () => up({ status: "active" }), disabled: goal.status === "active" },
              "sep",
              { label: "Delete goal", danger: true, onSelect: () => confirmDelete(`goal “${goal.title}”`) && m.remove("goals", goal.id) },
            ]}
          />
        )}
      </div>

      {open && (
        <div className="mt-4 grid gap-8 pl-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <CommitInput multiline rows={3} value={goal.description} onCommit={(v) => up({ description: v || null })} disabled={ed} placeholder="Why this matters and what ‘done’ looks like…" />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Owner">
                <CommitInput value={goal.owner} onCommit={(v) => up({ owner: v || null })} disabled={ed} />
              </Field>
              <Field label="Weight" hint="Strategic importance">
                <Select value={goal.weight} onChange={(v) => v && up({ weight: v })} options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: `${n} / 5` }))} disabled={ed} />
              </Field>
              <Field label="From">
                <CommitInput type="date" value={goal.startDate} onCommit={(v) => up({ startDate: v || null })} disabled={ed} className="field num text-[12px]" />
              </Field>
              <Field label="To">
                <CommitInput type="date" value={goal.endDate} onCommit={(v) => up({ endDate: v || null })} disabled={ed} className="field num text-[12px]" />
              </Field>
            </div>
            <Field label="Parent goal" hint={hasChildren ? "Has sub-goals of its own, so it stays top level." : undefined}>
              <Select
                value={goal.parentId}
                onChange={(v) => up({ parentId: v })}
                options={ds.goals.filter((g) => g.id !== goal.id && !g.parentId).map((g) => ({ value: g.id, label: g.title }))}
                placeholder="None (top level)"
                disabled={ed || hasChildren}
              />
            </Field>
          </div>

          <div className="lg:col-span-8">
            <div className="eyebrow mb-1.5">Key results</div>
            {krs.length === 0 && <div className="mb-2 text-[13px] text-ink-3">No key results. Progress is estimated from linked initiatives.</div>}
            {krs.length > 0 && (
              <div className="overflow-x-auto">
                <table className="tbl min-w-[620px]">
                  <thead>
                    <tr>
                      <th className="w-[40%]">Measure</th>
                      <th className="text-right">Start</th>
                      <th className="text-right">Now</th>
                      <th className="text-right">Target</th>
                      <th>Trend</th>
                      <th>Attained</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {krs.map((kr) => (
                      <KrRow key={kr.id} kr={kr} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!ed && (
              <Button size="sm" variant="quiet" className="mt-2" onClick={() => m.create("keyResults", { goalId: goal.id, title: "New key result", baseline: 0, target: 100, current: 0, unit: "%", sortOrder: krs.length })}>
                <Plus size={13} /> Key result
              </Button>
            )}

            <div className="eyebrow mb-1.5 mt-6">Contributing initiatives</div>
            {linked.length === 0 ? (
              <div className="text-[13px] text-warn">Nothing is linked to this goal yet.</div>
            ) : (
              <ul className="divide-y divide-rule">
                {linked
                  .map((i) => ({ i, link: i.goalLinks.find((l) => l.goal.id === goal.id)! }))
                  .sort((a, b) => b.link.strength - a.link.strength)
                  .map(({ i, link }) => (
                    <li key={i.id}>
                      <button type="button" className="grid w-full grid-cols-[24px_1fr_auto] items-center gap-3 py-1.5 text-left hover:bg-surface-2/60" onClick={() => drawer.open(i.id)}>
                        <Strength value={link.strength} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2 text-[13px]">
                            {i.title} <HealthMark health={i.hr.health} size={7} />
                          </span>
                          {link.rationale && <span className="block truncate text-[12px] text-ink-3">{link.rationale}</span>}
                        </span>
                        <span className="num text-[12px] text-ink-3">{i.pct}%</span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function KrRow({ kr }: { kr: KeyResult }) {
  const ds = useDS();
  const m = useMutations();
  const ed = !canEdit(ds);
  const history = ds.krCheckins.filter((c) => c.keyResultId === kr.id).sort((a, b) => a.date.localeCompare(b.date));
  const att = krAttainment(kr);
  const [val, setVal] = useState(String(kr.current));
  const [note, setNote] = useState("");
  const up = (patch: Partial<KeyResult>) => m.update("keyResults", kr.id, patch);
  const n = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? undefined : Number(v));

  return (
    <tr>
      <td>
        <CommitInput className="field-bare" value={kr.title} onCommit={(v) => v && up({ title: v })} disabled={ed} />
      </td>
      <td className="w-[80px]">
        <CommitInput className="field-bare num text-right text-[12px]" value={kr.baseline} onCommit={(v) => n(v) !== undefined && up({ baseline: n(v)! })} disabled={ed} />
      </td>
      <td className="w-[80px]">
        <span className="num block pr-1.5 text-right text-[12.5px] font-medium">{num(kr.current, 2)}</span>
      </td>
      <td className="w-[110px]">
        <div className="flex items-center">
          <CommitInput className="field-bare num text-right text-[12px]" value={kr.target} onCommit={(v) => n(v) !== undefined && up({ target: n(v)! })} disabled={ed} />
          <CommitInput className="field-bare w-[52px] text-[11.5px] text-ink-3" value={kr.unit} onCommit={(v) => up({ unit: v || null })} disabled={ed} />
        </div>
      </td>
      <td>
        <Sparkline values={history.map((h) => h.value)} width={64} />
      </td>
      <td className="w-[120px]">
        <div className="flex items-center gap-2">
          <Meter value={att * 100} />
          <span className="num w-9 text-right text-[11.5px]">{pct(att)}</span>
        </div>
      </td>
      <td className="w-[90px] text-right">
        {!ed && (
          <div className="flex justify-end gap-0.5">
            <Popover
              width={260}
              align="end"
              trigger={
                <Button size="sm" variant="quiet">
                  Check in
                </Button>
              }
            >
              <div className="space-y-2">
                <Field label={`Current value${kr.unit ? ` (${kr.unit})` : ""}`}>
                  <input className="field num" value={val} onChange={(e) => setVal(e.target.value)} autoFocus />
                </Field>
                <Field label="Note">
                  <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
                </Field>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={n(val) === undefined}
                  onClick={async () => {
                    const r = await m.create("krCheckins", { keyResultId: kr.id, date: todayISO(), value: n(val)!, note: note || null });
                    if (r) setNote("");
                  }}
                >
                  Record
                </Button>
                {history.length > 0 && (
                  <ul className="max-h-[140px] overflow-auto border-t border-rule pt-2 text-[12px] text-ink-2">
                    {[...history].reverse().map((h) => (
                      <li key={h.id} className="flex justify-between gap-2 py-0.5">
                        <span className="num text-ink-3">{fmtDate(h.date)}</span>
                        <span className="num">{num(h.value, 2)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Popover>
            <Button size="iconSm" variant="quiet" aria-label="Delete key result" onClick={() => confirmDelete("this key result") && m.remove("keyResults", kr.id)}>
              <Trash2 size={12} />
            </Button>
          </div>
        )}
      </td>
    </tr>
  );
}
