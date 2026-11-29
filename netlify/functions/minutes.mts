import type { Config } from "@netlify/functions";
import { currentUser, hasPlatform, can, json } from "../lib/auth.mts";
import { iltFetch, iltLink, iltUnlink, iltStatus } from "../lib/iltizam.mts";

// «محاضر الاستلام» في منصة الوبران: بحث في محاضر منصة التزام وعرض صورها ومرفقاتها عبر البوابة.
//   GET  /api/minutes?q=…            بحث (لمن له وصول «محاضر الاستلام»)
//   GET  /api/minutes?file=<id>      ملف/صورة مرفقة
//   GET  /api/minutes?status=1       حالة الربط
//   POST /api/minutes {u,p}          ربط حساب البوابة (مدير النظام فقط) · DELETE لفك الربط
const COLS = ["minutes", "minutes_records", "mahader", "receipt_minutes", "receipts", "records"];
let cache: { at: number; docs: any[]; cols: string[]; blobs: any[] } | null = null;

const nz = (t: any) => String(t ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[ً-ْـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, "").toLowerCase();
const parse = (v: any) => { if (typeof v === "string") { try { return JSON.parse(v); } catch { return { text: v }; } } return v || {}; };

// كل الملفات المرفقة داخل المحضر (أي كائن فيه معرّف ملف واسم/نوع)
function files(o: any, out: any[] = [], depth = 0): any[] {
  if (!o || typeof o !== "object" || depth > 6) return out;
  if (Array.isArray(o)) { o.forEach((x) => files(x, out, depth + 1)); return out; }
  const id = o.blob || o.blobId || o.fileId || o.bid || (o.id && (o.type || o.mime || o.name || o.size) ? o.id : null);
  if (id && typeof id === "string" && (o.name || o.type || o.mime || o.size)) out.push({ id, name: o.name || o.fileName || id, type: o.type || o.mime || "" });
  for (const v of Object.values(o)) if (v && typeof v === "object") files(v, out, depth + 1);
  return out;
}
function flat(o: any, pre = "", out: [string, string][] = [], depth = 0): [string, string][] {
  if (!o || typeof o !== "object" || depth > 3) return out;
  for (const [k, v] of Object.entries(o)) {
    if (v == null || v === "") continue;
    if (typeof v === "object") { if (!Array.isArray(v) || v.some((x) => typeof x === "object")) flat(v, pre + k + ".", out, depth + 1); else out.push([pre + k, v.join("، ")]); }
    else out.push([pre + k, String(v)]);
  }
  return out;
}

async function load() {
  if (cache && Date.now() - cache.at < 120000) return cache;
  const docs: any[] = [], found: string[] = [];
  for (const c of COLS) {
    let list: any; try { list = await iltFetch("GET", "/list?c=" + encodeURIComponent(c)); } catch (e: any) { if (e.code === "not_linked" || e.code === "relogin_failed") throw e; continue; }
    const ids = Object.keys(list?.items || {}); if (!ids.length) continue;
    found.push(c);
    let todo = ids.slice();
    while (todo.length) {
      const batch = todo.slice(0, 60); todo = todo.slice(60);
      const r = await iltFetch("POST", "/get", { paths: batch.map((i) => c + "/" + i) });
      for (const p of Object.keys(r?.docs || {})) docs.push({ col: c, id: p.slice(c.length + 1), data: parse(r.docs[p]?.data) });
      (r?.more || []).forEach((p: string) => todo.push(p.slice(c.length + 1)));
    }
  }
  let blobs: any[] = [];
  try { const b = await iltFetch("GET", "/blobs"); blobs = Array.isArray(b?.items) ? b.items : Object.entries(b?.items || {}).map(([id, m]: any) => ({ id, ...(typeof m === "object" ? m : {}) })); } catch {}
  cache = { at: Date.now(), docs, cols: found, blobs };
  return cache;
}

export default async (req: Request) => {
  const u = await currentUser(req);
  if (!u) return json(req, { error: "سجّل الدخول أولاً" }, 401);
  const url = new URL(req.url);
  if (req.method === "POST" || req.method === "DELETE") {
    if (!can(u, "users")) return json(req, { error: "ربط منصة التزام لمدير النظام فقط" }, 403);
    if (req.method === "DELETE") { await iltUnlink(); cache = null; return json(req, { ok: true }); }
    const b: any = await req.json().catch(() => ({}));
    const r: any = await iltLink(String(b.u || "").trim(), String(b.p || ""), u.email); cache = null;
    return r.ok ? json(req, { ok: true, me: r.me }) : json(req, { error: r.error, pending: !!r.pending }, 400);
  }
  if (!hasPlatform(u, "minutes")) return json(req, { error: "لا تملك صلاحية على محاضر الاستلام" }, 403);
  if (url.searchParams.get("status")) return json(req, { link: await iltStatus() });
  try {
    const fid = url.searchParams.get("file");
    if (fid) {
      const m: any = await iltFetch("GET", "/blob/" + encodeURIComponent(fid) + "/m");
      if (!m?.exists) return json(req, { error: "الملف غير موجود" }, 404);
      const meta = m.meta || {}, parts: Buffer[] = [];
      for (let i = 0; i < (meta.n || 1); i++) parts.push((await iltFetch("GET", "/blob/" + encodeURIComponent(fid) + "/" + i, undefined, true)).buf);
      const name = String(meta.name || fid).replace(/[^\w.\-؀-ۿ ]+/g, "_");
      return new Response(Buffer.concat(parts), { headers: { "content-type": meta.type || "application/octet-stream", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`, "cache-control": "private, max-age=600" } });
    }
    const q = nz(url.searchParams.get("q") || ""), isNum = /^\d+$/.test(q);
    if (q.length < (isNum ? 3 : 2)) return json(req, { items: [], hint: "اكتب 3 أرقام أو حرفين على الأقل" });
    const C = await load();
    const items = C.docs.filter((d) => nz(JSON.stringify(d.data)).includes(q) || nz(d.id).includes(q)).slice(0, 30).map((d) => {
      const fl = flat(d.data).filter(([k]) => !/^(_|id$|uid|by$|etag|ts$)/i.test(k) && !/blob|fileid|bid/i.test(k)).slice(0, 24);
      return { col: d.col, id: d.id, fields: fl, files: files(d.data).slice(0, 24) };
    });
    // ملفات مرفوعة أسماؤها أو معرّفاتها تحتوي الرقم/الاسم ولم تظهر داخل محضر
    const shown = new Set(items.flatMap((i) => i.files.map((f: any) => f.id)));
    const loose = C.blobs.filter((b: any) => !shown.has(b.id) && (nz(b.id).includes(q) || nz(b.name || b.meta?.name).includes(q))).slice(0, 24).map((b: any) => ({ id: b.id, name: b.name || b.meta?.name || b.id, type: b.type || b.meta?.type || "" }));
    return json(req, { items, loose, cols: C.cols, total: C.docs.length });
  } catch (e: any) {
    if (e.code === "not_linked") return json(req, { error: "not_linked" }, 409);
    return json(req, { error: String(e.message || e).slice(0, 200) }, 502);
  }
};

export const config: Config = { path: "/api/minutes", method: ["GET", "POST", "DELETE"] };
