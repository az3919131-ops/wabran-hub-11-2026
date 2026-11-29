import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

// ربط منصة الوبران بمنصة «محاضر الاستلام» (التزام: iltizam-najran.netlify.app).
// حساب واحد للبوابة (يُفضَّل حساب «مشاهد» مخصص) يضبطه مدير النظام؛ اسم المستخدم وكلمة المرور والجلسة
// تُحفظ مشفّرة على الخادم فقط. تُعاد الجلسة نفسها ولا يُعاد الدخول إلا عند انتهائها (التزام يسمح بجلسة واحدة للحساب).
export const ILT = "https://iltizam-najran.netlify.app/api";
const KEY = "iltlink:hub";
const store = () => getStore({ name: "wabran-auth", consistency: "strong" });
const k = () => crypto.createHash("sha256").update(String(Netlify.env.get("AUTH_SECRET")) + "|iltizam").digest();
const enc = (o: unknown) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k(), iv); const d = Buffer.concat([c.update(JSON.stringify(o), "utf8"), c.final()]); return Buffer.concat([iv, c.getAuthTag(), d]).toString("base64"); };
const dec = (s: string) => { const b = Buffer.from(s, "base64"), d = crypto.createDecipheriv("aes-256-gcm", k(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")); };
const FP = { tz: "Asia/Riyadh", lang: "ar", scr: "1920x1080", touch: false };

async function login(u: string, p: string) {
  const r = await fetch(`${ILT}/auth/login`, { method: "POST", headers: { "content-type": "application/json", "user-agent": "WabranHub/1.0 (server)" }, body: JSON.stringify({ u, p, fp: FP }), signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r) return { ok: false, error: "تعذّر الاتصال بمنصة التزام" };
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: j?.error?.message || "اسم المستخدم أو كلمة المرور غير صحيحة في منصة التزام" };
  if (j?.pending) return { ok: false, pending: true, error: "الحساب مفتوح على جهاز آخر؛ وُجّه طلب موافقة لمدير النظام في التزام. وافق عليه ثم أعد الربط." };
  const cookies = ((r.headers as any).getSetCookie?.() || []).map((c: string) => c.split(";")[0]).filter(Boolean);
  if (!cookies.length) return { ok: false, error: "لم تُرجع منصة التزام جلسة دخول" };
  return { ok: true, cookie: cookies.join("; "), me: j?.me ? { name: j.me.name || j.me.u || u, role: j.me.role || "" } : { name: u, role: "" } };
}

export async function iltLink(u: string, p: string, by: string) {
  const r: any = await login(u, p);
  if (!r.ok) return r;
  await store().set(KEY, enc({ u, p, cookie: r.cookie, me: r.me, by, at: new Date().toISOString() }));
  return { ok: true, me: r.me };
}
export async function iltUnlink() { await store().delete(KEY); }
export async function iltStatus() {
  const raw = await store().get(KEY); if (!raw) return null;
  try { const c = dec(String(raw)); return { user: c.u, name: c.me?.name || c.u, role: c.me?.role || "", at: c.at }; } catch { return null; }
}

// طلب لمنصة التزام بجلسة البوابة؛ عند انتهاء الجلسة يعاد الدخول مرة واحدة
export async function iltFetch(method: string, path: string, body?: unknown, raw = false): Promise<any> {
  const s = await store().get(KEY); if (!s) throw Object.assign(new Error("not_linked"), { code: "not_linked" });
  let c: any = dec(String(s));
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(ILT + path, { method, headers: { cookie: c.cookie, "user-agent": "WabranHub/1.0 (server)", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    if (r.status === 401 && attempt === 0) {
      const l: any = await login(c.u, c.p);
      if (!l.ok) throw Object.assign(new Error(l.error), { code: "relogin_failed" });
      c = { ...c, cookie: l.cookie }; await store().set(KEY, enc(c)); continue;
    }
    if (!r.ok) throw Object.assign(new Error(`التزام ${r.status}`), { code: "http_" + r.status });
    return raw ? { buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get("content-type") || "" } : r.json();
  }
}
