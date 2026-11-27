import { Fragment, useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ListOrdered } from "lucide-react";
import { scoreItem } from "@shared/scoring";
import type { EnrichedInitiative } from "@shared/derive";
import type { CollectionKey, Scorecard } from "@shared/types";
import { useDS, useInitiatives, useMutations, canEdit } from "@/lib/data";
import { useInitiativeDrawer, useLocalState } from "@/lib/hooks";
import { money, num } from "@/lib/format";
import { Button, HealthMark, PageHeader, Segmented, Select, StatusText, Tabs, Tip, cx } from "@/components/ui";
import { NowNextLater } from "./NowNextLater";
import { Matrix } from "./Matrix";

type Tab = "score" | "matrix" | "nnl" | "cut";

export function PrioritizePage() {
  const ds = useDS();
  const inits = useInitiatives();
  const [storedTab, setTab] = useLocalState<Tab>("prio.tab", "score");
  const [params, setParams] = useSearchParams();
  const selectTab = (v: Tab) => {
    setTab(v);
    if (params.get("view"))
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.delete("view");
          return n;
        },
        { replace: true },
      );
  };
  const tab = (["score", "matrix", "nnl", "cut"].includes(params.get("view") ?? "") ? params.get("view") : storedTab) as Tab;
  const defaultCard = ds.scorecards.find((s) => s.id === ds.settings.defaultScorecardId) ?? ds.scorecards.find((s) => s.isDefault) ?? ds.scorecards[0];
  const [cardId, setCardId] = useLocalState<number | null>("prio.card", defaultCard?.id ?? null);
  const card = ds.scorecards.find((s) => s.id === cardId) ?? defaultCard;

  const live = useMemo(
    () =>
      inits
        .filter((i) => i.status !== "done" && i.status !== "cancelled")
        .map((i) => ({ ini: i, score: card ? scoreItem(card, i.scores) : null }))
        .sort((a, b) => (a.ini.rank ?? 9999) - (b.ini.rank ?? 9999) || (b.score?.total ?? 0) - (a.score?.total ?? 0)),
    [inits, card],
  );

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
      <PageHeader
        eyebrow="Decide"
        title="Prioritize"
        sub="Score the work against a consistent scorecard, see value against effort, then decide what fits the money and people you have."
        actions={
          card && (
            <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
              Scorecard
              <Select className="field w-auto" value={card.id} onChange={(v) => setCardId(v)} options={ds.scorecards.map((s) => ({ value: s.id, label: s.name }))} />
              <Link to="/settings#scorecards" className="text-[12px] underline hover:text-ink">
                Edit
              </Link>
            </label>
          )
        }
      />
      <div className="mb-6">
        <Tabs
          value={tab}
          onChange={selectTab}
          tabs={[
            { value: "score", label: "Score & rank", count: live.length },
            { value: "matrix", label: "Value vs effort" },
            { value: "nnl", label: "Now · Next · Later" },
            { value: "cut", label: "Cut line" },
          ]}
        />
      </div>
      {!card ? (
        <div className="text-ink-3">Create a scorecard in Settings first.</div>
      ) : tab === "score" ? (
        <ScoreTable rows={live} card={card} />
      ) : tab === "matrix" ? (
        <Matrix rows={live} card={card} />
      ) : tab === "nnl" ? (
        <NowNextLater />
      ) : (
        <CutLine rows={live} />
      )}
    </div>
  );
}

type RowT = { ini: EnrichedInitiative; score: ReturnType<typeof scoreItem> | null };

/* ───────────────────────── Score & rank ───────────────────────── */
function ScoreTable({ rows, card }: { rows: RowT[]; card: Scorecard }) {
  const ds = useDS();
  const m = useMutations();
  const editable = canEdit(ds);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const ids = rows.map((r) => String(r.ini.id));

  const saveOrder = (ordered: RowT[]) =>
    m.batch(
      ordered
        .map((r, i) => ({ r, rank: i + 1 }))
        .filter(({ r, rank }) => r.ini.rank !== rank)
        .map(({ r, rank }) => ({ entity: "initiatives" as CollectionKey, id: r.ini.id, patch: { rank } })),
    );

  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = ids.indexOf(String(e.active.id));
    const to = ids.indexOf(String(e.over.id));
    saveOrder(arrayMove(rows, from, to));
  };

  const rankByScore = () => saveOrder([...rows].sort((a, b) => (b.score?.total ?? 0) - (a.score?.total ?? 0)));

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[70ch] text-[13px] text-ink-2">
          {card.kind === "weighted"
            ? "Score each criterion 0–5. Benefit criteria add; cost criteria (effort, cost) subtract, so cheaper work scores higher. Drag rows to override the calculated order; the rank is what the cut line uses."
            : card.kind === "rice"
              ? "RICE = Reach × Impact × Confidence ÷ Effort. Drag rows to override the calculated order."
              : "WSJF = (Business value + Time criticality + Risk reduction) ÷ Job size. Drag rows to override."}
        </p>
        {editable && (
          <Button onClick={rankByScore}>
            <ListOrdered size={14} /> Rank by score
          </Button>
        )}
      </div>
      <div className="overflow-x-auto">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
          <table className="tbl min-w-[900px]">
            <thead>
              <tr>
                <th className="w-8" />
                <th className="w-10">Rank</th>
                <th>Initiative</th>
                {card.criteria.map((c) => (
                  <th key={c.key} className="text-center">
                    <Tip content={`${c.hint ?? c.label} · weight ${c.weight} · ${c.direction === "cost" ? "lower is better" : "higher is better"}`}>
                      <span className={cx("cursor-help", c.direction === "cost" && "text-ink-3/80")}>
                        {c.label.length > 14 ? c.label.split(" ")[0] : c.label}
                        {c.direction === "cost" ? " ↓" : ""}
                      </span>
                    </Tip>
                  </th>
                ))}
                <th className="text-right">Score</th>
              </tr>
            </thead>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <tbody>
                {rows.map((r, i) => (
                  <SortableRow key={r.ini.id} row={r} index={i} card={card} editable={editable} max={Math.max(1, ...rows.map((x) => x.score?.total ?? 0))} />
                ))}
              </tbody>
            </SortableContext>
          </table>
        </DndContext>
      </div>
    </>
  );
}

function SortableRow({ row, index, card, editable, max }: { row: RowT; index: number; card: Scorecard; editable: boolean; max: number }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(row.ini.id), disabled: !editable });
  const m = useMutations();
  const drawer = useInitiativeDrawer();
  const { ini, score } = row;
  const setScore = (key: string, v: number | null) => {
    const next = { ...ini.scores };
    if (v == null) delete next[key];
    else next[key] = v;
    m.update("initiatives", ini.id, { scores: next });
  };
  return (
    <tr ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, position: "relative", zIndex: isDragging ? 5 : undefined }} className={cx(isDragging && "bg-surface shadow-md")}>
      <td className="!px-1">
        {editable && (
          <button type="button" className="cursor-grab text-ink-3 hover:text-ink active:cursor-grabbing" aria-label="Drag to reorder" {...attributes} {...listeners}>
            <GripVertical size={14} />
          </button>
        )}
      </td>
      <td className="num text-[12px] text-ink-3">{index + 1}</td>
      <td>
        <button type="button" className="flex items-center gap-2 text-left hover:underline" onClick={() => drawer.open(ini.id)}>
          <HealthMark health={ini.hr.health} size={7} />
          <span className="font-medium">{ini.title}</span>
        </button>
        <div className="pl-[15px] text-[11.5px] text-ink-3">
          <StatusText status={ini.status} /> · {money(ini.budget)}
        </div>
      </td>
      {card.criteria.map((c) => (
        <td key={c.key} className="!px-1 text-center">
          {c.max <= 10 && Number.isInteger(c.max) ? (
            <select
              className={cx("field-bare num h-7 w-12 appearance-none text-center text-[12.5px]", typeof ini.scores[c.key] !== "number" && "text-ink-3")}
              value={ini.scores[c.key] ?? ""}
              disabled={!editable}
              onChange={(e) => setScore(c.key, e.target.value === "" ? null : Number(e.target.value))}
              aria-label={c.label}
            >
              <option value="">·</option>
              {Array.from({ length: c.max + 1 }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="field-bare num h-7 w-16 text-center text-[12.5px]"
              defaultValue={ini.scores[c.key] ?? ""}
              disabled={!editable}
              onBlur={(e) => setScore(c.key, e.target.value === "" ? null : Number(e.target.value))}
              aria-label={c.label}
            />
          )}
        </td>
      ))}
      <td className="w-[140px]">
        <div className="flex items-center justify-end gap-2">
          <div className="h-[4px] w-[60px] bg-surface-3">
            <div className="h-full bg-ink" style={{ width: `${((score?.total ?? 0) / max) * 100}%` }} />
          </div>
          <Tip content={score?.missing.length ? `Missing: ${score.missing.join(", ")}` : null}>
            <span className={cx("num w-12 text-right text-[13px] font-medium", score && !score.complete && "text-ink-3")}>{num(score?.total, 1)}</span>
          </Tip>
        </div>
      </td>
    </tr>
  );
}

/* ───────────────────────── Cut line ───────────────────────── */
function CutLine({ rows }: { rows: RowT[] }) {
  const ds = useDS();
  const drawer = useInitiativeDrawer();
  const [mode, setMode] = useLocalState<"budget" | "fte">("cut.mode", "budget");
  const total = rows.reduce((s, r) => s + (mode === "budget" ? r.ini.budget : r.ini.fteMonths), 0);
  const [limit, setLimit] = useLocalState<number | null>(`cut.limit.${mode}`, null);
  const cap = limit ?? Math.round(total * 0.7);

  const withCum = useMemo(() => {
    let cum = 0;
    return rows.map((r) => {
      const cost = mode === "budget" ? r.ini.budget : r.ini.fteMonths;
      cum += cost;
      return { ...r, cost, cum, fits: cum <= cap };
    });
  }, [rows, mode, cap]);

  const funded = withCum.filter((r) => r.fits);
  const deferred = withCum.filter((r) => !r.fits);
  const lostGoals = ds.goals.filter((g) => {
    const supporters = withCum.filter((r) => r.ini.goalLinks.some((l) => l.goal.id === g.id));
    return supporters.length > 0 && supporters.every((r) => !r.fits);
  });
  const fmt = (n: number) => (mode === "budget" ? money(n) : `${num(n, 1)} FTE-mo`);
  const cutIndex = withCum.findIndex((r) => !r.fits);

  return (
    <div className="grid gap-8 lg:grid-cols-12">
      <div className="lg:col-span-4">
        <div className="sticky top-4 space-y-5">
          <div>
            <div className="eyebrow mb-2">Constraint</div>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: "budget", label: "Budget" },
                { value: "fte", label: "People (FTE-months)" },
              ]}
            />
          </div>
          <div>
            <div className="eyebrow mb-2">Available</div>
            <input type="number" className="field num h-10 text-[18px]" value={cap} min={0} onChange={(e) => setLimit(Number(e.target.value) || 0)} />
            <input type="range" min={0} max={Math.max(1, Math.ceil(total))} step={mode === "budget" ? 10000 : 1} value={Math.min(cap, Math.ceil(total))} onChange={(e) => setLimit(Number(e.target.value))} className="mt-3 w-full accent-[var(--accent)]" />
            <div className="num mt-1 flex justify-between text-[11.5px] text-ink-3">
              <span>0</span>
              <span>Demand {fmt(total)}</span>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-y-2 border-t border-rule pt-4 text-[13px]">
            <dt className="text-ink-2">Funded</dt>
            <dd className="num text-right">
              {funded.length} · {fmt(funded.reduce((s, r) => s + r.cost, 0))}
            </dd>
            <dt className="text-ink-2">Below the line</dt>
            <dd className="num text-right">
              {deferred.length} · {fmt(deferred.reduce((s, r) => s + r.cost, 0))}
            </dd>
            <dt className="text-ink-2">Headroom</dt>
            <dd className="num text-right">{fmt(Math.max(0, cap - funded.reduce((s, r) => s + r.cost, 0)))}</dd>
          </dl>
          {lostGoals.length > 0 && (
            <div className="border-l-2 border-bad bg-bad-soft/50 px-3 py-2.5 text-[12.5px]">
              <div className="font-medium text-bad">Goals left with no funded work</div>
              <ul className="mt-1 list-disc pl-4 text-ink-2">
                {lostGoals.map((g) => (
                  <li key={g.id}>{g.title}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[12px] text-ink-3">Order follows the rank on “Score &amp; rank”. Re-rank there to change what makes the cut.</p>
        </div>
      </div>
      <div className="lg:col-span-8">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-10">#</th>
              <th>Initiative</th>
              <th className="text-right">{mode === "budget" ? "Budget" : "FTE-months"}</th>
              <th className="text-right">Cumulative</th>
            </tr>
          </thead>
          <tbody>
            {withCum.map((r, i) => (
              <Fragment key={r.ini.id}>
                {i === cutIndex && (
                  <tr>
                    <td colSpan={4} className="!h-auto !border-0 !p-0">
                      <div className="relative my-1 flex items-center">
                        <div className="h-[2px] flex-1 bg-accent" />
                        <span className="num absolute left-1/2 -translate-x-1/2 bg-bg px-2 text-[11px] font-semibold uppercase tracking-wider text-accent">Cut line · {fmt(cap)}</span>
                      </div>
                    </td>
                  </tr>
                )}
                <tr className={cx("cursor-pointer", !r.fits && "opacity-45")} onClick={() => drawer.open(r.ini.id)}>
                  <td className="num text-[12px] text-ink-3">{i + 1}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <HealthMark health={r.ini.hr.health} size={7} />
                      <span className="font-medium">{r.ini.title}</span>
                      {r.ini.status === "in_progress" && !r.fits && <span className="text-[11px] font-medium text-bad">in flight</span>}
                    </span>
                  </td>
                  <td className="num text-right text-[12.5px]">{fmt(r.cost)}</td>
                  <td className="num text-right text-[12.5px] text-ink-2">{fmt(r.cum)}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
