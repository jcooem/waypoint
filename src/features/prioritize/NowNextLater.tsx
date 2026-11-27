import { useMemo, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import type { EnrichedInitiative } from "@shared/derive";
import { fmtDate } from "@shared/dates";
import { useDS, useInitiatives, useMutations, canEdit } from "@/lib/data";
import { useInitiativeDrawer } from "@/lib/hooks";
import { money } from "@/lib/format";
import { HealthMark, cx } from "@/components/ui";

const COLS = [
  { key: "now", label: "Now", hint: "Committed and in flight" },
  { key: "next", label: "Next", hint: "Shaped, starting within ~2 quarters" },
  { key: "later", label: "Later", hint: "Directional; not yet committed" },
] as const;

export function NowNextLater({ showUnplaced = true }: { showUnplaced?: boolean }) {
  const ds = useDS();
  const inits = useInitiatives();
  const m = useMutations();
  const editable = canEdit(ds);
  const [active, setActive] = useState<EnrichedInitiative | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const live = useMemo(() => inits.filter((i) => i.status !== "done" && i.status !== "cancelled"), [inits]);
  const cols = [...COLS, ...(showUnplaced ? [{ key: "none", label: "Unplaced", hint: "Drag into a column" } as const] : [])];

  const onEnd = (e: DragEndEvent) => {
    setActive(null);
    const id = Number(e.active.id);
    const to = e.over?.id as string | undefined;
    if (!to) return;
    const bucket = to === "none" ? null : to;
    const ini = live.find((i) => i.id === id);
    if (ini && ini.bucket !== bucket) m.update("initiatives", id, { bucket: bucket as any });
  };

  return (
    <DndContext sensors={sensors} onDragStart={(e) => setActive(live.find((i) => i.id === Number(e.active.id)) ?? null)} onDragEnd={onEnd} onDragCancel={() => setActive(null)}>
      <div className={cx("grid gap-4", showUnplaced ? "md:grid-cols-4" : "md:grid-cols-3")}>
        {cols.map((c) => {
          const items = live
            .filter((i) => (c.key === "none" ? !i.bucket : i.bucket === c.key))
            .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (a.start ?? "").localeCompare(b.start ?? ""));
          return (
            <Column key={c.key} id={c.key} label={c.label} hint={c.hint} count={items.length} budget={items.reduce((s, i) => s + i.budget, 0)} muted={c.key === "none"}>
              {items.map((i) => (
                <Card key={i.id} ini={i} draggable={editable} />
              ))}
            </Column>
          );
        })}
      </div>
      <DragOverlay>{active ? <CardBody ini={active} lifted /> : null}</DragOverlay>
    </DndContext>
  );
}

function Column({ id, label, hint, count, budget, children, muted }: { id: string; label: string; hint: string; count: number; budget: number; children: React.ReactNode; muted?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={cx("flex min-h-[200px] flex-col border-t-2 pt-2 transition-colors", muted ? "border-rule-strong" : "border-ink", isOver && "bg-surface-2")}>
      <div className="mb-2 px-1">
        <div className="flex items-baseline justify-between">
          <span className={cx("display text-[26px]", muted && "text-ink-3")}>{label}</span>
          <span className="num text-[11.5px] text-ink-3">
            {count} · {money(budget)}
          </span>
        </div>
        <div className="text-[12px] text-ink-3">{hint}</div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 px-1 pb-2">{children}</div>
    </div>
  );
}

function Card({ ini, draggable }: { ini: EnrichedInitiative; draggable: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: String(ini.id), disabled: !draggable });
  const drawer = useInitiativeDrawer();
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={cx(isDragging && "opacity-30")} onClick={() => drawer.open(ini.id)}>
      <CardBody ini={ini} />
    </div>
  );
}

function CardBody({ ini, lifted }: { ini: EnrichedInitiative; lifted?: boolean }) {
  return (
    <div
      className={cx(
        "cursor-pointer border border-rule-strong bg-surface px-3 py-2 transition-colors hover:border-ink-3",
        lifted && "rotate-[0.6deg] shadow-[0_12px_30px_-12px_rgba(0,0,0,0.35)]",
      )}
      style={{ borderLeft: `3px solid ${ini.workstream?.color ?? "var(--rule-strong)"}` }}
    >
      <div className="flex items-start gap-2">
        <span className="mt-[5px]">
          <HealthMark health={ini.hr.health} size={7} />
        </span>
        <span className="text-[13px] font-medium leading-snug">{ini.title}</span>
      </div>
      <div className="num mt-1 flex justify-between pl-[15px] text-[11px] text-ink-3">
        <span>{ini.start ? `${fmtDate(ini.start, false)} → ${fmtDate(ini.end)}` : "Unscheduled"}</span>
        <span>{money(ini.budget)}</span>
      </div>
    </div>
  );
}
