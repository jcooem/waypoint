import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { addMonths, endOfMonth, fmtDate, fmtMonth, overlaps, startOfMonth, todayISO } from "@shared/dates";
import { monthsBetween } from "@shared/derive";
import { blackoutsFor, facilityBookings, facilityIssues, facilityWeeks } from "@shared/facility";
import type { Facility, WorkItem } from "@shared/types";
import { useDS, useMutations, usePhases, useToday, canEdit } from "@/lib/data";
import { useInitiativeDrawer } from "@/lib/hooks";
import { Button, CommitInput, Empty, Section, Select, Tip, Toggle, confirmDelete, cx } from "@/components/ui";

/**
 * Shared facilities (labs, test environments, sites…): what exists, when it's unavailable,
 * how booked it is month by month, and which bookings clash.
 */
export function Facilities() {
  const ds = useDS();
  const ph = usePhases();
  const issues = useMemo(() => facilityIssues(ds), [ds]);
  const clashCount = [...issues.values()].filter((l) => l.some((i) => i.kind !== "unassigned")).length;
  return (
    <div className="space-y-12">
      <p className="max-w-[80ch] text-[13px] text-ink-2">
        Work items in a phase that needs a {ph.fac.singular.toLowerCase()} ({ph.facilityPhases.map((p) => p.label).join(", ") || "none set up yet"}) book time here. A{" "}
        {ph.fac.singular.toLowerCase()} can host a set number of activities at once. Clashes and blackout overlaps put the initiative at risk. Phases are set up in Settings.
      </p>
      <Load />
      <Clashes issues={issues} count={clashCount} />
      <FacilityList />
      <Blackouts />
    </div>
  );
}

function FacilityList() {
  const ds = useDS();
  const m = useMutations();
  const ph = usePhases();
  const ed = canEdit(ds);
  const booked = (f: Facility) => ds.workItems.filter((w) => w.facilityId === f.id).length;
  return (
    <Section title={ph.fac.plural} aside={`What can be booked, and how many activities each can host at once`}>
      {ds.facilities.length === 0 ? (
        <p className="text-[13px] text-ink-3">None yet. Add one for each {ph.fac.singular.toLowerCase()} that work has to be scheduled into.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th className="w-[160px] text-right">At the same time</th>
              <th className="w-[110px] text-right">Bookings</th>
              <th className="w-[110px]">Active</th>
              <th className="w-[44px]" />
            </tr>
          </thead>
          <tbody>
            {ds.facilities.map((f) => (
              <tr key={f.id} className={cx(!f.active && "opacity-60")}>
                <td>
                  <CommitInput className="field-bare font-medium" value={f.name} onCommit={(v) => v.trim() && m.update("facilities", f.id, { name: v.trim() })} disabled={!ed} />
                </td>
                <td>
                  <CommitInput
                    className="field-bare num text-right"
                    type="number"
                    min={1}
                    value={f.capacity}
                    onCommit={(v) => m.update("facilities", f.id, { capacity: Math.max(1, Math.round(Number(v) || 1)) })}
                    disabled={!ed}
                  />
                </td>
                <td className="num text-right text-[12px] text-ink-3">{booked(f) || ""}</td>
                <td>
                  <Toggle checked={f.active} onChange={(v) => ed && m.update("facilities", f.id, { active: v })} label={f.active ? "Yes" : "No"} />
                </td>
                <td>
                  {ed && (
                    <Button
                      size="iconSm"
                      variant="quiet"
                      aria-label={`Delete ${ph.fac.singular.toLowerCase()}`}
                      onClick={() => {
                        const n = booked(f);
                        const extra = n ? ` ${n} work item${n === 1 ? "" : "s"} will become unbooked.` : "";
                        if (window.confirm(`Delete ${ph.fac.singular.toLowerCase()} “${f.name}”?${extra}`)) m.remove("facilities", f.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ed && (
        <Button size="sm" className="mt-2" variant="quiet" onClick={() => m.create("facilities", { name: `New ${ph.fac.singular.toLowerCase()}`, capacity: 1, sortOrder: ds.facilities.length })}>
          <Plus size={13} /> {ph.fac.singular}
        </Button>
      )}
    </Section>
  );
}

function Blackouts() {
  const ds = useDS();
  const m = useMutations();
  const ph = usePhases();
  const ed = canEdit(ds);
  const today = useToday();
  return (
    <Section title="Blackouts" aside={`When ${ph.fac.plural.toLowerCase()} can't be booked: peak season, audits, upgrades`}>
      {ds.facilityBlackouts.length === 0 ? (
        <p className="text-[13px] text-ink-3">None.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Reason</th>
              <th className="w-[220px]">Applies to</th>
              <th className="w-[150px]">From</th>
              <th className="w-[150px]">To</th>
              <th className="w-[44px]" />
            </tr>
          </thead>
          <tbody>
            {ds.facilityBlackouts.map((b) => (
              <tr key={b.id} className={cx(b.endDate < today && "opacity-60")}>
                <td>
                  <CommitInput className="field-bare" value={b.name} onCommit={(v) => v.trim() && m.update("facilityBlackouts", b.id, { name: v.trim() })} disabled={!ed} />
                </td>
                <td>
                  <Select
                    className="field-bare"
                    value={b.facilityId}
                    onChange={(v) => m.update("facilityBlackouts", b.id, { facilityId: v })}
                    options={ds.facilities.map((f) => ({ value: f.id, label: f.name }))}
                    placeholder={`All ${ph.fac.plural.toLowerCase()}`}
                    disabled={!ed}
                  />
                </td>
                <td>
                  <CommitInput
                    className="field-bare num text-[12px]"
                    type="date"
                    value={b.startDate}
                    onCommit={(v) => v && m.update("facilityBlackouts", b.id, { startDate: v, ...(v > b.endDate ? { endDate: v } : {}) })}
                    disabled={!ed}
                  />
                </td>
                <td>
                  <CommitInput className="field-bare num text-[12px]" type="date" value={b.endDate} onCommit={(v) => v && m.update("facilityBlackouts", b.id, { endDate: v < b.startDate ? b.startDate : v })} disabled={!ed} />
                </td>
                <td>
                  {ed && (
                    <Button size="iconSm" variant="quiet" aria-label="Delete blackout" onClick={() => confirmDelete(`blackout “${b.name}”`) && m.remove("facilityBlackouts", b.id)}>
                      <Trash2 size={12} />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ed && (
        <Button size="sm" className="mt-2" variant="quiet" onClick={() => m.create("facilityBlackouts", { name: "Unavailable", facilityId: null, startDate: todayISO(), endDate: todayISO() })}>
          <Plus size={13} /> Blackout
        </Button>
      )}
    </Section>
  );
}

/* ───────── Month-by-month load ───────── */
function Load() {
  const ds = useDS();
  const ph = usePhases();
  const today = useToday();
  const [offset, setOffset] = useState(-1);
  const months = useMemo(() => monthsBetween(addMonths(startOfMonth(today), offset), 12), [today, offset]);
  const bookings = useMemo(() => facilityBookings(ds), [ds]);
  const iniTitle = useMemo(() => new Map(ds.initiatives.map((i) => [i.id, i.title])), [ds.initiatives]);
  const active = ds.facilities.filter((f) => f.active);

  if (!active.length) return <Empty title={`No ${ph.fac.plural.toLowerCase()} yet`}>Add them below, then book facility-phase work into them from the Gantt (click a task’s avatar).</Empty>;

  return (
    <Section
      title={`${ph.fac.singular} load`}
      aside={
        <span className="flex items-center gap-1">
          <Button size="iconSm" variant="quiet" onClick={() => setOffset(offset - 3)} aria-label="Earlier">
            <ChevronLeft size={13} />
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setOffset(-1)}>
            This month
          </Button>
          <Button size="iconSm" variant="quiet" onClick={() => setOffset(offset + 3)} aria-label="Later">
            <ChevronRight size={13} />
          </Button>
        </span>
      }
    >
      <p className="mb-3 text-[13px] text-ink-2">Most activities running on any working day in the month, against what the {ph.fac.singular.toLowerCase()} can host. Striped months include a blackout.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] table-fixed border-collapse text-[12px]">
          <thead>
            <tr>
              <th className="w-[220px] pb-1.5 text-left">
                <span className="eyebrow">{ph.fac.singular}</span>
              </th>
              {months.map((mo) => (
                <th key={mo} className={cx("num pb-1.5 text-center text-[11px] font-medium", mo === startOfMonth(today) ? "text-ink" : "text-ink-3")}>
                  {fmtMonth(mo, mo.slice(5, 7) === "01" || mo === months[0])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {active.map((f) => {
              const bos = blackoutsFor(f.id, ds.facilityBlackouts);
              return (
                <tr key={f.id}>
                  <td className="border-b border-rule py-1.5 pr-3">
                    <div className="truncate text-[13px]">{f.name}</div>
                    <div className="text-[11px] text-ink-3">{f.capacity} at a time</div>
                  </td>
                  {months.map((mo) => {
                    const end = endOfMonth(mo);
                    const weeks = facilityWeeks(f, bookings, ds.facilityBlackouts, mo, end);
                    const peak = Math.max(0, ...weeks.map((w) => w.peak));
                    const items = [...new Map(weeks.flatMap((w) => w.items).filter((w) => overlaps(w.startDate, w.endDate, mo, end)).map((w) => [w.id, w])).values()];
                    const blackout = bos.find((b) => overlaps(b.startDate, b.endDate, mo, end));
                    const over = peak > f.capacity;
                    const u = f.capacity ? peak / f.capacity : 0;
                    const tip = (
                      <div className="space-y-0.5">
                        <div className="font-medium">
                          {f.name} · {fmtMonth(mo)}
                        </div>
                        {blackout && (
                          <div>
                            Unavailable {fmtDate(blackout.startDate, false)}–{fmtDate(blackout.endDate, false)}: {blackout.name}
                          </div>
                        )}
                        <div>
                          Up to {peak} of {f.capacity} at once{over ? " (overbooked)" : ""}
                        </div>
                        {items.map((w: WorkItem) => (
                          <div key={w.id} className="opacity-80">
                            {iniTitle.get(w.initiativeId)}: {w.title} ({ph.of(w).label}, {fmtDate(w.startDate, false)}–{fmtDate(w.endDate, false)})
                          </div>
                        ))}
                      </div>
                    );
                    return (
                      <td key={mo} className="border-b border-l border-rule p-0">
                        <Tip content={peak || blackout ? tip : null}>
                          <div
                            className={cx("num flex h-[38px] items-center justify-center text-[11.5px]", over && "font-medium")}
                            style={{
                              background: over
                                ? "color-mix(in oklab, var(--bad) 55%, var(--bg))"
                                : peak
                                  ? `color-mix(in oklab, var(--ink) ${Math.round(6 + Math.min(1, u) * 30)}%, var(--bg))`
                                  : undefined,
                              color: over ? "var(--bg)" : undefined,
                              backgroundImage: blackout ? "repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in oklab, var(--ink) 25%, transparent) 4px 5.5px)" : undefined,
                            }}
                          >
                            {peak ? `${peak}/${f.capacity}` : ""}
                          </div>
                        </Tip>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/* ───────── Clashes ───────── */
function Clashes({ issues, count }: { issues: ReturnType<typeof facilityIssues>; count: number }) {
  const ds = useDS();
  const ph = usePhases();
  const drawer = useInitiativeDrawer();
  const itemById = new Map(ds.workItems.map((w) => [w.id, w]));
  const iniTitle = new Map(ds.initiatives.map((i) => [i.id, i.title]));
  const rows = [...issues.entries()]
    .flatMap(([id, list]) => list.map((i) => ({ item: itemById.get(id)!, issue: i })))
    .filter((r) => r.item)
    .sort((a, b) => (a.issue.kind === "unassigned" ? 1 : 0) - (b.issue.kind === "unassigned" ? 1 : 0) || a.item.startDate.localeCompare(b.item.startDate));

  return (
    <Section title="Clashes" aside={count ? `${count} booking${count === 1 ? "" : "s"} need attention` : "No clashes"}>
      {rows.length === 0 ? (
        <p className="text-[13px] text-ink-3">Every open booking fits its {ph.fac.singular.toLowerCase()}’s capacity and avoids blackouts.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Initiative</th>
              <th>Work item</th>
              <th className="w-[120px]">Phase</th>
              <th className="w-[150px]">Dates</th>
              <th>Problem</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ item, issue }, i) => (
              <tr key={`${item.id}-${i}`}>
                <td>
                  <button type="button" className="text-left hover:underline" onClick={() => drawer.open(item.initiativeId)}>
                    {iniTitle.get(item.initiativeId)}
                  </button>
                </td>
                <td className="text-ink-2">{item.title}</td>
                <td>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-[9px] w-[9px] rounded-[2px]" style={{ background: ph.of(item).color }} />
                    {ph.of(item).label}
                  </span>
                </td>
                <td className="num text-[12px] text-ink-2">
                  {fmtDate(item.startDate, false)} – {fmtDate(item.endDate, false)}
                </td>
                <td className={issue.kind === "unassigned" ? "text-ink-3" : "text-bad"}>{issue.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
