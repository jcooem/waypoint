import { useMemo, useState } from "react";
import { Copy, Printer } from "lucide-react";
import { toast } from "sonner";
import { periodShare, strategySummary } from "@shared/derive";
import { useDS, useInitiatives } from "@/lib/data";
import { useInitiativeDrawer, usePeriod } from "@/lib/hooks";
import { money, num, pct, plural } from "@/lib/format";
import { PeriodPicker } from "@/components/PeriodPicker";
import { Button, Empty, HealthMark, Meter, PageHeader, Segmented, Sparkline, Strength, Tip, cx } from "@/components/ui";

export function StrategyPage() {
  const ds = useDS();
  const inits = useInitiatives();
  const [period, setPeriod] = usePeriod("y");
  const drawer = useInitiativeDrawer();
  const [view, setView] = useState<"goals" | "matrix">("goals");
  const s = useMemo(() => strategySummary(ds, inits, period, money), [ds, inits, period]);

  const matrixRows = useMemo(
    () =>
      [...s.activeInitiatives].sort(
        (a, b) => (a.workstream?.sortOrder ?? 99) - (b.workstream?.sortOrder ?? 99) || b.goalLinks.reduce((x, l) => x + l.strength, 0) - a.goalLinks.reduce((x, l) => x + l.strength, 0),
      ),
    [s],
  );

  const copyNarrative = async () => {
    try {
      await navigator.clipboard.writeText(s.narrative.join(" "));
      toast.success("Summary copied");
    } catch {
      toast.error("Couldn’t copy. Select the text instead.");
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
      <PageHeader
        eyebrow="Report"
        title="Strategy"
        sub="How the work in a period adds up to the goals: what each initiative contributes, where the money goes, and where the gaps are."
        actions={
          <>
            <PeriodPicker value={period} onChange={setPeriod} />
            <Button onClick={() => window.print()}>
              <Printer size={14} /> Print
            </Button>
          </>
        }
      />

      {!ds.goals.length ? (
        <Empty title="No goals yet">Create strategic goals on the Goals & OKRs page, then link initiatives to them.</Empty>
      ) : (
        <>
          {/* Narrative */}
          <section className="break-avoid grid gap-8 border-b border-rule pb-8 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <div className="mb-2 flex items-center gap-3">
                <span className="eyebrow">Summary for {period.label}</span>
                <Button size="sm" variant="quiet" className="no-print" onClick={copyNarrative}>
                  <Copy size={12} /> Copy
                </Button>
              </div>
              <div className="font-serif text-[22px] leading-[1.35] md:text-[24px]">
                {s.narrative.map((p, i) => (
                  <span key={i}>{p} </span>
                ))}
              </div>
            </div>
            <dl className="grid grid-cols-2 content-start gap-x-6 gap-y-4 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
              <Kpi label="Active initiatives" value={String(s.activeInitiatives.length)} />
              <Kpi label="Goals in play" value={String(s.goals.length)} />
              <Kpi label="Investment in period" value={money(s.totalInvestment)} />
              <Kpi label="Tied to a goal" value={pct(s.totalInvestment ? s.alignedInvestment / s.totalInvestment : 0)} warn={s.totalInvestment > 0 && s.alignedInvestment / s.totalInvestment < 0.85} />
            </dl>
          </section>

          {/* Investment by goal bar */}
          {s.totalInvestment > 0 && (
            <section className="break-avoid mt-8">
              <div className="eyebrow mb-2">Where the money goes</div>
              <div className="flex h-[26px] w-full gap-[2px]">
                {s.goals
                  .filter((g) => g.investment > 0)
                  .sort((a, b) => b.investment - a.investment)
                  .map((g, i) => (
                    <Tip key={g.goal.id} content={`${g.goal.title}: ${money(g.investment)} (${pct(g.investmentShare)})`}>
                      <div className="flex h-full min-w-0 items-center overflow-hidden px-1.5 text-[11px]" style={{ width: `${g.investmentShare * 100}%`, background: shade(i), color: i < 3 ? "var(--bg)" : "var(--ink)" }}>
                        <span className="truncate">{pct(g.investmentShare)}</span>
                      </div>
                    </Tip>
                  ))}
                {s.totalInvestment - s.alignedInvestment > 1 && (
                  <Tip content={`Not linked to a goal: ${money(s.totalInvestment - s.alignedInvestment)}`}>
                    <div className="hatch h-full border border-dashed border-rule-strong" style={{ width: `${((s.totalInvestment - s.alignedInvestment) / s.totalInvestment) * 100}%` }} />
                  </Tip>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-ink-2">
                {s.goals
                  .filter((g) => g.investment > 0)
                  .sort((a, b) => b.investment - a.investment)
                  .map((g, i) => (
                    <span key={g.goal.id} className="inline-flex items-center gap-1.5">
                      <span className="h-[8px] w-[8px]" style={{ background: shade(i) }} />
                      {g.goal.title} <span className="num text-ink-3">{money(g.investment)}</span>
                    </span>
                  ))}
              </div>
            </section>
          )}

          <div className="no-print mb-4 mt-10 flex items-center justify-between">
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: "goals", label: "By goal" },
                { value: "matrix", label: "Alignment matrix" },
              ]}
            />
            <span className="text-[12px] text-ink-3">Contribution: ▮ supporting ▮▮ significant ▮▮▮ primary</span>
          </div>

          {view === "matrix" ? (
            <div className="overflow-x-auto border border-rule">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-[1] min-w-[260px] border-b border-r border-rule bg-bg p-2 text-left align-bottom">
                      <span className="eyebrow">Initiative ↓ · Goal →</span>
                    </th>
                    {s.goals.map((g) => (
                      <th key={g.goal.id} className="h-[150px] w-[64px] min-w-[64px] border-b border-rule p-0 align-bottom">
                        <div className="flex h-full items-end justify-center pb-2">
                          <span className="whitespace-nowrap text-left text-[12px] font-medium [writing-mode:vertical-rl] rotate-180" title={g.goal.title}>
                            {g.goal.title.length > 34 ? g.goal.title.slice(0, 33) + "…" : g.goal.title}
                          </span>
                        </div>
                      </th>
                    ))}
                    <th className="border-b border-l border-rule p-2 text-right align-bottom">
                      <span className="eyebrow">In period</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {matrixRows.map((i) => (
                    <tr key={i.id} className="group">
                      <td className="sticky left-0 z-[1] border-b border-r border-rule bg-bg px-2 py-1.5 group-hover:bg-surface-2">
                        <button type="button" className="flex items-center gap-2 text-left hover:underline" onClick={() => drawer.open(i.id)}>
                          <HealthMark health={i.hr.health} size={7} />
                          {i.title}
                        </button>
                      </td>
                      {s.goals.map((g) => {
                        const link = i.goalLinks.find((l) => l.goal.id === g.goal.id);
                        return (
                          <td key={g.goal.id} className="border-b border-rule p-0 text-center group-hover:bg-surface-2">
                            {link ? (
                              <Tip content={link.rationale ?? "No rationale given"}>
                                <div
                                  className="mx-auto flex h-[26px] w-[44px] items-center justify-center"
                                  style={{ background: `color-mix(in oklab, var(--ink) ${link.strength * 22 + 8}%, transparent)`, color: link.strength >= 2 ? "var(--bg)" : "var(--ink)" }}
                                >
                                  <span className="num text-[11px]">{link.strength}</span>
                                </div>
                              </Tip>
                            ) : null}
                          </td>
                        );
                      })}
                      <td className="num border-b border-l border-rule px-2 text-right text-ink-2 group-hover:bg-surface-2">
                        {money(i.budget * periodShare(i.start, i.end, period))}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="sticky left-0 border-r border-rule bg-bg p-2 text-[12px] font-medium">Investment in period</td>
                    {s.goals.map((g) => (
                      <td key={g.goal.id} className="num p-1 text-center text-[11px]">
                        {money(g.investment)}
                      </td>
                    ))}
                    <td className="num border-l border-rule p-2 text-right text-[12px] font-medium">{money(s.totalInvestment)}</td>
                  </tr>
                  <tr>
                    <td className="sticky left-0 border-r border-rule bg-bg p-2 text-[12px] text-ink-3">Initiatives</td>
                    {s.goals.map((g) => (
                      <td key={g.goal.id} className={cx("num p-1 text-center text-[11px]", g.contributors.length === 0 ? "font-medium text-bad" : "text-ink-3")}>
                        {g.contributors.length || "gap"}
                      </td>
                    ))}
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="space-y-10">
              {s.goals.map((g) => (
                <section key={g.goal.id} className="break-avoid grid gap-6 border-t border-rule-strong pt-5 lg:grid-cols-12">
                  <div className="lg:col-span-4">
                    <div className="flex items-center gap-2">
                      <HealthMark health={g.health} />
                      <span className="eyebrow">Weight {g.goal.weight}/5{g.goal.owner ? ` · ${g.goal.owner}` : ""}</span>
                    </div>
                    <h2 className="display mt-1.5 text-[26px]">{g.goal.title}</h2>
                    {g.goal.description && <p className="mt-1.5 text-[13px] text-ink-2">{g.goal.description}</p>}
                    <div className="mt-4 flex items-center gap-3">
                      <Meter value={g.progress} className="max-w-[180px]" height={5} />
                      <span className="num text-[13px]">{g.progress}%</span>
                      <span className="text-[11.5px] text-ink-3">from {g.progressBasis}</span>
                    </div>
                    {g.keyResults.length > 0 && (
                      <ul className="mt-4 space-y-2">
                        {g.keyResults.map(({ kr, attainment }) => (
                          <li key={kr.id} className="flex items-center justify-between gap-3 text-[12.5px]">
                            <span className="min-w-0">
                              <span className="block text-ink-2">{kr.title}</span>
                              <span className="num block text-[11.5px] text-ink-3">
                                {num(kr.current, 2)} {kr.unit} → {num(kr.target, 2)} · {pct(attainment)}
                              </span>
                            </span>
                            <Sparkline values={ds.krCheckins.filter((c) => c.keyResultId === kr.id).map((c) => c.value)} width={56} height={18} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="lg:col-span-8">
                    <div className="mb-2 flex items-baseline justify-between">
                      <span className="eyebrow">How the work gets us there</span>
                      <span className="num text-[12px] text-ink-3">
                        {money(g.investment)} · {num(g.fteMonths, 1)} FTE-months · {pct(g.investmentShare)} of period spend
                      </span>
                    </div>
                    {g.contributors.length === 0 ? (
                      <div className="border border-dashed border-bad/50 bg-bad-soft/40 px-4 py-4 text-[13px]">
                        <span className="font-medium text-bad">Gap.</span> Nothing active in {period.label} supports this goal. Link existing work, or promote an idea.
                      </div>
                    ) : (
                      <ul className="divide-y divide-rule border-y border-rule">
                        {g.contributors.map((c) => (
                          <li key={c.ini.id}>
                            <button type="button" onClick={() => drawer.open(c.ini.id)} className="grid w-full grid-cols-[28px_1fr_auto] items-start gap-3 py-2.5 text-left hover:bg-surface-2/60">
                              <span className="pt-1">
                                <Strength value={c.strength} />
                              </span>
                              <span className="min-w-0">
                                <span className="flex items-center gap-2 text-[13.5px] font-medium">
                                  {c.ini.title}
                                  <HealthMark health={c.ini.hr.health} size={7} />
                                </span>
                                <span className={cx("block text-[12.5px]", c.rationale ? "text-ink-2" : "italic text-ink-3")}>{c.rationale ?? "No rationale recorded"}</span>
                              </span>
                              <span className="num whitespace-nowrap text-right text-[12px] text-ink-3">
                                {money(c.investment)}
                                <br />
                                {c.ini.pct}% done
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              ))}

              {s.orphans.length > 0 && (
                <section className="break-avoid border-t border-rule-strong pt-5">
                  <div className="eyebrow mb-1 text-warn">Not linked to any goal</div>
                  <p className="mb-3 text-[13px] text-ink-2">{plural(s.orphans.length, "active initiative")} with no stated contribution. Either link them or ask why they’re funded.</p>
                  <div className="flex flex-wrap gap-2">
                    {s.orphans.map((o) => (
                      <Button key={o.id} size="sm" onClick={() => drawer.open(o.id)}>
                        {o.title} <span className="num text-ink-3">{money(o.budget)}</span>
                      </Button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className={cx("display mt-0.5 text-[34px]", warn && "text-warn")}>{value}</dd>
    </div>
  );
}

/** Ink-based ramp for the goal investment bar: one hue, varying lightness. */
function shade(i: number) {
  const steps = [88, 70, 55, 42, 32, 24, 18];
  return `color-mix(in oklab, var(--ink) ${steps[i % steps.length]}%, var(--bg))`;
}
