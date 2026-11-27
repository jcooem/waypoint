import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { halfOf, quarterOf, yearOf, type Period } from "@shared/dates";
import { useDS, useToday } from "./data";

const PERIOD_STORE = "wp.period";

/** Parse "q:2026-04-01", "h:…", "y:…" or "c:2026-01-01_2026-06-30" into a Period. */
export function parsePeriod(key: string | null, fyStart: number): Period | null {
  if (!key) return null;
  const [kind, rest] = key.split(":");
  if (!rest) return null;
  if (kind === "q") return quarterOf(rest, fyStart);
  if (kind === "h") return halfOf(rest, fyStart);
  if (kind === "y") return yearOf(rest, fyStart);
  if (kind === "c") {
    const [start, end] = rest.split("_");
    if (!start || !end) return null;
    return { key, label: `${start} → ${end}`, start, end };
  }
  return null;
}

/** Period shared across pages via ?p= and remembered locally. */
export function usePeriod(defaultKind: "q" | "h" | "y" = "q"): [Period, (p: Period) => void] {
  const ds = useDS();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const fy = ds.settings.fiscalYearStartMonth;

  const period = useMemo(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(PERIOD_STORE);
    } catch {
      /* storage unavailable */
    }
    return (
      parsePeriod(params.get("p"), fy) ??
      parsePeriod(stored, fy) ??
      (defaultKind === "y" ? yearOf(today, fy) : defaultKind === "h" ? halfOf(today, fy) : quarterOf(today, fy))
    );
  }, [params, fy, today, defaultKind]);

  const set = useCallback(
    (p: Period) => {
      try {
        localStorage.setItem(PERIOD_STORE, p.key);
      } catch {
        /* ignore */
      }
      setParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          n.set("p", p.key);
          return n;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return [period, set];
}

/** Open the initiative drawer from anywhere (?i=ID). */
export function useInitiativeDrawer() {
  const [params, setParams] = useSearchParams();
  const openId = params.get("i") ? Number(params.get("i")) : null;
  const open = useCallback(
    (id: number, tab?: string) =>
      setParams((prev) => {
        const n = new URLSearchParams(prev);
        n.set("i", String(id));
        if (tab) n.set("tab", tab);
        else n.delete("tab");
        return n;
      }),
    [setParams],
  );
  const close = useCallback(
    () =>
      setParams((prev) => {
        const n = new URLSearchParams(prev);
        n.delete("i");
        n.delete("tab");
        return n;
      }),
    [setParams],
  );
  return { openId, open, close };
}

export function useLocalState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`wp.${key}`);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (nv: T) => {
      setV(nv);
      try {
        localStorage.setItem(`wp.${key}`, JSON.stringify(nv));
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}

export function useHotkey(combo: string, handler: (e: KeyboardEvent) => void, deps: unknown[] = []) {
  useEffect(() => {
    const parts = combo.toLowerCase().split("+");
    const key = parts.pop()!;
    const mod = parts.includes("mod");
    const fn = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (!mod && typing) return;
      if (mod !== (e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() !== key) return;
      e.preventDefault();
      handler(e);
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combo, ...deps]);
}
