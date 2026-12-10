/**
 * Equipment documents deck (pattern of the safety-cards platform):
 *  - HTML slides 1280×720 opened in a new window (opened synchronously with the click, filled when images are ready,
 *    then location.replace(blob URL) so the navigation script runs);
 *  - PowerPoint (pptxgenjs) with the same content.
 * Slides: cover · executive summary · one slide per equipment (NP#, description, five statuses, registration + TUV images) · recommendations.
 * Signature on every slide: Project manager  Eng  Ahmed Zahran.
 */
import type { EquipmentDocument } from '../data/types';
import { AVAILABILITY, INSP_STATUS, MAINT_STATUS, VERIFICATION } from '../i18n/labels';
import { DOC_KINDS, DOC_KIND_LABEL, expiryText, summarizeSlots, type DocKind, type DocSlot, type ExpiryState } from './docs';
import type { EquipmentView } from './readiness';
import { todayInRiyadh } from './dates';

export const DECK_SIGNATURE = 'Project manager  Eng  Ahmed Zahran';
export const COMPANY_AR = 'شركة ناصر مانع الوبران وشركاه';
export const CLIENT_AR = 'السعودية للطاقة — مشاريع منطقة نجران';

interface DeckRow {
  v: EquipmentView;
  slots: Record<DocKind, DocSlot>;
}
export interface DeckOpts {
  title: string;
  filterNote?: string;
  rows: DeckRow[];
  lang: 'ar' | 'en';
  fileUrl?: (d: EquipmentDocument) => Promise<string | null>;
}

let fileUrlImpl: ((d: EquipmentDocument) => Promise<string | null>) | null = null;
/** Registered once by the app (keeps this module free of React). */
export function setDeckFileResolver(f: (d: EquipmentDocument) => Promise<string | null>) {
  fileUrlImpl = f;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const cls: Record<ExpiryState, 'bad' | 'warn' | 'ok' | 'none'> = { expired: 'bad', today: 'bad', d7: 'bad', d30: 'warn', valid: 'ok', no_date: 'none' };
const L = (m: Record<string, { ar: string; en: string }>, k: string) => m[k]?.ar ?? k;
const dmy = (ymd: string | null) => (ymd ? ymd.split('-').reverse().join('/') : '—');
const isPdf = (d: EquipmentDocument | null) => !!d && (/pdf/i.test(d.mime_type ?? '') || /\.pdf$/i.test(d.file_name));

async function toDataUrl(u: string): Promise<string | null> {
  try {
    const b = await (await fetch(u)).blob();
    return await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => res(null);
      fr.readAsDataURL(b);
    });
  } catch {
    return null;
  }
}

/** Loads the images of every box (6 at a time). PDFs are shown as a labelled placeholder. */
async function loadImages(rows: DeckRow[], fileUrl: DeckOpts['fileUrl']): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const jobs: EquipmentDocument[] = [];
  for (const r of rows) for (const k of DOC_KINDS) if (r.slots[k].doc && !isPdf(r.slots[k].doc)) jobs.push(r.slots[k].doc!);
  const resolve = fileUrl ?? fileUrlImpl;
  if (!resolve) return out;
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const d = jobs[i++];
      const u = await resolve(d).catch(() => null);
      const data = u ? await toDataUrl(u) : null;
      if (data) out.set(d.id, data);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

function counts(rows: DeckRow[]) {
  const s = summarizeSlots(rows.map((r) => r.slots));
  const hold = rows.filter((r) => r.v.openSafety.some((x) => x.severity === 'critical')).length;
  const ready = rows.filter((r) => r.v.availability === 'ready').length;
  const blocked = rows.filter((r) => r.v.readiness.level === 'blocked').length;
  return { s, hold, ready, blocked, total: rows.length };
}

const CSS = `*{box-sizing:border-box}html,body{margin:0;background:#1d2733;font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;color:#1E293B}
.stage{position:fixed;inset:0 0 56px;display:grid;place-items:center}.sl{position:absolute;width:1280px;height:720px;background:#fff;display:none;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.4);transform-origin:center}.sl.on{display:block}
.hd{height:84px;background:#0F2537;color:#F7F3EE;display:flex;align-items:center;justify-content:space-between;padding:0 34px;border-bottom:5px solid #F37021}.hd .co{display:flex;align-items:center;gap:14px}.hd img{height:58px;background:#fff;border-radius:8px;padding:4px}.hd b{font-size:20px}.hd small{display:block;color:#C89B6E;font-size:13px}.hd .cl{text-align:left;font-weight:700;font-size:17px}.hd .cl small{font-weight:400}
.bd{padding:22px 40px}.ft{position:absolute;inset:auto 0 0;height:40px;background:#F7F3EE;display:flex;align-items:center;justify-content:space-between;padding:0 30px;font-size:13px;color:#64748B}.ft .sg{direction:ltr;white-space:pre;font-weight:700;color:#0F2537}
h2{margin:0 0 6px;font-size:30px;color:#0F2537}.sub{color:#64748B;margin:0 0 14px}
.kp{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:14px 0}.kp div{border:1px solid #E2E8F0;border-radius:12px;padding:12px;border-top:5px solid #C89B6E}.kp b{display:block;font-size:34px;color:#0F2537}.kp span{color:#64748B;font-size:14px}
.box{border:1px solid #E2E8F0;border-radius:12px;padding:12px 16px;margin-top:10px}.row{display:grid;grid-template-columns:170px 1fr;gap:12px;align-items:center;margin:8px 0}.bar{display:flex;height:26px;border-radius:7px;overflow:hidden;background:#EEF2F6}.bar i{display:grid;place-items:center;color:#fff;font-style:normal;font-size:12.5px;font-weight:700;min-width:24px}
i.bad,.pl.bad{background:#C62B22}i.warn,.pl.warn{background:#F37021}i.ok,.pl.ok{background:#0E8A5F}i.none,.pl.none{background:#94A3B8}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;border-bottom:2px solid #F7F3EE;padding-bottom:10px}.np{font-size:34px;font-weight:700;color:#0F2537;direction:ltr}.ds{font-size:18px;font-weight:600}.lc{font-size:13px;color:#64748B;margin-top:4px}
.st{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:10px 0}.st div{background:#F7F3EE;border-radius:10px;padding:8px 10px}.st span{display:block;font-size:12px;color:#64748B}.st b{font-size:15px}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:18px}.tile{border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;border-top:6px solid #94A3B8}.tile.bad{border-top-color:#C62B22}.tile.warn{border-top-color:#F37021}.tile.ok{border-top-color:#0E8A5F}
.tl{display:flex;justify-content:space-between;padding:8px 14px;font-weight:700;color:#0F2537}.im{height:248px;margin:0 12px;border-radius:10px;background:#F7F3EE;display:grid;place-items:center;overflow:hidden}.im img{max-width:100%;max-height:100%;object-fit:contain}.ph{color:#94A3B8;font-size:16px;text-align:center}
.tf{display:flex;justify-content:space-between;align-items:center;padding:10px 14px}.pl{color:#fff;border-radius:99px;padding:4px 14px;font-size:14px;font-weight:700}.hold{background:#C62B22;color:#fff;border-radius:8px;padding:6px 12px;font-weight:700}
.cover{background:#0F2537;color:#F7F3EE}.cv-bg{position:absolute;inset:0;opacity:.9}.cv-bg svg{width:100%;height:100%}.cover::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(15,37,55,.1),rgba(15,37,55,.92) 60%)}.cv{position:absolute;inset:0;z-index:2;padding:50px 64px;display:flex;flex-direction:column;align-items:flex-start}
.cv .lg{display:flex;align-items:center;gap:16px;margin-bottom:auto}.cv .lg img{height:80px;background:#fff;border-radius:10px;padding:6px}.cv .kick{color:#F37021;font-weight:700;font-size:20px}.cv h1{font-size:54px;margin:6px 0;color:#fff}.cv p{color:#C89B6E;font-size:19px;margin:0 0 20px}.cv .by{direction:ltr;white-space:pre;font-weight:700;color:#F7F3EE;margin-top:20px}
ul.rec{font-size:20px;line-height:1.9}
.ctl{position:fixed;inset:auto 0 0;height:56px;display:flex;align-items:center;justify-content:center;gap:8px;background:#0F2537;color:#F7F3EE;font-size:14px;font-family:inherit}.ctl button{background:#1A3550;color:#F7F3EE;border:1px solid #2B4A6B;border-radius:8px;padding:7px 14px;font:inherit;cursor:pointer}.ctl .pri{background:#F37021;border-color:#F37021}.ctl span{min-width:80px;text-align:center}
@page{size:1280px 720px;margin:0}@media print{.ctl{display:none}.stage{position:static;display:block}.sl{position:relative;display:block!important;transform:none!important;box-shadow:none;break-after:page}html,body{background:#fff}}`;

const JS = `(function(){var s=[].slice.call(document.querySelectorAll('.sl')),i=0,c=document.getElementById('cn');
function fit(){var k=Math.min(innerWidth/1300,(innerHeight-70)/740);s.forEach(function(x){x.style.transform='scale('+k+')'})}
function go(n){i=Math.max(0,Math.min(s.length-1,n));s.forEach(function(x,j){x.classList.toggle('on',j===i)});c.textContent=(i+1)+' / '+s.length}
document.getElementById('nx').onclick=function(){go(i+1)};document.getElementById('pv').onclick=function(){go(i-1)};
document.getElementById('fs').onclick=function(){document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()};
document.getElementById('pr').onclick=function(){print()};
document.getElementById('px').onclick=function(){try{opener.__fleetPptx();}catch(e){alert('افتح العرض من المنصة ثم أعد المحاولة.')}};
addEventListener('keydown',function(e){if(e.key==='ArrowLeft'||e.key===' '||e.key==='PageDown')go(i+1);else if(e.key==='ArrowRight'||e.key==='PageUp')go(i-1)});
addEventListener('resize',fit);fit();go(0)})()`;

export function buildDeckHtml(o: DeckOpts, images: Map<string, string>, origin = location.origin): string {
  const { s, hold, ready, blocked, total } = counts(o.rows);
  const today = dmy(todayInRiyadh());
  const nSlides = o.rows.length + 3;
  let n = 0;
  const head = () => `<div class="hd"><div class="co"><img src="${origin}/wabran-logo.png" alt=""><div><b>${COMPANY_AR}</b><small>مركز التحكم بالمعدات ووسائل النقل · فرع نجران</small></div></div><div class="cl">السعودية للطاقة<small style="display:block;color:#C89B6E">مشاريع منطقة نجران</small></div></div>`;
  const foot = () => `<div class="ft"><span>${esc(o.title)} · ${today}</span><span class="sg">${DECK_SIGNATURE}</span><span dir="ltr">${++n} / ${nSlides}</span></div>`;
  const bar = (k: DocKind) => {
    const r = s[k];
    const seg: Array<[number, string, string]> = [[r.expired + r.today + r.d7, 'bad', 'منتهية/≤7'], [r.d30, 'warn', '8–30'], [r.valid, 'ok', 'سارية'], [r.noDate, 'none', 'بلا تاريخ']];
    return `<div class="row"><b>${DOC_KIND_LABEL[k].ar}</b><div class="bar">${seg.filter((x) => x[0]).map((x) => `<i class="${x[1]}" style="width:${(x[0] / Math.max(1, total)) * 100}%" title="${x[2]}">${x[0]}</i>`).join('')}</div></div>`;
  };
  const cover = `<section class="sl cover"><div class="cv-bg" id="scene"></div><div class="cv"><div class="lg"><img src="${origin}/wabran-logo.png" alt=""><div><b style="font-size:22px">${COMPANY_AR}</b><div style="color:#C89B6E">${CLIENT_AR}</div></div></div>
    <div class="kick">مركز التحكم بالمعدات ووسائل النقل</div><h1>${esc(o.title)}</h1><p>استمارات المعدات وشهادات TUV · ${today}${o.filterNote ? ' · ' + esc(o.filterNote) : ''}</p>
    <div class="by">${DECK_SIGNATURE}</div></div>${(() => { n++; return ''; })()}</section>`;
  const summary = `<section class="sl">${head()}<div class="bd"><h2>الملخص التنفيذي</h2><p class="sub">محسوب من البيانات الفعلية بتاريخ الرياض اليوم. تاريخ TUV المسجل لم يُتحقق منه مستقلاً ما لم يُذكر خلاف ذلك.</p>
    <div class="kp"><div><b>${total}</b><span>معدة في هذا التقرير</span></div><div><b>${ready}</b><span>جاهزة بلا موانع</span></div><div><b>${blocked}</b><span>محجوبة عن التشغيل</span></div><div><b>${hold}</b><span>Safety Hold</span></div><div><b>${s.tuv_certificate.expired}</b><span>TUV منتهية</span></div></div>
    <div class="box">${DOC_KINDS.map(bar).join('')}<div style="font-size:13px;color:#64748B">مرفقات ناقصة: استمارة ${s.registration.missingFile} · شهادة TUV ${s.tuv_certificate.missingFile}</div></div></div>${foot()}</section>`;
  const tile = (r: DeckRow, k: DocKind) => {
    const sl = r.slots[k];
    const img = sl.doc ? (isPdf(sl.doc) ? `<div class="ph">📄 PDF مرفق<br><small>${esc(sl.doc.file_name)}</small></div>` : images.get(sl.doc.id) ? `<img src="${images.get(sl.doc.id)}" alt="">` : `<div class="ph">تعذر تحميل الصورة</div>`) : `<div class="ph">لا يوجد مرفق</div>`;
    return `<div class="tile ${cls[sl.state]}"><div class="tl"><span>${DOC_KIND_LABEL[k].ar}</span><span>${dmy(sl.expiry)}</span></div><div class="im">${img}</div><div class="tf"><span>الانتهاء: <b>${dmy(sl.expiry)}</b></span><span class="pl ${cls[sl.state]}">${expiryText(sl.days, 'ar')}</span></div></div>`;
  };
  const per = o.rows.map((r) => {
    const v = r.v;
    const loc = v.location.loc ? `${esc(v.location.loc.place_text ?? v.site?.name ?? '')} · ${esc(v.location.loc.reported_at.slice(0, 16).replace('T', ' '))}${v.location.freshness === 'stale' ? ' · قديم' : ''}` : 'آخر موقع: غير متوفر';
    return `<section class="sl">${head()}<div class="bd"><div class="top"><div><div class="np">NP# ${esc(v.e.np_number)}</div><div class="ds">${esc(v.e.description)}</div><div class="lc">📍 ${loc}</div></div>${v.openSafety.some((x) => x.severity === 'critical') ? '<span class="hold">Safety Hold</span>' : ''}</div>
      <div class="st"><div><span>انتهاء TUV</span><b>${v.tuv.expiry ? dmy(v.tuv.expiry) : 'بلا تاريخ صالح'}</b></div><div><span>التحقق من الشهادة</span><b>${L(VERIFICATION, v.tuv.verification === 'none' ? 'not_independently_verified' : v.tuv.verification)}</b></div><div><span>الفحص</span><b>${L(INSP_STATUS, v.inspection.status)}</b></div><div><span>الصيانة</span><b>${L(MAINT_STATUS, v.maintenance.status)}</b></div><div><span>الجاهزية التشغيلية</span><b>${L(AVAILABILITY, v.availability)}</b></div></div>
      <div class="tiles">${tile(r, 'registration')}${tile(r, 'tuv_certificate')}</div></div>${foot()}</section>`;
  }).join('');
  const recs = [
    s.tuv_certificate.expired ? `<li>${s.tuv_certificate.expired} معدة بشهادة TUV <b>منتهية</b>: لا تشغيل قبل مراجعة موثقة من مسؤول مخوّل.</li>` : '',
    s.tuv_certificate.noDate ? `<li>${s.tuv_certificate.noDate} معدة بلا تاريخ TUV صالح (NO RECORD / -): الحصول على الشهادة وتسجيلها.</li>` : '',
    s.registration.expired + s.registration.today + s.registration.d7 ? `<li>${s.registration.expired + s.registration.today + s.registration.d7} استمارة منتهية أو تنتهي خلال 7 أيام: البدء بالتجديد.</li>` : '',
    `<li>إرفاق الوثائق الناقصة: استمارة ${s.registration.missingFile} · شهادة ${s.tuv_certificate.missingFile}.</li>`,
    hold ? `<li>${hold} معدة تحت Safety Hold: إغلاق الملاحظات بدليل معالجة، ثم قرار جاهزية منفصل.</li>` : '',
    '<li>التحقق المستقل من الشهادات مع الجهة المصدرة قبل الاعتماد عليها في قرار التشغيل.</li>',
  ].join('');
  const close = `<section class="sl">${head()}<div class="bd"><h2>التوصيات</h2><ul class="rec">${recs}</ul></div>${foot()}</section>`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&display=swap"><style>${CSS}</style><script src="${origin}/scene.js"></script></head>
<body><main class="stage">${cover}${summary}${per}${close}</main>
<nav class="ctl"><button id="pv" type="button">→ السابق</button><span id="cn" dir="ltr"></span><button id="nx" type="button">التالي ←</button><button id="fs" type="button">ملء الشاشة</button><button id="pr" class="pri" type="button">طباعة / حفظ PDF</button><button id="px" type="button">تصدير PowerPoint</button></nav>
<script>try{document.getElementById('scene').innerHTML=window.NJ?NJ.scene('dk'):''}catch(e){}${JS}</script></body></html>`;
}

/** Opens the deck. The window is opened synchronously with the click (pop-up blockers), then filled. */
export async function openPresentation(o: DeckOpts): Promise<void> {
  const w = window.open('', '_blank');
  if (!w) {
    alert('اسمح بالنوافذ المنبثقة لفتح العرض.');
    return;
  }
  w.document.write('<p dir="rtl" style="font-family:Tahoma;padding:30px">جارٍ تجهيز العرض وتحميل صور الوثائق…</p>');
  (window as unknown as { __fleetPptx: () => void }).__fleetPptx = () => void exportPptx(o);
  const images = await loadImages(o.rows, o.fileUrl);
  const html = buildDeckHtml(o, images);
  w.location.replace(URL.createObjectURL(new Blob([html], { type: 'text/html' })));
}

export async function exportPptx(o: DeckOpts): Promise<void> {
  const [{ default: PptxGenJS }, images] = await Promise.all([import('pptxgenjs'), loadImages(o.rows, o.fileUrl)]);
  const { s, hold, ready, blocked, total } = counts(o.rows);
  const C = { navy: '0F2537', orange: 'F37021', sand: 'C89B6E', clay: 'F7F3EE', red: 'C62B22', green: '0E8A5F', gray: '94A3B8', mut: '64748B' };
  const tone: Record<ExpiryState, string> = { expired: C.red, today: C.red, d7: C.red, d30: C.orange, valid: C.green, no_date: C.gray };
  const F = 'Tahoma';
  const R = { fontFace: F, rtlMode: true, align: 'right' as const };
  const pp = new PptxGenJS();
  pp.layout = 'LAYOUT_WIDE';
  pp.rtlMode = true;
  pp.title = o.title;
  pp.author = DECK_SIGNATURE;
  pp.company = COMPANY_AR;
  const W = 13.333;
  const H = 7.5;
  const nTotal = o.rows.length + 3;
  const logo = await toDataUrl('/wabran-logo.png');
  const today = dmy(todayInRiyadh());
  let no = 0;
  const frame = () => {
    const sl = pp.addSlide();
    no++;
    sl.addShape(pp.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.9, fill: { color: C.navy }, line: { color: C.navy } });
    sl.addShape(pp.ShapeType.rect, { x: 0, y: 0.9, w: W, h: 0.05, fill: { color: C.orange }, line: { color: C.orange } });
    if (logo) sl.addImage({ data: logo, x: 12.35, y: 0.12, w: 0.7, h: 0.62, sizing: { type: 'contain', w: 0.7, h: 0.62 } });
    sl.addText(COMPANY_AR, { ...R, x: 6.5, y: 0.15, w: 5.7, h: 0.6, fontSize: 15, bold: true, color: C.clay, valign: 'middle' });
    sl.addText('السعودية للطاقة — مشاريع منطقة نجران', { ...R, align: 'left', x: 0.4, y: 0.15, w: 4.5, h: 0.6, fontSize: 12, color: C.sand, valign: 'middle' });
    sl.addShape(pp.ShapeType.rect, { x: 0, y: H - 0.42, w: W, h: 0.42, fill: { color: C.clay }, line: { color: C.clay } });
    sl.addText(`${o.title} · ${today}`, { ...R, x: 7.5, y: H - 0.42, w: 5.4, h: 0.42, fontSize: 10, color: C.mut, valign: 'middle' });
    sl.addText(DECK_SIGNATURE, { fontFace: F, x: 4, y: H - 0.42, w: 5, h: 0.42, fontSize: 11, bold: true, color: C.navy, align: 'center', valign: 'middle' });
    sl.addText(`${no} / ${nTotal}`, { fontFace: F, x: 0.4, y: H - 0.42, w: 1.5, h: 0.42, fontSize: 10, color: C.mut, align: 'left', valign: 'middle' });
    return sl;
  };
  // cover
  {
    const sl = pp.addSlide();
    no++;
    sl.background = { color: C.navy };
    if (logo) sl.addImage({ data: logo, x: 11.6, y: 0.5, w: 1.2, h: 1.04, sizing: { type: 'contain', w: 1.2, h: 1.04 } });
    sl.addText(COMPANY_AR, { ...R, x: 5, y: 0.6, w: 6.4, h: 0.5, fontSize: 18, bold: true, color: C.clay });
    sl.addText(CLIENT_AR, { ...R, x: 5, y: 1.1, w: 6.4, h: 0.4, fontSize: 13, color: C.sand });
    sl.addText('مركز التحكم بالمعدات ووسائل النقل', { ...R, x: 3, y: 2.4, w: 9.8, h: 0.5, fontSize: 18, bold: true, color: C.orange });
    sl.addText(o.title, { ...R, x: 3, y: 2.9, w: 9.8, h: 1.2, fontSize: 38, bold: true, color: 'FFFFFF' });
    sl.addText(`استمارات المعدات وشهادات TUV · ${today}${o.filterNote ? ' · ' + o.filterNote : ''}`, { ...R, x: 3, y: 4.1, w: 9.8, h: 0.5, fontSize: 14, color: C.sand });
    sl.addText(DECK_SIGNATURE, { fontFace: F, x: 3, y: 6.3, w: 9.8, h: 0.5, fontSize: 14, bold: true, color: C.clay, align: 'right' });
  }
  // summary (native chart)
  {
    const sl = frame();
    sl.addText('الملخص التنفيذي', { ...R, x: 0.6, y: 1.1, w: 12.1, h: 0.6, fontSize: 26, bold: true, color: C.navy });
    const kp: Array<[number, string]> = [[total, 'معدة'], [ready, 'جاهزة بلا موانع'], [blocked, 'محجوبة'], [hold, 'Safety Hold'], [s.tuv_certificate.expired, 'TUV منتهية']];
    kp.forEach(([v, l], i) => {
      const x = 12.7 - (i + 1) * 2.45;
      sl.addShape(pp.ShapeType.roundRect, { x, y: 1.85, w: 2.3, h: 1.1, fill: { color: 'FFFFFF' }, line: { color: 'E2E8F0' }, rectRadius: 0.08 });
      sl.addText([{ text: String(v), options: { fontSize: 26, bold: true, color: C.navy, breakLine: true } }, { text: l, options: { fontSize: 11, color: C.mut } }], { ...R, x: x + 0.1, y: 1.87, w: 2.1, h: 1.06, valign: 'middle' });
    });
    const labels = DOC_KINDS.map((k) => DOC_KIND_LABEL[k].ar);
    const series = (name: string, f: (k: DocKind) => number) => ({ name, labels, values: DOC_KINDS.map(f) });
    sl.addChart(pp.ChartType.bar, [series('منتهية / ≤7 أيام', (k) => s[k].expired + s[k].today + s[k].d7), series('8–30 يوماً', (k) => s[k].d30), series('سارية', (k) => s[k].valid), series('بلا تاريخ', (k) => s[k].noDate)], {
      x: 0.6, y: 3.2, w: 12.1, h: 3.6, barDir: 'bar', barGrouping: 'stacked', chartColors: [C.red, C.orange, C.green, C.gray], showLegend: true, legendPos: 'b', showValue: true, dataLabelFormatCode: '0;;;', dataLabelColor: 'FFFFFF', catAxisLabelFontFace: F, legendFontFace: F,
    });
  }
  // per equipment
  for (const r of o.rows) {
    const v = r.v;
    const sl = frame();
    sl.addText(`NP# ${v.e.np_number}`, { fontFace: F, x: 8.2, y: 1.05, w: 4.5, h: 0.6, fontSize: 28, bold: true, color: C.navy, align: 'right' });
    sl.addText(v.e.description, { ...R, x: 3, y: 1.6, w: 9.7, h: 0.4, fontSize: 15, bold: true, color: '1E293B' });
    const loc = v.location.loc ? `آخر موقع: ${v.location.loc.place_text ?? v.site?.name ?? ''} · ${v.location.loc.reported_at.slice(0, 16).replace('T', ' ')}${v.location.freshness === 'stale' ? ' · قديم' : ''}` : 'آخر موقع: غير متوفر';
    sl.addText(loc, { ...R, x: 3, y: 1.98, w: 9.7, h: 0.32, fontSize: 11, color: C.mut });
    if (v.openSafety.some((x) => x.severity === 'critical')) sl.addText('Safety Hold', { fontFace: F, x: 0.6, y: 1.15, w: 1.8, h: 0.45, fontSize: 14, bold: true, color: 'FFFFFF', fill: { color: C.red }, align: 'center' });
    const st: Array<[string, string]> = [
      ['انتهاء TUV', v.tuv.expiry ? dmy(v.tuv.expiry) : 'بلا تاريخ صالح'],
      ['التحقق من الشهادة', L(VERIFICATION, v.tuv.verification === 'none' ? 'not_independently_verified' : v.tuv.verification)],
      ['الفحص', L(INSP_STATUS, v.inspection.status)],
      ['الصيانة', L(MAINT_STATUS, v.maintenance.status)],
      ['الجاهزية التشغيلية', L(AVAILABILITY, v.availability)],
    ];
    st.forEach(([l, val], i) => {
      const x = 12.7 - (i + 1) * 2.42;
      sl.addShape(pp.ShapeType.roundRect, { x, y: 2.4, w: 2.32, h: 0.7, fill: { color: C.clay }, line: { color: C.clay }, rectRadius: 0.06 });
      sl.addText([{ text: l, options: { fontSize: 9, color: C.mut, breakLine: true } }, { text: val, options: { fontSize: 11, bold: true, color: '1E293B' } }], { ...R, x: x + 0.05, y: 2.4, w: 2.22, h: 0.7, valign: 'middle' });
    });
    DOC_KINDS.forEach((k, i) => {
      const sl2 = r.slots[k];
      const x = i === 0 ? 6.85 : 0.6;
      const w = 5.85;
      sl.addShape(pp.ShapeType.rect, { x, y: 3.25, w, h: 0.08, fill: { color: tone[sl2.state] }, line: { color: tone[sl2.state] } });
      sl.addText(`${DOC_KIND_LABEL[k].ar} · ${dmy(sl2.expiry)}`, { ...R, x, y: 3.35, w, h: 0.38, fontSize: 13, bold: true, color: C.navy });
      sl.addShape(pp.ShapeType.rect, { x, y: 3.75, w, h: 2.55, fill: { color: C.clay }, line: { color: 'E6DCCD' } });
      const data = sl2.doc ? images.get(sl2.doc.id) : undefined;
      if (data) sl.addImage({ data, x: x + 0.1, y: 3.8, w: w - 0.2, h: 2.45, sizing: { type: 'contain', w: w - 0.2, h: 2.45 } });
      else sl.addText(sl2.doc ? (isPdf(sl2.doc) ? `PDF مرفق: ${sl2.doc.file_name}` : 'تعذر تحميل الصورة') : 'لا يوجد مرفق', { fontFace: F, x, y: 3.75, w, h: 2.55, fontSize: 14, color: C.gray, align: 'center', valign: 'middle' });
      sl.addText(expiryText(sl2.days, 'ar'), { fontFace: F, x, y: 6.4, w, h: 0.4, fontSize: 13, bold: true, color: 'FFFFFF', fill: { color: tone[sl2.state] }, align: 'center' });
    });
  }
  // recommendations
  {
    const sl = frame();
    sl.addText('التوصيات', { ...R, x: 0.6, y: 1.1, w: 12.1, h: 0.6, fontSize: 26, bold: true, color: C.navy });
    const recs = [
      s.tuv_certificate.expired ? `${s.tuv_certificate.expired} معدة بشهادة TUV منتهية: لا تشغيل قبل مراجعة موثقة من مسؤول مخوّل.` : '',
      s.tuv_certificate.noDate ? `${s.tuv_certificate.noDate} معدة بلا تاريخ TUV صالح: الحصول على الشهادة وتسجيلها.` : '',
      `إرفاق الوثائق الناقصة: استمارة ${s.registration.missingFile} · شهادة ${s.tuv_certificate.missingFile}.`,
      hold ? `${hold} معدة تحت Safety Hold: إغلاق الملاحظات بدليل معالجة ثم قرار جاهزية منفصل.` : '',
      'التحقق المستقل من الشهادات مع الجهة المصدرة قبل الاعتماد عليها في قرار التشغيل.',
    ].filter(Boolean);
    sl.addText(recs.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })), { ...R, x: 0.8, y: 1.9, w: 11.8, h: 4.6, fontSize: 18, color: '1E293B', valign: 'top', paraSpaceAfter: 8 });
  }
  await pp.writeFile({ fileName: `equipment-documents-${todayInRiyadh()}.pptx` });
}
