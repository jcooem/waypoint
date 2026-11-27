/**
 * Date helpers that work on plain "YYYY-MM-DD" strings and integer day numbers (UTC),
 * so nothing ever shifts by a day because of the viewer's time zone.
 */
const MS_DAY = 86_400_000;

export type ISODate = string;

export function toDay(iso: ISODate): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / MS_DAY);
}

export function fromDay(day: number): ISODate {
  return new Date(day * MS_DAY).toISOString().slice(0, 10);
}

/** Local calendar date of the viewer. */
export function todayISO(now: Date = new Date()): ISODate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(iso: ISODate, n: number): ISODate {
  return fromDay(toDay(iso) + n);
}

/** a − b in days */
export function diffDays(a: ISODate, b: ISODate): number {
  return toDay(a) - toDay(b);
}

export function minDate(...ds: (ISODate | null | undefined)[]): ISODate | null {
  const v = ds.filter(Boolean) as ISODate[];
  return v.length ? v.reduce((a, b) => (a < b ? a : b)) : null;
}

export function maxDate(...ds: (ISODate | null | undefined)[]): ISODate | null {
  const v = ds.filter(Boolean) as ISODate[];
  return v.length ? v.reduce((a, b) => (a > b ? a : b)) : null;
}

export function overlaps(aStart: ISODate, aEnd: ISODate, bStart: ISODate, bEnd: ISODate): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** Inclusive days of overlap between two ranges. */
export function overlapDays(aStart: ISODate, aEnd: ISODate, bStart: ISODate, bEnd: ISODate): number {
  const s = Math.max(toDay(aStart), toDay(bStart));
  const e = Math.min(toDay(aEnd), toDay(bEnd));
  return Math.max(0, e - s + 1);
}

/** Inclusive count of Mon–Fri days in a range. */
export function workingDays(start: ISODate, end: ISODate): number {
  let n = 0;
  for (let d = toDay(start); d <= toDay(end); d++) {
    const dow = (d + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

export function startOfMonth(iso: ISODate): ISODate {
  return iso.slice(0, 8) + "01";
}

export function addMonths(iso: ISODate, n: number): ISODate {
  const [y, m] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

export function endOfMonth(iso: ISODate): ISODate {
  return addDays(addMonths(startOfMonth(iso), 1), -1);
}

export function startOfWeek(iso: ISODate): ISODate {
  const d = toDay(iso);
  const dow = (d + 4) % 7; // 0 = Sunday
  const mondayOffset = (dow + 6) % 7;
  return fromDay(d - mondayOffset);
}

export interface Period {
  key: string;
  label: string;
  start: ISODate;
  end: ISODate;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Fiscal year that starts in fyStartMonth and contains the date. Labelled by the calendar year it ends in. */
export function yearOf(iso: ISODate, fyStartMonth = 1): Period {
  const [y, m] = iso.split("-").map(Number);
  const sy = m >= fyStartMonth ? y : y - 1;
  const start = `${sy}-${pad(fyStartMonth)}-01`;
  const end = addDays(addMonths(start, 12), -1);
  const label = fyStartMonth === 1 ? String(sy) : `FY${String(sy + 1).slice(2)}`;
  return { key: `y:${start}`, label, start, end };
}

export function quarterOf(iso: ISODate, fyStartMonth = 1): Period {
  const year = yearOf(iso, fyStartMonth);
  const [y, m] = iso.split("-").map(Number);
  const [sy, sm] = year.start.split("-").map(Number);
  const monthsIn = y * 12 + m - (sy * 12 + sm);
  const q = Math.floor(monthsIn / 3);
  const start = addMonths(year.start, q * 3);
  return { key: `q:${start}`, label: `Q${q + 1} ${year.label}`, start, end: addDays(addMonths(start, 3), -1) };
}

export function halfOf(iso: ISODate, fyStartMonth = 1): Period {
  const year = yearOf(iso, fyStartMonth);
  const mid = addMonths(year.start, 6);
  const first = iso < mid;
  const start = first ? year.start : mid;
  return { key: `h:${start}`, label: `H${first ? 1 : 2} ${year.label}`, start, end: addDays(addMonths(start, 6), -1) };
}

/** A useful list of periods around today for period pickers. */
export function periodOptions(today: ISODate, fyStartMonth = 1): { quarters: Period[]; halves: Period[]; years: Period[] } {
  const q0 = quarterOf(today, fyStartMonth);
  const h0 = halfOf(today, fyStartMonth);
  const y0 = yearOf(today, fyStartMonth);
  return {
    quarters: [-2, -1, 0, 1, 2, 3, 4, 5].map((i) => quarterOf(addMonths(q0.start, i * 3), fyStartMonth)),
    halves: [-1, 0, 1, 2].map((i) => halfOf(addMonths(h0.start, i * 6), fyStartMonth)),
    years: [-1, 0, 1, 2].map((i) => yearOf(addMonths(y0.start, i * 12), fyStartMonth)),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(iso: ISODate | null | undefined, withYear = true): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return withYear ? `${d} ${MONTHS[m - 1]} ${String(y).slice(2)}` : `${d} ${MONTHS[m - 1]}`;
}

export function fmtMonth(iso: ISODate, withYear = true): string {
  const [y, m] = iso.split("-").map(Number);
  return withYear ? `${MONTHS[m - 1]} ${String(y).slice(2)}` : MONTHS[m - 1];
}

export function fmtRange(a: ISODate | null | undefined, b: ISODate | null | undefined): string {
  if (!a && !b) return "Unscheduled";
  if (a && b && a.slice(0, 4) === b.slice(0, 4)) return `${fmtDate(a, false)} – ${fmtDate(b)}`;
  return `${fmtDate(a)} – ${fmtDate(b)}`;
}
