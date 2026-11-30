import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Check, Copy, Download, Printer } from "lucide-react";
import { toBlob } from "html-to-image";
import { toast } from "sonner";
import { boardUpdate, type BoardUpdateData, type BoardUpdateGoal, type BoardUpdateInitiative, type BoardUpdateLine, type ProgressBasis } from "@shared/derive";
import { fmtDate, fmtRange, type Period } from "@shared/dates";
import { HEALTH_LABEL } from "@shared/health";
import type { Health } from "@shared/types";
import { useDS, useInitiatives, useToday } from "@/lib/data";
import { useLocalState, usePeriod } from "@/lib/hooks";
import { money } from "@/lib/format";
import { PeriodPicker } from "@/components/PeriodPicker";
import { Button, Empty, HEALTH_COLOR, HealthMark, PageHeader, Toggle, cx } from "@/components/ui";
import { HEADER_UNITS, packSlides, type Block } from "./slideLayout";

/* Slide geometry, in CSS px. 1600×900 is 16:9; exports are rendered at 2× (3200×1800). */
const W = 1600;
const H = 900;
const PAD_X = 64;
const PAD_TOP = 44;
const PAD_BOTTOM = 28;
const HEAD_H = 188;
const HEAD_GAP = 26;
const FOOT_H = 38;
const ROW = 32;
const COLS = 3;
const COL_GAP = 40;
const BODY_H = H - PAD_TOP - HEAD_H - HEAD_GAP - FOOT_H - PAD_BOTTOM;
const CAPACITY = Math.floor(BODY_H / ROW);

export function BoardUpdatePage() {
  const ds = useDS();
  const inits = useInitiatives();
  const today = useToday();
  const [period, setPeriod] = usePeriod("q");
  const [showBudget, setShowBudget] = useLocalState<boolean>("boardUpdate.budget", false);
  const data = useMemo(() => boardUpdate(ds, inits, period, today), [ds, inits, period, today]);
  const slides = useMemo(() => packSlides(data.goals.map((g) => g.lines.length), COLS, CAPACITY), [data]);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // While this page is open, printing uses the 16:9 slide page size instead of the A4 board pack.
  useEffect(() => {
    document.documentElement.classList.add("print-slides");
    return () => document.documentElement.classList.remove("print-slides");
  }, []);

  if (!ds.initiatives.length) {
    return (
      <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
        <PageHeader eyebrow="Report" title="Board update" />
        <Empty title="Nothing to report yet" action={<Link to="/settings" className="underline">Load sample data</Link>}>
          Add goals and initiatives, link them, and this page becomes a one-slide update for the board.
        </Empty>
      </div>
    );
  }

  const fileName = (n: number) => `board-update-${period.label.replace(/[^\w]+/g, "-")}${slides.length > 1 ? `-${n + 1}` : ""}.png`;

  const render = async (n: number) => {
    const node = refs.current[n];
    if (!node) throw new Error("Slide not ready");
    await document.fonts.ready;
    const blob = await toBlob(node, { pixelRatio: 2, width: W, height: H, style: { transform: "none", margin: "0" } });
    if (!blob) throw new Error("Could not render the slide");
    return blob;
  };

  const download = async (n: number) => {
    setBusy(`dl${n}`);
    try {
      const url = URL.createObjectURL(await render(n));
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName(n);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const copy = async (n: number) => {
    setBusy(`cp${n}`);
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("unsupported");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": render(n) })]);
      toast.success("Slide copied. Paste it into PowerPoint.");
    } catch {
      // Clipboard images need a secure context and a focused tab; fall back to a file.
      await download(n);
      toast.message("Couldn't copy to the clipboard, so the slide was downloaded instead.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="print-full mx-auto max-w-[1400px] px-5 py-6 md:px-8">
      <div className="no-print">
        <PageHeader
          eyebrow={`Report · ${ds.settings.orgName}`}
          title="Board update"
          sub="Plan status and progress against each strategic goal, laid out as a 16:9 slide. Copy it straight into PowerPoint, download it as an image, or print it to a slide-sized PDF."
          actions={
            <>
              <PeriodPicker value={period} onChange={setPeriod} />
              <Toggle checked={showBudget} onChange={setShowBudget} label="Show budget" />
              <Button onClick={() => window.print()}>
                <Printer size={14} /> Print / PDF
              </Button>
            </>
          }
        />
      </div>

      <div className="space-y-8 pb-10 print:space-y-0 print:pb-0">
        {slides.map((s, n) => (
          <div key={n} className="slide-page">
            <div className="no-print mb-2 flex items-center gap-2">
              <span className="eyebrow mr-auto">{slides.length > 1 ? `Slide ${n + 1} of ${slides.length}` : "Slide"}</span>
              <Button onClick={() => copy(n)} disabled={!!busy}>
                <Copy size={14} /> {busy === `cp${n}` ? "Copying…" : "Copy as image"}
              </Button>
              <Button onClick={() => download(n)} disabled={!!busy}>
                <Download size={14} /> {busy === `dl${n}` ? "Rendering…" : "Download PNG"}
              </Button>
            </div>
            <ScaledFrame>
              <div ref={(el) => void (refs.current[n] = el)} className="slide" style={{ width: W, height: H }}>
                <SlideContent
                  data={data}
                  columns={s.columns}
                  period={period}
                  today={today}
                  org={ds.settings.orgName}
                  showBudget={showBudget}
                  index={n}
                  count={slides.length}
                />
              </div>
            </ScaledFrame>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Scales the fixed-size slide down to the available width on screen; print and export use it at full size. */
function ScaledFrame({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="slide-frame w-full">
      <div className="slide-box overflow-hidden rounded-[3px] border border-rule shadow-[0_1px_3px_rgba(0,0,0,0.06)]" style={{ width: W * scale, height: H * scale }}>
        <div className="slide-scale origin-top-left" style={{ transform: `scale(${scale})`, width: W, height: H }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function SlideContent({
  data,
  columns,
  period,
  today,
  org,
  showBudget,
  index,
  count,
}: {
  data: BoardUpdateData;
  columns: Block[][];
  period: Period;
  today: string;
  org: string;
  showBudget: boolean;
  index: number;
  count: number;
}) {
  const { plan, counts, budget } = data;
  const hasNoSignal = data.goals.some((g) => g.initiatives.some((r) => !r.done && !r.health));
  const overSpend = budget.actual > budget.plannedToDate * 1.1;

  return (
    <div className="flex h-full flex-col bg-bg text-ink" style={{ padding: `${PAD_TOP}px ${PAD_X}px ${PAD_BOTTOM}px` }}>
      {/* ── Plan status ── */}
      <header className="flex flex-col border-b border-rule-strong" style={{ height: HEAD_H }}>
        <div className="flex items-baseline justify-between text-[14px]">
          <span className="font-semibold uppercase tracking-[0.08em] text-ink-2">
            {org} · Board update{index > 0 && " (continued)"}
          </span>
          <span className="text-ink-2">
            <span className="font-semibold text-ink">{period.label}</span> · {fmtRange(period.start, period.end)} · As at {fmtDate(today)}
          </span>
        </div>

        <div className="mt-4 flex min-h-0 flex-1 gap-10">
          <div className="w-[360px] shrink-0">
            <div className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">Plan status</div>
            <div className="display mt-0.5 text-[60px] leading-[1.05]" style={{ color: HEALTH_COLOR[plan.health] }}>
              {HEALTH_LABEL[plan.health]}
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-[3px]">
              {(["on_track", "at_risk", "off_track"] as const).map((s) => (
                <div key={s}>
                  <div className="h-[7px]" style={{ background: s === plan.health ? HEALTH_COLOR[s] : "var(--surface-3)" }} />
                  <div className={cx("mt-1 text-[12.5px]", s === plan.health ? "font-semibold text-ink" : "text-ink-3")}>{HEALTH_LABEL[s]}</div>
                </div>
              ))}
            </div>
          </div>

          <ul className="min-w-0 flex-1 space-y-2 pt-6">
            {plan.reasons.slice(0, 3).map((r, i) => (
              <li key={i} className="flex gap-2.5 text-[16px] leading-[1.35] text-ink-2">
                <span className="mt-[8px] h-[6px] w-[6px] shrink-0 bg-ink-3" />
                <span className="line-clamp-2">{r}</span>
              </li>
            ))}
          </ul>

          <div className="flex shrink-0 gap-7 pt-5">
            <Stat label="Active" value={counts.active} />
            <Stat label="Done" value={counts.done} color={counts.done ? "var(--good)" : undefined} />
            <Stat label="At risk" value={counts.at_risk} color={counts.at_risk ? HEALTH_COLOR.at_risk : undefined} />
            <Stat label="Off track" value={counts.off_track} color={counts.off_track ? HEALTH_COLOR.off_track : undefined} />
            {showBudget && (
              <div className="border-l border-rule pl-7">
                <div className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">Spend to date</div>
                <div className="display mt-1 text-[40px] leading-none" style={{ color: overSpend ? "var(--bad)" : undefined }}>
                  {money(budget.actual)}
                </div>
                <div className="mt-1.5 text-[13.5px] leading-[1.4] text-ink-2 tabular-nums">
                  of {money(budget.plannedToDate)} planned to date
                  <br />
                  {money(budget.planned)} in period · capex {money(budget.capex)} · opex {money(budget.opex)}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Goals ── */}
      <div className="flex min-h-0" style={{ marginTop: HEAD_GAP, height: BODY_H, gap: COL_GAP }}>
        {columns.length === 0 && <p className="text-[16px] text-ink-3">No strategic goals are active in {period.label}.</p>}
        {columns.map((col, c) => (
          <div key={c} className="min-w-0 flex-1" style={{ maxWidth: 720 }}>
            {col.map((b, i) => (
              <GoalBlock key={`${b.goal}-${b.from}`} g={data.goals[b.goal]} block={b} showBudget={showBudget} first={i === 0} />
            ))}
          </div>
        ))}
      </div>

      {/* ── Legend ── */}
      <footer className="mt-auto flex items-center gap-6 border-t border-rule text-[13px] text-ink-2" style={{ height: FOOT_H }}>
        <span className="inline-flex items-center gap-1.5">
          <DoneBadge size={15} /> Done
        </span>
        {(["on_track", "at_risk", "off_track"] as Health[]).map((h) => (
          <span key={h} className="inline-flex items-center gap-1.5">
            <HealthMark health={h} size={10} /> {HEALTH_LABEL[h]}
          </span>
        ))}
        {hasNoSignal && (
          <span className="inline-flex items-center gap-1.5">
            <HealthMark health={null} size={10} /> Not yet started
          </span>
        )}
        <span className="ml-auto text-ink-3">
          Bars show % complete · a goal’s or sub-goal’s % comes from its key results, or its initiatives if it has none
          {showBudget && " · budgets: initiative totals; goal spend = planned share in period"}
          {count > 1 && <span className="ml-4 font-medium text-ink-2">{`${index + 1} / ${count}`}</span>}
        </span>
      </footer>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div>
      <div className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</div>
      <div className="display mt-1 text-[40px] leading-none" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function GoalBlock({ g, block, showBudget, first }: { g: BoardUpdateGoal; block: Block; showBudget: boolean; first: boolean }) {
  const lines = g.lines.slice(block.from, block.to);
  return (
    <section className="relative isolate" style={{ marginTop: first ? 0 : ROW }}>
      {/* A soft card behind each goal so neighbouring goals don't run together. It's drawn outside the
          section's box, so it doesn't change the row heights the slide packing is based on. */}
      <div aria-hidden className="pointer-events-none absolute -z-10 rounded-[10px] bg-surface-2" style={{ inset: "-10px -14px -6px" }} />
      <div className="flex flex-col justify-between border-b border-rule-strong pb-2" style={{ height: HEADER_UNITS * ROW }}>
        <h2 className="flex items-start gap-2 text-[19px] font-semibold leading-[1.25]">
          {/* As tall as one line of the title, so the square sits on its middle. */}
          <span className="flex h-[1.25em] shrink-0 items-center">
            <HealthMark health={g.health} size={11} />
          </span>
          <span className={cx("line-clamp-2", !g.goal && "italic text-ink-2")}>
            {g.title}
            {block.cont && <span className="font-normal text-ink-3"> (cont.)</span>}
          </span>
        </h2>
        <div className="flex items-center gap-3 pl-[19px] text-[14px] text-ink-2">
          <div className="relative h-[7px] min-w-0 flex-1 rounded-[1px] bg-surface-3">
            <div className="absolute inset-y-0 left-0 rounded-[1px] bg-ink" style={{ width: `${Math.max(0, Math.min(100, g.progress))}%` }} />
          </div>
          <span className="whitespace-nowrap">
            <span className="num font-medium text-ink">{g.progress}%</span>{" "}
            <span className="text-[13px] text-ink-3">{basisLabel(g.progressBasis)}</span>
          </span>
          <span className="whitespace-nowrap">{g.total ? `${g.done} of ${g.total} done` : "—"}</span>
          {showBudget && g.investment > 0 && (
            <span className="num whitespace-nowrap">
              {money(g.investment)} · {Math.round(g.investmentShare * 100)}%
            </span>
          )}
        </div>
      </div>
      {g.lines.length === 0 ? (
        <div className="flex items-center pl-[19px] text-[15px] italic text-ink-3" style={{ height: ROW }}>
          No initiatives in this period
        </div>
      ) : (
        lines.map((l) =>
          l.type === "initiative" ? (
            <InitiativeRow key={`i${l.row.ini.id}`} r={l.row} depth={l.depth} showBudget={showBudget} />
          ) : (
            <SubGoalRow key={`g${l.goal.id}`} line={l} />
          ),
        )
      )}
    </section>
  );
}

const INDENT = 16;

function basisLabel(b: ProgressBasis) {
  return b === "key results" ? "from key results" : b === "initiatives" ? "from initiatives" : "no data";
}

/** A sub-goal heading inside its parent's card: name, its own progress and how many of its initiatives are done. */
function SubGoalRow({ line }: { line: Extract<BoardUpdateLine, { type: "subgoal" }> }) {
  return (
    <div
      className="flex items-center gap-2 border-b border-rule pr-1 text-[15px]"
      style={{ height: ROW, paddingLeft: 4 + (line.depth - 1) * INDENT }}
      title={line.goal.title}
    >
      <span className="w-[12px] shrink-0 text-center text-[14px] leading-none text-ink-3">↳</span>
      <HealthMark health={line.health} size={9} />
      <FitText className="min-w-0 flex-1 truncate font-medium text-ink-2" max={15} min={12}>
        {line.goal.title}
      </FitText>
      {/* Kept short so the sub-goal's name gets the room; the footer explains where goal % comes from. */}
      <span className="whitespace-nowrap text-[13px] text-ink-3" title={`Progress ${basisLabel(line.progressBasis)}`}>
        <span className="num font-medium text-ink-2">{line.progressBasis === "none" ? "–" : `${line.progress}%`}</span> ·{" "}
        {line.total ? `${line.done}/${line.total}` : "none in period"}
      </span>
    </div>
  );
}

/** Shrinks a one-line label a little (down to `min` px) before falling back to "…", so similar names stay distinguishable. */
function FitText({ children, className, max, min }: { children: string; className?: string; max: number; min: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let size = max;
    el.style.fontSize = `${size}px`;
    while (size > min && el.scrollWidth > el.clientWidth + 1) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
    }
  }, [children, max, min]);
  return (
    <span ref={ref} className={className} style={{ fontSize: max }}>
      {children}
    </span>
  );
}

function InitiativeRow({ r, depth, showBudget }: { r: BoardUpdateInitiative; depth: number; showBudget: boolean }) {
  const behind = !r.done && (r.health === "at_risk" || r.health === "off_track");
  return (
    <div
      className={cx("grid items-center gap-2.5 border-b border-rule pr-1 text-[16px]", r.done && "bg-good-soft")}
      style={{
        height: ROW,
        paddingLeft: 4 + depth * INDENT,
        gridTemplateColumns: showBudget ? "16px minmax(0,1fr) 58px 56px 42px" : "16px minmax(0,1fr) 70px 42px",
      }}
    >
      <span className="flex justify-center">{r.done ? <DoneBadge size={15} /> : <HealthMark health={r.health} size={10} />}</span>
      <span className={cx("truncate", r.done ? "text-ink" : behind ? "font-medium" : "text-ink")} title={r.ini.title}>
        {r.ini.title}
      </span>
      {showBudget && <span className="num text-right text-[13.5px] text-ink-2">{r.budget ? money(r.budget) : "—"}</span>}
      <div className="relative h-[6px] rounded-[1px] bg-surface-3">
        <div
          className="absolute inset-y-0 left-0 rounded-[1px]"
          style={{ width: `${Math.max(0, Math.min(100, r.pct))}%`, background: r.done ? "var(--good)" : "var(--ink-2)" }}
        />
      </div>
      <span className={cx("num text-right text-[14px]", r.done ? "font-semibold text-good" : "text-ink-2")}>{r.done ? "Done" : `${r.pct}%`}</span>
    </div>
  );
}

function DoneBadge({ size }: { size: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size, background: "var(--good)" }}>
      <Check size={size - 5} strokeWidth={3.25} color="#fff" />
    </span>
  );
}

