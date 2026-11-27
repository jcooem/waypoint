import { useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "./api";
import { todayISO } from "@shared/dates";
import { enrichInitiatives, type EnrichedInitiative } from "@shared/derive";
import { phaseOf } from "@shared/facility";
import { DEFAULT_SETTINGS, type CollectionKey, type Dataset, type InitiativeGoal } from "@shared/types";
import { setCurrency } from "./format";

export const DS_KEY = ["dataset"] as const;

export function useDatasetQuery() {
  return useQuery({
    queryKey: DS_KEY,
    queryFn: async () => {
      const ds = await api.get<Dataset>("/bootstrap");
      setCurrency(ds.settings.currency);
      return ds;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

/** Use inside the app shell, where the dataset is guaranteed to be loaded. */
export function useDS(): Dataset {
  const q = useDatasetQuery();
  return q.data!;
}

export function useToday() {
  return useMemo(() => todayISO(), []);
}

export function useInitiatives(): EnrichedInitiative[] {
  const ds = useDS();
  const today = useToday();
  return useMemo(() => enrichInitiatives(ds, today), [ds, today]);
}

export function canEdit(ds: Dataset) {
  return ds.me.role !== "viewer";
}

/** Owners and admins manage the workspace: settings, people, import and reset. */
export function isManager(ds: Dataset) {
  return ds.me.role === "owner" || ds.me.role === "admin";
}

/**
 * Phase types and the workspace's own words for facilities and "build complete",
 * so no screen hard-codes "lab" or "code complete".
 */
export function usePhases() {
  const ds = useDS();
  return useMemo(() => {
    const s = { ...DEFAULT_SETTINGS, ...ds.settings };
    const phases = s.phases?.length ? s.phases : DEFAULT_SETTINGS.phases;
    const facilityPhases = phases.filter((p) => p.kind === "facility");
    return {
      phases,
      facilityPhases,
      of: (item: { phase: string }) => phaseOf(item, s),
      buildComplete: s.buildCompleteLabel,
      fac: s.facilityLabel,
      /** Facilities, phases and issues are only worth showing when facility phases exist. */
      enabled: facilityPhases.length > 0,
    };
  }, [ds.settings]);
}

type Row<K extends CollectionKey> = Dataset[K][number];

function patchCache(qc: QueryClient, fn: (ds: Dataset) => Dataset) {
  qc.setQueryData<Dataset>(DS_KEY, (old) => (old ? fn(old) : old));
}

function fail(err: unknown) {
  toast.error(err instanceof Error ? err.message : "Something went wrong");
}

/**
 * Mutations that keep the single dataset cache in sync.
 * Updates are optimistic; creates wait for the server id; deletes refetch afterwards
 * so database cascades are reflected.
 */
export function useMutations() {
  const qc = useQueryClient();

  const refetch = () => qc.invalidateQueries({ queryKey: DS_KEY });

  async function create<K extends CollectionKey>(entity: K, values: Partial<Row<K>> & Record<string, unknown>): Promise<Row<K> | null> {
    try {
      const row = await api.post<Row<K>>(`/${entity}`, values);
      patchCache(qc, (ds) => ({ ...ds, [entity]: [...(ds[entity] as Row<K>[]), row] }));
      if (entity === "krCheckins") refetch();
      return row;
    } catch (e) {
      fail(e);
      return null;
    }
  }

  async function update<K extends CollectionKey>(entity: K, id: number, patch: Partial<Row<K>>): Promise<boolean> {
    const prev = qc.getQueryData<Dataset>(DS_KEY);
    patchCache(qc, (ds) => ({
      ...ds,
      [entity]: (ds[entity] as any[]).map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
    try {
      await api.patch(`/${entity}/${id}`, patch);
      return true;
    } catch (e) {
      if (prev) qc.setQueryData(DS_KEY, prev);
      fail(e);
      return false;
    }
  }

  async function remove<K extends CollectionKey>(entity: K, id: number): Promise<boolean> {
    const prev = qc.getQueryData<Dataset>(DS_KEY);
    patchCache(qc, (ds) => ({ ...ds, [entity]: (ds[entity] as any[]).filter((r) => r.id !== id) }));
    try {
      await api.del(`/${entity}/${id}`);
      refetch();
      return true;
    } catch (e) {
      if (prev) qc.setQueryData(DS_KEY, prev);
      fail(e);
      return false;
    }
  }

  async function batch(ops: { entity: CollectionKey; id: number; patch: Record<string, unknown> }[]): Promise<boolean> {
    if (!ops.length) return true;
    const prev = qc.getQueryData<Dataset>(DS_KEY);
    patchCache(qc, (ds) => {
      const next = { ...ds } as any;
      for (const op of ops) {
        next[op.entity] = (next[op.entity] as any[]).map((r: any) => (r.id === op.id ? { ...r, ...op.patch } : r));
      }
      return next;
    });
    try {
      await api.post("/batch", { ops });
      return true;
    } catch (e) {
      if (prev) qc.setQueryData(DS_KEY, prev);
      fail(e);
      return false;
    }
  }

  async function linkGoal(link: InitiativeGoal) {
    const prev = qc.getQueryData<Dataset>(DS_KEY);
    patchCache(qc, (ds) => ({
      ...ds,
      initiativeGoals: [...ds.initiativeGoals.filter((l) => !(l.initiativeId === link.initiativeId && l.goalId === link.goalId)), link],
    }));
    try {
      await api.put("/initiativeGoals", link);
    } catch (e) {
      if (prev) qc.setQueryData(DS_KEY, prev);
      fail(e);
    }
  }

  async function unlinkGoal(initiativeId: number, goalId: number) {
    const prev = qc.getQueryData<Dataset>(DS_KEY);
    patchCache(qc, (ds) => ({
      ...ds,
      initiativeGoals: ds.initiativeGoals.filter((l) => !(l.initiativeId === initiativeId && l.goalId === goalId)),
    }));
    try {
      await api.del(`/initiativeGoals/${initiativeId}/${goalId}`);
    } catch (e) {
      if (prev) qc.setQueryData(DS_KEY, prev);
      fail(e);
    }
  }

  async function vote(ideaId: number, email: string) {
    patchCache(qc, (ds) => {
      const has = ds.ideaVotes.some((v) => v.ideaId === ideaId && v.userEmail === email);
      return {
        ...ds,
        ideaVotes: has ? ds.ideaVotes.filter((v) => !(v.ideaId === ideaId && v.userEmail === email)) : [...ds.ideaVotes, { ideaId, userEmail: email }],
      };
    });
    try {
      await api.post(`/ideas/${ideaId}/vote`);
    } catch (e) {
      refetch();
      fail(e);
    }
  }

  return { create, update, remove, batch, linkGoal, unlinkGoal, vote, refetch };
}
