import { useState } from "react";
import { addDays, todayISO } from "@shared/dates";
import { useDS, useMutations } from "@/lib/data";
import { useInitiativeDrawer } from "@/lib/hooks";
import { Button, Dialog, Field, Select } from "@/components/ui";

export function NewInitiativeDialog({
  open,
  onOpenChange,
  defaults,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated?: (id: number) => void;
  defaults?: { title?: string; summary?: string | null; workstreamId?: number | null; goalId?: number | null; scores?: Record<string, number>; status?: string };
}) {
  const ds = useDS();
  const m = useMutations();
  const drawer = useInitiativeDrawer();
  const today = todayISO();
  const [f, setF] = useState({
    title: defaults?.title ?? "",
    summary: defaults?.summary ?? "",
    workstreamId: (defaults?.workstreamId ?? ds.workstreams[0]?.id ?? null) as number | null,
    goalId: (defaults?.goalId ?? null) as number | null,
    owner: "",
    status: defaults?.status ?? "planned",
    startDate: addDays(today, 14),
    endDate: addDays(today, 104),
    budget: "",
  });
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!f.title.trim()) return;
    setBusy(true);
    const row = await m.create("initiatives", {
      title: f.title.trim(),
      summary: f.summary || null,
      workstreamId: f.workstreamId,
      owner: f.owner || null,
      status: f.status as any,
      startDate: f.startDate || null,
      endDate: f.endDate || null,
      budgetCapex: Number(f.budget) || 0,
      scores: defaults?.scores ?? {},
      bucket: f.status === "in_progress" ? "now" : f.status === "planned" ? "next" : "later",
    });
    if (row && f.goalId) await m.linkGoal({ initiativeId: row.id, goalId: f.goalId, strength: 2, rationale: null });
    setBusy(false);
    if (row) {
      onCreated?.(row.id);
      onOpenChange(false);
      drawer.open(row.id);
    }
    return row;
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New initiative"
      description="The basics now; scores, people and work breakdown can come later."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!f.title.trim() || busy || (!!f.endDate && f.endDate < f.startDate)} onClick={submit}>
            Create
          </Button>
        </>
      }
    >
      <form
        className="grid grid-cols-2 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Title" className="col-span-2">
          <input autoFocus className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Replace on-prem file servers" />
        </Field>
        <Field label="Summary" className="col-span-2">
          <textarea className="field" rows={2} value={f.summary ?? ""} onChange={(e) => setF({ ...f, summary: e.target.value })} />
        </Field>
        <Field label="Workstream">
          <Select value={f.workstreamId} onChange={(v) => setF({ ...f, workstreamId: v })} options={ds.workstreams.map((w) => ({ value: w.id, label: w.name }))} placeholder="None" />
        </Field>
        <Field label="Primary goal">
          <Select value={f.goalId} onChange={(v) => setF({ ...f, goalId: v })} options={ds.goals.map((g) => ({ value: g.id, label: g.title }))} placeholder="Link later" />
        </Field>
        <Field label="Owner">
          <input className="field" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} />
        </Field>
        <Field label="Status">
          <Select
            value={f.status}
            onChange={(v) => v && setF({ ...f, status: v })}
            options={[
              { value: "proposed", label: "Proposed" },
              { value: "planned", label: "Planned" },
              { value: "in_progress", label: "In progress" },
            ]}
          />
        </Field>
        <Field label="Start">
          <input type="date" className="field" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="End">
          <input type="date" className="field" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
        <Field label="Budget estimate" hint="Capex; refine later.">
          <input type="number" min={0} className="field" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}
