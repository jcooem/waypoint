import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import * as RDialog from "@radix-ui/react-dialog";
import * as RPopover from "@radix-ui/react-popover";
import * as RMenu from "@radix-ui/react-dropdown-menu";
import * as RTooltip from "@radix-ui/react-tooltip";
import { X } from "lucide-react";
import type { Health } from "@shared/types";
import { HEALTH_LABEL } from "@shared/health";
import { initials } from "@/lib/format";

export function cx(...c: (string | false | null | undefined | 0)[]) {
  return c.filter(Boolean).join(" ");
}

/* ───────── Buttons ───────── */
type BtnVariant = "primary" | "default" | "ghost" | "danger" | "quiet";
const btnBase =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius)] text-[13px] font-medium transition-colors disabled:opacity-45 disabled:pointer-events-none select-none";
const btnVariants: Record<BtnVariant, string> = {
  primary: "bg-ink text-bg hover:bg-ink/85 border border-ink",
  default: "bg-surface border border-rule-strong hover:border-ink-3 hover:bg-surface-2",
  ghost: "hover:bg-surface-2 border border-transparent",
  quiet: "text-ink-2 hover:text-ink hover:bg-surface-2 border border-transparent",
  danger: "text-bad border border-transparent hover:bg-bad-soft",
};
const btnSizes = { sm: "h-7 px-2.5", md: "h-8 px-3", icon: "h-7 w-7", iconSm: "h-6 w-6" };

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: keyof typeof btnSizes }
>(function Button({ variant = "default", size = "md", className, ...rest }, ref) {
  return <button ref={ref} type="button" className={cx(btnBase, btnVariants[variant], btnSizes[size], className)} {...rest} />;
});

/* ───────── Form bits ───────── */
export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-[11.5px] font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] text-ink-3">{hint}</span>}
    </label>
  );
}

/** Text input that commits on blur / Enter, so typing doesn't spam the API. */
export function CommitInput({
  value,
  onCommit,
  className = "field",
  type = "text",
  placeholder,
  multiline,
  rows,
  disabled,
  autoFocus,
  ...rest
}: {
  value: string | number | null | undefined;
  onCommit: (v: string) => void;
  className?: string;
  type?: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  min?: number;
  max?: number;
  step?: number | string;
  list?: string;
  "aria-label"?: string;
}) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  const commit = () => {
    if (String(v) !== String(value ?? "")) onCommit(String(v));
  };
  if (multiline) {
    return (
      <textarea
        className={className}
        value={v}
        rows={rows ?? 3}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        aria-label={rest["aria-label"]}
      />
    );
  }
  return (
    <input
      className={className}
      type={type}
      value={v}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setV(value ?? "");
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
      {...rest}
    />
  );
}

export function Select<T extends string | number>({
  value,
  onChange,
  options,
  className = "field",
  placeholder,
  disabled,
  ...rest
}: {
  value: T | null | undefined;
  onChange: (v: T | null) => void;
  options: { value: T; label: string }[];
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const isNum = typeof options[0]?.value === "number";
  return (
    <select
      className={className}
      value={value ?? ""}
      disabled={disabled}
      aria-label={rest["aria-label"]}
      onChange={(e) => {
        const raw = e.target.value;
        onChange(raw === "" ? null : ((isNum ? Number(raw) : raw) as T));
      }}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={String(o.value)} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  size?: "sm" | "md";
}) {
  return (
    <div className="inline-flex rounded-[var(--radius)] border border-rule-strong bg-surface p-[2px]" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-[3px] px-2.5 font-medium transition-colors",
            size === "sm" ? "h-6 text-[12px]" : "h-[26px] text-[12.5px]",
            value === o.value ? "bg-ink text-bg" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="relative inline-flex cursor-pointer select-none items-center gap-2 text-[12.5px] text-ink-2">
      <span
        className={cx("relative inline-block h-[16px] w-[28px] rounded-full border transition-colors", checked ? "border-ink bg-ink" : "border-rule-strong bg-surface-2")}
      >
        <span className={cx("absolute top-[1px] h-[12px] w-[12px] rounded-full transition-all", checked ? "left-[13px] bg-bg" : "left-[1px] bg-ink-3")} />
      </span>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/* ───────── Status ───────── */
export const HEALTH_COLOR: Record<Health, string> = { on_track: "var(--good)", at_risk: "var(--warn)", off_track: "var(--bad)" };
export const HEALTH_SOFT: Record<Health, string> = { on_track: "var(--good-soft)", at_risk: "var(--warn-soft)", off_track: "var(--bad-soft)" };

/** Square marker, not a dot — reads as an instrument, not a traffic light. */
export function HealthMark({ health, size = 8 }: { health: Health | null | undefined; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: 1.5,
        background: health ? HEALTH_COLOR[health] : "transparent",
        border: health ? "none" : "1px solid var(--rule-strong)",
      }}
    />
  );
}

export function HealthLabel({ health, reason, compact }: { health: Health | null | undefined; reason?: string; compact?: boolean }) {
  const label = health ? HEALTH_LABEL[health] : "No signal";
  const el = (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap", !health && "text-ink-3")}>
      <HealthMark health={health} />
      {!compact && <span className="text-[12.5px]">{label}</span>}
    </span>
  );
  return reason ? <Tip content={`${label}: ${reason}`}>{el}</Tip> : el;
}

export function Meter({ value, max = 100, tone, className, height = 4, marker }: { value: number; max?: number; tone?: Health | "ink" | "accent"; className?: string; height?: number; marker?: number | null }) {
  const p = Math.max(0, Math.min(1, value / max));
  const color = tone === "accent" ? "var(--accent)" : tone && tone !== "ink" ? HEALTH_COLOR[tone] : "var(--ink)";
  return (
    <div className={cx("relative w-full overflow-visible rounded-[1px] bg-surface-3", className)} style={{ height }}>
      <div className="absolute inset-y-0 left-0 rounded-[1px]" style={{ width: `${p * 100}%`, background: color }} />
      {marker != null && (
        <div className="absolute -top-[3px] w-[1.5px] bg-ink-2" style={{ left: `${Math.max(0, Math.min(100, (marker / max) * 100))}%`, height: height + 6 }} title="Expected by today" />
      )}
    </div>
  );
}

export function Tag({ children, color, className, onRemove }: { children: ReactNode; color?: string; className?: string; onRemove?: () => void }) {
  return (
    <span className={cx("inline-flex h-[20px] items-center gap-1 whitespace-nowrap rounded-[3px] border border-rule px-1.5 text-[11.5px] text-ink-2", className)}>
      {color && <span className="h-[7px] w-[7px] rounded-[1px]" style={{ background: color }} />}
      {children}
      {onRemove && (
        <button type="button" onClick={onRemove} className="-mr-0.5 text-ink-3 hover:text-ink" aria-label="Remove">
          <X size={11} />
        </button>
      )}
    </span>
  );
}

export function StatusText({ status }: { status: string }) {
  const map: Record<string, string> = {
    proposed: "text-ink-3",
    planned: "text-ink-2",
    in_progress: "text-ink",
    on_hold: "text-warn",
    done: "text-good",
    cancelled: "text-ink-3 line-through",
  };
  const label: Record<string, string> = { proposed: "Proposed", planned: "Planned", in_progress: "In progress", on_hold: "On hold", done: "Done", cancelled: "Cancelled" };
  return <span className={cx("text-[12.5px]", map[status])}>{label[status] ?? status}</span>;
}

export function Strength({ value, max = 3 }: { value: number; max?: number }) {
  const labels = ["", "Supporting", "Significant", "Primary"];
  return (
    <Tip content={`${labels[value] ?? value} contribution`}>
      <span className="inline-flex gap-[2px]" aria-label={`${labels[value]} contribution`}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className="h-[9px] w-[4px] rounded-[1px]" style={{ background: i < value ? "var(--ink)" : "var(--surface-3)" }} />
        ))}
      </span>
    </Tip>
  );
}

export function Avatar({ name, size = 22 }: { name: string | null | undefined; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full border border-rule-strong bg-surface-2 font-medium text-ink-2"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      title={name ?? undefined}
    >
      {initials(name)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="num inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] border border-rule-strong px-1 text-[10.5px] text-ink-3">{children}</kbd>;
}

/* ───────── Layout ───────── */
export function PageHeader({ title, sub, actions, eyebrow }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-rule pb-4">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
        <h1 className="display text-[34px] md:text-[40px]">{title}</h1>
        {sub && <p className="mt-1.5 max-w-[68ch] text-[13.5px] text-ink-2">{sub}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("break-avoid", className)}>
      <div className="mb-3 flex items-baseline justify-between gap-3 border-b border-rule pb-1.5">
        <h2 className="eyebrow">{title}</h2>
        {aside && <div className="text-[12px] text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 border border-dashed border-rule-strong px-5 py-6">
      <div className="text-[14px] font-medium">{title}</div>
      {children && <div className="max-w-[60ch] text-[13px] text-ink-2">{children}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/* ───────── Overlays ───────── */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 520,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="anim-fade fixed inset-0 z-40 bg-[color-mix(in_oklab,var(--ink)_28%,transparent)]" />
        <RDialog.Content
          className="anim-pop fixed left-1/2 top-[10vh] z-50 max-h-[80vh] w-[calc(100vw-32px)] -translate-x-1/2 overflow-auto rounded-[var(--radius-md)] border border-rule-strong bg-bg shadow-[0_24px_60px_-20px_rgba(0,0,0,0.35)]"
          style={{ maxWidth: width }}
        >
          <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
            <div>
              <RDialog.Title className="text-[16px] font-semibold">{title}</RDialog.Title>
              {description ? (
                <RDialog.Description className="mt-0.5 text-[12.5px] text-ink-2">{description}</RDialog.Description>
              ) : (
                <RDialog.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</RDialog.Description>
              )}
            </div>
            <RDialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close">
                <X size={15} />
              </Button>
            </RDialog.Close>
          </div>
          <div className="px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-rule px-5 py-3">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Drawer({ open, onOpenChange, children, width = 680, label }: { open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode; width?: number; label: string }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="anim-fade fixed inset-0 z-40 bg-[color-mix(in_oklab,var(--ink)_18%,transparent)]" />
        <RDialog.Content
          className="anim-drawer fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-rule-strong bg-bg shadow-[-24px_0_60px_-30px_rgba(0,0,0,0.35)]"
          style={{ maxWidth: width }}
          aria-describedby={undefined}
        >
          <RDialog.Title className="sr-only">{label}</RDialog.Title>
          {children}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export const DrawerClose = RDialog.Close;

export function Popover({ trigger, children, align = "start", width = 280 }: { trigger: ReactNode; children: ReactNode; align?: "start" | "center" | "end"; width?: number }) {
  return (
    <RPopover.Root>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          align={align}
          sideOffset={6}
          className="anim-pop z-50 rounded-[var(--radius-md)] border border-rule-strong bg-bg p-3 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.3)]"
          style={{ width }}
        >
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

export function Menu({ trigger, items, align = "end" }: { trigger: ReactNode; items: ({ label: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean } | "sep")[]; align?: "start" | "end" }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content align={align} sideOffset={4} className="anim-pop z-50 min-w-[180px] rounded-[var(--radius-md)] border border-rule-strong bg-bg p-1 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.3)]">
          {items.map((it, i) =>
            it === "sep" ? (
              <RMenu.Separator key={i} className="my-1 h-px bg-rule" />
            ) : (
              <RMenu.Item
                key={i}
                disabled={it.disabled}
                onSelect={it.onSelect}
                className={cx(
                  "flex h-7 cursor-default items-center rounded-[3px] px-2 text-[13px] outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-2",
                  it.danger && "text-bad",
                )}
              >
                {it.label}
              </RMenu.Item>
            ),
          )}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

export function Tip({ content, children, side = "top" }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  if (!content) return <>{children}</>;
  return (
    <RTooltip.Root delayDuration={250}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={5} className="anim-fade z-[60] max-w-[300px] rounded-[3px] bg-ink px-2 py-1.5 text-[12px] leading-snug text-bg">
          {content}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export const TooltipProvider = RTooltip.Provider;

/* ───────── Tabs (simple, URL-free) ───────── */
export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="flex gap-5 overflow-x-auto border-b border-rule" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            "-mb-px flex h-9 items-center gap-1.5 whitespace-nowrap border-b-[1.5px] text-[13px] font-medium transition-colors",
            value === t.value ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink",
          )}
        >
          {t.label}
          {t.count != null && <span className="num text-[11px] text-ink-3">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ───────── Sparkline ───────── */
export function Sparkline({ values, width = 80, height = 22, tone = "var(--ink-2)" }: { values: number[]; width?: number; height?: number; tone?: string }) {
  if (values.length < 2) return <span className="inline-block" style={{ width, height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / span) * (height - 6)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} className="overflow-visible" aria-hidden>
      <path d={d} fill="none" stroke={tone} strokeWidth={1.25} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2} fill={tone} />
    </svg>
  );
}

/** Confirm with a native dialog; fine for destructive one-offs. */
export function confirmDelete(what: string) {
  return window.confirm(`Delete ${what}? This can't be undone.`);
}

/** Simple click-outside hook for inline editors. */
export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, [onOutside]);
  return ref;
}
