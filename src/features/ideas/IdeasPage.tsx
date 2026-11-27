import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { ArrowUpRight, ChevronUp, Plus, Search } from "lucide-react";
import { scoreItem } from "@shared/scoring";
import type { Idea } from "@shared/types";
import { useDS, useMutations, canEdit } from "@/lib/data";
import { useInitiativeDrawer, useLocalState } from "@/lib/hooks";
import { num, relTime } from "@/lib/format";
import { Button, CommitInput, Dialog, Empty, Field, PageHeader, Select, Tabs, Tag, Tip, confirmDelete, cx } from "@/components/ui";
import { NewInitiativeDialog } from "../initiatives/NewInitiativeDialog";

type View = "inbox" | "promoted" | "parked" | "rejected" | "all";

const SOURCES = [
  { value: "team", label: "Team" },
  { value: "business", label: "Business" },
  { value: "customer", label: "Customer" },
  { value: "vendor", label: "Vendor" },
  { value: "board", label: "Board" },
];
const STATUSES = [
  { value: "new", label: "New" },
  { value: "reviewing", label: "Reviewing" },
  { value: "promoted", label: "Promoted" },
  { value: "parked", label: "Parked" },
  { value: "rejected", label: "Rejected" },
];

export function IdeasPage() {
  const ds = useDS();
  const m = useMutations();
  const editable = canEdit(ds);
  const [view, setView] = useLocalState<View>("ideas.view", "inbox");
  const [sort, setSort] = useLocalState<"votes" | "score" | "new">("ideas.sort", "votes");
  const [q, setQ] = useState("");
  const [params, setParams] = useSearchParams();
  const openId = params.get("idea") ? Number(params.get("idea")) : null;
  const setOpen = (id: number | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (id) n.set("idea", String(id));
      else n.delete("idea");
      return n;
    });

  const card = ds.scorecards.find((s) => s.id === ds.settings.defaultScorecardId) ?? ds.scorecards.find((s) => s.isDefault) ?? ds.scorecards[0];
  const votes = useMemo(() => {
    const map = new Map<number, number>();
    ds.ideaVotes.forEach((v) => map.set(v.ideaId, (map.get(v.ideaId) ?? 0) + 1));
    return map;
  }, [ds.ideaVotes]);
  const mine = useMemo(() => new Set(ds.ideaVotes.filter((v) => v.userEmail === ds.me.email).map((v) => v.ideaId)), [ds.ideaVotes, ds.me.email]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ds.ideas
      .filter((i) => (view === "all" ? true : view === "inbox" ? i.status === "new" || i.status === "reviewing" : i.status === view))
      .filter((i) => !needle || `${i.title} ${i.description ?? ""} ${i.category ?? ""}`.toLowerCase().includes(needle))
      .map((i) => ({ idea: i, votes: votes.get(i.id) ?? 0, score: card ? scoreItem(card, i.scores) : null }))
      .sort((a, b) =>
        sort === "votes" ? b.votes - a.votes || (b.score?.total ?? 0) - (a.score?.total ?? 0) : sort === "score" ? (b.score?.total ?? 0) - (a.score?.total ?? 0) : b.idea.createdAt.localeCompare(a.idea.createdAt),
      );
  }, [ds.ideas, view, q, votes, card, sort]);

  const counts = {
    inbox: ds.ideas.filter((i) => i.status === "new" || i.status === "reviewing").length,
    promoted: ds.ideas.filter((i) => i.status === "promoted").length,
    parked: ds.ideas.filter((i) => i.status === "parked").length,
    rejected: ds.ideas.filter((i) => i.status === "rejected").length,
  };

  const addIdea = async () => {
    const row = await m.create("ideas", { title: "Untitled idea", source: "team", status: "new" });
    if (row) setOpen(row.id);
  };

  const goalName = (id: number | null) => ds.goals.find((g) => g.id === id)?.title;

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-6 md:px-8">
      <PageHeader
        eyebrow="Decide"
        title="Ideas"
        sub="Everything people have asked for or suggested, before it becomes funded work. Vote, score, then promote, park or decline."
        actions={
          editable && (
            <Button variant="primary" onClick={addIdea}>
              <Plus size={14} /> Capture idea
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { value: "inbox", label: "Inbox", count: counts.inbox },
            { value: "promoted", label: "Promoted", count: counts.promoted },
            { value: "parked", label: "Parked", count: counts.parked },
            { value: "rejected", label: "Declined", count: counts.rejected },
            { value: "all", label: "All" },
          ]}
        />
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input className="field h-8 w-[200px] pl-7" placeholder="Search ideas" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select
            className="field h-8 w-auto"
            value={sort}
            onChange={(v) => v && setSort(v as any)}
            options={[
              { value: "votes", label: "Most votes" },
              { value: "score", label: "Highest score" },
              { value: "new", label: "Newest" },
            ]}
          />
        </div>
      </div>

      {list.length === 0 ? (
        <Empty title={view === "inbox" ? "Inbox zero" : "Nothing here"} action={editable && view === "inbox" && <Button onClick={addIdea}>Capture an idea</Button>}>
          {view === "inbox" ? "New ideas land here for review. Run a brainstorm to generate a batch." : "No ideas with this status."}
        </Empty>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule">
          {list.map(({ idea, votes: v, score }) => (
            <li key={idea.id} className="grid grid-cols-[52px_1fr_auto] items-start gap-4 py-3">
              <button
                type="button"
                onClick={() => m.vote(idea.id, ds.me.email)}
                disabled={!editable}
                className={cx("flex h-12 w-12 flex-col items-center justify-center rounded-[var(--radius)] border transition-colors", mine.has(idea.id) ? "border-ink bg-ink text-bg" : "border-rule-strong hover:border-ink-3")}
                aria-label={mine.has(idea.id) ? "Remove vote" : "Vote"}
              >
                <ChevronUp size={15} />
                <span className="num -mt-0.5 text-[12.5px] font-medium">{v}</span>
              </button>
              <button type="button" className="min-w-0 text-left" onClick={() => setOpen(idea.id)}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14.5px] font-medium hover:underline">{idea.title}</span>
                  {idea.status === "reviewing" && <Tag>Reviewing</Tag>}
                  {idea.status === "promoted" && <Tag color="var(--good)">Promoted</Tag>}
                </div>
                {idea.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{idea.description}</p>}
                <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] text-ink-3">
                  <span className="capitalize">{idea.source}</span>
                  {idea.category && <span>{idea.category}</span>}
                  {goalName(idea.goalId) && <span>→ {goalName(idea.goalId)}</span>}
                  {idea.submittedBy && <span>by {idea.submittedBy.split("@")[0]}</span>}
                  <span>{relTime(idea.createdAt)}</span>
                </div>
              </button>
              <div className="text-right">
                <Tip content={score?.missing.length ? `Not scored: ${score.missing.join(", ")}` : `Scored on “${card?.name}”`}>
                  <div className={cx("display text-[26px]", !score?.complete && "text-ink-3")}>{score && Object.keys(idea.scores).length ? num(score.total, 0) : "—"}</div>
                </Tip>
                <div className="eyebrow">score</div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {openId && ds.ideas.find((i) => i.id === openId) && <IdeaDialog idea={ds.ideas.find((i) => i.id === openId)!} onClose={() => setOpen(null)} />}
    </div>
  );
}

function IdeaDialog({ idea, onClose }: { idea: Idea; onClose: () => void }) {
  const ds = useDS();
  const m = useMutations();
  const drawer = useInitiativeDrawer();
  const editable = canEdit(ds);
  const [promoting, setPromoting] = useState(false);
  const card = ds.scorecards.find((s) => s.id === ds.settings.defaultScorecardId) ?? ds.scorecards.find((s) => s.isDefault) ?? ds.scorecards[0];
  const score = card ? scoreItem(card, idea.scores) : null;
  const up = (patch: Partial<Idea>) => m.update("ideas", idea.id, patch);
  const promoted = idea.promotedInitiativeId ? ds.initiatives.find((i) => i.id === idea.promotedInitiativeId) : null;

  return (
    <>
      <Dialog
        open={!promoting}
        onOpenChange={(o) => !o && onClose()}
        width={680}
        title={<span className="text-ink-3">Idea #{idea.id}</span>}
        footer={
          editable && (
            <div className="flex w-full items-center gap-2">
              <Button
                variant="danger"
                onClick={async () => {
                  if (confirmDelete("this idea")) {
                    onClose();
                    await m.remove("ideas", idea.id);
                  }
                }}
              >
                Delete
              </Button>
              <div className="flex-1" />
              {idea.status !== "parked" && idea.status !== "promoted" && (
                <Button onClick={() => up({ status: "parked" })}>Park</Button>
              )}
              {idea.status !== "rejected" && idea.status !== "promoted" && (
                <Button onClick={() => up({ status: "rejected" })}>Decline</Button>
              )}
              {promoted ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    onClose();
                    drawer.open(promoted.id);
                  }}
                >
                  Open initiative <ArrowUpRight size={14} />
                </Button>
              ) : (
                <Button variant="primary" onClick={() => setPromoting(true)}>
                  Promote to initiative
                </Button>
              )}
            </div>
          )
        }
      >
        <div className="space-y-4">
          <CommitInput value={idea.title} onCommit={(v) => v.trim() && up({ title: v.trim() })} className="field-bare -ml-1.5 h-auto font-serif text-[26px]" disabled={!editable} autoFocus={idea.title === "Untitled idea"} />
          <CommitInput multiline rows={3} value={idea.description} onCommit={(v) => up({ description: v || null })} placeholder="What problem does it solve? Who asked?" disabled={!editable} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Status">
              <Select value={idea.status} onChange={(v) => v && up({ status: v })} options={STATUSES} disabled={!editable} />
            </Field>
            <Field label="Source">
              <Select value={idea.source} onChange={(v) => v && up({ source: v })} options={SOURCES} disabled={!editable} />
            </Field>
            <Field label="Workstream">
              <Select value={idea.workstreamId} onChange={(v) => up({ workstreamId: v })} options={ds.workstreams.map((w) => ({ value: w.id, label: w.name }))} placeholder="—" disabled={!editable} />
            </Field>
            <Field label="Category">
              <CommitInput value={idea.category} onCommit={(v) => up({ category: v || null })} disabled={!editable} />
            </Field>
          </div>
          <Field label="Would support goal">
            <Select value={idea.goalId} onChange={(v) => up({ goalId: v })} options={ds.goals.map((g) => ({ value: g.id, label: g.title }))} placeholder="Not sure yet" disabled={!editable} />
          </Field>
          {card && (
            <div className="border-t border-rule pt-4">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="eyebrow">Score · {card.name}</span>
                <span className="num text-[13px]">{Object.keys(idea.scores).length ? num(score?.total, 1) : "not scored"}</span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {card.criteria.map((c) => (
                  <Field key={c.key} label={`${c.label}${c.direction === "cost" ? " (lower is better)" : ""}`}>
                    {c.max <= 10 && Number.isInteger(c.max) ? (
                      <div className="flex gap-0.5">
                        {Array.from({ length: c.max + 1 }, (_, n) => (
                          <button
                            key={n}
                            type="button"
                            disabled={!editable}
                            onClick={() => up({ scores: { ...idea.scores, [c.key]: n } })}
                            className={cx("num h-7 flex-1 rounded-[3px] border text-[12px]", idea.scores[c.key] === n ? "border-ink bg-ink text-bg" : "border-rule text-ink-2 hover:border-ink-3")}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <CommitInput type="number" value={idea.scores[c.key] ?? ""} onCommit={(v) => up({ scores: { ...idea.scores, [c.key]: Number(v) || 0 } })} disabled={!editable} />
                    )}
                  </Field>
                ))}
              </div>
            </div>
          )}
        </div>
      </Dialog>
      {promoting && (
        <PromoteDialog
          idea={idea}
          onDone={async (initiativeId) => {
            if (initiativeId) await up({ status: "promoted", promotedInitiativeId: initiativeId });
            setPromoting(false);
            if (initiativeId) onClose();
          }}
        />
      )}
    </>
  );
}

function PromoteDialog({ idea, onDone }: { idea: Idea; onDone: (initiativeId: number | null) => void }) {
  const createdRef = useRef<number | null>(null);
  return (
    <NewInitiativeDialog
      open
      onCreated={(id) => (createdRef.current = id)}
      onOpenChange={(o) => {
        if (!o) onDone(createdRef.current);
      }}
      defaults={{ title: idea.title, summary: idea.description, workstreamId: idea.workstreamId, goalId: idea.goalId, scores: idea.scores, status: "proposed" }}
    />
  );
}
