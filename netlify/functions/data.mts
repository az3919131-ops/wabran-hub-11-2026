import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { currentUser, hasPlatform, canEdit, can, json, cors, level, KEY_PLATFORM } from "../lib/auth.mts";
import { EQ_SEED } from "../lib/eqseed.mts";
import { guardWrite, resolveFleetRole, filterForDriver, driverEquipmentIds, type HubDb } from "../lib/fleetGuard.mts";

const fleetActor = async (store: ReturnType<typeof getStore>, user: any) => {
  const db = (await store.get("fleet_db", { type: "json" })) as HubDb | null;
  return { db, actor: resolveFleetRole({ email: user.email, role: user.role, level: level(user, "equipment") }, db) };
};

// القاعدة المشتركة للبوابة. القراءة لمن له وصول للمنصة، والكتابة لمن له «تعديل» عليها.
const KEYS = new Set(Object.keys(KEY_PLATFORM));
const MAX_BYTES = 4_000_000;

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  const key = new URL(req.url).searchParams.get("key") || "";
  if (!KEYS.has(key)) return json(req, { error: "مفتاح غير معروف" }, 400);
  const store = getStore({ name: "wabran-hub", consistency: "strong" });
  const plat = KEY_PLATFORM[key];

  // كل قراءة وكتابة بحساب منصة الوبران (ومنها مزامنة لوحة التوزيع من متصفح المخطط بعد دخوله)
  const user = await currentUser(req);
  if (!user) return json(req, { error: "سجّل الدخول لمنصة الوبران أولاً" }, 401);
  if (!hasPlatform(user, plat)) return json(req, { error: "لا تملك صلاحية على هذه المنصة" }, 403);

  const isFleet = key === "fleet_db" || key === "fleet_rev" || key === "ds_equipment" || key === "equipdocs";
  const fa = isFleet ? await fleetActor(store, user) : null;
  const driver = fa?.actor.role === "driver";

  if (req.method === "GET") {
    // a driver sees only the equipment assigned to them (and the rows linked to it)
    if (driver && key === "fleet_db") return json(req, { key, value: fa!.db ? filterForDriver(fa!.db, fa!.actor.driver_id) : null });
    if (driver && key === "ds_equipment") {
      const v: any = await store.get(key, { type: "json" });
      const mine = new Set((fa!.db?.tables?.equipment as any[] || []).filter((e) => driverEquipmentIds(fa!.db, fa!.actor.driver_id).has(e.id)).map((e) => String(e.np_number)));
      return json(req, { key, value: v ? { ...v, rows: (v.rows || []).filter((r: any) => mine.has(String(r.np))) } : null });
    }
    if (driver && key === "equipdocs") return json(req, { key, value: null });
    const value = await store.get(key, { type: "json" });
    // منصة المعدات: إن لم تُرفع بياناتها بعد تُعرض بياناتها الأولية (17 معدة من ملف TUV AUSTRIA.xlsx) حتى أول مزامنة أو رفع
    if (value == null && key === "ds_equipment") return json(req, { key, value: EQ_SEED });
    return json(req, { key, value: value ?? null });
  }
  if (req.method === "PUT" && isFleet) {
    // fleet_rev is kept by the server with every accepted fleet_db write; dashboards are not rewritten from a driver's partial copy
    if (key === "fleet_rev" || (driver && (key === "ds_equipment" || key === "equipdocs"))) return json(req, { ok: true, key, ignored: true });
    if (key === "fleet_db") {
      if (!driver && !canEdit(user, plat)) return json(req, { error: "صلاحيتك على هذه المنصة عرض فقط" }, 403);
      const text = await req.text();
      if (text.length > MAX_BYTES) return json(req, { error: "البيانات أكبر من الحد المسموح" }, 413);
      let next: HubDb;
      try { next = JSON.parse(text); } catch { return json(req, { error: "صيغة JSON غير صحيحة" }, 400); }
      const prev = fa!.db;
      if (prev && !(Number(next?.rev) > Number(prev.rev || 0))) return json(req, { error: "نسخة أحدث محفوظة — أعد المزامنة", code: "STALE", rev: prev.rev }, 409);
      const g = guardWrite(prev, next, fa!.actor, new Date());
      if (!g.ok) return json(req, { error: "رُفض الحفظ وفق قواعد السلامة والصلاحيات", code: "GUARD", errors: g.errors.slice(0, 50) }, 409);
      const value = { ...g.value!, rev: Number(next.rev), at: new Date().toISOString(), by: user.email };
      await store.setJSON("fleet_db", value);
      await store.setJSON("fleet_rev", { rev: value.rev, at: value.at });
      return json(req, { ok: true, key, rev: value.rev, dropped: g.dropped, savedAt: value.at });
    }
  }
  if (req.method === "PUT") {
    if (key === "summary" && !can(user, "assistant")) return json(req, { error: "لا تملك صلاحية المساعد الذكي" }, 403);
    if (key !== "context" && key !== "summary" && !canEdit(user, plat)) return json(req, { error: "صلاحيتك على هذه المنصة عرض فقط" }, 403);
    const text = await req.text();
    if (text.length > MAX_BYTES) return json(req, { error: "البيانات أكبر من الحد المسموح" }, 413);
    let value: unknown;
    try { value = JSON.parse(text); } catch { return json(req, { error: "صيغة JSON غير صحيحة" }, 400); }
    await store.setJSON(key, value);
    return json(req, { ok: true, key, savedAt: new Date().toISOString() });
  }
  return json(req, { error: "Method not allowed" }, 405);
};

export const config: Config = { path: "/api/data", method: ["GET", "PUT", "OPTIONS"] };
