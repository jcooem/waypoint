import { useMemo } from "react";
import { Link } from "react-router";
import { Printer, Info } from "lucide-react";
import { dashboard, goalActiveInPeriod, goalProgress } from "@shared/derive";
import { addDays, diffDays, fmtDate, overlaps } from "@shared/dates";
import { facilityBookings, facilityIssues, facilityWeeks } from "@shared/facility";
import { HEALTH_LABEL } from "@shared/health";
import type { Health } from "@shared/types";
import { useDS, useInitiatives, usePhases, useToday } from "@/lib/data";
import { useInitiativeDrawer, usePeriod } from "@/lib/hooks";
import { money, pct, plural } from "@/lib/format";
import { PeriodPicker } from "@/components/PeriodPicker";
import { Button, Empty, HEALTH_COLOR, HealthMark, Meter, PageHeader, Section, Tip, cx } from "@/components/ui";

export function DashboardPage() {
  const ds = useDS();
  const inits = useInitiatives();
  const today = useToday();
  const [period, setPeriod] = usePeriod("q");
  const drawer = useInitiativeDrawer();
  const d = useMemo(() => dashboard(ds, inits, period, today), [ds, inits, period, today]);
  const ph = usePhases();

  // Shared facilities (labs, environments…): peak booking and open clashes over the next 90 days.
  const facNext = useMemo(() => {
    if (!ph.enabled) return [];
    const to = addDays(today, 90);
    const bookings = facilityBookings(ds);
    const issues = facilityIssues(ds);
    return ds.facilities
      .filter((f) => f.active)
      .map((f) => {
        const weeks = facilityWeeks(f, bookings, ds.facilityBlackouts, today, to);
        const clashes = bookings.filter(
          (w) => w.facilityId === f.id && overlaps(w.startDate, w.endDate, today, to) && (issues.get(w.id) ?? []).some((i) => i.kind !== "unassigned"),
        ).length;
        return { f, peak: Math.max(0, ...weeks.map((w) => w.peak)), clashes };
      });
  }, [ds, ph.enabled, today]);

  const goals = useMemo(
    () =>
      ds.goals
        .filter((g) => goalActiveInPeriod(g, period))
        .sort((a, b) => b.weight - a.weight)
        .map((g) => {
          const contributing = d.active.filter((i) => i.goalLinks.some((l) => l.goal.id === g.id));
          const worst: Health | null = contributing.some((i) => i.hr.health === "off_track") ? "off_track" : contributing.some((i) => i.hr.health === "at_risk") ? "at_risk" : contributing.length ? "on_track" : null;
          return { goal: g, progress: goalProgress(g, ds.keyResults, inits), contributing, worst };
        }),
    [ds, inits, period, d.active],
  );

  if (!ds.initiatives.length) {
    return (
      <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
        <PageHeader eyebrow="Report" title="Board summary" />
        <Empty title="Nothing to report yet" action={<Link to="/settings" className="underline">Load sample data</Link>}>
          Add goals and initiatives and this page becomes the one-page view of plan health you take to the board. To see how it looks, load the sample portfolio from Settings.
        </Empty>
      </div>
    );
  }

  const elapsed = Math.max(0, Math.min(1, (diffDays(today, period.start) + 1) / (diffDays(period.end, period.start) + 1)));

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
      <PageHeader
        eyebrow={`Report · ${ds.settings.orgName}`}
        title="Board summary"
        sub={
          <>
            {period.label}, {fmtDate(period.start)} to {fmtDate(period.end)}. As at {fmtDate(today)}
            {today >= period.start && today <= period.end ? `, ${Math.round(elapsed * 100)}% through the period.` : "."}
          </>
        }
        actions={
          <>
            <PeriodPicker value={period} onChange={setPeriod} />
            <Link to={`/board-update${window.location.search}`} className="px-1 text-[12.5px] text-ink-2 hover:text-ink hover:underline">
              Board update slide →
            </Link>
            <Button onClick={() => window.print()}>
              <Printer size={14} /> Print
            </Button>
          </>
        }
      />

      {/* ── Signal + key figures ── */}
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
        <section className="break-avoid lg:col-span-5">
          <div className="flex items-center gap-2">
            <span className="eyebrow">Plan status</span>
            <Tip
              content={`Budget-weighted. Off track when more than ${pct(ds.settings.thresholds.planOffShare)} of active budget is off track or a board-critical milestone is missed; at risk above ${pct(ds.settings.thresholds.planRiskShare)} at risk or worse. Thresholds are in Settings.`}
            >
              <Info size={12} className="text-ink-3" />
            </Tip>
          </div>
          <div className="mt-2 flex items-end gap-4">
            <div className="display text-[64px] md:text-[76px]" style={{ color: HEALTH_COLOR[d.plan.health] }}>
              {HEALTH_LABEL[d.plan.health]}
            </div>
          </div>
          <Gauge health={d.plan.health} />
          <ul className="mt-4 space-y-1.5">
            {d.plan.reasons.map((r, i) => (
              <li key={i} className="flex gap-2 text-[13.5px] text-ink-2">
                <span className="mt-[7px] h-[5px] w-[5px] shrink-0 bg-ink-3" />
                {r}
              </li>
            ))}
          </ul>
        </section>

        <section className="break-avoid grid grid-cols-2 border-t border-rule lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-10">
          <Figure label="Active initiatives" value={String(d.active.length)}>
            <span className="inline-flex items-center gap-1">
              <HealthMark health="on_track" size={7} /> {d.plan.counts.on_track}
            </span>
            <span className="inline-flex items-center gap-1">
              <HealthMark health="at_risk" size={7} /> {d.plan.counts.at_risk}
            </span>
            <span className="inline-flex items-center gap-1">
              <HealthMark health="off_track" size={7} /> {d.plan.counts.off_track}
            </span>
          </Figure>
          <Figure label="Delivered in period" value={String(d.completed.length)} border="left">
            {d.completed.length ? d.completed.slice(0, 2).map((c) => c.title).join(", ") + (d.completed.length > 2 ? "…" : "") : "None yet"}
          </Figure>
          <Figure label="Spend vs plan to date" value={money(d.budget.actual)} border="top">
            <div className="w-full">
              <div className="mb-1">
                {money(d.budget.plannedToDate)} planned to date · {money(d.budget.planned)} for the period
              </div>
              <Meter value={d.budget.actual} max={Math.max(d.budget.plannedToDate, d.budget.actual) || 1} tone={d.budget.actual > d.budget.plannedToDate * 1.1 ? "off_track" : "ink"} />
            </div>
          </Figure>
          <Figure label="Capacity, next 3 months" value={pct(d.utilization)} border="top-left">
            {d.overAllocated ? <span className="text-bad">{plural(d.overAllocated, "person", "people")} over-allocated</span> : "No one over-allocated"}
          </Figure>
        </section>
      </div>

      {/* ── Goals + workstreams ── */}
      <div className="mt-12 grid gap-x-10 gap-y-10 lg:grid-cols-12">
        <Section className="lg:col-span-7" title="Strategic goals" aside={<Link to="/strategy" className="hover:text-ink">Strategy detail →</Link>}>
          <ul className="divide-y divide-rule">
            {goals.map(({ goal, progress, contributing, worst }) => (
              <li key={goal.id} className="grid grid-cols-[1fr_120px_44px] items-center gap-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <HealthMark health={worst} size={7} />
                    <span className="truncate text-[13.5px] font-medium">{goal.title}</span>
                  </div>
                  <div className="pl-[15px] text-[12px] text-ink-3">
                    {plural(contributing.length, "initiative")} contributing · progress from {progress.basis}
                  </div>
                </div>
                <Meter value={progress.value} />
                <span className="num text-right text-[13px]">{progress.value}%</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section className="lg:col-span-5" title="Health by workstream">
          <div className="space-y-4">
            {d.byWorkstream.map((g) => {
              const total = g.items.length || 1;
              return (
                <div key={g.workstream?.id ?? "none"}>
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="flex items-center gap-2 text-[13.5px] font-medium">
                      {g.workstream && <span className="h-[8px] w-[8px] rounded-[1.5px]" style={{ background: g.workstream.color }} />}
                      {g.workstream?.name ?? "No workstream"}
                    </span>
                    <span className="num text-[12px] text-ink-3">{g.items.length} active</span>
                  </div>
                  <div className="flex h-[14px] w-full gap-[2px]">
                    {(["on_track", "at_risk", "off_track", "none"] as const).map((h) =>
                      g.counts[h] ? (
                        <Tip key={h} content={`${g.counts[h]} ${h === "none" ? "without a signal" : HEALTH_LABEL[h].toLowerCase()}`}>
                          <div className="h-full" style={{ width: `${(g.counts[h] / total) * 100}%`, background: h === "none" ? "var(--surface-3)" : HEALTH_COLOR[h] }} />
                        </Tip>
                      ) : null,
                    )}
                    {!g.items.length && <div className="h-full w-full bg-surface-2" />}
                  </div>
                  <div className="num mt-1 flex gap-3 text-[11.5px] text-ink-3">
                    <span>{g.counts.on_track} on track</span>
                    <span>{g.counts.at_risk} at risk</span>
                    <span>{g.counts.off_track} off track</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      </div>

      {/* ── Attention + milestones ── */}
      <div className="mt-12 grid gap-x-10 gap-y-10 lg:grid-cols-12">
        <Section className="lg:col-span-7" title="Needs attention" aside={`${d.attention.length} of ${d.active.length}`}>
          {d.attention.length === 0 ? (
            <p className="text-[13.5px] text-ink-2">Every active initiative is on track.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {d.attention.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => drawer.open(i.id)} className="grid w-full grid-cols-[14px_1fr_auto] items-start gap-2 py-2.5 text-left hover:bg-surface-2/60">
                    <span className="mt-[5px]">
                      <HealthMark health={i.hr.health} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium">{i.title}</span>
                      <span className="block text-[12.5px] text-ink-2">{i.hr.reason}</span>
                      {ds.statusReports
                        .filter((r) => r.initiativeId === i.id)
                        .sort((a, b) => b.date.localeCompare(a.date))
                        .slice(0, 1)
                        .map((r) => (
                          <span key={r.id} className="mt-0.5 block text-[12.5px] text-ink-3">
                            “{r.summary}” <span className="num">({fmtDate(r.date, false)})</span>
                          </span>
                        ))}
                    </span>
                    <span className="num whitespace-nowrap pl-2 text-right text-[12px] text-ink-3">
                      {money(i.budget)}
                      <br />
                      due {fmtDate(i.end)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section className="lg:col-span-5" title="Milestones · next 90 days">
          {d.upcoming.length === 0 ? (
            <p className="text-[13.5px] text-ink-2">No milestones in the next 90 days.</p>
          ) : (
            <ol className="relative ml-[5px] border-l border-rule">
              {d.upcoming.map((m) => (
                <li key={m.id} className="relative py-1.5 pl-5">
                  <span
                    className="absolute -left-[5px] top-[11px] h-[9px] w-[9px] rotate-45"
                    style={{ background: m.overdue ? "var(--bad)" : m.boardCritical ? "var(--accent)" : "var(--bg)", border: m.overdue || m.boardCritical ? "none" : "1.5px solid var(--ink-2)" }}
                  />
                  <div className="flex items-baseline gap-3">
                    <span className={cx("num w-[64px] shrink-0 text-[12px]", m.overdue ? "text-bad" : "text-ink-2")}>{fmtDate(m.date, false)}</span>
                    <span className="text-[13.5px]">
                      {m.title}
                      {m.boardCritical && <span className="ml-2 text-[11px] font-medium uppercase tracking-wide text-accent">Board-critical</span>}
                      {m.overdue && <span className="ml-2 text-[11px] font-medium uppercase tracking-wide text-bad">Overdue</span>}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {d.recent.length > 0 && (
            <div className="mt-5">
              <div className="eyebrow mb-1.5">Hit in the last 90 days</div>
              <ul className="space-y-1">
                {d.recent.map((m) => (
                  <li key={m.id} className="flex items-baseline gap-3 text-[13px]">
                    <span className="num w-[64px] shrink-0 text-[12px] text-ink-3">{fmtDate(m.achievedDate, false)}</span>
                    <span>
                      {m.title} <span className={cx("text-[11.5px]", m.met ? "text-good" : "text-warn")}>{m.met ? "on time" : `${diffDays(m.achievedDate!, m.date)}d late`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      </div>

      {/* ── Risks + spend ── */}
      <div className="mt-12 grid gap-x-10 gap-y-10 pb-10 lg:grid-cols-12">
        <Section className="lg:col-span-7" title="Top risks">
          {d.topRisks.length === 0 ? (
            <p className="text-[13.5px] text-ink-2">No open risks.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {d.topRisks.map((r) => (
                <li key={r.id} className="grid grid-cols-[34px_1fr] gap-3 py-2.5">
                  <span
                    className="num inline-flex h-6 items-center justify-center rounded-[3px] text-[12px] font-medium"
                    style={{ background: r.score >= 15 ? "var(--bad-soft)" : r.score >= 8 ? "var(--warn-soft)" : "var(--surface-2)", color: r.score >= 15 ? "var(--bad)" : r.score >= 8 ? "var(--warn)" : "var(--ink-2)" }}
                  >
                    {r.score}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px]">{r.title}</div>
                    <div className="text-[12.5px] text-ink-3">
                      {r.initiative && (
                        <button type="button" className="hover:text-ink hover:underline" onClick={() => drawer.open(r.initiative!.id)}>
                          {r.initiative.title}
                        </button>
                      )}
                      {r.mitigation && <> · {r.mitigation}</>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <div className="lg:col-span-5">
        {facNext.length > 0 && (
          <Section title={`${ph.fac.plural}, next 90 days`} className="mb-10">
            <ul className="divide-y divide-rule">
              {facNext.map(({ f, peak, clashes }) => (
                <li key={f.id} className="flex items-baseline gap-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <Tip content={`Most activities booked at once in the next 90 days, against the ${f.capacity} it can host`}>
                    <span className={cx("num text-[12px]", peak > f.capacity ? "text-bad" : "text-ink-2")}>
                      {peak}/{f.capacity} peak
                    </span>
                  </Tip>
                  <span className={cx("w-[96px] text-right text-[12px]", clashes ? "font-medium text-bad" : "text-good")}>{clashes ? plural(clashes, "clash", "clashes") : "Fits"}</span>
                </li>
              ))}
            </ul>
            <Link to="/resources?tab=facilities" className="mt-2 inline-block text-[12px] text-ink-3 hover:text-ink hover:underline">
              {ph.fac.singular} bookings →
            </Link>
          </Section>
        )}
        <Section title="Investment in period">
          <dl className="grid grid-cols-2 gap-y-3 text-[13px]">
            <dt className="text-ink-2">Planned, capex</dt>
            <dd className="num text-right">{money(d.budget.capex)}</dd>
            <dt className="text-ink-2">Planned, opex</dt>
            <dd className="num text-right">{money(d.budget.opex)}</dd>
            <dt className="border-t border-rule pt-3 font-medium">Planned total</dt>
            <dd className="num border-t border-rule pt-3 text-right font-medium">{money(d.budget.planned)}</dd>
            <dt className="text-ink-2">Actual, pro-rated</dt>
            <dd className="num text-right">{money(d.budget.actual)}</dd>
          </dl>
          <p className="mt-3 text-[12px] text-ink-3">Each initiative’s budget is spread evenly over its dates; only the share inside {period.label} is counted.</p>
        </Section>
        </div>
      </div>
    </div>
  );
}

function Figure({ label, value, children, border }: { label: string; value: string; children?: React.ReactNode; border?: "left" | "top" | "top-left" }) {
  return (
    <div className={cx("py-5 pr-4", border === "left" && "border-l border-rule pl-6", border === "top" && "border-t border-rule", border === "top-left" && "border-l border-t border-rule pl-6")}>
      <div className="eyebrow">{label}</div>
      <div className="display mt-1 text-[44px]">{value}</div>
      {children && <div className="mt-1.5 flex flex-wrap gap-3 text-[12.5px] text-ink-2">{children}</div>}
    </div>
  );
}

/** Three-segment instrument; the active segment is filled. */
function Gauge({ health }: { health: Health }) {
  const segs: Health[] = ["on_track", "at_risk", "off_track"];
  return (
    <div className="mt-3 grid max-w-[420px] grid-cols-3 gap-[3px]">
      {segs.map((s) => (
        <div key={s}>
          <div className="h-[6px]" style={{ background: s === health ? HEALTH_COLOR[s] : "var(--surface-3)" }} />
          <div className={cx("mt-1 text-[11px]", s === health ? "font-medium text-ink" : "text-ink-3")}>{HEALTH_LABEL[s]}</div>
        </div>
      ))}
    </div>
  );
}
