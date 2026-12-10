import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { VersionConflictError, type DataAdapter, type UploadResult } from '../data/adapter';
import { LocalAdapter } from '../data/localAdapter';
import { hubReady, hubUser } from '../data/hubSync';
import { resolveFleetRole } from '../lib/guard';
import { SupabaseAdapter, getSupabase, supabaseConfigured } from '../data/supabaseAdapter';
import { ROLES, emptyDb, type Db, type EquipmentDocument, type OperationalStatus, type PendingApproval, type Role, type TableMap, type TableName } from '../data/types';
import { buildAlerts, type Alert } from '../lib/alerts';
import { uid, nowIso } from '../lib/id';
import { can as canRole, type Capability } from '../lib/permissions';
import { OVERRIDE_ROLES, buildViews, computeKpis, evaluateTransition, type EquipmentView, type FleetKpis, type FlagCode } from '../lib/readiness';
import { LOCAL_ADMIN_EMAIL, LOCAL_ADMIN_NAME, verifyLocalAdmin } from '../lib/localAuth';
import { resolveSettings, SETTINGS_KEY, type FleetSettings } from '../lib/settings';

export interface AppUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  driver_id?: string | null;
}

export type StatusResult =
  | { ok: true; pending?: false; overridden?: boolean }
  | { ok: true; pending: true }
  | { ok: false; blocked: FlagCode[] }
  | { ok: false; needsReason: true; reasons: FlagCode[] };

interface Ctx {
  mode: 'supabase' | 'local';
  user: AppUser | null;
  authLoading: boolean;
  loading: boolean;
  error: string | null;
  db: Db;
  settings: FleetSettings;
  views: EquipmentView[];
  alerts: Alert[];
  kpis: FleetKpis;
  now: Date;
  can: (c: Capability) => boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  localLogin: (name: string, role: Role, driverId?: string | null) => void;
  localAdminLogin: (email: string, password: string) => Promise<boolean>;
  reload: () => Promise<void>;
  save: <T extends TableName>(table: T, row: Partial<TableMap[T]> & { id?: string }, opts?: { source?: string; audit?: string }) => Promise<TableMap[T]>;
  remove: (table: TableName, id: string) => Promise<void>;
  audit: (action: string, entity: string, entityId?: string | null, detail?: Record<string, unknown>) => Promise<void>;
  setEquipmentStatus: (equipmentId: string, to: OperationalStatus, opts?: { reason?: string; evidence?: string; source?: string }) => Promise<StatusResult>;
  decideApproval: (approvalId: string, approve: boolean, note?: string, evidence?: string) => Promise<StatusResult>;
  upload: (path: string, file: File) => Promise<UploadResult>;
  fileUrl: (d: EquipmentDocument) => Promise<string | null>;
  resetLocal: () => Promise<void>;
  saveSettings: (patch: Partial<FleetSettings>) => Promise<void>;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = (): Ctx => {
  const c = useContext(AppCtx);
  if (!c) throw new Error('AppProvider missing');
  return c;
};

const LOCAL_USER_KEY = 'fleet-local-user';

export function AppProvider({ children }: { children: ReactNode }) {
  const adapter = useMemo<DataAdapter>(() => (supabaseConfigured ? new SupabaseAdapter() : new LocalAdapter()), []);
  const mode = adapter.mode;
  const [user, setUser] = useState<AppUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [db, setDb] = useState<Db>(emptyDb());
  const [now, setNow] = useState(() => new Date());
  const dbRef = useRef(db);
  dbRef.current = db;
  const userRef = useRef(user);
  userRef.current = user;

  /* ---------- auth ---------- */
  useEffect(() => {
    if (mode === 'local') {
      try {
        // Direct-entry link for local (no shared DB) mode only: /?login=admin  — ignored entirely when Supabase auth is configured.
        const q = new URLSearchParams(location.search);
        const want = q.get('login') as Role | null;
        if (want && (ROLES as readonly string[]).includes(want)) {
          const u: AppUser = { id: 'local-' + want, email: `${want}@local`, name: q.get('name') || want, role: want, driver_id: null };
          localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
          setUser(u);
          history.replaceState(null, '', location.pathname);
          setAuthLoading(false);
          return;
        }
        const raw = localStorage.getItem(LOCAL_USER_KEY);
        if (raw) {
          setUser(JSON.parse(raw));
          setAuthLoading(false);
          return;
        }
      } catch {
        /* ignore */
      }
      // Signed in to the Najran hub: same account here, role from the hub permission on «equipment»
      void hubReady(0).then((hu) => {
        if (hu) {
          const lv = (hu.access && hu.access.equipment) || 'none';
          const role: Role = hu.role === 'admin' ? 'admin' : lv === 'edit' ? 'fleet_supervisor' : 'viewer';
          const u: AppUser = { id: 'hub-' + hu.email, email: hu.email, name: hu.name || hu.email, role, driver_id: null };
          try {
            localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
          } catch {
            /* ignore */
          }
          setUser(u);
        }
        setAuthLoading(false);
      });
      return;
    }
    const sb = getSupabase();
    const apply = async (uid_: string | null, email: string | null) => {
      if (!uid_) {
        setUser(null);
        setAuthLoading(false);
        return;
      }
      const { data } = await sb.from('users_profiles').select('*').eq('id', uid_).maybeSingle();
      if (data && data.active) setUser({ id: uid_, email: data.email ?? email ?? '', name: data.full_name, role: data.role, driver_id: data.driver_id });
      else setUser({ id: uid_, email: email ?? '', name: email ?? '', role: 'viewer' }); // no profile / disabled → least privilege (RLS enforces it anyway)
      setAuthLoading(false);
    };
    sb.auth.getSession().then(({ data }) => apply(data.session?.user.id ?? null, data.session?.user.email ?? null));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => void apply(s?.user.id ?? null, s?.user.email ?? null));
    return () => sub.subscription.unsubscribe();
  }, [mode]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (mode !== 'supabase') return 'not available';
    const { error: e } = await getSupabase().auth.signInWithPassword({ email, password });
    return e ? e.message : null;
  }, [mode]);

  const signOut = useCallback(async () => {
    if (mode === 'supabase') await getSupabase().auth.signOut();
    else {
      try {
        localStorage.removeItem(LOCAL_USER_KEY);
      } catch {
        /* ignore */
      }
    }
    setUser(null);
    setDb(emptyDb());
  }, [mode]);

  const localAdminLogin = useCallback(async (email: string, password: string) => {
    if (!(await verifyLocalAdmin(email, password))) return false;
    const u: AppUser = { id: 'local-admin', email: LOCAL_ADMIN_EMAIL, name: LOCAL_ADMIN_NAME, role: 'admin', driver_id: null };
    try {
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
    } catch {
      /* ignore */
    }
    setUser(u);
    return true;
  }, []);

  const localLogin = useCallback((name: string, role: Role, driverId?: string | null) => {
    const u: AppUser = { id: 'local-' + role, email: `${role}@local`, name, role, driver_id: driverId ?? null };
    try {
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
    } catch {
      /* ignore */
    }
    setUser(u);
  }, []);

  /* ---------- data ---------- */
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDb(await adapter.loadAll());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [adapter]);

  useEffect(() => {
    if (user) void reload();
  }, [user?.id, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // realtime (Supabase) — debounced full reload keeps every device in sync
  useEffect(() => {
    if (!user || !adapter.subscribe) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = adapter.subscribe(() => {
      clearTimeout(t);
      t = setTimeout(() => void reload(), 800);
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, [user?.id, adapter, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // hub accounts: once the shared data is loaded, the role follows the same rule the server applies (driver profile → «معداتي» only)
  useEffect(() => {
    if (!user || !user.id.startsWith('hub-')) return;
    const hu = hubUser();
    if (!hu) return;
    const a = resolveFleetRole({ email: hu.email, role: hu.role, level: (hu.access && hu.access.equipment) || 'none' }, { tables: db as unknown as Record<string, unknown[]> });
    if (a.role !== user.role || (a.driver_id ?? null) !== (user.driver_id ?? null)) setUser({ ...user, role: a.role, driver_id: a.driver_id ?? null });
  }, [user, db.users_profiles]); // eslint-disable-line react-hooks/exhaustive-deps

  // statuses depend on the clock (days remaining, stale locations) → re-evaluate every minute
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const settings = useMemo(() => resolveSettings(db.system_settings), [db.system_settings]);
  const views = useMemo(() => buildViews(db, settings, now), [db, settings, now]);
  const alerts = useMemo(() => buildAlerts(db, views, settings, now), [db, views, settings, now]);
  const kpis = useMemo(() => computeKpis(views), [views]);

  /* ---------- mutations ---------- */
  const audit = useCallback<Ctx['audit']>(
    async (action, entity, entityId, detail) => {
      const row = { id: uid(), at: nowIso(), user_label: userRef.current?.email ?? null, action, entity, entity_id: entityId ?? null, detail: detail ?? null, source: 'app' };
      try {
        const saved = await adapter.insert('audit_logs', row as TableMap['audit_logs']);
        setDb((d) => ({ ...d, audit_logs: [saved, ...d.audit_logs] }));
      } catch {
        /* the audit write must never break the user's action; RLS may deny roles without audit permission */
      }
    },
    [adapter],
  );

  const save = useCallback<Ctx['save']>(
    async (table, row, opts) => {
      const list = dbRef.current[table] as unknown as Array<{ id: string }>;
      const existing = row.id ? list.find((r) => r.id === row.id) : undefined;
      const stamp = { updated_by: userRef.current?.email ?? null, update_source: opts?.source ?? 'app' };
      let saved: TableMap[typeof table];
      try {
        if (existing) saved = await adapter.update(table, { ...existing, ...row, ...(table === 'system_settings' ? {} : stamp) } as TableMap[typeof table]);
        else saved = await adapter.insert(table, { ...row, id: row.id ?? uid(), ...(table === 'system_settings' ? {} : stamp) } as TableMap[typeof table]);
      } catch (e) {
        if (e instanceof VersionConflictError) await reload(); // never overwrite silently: refresh and let the user retry
        throw e;
      }
      setDb((d) => {
        const cur = d[table] as unknown as Array<{ id: string }>;
        const id = (saved as unknown as { id: string }).id;
        const next = cur.some((r) => r.id === id) ? cur.map((r) => (r.id === id ? (saved as unknown as { id: string }) : r)) : [...cur, saved as unknown as { id: string }];
        return { ...d, [table]: next } as Db;
      });
      if (!adapter.auditsAutomatically && table !== 'audit_logs') {
        void audit(opts?.audit ?? (existing ? 'update' : 'create'), table, (saved as unknown as { id: string }).id);
      }
      return saved;
    },
    [adapter, audit, reload],
  );

  const remove = useCallback<Ctx['remove']>(
    async (table, id) => {
      await adapter.remove(table, id);
      setDb((d) => ({ ...d, [table]: (d[table] as unknown as Array<{ id: string }>).filter((r) => r.id !== id) }) as Db);
      if (!adapter.auditsAutomatically) void audit('delete', table, id);
    },
    [adapter, audit],
  );

  const applyStatus = useCallback(
    async (equipmentId: string, to: OperationalStatus, source: string, reason?: string, approvalId?: string) => {
      const eq = dbRef.current.equipment.find((e) => e.id === equipmentId);
      if (!eq) return;
      const at = nowIso();
      await save('equipment', { id: equipmentId, operational_status: to, operational_status_at: at, last_activity_at: at }, { source, audit: 'status_change' });
      if (!adapter.auditsAutomatically) {
        const h = { id: uid(), equipment_id: equipmentId, from_status: eq.operational_status, to_status: to, changed_at: at, changed_by: userRef.current?.email ?? null, source, reason: reason ?? null, approval_id: approvalId ?? null };
        const savedH = await adapter.insert('equipment_status_history', h as TableMap['equipment_status_history']);
        setDb((d) => ({ ...d, equipment_status_history: [savedH, ...d.equipment_status_history] }));
      }
    },
    [adapter, save],
  );

  const setEquipmentStatus = useCallback<Ctx['setEquipmentStatus']>(
    async (equipmentId, to, opts) => {
      const role = userRef.current?.role ?? 'viewer';
      const view = buildViews(dbRef.current, resolveSettings(dbRef.current.system_settings), new Date()).find((v) => v.e.id === equipmentId);
      if (!view) throw new Error('equipment not found');
      const source = opts?.source ?? 'manual';
      const g = evaluateTransition(view, to, role);
      if (!g.allowed) return { ok: false, blocked: g.reasons };
      if (g.reasons.length && g.requiresApproval) {
        const ap: PendingApproval = { id: uid(), type: 'status_change', equipment_id: equipmentId, payload: { to, reasons: g.reasons, reason: opts?.reason ?? null }, status: 'requires_supervisor_review', source, requested_by: userRef.current?.email ?? null };
        await save('pending_approvals', ap);
        await audit('approval_requested', 'equipment', equipmentId, { to, reasons: g.reasons });
        return { ok: true, pending: true };
      }
      if (g.reasons.length) {
        // authorised override of a policy block (e.g. expired TUV reviewed by management) — reason is mandatory and logged
        // documented review: decision + reason + evidence + time (checked again on the server)
        if (!opts?.reason?.trim() || !opts?.evidence?.trim()) return { ok: false, needsReason: true, reasons: g.reasons };
        const ap: PendingApproval = { id: uid(), type: 'ready_override', equipment_id: equipmentId, payload: { to, reasons: g.reasons, decision: 'approve_operation', evidence: opts.evidence.trim() }, status: 'approved', decided_by: userRef.current?.email ?? null, decided_at: nowIso(), decision_note: opts.reason, source, requested_by: userRef.current?.email ?? null };
        await save('pending_approvals', ap);
        await applyStatus(equipmentId, to, source, opts.reason, ap.id);
        await audit('status_override', 'equipment', equipmentId, { to, reasons: g.reasons, reason: opts.reason });
        return { ok: true, overridden: true };
      }
      await applyStatus(equipmentId, to, source, opts?.reason);
      return { ok: true };
    },
    [applyStatus, audit, save],
  );

  const decideApproval = useCallback<Ctx['decideApproval']>(
    async (approvalId, approve, note, evidence) => {
      const ap = dbRef.current.pending_approvals.find((a) => a.id === approvalId);
      if (!ap) throw new Error('approval not found');
      const role = userRef.current?.role ?? 'viewer';
      if (!OVERRIDE_ROLES.includes(role)) throw new Error('not authorised to decide approvals');
      if (approve && ap.type === 'status_change' && ap.equipment_id) {
        const view = buildViews(dbRef.current, resolveSettings(dbRef.current.system_settings), new Date()).find((v) => v.e.id === ap.equipment_id);
        const to = (ap.payload as { to: OperationalStatus }).to;
        if (view) {
          const g = evaluateTransition(view, to, role);
          if (!g.allowed) return { ok: false, blocked: g.reasons };
          if (g.reasons.length && (!note?.trim() || !evidence?.trim())) return { ok: false, needsReason: true, reasons: g.reasons };
        }
        // the decision (with its evidence) is stored before the status moves, so the server sees both together
        await save('pending_approvals', { id: approvalId, status: 'completed', decided_by: userRef.current?.email ?? null, decided_at: nowIso(), decision_note: note ?? null, payload: { ...ap.payload, evidence: evidence?.trim() || (ap.payload as Record<string, unknown>).evidence || null } });
        await applyStatus(ap.equipment_id, to, ap.source, note, ap.id);
      }
      await save('pending_approvals', { id: approvalId, status: approve ? 'completed' : 'rejected', decided_by: userRef.current?.email ?? null, decided_at: nowIso(), decision_note: note ?? null });
      await audit(approve ? 'approval_approved' : 'approval_rejected', 'pending_approvals', approvalId, { note });
      return { ok: true };
    },
    [applyStatus, audit, save],
  );

  const saveSettings = useCallback(
    async (patch: Partial<FleetSettings>) => {
      const merged = { ...resolveSettings(dbRef.current.system_settings), ...patch };
      await save('system_settings', { id: SETTINGS_KEY, value: merged }, { audit: 'settings_update' });
    },
    [save],
  );

  const resetLocal = useCallback(async () => {
    if (adapter instanceof LocalAdapter) {
      await adapter.reset();
      await reload();
    }
  }, [adapter, reload]);

  const value: Ctx = {
    mode,
    user,
    authLoading,
    loading,
    error,
    db,
    settings,
    views,
    alerts,
    kpis,
    now,
    can: (c) => canRole(user?.role, c),
    signIn,
    signOut,
    localLogin,
    localAdminLogin,
    reload,
    save,
    remove,
    audit,
    setEquipmentStatus,
    decideApproval,
    upload: (p, f) => adapter.uploadFile(p, f),
    fileUrl: (d) => adapter.fileUrl(d),
    resetLocal,
    saveSettings,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
