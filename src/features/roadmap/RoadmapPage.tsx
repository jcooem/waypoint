import { useEffect, useMemo, useRef } from "react";
import { Printer } from "lucide-react";
import { addDays, addMonths, fmtDate, todayISO, type ISODate } from "@shared/dates";
import type { EnrichedInitiative } from "@shared/derive";
import { HEALTH_LABEL } from "@shared/health";
import type { Health } from "@shared/types";
import { useDS, useInitiatives, usePhases } from "@/lib/data";
import { useInitiativeDrawer, useLocalState } from "@/lib/hooks";
import { buildScale, type Zoom } from "@/lib/timescale";
import { Button, Empty, HEALTH_COLOR, PageHeader, Segmented, Select, Tip, Toggle, cx } from "@/components/ui";
import { NowNextLater } from "../prioritize/NowNextLater";

type GroupBy = "workstream" | "goal" | "owner";
type ColorBy = "health" | "workstream" | "status";

const LANE_ROW = 30;

export function RoadmapPage() {
  const ds = useDS();
  const ph = usePhases();
  const inits = useInitiatives();
  const drawer = useInitiativeDrawer();
  const [view, setView] = useLocalState<"timeline" | "nnl">("rm.view", "timeline");
  const [groupBy, setGroupBy] = useLocalState<GroupBy>("rm.group", "workstream");
  const [colorBy, setColorBy] = useLocalState<ColorBy>("rm.color", "health");
  const [zoom, setZoom] = useLocalState<Zoom>("rm.zoom", "quarter");
  const [showProposed, setShowProposed] = useLocalState("rm.proposed", true);
  const [showDone, setShowDone] = useLocalState("rm.done", false);
  const today = todayISO();
  const scroller = useRef<HTMLDivElement>(null);

  const list = useMemo(
    () => inits.filter((i) => i.start && i.end && i.status !== "cancelled" && (showProposed || i.status !== "proposed") && (showDone || i.status !== "done")),
    [inits, showProposed, showDone],
  );

  // Start at the earliest visible initiative (max 12 months back) so every bar shows its label.
  const scale = useMemo(() => {
    const s = addMonths(today, -1);
    const e = addMonths(today, zoom === "year" ? 24 : zoom === "quarter" ? 15 : 8);
    const minS = list.reduce<ISODate>((a, i) => (i.start! < a ? i.start! : a), s);
    const maxE = list.reduce<ISODate>((a, i) => (i.end! > a ? i.end! : a), e);
    return buildScale(minS < addMonths(today, -12) ? addMonths(today, -12) : minS, maxE, zoom === "week" ? "month" : zoom, ds.settings.fiscalYearStartMonth);
  }, [list, zoom, today, ds.settings.fiscalYearStartMonth]);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = 0;
  }, [scale, view]);

  const lanes = useMemo(() => {
    const groups = new Map<string, { key: string; label: string; color?: string; items: EnrichedInitiative[]; order: number }>();
    const add = (key: string, label: string, i: EnrichedInitiative, order: number, color?: string) => {
      if (!groups.has(key)) groups.set(key, { key, label, items: [], order, color });
      groups.get(key)!.items.push(i);
    };
    list.forEach((i) => {
      if (groupBy === "workstream") add(String(i.workstreamId ?? 0), i.workstream?.name ?? "No workstream", i, i.workstream?.sortOrder ?? 99, i.workstream?.color);
      else if (groupBy === "owner") add(i.owner ?? "—", i.owner ?? "No owner", i, 0);
      else {
        const primary = i.goalLinks[0];
        if (primary) add(String(primary.goal.id), primary.goal.title, i, primary.goal.sortOrder);
        else add("0", "Not linked to a goal", i, 999);
      }
    });
    // Greedy packing into rows so bars never overlap.
    return [...groups.values()]
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
      .map((g) => {
        const rows: ISODate[] = [];
        const placed = g.items
          .sort((a, b) => a.start!.localeCompare(b.start!))
          .map((i) => {
            const labelDays = Math.ceil(Math.min(240, i.title.length * 6.5) / scale.ppd);
            let r = rows.findIndex((end) => end < i.start!);
            if (r === -1) {
              r = rows.length;
              rows.push("");
            }
            const visualEnd = addDays(i.start!, Math.max(labelDays, 0));
            rows[r] = addDays(i.end! > visualEnd ? i.end! : visualEnd, 4);
            return { ini: i, row: r };
          });
        return { ...g, placed, rowCount: Math.max(1, rows.length) };
      });
  }, [list, groupBy, scale.ppd]);

  const colorOf = (i: EnrichedInitiative) => {
    if (colorBy === "workstream") return i.workstream?.color ?? "var(--ink-2)";
    if (colorBy === "status") return i.status === "proposed" ? "var(--ink-3)" : i.status === "planned" ? "var(--ink-2)" : i.status === "done" ? "var(--good)" : "var(--ink)";
    return i.hr.health ? HEALTH_COLOR[i.hr.health] : "var(--ink-3)";
  };

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-6 md:px-8">
        <PageHeader
          eyebrow="Plan"
          title="Roadmap"
          sub="The presentation view. One bar per initiative, packed into lanes. Use the Gantt for the detail."
          actions={
            <>
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: "timeline", label: "Timeline" },
                  { value: "nnl", label: "Now · Next · Later" },
                ]}
              />
              <Button onClick={() => window.print()}>
                <Printer size={14} /> Print
              </Button>
            </>
          }
        />
      </div>

      {view === "nnl" ? (
        <div className="px-5 pb-10 md:px-8">
          <p className="mb-4 text-[13px] text-ink-2">Drag cards between columns. Dates stay as they are; this is about commitment, not schedule.</p>
          <NowNextLater />
        </div>
      ) : (
        <>
          <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-3 md:px-8">
            <Segmented
              size="sm"
              value={zoom}
              onChange={setZoom}
              options={[
                { value: "month", label: "Months" },
                { value: "quarter", label: "Quarters" },
                { value: "year", label: "Years" },
              ]}
            />
            <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
              Lanes
              <Select
                className="field h-7 w-auto text-[12.5px]"
                value={groupBy}
                onChange={(v) => v && setGroupBy(v as GroupBy)}
                options={[
                  { value: "workstream", label: "Workstream" },
                  { value: "goal", label: "Primary goal" },
                  { value: "owner", label: "Owner" },
                ]}
              />
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
              Colour
              <Select
                className="field h-7 w-auto text-[12.5px]"
                value={colorBy}
                onChange={(v) => v && setColorBy(v as ColorBy)}
                options={[
                  { value: "health", label: "Health" },
                  { value: "workstream", label: "Workstream" },
                  { value: "status", label: "Status" },
                ]}
              />
            </label>
            <Toggle checked={showProposed} onChange={setShowProposed} label="Proposed" />
            <Toggle checked={showDone} onChange={setShowDone} label="Done" />
            {colorBy === "health" && (
              <div className="ml-auto flex items-center gap-3 text-[11.5px] text-ink-3">
                {(["on_track", "at_risk", "off_track"] as Health[]).map((h) => (
                  <span key={h} className="flex items-center gap-1.5">
                    <span className="h-[8px] w-[14px]" style={{ background: HEALTH_COLOR[h] }} />
                    {HEALTH_LABEL[h]}
                  </span>
                ))}
                <span className="flex items-center gap-1.5">
                  <span className="h-[8px] w-[14px] border border-dashed border-ink-3" /> Proposed
                </span>
                {list.some((i) => i.facilityStart) && (
                  <Tip content={`Hatched: time in a ${ph.fac.singular.toLowerCase()}. The black tick is ${ph.buildComplete.toLowerCase()}.`}>
                    <span className="flex items-center gap-1.5">
                      <span className="h-[8px] w-[14px]" style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, var(--ink-3) 3px 4.5px)" }} />
                      {ph.fac.singular} time
                    </span>
                  </Tip>
                )}
              </div>
            )}
          </div>

          {list.length === 0 ? (
            <div className="px-5 md:px-8">
              <Empty title="Nothing scheduled">Give initiatives start and end dates to see them here.</Empty>
            </div>
          ) : (
            <div ref={scroller} className="print-full min-h-0 flex-1 overflow-auto border-t border-rule">
              <div className="relative" style={{ width: 200 + scale.width }}>
                {/* header */}
                <div className="sticky top-0 z-20 flex h-[46px] border-b border-rule-strong bg-bg">
                  <div className="sticky left-0 z-30 w-[200px] shrink-0 border-r border-rule-strong bg-bg" />
                  <div className="relative" style={{ width: scale.width }}>
                    {scale.top.map((t, i) => (
                      <div key={i} className="absolute top-0 flex h-[22px] items-center border-l border-rule-strong px-2 text-[12px] font-medium" style={{ left: t.x, width: t.w }}>
                        <span className="truncate">{t.label}</span>
                      </div>
                    ))}
                    {scale.bottom.map((t, i) => (
                      <div key={i} className="absolute top-[22px] flex h-[24px] items-center border-l border-rule px-1.5 text-[11px] text-ink-3" style={{ left: t.x, width: t.w }}>
                        <span className="truncate">{t.w > 26 ? t.label : ""}</span>
                      </div>
                    ))}
                    {ds.milestones
                      .filter((x) => x.boardCritical || x.kind === "board")
                      .map((x) => (
                        <Tip key={x.id} content={`${x.title} · ${fmtDate(x.date)}`}>
                          <div
                            className="absolute bottom-[-5px] z-10 h-[9px] w-[9px] rotate-45"
                            style={{ left: scale.x(x.date) + scale.ppd / 2 - 4.5, background: x.achievedDate ? "var(--good)" : x.kind === "board" ? "var(--ink)" : "var(--accent)" }}
                          />
                        </Tip>
                      ))}
                  </div>
                </div>

                {/* lanes */}
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0" style={{ left: 200, width: scale.width }}>
                    {scale.bottom.map((t, i) => (
                      <div key={i} className="absolute inset-y-0 border-l border-rule/70" style={{ left: t.x }} />
                    ))}
                    {scale.top.map((t, i) => (
                      <div key={i} className="absolute inset-y-0 border-l border-rule-strong/70" style={{ left: t.x }} />
                    ))}
                    <div className="absolute inset-y-0 w-[1.5px] bg-accent" style={{ left: scale.x(today) }}>
                      <span className="absolute -left-[13px] top-1 bg-accent px-1 text-[9.5px] font-semibold uppercase tracking-wider text-accent-ink">Today</span>
                    </div>
                  </div>

                  {lanes.map((lane) => (
                    <div key={lane.key} className="flex border-b border-rule-strong">
                      <div className="sticky left-0 z-10 w-[200px] shrink-0 border-r border-rule-strong bg-bg px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          {lane.color && <span className="mt-[5px] h-[9px] w-[9px] shrink-0 rounded-[1.5px]" style={{ background: lane.color }} />}
                          <span className="text-[13px] font-semibold leading-snug">{lane.label}</span>
                        </div>
                        <div className="num mt-0.5 pl-[17px] text-[11px] text-ink-3">{lane.items.length}</div>
                      </div>
                      <div className="relative" style={{ width: scale.width, height: lane.rowCount * LANE_ROW + 16 }}>
                        {lane.placed.map(({ ini, row }) => {
                          const left = scale.x(ini.start!);
                          const width = Math.max(6, scale.xEnd(ini.end!) - left);
                          const color = colorOf(ini);
                          const proposed = ini.status === "proposed";
                          // Facility time (lab, test environment...) hatched, with a tick where build work ends.
                          const fac = ini.facilityStart && ini.facilityDone ? { x: scale.x(ini.facilityStart) - left, w: Math.max(3, scale.xEnd(ini.facilityDone) - scale.x(ini.facilityStart)) } : null;
                          // The tick only says something when facility work follows the build.
                          const bcX = ini.buildComplete && fac && ini.facilityDone! > ini.buildComplete ? scale.xEnd(ini.buildComplete) - left : null;
                          const tip = [
                            `${ini.title} · ${fmtDate(ini.start)} – ${fmtDate(ini.end)} · ${ini.pct}%`,
                            fac && ini.buildComplete ? `${ph.buildComplete} ${fmtDate(ini.buildComplete)} · ${ph.fac.singular} ${fmtDate(ini.facilityStart)} – ${fmtDate(ini.facilityDone)}` : null,
                            ini.hr.reason,
                          ]
                            .filter(Boolean)
                            .join(" · ");
                          return (
                            <Tip key={ini.id} content={tip}>
                              <button
                                type="button"
                                onClick={() => drawer.open(ini.id)}
                                className="group absolute flex items-center text-left"
                                style={{ left, top: 8 + row * LANE_ROW, height: LANE_ROW - 6, minWidth: width }}
                              >
                                <span
                                  className={cx("absolute inset-y-0 left-0 rounded-[2px]", proposed && "border border-dashed")}
                                  style={{
                                    width,
                                    background: proposed ? "transparent" : `color-mix(in oklab, ${color} 22%, var(--bg))`,
                                    borderColor: proposed ? "var(--ink-3)" : undefined,
                                    boxShadow: proposed ? undefined : `inset 3px 0 0 ${color}`,
                                  }}
                                />
                                {fac && (
                                  <span
                                    className="absolute inset-y-0 rounded-r-[2px]"
                                    style={{ left: fac.x, width: fac.w, backgroundImage: `repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in oklab, ${color} 30%, transparent) 4px 6px)` }}
                                  />
                                )}
                                {bcX != null && <span className="absolute -inset-y-[3px] w-[2px] bg-ink" style={{ left: bcX - 1 }} />}
                                {!proposed && <span className="absolute bottom-0 left-0 h-[2px]" style={{ width: (width * ini.pct) / 100, background: color }} />}
                                <span className="relative truncate whitespace-nowrap pl-2.5 pr-2 text-[12px] font-medium group-hover:underline" style={{ maxWidth: Math.max(width, 240) }}>
                                  {ini.title}
                                </span>
                              </button>
                            </Tip>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
