/*
  تطبيق بطاقات السلامة — نسخة واحدة تعمل داخل البوابة وعلى موقعها المستقل (najran-safety-cards.netlify.app).
  البيانات من القاعدة المشتركة للبوابة (/api/data?key=cards)، فأي تحديث من أي مكان يظهر في الآخر.
  SafetyApp.mount(element, { api, onChange, seed })
*/
(function () {
  "use strict";
  const SELF = (document.currentScript && document.currentScript.src) || location.href;
  const DAY = 864e5;
  const MON = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
  const ST = { expired: "منتهية", week: "تنتهي خلال 7 أيام", soon: "تنتهي خلال 30 يوماً", valid: "سارية" };
  const SP = { expired: "p-bad", week: "p-warn", soon: "p-warn", valid: "p-ok" };
  const GRP = { S: "سعودي", I: "هندي", B: "بنغلاديشي", F: "فلبيني", SD: "سوداني", N: "نيبالي", P: "باكستاني", G: "غاني" };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const pISO = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const dmy = (s) => { if (!s) return "—"; const d = pISO(s); return d.getDate() + "/" + (d.getMonth() + 1) + "/" + d.getFullYear(); };
  const grpOf = (emp) => String(emp || "").split("-")[0].toUpperCase();
  const remarkCat = (r) => { const t = String(r || "").toUpperCase(); if (/VACATION|EXIT|اجاز/.test(t)) return "vac"; if (/EXPIRED\b(?!.*GOING)/.test(t) && !/GOING/.test(t)) return "exp"; if (/GOING/.test(t)) return "going"; if (/VALID/.test(t)) return "valid"; return t ? "other" : "none"; };
  const RC = { exp: "ملاحظة: منتهية", going: "ملاحظة: على وشك الانتهاء", valid: "ملاحظة: سارية", vac: "إجازة / خروج", other: "ملاحظات أخرى", none: "بلا ملاحظة" };

  // أنواع البطاقات: «عامل مشارك» هي البطاقة الأصلية (exp)، ويُضاف لها الإقامة وTUV
  const CT = { shared: { label: "عامل مشارك", field: "exp" }, iqama: { label: "الإقامة", field: "expIqama" }, tuv: { label: "TUV", field: "expTuv" }, sceco: { label: "سكيكو", field: "expSceco" } };
  const daysTo = (d) => (d ? Math.round((pISO(d) - today()) / DAY) : null);
  function enrich(rows) {
    const t = today();
    return rows.map((c) => {
      const left = c.exp ? Math.round((pISO(c.exp) - t) / DAY) : null;
      const st = left == null ? "expired" : left < 0 ? "expired" : left <= 7 ? "week" : left <= 30 ? "soon" : "valid";
      return { ...c, left, st, grp: grpOf(c.emp), rc: remarkCat(c.remark), leftIqama: daysTo(c.expIqama), leftTuv: daysTo(c.expTuv), leftSceco: daysTo(c.expSceco), nFiles: Object.values(c.files || {}).reduce((t, a) => t + (a ? a.length : 0), 0) };
    }).sort((a, b) => (a.left ?? -1e9) - (b.left ?? -1e9));
  }

  /* ---------- Excel / CSV ---------- */
  const MAP = { emp: /^emp|رقمالموظف/, name: /name|الاسم/, iqama: /iqama|الإقامة|الاقامة/, badge: /badge|بطاقةالمقاول/, sap: /^sap/, exp: /expiry|انتهاء/, remark: /remark|ملاحظ/ };
  function parseDate(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date) { const t = new Date(v.getTime() + 12 * 36e5); return iso(new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())); }
    if (typeof v === "number") return iso(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * DAY + 12 * 36e5));
    const s = String(v).trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    if ((m = s.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})/))) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    if ((m = s.match(/^(\d{1,2})[-.](\d{1,2})[-.](\d{4})$/))) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    if ((m = s.match(/^(\d{1,2})[-\s]([A-Za-z]+)[-\s](\d{2,4})$/))) { const k = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(m[2].slice(0, 3).toLowerCase()); if (k < 0) return null; let y = +m[3]; if (y < 100) y += 2000; return y + "-" + String(k + 1).padStart(2, "0") + "-" + m[1].padStart(2, "0"); }
    return null;
  }
  function parseWorkbook(buf) {
    const wb = XLSX.read(buf, { type: "array", cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
    let hi = -1, col = {};
    for (let i = 0; i < Math.min(rows.length, 30) && hi < 0; i++) {
      const cm = {}; rows[i].forEach((h, j) => { const t = String(h).toLowerCase().replace(/\s+/g, ""); Object.keys(MAP).forEach((k) => { if (cm[k] == null && t && MAP[k].test(t)) cm[k] = j; }); });
      if (cm.emp != null && cm.exp != null) { hi = i; col = cm; }
    }
    if (hi < 0) throw new Error("لم أجد صف العناوين. يلزم عمود رقم الموظف وعمود تاريخ الانتهاء.");
    const g = (r, k) => (col[k] != null ? String(r[col[k]] ?? "").trim().replace(/^-$/, "") : "");
    const out = [], skipped = [], seen = {};
    for (const r of rows.slice(hi + 1)) {
      const emp = g(r, "emp"); if (!emp) continue;
      const exp = parseDate(r[col.exp]); if (!exp) { skipped.push(emp); continue; }
      if (seen[emp]) continue; seen[emp] = 1;
      out.push({ emp, name: g(r, "name").replace(/\s+/g, " "), iqama: g(r, "iqama"), badge: g(r, "badge"), sap: g(r, "sap"), exp, remark: g(r, "remark") });
    }
    return { list: out, skipped, sheet: wb.SheetNames[0] };
  }


  /* ---------- مستند العرض التقديمي المشترك (بطاقات السلامة والمعدات) ---------- */
  const DECK_CSS = `@page{size:1280px 720px;margin:0}*{box-sizing:border-box}html,body{margin:0;height:100%;background:#0A1622;font-family:"IBM Plex Sans Arabic",Tahoma,sans-serif;color:#1E293B;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .stage{position:fixed;inset:0 0 56px;display:grid;place-items:center;overflow:hidden}.sl{position:absolute;width:1280px;height:720px;background:#fff;overflow:hidden;display:none;box-shadow:0 30px 80px rgba(0,0,0,.45)}.sl.on{display:block}
        .hd{height:86px;background:#0F2537;display:flex;align-items:center;justify-content:space-between;padding:0 40px;border-bottom:4px solid #F37021}
        .brand,.brand2{display:flex;align-items:center;gap:14px;color:#F7F3EE}.lg{width:58px;height:52px;border-radius:10px;background:#fff;display:grid;place-items:center;padding:5px}.lg img{max-width:100%;max-height:100%}
        .bt{display:flex;flex-direction:column;line-height:1.3}.bt b{font-size:18px}.bt small{font-size:12.5px;color:#C89B6E}.brand2{direction:rtl;padding-inline-start:16px;border-inline-start:1px solid rgba(247,243,238,.25)}
        .bd{position:absolute;inset:86px 0 44px;padding:26px 44px}.ft{position:absolute;inset:auto 0 0;height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 40px;background:#F7F3EE;border-top:1px solid #E6DCCD;font-size:13px;color:#475569}.ft b{direction:ltr;color:#0F2537}.pg{direction:ltr;font-variant-numeric:tabular-nums}
        h2{margin:0;font-size:30px;color:#0F2537}.lead{font-size:17px;color:#475569;margin:6px 0 18px}
        .kp{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.kp div{border-radius:14px;padding:16px 20px;background:#F7F3EE;border-inline-start:6px solid #0F2537}.kp b{display:block;font-size:40px;line-height:1.1;color:#0F2537}.kp span{font-size:14px;color:#475569}
        .kp .bad{border-color:#C62B22}.kp .bad b{color:#C62B22}.kp .warn{border-color:#F37021}.kp .warn b{color:#D95E16}.kp .none{border-color:#94A3B8}
        .two{display:grid;grid-template-columns:1.3fr 1fr;gap:18px;margin-top:18px}.box{border:1px solid #E2E8F0;border-radius:14px;padding:14px 18px}.box h3{margin:0 0 10px;font-size:17px;color:#0F2537}
        .row{display:grid;grid-template-columns:110px 1fr;gap:12px;align-items:center;margin:9px 0}.rl{font-weight:600}.bar{display:flex;height:26px;border-radius:7px;overflow:hidden;background:#EEF2F6}.bar i{display:grid;place-items:center;color:#fff;font-style:normal;font-size:12.5px;font-weight:700;min-width:22px}
        i.bad{background:#C62B22}i.warn{background:#F37021}i.ok{background:#0E8A5F}i.none{background:#94A3B8}.lg2{font-size:12.5px;color:#475569;margin:10px 0 0}.lg2 i{display:inline-block;width:10px;height:10px;border-radius:3px;margin:0 10px 0 4px;vertical-align:middle}
        table{width:100%;border-collapse:collapse;font-size:14px}td{padding:6px 4px;border-bottom:1px solid #EEF2F6}.hb{display:block;height:10px;background:#EEF2F6;border-radius:5px;overflow:hidden;min-width:120px}.hb i{display:block;height:100%;background:#C89B6E}.nm{font-weight:700;text-align:center}.r{color:#C62B22;font-weight:600;font-size:12.5px}
        .who{display:flex;align-items:center;gap:18px;padding-bottom:16px;border-bottom:2px solid #F7F3EE}.av{width:74px;height:74px;border-radius:50%;background:linear-gradient(135deg,#0F2537,#1A3550);color:#F7F3EE;display:grid;place-items:center;font-size:26px;font-weight:700;border:3px solid #C89B6E;flex:none}
        .wn{flex:1;min-width:0}.wn h2{font-size:32px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wn p{margin:6px 0 0;display:flex;flex-wrap:wrap;gap:6px 20px;font-size:14px;color:#64748B}.wn p b{color:#1E293B;margin-inline-start:6px}
        .pl{font-style:normal;border-radius:99px;padding:3px 12px;font-size:13px;font-weight:600;white-space:nowrap}.pl.big{font-size:16px;padding:8px 18px}.pl.bad{background:#FDE4E2;color:#B42318}.pl.warn{background:#FEF0D6;color:#A15C00}.pl.ok{background:#D9F5EA;color:#057A55}.pl.none{background:#EEF2F6;color:#64748B}
        .tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-top:18px}.tile{border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;display:flex;flex-direction:column;border-top:5px solid #94A3B8}.tile.bad{border-top-color:#C62B22}.tile.warn{border-top-color:#F37021}.tile.ok{border-top-color:#0E8A5F}
        .tl{display:flex;justify-content:space-between;align-items:center;padding:9px 14px;font-size:16px;color:#0F2537}.dot{width:10px;height:10px;border-radius:50%;background:#94A3B8}.bad .dot{background:#C62B22}.warn .dot{background:#F37021}.ok .dot{background:#0E8A5F}
        .im{height:236px;margin:0 12px;border-radius:10px;background:#F7F3EE;display:grid;place-items:center;overflow:hidden}.im img{max-width:100%;max-height:100%;object-fit:contain}.ph{color:#94A3B8;font-size:15px;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;padding:10px}.ph small{font-size:12px}
        .tf{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;padding:10px 14px 12px}.tf span{display:flex;flex-direction:column;font-size:12px;color:#64748B}.tf b{font-size:17px;color:#1E293B}
        .rm{margin:14px 0 0;padding:9px 14px;border-radius:10px;background:#FEF6EE;color:#7C4A1E;font-size:14px}
        .cover{background:#0F2537;color:#F7F3EE}.cv-bg{position:absolute;inset:0;opacity:.95}.cv-bg svg{width:100%;height:100%}.cover::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(15,37,55,.15),rgba(15,37,55,.92) 62%)}
        .cv{position:absolute;inset:0;z-index:2;padding:46px 60px;display:flex;flex-direction:column;align-items:flex-start}.cv-top{display:flex;gap:24px;align-items:center;margin-bottom:auto}.kick{color:#F37021;font-weight:600;font-size:18px;margin:0 0 8px}
        .cover h1{font-size:58px;line-height:1.15;margin:0;color:#fff}.cv-f{font-size:18px;color:#C89B6E;margin:14px 0 22px;max-width:760px}.cv-k{display:flex;gap:12px;flex-wrap:wrap}.cv-k span{background:rgba(247,243,238,.08);border:1px solid rgba(247,243,238,.18);border-radius:14px;padding:10px 18px;font-size:14px;color:#D7DEE6;display:flex;flex-direction:column}.cv-k b{font-size:28px;color:#fff;line-height:1.2}
        .cv-by{margin:26px 0 0;font-size:14px;color:#9DB0C3}.cv-by b{direction:ltr;display:inline-block;color:#F7F3EE}
        .endc{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.endc ul{font-size:20px;line-height:2;text-align:right;margin:14px 0}.endc b{color:#C62B22}.sig{direction:ltr;font-weight:700;font-size:18px;color:#0F2537;border-top:3px solid #F37021;padding-top:12px}
        .ctl{position:fixed;inset:auto 0 0;height:56px;display:flex;align-items:center;justify-content:center;gap:8px;background:#0F2537;color:#F7F3EE;font-size:14px}.ctl button{background:#1A3550;color:#F7F3EE;border:1px solid #2B4A6B;border-radius:8px;padding:7px 14px;font:inherit;cursor:pointer}.ctl button:hover{border-color:#F37021}.ctl .pri{background:#F37021;border-color:#F37021}.ctl span{min-width:80px;text-align:center;font-variant-numeric:tabular-nums}
        @media print{.ctl{display:none}.stage{position:static;display:block}.sl{position:relative;display:block!important;transform:none!important;box-shadow:none;break-after:page;page-break-after:always}html,body{background:#fff;height:auto}}`;
  const DECK_JS = `(function(){var s=[].slice.call(document.querySelectorAll('.sl')),i=0,c=document.getElementById('cn');
        function fit(){var k=Math.min(innerWidth/1300,(innerHeight-70)/740);s.forEach(function(x){x.style.transform='scale('+k+')'})}
        function go(n){i=Math.max(0,Math.min(s.length-1,n));s.forEach(function(x,j){x.classList.toggle('on',j===i)});c.textContent=(i+1)+' / '+s.length}
        document.getElementById('nx').onclick=function(){go(i+1)};document.getElementById('pv').onclick=function(){go(i-1)};
        document.getElementById('fs').onclick=function(){document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()};
        document.getElementById('pr').onclick=function(){print()};
        document.getElementById('px').onclick=function(){try{opener[HOOK]();alert('يجري تنزيل ملف PowerPoint من صفحة المنصة.')}catch(e){alert('افتح العرض من منصة بطاقات السلامة ثم أعد المحاولة.')}};
        addEventListener('keydown',function(e){if(e.key==='ArrowLeft'||e.key===' '||e.key==='PageDown')go(i+1);else if(e.key==='ArrowRight'||e.key==='PageUp')go(i-1);else if(e.key==='Home')go(0);else if(e.key==='End')go(s.length-1)});
        addEventListener('resize',fit);fit();go(0)})()`;
  function deckDoc(title, body, extraCss, hook) {
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
      <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap"><style>${DECK_CSS}${extraCss || ""}</style></head>
      <body><main class="stage">${body}</main>
      <nav class="ctl"><button id="pv" type="button">→ السابق</button><span id="cn"></span><button id="nx" type="button">التالي ←</button><button id="fs" type="button">ملء الشاشة</button><button id="pr" class="pri" type="button">طباعة / حفظ PDF</button><button id="px" type="button">تصدير PowerPoint</button></nav>
      <script>var HOOK=${JSON.stringify(hook || "__saPptx")};${DECK_JS}<\/script></body></html>`;
  }

  /* ---------- أدوات PowerPoint المشتركة: الهوية (الشعار والرأس والتذييل) والغلاف وتحويل الصور ---------- */
  const k_toData = (u) => fetch(u).then((r) => r.blob()).then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }));
  const k_dims = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth || 4, i.naturalHeight || 3]); i.onerror = () => res([4, 3]); i.src = src; });
  function k_scene() {
    if (!window.NJ) return Promise.resolve(null);
    return new Promise((res) => {
      const svg = NJ.scene("pptk").replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" ');
      const i = new Image(), u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      i.onload = () => { const c = document.createElement("canvas"); c.width = 1600; c.height = 900; c.getContext("2d").drawImage(i, 0, 0, 1600, 900); URL.revokeObjectURL(u); try { res(c.toDataURL("image/jpeg", 0.88)); } catch (e) { res(null); } };
      i.onerror = () => res(null); i.src = u;
    });
  }
  async function pptKit(o) {
    let logo = null; try { logo = await k_toData(o.logo); } catch (e) {}
    const scene = await k_scene(), date = dmy(iso(today()));
    const C = { navy: "0F2537", orange: "F37021", sand: "C89B6E", clay: "F7F3EE", red: "C62B22", amber: "D95E16", green: "0E8A5F", gray: "94A3B8", ink: "1E293B", mut: "64748B", line: "E2E8F0" };
    const F = "Tahoma", R = { fontFace: F, rtlMode: true, align: "right" };
    const pp = new PptxGenJS(); pp.layout = "LAYOUT_WIDE"; pp.rtlMode = true; pp.title = o.title; pp.author = "Project manager Eng Ahmed Zahran"; pp.company = "شركة ناصر مانع الوبران وشركاه";
    const W = 13.333, Hh = 7.5;
    const brand = (sl) => {
      if (logo) { sl.addShape(pp.ShapeType.roundRect, { x: 12.3, y: 0.13, w: 0.74, h: 0.66, fill: { color: "FFFFFF" }, rectRadius: 0.08, line: { color: "FFFFFF" } }); sl.addImage({ data: logo, x: 12.36, y: 0.18, w: 0.62, h: 0.56, sizing: { type: "contain", w: 0.62, h: 0.56 } }); }
      sl.addText([{ text: "شركة ناصر مانع الوبران وشركاه", options: { fontSize: 15, bold: true, color: C.clay, breakLine: true } }, { text: "مقاول مشاريع قطاع الطاقة · فرع نجران", options: { fontSize: 10, color: C.sand } }], { ...R, x: 6.6, y: 0.12, w: 5.55, h: 0.68, valign: "middle" });
      sl.addShape(pp.ShapeType.rect, { x: 0.45, y: 0.28, w: 0.07, h: 0.38, fill: { color: C.orange }, line: { color: C.orange } });
      sl.addText([{ text: "السعودية للطاقة", options: { fontSize: 14, bold: true, color: C.clay, breakLine: true } }, { text: "مشاريع منطقة نجران", options: { fontSize: 10, color: C.sand } }], { ...R, align: "left", x: 0.6, y: 0.12, w: 3.2, h: 0.68, valign: "middle" });
    };
    let no = 0;
    const frame = () => {
      const sl = pp.addSlide(); no++; sl.background = { color: "FFFFFF" };
      sl.addShape(pp.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.92, fill: { color: C.navy }, line: { color: C.navy } });
      sl.addShape(pp.ShapeType.rect, { x: 0, y: 0.92, w: W, h: 0.05, fill: { color: C.orange }, line: { color: C.orange } });
      brand(sl);
      sl.addShape(pp.ShapeType.rect, { x: 0, y: Hh - 0.45, w: W, h: 0.45, fill: { color: C.clay }, line: { color: "E6DCCD" } });
      sl.addText(o.footer + " · " + date, { ...R, x: 7.6, y: Hh - 0.45, w: 5.3, h: 0.45, fontSize: 10, color: C.mut, valign: "middle" });
      sl.addText("Project manager  Eng  Ahmed Zahran", { fontFace: F, x: 3.9, y: Hh - 0.45, w: 4.9, h: 0.45, fontSize: 11, bold: true, color: C.navy, align: "center", valign: "middle" });
      sl.addText(no + " / " + o.total, { fontFace: F, x: 0.4, y: Hh - 0.45, w: 1.5, h: 0.45, fontSize: 10, color: C.mut, align: "left", valign: "middle" });
      return sl;
    };
    const cover = (c) => {
      const sl = pp.addSlide(); no++; sl.background = { color: C.navy };
      if (scene) sl.addImage({ data: scene, x: 0, y: 0, w: W, h: Hh });
      sl.addShape(pp.ShapeType.rect, { x: 4.6, y: 0, w: W - 4.6, h: Hh, fill: { color: C.navy, transparency: 12 }, line: { color: C.navy, transparency: 100 } });
      brand(sl);
      sl.addText(c.kick, { ...R, x: 5, y: 2.05, w: 7.9, h: 0.45, fontSize: 16, bold: true, color: C.orange });
      sl.addText(c.title, { ...R, x: 5, y: 2.5, w: 7.9, h: 1.5, fontSize: 40, bold: true, color: "FFFFFF", valign: "top" });
      sl.addText(c.sub, { ...R, x: 5, y: 4.0, w: 7.9, h: 0.5, fontSize: 14, color: C.sand });
      c.kpis.forEach(([v, l], i) => { const x = 12.9 - (i + 1) * 1.98; sl.addShape(pp.ShapeType.roundRect, { x, y: 4.7, w: 1.85, h: 1.0, fill: { color: "FFFFFF", transparency: 90 }, line: { color: "FFFFFF", transparency: 75 }, rectRadius: 0.1 });
        sl.addText([{ text: String(v), options: { fontSize: i === 3 ? 17 : 24, bold: true, color: "FFFFFF", breakLine: true } }, { text: l, options: { fontSize: 10, color: "D7DEE6" } }], { ...R, x: x + 0.08, y: 4.72, w: 1.69, h: 0.96, valign: "middle" }); });
      sl.addText([{ text: "إعداد: ", options: { color: "9DB0C3" } }, { text: "Project manager  Eng  Ahmed Zahran", options: { color: C.clay, bold: true } }], { ...R, x: 5, y: 6.3, w: 7.9, h: 0.4, fontSize: 12 });
    };
    const img = async (u) => { try { const d = await k_toData(u); return { d, wh: await k_dims(d) }; } catch (e) { return null; } };
    return { pp, C, R, F, frame, cover, img };
  }
  function mount(el, opt) {
    const api = opt.api;
    const H = () => (opt.headers ? opt.headers() : {});
    const canEdit = opt.canEdit !== false, canExport = opt.canExport !== false;
    const BASE = String(api).replace(/\/data(\?.*)?$/, "");
    const S = { rows: [], asof: "", tab: "overview", f: { st: "", q: "", grp: "", rc: "", from: "", to: "", ct: "" }, pending: null, sort: "left", msg: "", cf: {}, fit: true, imp: { type: "shared", rows: null, src: null, note: "" }, att: null };
    try { const t = localStorage.getItem("sc_tab2"); if (t) S.tab = t; if (localStorage.getItem("sc_fit") === "0") S.fit = false; } catch (e) {}
    // فتح مباشر على قائمة مفلترة (من تنبيه الصفحة الرئيسية): "expired" أو "iqama-exp" أو "tuv-exp"
    if (opt.preset) { const k = opt.preset; if (k === "expired") S.f.st = "expired"; else if (/^(iqama|tuv|sceco)-/.test(k)) S.f.ct = k; S.tab = "report"; }

    async function load() {
      el.innerHTML = '<div class="sa-empty">جارٍ تحميل البطاقات…</div>';
      try {
        const r = await fetch(api + "?key=cards", { cache: "no-store", headers: H() });
        if (r.status === 401 || r.status === 403) { const j0 = await r.json().catch(() => ({})); S.rows = []; S.msg = j0.error || "لا تملك صلاحية عرض البطاقات"; return render(); }
        const j = await r.json();
        const v = j.value && j.value.rows ? j.value : opt.seed;
        S.rows = v.rows; S.asof = v.asof || "";
      } catch (e) { S.rows = (opt.seed && opt.seed.rows) || []; S.asof = (opt.seed && opt.seed.asof) || ""; S.msg = "تعذّر الاتصال بالقاعدة المشتركة؛ تُعرض آخر نسخة محفوظة."; }
      render();
    }
    async function save(rows, mode) {
      const val = { asof: iso(today()), rows };
      const r = await fetch(api + "?key=cards", { method: "PUT", headers: { "content-type": "application/json", ...H() }, body: JSON.stringify(val) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "تعذّر الحفظ (" + r.status + ")");
      S.rows = rows; S.asof = val.asof; if (opt.onChange) opt.onChange(val);
    }

    const all = () => enrich(S.rows);
    function filtered() {
      const f = S.f, q = f.q.trim().toLowerCase();
      return all().filter((c) => (!f.st || (f.st === "soon30" ? c.left >= 0 && c.left <= 30 : f.st === "notexp" ? c.left >= 0 : c.st === f.st))
        && (!f.grp || c.grp === f.grp) && (!f.rc || c.rc === f.rc)
        && (!f.from || c.exp >= f.from) && (!f.to || c.exp <= f.to)
        && (!f.ct || ctMatch(c, f.ct)) && cfMatch(c)
        && (!q || [c.emp, c.name, c.iqama, c.badge, c.sap, c.remark].join(" ").toLowerCase().includes(q)));
    }
    // فلتر الإقامة/TUV: iqama-exp | iqama-30 | tuv-exp | tuv-30 | iqama-none | tuv-none
    function ctMatch(c, k) { const [t, w] = k.split("-"), l = t === "iqama" ? c.leftIqama : t === "sceco" ? c.leftSceco : c.leftTuv; return w === "exp" ? l != null && l < 0 : w === "30" ? l != null && l >= 0 && l <= 30 : l == null; }
    const CTF = { "iqama-exp": "إقامة منتهية", "iqama-30": "إقامة تنتهي خلال 30 يوماً", "iqama-none": "بلا تاريخ إقامة", "tuv-exp": "TUV منتهية", "tuv-30": "TUV تنتهي خلال 30 يوماً", "tuv-none": "بلا تاريخ TUV", "sceco-exp": "سكيكو منتهية", "sceco-30": "سكيكو تنتهي خلال 30 يوماً", "sceco-none": "بلا تاريخ سكيكو" };
    /* ---------- فلتر لكل عمود (تحليل كالداشبورد) ---------- */
    const LEFTF = { exp: "left", expIqama: "leftIqama", expTuv: "leftTuv", expSceco: "leftSceco" };
    const DF = [["", "الكل"], ["exp", "منتهية"], ["w7", "خلال 7 أيام"], ["s30", "خلال 30 يوماً"], ["valid", "سارية"], ["none", "بلا تاريخ"]];
    const COLS = [
      { k: "i", h: "م" },
      { k: "emp", h: "رقم الموظف", f: "text" }, { k: "name", h: "الاسم", f: "text" }, { k: "grp", h: "الفئة", f: "grp" },
      { k: "iqama", h: "رقم الإقامة", f: "text" }, { k: "badge", h: "بطاقة المقاول", f: "text" }, { k: "sap", h: "SAP", f: "text" },
      { k: "exp", h: "انتهاء عامل مشارك", f: "date" }, { k: "left", h: "الأيام المتبقية", f: "left" }, { k: "st", h: "الحالة", f: "st" },
      { k: "expIqama", h: "انتهاء الإقامة", f: "date" }, { k: "expTuv", h: "انتهاء TUV", f: "date" }, { k: "expSceco", h: "انتهاء سكيكو", f: "date" },
      { k: "remark", h: "ملاحظات", f: "text" }
    ].concat(Object.keys(CT).map((t) => ({ k: "img:" + t, h: "صورة " + CT[t].label, f: "img" })));
    const leftOf = (c, field) => c[LEFTF[field]];
    function dMatch(d, l, v) { if (v === "none") return !d; if (!d || l == null) return false; return v === "exp" ? l < 0 : v === "w7" ? l >= 0 && l <= 7 : v === "s30" ? l >= 0 && l <= 30 : v === "valid" ? l >= 0 : v === "gt30" ? l > 30 : true; }
    function cfOpts(col) {
      if (col.f === "date") return DF;
      if (col.f === "st") return [["", "الكل"]].concat(Object.entries(ST));
      if (col.f === "grp") return [["", "الكل"]].concat([...new Set(S.rows.map((c) => grpOf(c.emp)))].sort().map((g) => [g, GRP[g] || g]));
      if (col.f === "left") return [["", "الكل"], ["neg", "سالب (منتهية)"], ["30", "0 إلى 30"], ["gt30", "أكثر من 30"]];
      if (col.f === "img") return [["", "الكل"], ["has", "مرفقة"], ["no", "بدون صورة"]];
      return [];
    }
    function cfMatch(c) {
      for (const k in S.cf) {
        const v = S.cf[k]; if (!v) continue; const col = COLS.find((x) => x.k === k); if (!col) continue;
        if (col.f === "text") { if (!String(c[k] ?? "").toLowerCase().includes(String(v).toLowerCase())) return false; }
        else if (col.f === "grp") { if (c.grp !== v) return false; }
        else if (col.f === "st") { if (c.st !== v) return false; }
        else if (col.f === "date") { if (!dMatch(c[k], leftOf(c, k), v)) return false; }
        else if (col.f === "left") { const l = c.left; if (l == null || (v === "neg" ? l >= 0 : v === "30" ? l < 0 || l > 30 : l <= 30)) return false; }
        else if (col.f === "img") { const n = ((c.files || {})[k.slice(4)] || []).length; if (v === "has" ? !n : n) return false; }
      }
      return true;
    }
    function cfDesc() { return Object.keys(S.cf).filter((k) => S.cf[k]).map((k) => { const col = COLS.find((x) => x.k === k); if (!col) return ""; const v = S.cf[k], o = cfOpts(col).find((x) => x[0] === v); return col.h + ": " + (o ? o[1] : v); }).filter(Boolean); }
    function describe() {
      const f = S.f, p = cfDesc();
      if (f.ct) p.push(CTF[f.ct]);
      if (f.st) p.push({ expired: "منتهية", week: "تنتهي خلال 7 أيام", soon30: "تنتهي خلال 30 يوماً", notexp: "سارية", valid: "سارية أكثر من 30 يوماً" }[f.st] || f.st);
      if (f.grp) p.push("الفئة: " + (GRP[f.grp] || f.grp));
      if (f.rc) p.push(RC[f.rc]);
      if (f.from) p.push("انتهاء من " + dmy(f.from)); if (f.to) p.push("انتهاء حتى " + dmy(f.to));
      if (f.q) p.push("بحث: " + f.q);
      return p.length ? p.join(" · ") : "كل البطاقات";
    }

    /* ---------- export ---------- */
    const HEAD = ["م", "رقم الموظف", "الاسم", "الفئة", "رقم الإقامة", "بطاقة المقاول", "SAP", "انتهاء عامل مشارك", "الأيام المتبقية", "الحالة", "انتهاء الإقامة", "انتهاء TUV", "انتهاء سكيكو", "ملاحظات"];
    const rowOut = (c, i) => [i + 1, c.emp, c.name, GRP[c.grp] || c.grp, c.iqama, c.badge, c.sap, c.exp ? dmy(c.exp) : "", c.left, ST[c.st], c.expIqama ? dmy(c.expIqama) : "", c.expTuv ? dmy(c.expTuv) : "", c.expSceco ? dmy(c.expSceco) : "", c.remark];
    function fileBase() { return "safety-cards-" + (S.f.st || "all") + "-" + iso(today()); }
    function dl(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
    function exportXlsx(list) {
      if (typeof XLSX === "undefined") { alert("مكتبة Excel لم تُحمّل بعد. تحقق من الاتصال."); return; }
      const aoa = [["تقرير بطاقات السلامة — الوبران نجران"], ["التقرير: " + describe()], ["تاريخ التقرير: " + dmy(iso(today())) + " · عدد البطاقات: " + list.length], [], HEAD].concat(list.map(rowOut));
      aoa.push([]); aoa.push(["Project Manager | Eng. Ahmed Zahran"]);
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [5, 10, 34, 11, 13, 12, 11, 13, 12, 18, 13, 13, 34].map((w) => ({ wch: w }));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "التقرير"); wb.Workbook = { Views: [{ RTL: true }] };
      dl(fileBase() + ".xlsx", new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: "application/octet-stream" }));
    }
    function exportCsv(list) {
      const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
      const lines = [[ "التقرير: " + describe()], HEAD].concat(list.map(rowOut)).concat([[], ["Project Manager | Eng. Ahmed Zahran"]]);
      dl(fileBase() + ".csv", new Blob(["﻿" + lines.map((r) => r.map(q).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    }
    function printReport(list) {
      const w = window.open("", "_blank"); if (!w) { alert("اسمح بالنوافذ المنبثقة للطباعة."); return; }
      w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير بطاقات السلامة</title><style>body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#13262F}h1{font-size:20px;margin:0}p{margin:4px 0 12px;color:#555}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:right}th{background:#13262F;color:#fff}tr.expired td{background:#fbe3e0}.sign{margin-top:24px;direction:ltr;text-align:center;font-weight:bold}</style></head><body>
        <h1>تقرير بطاقات السلامة — الوبران نجران</h1><p>${esc(describe())} · ${list.length} بطاقة · ${dmy(iso(today()))}</p>
        <table><thead><tr>${HEAD.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${list.map((c, i) => `<tr class="${c.st}">${rowOut(c, i).map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>
        <div class="sign">Project Manager | Eng. Ahmed Zahran</div><script>window.onload=()=>window.print()<\/script></body></html>`);
      w.document.close();
    }

    /* ---------- views ---------- */
    function kpi(label, v, cls, f) { return `<button class="sa-kpi ${cls || ""}" type="button" data-preset="${f || ""}"><b>${v}</b><span>${label}</span></button>`; }
    function overview() {
      const A = all(), exp = A.filter((c) => c.st === "expired"), wk = A.filter((c) => c.st === "week"), s30 = A.filter((c) => c.left >= 0 && c.left <= 30);
      const groups = [...new Set(A.map((c) => c.grp))].map((g) => { const a = A.filter((c) => c.grp === g); return { g, n: a.length, e: a.filter((c) => c.st === "expired").length, s: a.filter((c) => c.left >= 0 && c.left <= 30).length }; }).sort((a, b) => b.e - a.e || b.n - a.n);
      const t = today(), months = [];
      for (let i = 0; i < 12; i++) { const d = new Date(t.getFullYear(), t.getMonth() + i, 1), k = iso(d).slice(0, 7); months.push({ k, l: MON[d.getMonth()] + " " + d.getFullYear(), n: A.filter((c) => c.left >= 0 && c.exp && c.exp.startsWith(k)).length }); }
      const mx = Math.max(1, ...months.map((m) => m.n));
      return `<div class="sa-kpis">${kpi("إجمالي العمال", A.length, "", "all")}${kpi("سارية", A.filter((c) => c.left >= 0).length, "ok", "notexp")}${kpi("منتهية", exp.length, "bad", "expired")}${kpi("تنتهي خلال 7 أيام", wk.length, "warn", "week")}${kpi("تنتهي خلال 30 يوماً", s30.length, "warn", "soon30")}</div>
        <div class="sa-kpis sa-kpis2">${[["iqama-exp", "إقامات منتهية", "bad"], ["iqama-30", "إقامات خلال 30 يوماً", "warn"], ["tuv-exp", "TUV منتهية", "bad"], ["tuv-30", "TUV خلال 30 يوماً", "warn"], ["sceco-exp", "سكيكو منتهية", "bad"], ["sceco-30", "سكيكو خلال 30 يوماً", "warn"]].map(([k, l, c]) => `<button class="sa-kpi ${c}" type="button" data-ctf="${k}"><b>${A.filter((x) => ctMatch(x, k)).length}</b><span>${l}</span></button>`).join("")}</div>
        <p class="sa-hint">اضغط أي رقم لفتح تقريره مع إمكانية الفلترة والتصدير.</p>
        <div class="sa-two">
          <div class="sa-panel"><h3>حسب الفئة</h3><table class="sa-t"><thead><tr><th>الفئة</th><th>العمال</th><th>منتهية</th><th>خلال 30 يوماً</th><th></th></tr></thead><tbody>
            ${groups.map((g) => `<tr><td>${esc(GRP[g.g] || g.g)} <span class="sa-mut">(${esc(g.g)})</span></td><td>${g.n}</td><td>${g.e ? `<span class="pill p-bad">${g.e}</span>` : 0}</td><td>${g.s}</td><td><button class="btn sm" type="button" data-grp="${esc(g.g)}">تقرير</button></td></tr>`).join("")}</tbody></table></div>
          <div class="sa-panel"><h3>متى تنتهي السارية؟</h3><p class="sa-hint">عدد البطاقات التي تنتهي في كل شهر. اضغط الشهر لتقريره.</p>
            <div class="sa-bars">${months.map((m) => `<button class="sa-bar" type="button" data-month="${m.k}"><span>${m.l}</span><span class="tr"><span class="fl" style="width:${(m.n / mx) * 100}%"></span></span><span class="v">${m.n}</span></button>`).join("")}</div></div>
        </div>
        <div class="sa-panel"><h3>المنتهية — الأقدم أولاً</h3>${exp.length ? table(exp.slice(0, 15)) + (exp.length > 15 ? `<p class="sa-hint"><button class="btn sm" type="button" data-preset="expired">عرض الـ ${exp.length} كلها</button></p>` : "") : '<div class="sa-empty">لا بطاقات منتهية.</div>'}</div>`;
    }
    const dCell = (d, l) => !d ? '<td class="sa-mut">—</td>' : `<td class="${l < 0 ? "sa-d-bad" : l <= 30 ? "sa-d-warn" : ""}" title="${l < 0 ? "منتهية منذ " + -l + " يوم" : "متبقٍ " + l + " يوم"}">${dmy(d)}</td>`;
    // خلية صورة البطاقة: مربع يعرض أول صورة (يفتح المرفقات)، وتحته الإرفاق بثلاث طرق: تصوير / لصق / ملف
    function cardCell(c, t) {
      const fl = (c.files && c.files[t]) || [], f0 = fl[0], lab = CT[t].label, e = esc(c.emp);
      const box = f0 ? (/^image\//.test(f0.type) ? `<img data-fid="${esc(f0.id)}" alt="${esc(lab)} ${esc(c.name)}" loading="lazy">` : `<span class="sa-cc-doc">📄<small>${esc(String(f0.name).slice(0, 14))}</small></span>`) : `<span class="sa-cc-none">لا صورة</span>`;
      const tools = canEdit ? `<div class="sa-cc-t">
          <label class="sa-cc-b" title="تصوير ${esc(lab)}" aria-label="تصوير ${esc(lab)}">📷<input type="file" accept="image/*" capture="environment" data-up="${t}" data-emp="${e}" hidden></label>
          <button type="button" class="sa-cc-b" data-paste="${t}" data-emp="${e}" title="لصق صورة ${esc(lab)} من الحافظة" aria-label="لصق ${esc(lab)}">📋</button>
          <label class="sa-cc-b" title="إرفاق ملف ${esc(lab)}" aria-label="إرفاق ملف ${esc(lab)}">📁<input type="file" accept="image/*,application/pdf" multiple data-up="${t}" data-emp="${e}" hidden></label></div>` : "";
      return `<td class="sa-cc"><button type="button" class="sa-cc-box${f0 ? " has" : ""}" data-att="${e}" aria-label="${esc(lab)}: ${fl.length ? fl.length + " مرفق" : "لا مرفقات"}">${box}${fl.length > 1 ? `<i class="sa-cc-n">${fl.length}</i>` : ""}</button>${tools}</td>`;
    }
    // لصق صورة من الحافظة: يقرأ الحافظة مباشرة، وإن لم يسمح المتصفح ينتظر Ctrl+V
    let pasteTo = null;
    async function pasteCard(emp, type) {
      try {
        if (navigator.clipboard && navigator.clipboard.read) {
          const items = await navigator.clipboard.read();
          for (const it of items) { const ty = it.types.find((x) => /^image\//.test(x)); if (ty) { const b = await it.getType(ty); return attachTo(emp, type, [new File([b], "paste-" + Date.now() + "." + ty.split("/")[1], { type: ty })]); } }
          toast("لا توجد صورة في الحافظة. انسخ صورة البطاقة أولاً ثم اضغط لصق."); return;
        }
      } catch (e) {}
      pasteTo = { emp, type }; toast("اضغط Ctrl+V الآن للصق صورة «" + CT[type].label + "».");
    }
    function toast(m) { S.msg = m; render(); }
    async function attachTo(emp, type, files) {
      toast("جارٍ رفع صورة «" + CT[type].label + "»…");
      try { const n = await addFiles(emp, type, files); toast("أُرفق " + n + " ملف في «" + CT[type].label + "» للعامل " + emp + "."); } catch (e) { toast(e.message); }
    }
    document.addEventListener("paste", (ev) => {
      if (!pasteTo || !document.body.contains(el)) return;
      const fs = [...((ev.clipboardData && ev.clipboardData.files) || [])].filter((f) => /^image\/|pdf/.test(f.type));
      if (!fs.length) return; ev.preventDefault(); const p = pasteTo; pasteTo = null; attachTo(p.emp, p.type, fs);
    });
    // لوحة تحليل الفلتر الحالي: لكل بطاقة شريط (منتهية / خلال 30 يوماً / سارية / بلا تاريخ) وتغطية الصور؛ كل جزء يضبط فلتر عموده
    function dash(list) {
      const n = list.length;
      const cards = Object.keys(CT).map((t) => {
        const k = CT[t].field, c = (v) => list.filter((x) => dMatch(x[k], leftOf(x, k), v)).length;
        const e = c("exp"), s30 = c("s30"), ok = c("gt30"), none = c("none"), img = list.filter((x) => ((x.files || {})[t] || []).length).length;
        const seg = (v, cls, l, val) => v ? `<button type="button" class="sa-seg ${cls}" style="flex:${v}" data-cfset="${k}|${val}" title="${l}: ${v}">${v}</button>` : "";
        return `<div class="sa-dc"><div class="sa-dch"><b>${CT[t].label}</b><span class="sa-mut">${n ? Math.round(((n - e - none) / n) * 100) : 0}% سارية</span></div>
          <div class="sa-segs">${seg(e, "bad", "منتهية", "exp")}${seg(s30, "warn", "خلال 30 يوماً", "s30")}${seg(ok, "ok", "سارية أكثر من 30 يوماً", "gt30")}${seg(none, "none", "بلا تاريخ", "none")}${n ? "" : '<span class="sa-mut">—</span>'}</div>
          <div class="sa-dcl"><button type="button" data-cfset="${k}|exp"><i class="bad"></i>منتهية <b>${e}</b></button><button type="button" data-cfset="${k}|s30"><i class="warn"></i>خلال 30 <b>${s30}</b></button><button type="button" data-cfset="${k}|none"><i class="none"></i>بلا تاريخ <b>${none}</b></button></div>
          <button type="button" class="sa-dci" data-cfset="img:${t}|no">الصور المرفقة <b>${img}</b> من ${n}${n - img ? ` · <u>${n - img} ناقصة</u>` : ""}</button></div>`;
      }).join("");
      const anyExp = list.filter((x) => Object.keys(CT).some((t) => dMatch(x[CT[t].field], leftOf(x, CT[t].field), "exp"))).length;
      return `<div class="sa-dash"><div class="sa-dtot"><b>${n}</b><span>عامل في الفلتر</span><em>${anyExp} لديهم بطاقة منتهية</em></div>${cards}</div>`;
    }
    function table(list, withF) {
      const sid = (k) => "cf-" + k.replace(":", "-");
      const fr = withF ? `<tr class="sa-fr">${COLS.map((col) => `<th>${!col.f ? "" : col.f === "text"
        ? `<input type="search" data-cf="${col.k}" id="${sid(col.k)}" class="${S.cf[col.k] ? "on" : ""}" value="${esc(S.cf[col.k] || "")}" placeholder="تصفية…" aria-label="تصفية ${esc(col.h)}">`
        : `<select data-cf="${col.k}" id="${sid(col.k)}" class="${S.cf[col.k] ? "on" : ""}" aria-label="تصفية ${esc(col.h)}">${cfOpts(col).map(([k, l]) => `<option value="${esc(k)}" ${k === (S.cf[col.k] || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`}</th>`).join("")}</tr>` : "";
      const head = COLS;
      return `<div class="sa-tsc" aria-hidden="true"><div></div></div><div class="sa-tbl"><table class="sa-t${S.fit ? " fit" : ""}"><thead><tr>${COLS.map((c) => `<th>${c.h}</th>`).join("")}</tr>${fr}</thead><tbody>
        ${list.map((c, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(c.emp)}</td><td class="ltr sa-name">${esc(c.name)}</td><td>${esc(GRP[c.grp] || c.grp)}</td><td class="ltr">${esc(c.iqama)}</td><td class="ltr">${esc(c.badge)}</td><td class="ltr">${esc(c.sap)}</td><td>${dmy(c.exp)}</td><td>${c.left ?? "—"}</td><td><span class="pill ${SP[c.st]}">${ST[c.st]}</span></td>${dCell(c.expIqama, c.leftIqama)}${dCell(c.expTuv, c.leftTuv)}${dCell(c.expSceco, c.leftSceco)}<td>${esc(c.remark)}</td>
          ${Object.keys(CT).map((t) => cardCell(c, t)).join("")}</tr>`).join("") || `<tr><td colspan="${head.length}" class="sa-empty">لا نتائج مطابقة للفلاتر.</td></tr>`}</tbody></table></div>`;
    }
    function report() {
      const f = S.f, list = filtered(), A = all();
      const grps = [...new Set(A.map((c) => c.grp))].sort();
      const sel = (id, v, opts) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
      return `<div class="sa-panel sa-filters">
          <div class="sa-presets">${[["", "الكل"], ["expired", "منتهية"], ["week", "خلال 7 أيام"], ["soon30", "خلال 30 يوماً"], ["notexp", "سارية"]].map(([k, l]) => `<button class="chip" type="button" data-st="${k}" aria-pressed="${f.st === k}">${l}</button>`).join("")}</div>
          <div class="sa-grid">
            <label>بحث<input type="search" id="saQ" value="${esc(f.q)}" placeholder="الاسم، رقم الموظف، الإقامة، SAP"></label>
            <label>الفئة${sel("saGrp", f.grp, [["", "كل الفئات"]].concat(grps.map((g) => [g, (GRP[g] || g) + " (" + g + ")"])))}</label>
            <label>الملاحظة${sel("saRc", f.rc, [["", "الكل"]].concat(Object.entries(RC)))}</label>
            <label>الانتهاء من<input type="date" id="saFrom" value="${esc(f.from)}"></label>
            <label>الانتهاء حتى<input type="date" id="saTo" value="${esc(f.to)}"></label>
            <label>الإقامة / TUV / سكيكو${sel("saCt", f.ct, [["", "الكل"]].concat(Object.entries(CTF)))}</label>
          </div>
          <div class="sa-actions"><span class="sa-mut">${esc(describe())} — <b>${list.length}</b> بطاقة</span>
            <span class="sa-btns">${canExport ? '<button class="btn pri" type="button" data-exp="xlsx">تصدير Excel</button><button class="btn" type="button" data-exp="csv">تصدير CSV</button><button class="btn" type="button" data-exp="print">طباعة / PDF</button><button class="btn sa-deckb" type="button" data-deck>عرض تقديمي</button><button class="btn" type="button" data-pptx>تصدير PowerPoint</button>' : '<span class="sa-mut">التصدير غير متاح لصلاحيتك</span>'}<button class="btn" type="button" data-fit aria-pressed="${S.fit}">${S.fit ? "عرض الأعمدة كاملة" : "ملاءمة الأعمدة للصفحة"}</button><button class="btn" type="button" data-reset>مسح الفلاتر</button></span></div>
        </div>${dash(list)}${table(list, true)}`;
    }
    function data() {
      const P = S.pending;
      return `<div class="sa-panel"><h3>رفع ملف بطاقات السلامة</h3><p class="sa-hint">الورقة الأولى: رقم الموظف، الاسم، الإقامة، بطاقة المقاول، SAP، تاريخ الانتهاء، الملاحظات. الحفظ يذهب للقاعدة المشتركة فيظهر في البوابة والموقع المستقل معاً.</p>
        <div class="sa-drop"><input type="file" id="saFile" accept=".xlsx,.xls,.csv"></div>
        ${P ? `<div class="sa-pend"><b>قرأت ${P.list.length} بطاقة من «${esc(P.sheet)}».</b>${P.skipped.length ? `<div class="note">تخطيت ${P.skipped.length} صفاً بتاريخ غير مفهوم: ${esc(P.skipped.slice(0, 6).join("، "))}</div>` : ""}
          <div class="sa-btns"><button class="btn pri" type="button" data-commit="replace">استبدال كل السجل</button><button class="btn" type="button" data-commit="merge">تحديث الموجودين وإضافة الجدد</button><button class="btn" type="button" data-cancel>إلغاء</button></div></div>` : ""}
        <p class="sa-msg" id="saMsg">${esc(S.msg)}</p></div>
        ${impPanel()}
        <div class="sa-panel"><h3>تجديد أو إضافة بطاقة</h3>
          <form class="sa-grid" id="saForm"><label>رقم الموظف<input id="fEmp" required list="saEmps" placeholder="مثال: S-1156"><datalist id="saEmps">${S.rows.map((c) => `<option value="${esc(c.emp)}">${esc(c.name)}</option>`).join("")}</datalist></label>
          <label>الاسم (لموظف جديد)<input id="fName"></label><label>تاريخ الانتهاء الجديد<input type="date" id="fExp" required></label><label>ملاحظة<input id="fRem" placeholder="ID VALIDE"></label>
          <div><button class="btn pri" type="submit">حفظ</button></div></form>
          <p class="sa-hint">آخر تحديث للسجل: ${dmy(S.asof)} · ${S.rows.length} بطاقة.</p></div>`;
    }

    /* ---------- المرفقات: صور ومستندات عامل مشارك / الإقامة / TUV ---------- */
    async function fileUrl(id) { const r = await fetch(BASE + "/files?id=" + encodeURIComponent(id), { headers: H() }); if (!r.ok) throw new Error("تعذّر جلب الملف"); return URL.createObjectURL(await r.blob()); }
    async function viewFile(id) { try { window.open(await fileUrl(id), "_blank", "noopener"); } catch (e) { alert(e.message); } }
    const thumbCache = {};
    const loadThumb = (img) => { const id = img.dataset.fid; (thumbCache[id] ? Promise.resolve(thumbCache[id]) : fileUrl(id).then((u) => (thumbCache[id] = u))).then((u) => { img.src = u; }).catch(() => { img.alt = "تعذّر العرض"; }); };
    const thumbIO = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { thumbIO.unobserve(x.target); loadThumb(x.target); } }), { rootMargin: "200px" }) : null;
    function hydrateThumbs() { el.querySelectorAll("img[data-fid]:not([src])").forEach((img) => (thumbIO ? thumbIO.observe(img) : loadThumb(img))); }
    function shrink(f) {
      return new Promise((res) => {
        if (!/^image\//.test(f.type) || f.size < 1.2e6) return res(f);
        const img = new Image(), u = URL.createObjectURL(f);
        img.onload = () => { const k = Math.min(1, 2200 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob((b) => res(b ? new File([b], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f), "image/jpeg", 0.85); };
        img.onerror = () => res(f); img.src = u;
      });
    }
    async function upload(f) {
      const g = await shrink(f);
      if (g.size > 5 * 1024 * 1024) throw new Error(f.name + " أكبر من 5 ميجابايت");
      const r = await fetch(BASE + "/files?scope=cards&name=" + encodeURIComponent(g.name || f.name) + "&type=" + encodeURIComponent(g.type || f.type || "application/octet-stream"), { method: "PUT", headers: { ...H(), "content-type": g.type || "application/octet-stream" }, body: g });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "تعذّر رفع الملف"); return j;
    }
    async function addFiles(emp, type, files) {
      const metas = [];
      for (const f of files) metas.push(await upload(f));
      const rows = S.rows.map((c) => c.emp !== emp ? c : { ...c, files: { ...(c.files || {}), [type]: ((c.files || {})[type] || []).concat(metas.map((m) => ({ id: m.id, name: m.name, type: m.type, at: iso(today()) }))) } });
      await save(rows); return metas.length;
    }
    async function delFile(id, type) {
      if (!confirm("حذف هذا المرفق؟")) return;
      try { await fetch(BASE + "/files?id=" + encodeURIComponent(id), { method: "DELETE", headers: H() }); const emp = S.att;
        await save(S.rows.map((c) => c.emp !== emp ? c : { ...c, files: { ...(c.files || {}), [type]: ((c.files || {})[type] || []).filter((x) => x.id !== id) } })); render(); } catch (e) { alert(e.message); }
    }
    function attModal() {
      const c = enrich(S.rows).find((x) => x.emp === S.att); if (!c) return "";
      const sec = (t) => { const fl = (c.files || {})[t] || [], d = c[CT[t].field], l = t === "iqama" ? c.leftIqama : t === "tuv" ? c.leftTuv : t === "sceco" ? c.leftSceco : c.left;
        return `<section class="sa-attsec"><div class="sa-atth"><h4>${CT[t].label}</h4><span class="${d ? (l < 0 ? "pill p-bad" : l <= 30 ? "pill p-warn" : "pill p-ok") : "sa-mut"}">${d ? "تنتهي " + dmy(d) : "لا تاريخ انتهاء"}</span></div>
          <div class="sa-attl">${fl.map((f) => `<div class="sa-attf">${/^image\//.test(f.type) ? `<button type="button" class="sa-th" data-attview="${esc(f.id)}" aria-label="عرض ${esc(f.name)}"><img data-fid="${esc(f.id)}" alt="${esc(f.name)}"></button>` : `<button type="button" class="btn sm" data-attview="${esc(f.id)}">📄 ${esc(f.name)}</button>`}${canEdit ? `<button type="button" class="sa-x" data-attdel="${esc(f.id)}" data-atttype="${t}" aria-label="حذف ${esc(f.name)}">×</button>` : ""}</div>`).join("") || '<span class="sa-mut">لا مرفقات بعد.</span>'}</div>
          ${canEdit ? `<div class="sa-btns"><label class="btn sm pri">تصوير<input type="file" accept="image/*" capture="environment" data-up="${t}" hidden></label><label class="btn sm">إرفاق ملف<input type="file" accept="image/*,application/pdf,.doc,.docx" multiple data-up="${t}" hidden></label></div>` : ""}</section>`; };
      return `<div class="sa-ov" role="dialog" aria-modal="true" aria-label="مرفقات ${esc(c.name)}"><div class="sa-dlg"><div class="sa-atth"><h3>مرفقات ${esc(c.name)} <span class="sa-mut ltr">${esc(c.emp)}</span></h3><button class="btn sm" type="button" data-attclose>إغلاق</button></div>
        <p class="sa-hint">صور ومستندات بطاقة عامل مشارك والإقامة وTUV وسكيكو. تُحفظ في منصة الوبران وتُعرض لمن له صلاحية على بطاقات السلامة.</p>${Object.keys(CT).map(sec).join("")}<p class="sa-msg" id="attMsg"></p></div></div>`;
    }

    /* ---------- استيراد تواريخ الانتهاء لكل بطاقة: لصق / صورة / ملف ---------- */
    const nzs = (t) => String(t ?? "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[ً-ْ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
    function matchRow(x) {
      const emp = String(x.emp || "").trim().toUpperCase(), iq = String(x.iqama || "").replace(/\D/g, ""), nm = nzs(x.name);
      return S.rows.find((c) => emp && String(c.emp).toUpperCase() === emp) || S.rows.find((c) => iq && String(c.iqama || "").replace(/\D/g, "") === iq) || S.rows.find((c) => nm && nm.length > 5 && nzs(c.name) === nm) || null;
    }
    function impSet(list, src, note) {
      const f = CT[S.imp.type].field;
      S.imp.rows = list.filter((x) => x.expiry || x.exp).map((x) => { const exp = parseDate(x.expiry || x.exp) || null, m = matchRow(x); return { ...x, exp, match: m ? m.emp : null, mname: m ? m.name : "", old: m ? m[f] || "" : "" }; });
      S.imp.src = src || null; S.imp.note = note || ""; S.msg = ""; render();
    }
    function fromTable(aoa) {
      let hi = -1, col = null;
      for (let i = 0; i < Math.min(aoa.length, 15); i++) {
        const h = (aoa[i] || []).map((x) => nzs(x).replace(/\s/g, "")), cm = {};
        h.forEach((x, j) => { if (/^emp|رقمالموظف|كودالموظف/.test(x)) cm.emp = j; else if (/iqama|اقامه|الاقامه|هويه|رقمالهويه/.test(x)) cm.iqama = cm.iqama ?? j; else if (/name|الاسم|اسمالعامل/.test(x)) cm.name = j; else if (/exp|انتهاء|الانتهاء|صلاحيه|valid/.test(x)) cm.exp = j; });
        if (cm.exp != null && (cm.emp != null || cm.iqama != null || cm.name != null)) { hi = i; col = cm; break; }
      }
      if (hi < 0) return null;
      return aoa.slice(hi + 1).filter((r) => r && r.length).map((r) => ({ emp: col.emp != null ? String(r[col.emp] ?? "").trim() : "", iqama: col.iqama != null ? String(r[col.iqama] ?? "").trim() : "", name: col.name != null ? String(r[col.name] ?? "").trim() : "", expiry: r[col.exp] })).filter((x) => (x.emp || x.iqama || x.name) && x.expiry != null && x.expiry !== "");
    }
    function fromLines(t) {
      const out = [];
      t.split(/\r?\n/).forEach((ln) => {
        const s1 = nzs(ln); if (!s1) return;
        const dm = s1.match(/\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/); if (!dm) return;
        const emp = (s1.match(/\b[a-z]{1,2}-\d{1,5}\b/i) || [""])[0].toUpperCase(), iq = (s1.replace(dm[0], "").match(/\b\d{10}\b/) || [""])[0];
        const name = ln.replace(dm[0], "").replace(emp, "").replace(iq, "").replace(/[\t|,;]+/g, " ").replace(/\s+/g, " ").trim();
        out.push({ emp, iqama: iq, name: emp || iq ? "" : name, expiry: dm[0] });
      });
      return out;
    }
    async function aiExtract(payload, label, src) {
      S.imp.note = "جارٍ قراءة " + label + " بالذكاء الاصطناعي…"; S.imp.rows = null; render();
      try {
        const r = await fetch(BASE + "/card-extract", { method: "POST", headers: { "content-type": "application/json", ...H() }, body: JSON.stringify({ ...payload, type: S.imp.type }) });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "تعذّر القراءة");
        if (!(j.rows || []).length) throw new Error("لم أجد بطاقات في " + label);
        impSet(j.rows.map((x) => ({ ...x, expiry: x.expiry || null })), src, [j.notes, j.rows.some((x) => !x.expiry && x.expiryHijri) ? "بعض التواريخ هجرية فقط ولم تُحوَّل؛ أدخلها يدوياً." : ""].filter(Boolean).join(" · "));
      } catch (e) { S.imp.note = e.message; render(); }
    }
    const b64 = (f) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(f); });
    async function impFile(f) {
      const n = f.name.toLowerCase();
      if (/\.(xlsx|xls|csv)$/.test(n)) {
        if (typeof XLSX === "undefined") { S.imp.note = "مكتبة Excel لم تُحمَّل بعد."; return render(); }
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: "array", cellDates: false }); let rows = [];
        wb.SheetNames.forEach((sn) => { const r = fromTable(XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: "" })); if (r) rows = rows.concat(r); });
        if (!rows.length) { S.imp.note = "لم أجد في الملف أعمدة (رقم الموظف أو الإقامة أو الاسم) مع تاريخ الانتهاء."; return render(); }
        return impSet(rows, null, "من ملف " + f.name);
      }
      if (/\.pdf$/.test(n) || /^image\//.test(f.type)) {
        const g = /^image\//.test(f.type) ? await shrink(f) : f;
        if (g.size > 4 * 1024 * 1024) { S.imp.note = "الملف أكبر من 4 ميجابايت."; return render(); }
        return aiExtract(/\.pdf$/.test(n) ? { kind: "pdf", data: await b64(g) } : { kind: "image", media_type: g.type || "image/jpeg", data: await b64(g) }, f.name, f);
      }
      S.imp.note = "نوع الملف غير مدعوم: " + f.name; render();
    }
    function impPaste() {
      const t = (el.querySelector("#impTxt") || {}).value || ""; if (!t.trim()) { S.imp.note = "الصق نصاً أو جدولاً أولاً."; return render(); }
      const aoa = t.split(/\r?\n/).map((l) => l.split("\t")), tbl = aoa.some((r) => r.length > 1) ? fromTable(aoa) : null;
      const rows = tbl && tbl.length ? tbl : fromLines(t);
      if (rows.length) return impSet(rows, null, "من النص الملصوق");
      aiExtract({ kind: "text", text: t }, "النص", null);
    }
    async function impCommit(btn) {
      const f = CT[S.imp.type].field, ok = S.imp.rows.filter((x) => x.match && x.exp);
      if (!ok.length) { S.imp.note = "لا صفوف مطابقة بتاريخ صالح."; return render(); }
      btn.disabled = true;
      try {
        const map = Object.fromEntries(ok.map((x) => [x.match, x.exp]));
        let rows = S.rows.map((c) => map[c.emp] ? { ...c, [f]: map[c.emp] } : c);
        await save(rows);
        let att = 0; const ch = el.querySelector("#impAttach");
        if (S.imp.src && ok.length === 1 && ch && ch.checked) att = await addFiles(ok[0].match, S.imp.type, [S.imp.src]);
        S.msg = `حُدّث تاريخ «${CT[S.imp.type].label}» لـ ${ok.length} عامل${att ? " وأُرفقت صورة البطاقة" : ""}.`; S.imp = { type: S.imp.type, rows: null, src: null, note: "" }; render();
      } catch (e) { S.imp.note = e.message; btn.disabled = false; render(); }
    }
    function impPanel() {
      const I = S.imp, rows = I.rows, f = CT[I.type].field;
      const ok = rows ? rows.filter((x) => x.match && x.exp).length : 0;
      return `<div class="sa-panel"><h3>استيراد تواريخ الانتهاء</h3><p class="sa-hint">اختر البطاقة ثم إحدى الطرق الثلاث. يُطابَق العامل برقم الموظف أو رقم الإقامة أو الاسم، وتُراجع النتائج قبل الحفظ.</p>
        <div class="sa-presets" role="radiogroup" aria-label="نوع البطاقة">${Object.entries(CT).map(([k, v]) => `<button class="chip" type="button" data-imptype="${k}" aria-pressed="${I.type === k}">${v.label}</button>`).join("")}</div>
        <div class="sa-imp">
          <div class="sa-impc"><b>١ · لصق</b><textarea id="impTxt" rows="4" placeholder="الصق جدولاً من Excel (رقم الموظف/الإقامة/الاسم + تاريخ الانتهاء) أو نصاً"></textarea><button class="btn" type="button" data-impgo>قراءة النص</button></div>
          <div class="sa-impc"><b>٢ · صورة</b><span class="sa-mut">صوّر البطاقة بالجوال أو اختر صورة</span><label class="btn pri">تصوير البطاقة<input type="file" accept="image/*" capture="environment" id="impCam" hidden></label></div>
          <div class="sa-impc"><b>٣ · ملف</b><span class="sa-mut">Excel أو CSV أو PDF أو صورة</span><label class="btn">اختيار ملف<input type="file" accept=".xlsx,.xls,.csv,.pdf,image/*" id="impFile" hidden></label></div>
        </div>
        ${I.note ? `<p class="sa-msg">${esc(I.note)}</p>` : ""}
        ${rows ? `<div class="sa-tbl"><table class="sa-t"><thead><tr><th>المقروء</th><th>العامل في السجل</th><th>${CT[I.type].label}: الحالي</th><th>الجديد</th><th></th></tr></thead><tbody>
          ${rows.map((x) => `<tr class="${x.match && x.exp ? "" : "sa-row-bad"}"><td class="ltr">${esc([x.emp, x.iqama, x.name].filter(Boolean).join(" · "))}</td><td>${x.match ? esc(x.match + " — " + x.mname) : '<span class="pill p-bad">غير موجود في السجل</span>'}</td><td>${x.old ? dmy(x.old) : "—"}</td><td>${x.exp ? dmy(x.exp) : '<span class="pill p-warn">تاريخ غير مقروء</span>'}</td><td>${x.match && x.exp && x.old === x.exp ? '<span class="sa-mut">بلا تغيير</span>' : ""}</td></tr>`).join("")}</tbody></table></div>
          ${I.src && ok === 1 ? `<label class="sa-chk"><input type="checkbox" id="impAttach" checked> إرفاق صورة البطاقة بملف العامل</label>` : ""}
          <div class="sa-btns"><button class="btn pri" type="button" data-impcommit ${ok ? "" : "disabled"}>حفظ ${ok} تاريخ</button><button class="btn" type="button" data-impclear>إلغاء</button></div>` : ""}</div>`;
    }

    /* ---------- العرض التقديمي: غلاف، ملخص، ثم شريحة لكل عامل (الاسم أعلى وصور بطاقاته أسفل)، وختام ---------- */
    async function deck(list) {
      if (!list.length) return toast("لا يوجد عمال في الفلتر الحالي لعرضهم.");
      if (list.length > 150 && !confirm("العرض سيضم " + list.length + " عاملاً (شريحة لكل عامل). يُفضّل تضييق الفلتر. متابعة؟")) return;
      const w = window.open("", "_blank"); if (!w) return toast("اسمح بالنوافذ المنبثقة لفتح العرض التقديمي.");
      w.document.write('<!doctype html><html dir="rtl"><meta charset="utf-8"><title>تجهيز العرض…</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#0F2537;color:#F7F3EE;font:600 18px Tahoma,sans-serif"><p id="p">جارٍ تجهيز العرض التقديمي…</p></body></html>');
      const ids = []; list.forEach((c) => Object.keys(CT).forEach((t) => { const f = ((c.files || {})[t] || [])[0]; if (f && /^image\//.test(f.type) && !thumbCache[f.id]) ids.push(f.id); }));
      let done = 0; const q = ids.slice();
      const pr = () => { try { w.document.getElementById("p").textContent = "جارٍ تحميل صور البطاقات… " + done + " / " + ids.length; } catch (e) {} };
      async function job() { while (q.length) { const id = q.shift(); try { thumbCache[id] = await fileUrl(id); } catch (e) {} done++; pr(); } }
      pr(); await Promise.all([0, 1, 2, 3, 4, 5].map(job));
      const logo = new URL(opt.logo || "img/wabran-logo.png", location.href).href;
      // صفحة مستقلة (Blob) حتى تعمل أزرار التنقل والطباعة في كل المتصفحات
      w.location.replace(URL.createObjectURL(new Blob([deckHtml(list, logo)], { type: "text/html;charset=utf-8" })));
    }
    function deckHtml(list, logo) {
      const T = Object.keys(CT), N = list.length, date = dmy(iso(today()));
      const stOf = (d, l) => !d ? ["none", "بلا تاريخ"] : l < 0 ? ["bad", "منتهية منذ " + -l + " يوم"] : l <= 30 ? ["warn", "متبقٍ " + l + " يوم"] : ["ok", "سارية · متبقٍ " + l + " يوم"];
      const worst = (c) => { const ls = T.map((t) => c[CT[t].field] ? leftOf(c, CT[t].field) : null).filter((x) => x != null); if (!ls.length) return ["none", "لا تواريخ مسجلة"]; const m = Math.min(...ls); return m < 0 ? ["bad", "لديه بطاقة منتهية"] : m <= 30 ? ["warn", "بطاقة تنتهي قريباً"] : ["ok", "كل البطاقات سارية"]; };
      const ini = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
      const sec = (k) => `<svg viewBox="0 0 24 24" width="${k}" height="${k}" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="#F37021"/></svg>`;
      const brand = `<div class="brand"><span class="lg"><img src="${esc(logo)}" alt=""></span><span class="bt"><b>شركة ناصر مانع الوبران وشركاه</b><small>مقاول مشاريع قطاع الطاقة · فرع نجران</small></span></div>
        <div class="brand2">${sec(26)}<span class="bt"><b>السعودية للطاقة</b><small>مشاريع منطقة نجران</small></span></div>`;
      let n = 0; const total = N + 3;
      const frame = (cls, body) => { n++; return `<section class="sl ${cls}"><header class="hd">${brand}</header><div class="bd">${body}</div><footer class="ft"><span>تقرير بطاقات السلامة والتصاريح · ${date}</span><b>Project manager &nbsp;Eng &nbsp;Ahmed Zahran</b><span class="pg">${n} / ${total}</span></footer></section>`; };
      // إحصاء لكل نوع
      const stat = T.map((t) => { const k = CT[t].field, c = (v) => list.filter((x) => dMatch(x[k], leftOf(x, k), v)).length; return { t, l: CT[t].label, e: c("exp"), s: c("s30"), ok: c("gt30"), none: c("none"), img: list.filter((x) => ((x.files || {})[t] || []).length).length }; });
      const expW = list.filter((x) => T.some((t) => dMatch(x[CT[t].field], leftOf(x, CT[t].field), "exp"))).length;
      const totE = stat.reduce((a, x) => a + x.e, 0), totS = stat.reduce((a, x) => a + x.s, 0), miss = stat.reduce((a, x) => a + (N - x.img), 0);
      const grps = [...new Set(list.map((c) => c.grp))].map((g) => ({ g, n: list.filter((c) => c.grp === g).length, e: list.filter((c) => c.grp === g && T.some((t) => dMatch(c[CT[t].field], leftOf(c, CT[t].field), "exp"))).length })).sort((a, b) => b.n - a.n).slice(0, 7);
      // الغلاف
      n++;
      const cover = `<section class="sl cover"><div class="cv-bg">${window.NJ ? NJ.scene("deck") : ""}</div><div class="cv">
          <div class="cv-top">${brand}</div>
          <p class="kick">إدارة الموارد البشرية والسلامة · فرع نجران</p>
          <h1>تقرير بطاقات السلامة<br>والتصاريح للعمالة</h1>
          <p class="cv-f">${esc(describe())}</p>
          <div class="cv-k"><span><b>${N}</b>عامل</span><span><b>${totE}</b>بطاقة منتهية</span><span><b>${totS}</b>تنتهي خلال 30 يوماً</span><span><b>${date}</b>تاريخ التقرير</span></div>
          <p class="cv-by">إعداد: <b>Project manager &nbsp;Eng &nbsp;Ahmed Zahran</b></p></div></section>`;
      // الملخص
      const summary = frame("sum", `<h2>الملخص التنفيذي</h2><p class="lead">${esc(describe())} — ${N} عامل، منهم <b>${expW}</b> لديهم بطاقة منتهية واحدة على الأقل.</p>
        <div class="kp"><div><b>${N}</b><span>إجمالي العمال</span></div><div class="bad"><b>${totE}</b><span>بطاقات منتهية</span></div><div class="warn"><b>${totS}</b><span>تنتهي خلال 30 يوماً</span></div><div class="none"><b>${miss}</b><span>صور بطاقات ناقصة</span></div></div>
        <div class="two"><div class="box"><h3>حالة كل بطاقة</h3>${stat.map((x) => { const tt = Math.max(1, N); return `<div class="row"><span class="rl">${x.l}</span><span class="bar">${[["bad", x.e], ["warn", x.s], ["ok", x.ok], ["none", x.none]].map(([c, v]) => v ? `<i class="${c}" style="width:${(v / tt) * 100}%">${v}</i>` : "").join("")}</span></div>`; }).join("")}
          <p class="lg2"><i class="bad"></i>منتهية <i class="warn"></i>خلال 30 يوماً <i class="ok"></i>سارية <i class="none"></i>بلا تاريخ</p></div>
          <div class="box"><h3>حسب الجنسية</h3><table>${grps.map((g) => `<tr><td>${esc(GRP[g.g] || g.g)}</td><td><span class="hb"><i style="width:${(g.n / Math.max(1, grps[0].n)) * 100}%"></i></span></td><td class="nm">${g.n}</td><td class="nm r">${g.e ? g.e + " منتهية" : ""}</td></tr>`).join("")}</table></div></div>`);
      // شرائح العمال
      const slides = list.map((c) => {
        const [wc, wl] = worst(c);
        const tiles = T.map((t) => { const k = CT[t].field, d = c[k], l = leftOf(c, k), [sc, sl] = stOf(d, l), f = ((c.files || {})[t] || [])[0], u = f && thumbCache[f.id];
          return `<div class="tile ${sc}"><div class="tl"><b>${CT[t].label}</b><span class="dot"></span></div>
            <div class="im">${u ? `<img src="${u}" alt="${esc(CT[t].label)}">` : f ? `<span class="ph">📄<small>مستند مرفق: ${esc(f.name)}</small></span>` : `<span class="ph">لم تُرفق صورة</span>`}</div>
            <div class="tf"><span>تاريخ الانتهاء<b>${d ? dmy(d) : "—"}</b></span><em class="pl ${sc}">${sl}</em></div></div>`; }).join("");
        return frame("wk", `<div class="who"><span class="av">${esc(ini(c.name))}</span><div class="wn"><h2 dir="auto">${esc(c.name || "—")}</h2>
            <p><span>رقم الموظف <b dir="ltr">${esc(c.emp)}</b></span><span>الجنسية <b>${esc(GRP[c.grp] || c.grp)}</b></span>${c.iqama ? `<span>الإقامة <b dir="ltr">${esc(c.iqama)}</b></span>` : ""}${c.sap ? `<span>SAP <b dir="ltr">${esc(c.sap)}</b></span>` : ""}${c.badge ? `<span>بطاقة المقاول <b dir="ltr">${esc(c.badge)}</b></span>` : ""}</p></div>
            <em class="pl big ${wc}">${wl}</em></div>
          <div class="tiles">${tiles}</div>${c.remark ? `<p class="rm">ملاحظة: <span dir="auto">${esc(c.remark)}</span></p>` : ""}`);
      }).join("");
      const close = frame("end", `<div class="endc">${sec(64)}<h2>التوصيات</h2><ul>
          ${totE ? `<li>تجديد <b>${totE}</b> بطاقة منتهية لدى <b>${expW}</b> عامل قبل دخولهم مواقع العمل.</li>` : "<li>لا توجد بطاقات منتهية في هذا الفلتر.</li>"}
          ${totS ? `<li>جدولة تجديد <b>${totS}</b> بطاقة تنتهي خلال 30 يوماً.</li>` : ""}
          ${miss ? `<li>استكمال <b>${miss}</b> صورة بطاقة ناقصة في منصة بطاقات السلامة.</li>` : "<li>كل صور البطاقات مكتملة.</li>"}
        </ul><p class="sig">Project manager &nbsp;Eng &nbsp;Ahmed Zahran</p></div>`);
      return deckDoc("تقرير بطاقات السلامة · " + date, cover + summary + slides + close, "", "__saPptx");
    }

    /* ---------- تصدير العرض التقديمي PowerPoint (PPTX قابل للتعديل): نفس الشرائح — غلاف، ملخص بمخططات، شريحة لكل عامل، ختام ---------- */
    function loadPptx() {
      return window.PptxGenJS ? Promise.resolve() : new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = opt.pptxLib || new URL("pptxgen.bundle.js", SELF).href; sc.onload = res; sc.onerror = () => rej(new Error("تعذّر تحميل مكتبة PowerPoint. تحقق من الاتصال.")); document.head.appendChild(sc); });
    }
    const toData = (u) => fetch(u).then((r) => r.blob()).then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }));
    const dimsOf = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth || 4, i.naturalHeight || 3]); i.onerror = () => res([4, 3]); i.src = src; });
    function sceneData() {
      if (!window.NJ) return Promise.resolve(null);
      return new Promise((res) => {
        const svg = NJ.scene("ppt").replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" ');
        const i = new Image(), u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        i.onload = () => { const c = document.createElement("canvas"); c.width = 1600; c.height = 900; c.getContext("2d").drawImage(i, 0, 0, 1600, 900); URL.revokeObjectURL(u); try { res(c.toDataURL("image/jpeg", 0.88)); } catch (e) { res(null); } };
        i.onerror = () => res(null); i.src = u;
      });
    }
    let pptBusy = false;
    async function pptxExport(list) {
      if (!list.length) return toast("لا يوجد عمال في الفلتر الحالي.");
      if (pptBusy) return; pptBusy = true;
      try {
        toast("جارٍ تجهيز ملف PowerPoint…");
        await loadPptx();
        const T = Object.keys(CT), N = list.length, date = dmy(iso(today()));
        // الصور: أول صورة لكل بطاقة
        const need = []; list.forEach((c) => T.forEach((t) => { const f = ((c.files || {})[t] || [])[0]; if (f && /^image\//.test(f.type)) need.push(f.id); }));
        const imgs = {}; let done = 0; const q = [...new Set(need)];
        async function job() { while (q.length) { const id = q.shift(); try { if (!thumbCache[id]) thumbCache[id] = await fileUrl(id); const d = await toData(thumbCache[id]); imgs[id] = { d, wh: await dimsOf(d) }; } catch (e) {} done++; if (done % 5 === 0) toast("جارٍ تحميل صور البطاقات… " + done + " / " + need.length); } }
        await Promise.all([0, 1, 2, 3, 4, 5].map(job));
        let logo = null; try { logo = await toData(new URL(opt.logo || "img/wabran-logo.png", location.href).href); } catch (e) {}
        const scene = await sceneData();
        const C = { navy: "0F2537", navy2: "1A3550", orange: "F37021", sand: "C89B6E", clay: "F7F3EE", red: "C62B22", amber: "D95E16", green: "0E8A5F", gray: "94A3B8", ink: "1E293B", mut: "64748B", line: "E2E8F0" };
        const F = "Tahoma", R = { fontFace: F, rtlMode: true, align: "right" };
        const pp = new PptxGenJS(); pp.layout = "LAYOUT_WIDE"; pp.rtlMode = true; pp.title = "تقرير بطاقات السلامة والتصاريح"; pp.author = "Project manager Eng Ahmed Zahran"; pp.company = "شركة ناصر مانع الوبران وشركاه";
        const W = 13.333, Hh = 7.5;
        const brand = (sl, dark) => {
          if (logo) { sl.addShape(pp.ShapeType.roundRect, { x: 12.3, y: 0.13, w: 0.74, h: 0.66, fill: { color: "FFFFFF" }, rectRadius: 0.08, line: { color: "FFFFFF" } }); sl.addImage({ data: logo, x: 12.36, y: 0.18, w: 0.62, h: 0.56, sizing: { type: "contain", w: 0.62, h: 0.56 } }); }
          sl.addText([{ text: "شركة ناصر مانع الوبران وشركاه", options: { fontSize: 15, bold: true, color: C.clay, breakLine: true } }, { text: "مقاول مشاريع قطاع الطاقة · فرع نجران", options: { fontSize: 10, color: C.sand } }], { ...R, x: 6.6, y: 0.12, w: 5.55, h: 0.68, valign: "middle" });
          sl.addShape(pp.ShapeType.rect, { x: 0.45, y: 0.28, w: 0.07, h: 0.38, fill: { color: C.orange }, line: { color: C.orange } });
          sl.addText([{ text: "السعودية للطاقة", options: { fontSize: 14, bold: true, color: C.clay, breakLine: true } }, { text: "مشاريع منطقة نجران", options: { fontSize: 10, color: C.sand } }], { ...R, align: "left", x: 0.6, y: 0.12, w: 3.2, h: 0.68, valign: "middle" });
        };
        let no = 0; const total = N + 3;
        const frame = () => {
          const sl = pp.addSlide(); no++;
          sl.background = { color: "FFFFFF" };
          sl.addShape(pp.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.92, fill: { color: C.navy }, line: { color: C.navy } });
          sl.addShape(pp.ShapeType.rect, { x: 0, y: 0.92, w: W, h: 0.05, fill: { color: C.orange }, line: { color: C.orange } });
          brand(sl);
          sl.addShape(pp.ShapeType.rect, { x: 0, y: Hh - 0.45, w: W, h: 0.45, fill: { color: C.clay }, line: { color: "E6DCCD" } });
          sl.addText("تقرير بطاقات السلامة والتصاريح · " + date, { ...R, x: 8.3, y: Hh - 0.45, w: 4.6, h: 0.45, fontSize: 10, color: C.mut, valign: "middle" });
          sl.addText("Project manager  Eng  Ahmed Zahran", { fontFace: F, x: 4.2, y: Hh - 0.45, w: 4.9, h: 0.45, fontSize: 11, bold: true, color: C.navy, align: "center", valign: "middle" });
          sl.addText(no + " / " + total, { fontFace: F, x: 0.4, y: Hh - 0.45, w: 1.5, h: 0.45, fontSize: 10, color: C.mut, align: "left", valign: "middle" });
          return sl;
        };
        // الإحصاء
        const stat = T.map((t) => { const k = CT[t].field, cnt = (v) => list.filter((x) => dMatch(x[k], leftOf(x, k), v)).length; return { l: CT[t].label, e: cnt("exp"), s: cnt("s30"), ok: cnt("gt30"), none: cnt("none"), img: list.filter((x) => ((x.files || {})[t] || []).length).length }; });
        const expW = list.filter((x) => T.some((t) => dMatch(x[CT[t].field], leftOf(x, CT[t].field), "exp"))).length;
        const totE = stat.reduce((a, x) => a + x.e, 0), totS = stat.reduce((a, x) => a + x.s, 0), miss = stat.reduce((a, x) => a + (N - x.img), 0);
        const grps = [...new Set(list.map((c) => c.grp))].map((g) => ({ g: GRP[g] || g, n: list.filter((c) => c.grp === g).length })).sort((a, b) => b.n - a.n).slice(0, 8);
        // ١ الغلاف
        { const sl = pp.addSlide(); no++; sl.background = { color: C.navy };
          if (scene) sl.addImage({ data: scene, x: 0, y: 0, w: W, h: Hh });
          sl.addShape(pp.ShapeType.rect, { x: 4.6, y: 0, w: W - 4.6, h: Hh, fill: { color: C.navy, transparency: 12 }, line: { color: C.navy, transparency: 100 } });
          brand(sl);
          sl.addText("إدارة الموارد البشرية والسلامة · فرع نجران", { ...R, x: 5, y: 2.05, w: 7.9, h: 0.45, fontSize: 16, bold: true, color: C.orange });
          sl.addText("تقرير بطاقات السلامة والتصاريح للعمالة", { ...R, x: 5, y: 2.5, w: 7.9, h: 1.5, fontSize: 40, bold: true, color: "FFFFFF", valign: "top" });
          sl.addText(describe(), { ...R, x: 5, y: 4.0, w: 7.9, h: 0.5, fontSize: 14, color: C.sand });
          [[N, "عامل"], [totE, "بطاقة منتهية"], [totS, "تنتهي خلال 30 يوماً"], [date, "تاريخ التقرير"]].forEach(([v, l], i) => { const x = 12.9 - (i + 1) * 1.98; sl.addShape(pp.ShapeType.roundRect, { x, y: 4.7, w: 1.85, h: 1.0, fill: { color: "FFFFFF", transparency: 90 }, line: { color: "FFFFFF", transparency: 75 }, rectRadius: 0.1 });
            sl.addText([{ text: String(v), options: { fontSize: i === 3 ? 17 : 24, bold: true, color: "FFFFFF", breakLine: true } }, { text: l, options: { fontSize: 10, color: "D7DEE6" } }], { ...R, x: x + 0.08, y: 4.72, w: 1.69, h: 0.96, valign: "middle" }); });
          sl.addText([{ text: "إعداد: ", options: { color: "9DB0C3" } }, { text: "Project manager  Eng  Ahmed Zahran", options: { color: C.clay, bold: true } }], { ...R, x: 5, y: 6.3, w: 7.9, h: 0.4, fontSize: 12 }); }
        // ٢ الملخص
        { const sl = frame();
          sl.addText("الملخص التنفيذي", { ...R, x: 0.5, y: 1.15, w: 12.33, h: 0.55, fontSize: 26, bold: true, color: C.navy });
          sl.addText(describe() + " — " + N + " عامل، منهم " + expW + " لديهم بطاقة منتهية واحدة على الأقل.", { ...R, x: 0.5, y: 1.7, w: 12.33, h: 0.4, fontSize: 13, color: C.mut });
          [[N, "إجمالي العمال", C.navy], [totE, "بطاقات منتهية", C.red], [totS, "تنتهي خلال 30 يوماً", C.amber], [miss, "صور بطاقات ناقصة", C.gray]].forEach(([v, l, col], i) => { const x = 12.83 - (i + 1) * 3.0 + 0.1;
            sl.addShape(pp.ShapeType.rect, { x, y: 2.25, w: 2.9, h: 1.1, fill: { color: C.clay }, line: { color: C.clay } }); sl.addShape(pp.ShapeType.rect, { x: x + 2.82, y: 2.25, w: 0.08, h: 1.1, fill: { color: col }, line: { color: col } });
            sl.addText([{ text: String(v), options: { fontSize: 30, bold: true, color: col === C.gray ? C.navy : col, breakLine: true } }, { text: l, options: { fontSize: 11, color: C.mut } }], { ...R, x: x + 0.1, y: 2.27, w: 2.6, h: 1.06, valign: "middle" }); });
          const labels = stat.map((x) => x.l);
          sl.addChart(pp.ChartType.bar, [{ name: "منتهية", labels, values: stat.map((x) => x.e) }, { name: "خلال 30 يوماً", labels, values: stat.map((x) => x.s) }, { name: "سارية", labels, values: stat.map((x) => x.ok) }, { name: "بلا تاريخ", labels, values: stat.map((x) => x.none) }],
            { x: 5.2, y: 3.55, w: 7.63, h: 2.85, barDir: "bar", barGrouping: "stacked", chartColors: [C.red, C.orange, C.green, C.gray], showLegend: true, legendPos: "b", legendFontFace: F, legendFontSize: 10, catAxisLabelFontFace: F, catAxisLabelFontSize: 11, valAxisHidden: true, valGridLine: { style: "none" }, showValue: true, dataLabelFormatCode: "0;;;", dataLabelColor: "FFFFFF", dataLabelFontSize: 9, showTitle: true, title: "حالة كل بطاقة", titleFontFace: F, titleFontSize: 13, titleColor: C.navy });
          sl.addChart(pp.ChartType.bar, [{ name: "العمال", labels: grps.map((g) => g.g), values: grps.map((g) => g.n) }],
            { x: 0.5, y: 3.55, w: 4.5, h: 2.85, barDir: "bar", chartColors: [C.sand], showLegend: false, catAxisLabelFontFace: F, catAxisLabelFontSize: 10, valAxisHidden: true, valGridLine: { style: "none" }, showValue: true, dataLabelFontSize: 9, showTitle: true, title: "حسب الجنسية", titleFontFace: F, titleFontSize: 13, titleColor: C.navy }); }
        // ٣ شريحة لكل عامل
        const stOf = (d, l) => !d ? [C.gray, "بلا تاريخ", "EEF2F6", C.mut] : l < 0 ? [C.red, "منتهية منذ " + -l + " يوم", "FDE4E2", "B42318"] : l <= 30 ? [C.orange, "متبقٍ " + l + " يوم", "FEF0D6", "A15C00"] : [C.green, "سارية · متبقٍ " + l + " يوم", "D9F5EA", "057A55"];
        for (const c of list) {
          const sl = frame();
          const ls = T.map((t) => c[CT[t].field] ? leftOf(c, CT[t].field) : null).filter((x) => x != null), m = ls.length ? Math.min(...ls) : null;
          const [wf, wt, wc] = m == null ? ["EEF2F6", "لا تواريخ مسجلة", C.mut] : m < 0 ? ["FDE4E2", "لديه بطاقة منتهية", "B42318"] : m <= 30 ? ["FEF0D6", "بطاقة تنتهي قريباً", "A15C00"] : ["D9F5EA", "كل البطاقات سارية", "057A55"];
          const ini = String(c.name || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
          sl.addShape(pp.ShapeType.ellipse, { x: 11.95, y: 1.13, w: 0.88, h: 0.88, fill: { color: C.navy }, line: { color: C.sand, width: 2.5 } });
          sl.addText(ini, { fontFace: F, x: 11.95, y: 1.13, w: 0.88, h: 0.88, fontSize: 20, bold: true, color: C.clay, align: "center", valign: "middle" });
          sl.addText(c.name || "—", { fontFace: F, x: 3.3, y: 1.08, w: 8.5, h: 0.6, fontSize: 26, bold: true, color: C.navy, align: "right", valign: "middle", fit: "shrink" });
          const info = [["رقم الموظف", c.emp], ["الجنسية", GRP[c.grp] || c.grp], ["الإقامة", c.iqama], ["SAP", c.sap], ["بطاقة المقاول", c.badge]].filter((x) => x[1]);
          sl.addText(info.flatMap(([k, v], i) => [{ text: k + " ", options: { color: C.mut } }, { text: String(v) + (i < info.length - 1 ? "      " : ""), options: { color: C.ink, bold: true } }]), { ...R, x: 3.3, y: 1.62, w: 8.5, h: 0.4, fontSize: 11 });
          sl.addShape(pp.ShapeType.roundRect, { x: 0.5, y: 1.3, w: 2.6, h: 0.5, fill: { color: wf }, line: { color: wf }, rectRadius: 0.25 });
          sl.addText(wt, { fontFace: F, x: 0.5, y: 1.3, w: 2.6, h: 0.5, fontSize: 13, bold: true, color: wc, align: "center", valign: "middle" });
          sl.addShape(pp.ShapeType.line, { x: 0.5, y: 2.17, w: 12.33, h: 0, line: { color: C.clay, width: 2 } });
          const tw = (12.33 - 0.75) / 4, ty = 2.35, th = c.remark ? 3.95 : 4.25;
          T.forEach((t, i) => {
            const x = 12.83 - (i + 1) * tw - i * 0.25, k = CT[t].field, d = c[k], l = leftOf(c, k), [bar, txt, pf, pc] = stOf(d, l), f = ((c.files || {})[t] || [])[0];
            sl.addShape(pp.ShapeType.rect, { x, y: ty, w: tw, h: th, fill: { color: "FFFFFF" }, line: { color: C.line, width: 1 } });
            sl.addShape(pp.ShapeType.rect, { x, y: ty, w: tw, h: 0.07, fill: { color: bar }, line: { color: bar } });
            sl.addText(CT[t].label, { ...R, x: x + 0.12, y: ty + 0.1, w: tw - 0.24, h: 0.4, fontSize: 14, bold: true, color: C.navy });
            const bx = x + 0.12, by = ty + 0.55, bw = tw - 0.24, bh = th - 1.45;
            sl.addShape(pp.ShapeType.rect, { x: bx, y: by, w: bw, h: bh, fill: { color: C.clay }, line: { color: C.clay } });
            const im = f && imgs[f.id];
            if (im) { const [iw, ih] = im.wh, k2 = Math.min(bw / iw, bh / ih), w2 = iw * k2, h2 = ih * k2; sl.addImage({ data: im.d, x: bx + (bw - w2) / 2, y: by + (bh - h2) / 2, w: w2, h: h2 }); }
            else sl.addText(f ? "مستند مرفق: " + f.name : "لم تُرفق صورة", { fontFace: F, x: bx, y: by, w: bw, h: bh, fontSize: 11, color: C.gray, align: "center", valign: "middle" });
            sl.addText([{ text: "تاريخ الانتهاء", options: { fontSize: 9, color: C.mut, breakLine: true } }, { text: d ? dmy(d) : "—", options: { fontSize: 15, bold: true, color: C.ink } }], { ...R, x: x + tw / 2, y: ty + th - 0.85, w: tw / 2 - 0.1, h: 0.75, valign: "middle" });
            sl.addShape(pp.ShapeType.roundRect, { x: x + 0.1, y: ty + th - 0.62, w: tw / 2 - 0.05, h: 0.36, fill: { color: pf }, line: { color: pf }, rectRadius: 0.18 });
            sl.addText(txt, { fontFace: F, x: x + 0.1, y: ty + th - 0.62, w: tw / 2 - 0.05, h: 0.36, fontSize: 9, bold: true, color: pc, align: "center", valign: "middle", fit: "shrink" });
          });
          if (c.remark) { sl.addShape(pp.ShapeType.roundRect, { x: 0.5, y: 6.42, w: 12.33, h: 0.5, fill: { color: "FEF6EE" }, line: { color: "FEF6EE" }, rectRadius: 0.08 }); sl.addText("ملاحظة: " + c.remark, { ...R, x: 0.65, y: 6.42, w: 12.03, h: 0.5, fontSize: 11, color: "7C4A1E", valign: "middle" }); }
        }
        // ٤ الختام
        { const sl = frame();
          sl.addText("التوصيات", { fontFace: F, x: 0.5, y: 1.4, w: 12.33, h: 0.7, fontSize: 30, bold: true, color: C.navy, align: "center" });
          const rec = [totE ? "تجديد " + totE + " بطاقة منتهية لدى " + expW + " عامل قبل دخولهم مواقع العمل." : "لا توجد بطاقات منتهية في هذا الفلتر.", totS ? "جدولة تجديد " + totS + " بطاقة تنتهي خلال 30 يوماً." : "", miss ? "استكمال " + miss + " صورة بطاقة ناقصة في منصة بطاقات السلامة." : "كل صور البطاقات مكتملة."].filter(Boolean);
          sl.addText(rec.map((r) => ({ text: r, options: { bullet: true, breakLine: true } })), { ...R, x: 2.2, y: 2.4, w: 8.9, h: 2.6, fontSize: 18, color: C.ink, paraSpaceAfter: 10 });
          sl.addShape(pp.ShapeType.line, { x: 4.9, y: 5.35, w: 3.5, h: 0, line: { color: C.orange, width: 3 } });
          sl.addText("Project manager  Eng  Ahmed Zahran", { fontFace: F, x: 3.2, y: 5.45, w: 6.9, h: 0.5, fontSize: 16, bold: true, color: C.navy, align: "center" }); }
        toast("جارٍ إنشاء الملف…");
        await pp.writeFile({ fileName: "safety-cards-presentation-" + iso(today()) + ".pptx" });
        toast("تم تصدير العرض التقديمي PowerPoint: " + (N + 3) + " شريحة.");
      } catch (e) { toast(e.message || "تعذّر تصدير PowerPoint"); }
      finally { pptBusy = false; }
    }
    window.__saPptx = () => pptxExport(filtered());
    function render() {
      const A = all();
      const tb0 = el.querySelector(".sa-tbl"), keep = tb0 ? [tb0.scrollLeft, tb0.scrollTop] : null;
      const ae = document.activeElement, fid = ae && el.contains(ae) && ae.id && ae.dataset.cf ? ae.id : null, sel = fid && ae.selectionStart != null ? ae.selectionStart : null;
      const tabs = [["overview", "الصورة العامة"], ["report", "التقارير والتصدير", filtered().length]].concat(canEdit ? [["data", "تحديث البيانات"]] : []);
      if (S.tab === "data" && !canEdit) S.tab = "overview";
      el.innerHTML = `<div class="sa">${S.msg && S.tab !== "data" ? `<div class="note">${esc(S.msg)}</div>` : ""}
        <div class="sa-tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" type="button" data-tab="${k}" aria-selected="${S.tab === k}">${l}${n != null ? ` <span class="count">${n}</span>` : ""}</button>`).join("")}</div>
        <div>${S.tab === "report" ? report() : S.tab === "data" ? data() : overview()}</div>
        <p class="sa-mut sa-foot">${A.length} بطاقة · آخر تحديث ${dmy(S.asof)}</p></div>${S.att ? attModal() : ""}`;
      el.querySelectorAll(".sa-tsc").forEach((top) => {
        const tb = top.nextElementSibling; if (!tb) return; const inner = top.firstElementChild;
        const fitW = () => { inner.style.width = tb.scrollWidth + "px"; top.hidden = tb.scrollWidth <= tb.clientWidth + 2; };
        fitW(); setTimeout(fitW, 300);
        let lock = false; top.addEventListener("scroll", () => { if (lock) { lock = false; return; } lock = true; tb.scrollLeft = top.scrollLeft; });
        tb.addEventListener("scroll", () => { if (lock) { lock = false; return; } lock = true; top.scrollLeft = tb.scrollLeft; });
      });
      const tb1 = el.querySelector(".sa-tbl"); if (keep && tb1) { tb1.scrollLeft = keep[0]; tb1.scrollTop = keep[1]; const top = tb1.previousElementSibling; if (top && top.classList.contains("sa-tsc")) top.scrollLeft = keep[0]; }
      if (fid) { const i = el.querySelector("#" + fid); if (i) { i.focus({ preventScroll: true }); if (sel != null && i.setSelectionRange) try { i.setSelectionRange(sel, sel); } catch (e) {} } }
      hydrateThumbs();
    }
    function setTab(t) { S.tab = t; try { localStorage.setItem("sc_tab2", t); } catch (e) {} render(); }
    function preset(st) { S.f = { st: st === "all" ? "" : st, q: "", grp: "", rc: "", from: "", to: "", ct: "" }; setTab("report"); }

    el.addEventListener("click", async (ev) => {
      const b = ev.target.closest("button"); if (!b || !el.contains(b)) return;
      const d = b.dataset;
      if (d.tab) return setTab(d.tab);
      if (d.preset !== undefined) return preset(d.preset);
      if (d.ctf) { S.f = { st: "", q: "", grp: "", rc: "", from: "", to: "", ct: d.ctf }; return setTab("report"); }
      if (d.att) { S.att = d.att; return render(); }
      if (d.attclose !== undefined) { S.att = null; return render(); }
      if (d.attview) return viewFile(d.attview);
      if (d.attdel) return delFile(d.attdel, d.atttype);
      if (d.paste) return pasteCard(d.emp, d.paste);
      if (d.imptype) { S.imp = { type: d.imptype, rows: null, src: null, note: "" }; return render(); }
      if (d.impgo !== undefined) return impPaste();
      if (d.impcommit !== undefined) return impCommit(b);
      if (d.impclear !== undefined) { S.imp.rows = null; S.imp.src = null; S.imp.note = ""; return render(); }
      if (d.grp) { S.f = { st: "", q: "", grp: d.grp, rc: "", from: "", to: "", ct: "" }; return setTab("report"); }
      if (d.month) { const [y, m] = d.month.split("-").map(Number); S.f = { st: "notexp", q: "", grp: "", rc: "", from: d.month + "-01", to: iso(new Date(y, m, 0)), ct: "" }; return setTab("report"); }
      if (d.st !== undefined) { S.f.st = d.st; return render(); }
      if (d.reset !== undefined) { S.f = { st: "", q: "", grp: "", rc: "", from: "", to: "", ct: "" }; S.cf = {}; return render(); }
      if (d.cfset) { const [k, v] = d.cfset.split("|"); S.cf = { ...S.cf, [k]: S.cf[k] === v ? "" : v }; if (S.tab !== "report") return setTab("report"); return render(); }
      if (d.fit !== undefined) { S.fit = !S.fit; try { localStorage.setItem("sc_fit", S.fit ? "1" : "0"); } catch (e) {} return render(); }
      if (d.deck !== undefined) return deck(filtered());
      if (d.pptx !== undefined && canExport) return pptxExport(filtered());
      if (d.exp && !canExport) return;
      if (d.exp) { const list = filtered(); return d.exp === "xlsx" ? exportXlsx(list) : d.exp === "csv" ? exportCsv(list) : printReport(list); }
      if (d.cancel !== undefined) { S.pending = null; return render(); }
      if (d.commit) {
        const list = S.pending.list;
        const rows = d.commit === "replace" ? list : S.rows.filter((x) => !list.some((c) => c.emp === x.emp)).concat(list);
        b.disabled = true;
        try { await save(rows); S.pending = null; S.msg = "حُفظ السجل: " + rows.length + " بطاقة."; setTab("overview"); }
        catch (e) { S.msg = e.message; render(); }
      }
    });
    el.addEventListener("change", (ev) => {
      const t = ev.target, f = S.f;
      if (t.id === "saGrp") { f.grp = t.value; render(); } else if (t.id === "saRc") { f.rc = t.value; render(); }
      else if (t.id === "saFrom") { f.from = t.value; render(); } else if (t.id === "saTo") { f.to = t.value; render(); }
      else if (t.id === "saCt") { f.ct = t.value; render(); }
      else if (t.tagName === "SELECT" && t.dataset.cf) { S.cf = { ...S.cf, [t.dataset.cf]: t.value }; render(); }
      else if ((t.id === "impCam" || t.id === "impFile") && t.files[0]) { const fl = t.files[0]; t.value = ""; impFile(fl); }
      else if (t.dataset && t.dataset.up && t.dataset.emp && t.files.length) { const fs = [...t.files]; t.value = ""; attachTo(t.dataset.emp, t.dataset.up, fs); }
      else if (t.dataset && t.dataset.up && t.files.length) { const fs = [...t.files], ty = t.dataset.up, m = el.querySelector("#attMsg"); t.value = ""; if (m) m.textContent = "جارٍ الرفع…";
        addFiles(S.att, ty, fs).then((n) => { render(); const m2 = el.querySelector("#attMsg"); if (m2) m2.textContent = "أُرفق " + n + " ملف."; }).catch((e) => { const m2 = el.querySelector("#attMsg"); if (m2) m2.textContent = e.message; }); }
      else if (t.id === "saFile" && t.files[0]) {
        if (typeof XLSX === "undefined") { S.msg = "مكتبة Excel لم تُحمّل بعد."; return render(); }
        const r = new FileReader();
        r.onload = () => { try { S.pending = parseWorkbook(new Uint8Array(r.result)); S.msg = "راجع العدد ثم اعتمد."; } catch (e) { S.pending = null; S.msg = e.message; } render(); };
        r.readAsArrayBuffer(t.files[0]);
      }
    });
    el.addEventListener("input", (ev) => {
      if (ev.target.tagName === "INPUT" && ev.target.dataset.cf) { S.cf = { ...S.cf, [ev.target.dataset.cf]: ev.target.value }; return render(); }
      if (ev.target.id !== "saQ") return;
      S.f.q = ev.target.value; render(); const i = el.querySelector("#saQ"); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
    });
    el.addEventListener("submit", async (ev) => {
      if (ev.target.id !== "saForm") return; ev.preventDefault();
      const v = (id) => el.querySelector("#" + id).value.trim();
      const emp = v("fEmp"), exp = v("fExp"), old = S.rows.find((c) => c.emp === emp);
      if (!old && !v("fName")) { S.msg = "موظف جديد: اكتب الاسم."; return render(); }
      const c = old ? { ...old, exp, remark: v("fRem") || old.remark } : { emp, name: v("fName"), iqama: "", badge: "", sap: "", exp, remark: v("fRem") };
      try { await save(S.rows.filter((x) => x.emp !== emp).concat([c])); S.msg = (old ? "جُدّدت بطاقة " : "أُضيفت بطاقة ") + c.name + " حتى " + dmy(exp); } catch (e) { S.msg = e.message; }
      render();
    });

    load();
    return { reload: load };
  }

  window.SafetyApp = { mount, enrich, ST, deckDoc, pptKit };
})();
