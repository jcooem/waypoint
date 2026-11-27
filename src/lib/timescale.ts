import { addDays, addMonths, fromDay, startOfMonth, startOfWeek, toDay, type ISODate } from "@shared/dates";

export type Zoom = "week" | "month" | "quarter" | "year";

export const PX_PER_DAY: Record<Zoom, number> = { week: 28, month: 7.5, quarter: 2.6, year: 1.05 };

const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface Tick {
  x: number;
  w: number;
  label: string;
  strong?: boolean;
  weekend?: boolean;
}

export interface Scale {
  start: ISODate;
  end: ISODate;
  ppd: number;
  width: number;
  x: (iso: ISODate) => number;
  /** x of the day after `iso` (bar right edge for an inclusive end date) */
  xEnd: (iso: ISODate) => number;
  dayAt: (x: number) => ISODate;
  top: Tick[];
  bottom: Tick[];
}

export function buildScale(rangeStart: ISODate, rangeEnd: ISODate, zoom: Zoom, fyStartMonth = 1): Scale {
  // Snap the range outward to whole months (or weeks at week zoom).
  const start = zoom === "week" ? startOfWeek(rangeStart) : zoom === "year" || zoom === "quarter" ? addMonths(startOfMonth(rangeStart), -((Number(rangeStart.slice(5, 7)) - fyStartMonth + 12) % 3)) : startOfMonth(rangeStart);
  const end = addDays(addMonths(startOfMonth(rangeEnd), 1), -1);
  const ppd = PX_PER_DAY[zoom];
  const d0 = toDay(start);
  const days = toDay(end) - d0 + 1;
  const width = Math.ceil(days * ppd);
  const x = (iso: ISODate) => (toDay(iso) - d0) * ppd;
  const xEnd = (iso: ISODate) => (toDay(iso) - d0 + 1) * ppd;
  const dayAt = (px: number) => fromDay(d0 + Math.floor(px / ppd));

  const months: Tick[] = [];
  for (let m = start; m <= end; m = addMonths(m, 1)) {
    const next = addMonths(m, 1);
    const mm = Number(m.slice(5, 7));
    months.push({ x: x(m), w: x(next) - x(m), label: zoom === "week" || zoom === "month" ? `${M[mm - 1]} ${m.slice(0, 4)}` : M[mm - 1], strong: mm === fyStartMonth });
  }

  let top: Tick[] = [];
  let bottom: Tick[] = [];
  if (zoom === "week") {
    top = months;
    for (let d = d0; d < d0 + days; d++) {
      const iso = fromDay(d);
      const dow = (d + 4) % 7;
      bottom.push({ x: (d - d0) * ppd, w: ppd, label: String(Number(iso.slice(8))), weekend: dow === 0 || dow === 6, strong: dow === 1 });
    }
  } else if (zoom === "month") {
    top = months;
    for (let w = startOfWeek(start); w <= end; w = addDays(w, 7)) {
      const xx = Math.max(0, x(w));
      bottom.push({ x: xx, w: Math.min(width, x(addDays(w, 7))) - xx, label: String(Number(w.slice(8))) });
    }
  } else if (zoom === "quarter") {
    bottom = months;
    for (let m = start; m <= end; m = addMonths(m, 3)) {
      const mm = Number(m.slice(5, 7));
      const q = Math.floor(((mm - fyStartMonth + 12) % 12) / 3) + 1;
      top.push({ x: x(m), w: x(addMonths(m, 3)) - x(m), label: `Q${q} ${fyLabel(m, fyStartMonth)}`, strong: q === 1 });
    }
  } else {
    for (let m = start; m <= end; m = addMonths(m, 3)) {
      const mm = Number(m.slice(5, 7));
      const q = Math.floor(((mm - fyStartMonth + 12) % 12) / 3) + 1;
      bottom.push({ x: x(m), w: x(addMonths(m, 3)) - x(m), label: `Q${q}`, strong: q === 1 });
    }
    const years = new Map<string, Tick>();
    bottom.forEach((b, i) => {
      const m = addMonths(start, i * 3);
      const label = fyLabel(m, fyStartMonth);
      const t = years.get(label);
      if (t) t.w += b.w;
      else years.set(label, { x: b.x, w: b.w, label, strong: true });
    });
    top = [...years.values()];
  }
  return { start, end, ppd, width, x, xEnd, dayAt, top, bottom };
}

function fyLabel(iso: ISODate, fyStartMonth: number) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  if (fyStartMonth === 1) return String(y);
  return `FY${String(m >= fyStartMonth ? y + 1 : y).slice(2)}`;
}
