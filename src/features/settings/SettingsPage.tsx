import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ArrowDown, ArrowUp, Download, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { SCORECARD_TEMPLATES } from "@shared/scoring";
import { DEFAULT_SETTINGS, type AppSettings, type PhaseType, type Scorecard } from "@shared/types";
import { fmtDate, todayISO } from "@shared/dates";
import { useDS, useMutations, usePhases, canEdit, isManager, DS_KEY } from "@/lib/data";
import { People } from "./People";
import { api } from "@/lib/api";
import { authClient, must } from "@/lib/auth";
import { downloadFile } from "@/lib/format";
import { Button, CommitInput, Field, PageHeader, Section, Select, Toggle, confirmDelete } from "@/components/ui";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function SettingsPage() {
  const ds = useDS();
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash) setTimeout(() => document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: "smooth" }), 50);
  }, [loc.hash]);
  const isAdmin = isManager(ds);

  return (
    <div className="mx-auto max-w-[960px] px-5 py-6 md:px-8">
      <PageHeader eyebrow="Workspace" title="Settings" sub={isAdmin ? undefined : "Some settings can only be changed by an admin."} />
      <div className="space-y-12 pb-16">
        <General />
        <Workstreams />
        <Phases />
        <Scorecards />
        <People />
        <Baselines />
        <DataSection />
      </div>
    </div>
  );
}

function useSaveSettings() {
  const ds = useDS();
  const qc = useQueryClient();
  return async (patch: Partial<AppSettings>) => {
    const next = { ...DEFAULT_SETTINGS, ...ds.settings, ...patch, thresholds: { ...ds.settings.thresholds, ...(patch.thresholds ?? {}) } };
    const prev = qc.getQueryData(DS_KEY);
    qc.setQueryData(DS_KEY, { ...ds, settings: next });
    try {
      await api.put("/admin/settings", next);
    } catch (e) {
      qc.setQueryData(DS_KEY, prev);
      toast.error(e instanceof Error ? e.message : "Could not save");
    }
  };
}

function General() {
  const ds = useDS();
  const save = useSaveSettings();
  const ro = !isManager(ds);
  const t = ds.settings.thresholds;
  return (
    <Section title="General">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Organisation / department">
          <CommitInput value={ds.settings.orgName} onCommit={(v) => v && save({ orgName: v })} disabled={ro} />
        </Field>
        <Field label="Fiscal year starts">
          <Select value={ds.settings.fiscalYearStartMonth} onChange={(v) => v && save({ fiscalYearStartMonth: v })} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} disabled={ro} />
        </Field>
        <Field label="Currency">
          <Select
            value={ds.settings.currency}
            onChange={(v) => v && save({ currency: v })}
            options={["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "SEK", "JPY", "INR", "SGD", "ZAR"].map((c) => ({ value: c, label: c }))}
            disabled={ro}
          />
        </Field>
      </div>
      <div className="mt-8">
        <div className="eyebrow mb-1">On-track rules</div>
        <p className="mb-3 max-w-[70ch] text-[13px] text-ink-2">
          An initiative compares % complete with % of its time used. The plan signal on the board summary is weighted by budget.
        </p>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="At risk when behind by" hint="percentage points">
            <CommitInput type="number" value={-t.atRiskBelow} onCommit={(v) => save({ thresholds: { ...t, atRiskBelow: -Math.abs(Number(v) || 0) } })} disabled={ro} />
          </Field>
          <Field label="Off track when behind by" hint="percentage points">
            <CommitInput type="number" value={-t.offTrackBelow} onCommit={(v) => save({ thresholds: { ...t, offTrackBelow: -Math.abs(Number(v) || 0) } })} disabled={ro} />
          </Field>
          <Field label="Plan at risk above" hint="% of budget at risk or worse">
            <CommitInput type="number" value={Math.round(t.planRiskShare * 100)} onCommit={(v) => save({ thresholds: { ...t, planRiskShare: Math.max(0, Math.min(100, Number(v) || 0)) / 100 } })} disabled={ro} />
          </Field>
          <Field label="Plan off track above" hint="% of budget off track">
            <CommitInput type="number" value={Math.round(t.planOffShare * 100)} onCommit={(v) => save({ thresholds: { ...t, planOffShare: Math.max(0, Math.min(100, Number(v) || 0)) / 100 } })} disabled={ro} />
          </Field>
        </div>
      </div>
    </Section>
  );
}

function Workstreams() {
  const ds = useDS();
  const m = useMutations();
  const ed = canEdit(ds);
  return (
    <Section title="Workstreams" aside="Lanes for the roadmap and board summary">
      <ul className="divide-y divide-rule">
        {ds.workstreams.map((w) => (
          <li key={w.id} className="grid grid-cols-[36px_1fr_2fr_auto] items-center gap-3 py-2">
            <input type="color" value={w.color} disabled={!ed} onChange={(e) => m.update("workstreams", w.id, { color: e.target.value })} className="h-7 w-8 cursor-pointer rounded-[3px] border border-rule-strong bg-transparent p-0.5" aria-label="Colour" />
            <CommitInput className="field-bare font-medium" value={w.name} onCommit={(v) => v && m.update("workstreams", w.id, { name: v })} disabled={!ed} />
            <CommitInput className="field-bare text-ink-2" value={w.description} placeholder="Description" onCommit={(v) => m.update("workstreams", w.id, { description: v || null })} disabled={!ed} />
            {ed && (
              <Button size="iconSm" variant="quiet" aria-label="Delete workstream" onClick={() => confirmDelete(`workstream “${w.name}”`) && m.remove("workstreams", w.id)}>
                <Trash2 size={12} />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {ed && (
        <Button size="sm" className="mt-2" variant="quiet" onClick={() => m.create("workstreams", { name: "New workstream", color: "#5B6B7A", sortOrder: ds.workstreams.length })}>
          <Plus size={13} /> Workstream
        </Button>
      )}
    </Section>
  );
}

function Phases() {
  const ds = useDS();
  const save = useSaveSettings();
  const ph = usePhases();
  const ro = !isManager(ds);
  const phases = ph.phases;
  const used = (key: string) => ds.workItems.filter((w) => w.phase === key && w.kind !== "milestone").length;

  const setPhases = (next: PhaseType[]) => save({ phases: next });
  const patch = (i: number, p: Partial<PhaseType>) => setPhases(phases.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => {
    const next = [...phases];
    const [x] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + d)), 0, x);
    setPhases(next);
  };
  const addPhase = () => {
    let n = phases.length + 1;
    while (phases.some((p) => p.key === `phase-${n}`)) n++;
    setPhases([...phases, { key: `phase-${n}`, label: "New phase", color: "#7A6F9B", kind: "facility" }]);
  };
  const removePhase = (i: number) => {
    const p = phases[i];
    const n = used(p.key);
    const builds = phases.filter((x) => x.kind === "build").length;
    if (p.kind === "build" && builds === 1) return toast.error("Keep at least one build phase.");
    const msg = n ? `Delete phase “${p.label}”? ${n} work item${n === 1 ? "" : "s"} use it and will count as build work.` : `Delete phase “${p.label}”?`;
    if (window.confirm(msg)) setPhases(phases.filter((_, j) => j !== i));
  };

  return (
    <div id="phases" className="scroll-mt-6">
      <Section title="Phases & facilities" aside="How work items are split on the Gantt">
        <p className="mb-4 max-w-[75ch] text-[13px] text-ink-2">
          Every work item has a phase. <b className="font-medium text-ink">Build</b> phases are the core delivery work, and their end date is shown as “{ph.buildComplete}”. Phases that{" "}
          <b className="font-medium text-ink">need a {ph.fac.singular.toLowerCase()}</b> book time in a shared {ph.fac.singular.toLowerCase()} (a lab, test environment, site…). They’re checked
          against its capacity and blackout dates, and drawn hatched. Manage {ph.fac.plural.toLowerCase()} under Resources.
        </p>
        <div className="mb-5 grid gap-4 sm:grid-cols-3">
          <Field label="End of build work is called" hint="e.g. Code complete">
            <CommitInput value={ph.buildComplete} onCommit={(v) => v.trim() && save({ buildCompleteLabel: v.trim() })} disabled={ro} />
          </Field>
          <Field label="A facility is called" hint="e.g. Lab, Environment, Site">
            <CommitInput value={ph.fac.singular} onCommit={(v) => v.trim() && save({ facilityLabel: { ...ph.fac, singular: v.trim() } })} disabled={ro} />
          </Field>
          <Field label="Plural">
            <CommitInput value={ph.fac.plural} onCommit={(v) => v.trim() && save({ facilityLabel: { ...ph.fac, plural: v.trim() } })} disabled={ro} />
          </Field>
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-[44px]" />
              <th>Phase</th>
              <th className="w-[200px]">Kind</th>
              <th className="w-[90px] text-right">Work items</th>
              <th className="w-[96px]" />
            </tr>
          </thead>
          <tbody>
            {phases.map((p, i) => (
              <tr key={p.key}>
                <td>
                  <input type="color" value={p.color} disabled={ro} onChange={(e) => patch(i, { color: e.target.value })} className="h-7 w-8 cursor-pointer rounded-[3px] border border-rule-strong bg-transparent p-0.5" aria-label="Colour" />
                </td>
                <td>
                  <CommitInput className="field-bare font-medium" value={p.label} onCommit={(v) => v.trim() && patch(i, { label: v.trim() })} disabled={ro} />
                </td>
                <td>
                  <Select
                    className="field-bare"
                    value={p.kind}
                    onChange={(v) => {
                      if (!v) return;
                      if (v === "facility" && p.kind === "build" && phases.filter((x) => x.kind === "build").length === 1) return toast.error("Keep at least one build phase.");
                      patch(i, { kind: v as PhaseType["kind"] });
                    }}
                    options={[
                      { value: "build", label: "Build work" },
                      { value: "facility", label: `Needs a ${ph.fac.singular.toLowerCase()}` },
                    ]}
                    disabled={ro}
                  />
                </td>
                <td className="num text-right text-[12px] text-ink-3">{used(p.key) || ""}</td>
                <td>
                  {!ro && (
                    <div className="flex justify-end">
                      <Button size="iconSm" variant="quiet" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp size={12} />
                      </Button>
                      <Button size="iconSm" variant="quiet" aria-label="Move down" disabled={i === phases.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown size={12} />
                      </Button>
                      <Button size="iconSm" variant="quiet" aria-label="Delete phase" onClick={() => removePhase(i)}>
                        <Trash2 size={12} />
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!ro && (
          <Button size="sm" className="mt-2" variant="quiet" onClick={addPhase}>
            <Plus size={13} /> Phase
          </Button>
        )}
        {ro && <p className="mt-2 text-[12px] text-ink-3">Admins can change phases.</p>}
      </Section>
    </div>
  );
}

function Scorecards() {
  const ds = useDS();
  const m = useMutations();
  const save = useSaveSettings();
  const ed = canEdit(ds);
  const [sel, setSel] = useState<number | null>(ds.scorecards[0]?.id ?? null);
  const card = ds.scorecards.find((s) => s.id === sel) ?? ds.scorecards[0];
  const isDefault = card && (ds.settings.defaultScorecardId ? ds.settings.defaultScorecardId === card.id : card.isDefault);

  const setCriteria = (criteria: Scorecard["criteria"]) => card && m.update("scorecards", card.id, { criteria });

  return (
    <div id="scorecards" className="scroll-mt-6">
      <Section title="Scorecards" aside="Used on Prioritize and Ideas">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Select className="field w-auto" value={card?.id ?? null} onChange={setSel} options={ds.scorecards.map((s) => ({ value: s.id, label: s.name + (s.id === ds.settings.defaultScorecardId ? " (default)" : "") }))} />
          {ed && (
            <>
              <Select
                className="field w-auto"
                value={null}
                placeholder="+ New from template…"
                onChange={async (v) => {
                  const t = SCORECARD_TEMPLATES.find((x) => x.name === v);
                  if (!t) return;
                  const row = await m.create("scorecards", { name: `${t.name} (copy)`, kind: t.kind, criteria: t.criteria });
                  if (row) setSel(row.id);
                }}
                options={SCORECARD_TEMPLATES.map((t) => ({ value: t.name, label: t.name }))}
              />
              {card && !isDefault && isManager(ds) && (
                <Button size="sm" onClick={() => save({ defaultScorecardId: card.id })}>
                  Make default
                </Button>
              )}
            </>
          )}
        </div>
        {card && (
          <>
            <div className="mb-3 grid gap-3 sm:grid-cols-[1fr_200px]">
              <Field label="Name">
                <CommitInput value={card.name} onCommit={(v) => v && m.update("scorecards", card.id, { name: v })} disabled={!ed} />
              </Field>
              <Field label="Formula">
                <Select
                  value={card.kind}
                  onChange={(v) => v && m.update("scorecards", card.id, { kind: v })}
                  options={[
                    { value: "weighted", label: "Weighted sum" },
                    { value: "rice", label: "RICE ratio" },
                    { value: "wsjf", label: "WSJF ratio" },
                  ]}
                  disabled={!ed}
                />
              </Field>
            </div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Criterion</th>
                  <th>Key</th>
                  <th>Direction</th>
                  <th className="text-right">Weight</th>
                  <th className="text-right">Max</th>
                  <th>Guidance</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {card.criteria.map((c, i) => {
                  const patch = (p: Partial<typeof c>) => setCriteria(card.criteria.map((x, j) => (j === i ? { ...x, ...p } : x)));
                  return (
                    <tr key={c.key + i}>
                      <td>
                        <CommitInput className="field-bare" value={c.label} onCommit={(v) => v && patch({ label: v })} disabled={!ed} />
                      </td>
                      <td className="num w-[100px] text-[12px] text-ink-3">{c.key}</td>
                      <td className="w-[120px]">
                        <Select
                          className="field-bare"
                          value={c.direction}
                          onChange={(v) => v && patch({ direction: v as "benefit" | "cost" })}
                          options={[
                            { value: "benefit", label: "Benefit" },
                            { value: "cost", label: "Cost" },
                          ]}
                          disabled={!ed}
                        />
                      </td>
                      <td className="w-[80px]">
                        <CommitInput className="field-bare num text-right" type="number" value={c.weight} onCommit={(v) => patch({ weight: Math.max(0, Number(v) || 0) })} disabled={!ed} />
                      </td>
                      <td className="w-[80px]">
                        <CommitInput className="field-bare num text-right" type="number" value={c.max} onCommit={(v) => patch({ max: Math.max(1, Number(v) || 1) })} disabled={!ed} />
                      </td>
                      <td>
                        <CommitInput className="field-bare text-[12.5px] text-ink-2" value={c.hint ?? ""} onCommit={(v) => patch({ hint: v || undefined })} disabled={!ed} />
                      </td>
                      <td className="w-[40px]">
                        {ed && card.criteria.length > 1 && (
                          <Button size="iconSm" variant="quiet" aria-label="Remove criterion" onClick={() => setCriteria(card.criteria.filter((_, j) => j !== i))}>
                            <Trash2 size={12} />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {ed && (
              <div className="mt-2 flex items-center justify-between">
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => {
                    let n = card.criteria.length + 1;
                    while (card.criteria.some((c) => c.key === `c${n}`)) n++;
                    setCriteria([...card.criteria, { key: `c${n}`, label: "New criterion", weight: 1, direction: "benefit", max: 5 }]);
                  }}
                >
                  <Plus size={13} /> Criterion
                </Button>
                {ds.scorecards.length > 1 && !isDefault && (
                  <Button size="sm" variant="danger" onClick={() => confirmDelete(`scorecard “${card.name}”`) && m.remove("scorecards", card.id).then(() => setSel(null))}>
                    Delete scorecard
                  </Button>
                )}
              </div>
            )}
            <p className="mt-3 text-[12px] text-ink-3">Scores are stored per criterion key, so scorecards that share a key (e.g. “effort”) share the score.</p>
          </>
        )}
      </Section>
    </div>
  );
}

function Baselines() {
  const ds = useDS();
  const m = useMutations();
  return (
    <Section title="Baselines" aside="Snapshots to compare the plan against (Gantt)">
      {ds.baselines.length === 0 ? (
        <p className="text-[13px] text-ink-3">None yet. Save one from the Gantt toolbar.</p>
      ) : (
        <ul className="divide-y divide-rule">
          {ds.baselines.map((b) => (
            <li key={b.id} className="flex items-center justify-between py-2">
              <span>
                <span className="text-[13.5px]">{b.name}</span> <span className="text-[12px] text-ink-3">· {fmtDate(b.createdAt.slice(0, 10))}</span>
              </span>
              {canEdit(ds) && (
                <Button size="iconSm" variant="quiet" aria-label="Delete baseline" onClick={() => confirmDelete(`baseline “${b.name}”`) && m.remove("baselines", b.id)}>
                  <Trash2 size={12} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Owners only: delete the whole workspace, its data and its memberships. Type its name to confirm. */
function DeleteWorkspace({ onBackup }: { onBackup: () => Promise<void> }) {
  const ds = useDS();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const name = ds.workspace.name;
  const members = ds.users.length;
  const matches = typed.trim() === name.trim();

  const remove = async () => {
    if (!window.confirm(`Delete ${name} and everything in it for all ${members} ${members === 1 ? "member" : "members"}? This can't be undone.`)) return;
    setBusy(true);
    try {
      await must(authClient.organization.delete({ organizationId: ds.workspace.id }));
      qc.removeQueries({ queryKey: DS_KEY });
      toast.success(`Deleted ${name}`);
      // Lands in another workspace you belong to, or on "Create a workspace" if there's none.
      nav("/", { replace: true });
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 border border-bad/40 p-4">
      <div className="text-[14px] font-medium text-bad">Delete workspace</div>
      <p className="mb-3 mt-0.5 text-[13px] text-ink-2">
        Permanently deletes <b>{name}</b>: every goal, initiative, schedule, idea, comment and setting, and removes all {members} {members === 1 ? "member" : "members"}. This can’t be undone.{" "}
        <button type="button" className="underline" onClick={() => void onBackup()}>
          Download a backup first
        </button>
        . Type the workspace name to enable.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input className="field w-[240px]" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} aria-label="Type the workspace name to confirm" />
        <Button variant="danger" disabled={busy || !matches} onClick={remove}>
          <Trash2 size={14} /> {busy ? "Deleting…" : "Delete workspace"}
        </Button>
      </div>
    </div>
  );
}

function DataSection() {
  const ds = useDS();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [includeComments, setIncludeComments] = useState(true);
  const isAdmin = isManager(ds);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: DS_KEY });
      toast.success(label);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const exportJson = async () => {
    const data = await api.get<Record<string, unknown>>("/admin/export");
    if (!includeComments) delete data.comments;
    downloadFile(`waystrider-backup-${todayISO()}.json`, JSON.stringify(data, null, 2), "application/json");
  };

  return (
    <Section title="Data">
      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <div className="text-[14px] font-medium">Back up</div>
          <p className="mb-2 mt-0.5 text-[13px] text-ink-2">Download everything as JSON. Neon’s free tier keeps limited history, so take one before big changes.</p>
          <div className="flex items-center gap-3">
            <Button onClick={exportJson}>
              <Download size={14} /> Download backup
            </Button>
            <Toggle checked={includeComments} onChange={setIncludeComments} label="Include comments" />
          </div>
        </div>
        <div>
          <div className="text-[14px] font-medium">Restore</div>
          <p className="mb-2 mt-0.5 text-[13px] text-ink-2">Replaces this workspace’s planning data with a backup file (from any workspace). Members and roles are kept.</p>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (!window.confirm(`Replace ALL planning data with “${f.name}”? This can’t be undone.`)) return;
              const text = await f.text();
              await run("Backup restored", async () => api.post("/admin/import", JSON.parse(text)));
            }}
          />
          <Button disabled={!isAdmin || busy} onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Restore from file
          </Button>
        </div>
      </div>

      <div className="mt-8 border border-bad/40 p-4">
        <div className="text-[14px] font-medium text-bad">Replace data</div>
        <p className="mb-3 mt-0.5 text-[13px] text-ink-2">
          Load the sample technology portfolio (dates relative to today) or start empty. Both wipe current goals, initiatives, schedules, ideas and resources. Type <span className="num font-medium">replace</span> to enable.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input className="field w-[140px]" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="replace" disabled={!isAdmin} />
          <Button disabled={!isAdmin || busy || confirmText !== "replace"} onClick={() => run("Sample data loaded", () => api.post("/admin/sample", { today: todayISO() })).then(() => setConfirmText(""))}>
            Load sample data
          </Button>
          <Button variant="danger" disabled={!isAdmin || busy || confirmText !== "replace"} onClick={() => run("Workspace cleared", () => api.post("/admin/reset")).then(() => setConfirmText(""))}>
            Start empty
          </Button>
        </div>
        {!isAdmin && <p className="mt-2 text-[12px] text-ink-3">Admins only.</p>}
      </div>

      {ds.me.role === "owner" && !ds.demo && <DeleteWorkspace onBackup={exportJson} />}

      <p className="mt-6 text-[12px] text-ink-3">
        Signed in as {ds.me.email} ({ds.me.role}).
      </p>
    </Section>
  );
}
