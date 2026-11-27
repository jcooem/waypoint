import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { Building2, ChevronDown, ChevronRight, Crosshair, Download, Flag, GripVertical, MoreHorizontal, Plus, Save, X } from "lucide-react";
import { addDays, diffDays, fmtDate, maxDate, minDate, todayISO, type ISODate } from "@shared/dates";
import { criticalPath, propagate, wouldCreateCycle, type SchedItem } from "@shared/schedule";
import { itemProgress, leafTasks, type EnrichedInitiative } from "@shared/derive";
import { facilityBookings, facilityIssues, facilityWeeks, type FacilityIssue, type FacilityWeek } from "@shared/facility";
import type { CollectionKey, Facility, PhaseType, WorkItem, Workstream } from "@shared/types";
import { useDS, useInitiatives, useMutations, usePhases, canEdit } from "@/lib/data";
import { useInitiativeDrawer, useLocalState, useHotkey } from "@/lib/hooks";
import { api } from "@/lib/api";
import { buildScale, type Zoom } from "@/lib/timescale";
import { downloadFile, toCSV } from "@/lib/format";
import { Avatar, Button, CommitInput, Dialog, Field, HealthMark, Menu, Popover, Segmented, Select, Tip, Toggle, cx } from "@/components/ui";

const ROW = 34;
const HEADER = 52;

type Row =
  | { kind: "ws"; key: string; ws: Workstream | null; count: number }
  | { kind: "ini"; key: string; ini: EnrichedInitiative; hasChildren: boolean }
  | { kind: "item"; key: string; item: WorkItem; depth: number; hasChildren: boolean; /** Own progress, or rolled up from subtasks for a parent. */ pct: number };

type Drag = {
  kind: "move" | "start" | "end" | "progress";
  target: "item" | "ini" | "summary";
  id: number;
  startX: number;
  barLeft: number;
  barWidth: number;
  origStart: ISODate;
  origEnd: ISODate;
  delta: number;
  progress: number | null;
  moved: boolean;
};

export function GanttPage() {
  const ds = useDS();
  const inits = useInitiatives();
  const m = useMutations();
  const drawer = useInitiativeDrawer();
  const editable = canEdit(ds);
  const today = todayISO();
  const [params] = useSearchParams();
  const focusId = params.get("focus") ? Number(params.get("focus")) : null;

  const [zoom, setZoom] = useLocalState<Zoom>("gantt.zoom", "month");
  const [collapsed, setCollapsed] = useLocalState<string[]>("gantt.collapsed", []);
  const [auto, setAuto] = useLocalState("gantt.auto", true);
  const [showCrit, setShowCrit] = useLocalState("gantt.crit", false);
  const [baselineId, setBaselineId] = useLocalState<number | null>("gantt.baseline", null);
  const [wsFilter, setWsFilter] = useLocalState<number | null>("gantt.ws", null);
  const [hideDone, setHideDone] = useLocalState("gantt.hideDone", true);
  const [showFac, setShowFac] = useLocalState("gantt.facilities", true);
  const ph = usePhases();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [link, setLink] = useState<{ fromId: number; x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [selDep, setSelDep] = useState<number | null>(null);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [savingBaseline, setSavingBaseline] = useState(false);
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && window.innerWidth < 900);
  useEffect(() => {
    const fn = () => setCompact(window.innerWidth < 900);
    window.addEventListener("resize", fn);
    return () => window.removeEventListener("resize", fn);
  }, []);
  const GRID = compact ? 230 : 452;

  const scroller = useRef<HTMLDivElement>(null);
  const baseline = ds.baselines.find((b) => b.id === baselineId) ?? null;
  const fy = ds.settings.fiscalYearStartMonth;

  /* ── Effective dates (drag preview + auto-schedule preview) ── */
  const preview = useMemo(() => {
    const map = new Map<number, { startDate: ISODate; endDate: ISODate }>();
    if (!drag || (drag.kind === "progress" && drag.target !== "ini")) return map;
    if (drag.delta === 0 && drag.kind !== "progress") return map;
    const shift = (s: ISODate, e: ISODate) => {
      if (drag.kind === "move") return { startDate: addDays(s, drag.delta), endDate: addDays(e, drag.delta) };
      if (drag.kind === "start") {
        const ns = addDays(s, drag.delta);
        return { startDate: ns > e ? e : ns, endDate: e };
      }
      const ne = addDays(e, drag.delta);
      return { startDate: s, endDate: ne < s ? s : ne };
    };
    if (drag.target === "item") {
      map.set(drag.id, shift(drag.origStart, drag.origEnd));
    } else if (drag.target === "summary") {
      ds.workItems.filter((w) => w.initiativeId === drag.id).forEach((w) => map.set(w.id, { startDate: addDays(w.startDate, drag.delta), endDate: addDays(w.endDate, drag.delta) }));
    }
    if (auto && map.size) {
      const items: SchedItem[] = ds.workItems.map((w) => ({ id: w.id, group: w.initiativeId, ...(map.get(w.id) ?? { startDate: w.startDate, endDate: w.endDate }) }));
      propagate(items, ds.dependencies, [...map.keys()]).forEach((v, k) => map.set(k, v));
    }
    return map;
  }, [drag, ds.workItems, ds.dependencies, auto]);

  const itemDates = useCallback((w: WorkItem) => preview.get(w.id) ?? { startDate: w.startDate, endDate: w.endDate }, [preview]);

  const iniPreview = useMemo(() => {
    if (!drag || drag.target !== "ini" || drag.kind === "progress" || drag.delta === 0) return null;
    const s = drag.origStart;
    const e = drag.origEnd;
    if (drag.kind === "move") return { start: addDays(s, drag.delta), end: addDays(e, drag.delta) };
    if (drag.kind === "start") return { start: minDate(addDays(s, drag.delta), e)!, end: e };
    return { start: s, end: maxDate(addDays(e, drag.delta), s)! };
  }, [drag]);

  /* ── Rows ── */
  const visibleInits = useMemo(
    () =>
      inits
        .filter((i) => i.status !== "cancelled" && (!wsFilter || i.workstreamId === wsFilter) && (!hideDone || i.status !== "done" || i.id === focusId))
        .sort((a, b) => (a.start ?? "9999").localeCompare(b.start ?? "9999")),
    [inits, wsFilter, hideDone, focusId],
  );

  const rows = useMemo(() => {
    const out: Row[] = [];
    const wsList: (Workstream | null)[] = [...[...ds.workstreams].sort((a, b) => a.sortOrder - b.sortOrder), null];
    const coll = new Set(collapsed);
    for (const ws of wsList) {
      const list = visibleInits.filter((i) => (ws ? i.workstreamId === ws.id : !i.workstreamId));
      if (!list.length) continue;
      const wsKey = `s:${ws?.id ?? 0}`;
      out.push({ kind: "ws", key: wsKey, ws, count: list.length });
      if (coll.has(wsKey)) continue;
      for (const ini of list) {
        const items = ds.workItems.filter((w) => w.initiativeId === ini.id);
        const iniKey = `i:${ini.id}`;
        out.push({ kind: "ini", key: iniKey, ini, hasChildren: items.length > 0 });
        if (coll.has(iniKey)) continue;
        const byParent = new Map<number | null, WorkItem[]>();
        items.forEach((w) => {
          const p = w.parentId && items.some((x) => x.id === w.parentId) ? w.parentId : null;
          byParent.set(p, [...(byParent.get(p) ?? []), w]);
        });
        const walk = (parent: number | null, depth: number) => {
          for (const w of (byParent.get(parent) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)) {
            const hasChildren = byParent.has(w.id);
            const key = `w:${w.id}`;
            out.push({ kind: "item", key, item: w, depth, hasChildren, pct: itemProgress(w, items) });
            if (hasChildren && !coll.has(key)) walk(w.id, depth + 1);
          }
        };
        walk(null, 0);
      }
    }
    return out;
  }, [ds.workstreams, ds.workItems, visibleInits, collapsed]);

  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows]);

  /* ── Scale ── */
  const scale = useMemo(() => {
    const starts = [today, ...visibleInits.map((i) => i.start), ...ds.workItems.map((w) => w.startDate)];
    const ends = [today, ...visibleInits.map((i) => i.end), ...ds.workItems.map((w) => w.endDate), ...ds.milestones.map((x) => x.date)];
    const s = addDays(minDate(...starts)!, -21);
    const e = addDays(maxDate(...ends)!, 45);
    return buildScale(s, e, zoom, fy);
  }, [visibleInits, ds.workItems, ds.milestones, zoom, today, fy]);

  /* ── Critical path ── */
  const crit = useMemo(() => {
    if (!showCrit) return new Set<number>();
    const items: SchedItem[] = ds.workItems.map((w) => ({ id: w.id, group: w.initiativeId, ...itemDates(w) }));
    return criticalPath(items, ds.dependencies).critical;
  }, [showCrit, ds.workItems, ds.dependencies, itemDates]);

  /* ── Initial scroll ── */
  const didScroll = useRef(false);
  useLayoutEffect(() => {
    if (didScroll.current || !scroller.current) return;
    didScroll.current = true;
    if (focusId && rowIndex.has(`i:${focusId}`)) {
      const ini = inits.find((i) => i.id === focusId);
      scroller.current.scrollTop = Math.max(0, rowIndex.get(`i:${focusId}`)! * ROW - 80);
      if (ini?.start) scroller.current.scrollLeft = Math.max(0, scale.x(ini.start) - 120);
      return;
    }
    scroller.current.scrollLeft = Math.max(0, scale.x(today) - (scroller.current.clientWidth - GRID) / 3);
  });
  const scrollToToday = () => scroller.current?.scrollTo({ left: Math.max(0, scale.x(today) - (scroller.current.clientWidth - GRID) / 3), behavior: "smooth" });

  /* ── Drag handling ── */
  const dragRef = useRef<Drag | null>(null);
  const startDrag = (e: React.PointerEvent, d: Omit<Drag, "startX" | "delta" | "progress" | "moved" | "barLeft" | "barWidth">, barEl?: HTMLElement | null) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = (barEl ?? (e.currentTarget as HTMLElement)).getBoundingClientRect();
    const next: Drag = { ...d, startX: e.clientX, barLeft: rect.left, barWidth: rect.width, delta: 0, progress: null, moved: false };
    dragRef.current = next;
    setDrag(next);
  };

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.startX;
      let next: Drag = d;
      if (d.kind === "progress") {
        const p = Math.max(0, Math.min(100, Math.round(((e.clientX - d.barLeft) / Math.max(1, d.barWidth)) * 20) * 5));
        if (p !== d.progress || !d.moved) next = { ...d, progress: p, moved: true };
      } else {
        const delta = Math.round(dx / scale.ppd);
        if (delta !== d.delta) next = { ...d, delta, moved: true };
        else if (Math.abs(dx) > 3 && !d.moved) next = { ...d, moved: true };
      }
      if (next !== d) {
        dragRef.current = next;
        setDrag(next);
      }
    };
    const onUp = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (d) commitDrag(d);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, drag?.kind, drag?.target, scale.ppd]);

  const commitDrag = async (d: Drag) => {
    if (!d.moved) {
      if (d.target !== "item") drawer.open(d.id);
      return;
    }
    if (d.kind === "progress") {
      if (d.progress == null) return;
      if (d.target === "item") await m.update("workItems", d.id, { progress: d.progress });
      else await m.update("initiatives", d.id, { progress: d.progress });
      return;
    }
    if (d.delta === 0) return;
    if (d.target === "ini") {
      const s = d.origStart;
      const e = d.origEnd;
      const patch =
        d.kind === "move"
          ? { startDate: addDays(s, d.delta), endDate: addDays(e, d.delta) }
          : d.kind === "start"
            ? { startDate: minDate(addDays(s, d.delta), e)! }
            : { endDate: maxDate(addDays(e, d.delta), s)! };
      await m.update("initiatives", d.id, patch);
      return;
    }
    // Recompute the same preview the user saw and save it in one batch.
    const changes = new Map<number, { startDate: ISODate; endDate: ISODate }>();
    if (d.target === "item") {
      const s = d.origStart;
      const e = d.origEnd;
      changes.set(
        d.id,
        d.kind === "move"
          ? { startDate: addDays(s, d.delta), endDate: addDays(e, d.delta) }
          : d.kind === "start"
            ? { startDate: minDate(addDays(s, d.delta), e)!, endDate: e }
            : { startDate: s, endDate: maxDate(addDays(e, d.delta), s)! },
      );
    } else {
      ds.workItems.filter((w) => w.initiativeId === d.id).forEach((w) => changes.set(w.id, { startDate: addDays(w.startDate, d.delta), endDate: addDays(w.endDate, d.delta) }));
    }
    let pushed = 0;
    if (auto) {
      const items: SchedItem[] = ds.workItems.map((w) => ({ id: w.id, group: w.initiativeId, ...(changes.get(w.id) ?? { startDate: w.startDate, endDate: w.endDate }) }));
      propagate(items, ds.dependencies, [...changes.keys()]).forEach((v, k) => {
        if (!changes.has(k)) pushed++;
        changes.set(k, v);
      });
    }
    const ok = await m.batch([...changes].map(([id, patch]) => ({ entity: "workItems" as CollectionKey, id, patch })));
    if (ok && pushed) toast(`Moved ${pushed} dependent item${pushed === 1 ? "" : "s"} to keep links valid`);
  };

  /* ── Dependency drawing ── */
  const bodyRef = useRef<HTMLDivElement>(null);
  const startLink = (e: React.PointerEvent, fromId: number, x: number, y: number) => {
    if (!editable) return;
    e.stopPropagation();
    e.preventDefault();
    setLink({ fromId, x1: x, y1: y, x2: x, y2: y });
  };
  useEffect(() => {
    if (!link) return;
    const onMove = (e: PointerEvent) => {
      const r = bodyRef.current?.getBoundingClientRect();
      if (!r) return;
      setLink((l) => (l ? { ...l, x2: e.clientX - r.left, y2: e.clientY - r.top } : l));
    };
    const onUp = async (e: PointerEvent) => {
      const from = link.fromId;
      setLink(null);
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-item-id]") as HTMLElement | null;
      const to = el ? Number(el.dataset.itemId) : null;
      if (!to || to === from) return;
      if (ds.dependencies.some((d) => d.fromId === from && d.toId === to)) return;
      if (wouldCreateCycle(ds.dependencies, from, to)) {
        toast.error("That would create a circular dependency.");
        return;
      }
      const row = await m.create("dependencies", { fromId: from, toId: to, type: "FS", lagDays: 0 });
      if (row && auto) {
        const items: SchedItem[] = ds.workItems.map((w) => ({ id: w.id, group: w.initiativeId, startDate: w.startDate, endDate: w.endDate }));
        const changes = propagate(items, [...ds.dependencies, row], [from]);
        if (changes.size) {
          await m.batch([...changes].map(([id, patch]) => ({ entity: "workItems" as CollectionKey, id, patch })));
          toast(`Linked. Moved ${changes.size} item${changes.size === 1 ? "" : "s"} to respect it.`);
        }
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.fromId]);

  useHotkey("delete", () => selDep && (m.remove("dependencies", selDep), setSelDep(null)), [selDep]);
  useHotkey("backspace", () => selDep && (m.remove("dependencies", selDep), setSelDep(null)), [selDep]);
  useHotkey("escape", () => setSelDep(null));

  const itemById = useMemo(() => new Map(ds.workItems.map((w) => [w.id, w])), [ds.workItems]);
  const depPaths = useMemo(() => {
    return ds.dependencies
      .map((d) => {
        const a = itemById.get(d.fromId);
        const b = itemById.get(d.toId);
        const ra = rowIndex.get(`w:${d.fromId}`);
        const rb = rowIndex.get(`w:${d.toId}`);
        if (!a || !b || ra == null || rb == null) return null;
        const da = itemDates(a);
        const db = itemDates(b);
        const fromEnd = d.type === "FS" || d.type === "FF";
        const toStart = d.type === "FS" || d.type === "SS";
        const x1 = a.kind === "milestone" ? scale.x(da.endDate) + scale.ppd / 2 + 6 : fromEnd ? scale.xEnd(da.endDate) : scale.x(da.startDate);
        const x2 = b.kind === "milestone" ? scale.x(db.endDate) + scale.ppd / 2 - 6 : toStart ? scale.x(db.startDate) : scale.xEnd(db.endDate);
        const y1 = ra * ROW + ROW / 2;
        const y2 = rb * ROW + ROW / 2;
        let path: string;
        if (x2 - 10 >= x1 + 6) {
          const mx = x1 + 6;
          path = `M${x1},${y1} H${mx} V${y2} H${x2 - 1}`;
        } else {
          const midY = y1 + (y2 > y1 ? ROW / 2 : -ROW / 2);
          path = `M${x1},${y1} h6 V${midY} H${x2 - 12} V${y2} H${x2 - 1}`;
        }
        const critical = showCrit && crit.has(a.id) && crit.has(b.id);
        const violated = toStart ? db.startDate < (d.type === "FS" ? addDays(da.endDate, 1 + d.lagDays) : addDays(da.startDate, d.lagDays)) : false;
        return { d, path, critical, violated, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
      })
      .filter(Boolean) as { d: (typeof ds.dependencies)[number]; path: string; critical: boolean; violated: boolean; mx: number; my: number }[];
  }, [ds.dependencies, itemById, rowIndex, itemDates, scale, crit, showCrit]);

  /* ── Mutations ── */
  const addItem = async (initiativeId: number, parentId: number | null = null, kind: "task" | "milestone" = "task") => {
    const ini = inits.find((i) => i.id === initiativeId);
    const siblings = ds.workItems.filter((w) => w.initiativeId === initiativeId);
    const parent = parentId ? itemById.get(parentId) : null;
    const start = parent?.startDate ?? maxDate(today, ini?.start ?? today)!;
    const row = await m.create("workItems", {
      initiativeId,
      parentId,
      title: kind === "milestone" ? "New milestone" : "New task",
      kind,
      startDate: kind === "milestone" ? addDays(start, 14) : start,
      endDate: addDays(start, kind === "milestone" ? 14 : 13),
      progress: 0,
      sortOrder: Math.max(0, ...siblings.map((s) => s.sortOrder)) + 1,
    });
    if (row) {
      setCollapsed(collapsed.filter((k) => k !== `i:${initiativeId}` && k !== `w:${parentId}`));
      setEditKey(`w:${row.id}`);
    }
  };

  const toggle = (key: string) => setCollapsed(collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key]);

  /* ── Task order ──
     Tasks are ordered within their parent (or the initiative, for top-level tasks) by sortOrder. */
  const siblingsOf = useCallback(
    (iniId: number, parentId: number | null) => {
      const items = ds.workItems.filter((x) => x.initiativeId === iniId);
      const ids = new Set(items.map((x) => x.id));
      const pid = parentId && ids.has(parentId) ? parentId : null;
      return items
        .filter((x) => (x.parentId && ids.has(x.parentId) ? x.parentId : null) === pid)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    },
    [ds.workItems],
  );

  const orderOps = (list: WorkItem[]) =>
    list.flatMap((x, i) => (x.sortOrder === i + 1 ? [] : [{ entity: "workItems" as CollectionKey, id: x.id, patch: { sortOrder: i + 1 } }]));

  const moveItem = (w: WorkItem, to: number) => {
    const sib = siblingsOf(w.initiativeId, w.parentId);
    const from = sib.findIndex((x) => x.id === w.id);
    if (from < 0 || to === from || to < 0 || to >= sib.length) return;
    const next = sib.filter((x) => x.id !== w.id);
    next.splice(to, 0, w);
    const ops = orderOps(next);
    if (ops.length) m.batch(ops);
  };

  /** Sort tasks by start date (then end date, then title) under a parent, all levels down. */
  const sortByStart = (iniId: number, parentId: number | null) => {
    const ops: ReturnType<typeof orderOps> = [];
    const walk = (pid: number | null) => {
      const sib = siblingsOf(iniId, pid).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate) || a.title.localeCompare(b.title));
      ops.push(...orderOps(sib));
      sib.forEach((x) => walk(x.id));
    };
    walk(parentId);
    if (ops.length) m.batch(ops);
    else toast("Already in start-date order");
  };

  // Drag to reorder: the grip on a task row moves it among its siblings.
  const rowsRef = useRef<HTMLDivElement>(null);
  const [reorder, setReorder] = useState<{ id: number; y: number } | null>(null);
  const dropFor = (id: number, y: number) => {
    const w = ds.workItems.find((x) => x.id === id);
    if (!w) return null;
    const blocks = siblingsOf(w.initiativeId, w.parentId)
      .filter((x) => x.id !== id)
      .flatMap((x) => {
        const start = rowIndex.get(`w:${x.id}`);
        const r = start == null ? null : rows[start];
        if (start == null || !r || r.kind !== "item") return [];
        let end = start + 1;
        while (end < rows.length) {
          const n = rows[end];
          if (n.kind !== "item" || n.depth <= r.depth) break;
          end++;
        }
        return [{ start, end, depth: r.depth }];
      });
    if (!blocks.length) return null;
    const pos = y / ROW;
    const index = blocks.filter((b) => pos > (b.start + b.end) / 2).length;
    const lineRow = index < blocks.length ? blocks[index].start : blocks[blocks.length - 1].end;
    return { index, top: lineRow * ROW, depth: blocks[0].depth };
  };
  const dropRef = useRef(dropFor);
  dropRef.current = dropFor;
  const moveRef = useRef(moveItem);
  moveRef.current = moveItem;
  const startReorder = (e: React.PointerEvent, id: number) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const top = rowsRef.current?.getBoundingClientRect().top ?? 0;
    setReorder({ id, y: e.clientY - top });
  };
  useEffect(() => {
    if (!reorder) return;
    const id = reorder.id;
    let lastY = reorder.y;
    let cancelled = false;
    const onMove = (e: PointerEvent) => {
      const sc = scroller.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (e.clientY < r.top + 90) sc.scrollBy({ top: -12 });
        else if (e.clientY > r.bottom - 30) sc.scrollBy({ top: 12 });
      }
      lastY = e.clientY - (rowsRef.current?.getBoundingClientRect().top ?? 0);
      setReorder({ id, y: lastY });
    };
    const onUp = () => {
      setReorder(null);
      if (cancelled) return;
      const drop = dropRef.current(id, lastY);
      const w = ds.workItems.find((x) => x.id === id);
      if (drop && w) moveRef.current(w, drop.index);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      cancelled = true;
      setReorder(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reorder?.id]);
  const drop = reorder ? dropFor(reorder.id, reorder.y) : null;

  const saveBaseline = async (name: string) => {
    try {
      const row = await api.post<any>("/baselines", { name });
      m.refetch();
      setBaselineId(row.id);
      toast.success(`Saved baseline “${row.name}”`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save baseline");
    }
  };

  const exportCsv = () => {
    const res = new Map(ds.resources.map((r) => [r.id, r.name]));
    const out: (string | number | null)[][] = [["Type", "Initiative", "Item", "Start", "End", "Days", "Progress %", "Assignee", "Predecessors", "Phase", ph.fac.singular, ph.buildComplete]];
    rows.forEach((r) => {
      if (r.kind === "ini")
        out.push(["Initiative", r.ini.title, "", r.ini.start, r.ini.end, r.ini.start && r.ini.end ? diffDays(r.ini.end, r.ini.start) + 1 : "", r.ini.pct, r.ini.owner, "", "", "", r.ini.buildComplete]);
      if (r.kind === "item")
        out.push([
          r.item.kind === "milestone" ? "Milestone" : "Task",
          inits.find((i) => i.id === r.item.initiativeId)?.title ?? "",
          `${"  ".repeat(r.depth)}${r.item.title}`,
          r.item.startDate,
          r.item.endDate,
          diffDays(r.item.endDate, r.item.startDate) + 1,
          r.pct,
          r.item.resourceId ? res.get(r.item.resourceId) ?? "" : "",
          ds.dependencies.filter((d) => d.toId === r.item.id).map((d) => itemById.get(d.fromId)?.title ?? d.fromId).join("; "),
          r.item.kind === "milestone" ? "" : ph.of(r.item).label,
          r.item.facilityId ? ds.facilities.find((f) => f.id === r.item.facilityId)?.name ?? "" : "",
          "",
        ]);
    });
    downloadFile(`gantt-${today}.csv`, toCSV(out), "text/csv");
  };

  const milestones = ds.milestones.filter((x) => !wsFilter || x.workstreamId === wsFilter || !x.workstreamId);
  const bodyH = rows.length * ROW;

  /* ── Shared facilities: bookings, clashes and week-by-week load ── */
  const issues = useMemo(() => facilityIssues(ds), [ds]);
  const activeFacilities = useMemo(() => ds.facilities.filter((f) => f.active), [ds.facilities]);
  const hasFacilities = ph.enabled && activeFacilities.length > 0;
  const facLoad = useMemo(() => {
    if (!hasFacilities || !showFac) return [];
    const bookings = facilityBookings(ds);
    return activeFacilities.map((f) => ({ f, weeks: facilityWeeks(f, bookings, ds.facilityBlackouts, scale.start, scale.end) }));
  }, [ds, hasFacilities, showFac, activeFacilities, scale.start, scale.end]);
  const facById = useMemo(() => new Map(ds.facilities.map((f) => [f.id, f])), [ds.facilities]);
  const iniTitle = useMemo(() => new Map(ds.initiatives.map((i) => [i.id, i.title])), [ds.initiatives]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule px-5 py-3 md:px-6">
        <h1 className="display mr-2 text-[28px]">Gantt</h1>
        <Segmented
          size="sm"
          value={zoom}
          onChange={setZoom}
          options={[
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
            { value: "quarter", label: "Quarter" },
            { value: "year", label: "Year" },
          ]}
        />
        <Select className="field h-7 w-auto text-[12.5px]" value={wsFilter} onChange={setWsFilter} options={ds.workstreams.map((w) => ({ value: w.id, label: w.name }))} placeholder="All workstreams" aria-label="Workstream" />
        <Select
          className="field h-7 w-auto text-[12.5px]"
          value={baselineId}
          onChange={setBaselineId}
          options={ds.baselines.map((b) => ({ value: b.id, label: `vs. ${b.name}` }))}
          placeholder="No baseline"
          aria-label="Compare with baseline"
        />
        <Toggle checked={auto} onChange={setAuto} label="Auto-schedule" />
        <Toggle checked={showCrit} onChange={setShowCrit} label="Critical path" />
        <Toggle checked={hideDone} onChange={setHideDone} label="Hide done" />
        {hasFacilities && <Toggle checked={showFac} onChange={setShowFac} label={`${ph.fac.singular} load`} />}
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="quiet" onClick={scrollToToday}>
            <Crosshair size={13} /> Today
          </Button>
          {editable && (
            <Button size="sm" onClick={() => setSavingBaseline(true)}>
              <Save size={13} /> Baseline
            </Button>
          )}
          <Button size="sm" onClick={exportCsv}>
            <Download size={13} /> CSV
          </Button>
        </div>
      </div>

      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto select-none" onPointerDown={() => setSelDep(null)}>
        <div style={{ width: GRID + scale.width, minHeight: "100%" }} className="relative">
          {/* Header */}
          <div className="sticky top-0 z-30 flex border-b border-rule-strong bg-bg" style={{ height: HEADER }}>
            <div className="sticky left-0 z-40 flex shrink-0 items-end border-r border-rule-strong bg-bg px-3 pb-1.5" style={{ width: GRID }}>
              <span className="eyebrow flex-1">Work</span>
              {!compact && (
                <>
                  <span className="eyebrow w-[78px]">Start</span>
                  <span className="eyebrow w-[78px]">End</span>
                  <span className="eyebrow w-[44px] text-right">Done</span>
                </>
              )}
            </div>
            <div className="relative" style={{ width: scale.width }}>
              {scale.top.map((t, i) => (
                <div key={i} className={cx("absolute top-0 flex h-[26px] items-center overflow-hidden border-l px-2 text-[11.5px] font-medium", t.strong ? "border-rule-strong" : "border-rule")} style={{ left: t.x, width: t.w }}>
                  <span className="truncate">{t.label}</span>
                </div>
              ))}
              {scale.bottom.map((t, i) => (
                <div
                  key={i}
                  className={cx("num absolute top-[26px] flex h-[26px] items-center justify-center overflow-hidden border-l border-t border-rule text-[10.5px] text-ink-3", t.weekend && "bg-surface-2")}
                  style={{ left: t.x, width: t.w }}
                >
                  {t.w > 14 ? t.label : ""}
                </div>
              ))}
              <div className="absolute bottom-0 top-0 w-[1.5px] bg-accent" style={{ left: scale.x(today) + scale.ppd / 2 }} />
            </div>
          </div>

          {/* Milestones band */}
          <div className="sticky top-[52px] z-20 flex border-b border-rule bg-bg/95" style={{ height: 26 }}>
            <div className="sticky left-0 z-30 flex shrink-0 items-center gap-1.5 border-r border-rule-strong bg-bg px-3 text-[11.5px] text-ink-3" style={{ width: GRID }}>
              <Flag size={12} /> Milestones
            </div>
            <div className="relative" style={{ width: scale.width }}>
              {milestones.map((x) => (
                <Tip key={x.id} content={`${x.title} · ${fmtDate(x.date)}${x.boardCritical ? " · board-critical" : ""}${x.achievedDate ? ` · hit ${fmtDate(x.achievedDate)}` : ""}`}>
                  <div className="absolute top-[7px] h-[11px] w-[11px] rotate-45" style={{ left: scale.x(x.date) + scale.ppd / 2 - 5.5, background: x.achievedDate ? "var(--good)" : x.boardCritical ? "var(--accent)" : "var(--ink-2)" }} />
                </Tip>
              ))}
            </div>
          </div>

          {/* Facility load band: one row per facility, week cells shaded by load ÷ capacity */}
          {facLoad.length > 0 && (
            <div className="sticky top-[78px] z-20 border-b border-rule bg-bg/95">
              {facLoad.map(({ f, weeks }) => (
                <FacilityRow key={f.id} facility={f} weeks={weeks} scale={scale} grid={GRID} iniTitle={iniTitle} phaseLabel={(w) => ph.of(w).label} />
              ))}
            </div>
          )}

          {/* Body */}
          <div ref={rowsRef} className={cx("relative", reorder && "cursor-grabbing")} style={{ height: bodyH }}>
            {drop && (
              <div className="pointer-events-none absolute right-0 z-30 h-[2px] bg-accent" style={{ top: drop.top - 1, left: 22 + drop.depth * 16 }}>
                <span className="absolute -left-[3px] -top-[3px] h-[8px] w-[8px] rounded-full border-2 border-accent bg-bg" />
              </div>
            )}
            {/* gridlines + weekend shading + today */}
            <div className="pointer-events-none absolute top-0" style={{ left: GRID, width: scale.width, height: bodyH }}>
              {scale.bottom.map((t, i) => (
                <div key={i} className={cx("absolute top-0 h-full border-l", t.weekend ? "border-rule bg-surface-2/60" : t.strong ? "border-rule" : "border-rule/60")} style={{ left: t.x, width: t.weekend ? t.w : 0 }} />
              ))}
              {scale.top.map((t, i) => (
                <div key={`t${i}`} className="absolute top-0 h-full border-l border-rule-strong/70" style={{ left: t.x }} />
              ))}
              <div className="absolute top-0 h-full w-[1.5px] bg-accent/70" style={{ left: scale.x(today) + scale.ppd / 2 }} />
            </div>

            {/* dependency arrows */}
            <svg ref={bodyRef as any} className="absolute top-0 z-[5] overflow-visible" style={{ left: GRID, width: scale.width, height: bodyH }}>
              <defs>
                <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="var(--ink-2)" />
                </marker>
                <marker id="arr-c" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="var(--accent)" />
                </marker>
                <marker id="arr-b" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="var(--bad)" />
                </marker>
              </defs>
              {depPaths.map(({ d, path, critical, violated }) => (
                <g key={d.id}>
                  <path
                    d={path}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={10}
                    style={{ pointerEvents: "stroke", cursor: editable ? "pointer" : "default" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelDep(d.id);
                    }}
                  />
                  <path
                    d={path}
                    fill="none"
                    stroke={violated ? "var(--bad)" : critical ? "var(--accent)" : selDep === d.id ? "var(--ink)" : "var(--ink-3)"}
                    strokeWidth={selDep === d.id ? 2 : 1.25}
                    strokeDasharray={violated ? "3 3" : undefined}
                    markerEnd={`url(#${violated ? "arr-b" : critical ? "arr-c" : "arr"})`}
                    style={{ pointerEvents: "none" }}
                  />
                </g>
              ))}
              {link && <path d={`M${link.x1},${link.y1} L${link.x2},${link.y2}`} stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="4 3" fill="none" />}
            </svg>

            {selDep &&
              editable &&
              (() => {
                const p = depPaths.find((x) => x.d.id === selDep);
                if (!p) return null;
                return (
                  <div className="absolute z-[35] flex items-center gap-1 rounded-[3px] border border-rule-strong bg-bg p-1 shadow-sm" style={{ left: GRID + p.mx - 60, top: p.my - 34 }} onPointerDown={(e) => e.stopPropagation()}>
                    <Select
                      className="field h-6 w-[64px] px-1 text-[11.5px]"
                      value={p.d.type}
                      onChange={(v) => v && m.update("dependencies", p.d.id, { type: v })}
                      options={["FS", "SS", "FF", "SF"].map((t) => ({ value: t, label: t }))}
                      aria-label="Link type"
                    />
                    <input
                      className="field num h-6 w-[52px] px-1 text-[11.5px]"
                      type="number"
                      defaultValue={p.d.lagDays}
                      title="Lag (days)"
                      onBlur={(e) => m.update("dependencies", p.d.id, { lagDays: Number(e.target.value) || 0 })}
                    />
                    <Button size="iconSm" variant="danger" aria-label="Remove link" onClick={() => (m.remove("dependencies", p.d.id), setSelDep(null))}>
                      <X size={12} />
                    </Button>
                  </div>
                );
              })()}

            {rows.map((r, idx) => (
              <div
                key={r.key}
                className={cx(
                  "absolute left-0 flex",
                  r.kind === "ws" ? "bg-surface-2/70" : !reorder && "hover:bg-surface-2/40",
                  focusId && r.kind === "ini" && r.ini.id === focusId && "bg-accent-soft/40",
                  reorder && r.kind === "item" && r.item.id === reorder.id && "opacity-50",
                )}
                style={{ top: idx * ROW, height: ROW, width: GRID + scale.width }}
              >
                {/* Left grid cell */}
                <div className={cx("sticky left-0 z-10 flex shrink-0 items-center border-b border-r border-rule-strong pr-2", r.kind === "ws" ? "bg-surface-2" : "bg-bg")} style={{ width: GRID }}>
                  <GridCell
                    row={r}
                    compact={compact}
                    editable={editable}
                    collapsed={collapsed.includes(r.key)}
                    onToggle={() => toggle(r.key)}
                    editing={editKey === r.key}
                    setEditing={(v) => setEditKey(v ? r.key : null)}
                    onAdd={addItem}
                    onOpen={(id) => drawer.open(id)}
                    dates={r.kind === "item" ? itemDates(r.item) : null}
                    order={
                      r.kind === "item"
                        ? (() => {
                            const sib = siblingsOf(r.item.initiativeId, r.item.parentId);
                            const at = sib.findIndex((x) => x.id === r.item.id);
                            return {
                              canUp: at > 0,
                              canDown: at < sib.length - 1,
                              up: () => moveItem(r.item, at - 1),
                              down: () => moveItem(r.item, at + 1),
                              grip: sib.length > 1 ? (e: React.PointerEvent) => startReorder(e, r.item.id) : undefined,
                              sortChildren: () => sortByStart(r.item.initiativeId, r.item.id),
                            };
                          })()
                        : r.kind === "ini"
                          ? { canUp: false, canDown: false, up: () => {}, down: () => {}, sortChildren: () => sortByStart(r.ini.id, null) }
                          : undefined
                    }
                  />
                </div>
                {/* Timeline cell */}
                <div
                  className="relative border-b border-rule/70"
                  style={{ width: scale.width }}
                  onDoubleClick={(e) => {
                    if (!editable || r.kind !== "ini" || r.ini.start || r.hasChildren) return;
                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    const d0 = scale.dayAt(e.clientX - rect.left);
                    m.update("initiatives", r.ini.id, { startDate: d0, endDate: addDays(d0, 89) });
                  }}
                >
                  {r.kind === "ws" && r.ws && <div className="absolute inset-y-0 left-0 w-[3px]" style={{ background: r.ws.color }} />}
                  {r.kind === "ini" && (
                    <IniBar
                      ini={r.ini}
                      hasChildren={r.hasChildren}
                      scale={scale}
                      drag={drag}
                      iniPreview={drag?.target === "ini" && drag.id === r.ini.id ? iniPreview : null}
                      summaryPreview={
                        r.hasChildren
                          ? (() => {
                              const its = ds.workItems.filter((w) => w.initiativeId === r.ini.id).map(itemDates);
                              return { start: minDate(...its.map((x) => x.startDate))!, end: maxDate(...its.map((x) => x.endDate))! };
                            })()
                          : null
                      }
                      baseline={baseline?.data.initiatives[String(r.ini.id)] ?? null}
                      startDrag={startDrag}
                      editable={editable}
                      buildCompleteLabel={ph.buildComplete}
                      clashLabel={`${ph.fac.singular} clash`}
                    />
                  )}
                  {r.kind === "item" && (
                    <ItemBar
                      item={r.item}
                      pct={r.pct}
                      dates={itemDates(r.item)}
                      scale={scale}
                      y={idx * ROW}
                      critical={crit.has(r.item.id)}
                      isParent={r.hasChildren}
                      drag={drag}
                      baseline={baseline?.data.workItems[String(r.item.id)] ?? null}
                      startDrag={startDrag}
                      startLink={startLink}
                      editable={editable}
                      resourceName={r.item.resourceId ? ds.resources.find((x) => x.id === r.item.resourceId)?.name : undefined}
                      phase={ph.of(r.item)}
                      facilityName={r.item.facilityId ? facById.get(r.item.facilityId)?.name : undefined}
                      noFacilityLabel={`no ${ph.fac.singular.toLowerCase()}`}
                      issues={issues.get(r.item.id) ?? []}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
          {rows.length === 0 && <div className="sticky left-0 p-8 text-ink-3">No scheduled initiatives match. Add dates to an initiative or clear the filters.</div>}
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-rule px-5 py-1.5 text-[11.5px] text-ink-3">
        <span>Drag bars to move · drag edges to resize · drag the small handle under a bar to set progress</span>
        <span>Drag the dot at a bar’s end onto another bar to link it · click a link to edit or remove</span>
        <span>Drag a task’s grip to reorder it</span>
        {baseline && (
          <span className="flex items-center gap-1.5">
            <span className="hatch inline-block h-[5px] w-5 border border-ink-3/60" /> {baseline.name}
          </span>
        )}
      </div>

      {savingBaseline && <BaselineDialog onClose={() => setSavingBaseline(false)} onSave={saveBaseline} />}
    </div>
  );
}

/* ───────────────────────── Grid cell ───────────────────────── */
function GridCell({
  row,
  compact,
  editable,
  collapsed,
  onToggle,
  editing,
  setEditing,
  onAdd,
  onOpen,
  dates,
  order,
}: {
  row: Row;
  compact: boolean;
  editable: boolean;
  collapsed: boolean;
  onToggle: () => void;
  editing: boolean;
  setEditing: (v: boolean) => void;
  onAdd: (iniId: number, parentId?: number | null, kind?: "task" | "milestone") => void;
  onOpen: (id: number) => void;
  dates: { startDate: ISODate; endDate: ISODate } | null;
  order?: { canUp: boolean; canDown: boolean; up: () => void; down: () => void; grip?: (e: React.PointerEvent) => void; sortChildren: () => void };
}) {
  const ds = useDS();
  const m = useMutations();
  const ph = usePhases();
  const Chevron = collapsed ? ChevronRight : ChevronDown;

  if (row.kind === "ws") {
    return (
      <button type="button" onClick={onToggle} className="flex h-full w-full items-center gap-1.5 px-2 text-left">
        <Chevron size={14} className="text-ink-3" />
        <span className="eyebrow !text-ink-2">{row.ws?.name ?? "No workstream"}</span>
        <span className="num text-[11px] text-ink-3">{row.count}</span>
      </button>
    );
  }

  if (row.kind === "ini") {
    const i = row.ini;
    return (
      <div className="group flex h-full w-full items-center gap-1 pl-3">
        <button type="button" onClick={onToggle} className={cx("text-ink-3 hover:text-ink", !row.hasChildren && "invisible")} aria-label="Toggle">
          <Chevron size={14} />
        </button>
        <HealthMark health={i.hr.health} size={7} />
        <button type="button" className="min-w-0 flex-1 truncate pl-1 text-left text-[13px] font-semibold hover:underline" onClick={() => onOpen(i.id)} title={i.title}>
          {i.title}
        </button>
        {editable && (
          <Tip content="Add a task">
            <Button size="iconSm" variant="quiet" className="opacity-0 group-hover:opacity-100" onClick={() => onAdd(i.id)} aria-label="Add task">
              <Plus size={13} />
            </Button>
          </Tip>
        )}
        {editable && row.hasChildren && order && (
          <Menu
            trigger={
              <Button size="iconSm" variant="quiet" className="opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100" aria-label="Initiative actions">
                <MoreHorizontal size={13} />
              </Button>
            }
            items={[
              { label: "Add task", onSelect: () => onAdd(i.id) },
              { label: "Add milestone", onSelect: () => onAdd(i.id, null, "milestone") },
              "sep",
              { label: "Sort tasks by start date", onSelect: order.sortChildren },
              { label: "Open details", onSelect: () => onOpen(i.id) },
            ]}
          />
        )}
        {!compact && (
          <>
            <span className="num w-[78px] text-[11.5px] text-ink-2">{fmtDate(i.start)}</span>
            <span className="num w-[78px] text-[11.5px] text-ink-2">{fmtDate(i.end)}</span>
            <span className="num w-[44px] text-right text-[11.5px]">{i.pct}%</span>
          </>
        )}
      </div>
    );
  }

  const w = row.item;
  const res = w.resourceId ? ds.resources.find((r) => r.id === w.resourceId) : null;
  const phase = ph.of(w);
  const isFac = phase.kind === "facility";
  const canPhase = w.kind !== "milestone" && !row.hasChildren;
  const details = (
    <div className="space-y-3">
      <Field label="Assigned to">
        <Select value={w.resourceId} onChange={(v) => m.update("workItems", w.id, { resourceId: v })} options={ds.resources.filter((r) => r.active).map((r) => ({ value: r.id, label: r.name }))} placeholder="Nobody" />
      </Field>
      {canPhase && (
        <Field label="Phase">
          <Select value={phase.key} onChange={(v) => v && m.update("workItems", w.id, { phase: v })} options={ph.phases.map((p) => ({ value: p.key, label: p.kind === "facility" ? `${p.label} (${ph.fac.singular.toLowerCase()})` : p.label }))} />
        </Field>
      )}
      {canPhase && isFac && (
        <Field label={ph.fac.singular} hint={ds.facilities.length ? undefined : `Add ${ph.fac.plural.toLowerCase()} under Resources`}>
          <Select
            value={w.facilityId}
            onChange={(v) => m.update("workItems", w.id, { facilityId: v })}
            options={ds.facilities.filter((f) => f.active || f.id === w.facilityId).map((f) => ({ value: f.id, label: f.name }))}
            placeholder="Not booked"
          />
        </Field>
      )}
    </div>
  );
  return (
    <div className="group relative flex h-full w-full items-center gap-1" style={{ paddingLeft: 26 + row.depth * 16 }}>
      {editable && order?.grip && (
        <span
          role="button"
          aria-label="Drag to reorder"
          title="Drag to reorder"
          onPointerDown={order.grip}
          className="absolute top-1/2 flex h-[22px] w-[14px] -translate-y-1/2 cursor-grab touch-none items-center justify-center text-ink-3 opacity-0 hover:text-ink group-hover:opacity-100"
          style={{ left: 10 + row.depth * 16 }}
        >
          <GripVertical size={13} />
        </span>
      )}
      <button type="button" onClick={onToggle} className={cx("text-ink-3 hover:text-ink", !row.hasChildren && "invisible")} aria-label="Toggle">
        <Chevron size={13} />
      </button>
      <Popover
        width={260}
        trigger={
          <button type="button" className="relative shrink-0" aria-label="Assignee and phase" disabled={!editable}>
            {res ? <Avatar name={res.name} size={18} /> : <span className="inline-block h-[18px] w-[18px] rounded-full border border-dashed border-rule-strong" />}
            {canPhase && isFac && (
              <span className="absolute -bottom-[2px] -right-[2px] h-[8px] w-[8px] rounded-[2px] border border-bg" style={{ background: phase.color }} title={phase.label} />
            )}
          </button>
        }
      >
        {details}
      </Popover>
      {editing ? (
        <CommitInput
          autoFocus
          className="field-bare h-6 flex-1 text-[13px]"
          value={w.title}
          onCommit={(v) => {
            if (v.trim()) m.update("workItems", w.id, { title: v.trim() });
            setEditing(false);
          }}
        />
      ) : (
        <span className={cx("min-w-0 flex-1 truncate pl-1 text-[13px]", row.hasChildren && "font-medium")} onDoubleClick={() => editable && setEditing(true)} title={w.title}>
          {w.kind === "milestone" && <span className="mr-1 text-ink-3">◆</span>}
          {w.title}
        </span>
      )}
      {editable && (
        <Menu
          trigger={
            <Button size="iconSm" variant="quiet" className="opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100" aria-label="Item actions">
              <MoreHorizontal size={13} />
            </Button>
          }
          items={[
            { label: "Rename", onSelect: () => setEditing(true) },
            { label: "Move up", onSelect: () => order?.up(), disabled: !order?.canUp },
            { label: "Move down", onSelect: () => order?.down(), disabled: !order?.canDown },
            ...(row.hasChildren && order ? [{ label: "Sort subtasks by start date", onSelect: order.sortChildren }] : []),
            "sep" as const,
            { label: "Add subtask", onSelect: () => onAdd(w.initiativeId, w.id) },
            { label: "Add milestone", onSelect: () => onAdd(w.initiativeId, w.parentId, "milestone") },
            { label: w.kind === "milestone" ? "Convert to task" : "Convert to milestone", onSelect: () => m.update("workItems", w.id, w.kind === "milestone" ? { kind: "task" } : { kind: "milestone", startDate: w.endDate }) },
            {
              label: row.pct === 100 ? "Mark not done" : row.hasChildren ? "Mark done, with subtasks" : "Mark done",
              onSelect: () => {
                const progress = row.pct === 100 ? 0 : 100;
                if (!row.hasChildren) return m.update("workItems", w.id, { progress });
                const ops = [w, ...leafTasks(w, ds.workItems)].map((x) => ({ entity: "workItems" as CollectionKey, id: x.id, patch: { progress } }));
                return m.batch(ops);
              },
            },
            "sep",
            { label: row.hasChildren ? "Delete with subtasks" : "Delete", danger: true, onSelect: () => m.remove("workItems", w.id) },
          ]}
        />
      )}
      {!compact && dates && (
        <>
          <DateCell value={dates.startDate} disabled={!editable} onCommit={(v) => m.update("workItems", w.id, { startDate: v, ...(v > w.endDate ? { endDate: v } : {}) })} />
          <DateCell
            value={dates.endDate}
            disabled={!editable}
            onCommit={(v) => m.update("workItems", w.id, { endDate: v < w.startDate ? w.startDate : v, ...(w.kind === "milestone" ? { startDate: v } : {}) })}
          />
          {row.hasChildren ? (
            <span className="num w-[44px] px-0.5 text-right text-[11.5px] text-ink-3" title="From subtasks">
              {row.pct}
            </span>
          ) : (
            <CommitInput
              type="number"
              className="field-bare num h-6 w-[44px] px-0.5 text-right text-[11.5px]"
              value={w.progress}
              disabled={!editable}
              onCommit={(v) => m.update("workItems", w.id, { progress: Math.max(0, Math.min(100, Math.round(Number(v) || 0))) })}
            />
          )}
        </>
      )}
    </div>
  );
}

function DateCell({ value, onCommit, disabled }: { value: ISODate; onCommit: (v: ISODate) => void; disabled: boolean }) {
  const [editing, setEditing] = useState(false);
  if (editing && !disabled) {
    return (
      <input
        type="date"
        autoFocus
        className="field num h-6 w-[78px] px-0.5 text-[11px]"
        defaultValue={value}
        onBlur={(e) => {
          setEditing(false);
          if (e.target.value && e.target.value !== value) onCommit(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  return (
    <button type="button" disabled={disabled} onClick={() => setEditing(true)} className="num h-6 w-[78px] rounded-[3px] px-0.5 text-left text-[11.5px] text-ink-2 enabled:hover:bg-surface-2">
      {fmtDate(value)}
    </button>
  );
}

/* ───────────────────────── Bars ───────────────────────── */
type StartDrag = (e: React.PointerEvent, d: Omit<Drag, "startX" | "delta" | "progress" | "moved" | "barLeft" | "barWidth">, barEl?: HTMLElement | null) => void;

function Baseline({ start, end, scale, top }: { start: ISODate | null; end: ISODate | null; scale: ReturnType<typeof buildScale>; top: number }) {
  if (!start || !end) return null;
  return <div className="hatch pointer-events-none absolute h-[5px] border border-ink-3/60" style={{ left: scale.x(start), width: Math.max(3, scale.xEnd(end) - scale.x(start)), top }} title="Baseline" />;
}

function IniBar({
  ini,
  hasChildren,
  scale,
  drag,
  iniPreview,
  summaryPreview,
  baseline,
  startDrag,
  editable,
  buildCompleteLabel,
  clashLabel,
}: {
  ini: EnrichedInitiative;
  hasChildren: boolean;
  scale: ReturnType<typeof buildScale>;
  drag: Drag | null;
  iniPreview: { start: ISODate; end: ISODate } | null;
  summaryPreview: { start: ISODate; end: ISODate } | null;
  baseline: { start: string | null; end: string | null } | null;
  startDrag: StartDrag;
  editable: boolean;
  buildCompleteLabel: string;
  clashLabel: string;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const start = summaryPreview?.start ?? iniPreview?.start ?? ini.start;
  const end = summaryPreview?.end ?? iniPreview?.end ?? ini.end;
  if (!start || !end) {
    return <div className="absolute inset-y-0 left-3 flex items-center text-[11.5px] italic text-ink-3">{editable ? "No dates. Double-click the timeline to place it." : "No dates"}</div>;
  }
  const left = scale.x(start);
  const width = Math.max(4, scale.xEnd(end) - left);
  const color = ini.workstream?.color ?? "var(--ink-2)";
  const progress = drag?.target === "ini" && drag.id === ini.id && drag.progress != null ? drag.progress : ini.pct;

  if (hasChildren) {
    // Summary bracket: drag moves every work item together.
    // Facility time (lab, test environment...) is hatched; a tick marks where build work ends.
    const shift = ini.start && start !== ini.start ? diffDays(start, ini.start) : 0;
    const fs = ini.facilityStart ? addDays(ini.facilityStart, shift) : null;
    const fd = ini.facilityDone ? addDays(ini.facilityDone, shift) : null;
    // The build-complete tick only says something when facility work follows the build.
    const bc = ini.buildComplete && ini.facilityDone && ini.facilityDone > ini.buildComplete ? addDays(ini.buildComplete, shift) : null;
    const clash = ini.facilityIssues.length > 0;
    return (
      <>
        {baseline && <Baseline start={baseline.start} end={baseline.end} scale={scale} top={25} />}
        <div
          ref={barRef}
          className={cx("absolute top-[12px] h-[9px]", editable && "cursor-grab active:cursor-grabbing")}
          style={{ left, width }}
          onPointerDown={(e) => startDrag(e, { kind: "move", target: "summary", id: ini.id, origStart: start, origEnd: end }, barRef.current)}
        >
          <div className="absolute inset-x-0 top-0 h-[5px]" style={{ background: `color-mix(in oklab, ${color} 30%, var(--bg))` }} />
          <div className="absolute left-0 top-0 h-[5px]" style={{ width: `${progress}%`, background: color }} />
          {fs && fd && (
            <div
              className="absolute top-0 h-[5px]"
              style={{
                left: scale.x(fs) - left,
                width: Math.max(3, scale.xEnd(fd) - scale.x(fs)),
                backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in oklab, var(--bg) 70%, transparent) 3px 5px)",
              }}
            />
          )}
          <div className="absolute left-0 top-0 h-[9px] w-[2px]" style={{ background: color }} />
          <div className="absolute right-0 top-0 h-[9px] w-[2px]" style={{ background: color }} />
          {bc && (
            <Tip content={`${buildCompleteLabel} · ${fmtDate(bc)}`}>
              <div className="absolute -top-[4px] h-[13px] w-[7px] -translate-x-1/2" style={{ left: scale.xEnd(bc) - left }}>
                <div className="mx-auto h-full w-[2px] bg-ink" />
              </div>
            </Tip>
          )}
        </div>
        <div className="pointer-events-none absolute top-[8px] whitespace-nowrap pl-2 text-[11.5px] text-ink-3" style={{ left: left + width }}>
          {progress}%{clash && <span className="text-bad"> · {clashLabel}</span>}
        </div>
      </>
    );
  }

  return (
    <>
      {baseline && <Baseline start={baseline.start} end={baseline.end} scale={scale} top={26} />}
      <BarShape
        barRef={barRef}
        left={left}
        width={width}
        progress={progress}
        fill={`color-mix(in oklab, ${color} 28%, var(--bg))`}
        fillDone={color}
        editable={editable}
        onMove={(e) => startDrag(e, { kind: "move", target: "ini", id: ini.id, origStart: start, origEnd: end }, barRef.current)}
        onStart={(e) => startDrag(e, { kind: "start", target: "ini", id: ini.id, origStart: start, origEnd: end }, barRef.current)}
        onEnd={(e) => startDrag(e, { kind: "end", target: "ini", id: ini.id, origStart: start, origEnd: end }, barRef.current)}
        onProgress={(e) => startDrag(e, { kind: "progress", target: "ini", id: ini.id, origStart: start, origEnd: end }, barRef.current)}
        label={`${ini.title}`}
        showLabel={false}
      />
    </>
  );
}

function ItemBar({
  item,
  pct,
  dates,
  scale,
  critical,
  isParent,
  drag,
  baseline,
  startDrag,
  startLink,
  editable,
  y,
  resourceName,
  phase,
  facilityName,
  noFacilityLabel,
  issues,
}: {
  item: WorkItem;
  pct: number;
  dates: { startDate: ISODate; endDate: ISODate };
  scale: ReturnType<typeof buildScale>;
  critical: boolean;
  isParent: boolean;
  drag: Drag | null;
  baseline: { start: string; end: string } | null;
  startDrag: StartDrag;
  startLink: (e: React.PointerEvent, fromId: number, x: number, y: number) => void;
  editable: boolean;
  phase: PhaseType;
  facilityName?: string;
  noFacilityLabel: string;
  issues: FacilityIssue[];
  y: number;
  resourceName?: string;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const left = scale.x(dates.startDate);
  const right = scale.xEnd(dates.endDate);
  const width = Math.max(4, right - left);
  const progress = drag?.target === "item" && drag.id === item.id && drag.progress != null ? drag.progress : pct;
  const late = dates.endDate < todayISO() && pct < 100;
  const base = { kind: "move" as const, target: "item" as const, id: item.id, origStart: dates.startDate, origEnd: dates.endDate };

  if (item.kind === "milestone") {
    const cx0 = scale.x(dates.endDate) + scale.ppd / 2;
    return (
      <>
        {baseline && (
          <div className="pointer-events-none absolute top-[11px] h-[11px] w-[11px] rotate-45 border border-dashed border-ink-3" style={{ left: scale.x(baseline.end) + scale.ppd / 2 - 5.5 }} />
        )}
        <div
          data-item-id={item.id}
          className={cx("absolute top-[10px] h-[13px] w-[13px] rotate-45", editable && "cursor-grab")}
          style={{ left: cx0 - 6.5, background: item.progress >= 100 ? "var(--good)" : critical ? "var(--accent)" : "var(--ink)" }}
          onPointerDown={(e) => startDrag(e, base)}
          title={`${item.title} · ${fmtDate(dates.endDate)}`}
        />
        <div className="pointer-events-none absolute top-[9px] whitespace-nowrap pl-3 text-[11.5px] text-ink-2" style={{ left: cx0 + 6 }}>
          {item.title} <span className="num text-ink-3">{fmtDate(dates.endDate, false)}</span>
        </div>
        {editable && (
          <div
            className="absolute top-[13px] h-[8px] w-[8px] cursor-crosshair rounded-full border border-ink-2 bg-bg opacity-0 hover:opacity-100 [div:hover>&]:opacity-100"
            style={{ left: cx0 + 8 }}
            onPointerDown={(e) => startLink(e, item.id, cx0 + 6, y + ROW / 2)}
            title="Drag to another bar to link"
          />
        )}
      </>
    );
  }

  if (isParent) {
    return (
      <>
        {baseline && <Baseline start={baseline.start} end={baseline.end} scale={scale} top={25} />}
        <div data-item-id={item.id} className="absolute top-[13px] h-[8px]" style={{ left, width }}>
          <div className="absolute inset-x-0 top-0 h-[4px] bg-ink-3/40" />
          <div className="absolute left-0 top-0 h-[4px] bg-ink-2" style={{ width: `${progress}%` }} title={`${item.title} · ${progress}% from subtasks`} />
          <div className="absolute left-0 top-0 h-[8px] w-[1.5px] bg-ink-2" />
          <div className="absolute right-0 top-0 h-[8px] w-[1.5px] bg-ink-2" />
        </div>
        <div className="pointer-events-none absolute top-[9px] whitespace-nowrap pl-2 text-[11.5px] text-ink-3" style={{ left: right }}>
          {item.title}
        </div>
      </>
    );
  }

  // Facility-phase work (lab, test environment...) is drawn hatched in its phase colour.
  const isFac = phase.kind === "facility";
  const clash = issues.some((i) => i.kind !== "unassigned");
  const fill = critical
    ? "var(--accent-soft)"
    : isFac
      ? `repeating-linear-gradient(135deg, color-mix(in oklab, ${phase.color} 16%, var(--bg)) 0 4px, color-mix(in oklab, ${phase.color} 32%, var(--bg)) 4px 7px)`
      : "color-mix(in oklab, var(--bar) 14%, var(--bg))";
  const fillDone = critical ? "var(--accent)" : isFac ? `color-mix(in oklab, ${phase.color} 78%, var(--bg))` : "color-mix(in oklab, var(--bar) 72%, var(--bg))";
  const tag = isFac ? `${phase.label} @ ${facilityName ?? noFacilityLabel}` : null;
  const sub = [tag, resourceName?.split(" ")[0]].filter(Boolean).join(" · ");
  const tip = [item.title, tag, ...issues.map((i) => i.message)].filter(Boolean).join("\n");

  return (
    <div className="group/bar">
      {baseline && <Baseline start={baseline.start} end={baseline.end} scale={scale} top={26} />}
      <BarShape
        barRef={barRef}
        itemId={item.id}
        left={left}
        width={width}
        progress={progress}
        fill={fill}
        fillDone={fillDone}
        outline={clash || late ? "var(--bad)" : critical ? "var(--accent)" : undefined}
        title={tip}
        subBad={clash}
        editable={editable}
        onMove={(e) => startDrag(e, base, barRef.current)}
        onStart={(e) => startDrag(e, { ...base, kind: "start" }, barRef.current)}
        onEnd={(e) => startDrag(e, { ...base, kind: "end" }, barRef.current)}
        onProgress={(e) => startDrag(e, { ...base, kind: "progress" }, barRef.current)}
        label={item.title}
        showLabel
        sub={sub}
        onLink={editable ? (e) => startLink(e, item.id, right, y + ROW / 2) : undefined}
      />
    </div>
  );
}

function BarShape({
  barRef,
  itemId,
  left,
  width,
  progress,
  fill,
  fillDone,
  outline,
  editable,
  onMove,
  onStart,
  onEnd,
  onProgress,
  onLink,
  label,
  showLabel,
  sub,
  subBad,
  title,
}: {
  barRef: React.RefObject<HTMLDivElement | null>;
  itemId?: number;
  left: number;
  width: number;
  progress: number;
  fill: string;
  fillDone: string;
  outline?: string;
  editable: boolean;
  onMove: (e: React.PointerEvent) => void;
  onStart: (e: React.PointerEvent) => void;
  onEnd: (e: React.PointerEvent) => void;
  onProgress: (e: React.PointerEvent) => void;
  onLink?: (e: React.PointerEvent) => void;
  label: string;
  showLabel: boolean;
  /** Shown after the label, e.g. "Beta @ Brantford lab · Lena". */
  sub?: string;
  subBad?: boolean;
  /** Hover text for the bar; defaults to the label. */
  title?: string;
}) {
  return (
    <div className="group absolute top-[8px] h-[18px]" style={{ left, width }}>
      <div
        ref={barRef}
        data-item-id={itemId}
        className={cx("absolute inset-0 overflow-hidden rounded-[2px]", editable && "cursor-grab active:cursor-grabbing")}
        style={{ background: fill, boxShadow: outline ? `inset 0 0 0 1.25px ${outline}` : undefined }}
        onPointerDown={onMove}
        title={title ?? label}
      >
        <div className="absolute inset-y-0 left-0" style={{ width: `${progress}%`, background: fillDone }} />
      </div>
      {editable && (
        <>
          <div className="absolute -left-1 top-0 z-[2] h-full w-2.5 cursor-ew-resize" onPointerDown={onStart} />
          <div className="absolute -right-1 top-0 z-[2] h-full w-2.5 cursor-ew-resize" onPointerDown={onEnd} />
          <div
            className="absolute -bottom-[6px] z-[3] h-0 w-0 cursor-col-resize border-x-[5px] border-b-[6px] border-x-transparent border-b-ink-2 opacity-0 group-hover:opacity-100"
            style={{ left: `calc(${progress}% - 5px)` }}
            onPointerDown={onProgress}
            title="Drag to set progress"
          />
          {onLink && (
            <div
              className="absolute -right-[13px] top-[4px] z-[3] h-[10px] w-[10px] cursor-crosshair rounded-full border-[1.5px] border-ink-2 bg-bg opacity-0 hover:scale-125 group-hover:opacity-100"
              onPointerDown={onLink}
              title="Drag to another bar to link (finish → start)"
            />
          )}
        </>
      )}
      {showLabel && (
        <div className="pointer-events-none absolute left-full top-[1px] whitespace-nowrap pl-4 text-[11.5px] text-ink-2">
          {label}
          {sub && <span className={subBad ? "text-bad" : "text-ink-3"}> · {sub}</span>}
        </div>
      )}
    </div>
  );
}

function BaselineDialog({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(`Plan as of ${fmtDate(todayISO())}`);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Save a baseline"
      description="Snapshots every initiative and work item date so you can compare the plan against it later, e.g. the version the board approved."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            onClick={() => {
              onSave(name.trim());
              onClose();
            }}
          >
            Save baseline
          </Button>
        </>
      }
    >
      <Field label="Name">
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
    </Dialog>
  );
}

/* ───────────────────────── Facility load ───────────────────────── */
function FacilityRow({
  facility,
  weeks,
  scale,
  grid,
  iniTitle,
  phaseLabel,
}: {
  facility: Facility;
  weeks: FacilityWeek[];
  scale: ReturnType<typeof buildScale>;
  grid: number;
  iniTitle: Map<number, string>;
  phaseLabel: (w: WorkItem) => string;
}) {
  return (
    <div className="flex" style={{ height: 22 }}>
      <div className="sticky left-0 z-30 flex shrink-0 items-center gap-1.5 border-r border-rule-strong bg-bg px-3 text-[11.5px] text-ink-3" style={{ width: grid }}>
        <Building2 size={12} className="shrink-0" />
        <span className="truncate">{facility.name}</span>
        <span className="num ml-auto shrink-0 text-[10.5px]">{facility.capacity} at a time</span>
      </div>
      <div className="relative overflow-hidden" style={{ width: scale.width }}>
        {weeks.map((w) => {
          const x = scale.x(w.start);
          const wd = scale.xEnd(addDays(w.start, 6)) - x;
          const ratio = w.capacity ? w.peak / w.capacity : 0;
          const over = w.peak > w.capacity;
          if (!w.peak && !w.blackout) return null;
          const bg = over
            ? "color-mix(in oklab, var(--bad) 55%, var(--bg))"
            : w.peak
              ? `color-mix(in oklab, var(--ink) ${Math.round(8 + Math.min(1, ratio) * 22)}%, var(--bg))`
              : undefined;
          const tip = (
            <div className="space-y-0.5">
              <div className="font-medium">
                {facility.name} · week of {fmtDate(w.start, false)}
              </div>
              {w.blackout && <div>Unavailable: {w.blackout.name}</div>}
              <div>
                {w.peak} of {w.capacity} booked{over ? " (overbooked)" : ""}
              </div>
              {w.items.map((it) => (
                <div key={it.id} className="opacity-80">
                  {iniTitle.get(it.initiativeId)}: {it.title} ({phaseLabel(it)})
                </div>
              ))}
            </div>
          );
          return (
            <Tip key={w.start} content={tip}>
              <div
                className={cx("absolute top-[3px] flex h-[16px] items-center justify-center border-r border-bg text-[10px]", over ? "font-medium text-bg" : "text-ink-2")}
                style={{
                  left: x,
                  width: wd,
                  background: bg,
                  // Blackout weeks: dark diagonal stripes over whatever load is shown.
                  backgroundImage: w.blackout ? "repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in oklab, var(--ink) 35%, transparent) 3px 4.5px)" : undefined,
                }}
              >
                {w.peak > 0 && wd > 26 ? `${w.peak}/${w.capacity}` : ""}
              </div>
            </Tip>
          );
        })}
      </div>
    </div>
  );
}