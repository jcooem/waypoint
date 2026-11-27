import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, LayoutGrid, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import type { BrainstormNote } from "@shared/types";
import { useDS, useMutations, canEdit } from "@/lib/data";
import { useLocalState } from "@/lib/hooks";
import { Button, CommitInput, Empty, Menu, PageHeader, Select, Toggle, Tip, confirmDelete, cx } from "@/components/ui";

const COLORS = ["paper", "amber", "rose", "sage", "sky"] as const;
const CANVAS_W = 2400;
const CANVAS_H = 1500;
const NOTE_W = 184;

export function BrainstormPage() {
  const ds = useDS();
  const m = useMutations();
  const editable = canEdit(ds);
  const [sessionId, setSessionId] = useLocalState<number | null>("bs.session", null);
  const session = ds.brainstormSessions.find((s) => s.id === sessionId) ?? ds.brainstormSessions[ds.brainstormSessions.length - 1];
  const [color, setColor] = useLocalState<string>("bs.color", "amber");
  const [hideVotes, setHideVotes] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);

  const notes = useMemo(() => (session ? ds.brainstormNotes.filter((n) => n.sessionId === session.id) : []), [ds.brainstormNotes, session]);
  const clusters = useMemo(() => {
    const map = new Map<string, { name: string; notes: BrainstormNote[]; votes: number }>();
    notes.forEach((n) => {
      const k = n.cluster?.trim() || "Unsorted";
      if (!map.has(k)) map.set(k, { name: k, notes: [], votes: 0 });
      const c = map.get(k)!;
      c.notes.push(n);
      c.votes += n.votes;
    });
    return [...map.values()].sort((a, b) => b.votes - a.votes);
  }, [notes]);

  const newSession = async () => {
    const row = await m.create("brainstormSessions", { title: "New session", prompt: "What should we do about…?" });
    if (row) setSessionId(row.id);
  };

  const addNote = async (x?: number, y?: number) => {
    if (!session) return;
    const el = canvas.current;
    const px = x ?? (el ? el.scrollLeft + el.clientWidth / 2 - NOTE_W / 2 + (Math.random() * 60 - 30) : 80);
    const py = y ?? (el ? el.scrollTop + el.clientHeight / 2 - 50 + (Math.random() * 60 - 30) : 80);
    await m.create("brainstormNotes", { sessionId: session.id, text: "…", color, x: Math.max(8, px), y: Math.max(8, py) });
  };

  const arrange = async () => {
    const ops: { entity: "brainstormNotes"; id: number; patch: Record<string, unknown> }[] = [];
    clusters.forEach((c, ci) => {
      c.notes
        .sort((a, b) => b.votes - a.votes)
        .forEach((n, ni) => {
          ops.push({ entity: "brainstormNotes", id: n.id, patch: { x: 40 + ci * (NOTE_W + 56), y: 70 + ni * 118 } });
        });
    });
    await m.batch(ops);
  };

  const toIdea = async (n: BrainstormNote) => {
    const idea = await m.create("ideas", { title: n.text.slice(0, 280), description: session ? `From brainstorm “${session.title}”${n.cluster ? `, cluster “${n.cluster}”` : ""}.` : null, source: "team", category: n.cluster ?? null, status: "new" });
    if (idea) {
      await m.update("brainstormNotes", n.id, { ideaId: idea.id });
      toast.success("Added to the Ideas inbox");
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-6 md:px-8">
        <PageHeader
          eyebrow="Decide"
          title="Brainstorm"
          sub="Get everything on the wall, group it, dot-vote, then send the strongest notes to the Ideas inbox."
          actions={
            <>
              {ds.brainstormSessions.length > 0 && (
                <Select className="field w-auto max-w-[260px]" value={session?.id ?? null} onChange={setSessionId} options={ds.brainstormSessions.map((s) => ({ value: s.id, label: s.title }))} aria-label="Session" />
              )}
              {editable && (
                <Button onClick={newSession}>
                  <Plus size={14} /> New session
                </Button>
              )}
            </>
          }
        />
      </div>

      {!session ? (
        <div className="px-5 md:px-8">
          <Empty title="No brainstorm sessions" action={editable && <Button variant="primary" onClick={newSession}>Start a session</Button>}>
            A session is a shared wall of sticky notes around one question, like “What would most reduce risk in infrastructure next year?”
          </Empty>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="flex min-h-[480px] min-w-0 flex-1 flex-col border-t border-rule lg:border-r">
            <div className="flex flex-wrap items-center gap-2 border-b border-rule px-4 py-2">
              {editable && (
                <>
                  <Button size="sm" variant="primary" onClick={() => addNote()}>
                    <Plus size={13} /> Note
                  </Button>
                  <div className="flex gap-1" role="radiogroup" aria-label="Note colour">
                    {COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={color === c}
                        aria-label={c}
                        onClick={() => setColor(c)}
                        className={cx(`note-${c} h-6 w-6 rounded-[3px] border`, color === c ? "border-ink" : "border-rule-strong")}
                      />
                    ))}
                  </div>
                  <Button size="sm" onClick={arrange}>
                    <LayoutGrid size={13} /> Arrange by cluster
                  </Button>
                </>
              )}
              <div className="ml-auto">
                <Toggle checked={hideVotes} onChange={setHideVotes} label="Hide votes while voting" />
              </div>
            </div>
            <div ref={canvas} className="relative min-h-0 flex-1 overflow-auto">
              <div
                className="relative"
                style={{
                  width: CANVAS_W,
                  height: CANVAS_H,
                  backgroundImage: "radial-gradient(color-mix(in oklab, var(--ink) 14%, transparent) 1px, transparent 1.2px)",
                  backgroundSize: "22px 22px",
                }}
                onDoubleClick={(e) => {
                  if (!editable || e.target !== e.currentTarget) return;
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  addNote(e.clientX - r.left - NOTE_W / 2, e.clientY - r.top - 30);
                }}
              >
                {notes.length === 0 && (
                  <div className="pointer-events-none absolute left-10 top-10 max-w-[360px] text-[13.5px] text-ink-3">
                    <div className="display mb-1 text-[28px] text-ink-2">{session.prompt}</div>
                    Double-click anywhere to add a note.
                  </div>
                )}
                {notes.map((n) => (
                  <Note key={n.id} note={n} editable={editable} hideVotes={hideVotes} onToIdea={() => toIdea(n)} clusters={clusters.map((c) => c.name).filter((c) => c !== "Unsorted")} />
                ))}
              </div>
            </div>
          </div>

          <aside className="w-full shrink-0 overflow-y-auto border-t border-rule px-5 py-5 lg:w-[320px]">
            <CommitInput value={session.title} onCommit={(v) => v.trim() && m.update("brainstormSessions", session.id, { title: v.trim() })} className="field-bare -ml-1.5 h-auto font-serif text-[22px]" disabled={!editable} />
            <div className="eyebrow mb-1 mt-3">The question</div>
            <CommitInput multiline rows={3} value={session.prompt} onCommit={(v) => m.update("brainstormSessions", session.id, { prompt: v || null })} disabled={!editable} />

            <div className="eyebrow mb-2 mt-6">Clusters</div>
            {clusters.length === 0 && <div className="text-[13px] text-ink-3">Label notes to group them.</div>}
            <ul className="space-y-1">
              {clusters.map((c) => (
                <li key={c.name} className="flex items-baseline justify-between text-[13px]">
                  <span className={cx(c.name === "Unsorted" && "text-ink-3")}>{c.name}</span>
                  <span className="num text-[11.5px] text-ink-3">
                    {c.notes.length} notes{hideVotes ? "" : ` · ${c.votes} votes`}
                  </span>
                </li>
              ))}
            </ul>

            <div className="eyebrow mb-2 mt-6">Strongest notes</div>
            <ol className="space-y-2">
              {[...notes]
                .sort((a, b) => b.votes - a.votes)
                .slice(0, 8)
                .map((n) => (
                  <li key={n.id} className="grid grid-cols-[24px_1fr_auto] items-start gap-2 text-[13px]">
                    <span className="num text-[12px] text-ink-3">{hideVotes ? "·" : n.votes}</span>
                    <span>{n.text}</span>
                    {n.ideaId ? (
                      <Tip content="Already in Ideas">
                        <span className="text-[11px] text-good">idea</span>
                      </Tip>
                    ) : (
                      editable && (
                        <Button size="iconSm" variant="quiet" onClick={() => toIdea(n)} aria-label="Send to Ideas">
                          <ArrowUpRight size={13} />
                        </Button>
                      )
                    )}
                  </li>
                ))}
            </ol>
            {editable && (
              <Button
                variant="danger"
                size="sm"
                className="mt-8"
                onClick={async () => {
                  if (confirmDelete(`the session “${session.title}” and its notes`)) {
                    await m.remove("brainstormSessions", session.id);
                    setSessionId(null);
                  }
                }}
              >
                Delete session
              </Button>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function Note({ note, editable, hideVotes, onToIdea, clusters }: { note: BrainstormNote; editable: boolean; hideVotes: boolean; onToIdea: () => void; clusters: string[] }) {
  const m = useMutations();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState(note.text === "…");
  const start = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => setPos(null), [note.x, note.y]);

  const onDown = (e: React.PointerEvent) => {
    if (!editable || editing || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button,input,textarea,select")) return;
    e.preventDefault();
    start.current = { px: e.clientX, py: e.clientY, x: note.x, y: note.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    setPos({ x: Math.max(0, Math.min(CANVAS_W - NOTE_W, start.current.x + e.clientX - start.current.px)), y: Math.max(0, Math.min(CANVAS_H - 60, start.current.y + e.clientY - start.current.py)) });
  };
  const onUp = () => {
    if (start.current && pos) m.update("brainstormNotes", note.id, { x: Math.round(pos.x), y: Math.round(pos.y) });
    start.current = null;
  };

  const x = pos?.x ?? note.x;
  const y = pos?.y ?? note.y;

  return (
    <div
      className={cx(`note-${note.color} group absolute flex flex-col rounded-[2px] border border-[color-mix(in_oklab,var(--ink)_12%,transparent)] shadow-[0_1px_0_rgba(0,0,0,0.04),0_6px_14px_-8px_rgba(0,0,0,0.25)]`, editable && !editing && "cursor-grab active:cursor-grabbing", pos && "z-10 rotate-[0.8deg]")}
      style={{ left: x, top: y, width: NOTE_W, minHeight: 96 }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={() => editable && setEditing(true)}
    >
      <div className="flex-1 px-3 pt-2.5">
        {editing ? (
          <textarea
            autoFocus
            className="w-full resize-none bg-transparent text-[13.5px] leading-snug outline-none"
            rows={3}
            defaultValue={note.text === "…" ? "" : note.text}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              setEditing(false);
              const v = e.target.value.trim();
              if (!v) {
                if (note.text === "…") m.remove("brainstormNotes", note.id);
              } else if (v !== note.text) m.update("brainstormNotes", note.id, { text: v });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) (e.target as HTMLTextAreaElement).blur();
            }}
          />
        ) : (
          <p className="whitespace-pre-wrap text-[13.5px] leading-snug">{note.text}</p>
        )}
      </div>
      <div className="flex items-center gap-1 px-2 pb-1.5 pt-1">
        <input
          className="min-w-0 flex-1 bg-transparent text-[11px] uppercase tracking-wide text-ink-3 outline-none placeholder:text-ink-3/60"
          placeholder="cluster"
          defaultValue={note.cluster ?? ""}
          list={`clusters-${note.id}`}
          disabled={!editable}
          onBlur={(e) => e.target.value !== (note.cluster ?? "") && m.update("brainstormNotes", note.id, { cluster: e.target.value.trim() || null })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <datalist id={`clusters-${note.id}`}>
          {clusters.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <button
          type="button"
          disabled={!editable}
          className="flex h-5 items-center gap-[2px] rounded-[2px] px-1 hover:bg-[color-mix(in_oklab,var(--ink)_8%,transparent)]"
          onClick={() => m.update("brainstormNotes", note.id, { votes: note.votes + 1 })}
          onContextMenu={(e) => {
            e.preventDefault();
            if (note.votes > 0) m.update("brainstormNotes", note.id, { votes: note.votes - 1 });
          }}
          title="Click to vote · right-click to remove a vote"
        >
          {hideVotes ? (
            <span className="text-[11px] text-ink-3">+1</span>
          ) : note.votes ? (
            <>
              {Array.from({ length: Math.min(note.votes, 6) }, (_, i) => (
                <span key={i} className="h-[7px] w-[7px] rounded-full bg-accent" />
              ))}
              {note.votes > 6 && <span className="num text-[10px] text-ink-2">+{note.votes - 6}</span>}
            </>
          ) : (
            <span className="text-[11px] text-ink-3">+1</span>
          )}
        </button>
        {editable && (
          <Menu
            trigger={
              <button type="button" className="rounded-[2px] p-0.5 text-ink-3 opacity-0 hover:text-ink group-hover:opacity-100" aria-label="Note actions">
                <MoreHorizontal size={13} />
              </button>
            }
            items={[
              { label: "Edit text", onSelect: () => setEditing(true) },
              ...COLORS.filter((c) => c !== note.color).map((c) => ({ label: `Colour: ${c}`, onSelect: () => m.update("brainstormNotes", note.id, { color: c }) })),
              { label: note.ideaId ? "Already in Ideas" : "Send to Ideas inbox", onSelect: onToIdea, disabled: !!note.ideaId },
              "sep" as const,
              { label: "Delete note", danger: true, onSelect: () => m.remove("brainstormNotes", note.id) },
            ]}
          />
        )}
      </div>
    </div>
  );
}
