let currency = "USD";
export function setCurrency(c: string) {
  currency = c || "USD";
}

const compactCache = new Map<string, Intl.NumberFormat>();
function nf(key: string, opts: Intl.NumberFormatOptions) {
  let f = compactCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-US", opts);
    compactCache.set(key, f);
  }
  return f;
}

/** $1.2M, $480k, $9.5k */
export function money(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  const a = Math.abs(n);
  const digits = a >= 1_000_000 ? 2 : a >= 100_000 ? 0 : 1;
  return nf(`c-${currency}-${digits}`, { style: "currency", currency, notation: "compact", maximumFractionDigits: digits }).format(n);
}

export function moneyFull(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return nf(`f-${currency}`, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

export function pct(n: number | null | undefined, digits = 0): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

export function num(n: number | null | undefined, digits = 0): string {
  if (n == null || Number.isNaN(n)) return "—";
  return nf(`n-${digits}`, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n);
}

export function initials(name: string | null | undefined): string {
  if (!name) return "·";
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "·";
}

export function plural(n: number, word: string, pluralWord = `${word}s`) {
  return `${n} ${n === 1 ? word : pluralWord}`;
}

export function relTime(iso: string): string {
  const d = new Date(iso).getTime();
  const s = Math.round((Date.now() - d) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}

export const STATUS_LABEL: Record<string, string> = {
  proposed: "Proposed",
  planned: "Planned",
  in_progress: "In progress",
  on_hold: "On hold",
  done: "Done",
  cancelled: "Cancelled",
};

export const STATUS_ORDER = ["in_progress", "planned", "proposed", "on_hold", "done", "cancelled"];

export function downloadFile(name: string, content: string, type = "text/plain") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCSV(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = v == null ? "" : String(v);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\n");
}
