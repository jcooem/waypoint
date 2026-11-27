import { Fragment, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { addMonths, endOfMonth, fmtMonth, overlaps, startOfMonth } from "@shared/dates";
import { allocationHours, capacityGrid, monthsBetween, teamCapacity, type CapacityCell } from "@shared/derive";
import type { Resource } from "@shared/types";
import { useDS, useInitiatives, useMutations, usePhases, useToday, canEdit } from "@/lib/data";
import { Facilities } from "./Facilities";
import { useInitiativeDrawer, useLocalState } from "@/lib/hooks";
import { money, num, pct } from "@/lib/format";
import { Avatar, Button, CommitInput, Empty, HealthMark, PageHeader, Popover, Select, Tabs, Tag, Tip, confirmDelete, cx } from "@/components/ui";

type Tab = "heatmap" | "teams" | "people" | "unstaffed" | "facilities";

export function ResourcesPage() {
  const ds = useDS();
  const ph = usePhases();
  const [params] = useSearchParams();
  const [storedTab, setTab] = useLocalState<Tab>("res.tab", "heatmap");
  const tab = (params.get("tab") as Tab | null) ?? storedTab;
  const inits = useInitiatives();
  const unstaffed = inits.filter((i) => (i.status === "in_progress" || i.status === "planned") && !ds.allocations.some((a) => a.initiativeId === i.id));
  const showFacilities = ph.enabled || ds.facilities.length > 0;
  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
      <PageHeader eyebrow="Run" title="Resources" sub={`Who is working on what, how full their calendar is, and which work has nobody on it${showFacilities ? `. Plus ${ph.fac.plural.toLowerCase()} and when they're booked` : ""}.`} />
      <div className="mb-6">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "heatmap", label: "Allocation" },
            { value: "teams", label: "Team capacity" },
            { value: "people", label: "People", count: ds.resources.length },
            { value: "unstaffed", label: "Unstaffed work", count: unstaffed.length },
            ...(showFacilities ? [{ value: "facilities" as Tab, label: ph.fac.plural, count: ds.facilities.length }] : []),
          ]}
        />
      </div>
      {tab === "heatmap" && <Heatmap />}
      {tab === "teams" && <Teams />}
      {tab === "people" && <People />}
      {tab === "unstaffed" && <Unstaffed />}
      {tab === "facilities" && <Facilities />}
    </div>
  );
}

function useMonths(count = 12) {
  const today = useToday();
  const [offset, setOffset] = useState(-1);
  const months = useMemo(() => monthsBetween(addMonths(startOfMonth(today), offset), count), [today, offset, count]);
  return { months, offset, setOffset };
}

function cellStyle(u: number): React.CSSProperties {
  if (u <= 0.001) return {};
  if (u > 1.0001) return { background: `color-mix(in oklab, var(--bad) ${Math.min(85, 35 + (u - 1) * 120)}%, var(--bg))`, color: u > 1.2 ? "var(--bg)" : "var(--ink)" };
  return { background: `color-mix(in oklab, var(--ink) ${Math.round(6 + u * 42)}%, var(--bg))`, color: u > 0.75 ? "var(--bg)" : "var(--ink)" };
}

function MonthNav({ offset, setOffset }: { offset: number; setOffset: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button size="icon" variant="default" onClick={() => setOffset(offset - 3)} aria-label="Earlier">
        <ChevronLeft size={14} />
      </Button>
      <Button size="sm" variant="quiet" onClick={() => setOffset(-1)}>
        This month
      </Button>
      <Button size="icon" variant="default" onClick={() => setOffset(offset + 3)} aria-label="Later">
        <ChevronRight size={14} />
      </Button>
    </div>
  );
}

/* ───────── Heatmap ───────── */
function Heatmap() {
  const ds = useDS();
  const today = useToday();
  const { months, offset, setOffset } = useMonths(12);
  const grid = useMemo(() => capacityGrid(ds.resources, ds.allocations, months), [ds.resources, ds.allocations, months]);
  const byTeam = useMemo(() => {
    const map = new Map<string, typeof grid>();
    grid.forEach((r) => {
      const k = r.resource.team || "Unassigned";
      map.set(k, [...(map.get(k) ?? []), r]);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [grid]);
  const over = grid.filter((r) => r.cells.some((c) => c.utilization > 1.0001));

  if (!ds.resources.length) return <Empty title="No people yet">Add people and teams on the People tab, then assign them to initiatives from the initiative drawer.</Empty>;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink-2">
          Allocated hours ÷ available hours per month, using each person’s weekly capacity and working days. {over.length > 0 && <span className="text-bad">{over.length} over 100% at some point.</span>}
        </p>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-[11px] text-ink-3">
            {[0.25, 0.5, 0.75, 1, 1.25].map((u) => (
              <span key={u} className="flex items-center gap-1">
                <span className="inline-block h-3 w-5 border border-rule" style={cellStyle(u)} />
                {pct(u)}
              </span>
            ))}
          </div>
          <MonthNav offset={offset} setOffset={setOffset} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] table-fixed border-collapse text-[12px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-[1] w-[240px] bg-bg pb-1.5 text-left">
                <span className="eyebrow">Person</span>
              </th>
              {months.map((mo) => (
                <th key={mo} className={cx("num pb-1.5 text-center text-[11px] font-medium", mo === startOfMonth(today) ? "text-ink" : "text-ink-3")}>
                  {fmtMonth(mo, mo.slice(5, 7) === "01" || mo === months[0])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {byTeam.map(([team, rows]) => (
              <Fragment key={team}>
                <tr>
                  <td colSpan={months.length + 1} className="pb-1 pt-4">
                    <span className="eyebrow !text-ink-2">{team}</span>
                  </td>
                </tr>
                {rows.map((r) => (
                  <tr key={r.resource.id}>
                    <td className="sticky left-0 z-[1] border-b border-rule bg-bg py-1 pr-3">
                      <div className="flex items-center gap-2">
                        <Avatar name={r.resource.name} size={22} />
                        <div className="min-w-0 leading-tight">
                          <div className="truncate text-[13px]">{r.resource.name}</div>
                          <div className="truncate text-[11px] text-ink-3">
                            {r.resource.role} · {r.resource.capacityHours}h/wk
                          </div>
                        </div>
                      </div>
                    </td>
                    {r.cells.map((c) => (
                      <td key={c.month} className="border-b border-l border-rule p-0">
                        <CellDetail resource={r.resource} cell={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CellDetail({ resource, cell }: { resource: Resource; cell: CapacityCell }) {
  const ds = useDS();
  const drawer = useInitiativeDrawer();
  const end = endOfMonth(cell.month);
  const parts = ds.allocations
    .filter((a) => a.resourceId === resource.id && overlaps(a.startDate, a.endDate, cell.month, end))
    .map((a) => ({ a, ini: ds.initiatives.find((i) => i.id === a.initiativeId), hours: allocationHours(a, resource, cell.month, end) }))
    .sort((x, y) => y.hours - x.hours);
  const label = cell.utilization > 0.001 ? `${Math.round(cell.utilization * 100)}` : "";
  return (
    <Popover
      width={300}
      align="center"
      trigger={
        <button type="button" className="num flex h-9 w-full items-center justify-center text-[11.5px] transition-[filter] hover:brightness-95" style={cellStyle(cell.utilization)} aria-label={`${resource.name} ${fmtMonth(cell.month)}: ${label || 0}%`}>
          {label}
        </button>
      }
    >
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[13px] font-medium">
          {resource.name} · {fmtMonth(cell.month)}
        </span>
        <span className={cx("num text-[12px]", cell.utilization > 1 ? "text-bad" : "text-ink-2")}>{pct(cell.utilization)}</span>
      </div>
      {parts.length === 0 ? (
        <div className="text-[12.5px] text-ink-3">Nothing allocated.</div>
      ) : (
        <ul className="space-y-1">
          {parts.map((p) => (
            <li key={p.a.id}>
              <button type="button" className="flex w-full justify-between gap-2 text-left text-[12.5px] hover:underline" onClick={() => p.ini && drawer.open(p.ini.id)}>
                <span className="truncate">{p.ini?.title ?? "Unknown"}</span>
                <span className="num shrink-0 text-ink-3">
                  {p.a.percent}% · {Math.round(p.hours)}h
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="num mt-2 border-t border-rule pt-2 text-[11.5px] text-ink-3">
        {Math.round(cell.allocated)}h allocated of {Math.round(cell.capacity)}h available
      </div>
    </Popover>
  );
}

/* ───────── Teams ───────── */
function Teams() {
  const ds = useDS();
  const today = useToday();
  const { months, offset, setOffset } = useMonths(12);
  const teams = useMemo(() => teamCapacity(capacityGrid(ds.resources, ds.allocations, months), months), [ds.resources, ds.allocations, months]);
  const H = 72;
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-[13px] text-ink-2">Demand against capacity per team and month. The line is 100%; anything above it is over-committed.</p>
        <MonthNav offset={offset} setOffset={setOffset} />
      </div>
      <div className="space-y-6">
        {teams.map((t) => {
          const peak = Math.max(1.25, ...t.cells.map((c) => c.utilization));
          const avg = t.cells.reduce((s, c) => s + c.allocated, 0) / Math.max(1, t.cells.reduce((s, c) => s + c.capacity, 0));
          return (
            <div key={t.team} className="grid items-end gap-4 border-b border-rule pb-4 md:grid-cols-[220px_1fr]">
              <div>
                <div className="text-[14px] font-medium">{t.team}</div>
                <div className="text-[12px] text-ink-3">
                  {t.people} {t.people === 1 ? "person" : "people"} · {pct(avg)} average
                </div>
              </div>
              <div>
                <div className="relative flex items-end gap-[3px]" style={{ height: H }}>
                  <div className="absolute inset-x-0 border-t border-dashed border-ink-3" style={{ bottom: (1 / peak) * H }} />
                  {t.cells.map((c) => (
                    <Tip key={c.month} content={`${fmtMonth(c.month)}: ${pct(c.utilization)} · ${Math.round(c.allocated)}h of ${Math.round(c.capacity)}h`}>
                      <div className="relative flex-1" style={{ height: H }}>
                        <div
                          className="absolute inset-x-0 bottom-0"
                          style={{ height: Math.max(1, (Math.min(c.utilization, peak) / peak) * H), background: c.utilization > 1.0001 ? "var(--bad)" : c.month === startOfMonth(today) ? "var(--ink)" : "color-mix(in oklab, var(--ink) 55%, var(--bg))" }}
                        />
                      </div>
                    </Tip>
                  ))}
                </div>
                <div className="mt-1 flex gap-[3px]">
                  {t.cells.map((c) => (
                    <div key={c.month} className="num flex-1 text-center text-[10.5px] text-ink-3">
                      {fmtMonth(c.month, false)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────── People ───────── */
function People() {
  const ds = useDS();
  const m = useMutations();
  const editable = canEdit(ds);
  const today = useToday();
  const [params] = useSearchParams();
  const highlight = params.get("person");
  const teams = [...new Set(ds.resources.map((r) => r.team).filter(Boolean))] as string[];
  const current = (r: Resource) =>
    ds.allocations
      .filter((a) => a.resourceId === r.id && a.startDate <= today && a.endDate >= today)
      .reduce((s, a) => s + a.percent, 0);

  return (
    <div>
      <div className="mb-3 flex justify-end">
        {editable && (
          <Button variant="primary" onClick={() => m.create("resources", { name: "New person", kind: "employee", capacityHours: 40, costRate: 0, team: teams[0] ?? null })}>
            <Plus size={14} /> Add person or team
          </Button>
        )}
      </div>
      <datalist id="teams">
        {teams.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <div className="overflow-x-auto">
        <table className="tbl min-w-[980px]">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Team</th>
              <th>Type</th>
              <th className="text-right">Hours / wk</th>
              <th className="text-right">Rate / hr</th>
              <th>Skills</th>
              <th className="text-right">Booked now</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...ds.resources]
              .sort((a, b) => (a.team ?? "").localeCompare(b.team ?? "") || a.name.localeCompare(b.name))
              .map((r) => {
                const now = current(r);
                return (
                  <tr key={r.id} className={cx(!r.active && "opacity-50", highlight === String(r.id) && "bg-accent-soft/40")}>
                    <td className="min-w-[180px]">
                      <div className="flex items-center gap-2">
                        <Avatar name={r.name} size={22} />
                        <CommitInput className="field-bare font-medium" value={r.name} onCommit={(v) => v && m.update("resources", r.id, { name: v })} disabled={!editable} />
                      </div>
                    </td>
                    <td>
                      <CommitInput className="field-bare" value={r.role} onCommit={(v) => m.update("resources", r.id, { role: v || null })} disabled={!editable} />
                    </td>
                    <td>
                      <CommitInput className="field-bare" value={r.team} list="teams" onCommit={(v) => m.update("resources", r.id, { team: v || null })} disabled={!editable} />
                    </td>
                    <td>
                      <Select
                        className="field-bare w-[110px]"
                        value={r.kind}
                        onChange={(v) => v && m.update("resources", r.id, { kind: v })}
                        options={[
                          { value: "employee", label: "Employee" },
                          { value: "contractor", label: "Contractor" },
                          { value: "vendor", label: "Vendor" },
                          { value: "team", label: "Team" },
                        ]}
                        disabled={!editable}
                      />
                    </td>
                    <td className="w-[90px]">
                      <CommitInput className="field-bare num text-right" type="number" value={r.capacityHours} onCommit={(v) => m.update("resources", r.id, { capacityHours: Number(v) || 0 })} disabled={!editable} />
                    </td>
                    <td className="w-[90px]">
                      <CommitInput className="field-bare num text-right" type="number" value={r.costRate} onCommit={(v) => m.update("resources", r.id, { costRate: Number(v) || 0 })} disabled={!editable} />
                    </td>
                    <td className="max-w-[220px]">
                      <CommitInput
                        className="field-bare text-[12px] text-ink-2"
                        value={r.skills.join(", ")}
                        onCommit={(v) => m.update("resources", r.id, { skills: v.split(",").map((s) => s.trim()).filter(Boolean) })}
                        disabled={!editable}
                        placeholder="comma, separated"
                      />
                    </td>
                    <td className={cx("num text-right text-[12.5px]", now > 100 ? "text-bad" : now === 0 ? "text-ink-3" : "")}>{now}%</td>
                    <td className="w-[80px] text-right">
                      {editable && (
                        <div className="flex justify-end gap-0.5">
                          <Button size="sm" variant="quiet" onClick={() => m.update("resources", r.id, { active: !r.active })}>
                            {r.active ? "Archive" : "Restore"}
                          </Button>
                          <Button size="iconSm" variant="quiet" aria-label="Delete" onClick={() => confirmDelete(`${r.name} and their allocations`) && m.remove("resources", r.id)}>
                            <Trash2 size={12} />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[12px] text-ink-3">
        Total weekly capacity {num(ds.resources.filter((r) => r.active).reduce((s, r) => s + r.capacityHours, 0))}h · blended cost{" "}
        {money(ds.resources.filter((r) => r.active).reduce((s, r) => s + r.capacityHours * r.costRate, 0) * 52)}/yr at full utilisation
      </p>
    </div>
  );
}

/* ───────── Unstaffed ───────── */
function Unstaffed() {
  const ds = useDS();
  const inits = useInitiatives();
  const drawer = useInitiativeDrawer();
  const rows = inits
    .filter((i) => i.status === "in_progress" || i.status === "planned")
    .map((i) => {
      const allocs = ds.allocations.filter((a) => a.initiativeId === i.id);
      const coveredTo = allocs.reduce<string | null>((mx, a) => (!mx || a.endDate > mx ? a.endDate : mx), null);
      const gap = !allocs.length ? "No one assigned" : i.end && coveredTo && coveredTo < i.end ? `Staffed only until ${coveredTo}` : null;
      return { i, gap, allocs: allocs.length };
    })
    .filter((r) => r.gap)
    .sort((a, b) => (a.i.start ?? "").localeCompare(b.i.start ?? ""));

  if (!rows.length) return <Empty title="Everything has people on it">Every planned or in-flight initiative has allocations covering its dates.</Empty>;
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {rows.map(({ i, gap, allocs }) => (
        <li key={i.id}>
          <button
            type="button"
            className="grid w-full grid-cols-[1fr_auto] items-center gap-4 py-3 text-left hover:bg-surface-2/60"
            onClick={() => drawer.open(i.id, "people")}
          >
            <span>
              <span className="flex items-center gap-2 text-[14px] font-medium">
                <HealthMark health={i.hr.health} size={7} />
                {i.title}
              </span>
              <span className="text-[12.5px] text-ink-3">
                {i.workstream?.name} · {i.start} → {i.end} · {money(i.budget)}
              </span>
            </span>
            <span className="text-right">
              <Tag className={allocs ? "text-warn" : "text-bad"}>{gap}</Tag>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
