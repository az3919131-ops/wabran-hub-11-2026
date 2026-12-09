/*
  تطبيق بطاقات السلامة — نسخة واحدة تعمل داخل البوابة وعلى موقعها المستقل (najran-safety-cards.netlify.app).
  البيانات من القاعدة المشتركة للبوابة (/api/data?key=cards)، فأي تحديث من أي مكان يظهر في الآخر.
  SafetyApp.mount(element, { api, onChange, seed })
*/
(function () {
  "use strict";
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

  function mount(el, opt) {
    const api = opt.api;
    const H = () => (opt.headers ? opt.headers() : {});
    const canEdit = opt.canEdit !== false, canExport = opt.canExport !== false;
    const BASE = String(api).replace(/\/data(\?.*)?$/, "");
    const S = { rows: [], asof: "", tab: "overview", f: { st: "", q: "", grp: "", rc: "", from: "", to: "", ct: "" }, pending: null, sort: "left", msg: "", imp: { type: "shared", rows: null, src: null, note: "" }, att: null };
    try { const t = localStorage.getItem("sc_tab2"); if (t) S.tab = t; } catch (e) {}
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
        && (!f.ct || ctMatch(c, f.ct))
        && (!q || [c.emp, c.name, c.iqama, c.badge, c.sap, c.remark].join(" ").toLowerCase().includes(q)));
    }
    // فلتر الإقامة/TUV: iqama-exp | iqama-30 | tuv-exp | tuv-30 | iqama-none | tuv-none
    function ctMatch(c, k) { const [t, w] = k.split("-"), l = t === "iqama" ? c.leftIqama : t === "sceco" ? c.leftSceco : c.leftTuv; return w === "exp" ? l != null && l < 0 : w === "30" ? l != null && l >= 0 && l <= 30 : l == null; }
    const CTF = { "iqama-exp": "إقامة منتهية", "iqama-30": "إقامة تنتهي خلال 30 يوماً", "iqama-none": "بلا تاريخ إقامة", "tuv-exp": "TUV منتهية", "tuv-30": "TUV تنتهي خلال 30 يوماً", "tuv-none": "بلا تاريخ TUV", "sceco-exp": "سكيكو منتهية", "sceco-30": "سكيكو تنتهي خلال 30 يوماً", "sceco-none": "بلا تاريخ سكيكو" };
    function describe() {
      const f = S.f, p = [];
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
    function table(list) {
      const head = HEAD.concat(Object.keys(CT).map((t) => "صورة " + CT[t].label));
      return `<div class="sa-tbl"><table class="sa-t"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>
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
            <span class="sa-btns">${canExport ? '<button class="btn pri" type="button" data-exp="xlsx">تصدير Excel</button><button class="btn" type="button" data-exp="csv">تصدير CSV</button><button class="btn" type="button" data-exp="print">طباعة / PDF</button>' : '<span class="sa-mut">التصدير غير متاح لصلاحيتك</span>'}<button class="btn" type="button" data-reset>مسح الفلاتر</button></span></div>
        </div>${table(list)}`;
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
    function render() {
      const A = all();
      const tabs = [["overview", "الصورة العامة"], ["report", "التقارير والتصدير", filtered().length]].concat(canEdit ? [["data", "تحديث البيانات"]] : []);
      if (S.tab === "data" && !canEdit) S.tab = "overview";
      el.innerHTML = `<div class="sa">${S.msg && S.tab !== "data" ? `<div class="note">${esc(S.msg)}</div>` : ""}
        <div class="sa-tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" type="button" data-tab="${k}" aria-selected="${S.tab === k}">${l}${n != null ? ` <span class="count">${n}</span>` : ""}</button>`).join("")}</div>
        <div>${S.tab === "report" ? report() : S.tab === "data" ? data() : overview()}</div>
        <p class="sa-mut sa-foot">${A.length} بطاقة · آخر تحديث ${dmy(S.asof)}</p></div>${S.att ? attModal() : ""}`;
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
      if (d.reset !== undefined) { S.f = { st: "", q: "", grp: "", rc: "", from: "", to: "", ct: "" }; return render(); }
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

  window.SafetyApp = { mount, enrich, ST };
})();
