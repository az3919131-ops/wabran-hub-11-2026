import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import type { Config } from "@netlify/functions";
import { currentUser, hasPlatform, canEdit, json, cors } from "../lib/auth.mts";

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
    return new Response(r.data as ArrayBuffer, { headers: { ...cors(req), "content-type": m.type || "application/octet-stream", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(m.name || "file")}`, "cache-control": "private, max-age=3600" } });
  }
  if (!canEdit(u, plat)) return json(req, { error: "إرفاق الملفات يحتاج صلاحية «تعديل» على المنصة" }, 403);
  if (req.method === "PUT") {
    const buf = await req.arrayBuffer();
    if (!buf.byteLength) return json(req, { error: "ملف فارغ" }, 400);
    if (buf.byteLength > MAX) return json(req, { error: "الملف أكبر من 5 ميجابايت" }, 413);
    const type = (url.searchParams.get("type") || req.headers.get("content-type") || "application/octet-stream").slice(0, 100);
    if (!/^(image\/|application\/pdf|application\/vnd|application\/msword|text\/plain)/.test(type)) return json(req, { error: "نوع الملف غير مسموح (صور، PDF، مستندات Office)" }, 415);
    const name = (url.searchParams.get("name") || "file").replace(/[\\/\0]/g, "_").slice(0, 120);
    const key = `${scope}/${crypto.randomUUID()}`;
    await store().set(key, buf, { metadata: { name, type, size: buf.byteLength, by: u.email, at: new Date().toISOString() } });
    return json(req, { id: key, name, type, size: buf.byteLength });
  }
  if (req.method === "DELETE") {
    if (!/^[a-z]+\/[0-9a-f-]{36}$/.test(id)) return json(req, { error: "معرّف غير صالح" }, 400);
    await store().delete(id);
    return json(req, { ok: true });
  }
  return json(req, { error: "Method not allowed" }, 405);
};

export const config: Config = { path: "/api/files", method: ["GET", "PUT", "DELETE", "OPTIONS"] };
