import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { currentUser, canEdit, json, cors } from "../lib/auth.mts";

// اقتراح NP# وتاريخ الانتهاء من صورة «استمارة المعدة» أو «شهادة TUV». لا يكتب شيئاً: القيم تُعرض للمراجعة البشرية قبل الحفظ.
// لا يتصل بأي API أو حساب تابع لـ TÜV AUSTRIA.
const KIND: Record<string, string> = {
  registration: "استمارة معدة/مركبة (رخصة سير أو استمارة تسجيل)",
  tuv_certificate: "شهادة فحص TUV لمعدة (Certificate of inspection)",
};
const TOOL = {
  name: "doc", description: "القيم المقروءة من الوثيقة.",
  input_schema: { type: "object" as const, properties: {
    np: { type: ["string", "null"], description: "رقم المعدة NP# كما هو مكتوب مع الأصفار البادئة، أو null" },
    expiry: { type: ["string", "null"], description: "تاريخ الانتهاء ميلادياً YYYY-MM-DD، أو null إن لم يكن واضحاً" },
    notes: { type: "string" },
  }, required: ["np", "expiry"] },
};

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const u = await currentUser(req);
  if (!u) return json(req, { error: "سجّل الدخول أولاً" }, 401);
  if (!canEdit(u, "equipment")) return json(req, { error: "يحتاج صلاحية «تعديل» على منصة المعدات" }, 403);
  if (!process.env.ANTHROPIC_BASE_URL && !process.env.ANTHROPIC_API_KEY) return json(req, { configured: false });
  let b: any; try { b = await req.json(); } catch { return json(req, { error: "طلب غير صالح" }, 400); }
  if (!/^image\/(png|jpeg|webp|gif)$/.test(b.media_type || "") || typeof b.data !== "string" || b.data.length > 7_500_000) return json(req, { error: "صورة فقط (حتى 5 ميجا)" }, 400);
  const kind = KIND[b.kind] ? b.kind : "registration";
  try {
    const res = await new Anthropic().messages.create({
      model: Netlify.env.get("HUB_AI_MODEL") || "claude-sonnet-5-5", max_tokens: 1000,
      tools: [TOOL], tool_choice: { type: "tool", name: "doc" },
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: b.media_type, data: b.data } },
        { type: "text", text: `الصورة: ${KIND[kind]}. استخرج رقم المعدة NP# (إن ظهر) وتاريخ الانتهاء. لا تخمّن؛ اترك null عند عدم الوضوح. التواريخ في الوثائق غالباً يوم-شهر-سنة.` },
      ] }],
    });
    const t: any = res.content.find((x: any) => x.type === "tool_use");
    const exp = typeof t?.input?.expiry === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.input.expiry) ? t.input.expiry : null;
    return json(req, { configured: true, np: t?.input?.np ? String(t.input.np).trim() : null, expiry: exp, notes: t?.input?.notes || "" });
  } catch (e) { return json(req, { error: "تعذّر القراءة: " + String((e as Error).message || e).slice(0, 200) }, 502); }
};

export const config: Config = { path: "/api/fleet-doc-extract", method: ["POST", "OPTIONS"] };
