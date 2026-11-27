import { useState } from "react";
import { useNavigate } from "react-router";
import { Command } from "cmdk";
import * as RDialog from "@radix-ui/react-dialog";
import { useDS } from "@/lib/data";
import { useHotkey, useInitiativeDrawer } from "@/lib/hooks";
import { NAV } from "./nav";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const ds = useDS();
  const nav = useNavigate();
  const drawer = useInitiativeDrawer();
  useHotkey("mod+k", () => setOpen((o) => !o));

  const go = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <RDialog.Portal>
        <RDialog.Overlay className="anim-fade fixed inset-0 z-40 bg-[color-mix(in_oklab,var(--ink)_25%,transparent)]" />
        <RDialog.Content
          aria-describedby={undefined}
          className="anim-pop fixed left-1/2 top-[14vh] z-50 w-[calc(100vw-32px)] max-w-[580px] -translate-x-1/2 overflow-hidden rounded-[var(--radius-md)] border border-rule-strong bg-bg shadow-[0_30px_70px_-20px_rgba(0,0,0,0.4)]"
        >
          <RDialog.Title className="sr-only">Command palette</RDialog.Title>
          <Command label="Search" className="flex flex-col">
            <Command.Input autoFocus placeholder="Jump to a page, initiative, goal or idea…" className="h-12 border-b border-rule bg-transparent px-4 text-[14px] outline-none placeholder:text-ink-3" />
            <Command.List className="max-h-[50vh] overflow-auto p-1.5 [&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2">
              <Command.Empty className="px-3 py-6 text-center text-ink-3">Nothing matches.</Command.Empty>
              <Command.Group heading="Pages">
                {NAV.flatMap((g) => g.items).map((n) => (
                  <Item key={n.to} onSelect={() => go(() => nav(n.to))} value={`page ${n.label}`}>
                    <n.icon size={14} className="text-ink-3" /> {n.label}
                  </Item>
                ))}
              </Command.Group>
              <Command.Group heading="Initiatives">
                {ds.initiatives.map((i) => (
                  <Item key={i.id} value={`initiative ${i.title} ${i.owner ?? ""} ${i.id}`} onSelect={() => go(() => drawer.open(i.id))}>
                    <span className="num w-8 text-[11px] text-ink-3">#{i.id}</span> {i.title}
                  </Item>
                ))}
              </Command.Group>
              <Command.Group heading="Goals">
                {ds.goals.map((g) => (
                  <Item key={g.id} value={`goal ${g.title}`} onSelect={() => go(() => nav(`/goals#goal-${g.id}`))}>
                    {g.title}
                  </Item>
                ))}
              </Command.Group>
              <Command.Group heading="Ideas">
                {ds.ideas.map((i) => (
                  <Item key={i.id} value={`idea ${i.title}`} onSelect={() => go(() => nav(`/ideas?idea=${i.id}`))}>
                    {i.title}
                  </Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

function Item({ children, onSelect, value }: { children: React.ReactNode; onSelect: () => void; value: string }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className="flex h-8 cursor-default items-center gap-2 rounded-[3px] px-2 text-[13px] data-[selected=true]:bg-surface-2">
      {children}
    </Command.Item>
  );
}
