import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { currentUser, canEdit, json, cors } from "../lib/auth.mts";

// قراءة بطاقات العمال (عامل مشارك / إقامة / TUV) من صورة أو PDF أو نص: الرقم والاسم وتاريخ الانتهاء. لا يكتب شيئاً.
const TYPES: Record<string, string> = { shared: "بطاقة «عامل مشارك» (هوية مقاول الشركة السعودية للكهرباء، بشريط أزرق أو أحمر)", iqama: "الإقامة (هوية مقيم)", tuv: "شهادة/بطاقة TUV (تشغيل معدات أو سلامة)", sceco: "بطاقة سكيكو SCECO (بطاقة تصريح مقاول صفراء اللون Contractor Authorization Card؛ البطاقة الزرقاء أو الحمراء هي عامل مشارك)" };
const TOOL = {
  name: "cards", description: "البطاقات المقروءة، صف لكل عامل/بطاقة.",
  input_schema: { type: "object" as const, properties: { rows: { type: "array", items: { type: "object", properties: {
    emp: { type: ["string", "null"], description: "رقم الموظف عند الشركة إن ظهر (مثل S-1156 أو I-204)" },
    iqama: { type: ["string", "null"], description: "رقم الإقامة أو الهوية (10 أرقام عادة)" },
    cardNo: { type: ["string", "null"], description: "رقم البطاقة/الشهادة نفسها" },
    name: { type: ["string", "null"], description: "اسم العامل كما هو مكتوب" },
    expiry: { type: ["string", "null"], description: "تاريخ الانتهاء ميلادياً بصيغة YYYY-MM-DD" },
    expiryHijri: { type: ["string", "null"], description: "تاريخ الانتهاء الهجري كما هو مكتوب إن وُجد" },
  } } }, notes: { type: "string" } }, required: ["rows"] },
};

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const u = await currentUser(req);
  if (!u) return json(req, { error: "سجّل الدخول أولاً" }, 401);
  if (!canEdit(u, "safety")) return json(req, { error: "يحتاج صلاحية «تعديل» على بطاقات السلامة" }, 403);
  let b: any; try { b = await req.json(); } catch { return json(req, { error: "طلب غير صالح" }, 400); }
  const type = TYPES[b.type] ? b.type : "shared";
  const content: any[] = [];
  if (b.kind === "pdf" && b.data) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b.data } });
  else if (b.kind === "image" && b.data && /^image\/(png|jpeg|webp|gif)$/.test(b.media_type || "")) content.push({ type: "image", source: { type: "base64", media_type: b.media_type, data: b.data } });
  else if (b.kind === "text" && b.text) content.push({ type: "text", text: "النص:\n" + String(b.text).slice(0, 40000) });
  else return json(req, { error: "أرفق صورة أو PDF أو الصق نصاً" }, 400);
  content.push({ type: "text", text: `المستند يحتوي ${TYPES[type]} لعامل أو أكثر. استخرج لكل بطاقة: رقم الموظف إن وُجد، رقم الإقامة/الهوية، رقم البطاقة، الاسم، وتاريخ الانتهاء.
- لا تخترع قيماً؛ اترك الحقل null إن لم يظهر بوضوح.
- إن كان التاريخ هجرياً فقط فاكتبه في expiryHijri، وحوّله للميلادي في expiry فقط إن كنت متأكداً.
- الأرقام كما هي بلا مسافات ومع الأصفار البادئة.` });
  if (!process.env.ANTHROPIC_BASE_URL && !process.env.ANTHROPIC_API_KEY) return json(req, { error: "المساعد الذكي غير متاح حالياً" }, 503);
  try {
    const res = await new Anthropic().messages.create({ model: Netlify.env.get("HUB_AI_MODEL") || "claude-sonnet-5-5", max_tokens: 8000, tools: [TOOL], tool_choice: { type: "tool", name: "cards" }, messages: [{ role: "user", content }] });
    const t: any = res.content.find((x: any) => x.type === "tool_use");
    return json(req, { rows: Array.isArray(t?.input?.rows) ? t.input.rows : [], notes: t?.input?.notes || "" });
  } catch (e) { return json(req, { error: "تعذّر القراءة: " + String((e as Error).message || e).slice(0, 200) }, 502); }
};

export const config: Config = { path: "/api/card-extract", method: ["POST", "OPTIONS"] };
