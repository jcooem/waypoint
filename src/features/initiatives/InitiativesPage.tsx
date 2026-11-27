import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download, Plus, Search } from "lucide-react";
import { fmtDate } from "@shared/dates";
import type { EnrichedInitiative } from "@shared/derive";
import type { Health } from "@shared/types";
import { HEALTH_LABEL } from "@shared/health";
import { useDS, useInitiatives, usePhases, canEdit } from "@/lib/data";
import { useInitiativeDrawer, useLocalState, useHotkey } from "@/lib/hooks";
import { downloadFile, money, STATUS_LABEL, STATUS_ORDER, toCSV } from "@/lib/format";
import { Button, Empty, HealthLabel, Meter, PageHeader, Select, StatusText, Tag, cx } from "@/components/ui";
import { NewInitiativeDialog } from "./NewInitiativeDialog";

type GroupBy = "none" | "workstream" | "status" | "health" | "goal";
type SortKey = "title" | "health" | "end" | "budget" | "progress" | "status";

const HEALTH_RANK: Record<string, number> = { off_track: 0, at_risk: 1, on_track: 2, none: 3 };

export function InitiativesPage() {
  const ds = useDS();
  const ph = usePhases();
  const inits = useInitiatives();
  const drawer = useInitiativeDrawer();
  const [q, setQ] = useState("");
  const [ws, setWs] = useLocalState<number | null>("ini.ws", null);
  const [status, setStatus] = useLocalState<string | null>("ini.status", null);
  const [health, setHealth] = useLocalState<string | null>("ini.health", null);
  const [goal, setGoal] = useLocalState<number | null>("ini.goal", null);
  const [groupBy, setGroupBy] = useLocalState<GroupBy>("ini.group", "workstream");
  const [sort, setSort] = useLocalState<{ key: SortKey; dir: 1 | -1 }>("ini.sort", { key: "health", dir: 1 });
  const [creating, setCreating] = useState(false);
  useHotkey("n", () => canEdit(ds) && setCreating(true));

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return inits.filter(
      (i) =>
        (!needle || `${i.title} ${i.summary ?? ""} ${i.owner ?? ""} ${i.tags.join(" ")}`.toLowerCase().includes(needle)) &&
        (!ws || i.workstreamId === ws) &&
        (!status || i.status === status) &&
        (!health || (i.hr.health ?? "none") === health) &&
        (!goal || i.goalLinks.some((l) => l.goal.id === goal)),
    );
  }, [inits, q, ws, status, health, goal]);

  const sorted = useMemo(() => {
    const val = (i: EnrichedInitiative): string | number => {
      switch (sort.key) {
        case "title":
          return i.title.toLowerCase();
        case "health":
          return HEALTH_RANK[i.hr.health ?? "none"] * 1e9 - i.budget;
        case "end":
          return i.end ?? "9999";
        case "budget":
          return -i.budget;
        case "progress":
          return -i.pct;
        case "status":
          return STATUS_ORDER.indexOf(i.status);
      }
    };
    return [...filtered].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [filtered, sort]);

  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "all", label: "", items: sorted }];
    const map = new Map<string, { key: string; label: string; color?: string; items: EnrichedInitiative[]; order: number }>();
    const add = (key: string, label: string, i: EnrichedInitiative, order: number, color?: string) => {
      if (!map.has(key)) map.set(key, { key, label, items: [], order, color });
      map.get(key)!.items.push(i);
    };
    sorted.forEach((i) => {
      if (groupBy === "workstream") add(String(i.workstreamId ?? 0), i.workstream?.name ?? "No workstream", i, i.workstream?.sortOrder ?? 99, i.workstream?.color);
      if (groupBy === "status") add(i.status, STATUS_LABEL[i.status], i, STATUS_ORDER.indexOf(i.status));
      if (groupBy === "health") add(i.hr.health ?? "none", i.hr.health ? HEALTH_LABEL[i.hr.health] : "No signal", i, HEALTH_RANK[i.hr.health ?? "none"]);
      if (groupBy === "goal") {
        if (!i.goalLinks.length) add("0", "Not linked to a goal", i, 999);
        i.goalLinks.forEach((l) => add(String(l.goal.id), l.goal.title, i, l.goal.sortOrder));
      }
    });
    return [...map.values()].sort((a, b) => a.order - b.order);
  }, [sorted, groupBy]);

  const totals = useMemo(() => ({ budget: filtered.reduce((s, i) => s + i.budget, 0), actual: filtered.reduce((s, i) => s + i.actualCost, 0) }), [filtered]);

  const exportCsv = () => {
    const rows = [
      ["ID", "Title", "Workstream", "Owner", "Status", "Health", "Health reason", "Progress %", "Start", "End", ph.buildComplete, `${ph.fac.singular} from`, `${ph.fac.singular} done`, "Capex", "Opex", "Actual", "Goals", "Tags"],
      ...sorted.map((i) => [
        i.id,
        i.title,
        i.workstream?.name ?? "",
        i.owner ?? "",
        STATUS_LABEL[i.status],
        i.hr.health ? HEALTH_LABEL[i.hr.health] : "",
        i.hr.reason,
        i.pct,
        i.start ?? "",
        i.end ?? "",
        i.buildComplete ?? "",
        i.facilityStart ?? "",
        i.facilityDone ?? "",
        i.budgetCapex,
        i.budgetOpex,
        i.actualCost,
        i.goalLinks.map((l) => l.goal.title).join("; "),
        i.tags.join("; "),
      ]),
    ];
    downloadFile(`initiatives-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows), "text/csv");
  };

  const Th = ({ k, children, className }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={className}>
      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={() => setSort({ key: k, dir: sort.key === k ? ((-sort.dir) as 1 | -1) : 1 })}>
        {children}
        {sort.key === k && (sort.dir === 1 ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );

  const filtersActive = !!(q || ws || status || health || goal);

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
      <PageHeader
        eyebrow="Plan"
        title="Initiatives"
        sub="Every piece of funded or proposed work across software and infrastructure. Click a row for detail."
        actions={
          <>
            <Button onClick={exportCsv}>
              <Download size={14} /> CSV
            </Button>
            {canEdit(ds) && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus size={14} /> New initiative
              </Button>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-[260px]">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input className="field pl-7" placeholder="Search title, owner, tag…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="field w-auto" value={ws} onChange={setWs} options={ds.workstreams.map((w) => ({ value: w.id, label: w.name }))} placeholder="All workstreams" aria-label="Workstream" />
        <Select className="field w-auto" value={status} onChange={setStatus} options={STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} placeholder="Any status" aria-label="Status" />
        <Select
          className="field w-auto"
          value={health}
          onChange={setHealth}
          options={[...(["on_track", "at_risk", "off_track"] as Health[]).map((h) => ({ value: h as string, label: HEALTH_LABEL[h] })), { value: "none", label: "No signal" }]}
          placeholder="Any health"
          aria-label="Health"
        />
        <Select className="field w-auto max-w-[220px]" value={goal} onChange={setGoal} options={ds.goals.map((g) => ({ value: g.id, label: g.title }))} placeholder="Any goal" aria-label="Goal" />
        {filtersActive && (
          <Button variant="quiet" size="sm" onClick={() => (setQ(""), setWs(null), setStatus(null), setHealth(null), setGoal(null))}>
            Clear
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2 text-[12.5px] text-ink-3">
          Group by
          <Select
            className="field w-auto"
            value={groupBy}
            onChange={(v) => setGroupBy((v ?? "none") as GroupBy)}
            options={[
              { value: "none", label: "Nothing" },
              { value: "workstream", label: "Workstream" },
              { value: "status", label: "Status" },
              { value: "health", label: "Health" },
              { value: "goal", label: "Goal" },
            ]}
          />
        </div>
      </div>

      {inits.length === 0 ? (
        <Empty title="No initiatives yet" action={canEdit(ds) && <Button variant="primary" onClick={() => setCreating(true)}>Create the first one</Button>}>
          Add the work you’re funding or considering. You can also promote ideas from the Ideas page, or load sample data from Settings to explore.
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl min-w-[980px]">
            <thead>
              <tr>
                <Th k="title" className="w-[34%]">
                  Initiative
                </Th>
                <Th k="status">Status</Th>
                <Th k="health">Health</Th>
                <Th k="progress">Progress</Th>
                <Th k="end">Dates</Th>
                <Th k="budget" className="text-right">
                  Budget
                </Th>
                <th>Goals</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key}>
                {groupBy !== "none" && (
                  <tr>
                    <td colSpan={7} className="!h-auto !border-b-rule-strong bg-bg pb-1.5 pt-5">
                      <div className="flex items-center gap-2">
                        {"color" in g && g.color && <span className="h-[9px] w-[9px] rounded-[1.5px]" style={{ background: g.color }} />}
                        <span className="text-[13px] font-semibold">{g.label}</span>
                        <span className="num text-[11.5px] text-ink-3">{g.items.length}</span>
                        <span className="num ml-auto text-[11.5px] text-ink-3">{money(g.items.reduce((s, i) => s + i.budget, 0))}</span>
                      </div>
                    </td>
                  </tr>
                )}
                {g.items.map((i) => (
                  <tr key={`${g.key}-${i.id}`} className="cursor-pointer" onClick={() => drawer.open(i.id)}>
                    <td className="!py-1.5">
                      <div className="flex items-center gap-2">
                        {groupBy !== "workstream" && i.workstream && <span className="h-[7px] w-[7px] shrink-0 rounded-[1px]" style={{ background: i.workstream.color }} />}
                        <span className={cx("font-medium", i.status === "cancelled" && "line-through opacity-60")}>{i.title}</span>
                        {i.openRisks > 0 && <span className="num text-[10.5px] text-warn">{i.openRisks} risk{i.openRisks > 1 ? "s" : ""}</span>}
                      </div>
                      <div className="truncate text-[12px] text-ink-3" style={{ maxWidth: 440 }}>
                        {i.owner ?? "No owner"}
                        {i.summary ? ` · ${i.summary}` : ""}
                      </div>
                    </td>
                    <td className="whitespace-nowrap">
                      <StatusText status={i.status} />
                    </td>
                    <td>
                      <HealthLabel health={i.hr.health} reason={i.hr.reason} />
                    </td>
                    <td>
                      <div className="flex w-[110px] items-center gap-2">
                        <Meter value={i.pct} marker={i.hr.expected} tone={i.hr.health ?? "ink"} />
                        <span className="num w-8 text-right text-[11.5px] text-ink-2">{i.pct}%</span>
                      </div>
                    </td>
                    <td className="num whitespace-nowrap text-[12px] text-ink-2">
                      {i.start ? fmtDate(i.start) : "—"} <span className="text-ink-3">→</span> {i.end ? fmtDate(i.end) : "—"}
                      {i.buildComplete && i.facilityDone && (i.facilityDone > i.buildComplete || i.facilityIssues.length > 0) && (
                        <div className={cx("text-[11px]", i.facilityIssues.length ? "text-bad" : "text-ink-3")} title={i.facilityIssues.map((x) => x.message).join("\n") || undefined}>
                          {ph.buildComplete} {fmtDate(i.buildComplete, false)}
                          {i.facilityIssues.length > 0 && ` · ${ph.fac.singular.toLowerCase()} clash`}
                        </div>
                      )}
                    </td>
                    <td className="num text-right text-[12.5px]">{i.budget ? money(i.budget) : "—"}</td>
                    <td>
                      <div className="flex max-w-[220px] flex-col items-start gap-0.5 py-1">
                        {i.goalLinks.slice(0, 2).map((l) => (
                          <Tag key={l.goal.id} className="max-w-[210px]">
                            <span className="truncate">{l.goal.title}</span>
                          </Tag>
                        ))}
                        {i.goalLinks.length > 2 && <span className="text-[11.5px] text-ink-3">+{i.goalLinks.length - 2}</span>}
                        {!i.goalLinks.length && <span className="text-[12px] text-warn">Unlinked</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr>
                <td className="pt-3 text-[12px] text-ink-3" colSpan={5}>
                  {filtered.length} of {inits.length} initiatives
                </td>
                <td className="num pt-3 text-right text-[12.5px]">{money(totals.budget)}</td>
                <td className="pt-3 text-[12px] text-ink-3">{money(totals.actual)} spent</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {creating && <NewInitiativeDialog open={creating} onOpenChange={setCreating} />}
    </div>
  );
}
