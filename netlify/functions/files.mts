import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import { currentUser, hasPlatform, canEdit, json, cors, level } from "../lib/auth.mts";
import { resolveFleetRole, driverEquipmentIds, checkDocFile, type HubDb } from "../lib/fleetGuard.mts";

// equipment attachments: who may open a given file (checked on every fetch)
async function fleetAccess(u: any, id: string, meta: any): Promise<boolean> {
  const db = (await getStore({ name: "wabran-hub", consistency: "strong" }).get("fleet_db", { type: "json" })) as HubDb | null;
  const actor = resolveFleetRole({ email: u.email, role: u.role, level: level(u, "equipment") }, db);
  const doc = ((db?.tables?.equipment_documents as any[]) || []).find((d) => d.storage_path === "hub:" + id);
  if (!doc) return u.role === "admin" || String(meta?.by || "").toLowerCase() === String(u.email).toLowerCase(); // not linked yet: uploader only
  if (actor.role === "driver") return driverEquipmentIds(db, actor.driver_id).has(String(doc.equipment_id));
  return true;
}

// مرفقات المنصات (صور ومستندات) محفوظة في Netlify Blobs، وصلاحيتها صلاحية المنصة نفسها.
//   PUT    /api/files?scope=cards&name=…&type=…   (جسم الطلب = الملف، حتى 5 ميجا) → { id, name, type, size }
//   GET    /api/files?id=…                        → الملف
//   DELETE /api/files?id=…
const SCOPE: Record<string, string> = { cards: "safety", equip: "equipment", fleet: "equipment" };
const MAX = 5 * 1024 * 1024;
const store = () => getStore({ name: "wabran-files", consistency: "strong" });

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  const u = await currentUser(req);
  if (!u) return json(req, { error: "سجّل الدخول أولاً" }, 401);
  const url = new URL(req.url), id = url.searchParams.get("id") || "";
  const scope = id ? id.split("/")[0] : url.searchParams.get("scope") || "";
  const plat = SCOPE[scope];
  if (!plat) return json(req, { error: "نطاق غير معروف" }, 400);
  if (!hasPlatform(u, plat)) return json(req, { error: "لا تملك صلاحية على هذه المنصة" }, 403);

  if (req.method === "GET") {
    if (!/^[a-z]+\/[0-9a-f-]{36}$/.test(id)) return json(req, { error: "معرّف غير صالح" }, 400);
    const r = await store().getWithMetadata(id, { type: "arrayBuffer" });
    if (!r) return json(req, { error: "الملف غير موجود" }, 404);
    const m: any = r.metadata || {};
    if (scope === "fleet" && !(await fleetAccess(u, id, m))) return json(req, { error: "لا تملك صلاحية عرض هذا المرفق" }, 403);
    return new Response(r.data as ArrayBuffer, { headers: { ...cors(req), "content-type": m.type || "application/octet-stream", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(m.name || "file")}`, "cache-control": "private, max-age=3600" } });
  }
  // a driver (fleet profile) may attach documents to their own equipment; everyone else needs «edit»
  let fleetDriver = false;
  if (scope === "fleet" && req.method === "PUT" && !canEdit(u, plat)) {
    const db = (await getStore({ name: "wabran-hub", consistency: "strong" }).get("fleet_db", { type: "json" })) as HubDb | null;
    fleetDriver = resolveFleetRole({ email: u.email, role: u.role, level: level(u, "equipment") }, db).role === "driver";
  }
  if (!canEdit(u, plat) && !fleetDriver) return json(req, { error: "إرفاق الملفات يحتاج صلاحية «تعديل» على المنصة" }, 403);
  if (req.method === "PUT") {
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return json(req, { error: "ملف فارغ" }, 400);
    if (buf.byteLength > MAX) return json(req, { error: "الملف أكبر من 5 ميجابايت" }, 413);
    let type = (url.searchParams.get("type") || req.headers.get("content-type") || "application/octet-stream").slice(0, 100);
    if (scope === "fleet") {
      // equipment documents: images or PDF only, judged by the file's bytes, not by its name
      const c = checkDocFile(buf.byteLength, new Uint8Array(buf.slice(0, 16)));
      if (!c.ok) return json(req, { error: c.error }, 415);
      type = c.mime;
    } else if (!/^(image\/|application\/pdf|application\/vnd|application\/msword|text\/plain)/.test(type)) return json(req, { error: "نوع الملف غير مسموح (صور، PDF، مستندات Office)" }, 415);
    const name = (url.searchParams.get("name") || "file").replace(/[\\/\0]/g, "_").slice(0, 120);
    const key = `${scope}/${crypto.randomUUID()}`;
    await store().set(key, buf, { metadata: { name, type, size: buf.byteLength, by: u.email, at: new Date().toISOString() } });
    return json(req, { id: key, name, type, size: buf.byteLength });
  }
  if (req.method === "DELETE") {
    if (!/^[a-z]+\/[0-9a-f-]{36}$/.test(id)) return json(req, { error: "معرّف غير صالح" }, 400);
    if (scope === "fleet" && u.role !== "admin") return json(req, { error: "مرفقات المعدات لا تُحذف (تبقى في السجل)" }, 403);
    await store().delete(id);
    return json(req, { ok: true });
  }
  return json(req, { error: "Method not allowed" }, 405);
};

export const config: Config = { path: "/api/files", method: ["GET", "PUT", "DELETE", "OPTIONS"] };
