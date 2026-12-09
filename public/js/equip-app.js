/*
  سجل المعدات وأوراقها (الاستمارة + TUV) داخل منصة الوبران.
  الصفوف: قائمة المعدات المصدّرة من منصة المعدات والأسطول (ds_equipment).
  الأوراق: صور الاستمارة وشهادة TUV وتاريخ انتهاء الاستمارة تُحفظ في القاعدة المشتركة (equipdocs) والملفات في /api/files?scope=equip.
  يقدّم: عمود صورة لكل ورقة (تصوير / لصق / ملف)، فلتر لكل عمود، لوحة تحليل، عرض تقديمي، وتصدير Excel وPowerPoint.
  EquipApp.mount(el, { rows: () => [...], headers, canEdit, canExport, logo })
*/
(function () {
  "use strict";
  const SELF = (document.currentScript && document.currentScript.src) || location.href;
  const DAY = 864e5;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const pISO = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const dmy = (s) => { if (!s) return "—"; const d = pISO(s); return isNaN(d) ? "—" : d.getDate() + "/" + (d.getMonth() + 1) + "/" + d.getFullYear(); };
  const daysTo = (d) => (d ? Math.round((pISO(d) - today()) / DAY) : null);

  // ترجمة رموز منصة المعدات
  const OP = { unknown: "غير مسجلة", working: "تعمل", standby: "احتياط", under_inspection: "تحت الفحص", awaiting_tuv: "بانتظار TUV", out_of_service: "خارج الخدمة", maintenance: "صيانة", idle: "متوقفة" };
  const AV = { ready: "جاهزة", inspection: "تحت الفحص", maintenance: "صيانة", out_of_service: "خارج الخدمة", unknown: "غير معروفة", available: "متاحة", working: "تعمل", unavailable: "غير متاحة", blocked: "محجوبة", attention: "تحتاج متابعة", clear: "لا موانع" };
  const TS = { valid: "سارية", expiring_soon: "تنتهي قريباً", expired: "منتهية", no_record: "بلا سجل", no_certificate: "بلا شهادة", unverified: "غير متحقق" };
  const LC = { recent: "موقع حديث", fresh: "موقع محدّث", stale: "موقع قديم", none: "بلا موقع", unknown: "غير معروف" };
  const tr = (m, v) => { const k = String(v ?? "").trim(); return m[k.toLowerCase()] || k; };

  // الأوراق
  const DOCS = { ist: { label: "الاستمارة", long: "استمارة المعدة" }, tuv: { label: "TUV", long: "شهادة TUV" } };

  function mount(el, opt) {
    const H = () => (opt.headers ? opt.headers() : {});
    const canEdit = !!opt.canEdit, canExport = !!opt.canExport;
    const S = { docs: { items: {} }, cf: {}, fit: true, msg: "", att: null };
    try { if (localStorage.getItem("eq_fit") === "0") S.fit = false; } catch (e) {}

    async function load() {
      el.innerHTML = '<div class="sa-empty">جارٍ تحميل سجل المعدات…</div>';
      try { const r = await fetch("/api/data?key=equipdocs", { cache: "no-store", headers: H() }); const j = await r.json(); if (j.value && j.value.items) S.docs = j.value; } catch (e) { S.msg = "تعذّر تحميل أوراق المعدات من القاعدة المشتركة."; }
      render();
    }
    async function saveDocs(items) {
      const val = { asof: iso(today()), items };
      const r = await fetch("/api/data?key=equipdocs", { method: "PUT", headers: { "content-type": "application/json", ...H() }, body: JSON.stringify(val) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "تعذّر الحفظ (" + r.status + ")");
      S.docs = val;
    }
    const docOf = (np) => S.docs.items[np] || {};

    // الصفوف مع الأوراق والحسابات
    function all() {
      return (opt.rows() || []).filter((r) => r.np).map((r) => {
        const d0 = docOf(r.np), fd = r.fleetDocs || {}, mf = (a, b) => (a || []).concat((b || []).filter((x) => x && x.id && !(a || []).some((y) => y.id === x.id)));
        const d = { ...d0, files: { ...(d0.files || {}), ist: mf((d0.files || {}).ist, fd.ist), tuv: mf((d0.files || {}).tuv, fd.tuv) } }, tuvExp = d.expTuv || r.tuvExp || null, expIst = d.expIst || r.istExp || null;
        return { ...r, np: String(r.np), opT: tr(OP, r.op), avT: tr(AV, r.avail), tsT: tr(TS, r.status), loc: tr(LC, r.loc), tuvExp, expIst, leftTuv: daysTo(tuvExp), leftIst: daysTo(expIst), files: d.files || {} };
      }).sort((a, b) => (a.leftTuv ?? 1e9) - (b.leftTuv ?? 1e9));
    }

    /* ---------- فلتر لكل عمود ---------- */
    const LEFTF = { tuvExp: "leftTuv", expIst: "leftIst" };
    const DF = [["", "الكل"], ["exp", "منتهية"], ["w7", "خلال 7 أيام"], ["s30", "خلال 30 يوماً"], ["valid", "سارية"], ["none", "بلا تاريخ"]];
    const COLS = [
      { k: "i", h: "م" },
      { k: "np", h: "NP#", f: "text" }, { k: "desc", h: "الوصف", f: "text" }, { k: "mfr", h: "الشركة / الموديل", f: "text" },
      { k: "project", h: "المشروع", f: "text" }, { k: "driver", h: "السائق", f: "text" },
      { k: "opT", h: "الحالة التشغيلية", f: "sel" }, { k: "avT", h: "الجاهزية الفعلية", f: "sel" }, { k: "tsT", h: "حالة TUV", f: "sel" },
      { k: "tuvExp", h: "انتهاء TUV", f: "date" }, { k: "leftTuv", h: "الأيام المتبقية", f: "left" }, { k: "expIst", h: "انتهاء الاستمارة", f: "date" },
      { k: "loc", h: "الموقع", f: "text" },
    ].concat(Object.keys(DOCS).map((t) => ({ k: "img:" + t, h: "صورة " + DOCS[t].label, f: "img" })));
    function dMatch(d, l, v) { if (v === "none") return !d; if (!d || l == null) return false; return v === "exp" ? l < 0 : v === "w7" ? l >= 0 && l <= 7 : v === "s30" ? l >= 0 && l <= 30 : v === "valid" ? l >= 0 : v === "gt30" ? l > 30 : true; }
    function cfOpts(col, A) {
      if (col.f === "date") return DF;
      if (col.f === "sel") return [["", "الكل"]].concat([...new Set((A || all()).map((r) => r[col.k]).filter(Boolean))].sort().map((x) => [x, x]));
      if (col.f === "left") return [["", "الكل"], ["neg", "سالب (منتهية)"], ["30", "0 إلى 30"], ["gt30", "أكثر من 30"]];
      if (col.f === "img") return [["", "الكل"], ["has", "مرفقة"], ["no", "بدون صورة"]];
      return [];
    }
    function cfMatch(c) {
      for (const k in S.cf) {
        const v = S.cf[k]; if (!v) continue; const col = COLS.find((x) => x.k === k); if (!col) continue;
        if (col.f === "text") { if (!String(c[k] ?? "").toLowerCase().includes(String(v).toLowerCase())) return false; }
        else if (col.f === "sel") { if (c[k] !== v) return false; }
        else if (col.f === "date") { if (!dMatch(c[k], c[LEFTF[k]], v)) return false; }
        else if (col.f === "left") { const l = c.leftTuv; if (l == null || (v === "neg" ? l >= 0 : v === "30" ? l < 0 || l > 30 : l <= 30)) return false; }
        else if (col.f === "img") { const n = (c.files[k.slice(4)] || []).length; if (v === "has" ? !n : n) return false; }
      }
      return true;
    }
    const filtered = () => all().filter(cfMatch);
    function describe() {
      const p = Object.keys(S.cf).filter((k) => S.cf[k]).map((k) => { const col = COLS.find((x) => x.k === k); if (!col) return ""; const v = S.cf[k], o = cfOpts(col).find((x) => x[0] === v); return col.h + ": " + (o ? o[1] : v); }).filter(Boolean);
      return p.length ? p.join(" · ") : "كل المعدات";
    }

    /* ---------- الملفات ---------- */
    const thumbCache = {};
    async function fileUrl(id) { const r = await fetch("/api/files?id=" + encodeURIComponent(id), { headers: H() }); if (!r.ok) throw new Error("تعذّر جلب الملف"); return URL.createObjectURL(await r.blob()); }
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
      const r = await fetch("/api/files?scope=equip&name=" + encodeURIComponent(g.name || f.name) + "&type=" + encodeURIComponent(g.type || f.type || "application/octet-stream"), { method: "PUT", headers: { ...H(), "content-type": g.type || "application/octet-stream" }, body: g });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "تعذّر رفع الملف"); return j;
    }
    async function attachTo(np, type, files) {
      toast("جارٍ رفع «" + DOCS[type].label + "» للمعدة " + np + "…");
      try {
        const metas = []; for (const f of files) metas.push(await upload(f));
        const d = docOf(np), items = { ...S.docs.items, [np]: { ...d, files: { ...(d.files || {}), [type]: (((d.files || {})[type]) || []).concat(metas.map((m) => ({ id: m.id, name: m.name, type: m.type, at: iso(today()) }))) } } };
        await saveDocs(items); toast("أُرفق " + metas.length + " ملف في «" + DOCS[type].label + "» للمعدة " + np + ".");
      } catch (e) { toast(e.message); }
    }
    async function delFile(np, type, id) {
      if (!confirm("حذف هذا المرفق؟")) return;
      try { await fetch("/api/files?id=" + encodeURIComponent(id), { method: "DELETE", headers: H() }); const d = docOf(np);
        await saveDocs({ ...S.docs.items, [np]: { ...d, files: { ...(d.files || {}), [type]: ((d.files || {})[type] || []).filter((x) => x.id !== id) } } }); render(); } catch (e) { alert(e.message); }
    }
    async function setExp(np, field, v) {
      try { const d = docOf(np); await saveDocs({ ...S.docs.items, [np]: { ...d, [field]: v || null } }); toast("حُفظ تاريخ " + (field === "expIst" ? "انتهاء الاستمارة" : "انتهاء TUV") + " للمعدة " + np + "."); } catch (e) { toast(e.message); }
    }
    let pasteTo = null;
    async function pasteDoc(np, type) {
      try {
        if (navigator.clipboard && navigator.clipboard.read) {
          const items = await navigator.clipboard.read();
          for (const it of items) { const ty = it.types.find((x) => /^image\//.test(x)); if (ty) { const b = await it.getType(ty); return attachTo(np, type, [new File([b], "paste-" + Date.now() + "." + ty.split("/")[1], { type: ty })]); } }
          toast("لا توجد صورة في الحافظة. انسخ صورة " + DOCS[type].long + " أولاً ثم اضغط لصق."); return;
        }
      } catch (e) {}
      pasteTo = { np, type }; toast("اضغط Ctrl+V الآن للصق صورة «" + DOCS[type].label + "».");
    }
    document.addEventListener("paste", (ev) => {
      if (!pasteTo || !document.body.contains(el)) return;
      const fs = [...((ev.clipboardData && ev.clipboardData.files) || [])].filter((f) => /^image\/|pdf/.test(f.type));
      if (!fs.length) return; ev.preventDefault(); const p = pasteTo; pasteTo = null; attachTo(p.np, p.type, fs);
    });
    function toast(m) { S.msg = m; render(); }

    /* ---------- العرض ---------- */
    const dCell = (d, l) => !d ? '<td class="sa-mut">—</td>' : `<td class="${l < 0 ? "sa-d-bad" : l <= 30 ? "sa-d-warn" : ""}" title="${l < 0 ? "منتهية منذ " + -l + " يوم" : "متبقٍ " + l + " يوم"}">${dmy(d)}</td>`;
    const pill = (t) => { const k = /منته|خارج|محجوب|غير متاح|بلا/.test(t) ? "p-bad" : /قريب|فحص|انتظار|صيانة|احتياط|متابعة/.test(t) ? "p-warn" : t ? "p-ok" : "p-none"; return t ? `<span class="pill ${k}">${esc(t)}</span>` : "—"; };
    function docCell(c, t) {
      const fl = c.files[t] || [], f0 = fl[0], lab = DOCS[t].label, e = esc(c.np);
      const box = f0 ? (/^image\//.test(f0.type) ? `<img data-fid="${esc(f0.id)}" alt="${esc(lab)} ${e}" loading="lazy">` : `<span class="sa-cc-doc">📄<small>${esc(String(f0.name).slice(0, 14))}</small></span>`) : `<span class="sa-cc-none">لا صورة</span>`;
      const tools = canEdit ? `<div class="sa-cc-t">
          <label class="sa-cc-b" title="تصوير ${esc(lab)}" aria-label="تصوير ${esc(lab)}">📷<input type="file" accept="image/*" capture="environment" data-up="${t}" data-np="${e}" hidden></label>
          <button type="button" class="sa-cc-b" data-paste="${t}" data-np="${e}" title="لصق صورة ${esc(lab)} من الحافظة" aria-label="لصق ${esc(lab)}">📋</button>
          <label class="sa-cc-b" title="إرفاق ملف ${esc(lab)}" aria-label="إرفاق ملف ${esc(lab)}">📁<input type="file" accept="image/*,application/pdf" multiple data-up="${t}" data-np="${e}" hidden></label></div>` : "";
      return `<td class="sa-cc"><button type="button" class="sa-cc-box${f0 ? " has" : ""}" data-att="${e}" aria-label="${esc(lab)}: ${fl.length ? fl.length + " مرفق" : "لا مرفقات"}">${box}${fl.length > 1 ? `<i class="sa-cc-n">${fl.length}</i>` : ""}</button>${tools}</td>`;
    }
    function dash(list) {
      const n = list.length;
      const card = (t, k, lk) => {
        const c = (v) => list.filter((x) => dMatch(x[k], x[lk], v)).length, e = c("exp"), s30 = c("s30"), ok = c("gt30"), none = c("none"), img = list.filter((x) => (x.files[t] || []).length).length;
        const seg = (v, cls, l, val) => v ? `<button type="button" class="sa-seg ${cls}" style="flex:${v}" data-cfset="${k}|${val}" title="${l}: ${v}">${v}</button>` : "";
        return `<div class="sa-dc"><div class="sa-dch"><b>${DOCS[t].long}</b><span class="sa-mut">${n ? Math.round(((n - e - none) / n) * 100) : 0}% سارية</span></div>
          <div class="sa-segs">${seg(e, "bad", "منتهية", "exp")}${seg(s30, "warn", "خلال 30 يوماً", "s30")}${seg(ok, "ok", "سارية أكثر من 30 يوماً", "gt30")}${seg(none, "none", "بلا تاريخ", "none")}</div>
          <div class="sa-dcl"><button type="button" data-cfset="${k}|exp"><i class="bad"></i>منتهية <b>${e}</b></button><button type="button" data-cfset="${k}|s30"><i class="warn"></i>خلال 30 <b>${s30}</b></button><button type="button" data-cfset="${k}|none"><i class="none"></i>بلا تاريخ <b>${none}</b></button></div>
          <button type="button" class="sa-dci" data-cfset="img:${t}|no">الصور المرفقة <b>${img}</b> من ${n}${n - img ? ` · <u>${n - img} ناقصة</u>` : ""}</button></div>`;
      };
      const ops = [...list.reduce((m, r) => m.set(r.opT || "غير محدد", (m.get(r.opT || "غير محدد") || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
      const opc = `<div class="sa-dc"><div class="sa-dch"><b>الحالة التشغيلية</b><span class="sa-mut">${n} معدة</span></div><div class="sa-dcl eq-ops">${ops.map(([k, v]) => `<button type="button" data-cfset="opT|${esc(k)}">${pill(k)} <b>${v}</b></button>`).join("")}</div></div>`;
      const anyExp = list.filter((x) => (x.leftTuv != null && x.leftTuv < 0) || (x.leftIst != null && x.leftIst < 0)).length;
      return `<div class="sa-dash eq-dash"><div class="sa-dtot"><b>${n}</b><span>معدة في الفلتر</span><em>${anyExp} لديها ورقة منتهية</em></div>${card("ist", "expIst", "leftIst")}${card("tuv", "tuvExp", "leftTuv")}${opc}</div>`;
    }
    function table(list) {
      const A = all(), sid = (k) => "eqf-" + k.replace(":", "-");
      const fr = `<tr class="sa-fr">${COLS.map((col) => `<th>${!col.f ? "" : col.f === "text"
        ? `<input type="search" data-cf="${col.k}" id="${sid(col.k)}" class="${S.cf[col.k] ? "on" : ""}" value="${esc(S.cf[col.k] || "")}" placeholder="تصفية…" aria-label="تصفية ${esc(col.h)}">`
        : `<select data-cf="${col.k}" id="${sid(col.k)}" class="${S.cf[col.k] ? "on" : ""}" aria-label="تصفية ${esc(col.h)}">${cfOpts(col, A).map(([k, l]) => `<option value="${esc(k)}" ${k === (S.cf[col.k] || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`}</th>`).join("")}</tr>`;
      return `<div class="sa-tsc" aria-hidden="true"><div></div></div><div class="sa-tbl"><table class="sa-t eq-t${S.fit ? " fit" : ""}"><thead><tr>${COLS.map((c) => `<th>${c.h}</th>`).join("")}</tr>${fr}</thead><tbody>
        ${list.map((c, i) => `<tr><td>${i + 1}</td><td class="ltr"><b>${esc(c.np)}</b></td><td class="sa-name">${esc(c.desc)}</td><td>${esc(c.mfr)}</td><td class="eq-w">${esc(c.project)}</td><td>${esc(c.driver) || '<span class="sa-mut">غير مسند</span>'}</td>
          <td>${pill(c.opT)}</td><td>${pill(c.avT)}</td><td>${pill(c.tsT)}</td>${dCell(c.tuvExp, c.leftTuv)}<td>${c.leftTuv ?? "—"}</td>${dCell(c.expIst, c.leftIst)}<td>${esc(c.loc)}</td>
          ${Object.keys(DOCS).map((t) => docCell(c, t)).join("")}</tr>`).join("") || `<tr><td colspan="${COLS.length}" class="sa-empty">لا نتائج مطابقة للفلاتر.</td></tr>`}</tbody></table></div>`;
    }
    function attModal() {
      const c = all().find((x) => x.np === S.att); if (!c) return "";
      const sec = (t) => { const fl = c.files[t] || [], field = t === "ist" ? "expIst" : "expTuv", d = t === "ist" ? c.expIst : c.tuvExp, l = t === "ist" ? c.leftIst : c.leftTuv;
        return `<section class="sa-attsec"><div class="sa-atth"><h4>${DOCS[t].long}</h4><span class="${d ? (l < 0 ? "pill p-bad" : l <= 30 ? "pill p-warn" : "pill p-ok") : "sa-mut"}">${d ? "تنتهي " + dmy(d) : "لا تاريخ انتهاء"}</span></div>
          ${canEdit ? `<label class="eq-exp">تاريخ الانتهاء${t === "tuv" && c.tuvExp && !docOf(c.np).expTuv ? " (من منصة المعدات)" : ""}<input type="date" data-exp="${field}" data-np="${esc(c.np)}" value="${esc((t === "ist" ? docOf(c.np).expIst : docOf(c.np).expTuv || c.tuvExp) || "")}"></label>` : ""}
          <div class="sa-attl">${fl.map((f) => `<div class="sa-attf">${/^image\//.test(f.type) ? `<button type="button" class="sa-th" data-attview="${esc(f.id)}" aria-label="عرض ${esc(f.name)}"><img data-fid="${esc(f.id)}" alt="${esc(f.name)}"></button>` : `<button type="button" class="btn sm" data-attview="${esc(f.id)}">📄 ${esc(f.name)}</button>`}${canEdit ? `<button type="button" class="sa-x" data-attdel="${esc(f.id)}" data-atttype="${t}" aria-label="حذف ${esc(f.name)}">×</button>` : ""}</div>`).join("") || '<span class="sa-mut">لا مرفقات بعد.</span>'}</div>
          ${canEdit ? `<div class="sa-btns"><label class="btn sm pri">تصوير<input type="file" accept="image/*" capture="environment" data-up="${t}" data-np="${esc(c.np)}" hidden></label><button class="btn sm" type="button" data-paste="${t}" data-np="${esc(c.np)}">لصق</button><label class="btn sm">إرفاق ملف<input type="file" accept="image/*,application/pdf" multiple data-up="${t}" data-np="${esc(c.np)}" hidden></label></div>` : ""}</section>`; };
      return `<div class="sa-ov" role="dialog" aria-modal="true" aria-label="أوراق المعدة ${esc(c.np)}"><div class="sa-dlg"><div class="sa-atth"><h3>أوراق المعدة <span class="ltr">${esc(c.np)}</span> <span class="sa-mut">${esc(c.desc)}</span></h3><button class="btn sm" type="button" data-attclose>إغلاق</button></div>
        <p class="sa-hint">صور ومستندات الاستمارة وشهادة TUV. تُحفظ في منصة الوبران وتُعرض لمن له صلاحية على منصة المعدات.</p>${Object.keys(DOCS).map(sec).join("")}</div></div>`;
    }
    function render() {
      const A = all();
      const tb0 = el.querySelector(".sa-tbl"), keep = tb0 ? [tb0.scrollLeft, tb0.scrollTop] : null;
      const ae = document.activeElement, fid = ae && el.contains(ae) && ae.id && ae.dataset.cf ? ae.id : null, sel = fid && ae.selectionStart != null ? ae.selectionStart : null;
      if (!A.length) { el.innerHTML = `<div class="panel empty"><h3>لا توجد معدات بعد</h3><p>صدّر قائمة «جميع المعدات» Excel من منصة المعدات وارفعها في تبويب «تحديث البيانات» لتظهر هنا مع أعمدة الاستمارة وTUV.</p></div>`; return; }
      const list = A.filter(cfMatch);
      el.innerHTML = `<div class="sa">${S.msg ? `<div class="note">${esc(S.msg)}</div>` : ""}
        <div class="sa-panel sa-filters"><div class="sa-actions" style="margin:0;padding:0;border:0"><span class="sa-mut">${esc(describe())} — <b>${list.length}</b> معدة من ${A.length}</span>
          <span class="sa-btns">${canExport ? '<button class="btn pri" type="button" data-eqx="xlsx">تصدير Excel</button><button class="btn sa-deckb" type="button" data-eqdeck>عرض تقديمي</button><button class="btn" type="button" data-eqpptx>تصدير PowerPoint</button>' : ""}<button class="btn" type="button" data-fit aria-pressed="${S.fit}">${S.fit ? "عرض الأعمدة كاملة" : "ملاءمة الأعمدة للصفحة"}</button><button class="btn" type="button" data-reset>مسح الفلاتر</button></span></div></div>
        ${dash(list)}${table(list)}<p class="sa-mut sa-foot">أوراق المعدات آخر تحديث ${dmy(S.docs.asof)}</p></div>${S.att ? attModal() : ""}`;
      el.querySelectorAll(".sa-tsc").forEach((top) => {
        const tb = top.nextElementSibling; if (!tb) return; const inner = top.firstElementChild;
        const fitW = () => { inner.style.width = tb.scrollWidth + "px"; top.hidden = tb.scrollWidth <= tb.clientWidth + 2; };
        fitW(); setTimeout(fitW, 300);
        let lock = false; top.addEventListener("scroll", () => { if (lock) { lock = false; return; } lock = true; tb.scrollLeft = top.scrollLeft; });
        tb.addEventListener("scroll", () => { if (lock) { lock = false; return; } lock = true; top.scrollLeft = tb.scrollLeft; });
      });
      const tb1 = el.querySelector(".sa-tbl"); if (keep && tb1) { tb1.scrollLeft = keep[0]; tb1.scrollTop = keep[1]; const top = tb1.previousElementSibling; if (top) top.scrollLeft = keep[0]; }
      if (fid) { const i = el.querySelector("#" + fid); if (i) { i.focus({ preventScroll: true }); if (sel != null && i.setSelectionRange) try { i.setSelectionRange(sel, sel); } catch (e) {} } }
      hydrateThumbs();
    }

    /* ---------- تصدير Excel ---------- */
    const HEAD = ["م", "NP#", "الوصف", "الشركة / الموديل", "المشروع", "السائق", "الحالة التشغيلية", "الجاهزية الفعلية", "حالة TUV", "انتهاء TUV", "الأيام المتبقية", "انتهاء الاستمارة", "الموقع", "صورة الاستمارة", "صورة TUV"];
    function exportXlsx(list) {
      if (typeof XLSX === "undefined") { alert("مكتبة Excel لم تُحمّل بعد."); return; }
      const aoa = [["سجل المعدات وأوراقها — الوبران نجران"], ["التقرير: " + describe()], ["تاريخ التقرير: " + dmy(iso(today())) + " · عدد المعدات: " + list.length], [], HEAD]
        .concat(list.map((c, i) => [i + 1, c.np, c.desc, c.mfr, c.project, c.driver, c.opT, c.avT, c.tsT, c.tuvExp ? dmy(c.tuvExp) : "", c.leftTuv ?? "", c.expIst ? dmy(c.expIst) : "", c.loc, (c.files.ist || []).length ? "مرفقة" : "ناقصة", (c.files.tuv || []).length ? "مرفقة" : "ناقصة"]));
      aoa.push([]); aoa.push(["Project Manager | Eng. Ahmed Zahran"]);
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [5, 9, 26, 16, 22, 14, 13, 13, 13, 12, 10, 13, 14, 12, 12].map((w) => ({ wch: w }));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "المعدات"); wb.Workbook = { Views: [{ RTL: true }] };
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: "application/octet-stream" })); a.download = "equipment-docs-" + iso(today()) + ".xlsx"; document.body.appendChild(a); a.click(); a.remove();
    }

    /* ---------- إحصاء مشترك للعرض و PowerPoint ---------- */
    function stats(list) {
      const N = list.length, c = (k, lk, v) => list.filter((x) => dMatch(x[k], x[lk], v)).length;
      const st = [["ist", "الاستمارة", "expIst", "leftIst"], ["tuv", "TUV", "tuvExp", "leftTuv"]].map(([t, l, k, lk]) => ({ t, l, e: c(k, lk, "exp"), s: c(k, lk, "s30"), ok: c(k, lk, "gt30"), none: c(k, lk, "none"), img: list.filter((x) => (x.files[t] || []).length).length }));
      const expN = list.filter((x) => (x.leftTuv != null && x.leftTuv < 0) || (x.leftIst != null && x.leftIst < 0)).length;
      const ops = [...list.reduce((m, r) => m.set(r.opT || "غير محدد", (m.get(r.opT || "غير محدد") || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 7);
      const prj = [...list.reduce((m, r) => m.set(r.project || "غير محدد", (m.get(r.project || "غير محدد") || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 6);
      return { N, st, expN, totE: st.reduce((a, x) => a + x.e, 0), totS: st.reduce((a, x) => a + x.s, 0), miss: st.reduce((a, x) => a + (N - x.img), 0), ops, prj };
    }
    const stOf = (d, l) => !d ? ["none", "بلا تاريخ"] : l < 0 ? ["bad", "منتهية منذ " + -l + " يوم"] : l <= 30 ? ["warn", "متبقٍ " + l + " يوم"] : ["ok", "سارية · متبقٍ " + l + " يوم"];
    async function loadImgs(list, onp) {
      const ids = []; list.forEach((c) => Object.keys(DOCS).forEach((t) => { const f = (c.files[t] || [])[0]; if (f && /^image\//.test(f.type) && !thumbCache[f.id]) ids.push(f.id); }));
      let done = 0; const q = ids.slice();
      async function job() { while (q.length) { const id = q.shift(); try { thumbCache[id] = await fileUrl(id); } catch (e) {} done++; onp && onp(done, ids.length); } }
      await Promise.all([0, 1, 2, 3, 4, 5].map(job));
    }

    /* ---------- العرض التقديمي ---------- */
    async function deck(list) {
      if (!list.length) return toast("لا توجد معدات في الفلتر الحالي.");
      if (list.length > 150 && !confirm("العرض سيضم " + list.length + " معدة (شريحة لكل معدة). متابعة؟")) return;
      const w = window.open("", "_blank"); if (!w) return toast("اسمح بالنوافذ المنبثقة لفتح العرض التقديمي.");
      w.document.write('<!doctype html><html dir="rtl"><meta charset="utf-8"><title>تجهيز العرض…</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#0F2537;color:#F7F3EE;font:600 18px Tahoma,sans-serif"><p id="p">جارٍ تجهيز العرض التقديمي…</p></body></html>');
      await loadImgs(list, (d, n) => { try { w.document.getElementById("p").textContent = "جارٍ تحميل صور الأوراق… " + d + " / " + n; } catch (e) {} });
      const logo = new URL(opt.logo || "img/wabran-logo.png", location.href).href;
      w.location.replace(URL.createObjectURL(new Blob([deckHtml(list, logo)], { type: "text/html;charset=utf-8" })));
    }
    function deckHtml(list, logo) {
      const date = dmy(iso(today())), X = stats(list), N = X.N, total = N + 3;
      const bolt = (k) => `<svg viewBox="0 0 24 24" width="${k}" height="${k}" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="#F37021"/></svg>`;
      const brand = `<div class="brand"><span class="lg"><img src="${esc(logo)}" alt=""></span><span class="bt"><b>شركة ناصر مانع الوبران وشركاه</b><small>مقاول مشاريع قطاع الطاقة · فرع نجران</small></span></div><div class="brand2">${bolt(26)}<span class="bt"><b>السعودية للطاقة</b><small>مشاريع منطقة نجران</small></span></div>`;
      let n = 1;
      const frame = (cls, body) => { n++; return `<section class="sl ${cls}"><header class="hd">${brand}</header><div class="bd">${body}</div><footer class="ft"><span>تقرير المعدات وأوراقها (الاستمارة + TUV) · ${date}</span><b>Project manager &nbsp;Eng &nbsp;Ahmed Zahran</b><span class="pg">${n} / ${total}</span></footer></section>`; };
      const cover = `<section class="sl cover"><div class="cv-bg">${window.NJ ? NJ.scene("eqdeck") : ""}</div><div class="cv"><div class="cv-top">${brand}</div>
          <p class="kick">إدارة المعدات والأسطول والسلامة · فرع نجران</p><h1>تقرير المعدات<br>وأوراقها النظامية</h1><p class="cv-f">${esc(describe())}</p>
          <div class="cv-k"><span><b>${N}</b>معدة</span><span><b>${X.totE}</b>ورقة منتهية</span><span><b>${X.totS}</b>تنتهي خلال 30 يوماً</span><span><b>${date}</b>تاريخ التقرير</span></div>
          <p class="cv-by">إعداد: <b>Project manager &nbsp;Eng &nbsp;Ahmed Zahran</b></p></div></section>`;
      const mxo = Math.max(1, ...X.ops.map((o) => o[1])), mxp = Math.max(1, ...X.prj.map((o) => o[1]));
      const summary = frame("sum", `<h2>الملخص التنفيذي</h2><p class="lead">${esc(describe())} — ${N} معدة، منها <b>${X.expN}</b> لديها ورقة منتهية (استمارة أو TUV).</p>
        <div class="kp"><div><b>${N}</b><span>إجمالي المعدات</span></div><div class="bad"><b>${X.totE}</b><span>أوراق منتهية</span></div><div class="warn"><b>${X.totS}</b><span>تنتهي خلال 30 يوماً</span></div><div class="none"><b>${X.miss}</b><span>صور أوراق ناقصة</span></div></div>
        <div class="two"><div class="box"><h3>حالة الأوراق</h3>${X.st.map((x) => `<div class="row"><span class="rl">${x.l}</span><span class="bar">${[["bad", x.e], ["warn", x.s], ["ok", x.ok], ["none", x.none]].map(([c, v]) => v ? `<i class="${c}" style="width:${(v / Math.max(1, N)) * 100}%">${v}</i>` : "").join("")}</span></div>`).join("")}
          <p class="lg2"><i class="bad"></i>منتهية <i class="warn"></i>خلال 30 يوماً <i class="ok"></i>سارية <i class="none"></i>بلا تاريخ</p>
          <h3 style="margin-top:14px">حسب المشروع</h3><table>${X.prj.map(([k, v]) => `<tr><td>${esc(k)}</td><td><span class="hb"><i style="width:${(v / mxp) * 100}%"></i></span></td><td class="nm">${v}</td></tr>`).join("")}</table></div>
          <div class="box"><h3>الحالة التشغيلية</h3><table>${X.ops.map(([k, v]) => `<tr><td>${esc(k)}</td><td><span class="hb"><i style="width:${(v / mxo) * 100}%"></i></span></td><td class="nm">${v}</td></tr>`).join("")}</table></div></div>`);
      const slides = list.map((c) => {
        const ls = [c.leftTuv, c.leftIst].filter((x) => x != null), m = ls.length ? Math.min(...ls) : null;
        const [wc, wl] = m == null ? ["none", "لا تواريخ مسجلة"] : m < 0 ? ["bad", "لديها ورقة منتهية"] : m <= 30 ? ["warn", "ورقة تنتهي قريباً"] : ["ok", "الأوراق سارية"];
        const tile = (t) => { const d = t === "ist" ? c.expIst : c.tuvExp, l = t === "ist" ? c.leftIst : c.leftTuv, [sc, sl] = stOf(d, l), f = (c.files[t] || [])[0], u = f && thumbCache[f.id];
          return `<div class="tile ${sc}"><div class="tl"><b>${DOCS[t].long}</b><span class="dot"></span></div><div class="im">${u ? `<img src="${u}" alt="${esc(DOCS[t].long)}">` : f ? `<span class="ph">📄<small>مستند مرفق: ${esc(f.name)}</small></span>` : `<span class="ph">لم تُرفق صورة</span>`}</div>
            <div class="tf"><span>تاريخ الانتهاء<b>${d ? dmy(d) : "—"}</b></span><em class="pl ${sc}">${sl}</em></div></div>`; };
        const info = [["الشركة / الموديل", c.mfr], ["المشروع", c.project], ["السائق", c.driver || "غير مسند"], ["الحالة التشغيلية", c.opT], ["الجاهزية", c.avT], ["الموقع", c.loc]].filter((x) => x[1]);
        return frame("wk eq", `<div class="who"><span class="av np">NP<b>${esc(c.np)}</b></span><div class="wn"><h2>${esc(c.np)} <small>${esc(c.desc || "")}</small></h2>
            <p>${info.map(([k, v]) => `<span>${k} <b>${esc(v)}</b></span>`).join("")}</p></div><em class="pl big ${wc}">${wl}</em></div>
          <div class="tiles two-t">${tile("ist")}${tile("tuv")}</div>`);
      }).join("");
      const close = frame("end", `<div class="endc">${bolt(64)}<h2>التوصيات</h2><ul>
          ${X.totE ? `<li>تجديد <b>${X.totE}</b> ورقة منتهية لدى <b>${X.expN}</b> معدة وإيقاف تشغيلها حتى التجديد.</li>` : "<li>لا توجد أوراق منتهية في هذا الفلتر.</li>"}
          ${X.totS ? `<li>جدولة تجديد <b>${X.totS}</b> ورقة تنتهي خلال 30 يوماً.</li>` : ""}
          ${X.miss ? `<li>استكمال <b>${X.miss}</b> صورة استمارة أو شهادة TUV ناقصة.</li>` : "<li>كل صور الأوراق مكتملة.</li>"}</ul><p class="sig">Project manager &nbsp;Eng &nbsp;Ahmed Zahran</p></div>`);
      return window.SafetyApp && SafetyApp.deckDoc ? SafetyApp.deckDoc("تقرير المعدات · " + date, cover + summary + slides + close, EQ_CSS) : "";
    }
    const EQ_CSS = `.av.np{flex-direction:column;font-size:12px;line-height:1.1;width:96px;height:96px;border-radius:18px}.av.np b{font-size:26px;direction:ltr}
      .eq .wn h2{font-size:40px;direction:ltr;text-align:right;white-space:normal}.eq .wn h2 small{display:block;direction:rtl;font-size:18px;color:#475569;font-weight:600}
      .tiles.two-t{grid-template-columns:1fr 1fr;gap:24px}.two-t .im{height:300px}`;

    /* ---------- PowerPoint ---------- */
    let pptBusy = false;
    async function pptx(list) {
      if (!list.length) return toast("لا توجد معدات في الفلتر الحالي.");
      if (pptBusy) return; pptBusy = true;
      try {
        toast("جارٍ تجهيز ملف PowerPoint…");
        if (!window.PptxGenJS) await new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = new URL("pptxgen.bundle.js", SELF).href; sc.onload = res; sc.onerror = () => rej(new Error("تعذّر تحميل مكتبة PowerPoint.")); document.head.appendChild(sc); });
        await loadImgs(list, (d, n) => { if (d % 5 === 0) toast("جارٍ تحميل صور الأوراق… " + d + " / " + n); });
        const H2 = window.SafetyApp && SafetyApp.pptKit; if (!H2) throw new Error("مكوّن العرض غير متاح.");
        const kit = await H2({ logo: new URL(opt.logo || "img/wabran-logo.png", location.href).href, title: "تقرير المعدات وأوراقها", footer: "تقرير المعدات وأوراقها (الاستمارة + TUV)", total: list.length + 3 });
        const { pp, C, R, F, frame, cover, img } = kit, X = stats(list), date = dmy(iso(today()));
        cover({ kick: "إدارة المعدات والأسطول والسلامة · فرع نجران", title: "تقرير المعدات وأوراقها النظامية", sub: describe(), kpis: [[X.N, "معدة"], [X.totE, "ورقة منتهية"], [X.totS, "تنتهي خلال 30 يوماً"], [date, "تاريخ التقرير"]] });
        { const sl = frame();
          sl.addText("الملخص التنفيذي", { ...R, x: 0.5, y: 1.15, w: 12.33, h: 0.55, fontSize: 26, bold: true, color: C.navy });
          sl.addText(describe() + " — " + X.N + " معدة، منها " + X.expN + " لديها ورقة منتهية.", { ...R, x: 0.5, y: 1.7, w: 12.33, h: 0.4, fontSize: 13, color: C.mut });
          [[X.N, "إجمالي المعدات", C.navy], [X.totE, "أوراق منتهية", C.red], [X.totS, "تنتهي خلال 30 يوماً", C.amber], [X.miss, "صور أوراق ناقصة", C.gray]].forEach(([v, l, col], i) => { const x = 12.83 - (i + 1) * 3.0 + 0.1;
            sl.addShape(pp.ShapeType.rect, { x, y: 2.25, w: 2.9, h: 1.1, fill: { color: C.clay }, line: { color: C.clay } }); sl.addShape(pp.ShapeType.rect, { x: x + 2.82, y: 2.25, w: 0.08, h: 1.1, fill: { color: col }, line: { color: col } });
            sl.addText([{ text: String(v), options: { fontSize: 30, bold: true, color: col === C.gray ? C.navy : col, breakLine: true } }, { text: l, options: { fontSize: 11, color: C.mut } }], { ...R, x: x + 0.1, y: 2.27, w: 2.6, h: 1.06, valign: "middle" }); });
          const labels = X.st.map((x) => x.l);
          sl.addChart(pp.ChartType.bar, [{ name: "منتهية", labels, values: X.st.map((x) => x.e) }, { name: "خلال 30 يوماً", labels, values: X.st.map((x) => x.s) }, { name: "سارية", labels, values: X.st.map((x) => x.ok) }, { name: "بلا تاريخ", labels, values: X.st.map((x) => x.none) }],
            { x: 5.2, y: 3.55, w: 7.63, h: 2.85, barDir: "bar", barGrouping: "stacked", chartColors: [C.red, C.orange, C.green, C.gray], showLegend: true, legendPos: "b", legendFontFace: F, legendFontSize: 10, catAxisLabelFontFace: F, catAxisLabelFontSize: 12, valAxisHidden: true, valGridLine: { style: "none" }, showValue: true, dataLabelFormatCode: "0;;;", dataLabelColor: "FFFFFF", dataLabelFontSize: 9, showTitle: true, title: "حالة الأوراق", titleFontFace: F, titleFontSize: 13, titleColor: C.navy });
          sl.addChart(pp.ChartType.bar, [{ name: "المعدات", labels: X.ops.map((o) => o[0]), values: X.ops.map((o) => o[1]) }],
            { x: 0.5, y: 3.55, w: 4.5, h: 2.85, barDir: "bar", chartColors: [C.sand], showLegend: false, catAxisLabelFontFace: F, catAxisLabelFontSize: 10, valAxisHidden: true, valGridLine: { style: "none" }, showValue: true, dataLabelFontSize: 9, showTitle: true, title: "الحالة التشغيلية", titleFontFace: F, titleFontSize: 13, titleColor: C.navy }); }
        const pst = (d, l) => !d ? [C.gray, "بلا تاريخ", "EEF2F6", C.mut] : l < 0 ? [C.red, "منتهية منذ " + -l + " يوم", "FDE4E2", "B42318"] : l <= 30 ? [C.orange, "متبقٍ " + l + " يوم", "FEF0D6", "A15C00"] : [C.green, "سارية · متبقٍ " + l + " يوم", "D9F5EA", "057A55"];
        for (const c of list) {
          const sl = frame();
          const ls = [c.leftTuv, c.leftIst].filter((x) => x != null), m = ls.length ? Math.min(...ls) : null;
          const [wf, wt, wc] = m == null ? ["EEF2F6", "لا تواريخ مسجلة", C.mut] : m < 0 ? ["FDE4E2", "لديها ورقة منتهية", "B42318"] : m <= 30 ? ["FEF0D6", "ورقة تنتهي قريباً", "A15C00"] : ["D9F5EA", "الأوراق سارية", "057A55"];
          sl.addShape(pp.ShapeType.roundRect, { x: 11.73, y: 1.1, w: 1.1, h: 1.0, fill: { color: C.navy }, line: { color: C.sand, width: 2.5 }, rectRadius: 0.15 });
          sl.addText([{ text: "NP", options: { fontSize: 10, color: C.sand, breakLine: true } }, { text: c.np, options: { fontSize: 18, bold: true, color: C.clay } }], { fontFace: F, x: 11.73, y: 1.1, w: 1.1, h: 1.0, align: "center", valign: "middle" });
          sl.addText([{ text: c.np + "  ", options: { fontSize: 26, bold: true, color: C.navy } }, { text: c.desc || "", options: { fontSize: 16, color: C.mut } }], { ...R, x: 3.3, y: 1.05, w: 8.3, h: 0.6, valign: "middle", fit: "shrink" });
          const info = [["الشركة / الموديل", c.mfr], ["المشروع", c.project], ["السائق", c.driver || "غير مسند"], ["الحالة", c.opT], ["الموقع", c.loc]].filter((x) => x[1]);
          sl.addText(info.flatMap(([k, v], i) => [{ text: k + " ", options: { color: C.mut } }, { text: String(v) + (i < info.length - 1 ? "     " : ""), options: { color: C.ink, bold: true } }]), { ...R, x: 3.3, y: 1.62, w: 8.3, h: 0.45, fontSize: 11, fit: "shrink" });
          sl.addShape(pp.ShapeType.roundRect, { x: 0.5, y: 1.3, w: 2.6, h: 0.5, fill: { color: wf }, line: { color: wf }, rectRadius: 0.25 });
          sl.addText(wt, { fontFace: F, x: 0.5, y: 1.3, w: 2.6, h: 0.5, fontSize: 13, bold: true, color: wc, align: "center", valign: "middle" });
          sl.addShape(pp.ShapeType.line, { x: 0.5, y: 2.22, w: 12.33, h: 0, line: { color: C.clay, width: 2 } });
          const tw = (12.33 - 0.4) / 2, ty = 2.4, th = 4.45;
          for (const [i, t] of ["ist", "tuv"].entries()) {
            const x = 12.83 - (i + 1) * tw - i * 0.4, d = t === "ist" ? c.expIst : c.tuvExp, l = t === "ist" ? c.leftIst : c.leftTuv, [bar, txt, pf, pc] = pst(d, l), f = (c.files[t] || [])[0];
            sl.addShape(pp.ShapeType.rect, { x, y: ty, w: tw, h: th, fill: { color: "FFFFFF" }, line: { color: C.line, width: 1 } });
            sl.addShape(pp.ShapeType.rect, { x, y: ty, w: tw, h: 0.07, fill: { color: bar }, line: { color: bar } });
            sl.addText(DOCS[t].long, { ...R, x: x + 0.15, y: ty + 0.1, w: tw - 0.3, h: 0.42, fontSize: 15, bold: true, color: C.navy });
            const bx = x + 0.15, by = ty + 0.58, bw = tw - 0.3, bh = th - 1.5;
            sl.addShape(pp.ShapeType.rect, { x: bx, y: by, w: bw, h: bh, fill: { color: C.clay }, line: { color: C.clay } });
            const ok = f && thumbCache[f.id] ? await img(thumbCache[f.id]) : null;
            if (ok) { const [iw, ih] = ok.wh, k2 = Math.min(bw / iw, bh / ih), w2 = iw * k2, h2 = ih * k2; sl.addImage({ data: ok.d, x: bx + (bw - w2) / 2, y: by + (bh - h2) / 2, w: w2, h: h2 }); }
            else sl.addText(f ? "مستند مرفق: " + f.name : "لم تُرفق صورة", { fontFace: F, x: bx, y: by, w: bw, h: bh, fontSize: 12, color: C.gray, align: "center", valign: "middle" });
            sl.addText([{ text: "تاريخ الانتهاء", options: { fontSize: 10, color: C.mut, breakLine: true } }, { text: d ? dmy(d) : "—", options: { fontSize: 17, bold: true, color: C.ink } }], { ...R, x: x + tw / 2, y: ty + th - 0.88, w: tw / 2 - 0.15, h: 0.78, valign: "middle" });
            sl.addShape(pp.ShapeType.roundRect, { x: x + 0.15, y: ty + th - 0.66, w: tw / 2 - 0.2, h: 0.4, fill: { color: pf }, line: { color: pf }, rectRadius: 0.2 });
            sl.addText(txt, { fontFace: F, x: x + 0.15, y: ty + th - 0.66, w: tw / 2 - 0.2, h: 0.4, fontSize: 11, bold: true, color: pc, align: "center", valign: "middle", fit: "shrink" });
         }
        }
        { const sl = frame();
          sl.addText("التوصيات", { fontFace: F, x: 0.5, y: 1.4, w: 12.33, h: 0.7, fontSize: 30, bold: true, color: C.navy, align: "center" });
          const rec = [X.totE ? "تجديد " + X.totE + " ورقة منتهية لدى " + X.expN + " معدة وإيقاف تشغيلها حتى التجديد." : "لا توجد أوراق منتهية في هذا الفلتر.", X.totS ? "جدولة تجديد " + X.totS + " ورقة تنتهي خلال 30 يوماً." : "", X.miss ? "استكمال " + X.miss + " صورة استمارة أو شهادة TUV ناقصة." : "كل صور الأوراق مكتملة."].filter(Boolean);
          sl.addText(rec.map((r) => ({ text: r, options: { bullet: true, breakLine: true } })), { ...R, x: 2.2, y: 2.4, w: 8.9, h: 2.6, fontSize: 18, color: C.ink, paraSpaceAfter: 10 });
          sl.addShape(pp.ShapeType.line, { x: 4.9, y: 5.35, w: 3.5, h: 0, line: { color: C.orange, width: 3 } });
          sl.addText("Project manager  Eng  Ahmed Zahran", { fontFace: F, x: 3.2, y: 5.45, w: 6.9, h: 0.5, fontSize: 16, bold: true, color: C.navy, align: "center" }); }
        toast("جارٍ إنشاء الملف…");
        await pp.writeFile({ fileName: "equipment-presentation-" + iso(today()) + ".pptx" });
        toast("تم تصدير العرض التقديمي PowerPoint: " + (list.length + 3) + " شريحة.");
      } catch (e) { toast(e.message || "تعذّر تصدير PowerPoint"); }
      finally { pptBusy = false; }
    }

    /* ---------- الأحداث ---------- */
    el.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b || !el.contains(b)) return;
      const d = b.dataset;
      if (d.att) { S.att = d.att; return render(); }
      if (d.attclose !== undefined) { S.att = null; return render(); }
      if (d.attview) return fileUrl(d.attview).then((u) => window.open(u, "_blank", "noopener")).catch((e) => alert(e.message));
      if (d.attdel) return delFile(S.att, d.atttype, d.attdel);
      if (d.paste) return pasteDoc(d.np, d.paste);
      if (d.cfset) { const i = d.cfset.indexOf("|"), k = d.cfset.slice(0, i), v = d.cfset.slice(i + 1); S.cf = { ...S.cf, [k]: S.cf[k] === v ? "" : v }; return render(); }
      if (d.reset !== undefined) { S.cf = {}; S.msg = ""; return render(); }
      if (d.fit !== undefined) { S.fit = !S.fit; try { localStorage.setItem("eq_fit", S.fit ? "1" : "0"); } catch (e) {} return render(); }
      if (!canExport) return;
      if (d.eqx) return exportXlsx(filtered());
      if (d.eqdeck !== undefined) return deck(filtered());
      if (d.eqpptx !== undefined) return pptx(filtered());
    });
    el.addEventListener("change", (ev) => {
      const t = ev.target;
      if (t.tagName === "SELECT" && t.dataset.cf) { S.cf = { ...S.cf, [t.dataset.cf]: t.value }; return render(); }
      if (t.dataset && t.dataset.up && t.dataset.np && t.files && t.files.length) { const fs = [...t.files]; t.value = ""; return attachTo(t.dataset.np, t.dataset.up, fs); }
      if (t.dataset && t.dataset.exp && t.dataset.np) return setExp(t.dataset.np, t.dataset.exp, t.value);
    });
    el.addEventListener("input", (ev) => { if (ev.target.tagName === "INPUT" && ev.target.dataset.cf) { S.cf = { ...S.cf, [ev.target.dataset.cf]: ev.target.value }; render(); } });
    window.__eqPptx = () => pptx(filtered());

    load();
    return { reload: load, render };
  }
  window.EquipApp = { mount };
})();
