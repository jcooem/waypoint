import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { fmtDate, periodOptions, type Period } from "@shared/dates";
import { useDS, useToday } from "@/lib/data";
import { Button, Popover, cx } from "./ui";

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const ds = useDS();
  const today = useToday();
  const opts = periodOptions(today, ds.settings.fiscalYearStartMonth);
  const [start, setStart] = useState(value.start);
  const [end, setEnd] = useState(value.end);

  const Item = ({ p }: { p: Period }) => (
    <button
      type="button"
      onClick={() => onChange(p)}
      className={cx(
        "h-7 rounded-[3px] px-2 text-left text-[12.5px]",
        p.key === value.key ? "bg-ink text-bg" : "hover:bg-surface-2",
        p.start <= today && today <= p.end && p.key !== value.key && "font-semibold",
      )}
    >
      {p.label}
    </button>
  );

  return (
    <Popover
      width={340}
      align="end"
      trigger={
        <Button variant="default" className="min-w-[150px] justify-between">
          <span className="flex items-baseline gap-2">
            <span className="text-ink-3">Period</span>
            <span>{value.label}</span>
          </span>
          <ChevronDown size={14} className="text-ink-3" />
        </Button>
      }
    >
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-x-3 gap-y-0.5">
        <div className="eyebrow col-span-1 mb-1">Quarter</div>
        <div className="eyebrow col-span-1 mb-1">Half</div>
        <div className="eyebrow col-span-1 mb-1">Year</div>
        <div className="flex flex-col gap-0.5">
          {opts.quarters.map((p) => (
            <Item key={p.key} p={p} />
          ))}
        </div>
        <div className="flex flex-col gap-0.5">
          {opts.halves.map((p) => (
            <Item key={p.key} p={p} />
          ))}
        </div>
        <div className="flex flex-col gap-0.5">
          {opts.years.map((p) => (
            <Item key={p.key} p={p} />
          ))}
        </div>
      </div>
      <div className="mt-3 border-t border-rule pt-3">
        <div className="eyebrow mb-1.5">Custom range</div>
        {/* Two date fields don't fit beside a button in 340px, so the button gets its own row. */}
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-[11.5px] text-ink-3">
            From
            <input type="date" className="field h-7 min-w-0 text-[12px] text-ink" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="grid gap-1 text-[11.5px] text-ink-3">
            To
            <input type="date" className="field h-7 min-w-0 text-[12px] text-ink" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <div className="mt-2.5 flex items-center justify-end gap-3">
          {start && end && end < start && <span className="text-[11.5px] text-bad">End is before start</span>}
          <Button
            size="sm"
            variant="primary"
            disabled={!start || !end || end < start}
            onClick={() => onChange({ key: `c:${start}_${end}`, label: `${fmtDate(start)} – ${fmtDate(end)}`, start, end })}
          >
            Apply
          </Button>
        </div>
      </div>
    </Popover>
  );
}
