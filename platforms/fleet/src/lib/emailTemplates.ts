import type { ReminderItem } from './alerts';
import { fmtDate } from './dates';
import { computeKpis, type EquipmentView } from './readiness';

export const SIGNATURE = 'Project manager  Eng  Ahmed Zahran';
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const wrap = (title: string, inner: string) => `<!doctype html><html dir="rtl" lang="ar"><body style="margin:0;background:#F7F3EE;font-family:Tahoma,Arial,sans-serif;color:#0F2537">
<div style="max-width:720px;margin:0 auto;padding:16px"><div style="background:#0F2537;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0"><div style="font-size:12px;opacity:.8">EQUIPMENT CONTROL CENTER — السعودية للطاقة · مشاريع منطقة نجران</div><div style="font-size:20px;font-weight:bold;margin-top:4px">${esc(title)}</div></div>
<div style="background:#fff;padding:20px;border:1px solid #dde5ee;border-top:0;border-radius:0 0 10px 10px">${inner}
<hr style="border:0;border-top:1px solid #e5ebf2;margin:20px 0"><div style="font-size:12px;color:#5b6b7d">${esc(SIGNATURE)}<br>ملاحظة: تواريخ TUV المعروضة مأخوذة من السجل ولم يتم التحقق منها مستقلاً من الجهة المصدرة ما لم يُذكر خلاف ذلك.</div></div></div></body></html>`;

const kpiRow = (label: string, value: string | number, color = '#0F2537') =>
  `<tr><td style="padding:6px 10px;border-bottom:1px solid #eef2f7">${esc(label)}</td><td style="padding:6px 10px;border-bottom:1px solid #eef2f7;font-weight:bold;color:${color};text-align:left">${esc(value)}</td></tr>`;

export interface ReportEmail {
  subject: string;
  html: string;
  text: string;
}

export function buildDailyReport(views: EquipmentView[], date: string, kind: 'daily' | 'weekly' | 'monthly' = 'daily'): ReportEmail {
  const k = computeKpis(views);
  const title = kind === 'daily' ? `التقرير اليومي لحالة المعدات — ${fmtDate(date)}` : kind === 'weekly' ? `التقرير الأسبوعي لحالة المعدات — ${fmtDate(date)}` : `التقرير الشهري لحالة المعدات — ${fmtDate(date)}`;
  const actions: string[] = [];
  const list = (arr: EquipmentView[]) => arr.map((v) => v.e.np_number).join('، ');
  const expired = views.filter((v) => v.tuv.status === 'expired');
  const noRec = views.filter((v) => v.tuv.status === 'no_record');
  const soon = views.filter((v) => v.tuv.days !== null && v.tuv.days >= 0 && v.tuv.days <= 90);
  const blocked = views.filter((v) => v.readiness.level === 'blocked');
  const noUpdate = views.filter((v) => !v.updatedToday);
  if (expired.length) actions.push(`مراجعة المعدات ذات الشهادات المنتهية قبل التشغيل: ${list(expired)}`);
  if (noRec.length) actions.push(`استكمال سجل TUV للمعدات: ${list(noRec)}`);
  if (soon.length) actions.push(`جدولة الفحص للمعدات التي تنتهي شهادتها خلال 90 يوماً: ${list(soon)}`);
  if (views.filter((v) => v.openSafety.length).length) actions.push('إغلاق ملاحظات السلامة المفتوحة');
  if (noUpdate.length) actions.push(`طلب تحديث موقف ${noUpdate.length} معدة لم تُحدَّث اليوم`);

  const rows = [
    kpiRow('إجمالي المعدات', k.total),
    kpiRow('الجاهزة للعمل', k.ready, '#18A76B'),
    kpiRow('قيد العمل', k.working, '#1A3550'),
    kpiRow('المتوقفة / غير الجاهزة', k.stopped, '#E5484D'),
    kpiRow('تحت الصيانة', k.maintenance, '#F59E0B'),
    kpiRow('شهادات TUV المنتهية', k.tuvExpired, '#E5484D'),
    kpiRow('تنتهي خلال 30 يوماً', k.exp30, '#F59E0B'),
    kpiRow('تنتهي خلال 90 يوماً', k.exp90, '#F59E0B'),
    kpiRow('دون سجل/شهادة TUV', k.noRecord, '#E5484D'),
    kpiRow('تحتاج تحديث موقع/موقف', k.unknownLocation + k.staleLocation),
    kpiRow('لم تُحدَّث اليوم', k.notUpdatedToday),
  ].join('');

  let detail = '';
  if (kind !== 'daily') {
    const tr = views
      .map((v) => `<tr><td style="padding:4px 8px;border-bottom:1px solid #eef2f7">${esc(v.e.np_number)}</td><td style="padding:4px 8px;border-bottom:1px solid #eef2f7">${esc(v.e.description)}</td><td style="padding:4px 8px;border-bottom:1px solid #eef2f7">${esc(v.tuv.expiry ?? '—')}</td><td style="padding:4px 8px;border-bottom:1px solid #eef2f7">${esc(v.tuv.days ?? '—')}</td><td style="padding:4px 8px;border-bottom:1px solid #eef2f7">${esc(v.tuv.status)}</td><td style="padding:4px 8px;border-bottom:1px solid #eef2f7">${esc(v.e.operational_status)}</td></tr>`)
      .join('');
    detail = `<h3 style="margin:18px 0 6px">تفاصيل المعدات</h3><table style="width:100%;border-collapse:collapse;font-size:12px"><tr style="background:#f1f5f9"><th style="padding:6px 8px;text-align:right">NP#</th><th style="text-align:right">الوصف</th><th style="text-align:right">انتهاء TUV</th><th style="text-align:right">الأيام</th><th style="text-align:right">حالة TUV</th><th style="text-align:right">الحالة التشغيلية</th></tr>${tr}</table>`;
  }
  const html = wrap(title, `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>${actions.length ? `<h3 style="margin:18px 0 6px">الإجراءات المطلوبة</h3><ul style="padding-inline-start:18px;line-height:1.9">${actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '<p style="color:#18A76B">لا توجد إجراءات عاجلة.</p>'}${detail}`);
  const text = [title, '', `إجمالي المعدات: ${k.total}`, `الجاهزة: ${k.ready}`, `المتوقفة/غير الجاهزة: ${k.stopped}`, `تحت الصيانة: ${k.maintenance}`, `TUV منتهية: ${k.tuvExpired}`, `TUV تنتهي خلال 90 يوماً: ${k.exp90}`, `دون سجل TUV: ${k.noRecord}`, '', 'الإجراءات المطلوبة:', ...actions.map((a) => `- ${a}`), '', SIGNATURE].join('\n');
  return { subject: title, html, text };
}

export function buildReminderDigest(items: ReminderItem[], date: string): ReportEmail {
  const title = `تنبيهات المعدات — ${fmtDate(date)} (${items.length})`;
  const groups: Record<string, ReminderItem[]> = {};
  for (const i of items) (groups[i.type] ??= []).push(i);
  const label: Record<string, string> = { tuv_expiry: 'اقتراب انتهاء شهادة TUV', tuv_expired: 'شهادات TUV منتهية', missing_documents: 'مستندات/سجلات ناقصة', maintenance: 'الصيانة', inspection: 'الفحص الدوري', safety: 'ملاحظات سلامة مفتوحة', driver_update: 'تحديثات السائقين' };
  const body = Object.entries(groups)
    .map(([t, arr]) => `<h3 style="margin:16px 0 6px">${esc(label[t] ?? t)} (${arr.length})</h3><ul style="padding-inline-start:18px;line-height:1.8">${arr.map((i) => `<li><b>${esc(i.np)}</b> — ${esc(i.description)} — ${esc(i.detail)}</li>`).join('')}</ul>`)
    .join('');
  const text = [title, ...Object.entries(groups).flatMap(([t, arr]) => ['', label[t] ?? t, ...arr.map((i) => `- ${i.np} ${i.description}: ${i.detail}`)]), '', SIGNATURE].join('\n');
  return { subject: title, html: wrap(title, body), text };
}

export function buildTestEmail(date: string): ReportEmail {
  const title = 'رسالة اختبار — نظام تنبيهات المعدات';
  return { subject: title, html: wrap(title, `<p>هذه رسالة اختبار للتأكد من إعدادات البريد (${esc(date)}). إذا وصلتك فالإرسال يعمل.</p>`), text: `${title}\n${SIGNATURE}` };
}
