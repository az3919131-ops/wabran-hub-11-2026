import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { EMPTY_FILTER, applyFilter, type FleetFilter } from '../lib/filters';
import type { EquipmentView } from '../lib/readiness';
import { useApp } from './AppProvider';

interface Ctx {
  filter: FleetFilter;
  setFilter: (f: FleetFilter) => void;
  patch: (p: Partial<FleetFilter>) => void;
  clear: () => void;
  /** Toggles one value of an array filter (used by chart/KPI drill-down — cross filtering). */
  toggle: <K extends keyof FleetFilter>(k: K, v: FleetFilter[K] extends Array<infer U> ? U : never) => void;
  filtered: EquipmentView[];
}
const C = createContext<Ctx | null>(null);

/** One filter state shared by dashboard, register, map and reports: any selection updates every chart, KPI and table. */
export function FilterProvider({ children }: { children: ReactNode }) {
  const { views } = useApp();
  const [filter, setFilter] = useState<FleetFilter>(EMPTY_FILTER);
  const patch = useCallback((p: Partial<FleetFilter>) => setFilter((f) => ({ ...f, ...p })), []);
  const clear = useCallback(() => setFilter(EMPTY_FILTER), []);
  const toggle = useCallback<Ctx['toggle']>((k, v) => {
    setFilter((f) => {
      const arr = f[k] as unknown as unknown[];
      const next = arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
      return { ...f, [k]: next };
    });
  }, []);
  const filtered = useMemo(() => applyFilter(views, filter), [views, filter]);
  const value = useMemo(() => ({ filter, setFilter, patch, clear, toggle, filtered }), [filter, patch, clear, toggle, filtered]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

export function useFilters(): Ctx {
  const c = useContext(C);
  if (!c) throw new Error('FilterProvider missing');
  return c;
}
