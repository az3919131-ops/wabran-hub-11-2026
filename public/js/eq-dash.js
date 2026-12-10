/*
  داش بورد منصة المعدات والأسطول داخل منصة الوبران:
  - الصورة العامة: مؤشرات ومخططات (حالة TUV، النوع، الحالة التشغيلية، المشروع، السائق، جدول الفحص الشهري) مع ملخص لكل جزء.
  - التحليل: الساري والمنتهي لكل ورقة (TUV / الاستمارة / الفحص الدوري) وجاهزية كل مشروع، وخلاصة مكتوبة.
  - المتأخرة: الفحص الدوري المتأخر، الاستمارات المنتهية، شهادات TUV المنتهية — مع تصدير Excel.
  - المزامنة: نافذة من منصة المعدات (?hubsync=1) ترسل بياناتها المحلية بـ postMessage فتُحفظ في القاعدة المشتركة.
*/
(function () {
  "use strict";
  const { U } = HUB, esc = U.esc;
  const ORIGIN = "https://tuvnajran.netlify.app";
  const SYNC_URL = ORIGIN + "/?login=admin&hubsync=1";
  const OP = { unknown: "غير مسجلة", working: "تعمل", standby: "احتياط", under_inspection: "تحت الفحص", awaiting_tuv: "بانتظار TUV", awaiting_documents: "بانتظار المستندات", out_of_service: "خارج الخدمة", maintenance: "صيانة", idle: "متوقفة" };
  const AV = { ready: "جاهزة", inspection: "تحت الفحص", maintenance: "صيانة", out_of_service: "خارج الخدمة", unknown: "غير معروفة", available: "متاحة", working: "تعمل", unavailable: "غير متاحة", blocked: "محجوبة", attention: "تحتاج متابعة", clear: "لا موانع" };
  const TS = { valid: "سارية", expiring_soon: "تنتهي قريباً", expired: "منتهية", no_record: "بلا سجل", no_certificate: "بلا شهادة", unverified: "غير متحقق" };
  const tr = (m, v) => { const k = String(v ?? "").trim(); return m[k.toLowerCase()] || k; };
  const PAL = ["#0F2537", "#F37021", "#14806B", "#C89B6E", "#2B6CB0", "#7C3AED", "#94A3B8", "#B45309"];

  // تطبيع صف المعدة مع أوراقها المحفوظة في البوابة
  function norm(r, docs) {
    const d0 = (docs && docs.items && docs.items[r.np]) || {}, fd = r.fleetDocs || {};
    const mergeF = (a, b) => (a || []).concat((b || []).filter((x) => x && x.id && !(a || []).some((y) => y.id === x.id)));
    const d = { ...d0, files: { ist: mergeF((d0.files || {}).ist, fd.ist), tuv: mergeF((d0.files || {}).tuv, fd.tuv) } };
    const tuvExp = d.expTuv || r.tuvExp || null, istExp = d.expIst || r.istExp || null, inspNext = r.inspNext || null;
    const L = (x) => (x ? -U.daysFrom(x) : null);
    const lt = L(tuvExp), li = L(istExp), ln = L(inspNext);
    const ts = String(r.status || "").toLowerCase();
    const tuvSt = /no_record|no_certificate/.test(ts) || (!tuvExp && !/valid|expir/.test(ts)) ? "none" : lt != null ? (lt < 0 ? "exp" : lt <= 30 ? "soon" : lt <= 90 ? "ok" : "ok90") : /expired/.test(ts) ? "exp" : /expiring/.test(ts) ? "soon" : "ok";
    const ready = typeof r.ready === "boolean" ? r.ready : /^(working|standby|available)$/i.test(String(r.op || "").trim()) && (lt == null || lt >= 0) && !/blocked/.test(String(r.avail || r.blockers || ""));
    return { ...r, opT: tr(OP, r.op) || "غير معروفة", avT: tr(AV, r.avail), tsT: tr(TS, r.status), typeT: r.type || r.desc || "غير مصنفة", projectT: r.project || "غير محدد", driverT: r.driver || "غير مسندة",
      tuvExp, istExp, inspNext, lt, li, ln, tuvSt, inspOver: (ln != null && ln < 0) || /overdue/.test(String(r.inspStatus || "")), ready, files: d.files || {} };
  }
  const rowsOf = (ds, docs) => ((ds && ds.rows) || []).filter((r) => r.np).map((r) => norm(r, docs));

  /* ---------- رسوم ---------- */
  function donut(items, label) {
    const tot = items.reduce((a, x) => a + x.v, 0) || 1, R = 54, C = 2 * Math.PI * R; let off = 0;
    const arcs = items.map((x, i) => { const len = (x.v / tot) * C, s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${x.c || PAL[i % PAL.length]}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(x.l)}: ${x.v}</title></circle>`; off += len; return s; }).join("");
    return `<div class="eqd-donut"><svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="${esc(label)}">${arcs}<text x="70" y="66" text-anchor="middle" class="eqd-dn">${items.reduce((a, x) => a + x.v, 0)}</text><text x="70" y="86" text-anchor="middle" class="eqd-dl">${esc(label)}</text></svg>
      <ul>${items.map((x, i) => `<li><i style="background:${x.c || PAL[i % PAL.length]}"></i>${esc(x.l)} <b class="num">${x.v}</b></li>`).join("")}</ul></div>`;
  }
  function bars(items, link) {
    const mx = Math.max(1, ...items.map((x) => x.v));
    return `<div class="eqd-bars">${items.map((x) => `<div class="eqd-bar"><span title="${esc(x.l)}">${esc(x.l)}</span><span class="tr"><i style="width:${(x.v / mx) * 100}%;background:${x.c || "var(--ink)"}"></i></span><b class="num">${x.v}</b></div>`).join("") || '<p class="hint">لا بيانات.</p>'}</div>`;
  }
  function cols(items) {
    const mx = Math.max(1, ...items.map((x) => x.a + x.b));
    return `<div class="eqd-cols">${items.map((x) => `<div class="eqd-col" title="${esc(x.l)}: انتهاء TUV ${x.a} · فحص دوري ${x.b}"><div class="st"><i class="a" style="height:${(x.a / mx) * 100}%"></i><i class="b" style="height:${(x.b / mx) * 100}%"></i></div><b class="num">${x.a + x.b || ""}</b><span>${esc(x.l)}</span></div>`).join("")}</div>
      <p class="eqd-lg"><i class="a"></i>انتهاء TUV <i class="b"></i>فحص دوري مستحق</p>`;
  }
  const count = (rows, f) => { const m = new Map(); rows.forEach((r) => { const k = f(r); m.set(k, (m.get(k) || 0) + 1); }); return [...m].map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v); };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const card = (title, sum, body, cls) => `<section class="panel eqd-card ${cls || ""}"><h3>${title}</h3><p class="eqd-sum">${sum}</p>${body}</section>`;
  const tile = (v, l, c, go) => `<button type="button" class="eqd-k ${c || ""}" ${go ? `data-go="${go}"` : ""}><b class="num">${v}</b><span>${l}</span></button>`;

  /* ---------- اللوحة التنفيذية: نفس مؤشرات «Executive Fleet Dashboard» في منصة المعدات ---------- */
  function execKpis(rows, ds, link) {
    let k = ds && ds.kpis;
    if (!k) { // بيانات أولية أو ملف Excel: تقريب من الصفوف
      const d = (r) => r.days != null ? r.days : r.lt, av = (r) => String(r.avail || "");
      k = { total: rows.length, ready: rows.filter((r) => r.ready).length, working: rows.filter((r) => av(r) === "working").length, stopped: rows.filter((r) => /blocked|out_of_service/.test(av(r))).length,
        maintenance: rows.filter((r) => /maintenance/.test(av(r) + r.op)).length, inspection: rows.filter((r) => /inspection/.test(av(r) + r.op)).length,
        tuvValid: rows.filter((r) => r.tuvSt === "ok" || r.tuvSt === "ok90" || r.tuvSt === "soon").length, tuvExpired: rows.filter((r) => r.tuvSt === "exp").length,
        exp30: rows.filter((r) => d(r) != null && d(r) >= 0 && d(r) <= 30).length, exp60: rows.filter((r) => d(r) != null && d(r) > 30 && d(r) <= 60).length, exp90: rows.filter((r) => d(r) != null && d(r) > 60 && d(r) <= 90).length,
        noRecord: rows.filter((r) => r.tuvSt === "none").length, notVerified: rows.filter((r) => r.tuvExp && !/verified_by|verified$/.test(String(r.ver || ""))).length,
        recentLocation: rows.filter((r) => /recent|fresh/.test(String(r.loc || ""))).length, staleLocation: rows.filter((r) => /stale/.test(String(r.loc || ""))).length, unknownLocation: rows.filter((r) => !/recent|fresh|stale/.test(String(r.loc || ""))).length,
        urgent: rows.filter((r) => r.tuvSt === "exp" || r.tuvSt === "none" || r.inspOver).length };
    }
    const go = (t) => link("equipment", t), T = (v, l, c, sub, t) => `<button type="button" class="eqd-k ${c}" data-go="${go(t || "overview")}"><b class="num">${v ?? 0}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ""}</button>`;
    const iExp = rows.filter((r) => r.li != null && r.li < 0).length, insp = rows.filter((r) => r.inspOver).length;
    return `<div class="eqd-kpis eqd-exec">
      ${T(k.total, "إجمالي المعدات", "", "", "docs")}${T(k.ready, "الجاهزة للعمل", "ok", "متاحة + لا موانع", "board")}${T(k.working, "المستخدمة حالياً", "warn", "", "board")}${T(k.stopped, "المتوقفة / غير الجاهزة", "bad", "", "board")}
      ${T(k.maintenance, "تحت الصيانة", "warn", "", "board")}${T(k.inspection, "تحت الفحص", "warn", "", "board")}${T(k.tuvValid, "TUV سارية (حسب تاريخ المصدر)", "ok", k.notVerified ? "لم يتم التحقق منها مستقلاً" : "", "analysis")}${T(k.tuvExpired, "TUV منتهية", "bad", "", "late")}
      ${T(k.exp30, "تنتهي خلال 30 يوماً", "bad", "", "late")}${T(k.exp60, "تنتهي خلال 60 يوماً", "warn", "", "analysis")}${T(k.exp90, "تنتهي خلال 90 يوماً", "warn", "", "analysis")}${T(k.noRecord, "دون سجل TUV واضح", "", "", "late")}
      ${T(k.notVerified, "شهادات لم يتم التحقق منها", "", "", "analysis")}${T(k.recentLocation, "لها موقع حديث", "ok", "", "board")}${T(k.staleLocation, "موقع لم يتحدث منذ فترة", "warn", k.unknownLocation ? "+ " + k.unknownLocation + " بلا موقع مسجل" : "", "board")}${T(k.urgent, "تحتاج إجراء عاجلاً", "bad", "", "late")}
      ${T(iExp, "استمارة منتهية", "bad", "", "late")}${T(insp, "فحص دوري متأخر", "bad", "", "late")}</div>`;
  }

  /* ---------- الصورة العامة ---------- */
  function overview(rows, ds, link) {
    const N = rows.length;
    const ready = rows.filter((r) => r.ready).length, tExp = rows.filter((r) => r.tuvSt === "exp").length, tSoon = rows.filter((r) => r.tuvSt === "soon").length, tNone = rows.filter((r) => r.tuvSt === "none").length;
    const iExp = rows.filter((r) => r.li != null && r.li < 0).length, insp = rows.filter((r) => r.inspOver).length, oos = rows.filter((r) => /out_of_service/.test(String(r.op || ""))).length;
    const tuvItems = [{ l: "سارية (>90 يوماً)", v: rows.filter((r) => r.tuvSt === "ok90").length, c: "#0E8A5F" }, { l: "سارية (31–90 يوماً)", v: rows.filter((r) => r.tuvSt === "ok").length, c: "#14806B" }, { l: "تنتهي خلال 30 يوماً", v: tSoon, c: "#F37021" }, { l: "منتهية", v: tExp, c: "#C62B22" }, { l: "بلا سجل", v: tNone, c: "#94A3B8" }];
    const types = count(rows, (r) => r.typeT).slice(0, 8), ops = count(rows, (r) => r.opT), prj = count(rows, (r) => r.projectT).slice(0, 8), drv = count(rows, (r) => r.driverT).slice(0, 8);
    const t = U.today(), months = [];
    for (let i = 0; i < 12; i++) { const d = new Date(t.getFullYear(), t.getMonth() + i, 1), k = U.iso(d).slice(0, 7); months.push({ l: U.month(d.getMonth()).slice(0, 3) + " " + String(d.getFullYear()).slice(2), a: rows.filter((r) => String(r.tuvExp || "").startsWith(k)).length, b: rows.filter((r) => String(r.inspNext || "").startsWith(k)).length }); }
    const overdueA = rows.filter((r) => r.lt != null && r.lt < 0).length, overdueB = rows.filter((r) => r.ln != null && r.ln < 0).length;
    const top = types[0], unassigned = rows.filter((r) => !r.driver).length;
    const unk = rows.filter((r) => !r.op || /unknown/i.test(r.op)).length;
    const seedNote = ds.seed ? `<div class="note">هذه البيانات الأولية المضمّنة في منصة المعدات (ملف «TUV AUSTRIA.xlsx» بتاريخ ${U.dmy(ds.asof)}). لعرض الموقف الحالي بالحالة التشغيلية والسائقين والفحص الدوري: اضغط «مزامنة الآن» أو ارفع تصدير Excel من «تحديث البيانات».</div>` : "";
    const unkNote = unk ? `<p class="hint" style="margin:-6px 0 12px">${unk} من ${N} معدة حالتها التشغيلية غير مسجلة في منصة المعدات، فلا تُحتسب جاهزة للعمل حتى تُسجل حالتها.</p>` : "";
    const head = `<div class="eqd-head"><div><b>موقف المعدات اليوم</b><p>${N} معدة · جاهزية ${pct(ready, N)}% · ${tExp + iExp} ورقة منتهية · ${insp} فحص متأخر</p></div><span class="hint">آخر بيانات ${U.dmy(ds.asof)}${ds.syncedAt ? " · مزامنة " + esc(new Date(ds.syncedAt).toLocaleString("ar-SA-u-nu-latn")) : ""}</span></div>`;
    const kp = `<div class="eqd-kpis">${tile(N, "إجمالي المعدات", "", link("equipment", "docs"))}${tile(ready, "جاهزة للعمل", "ok")}${tile(pct(ready, N) + "%", "نسبة الجاهزية", pct(ready, N) >= 80 ? "ok" : pct(ready, N) >= 55 ? "warn" : "bad")}${tile(tExp, "TUV منتهية", "bad", link("equipment", "late"))}${tile(tSoon, "TUV خلال 30 يوماً", "warn")}${tile(tNone, "بلا شهادة TUV", "bad")}${tile(iExp, "استمارة منتهية", "bad", link("equipment", "late"))}${tile(insp, "فحص دوري متأخر", "bad", link("equipment", "late"))}${tile(oos, "خارج الخدمة", "bad")}</div>`;
    return seedNote + head + `<h3 class="eqd-h">اللوحة التنفيذية للمعدات <small>نفس أرقام منصة المعدات</small></h3>` + execKpis(rows, ds, link) + unkNote + `<div class="eqd-grid">
      ${card("حالة شهادات TUV", `${pct(N - tExp - tNone, N)}% من المعدات بشهادة سارية؛ ${tExp} منتهية و${tNone} بلا سجل${tSoon ? " و" + tSoon + " تنتهي خلال 30 يوماً" : ""}.`, bars(tuvItems))}
      ${card("المعدات حسب النوع", top ? `أكثر الأنواع «${esc(top.l)}» بعدد ${top.v} من ${N} (${pct(top.v, N)}%).` : "—", donut(types, "معدة"))}
      ${card("الحالة التشغيلية", ops.length ? `${ops.map((o) => `${esc(o.l)} ${o.v}`).join(" · ")}.` : "—", donut(ops.map((o) => ({ ...o, c: /خارج|محجوب/.test(o.l) ? "#C62B22" : /فحص|انتظار|صيانة/.test(o.l) ? "#F37021" : /تعمل/.test(o.l) ? "#0E8A5F" : undefined })), "حالة"))}
      ${card("المعدات حسب المشروع", prj[0] ? `«${esc(prj[0].l)}» يضم ${prj[0].v} معدة (${pct(prj[0].v, N)}%).` : "—", bars(prj.map((x) => ({ ...x, c: "#0F2537" }))))}
      ${card("المعدات حسب السائق", unassigned ? `${unassigned} معدة غير مسندة لسائق (${pct(unassigned, N)}%).` : "كل المعدات مسندة لسائقين.", bars(drv.map((x) => ({ ...x, c: x.l === "غير مسندة" ? "#94A3B8" : "#C89B6E" }))))}
      ${(() => { const iv = rows.filter((r) => r.li != null && r.li > 30).length, is = rows.filter((r) => r.li != null && r.li >= 0 && r.li <= 30).length, inone = rows.filter((r) => r.li == null).length, pv = rows.filter((r) => r.ln != null && r.ln >= 0).length, pn = rows.filter((r) => r.ln == null).length;
        return card("الاستمارة والفحص الدوري", `الاستمارة: ${iv + is} سارية و${iExp} منتهية و${inone} بلا تاريخ · الفحص الدوري: ${pv} في موعده و${insp} متأخر.`, bars([{ l: "استمارة سارية", v: iv, c: "#0E8A5F" }, { l: "استمارة خلال 30 يوماً", v: is, c: "#F37021" }, { l: "استمارة منتهية", v: iExp, c: "#C62B22" }, { l: "استمارة بلا تاريخ", v: inone, c: "#94A3B8" }, { l: "فحص دوري في موعده", v: pv, c: "#14806B" }, { l: "فحص دوري متأخر", v: insp, c: "#C62B22" }, { l: "بلا موعد فحص", v: pn, c: "#94A3B8" }])); })()}
      ${card("جدول الفحص: انتهاء TUV والفحص الدوري حسب الشهر", `خلال 12 شهراً: ${months.reduce((a, m) => a + m.a, 0)} انتهاء TUV و${months.reduce((a, m) => a + m.b, 0)} فحص دوري مستحق${overdueA + overdueB ? ` · متأخر الآن: ${overdueA} TUV و${overdueB} فحص` : ""}.`, cols(months), "wide")}
    </div>`;
  }

  /* ---------- التحليل ---------- */
  function analysis(rows) {
    const N = rows.length;
    const docs = [
      { l: "شهادة TUV", f: (r) => r.lt, has: (r) => r.tuvExp },
      { l: "الاستمارة", f: (r) => r.li, has: (r) => r.istExp },
      { l: "الفحص الدوري", f: (r) => r.ln, has: (r) => r.inspNext },
    ].map((d) => { const v = rows.filter((r) => d.has(r) && d.f(r) > 30).length, s = rows.filter((r) => d.has(r) && d.f(r) >= 0 && d.f(r) <= 30).length, e = rows.filter((r) => d.has(r) && d.f(r) < 0).length, n = rows.filter((r) => !d.has(r)).length; return { ...d, v, s, e, n }; });
    const seg = (x, c, l) => (x ? `<i class="${c}" style="flex:${x}" title="${l}: ${x}">${x}</i>` : "");
    const docCards = docs.map((d) => `<section class="panel eqd-doc"><div class="eqd-doch"><h3>${d.l}</h3><span class="pill ${d.e ? "p-bad" : d.s ? "p-warn" : "p-ok"}">${pct(d.v + d.s, N)}% سارية</span></div>
      <div class="eqd-seg">${seg(d.e, "bad", "منتهية")}${seg(d.s, "warn", "خلال 30 يوماً")}${seg(d.v, "ok", "سارية")}${seg(d.n, "none", "بلا تاريخ")}</div>
      <dl><div><dt>سارية</dt><dd class="num ok">${d.v}</dd></div><div><dt>خلال 30 يوماً</dt><dd class="num warn">${d.s}</dd></div><div><dt>منتهية</dt><dd class="num bad">${d.e}</dd></div><div><dt>بلا تاريخ</dt><dd class="num">${d.n}</dd></div></dl></section>`).join("");
    const prj = count(rows, (r) => r.projectT).map((p) => { const a = rows.filter((r) => r.projectT === p.l); return { ...p, ready: a.filter((r) => r.ready).length, exp: a.filter((r) => (r.lt != null && r.lt < 0) || (r.li != null && r.li < 0)).length, insp: a.filter((r) => r.inspOver).length }; });
    const typ = count(rows, (r) => r.typeT).map((p) => { const a = rows.filter((r) => r.typeT === p.l); return { ...p, ready: a.filter((r) => r.ready).length, exp: a.filter((r) => r.tuvSt === "exp" || r.tuvSt === "none").length }; });
    const ready = rows.filter((r) => r.ready).length, worst = docs.slice().sort((a, b) => b.e + b.n - (a.e + a.n))[0];
    const notes = [
      `${ready} من ${N} معدة جاهزة للعمل (${pct(ready, N)}%).`,
      worst && worst.e + worst.n ? `أكثر الأوراق احتياجاً للمتابعة: ${worst.l} (${worst.e} منتهية و${worst.n} بلا تاريخ).` : "كل الأوراق المسجلة سارية.",
      docs[0].s ? `${docs[0].s} شهادة TUV تنتهي خلال 30 يوماً: جدولة الفحص لها الآن.` : "",
      rows.filter((r) => !r.driver).length ? `${rows.filter((r) => !r.driver).length} معدة غير مسندة لسائق.` : "",
      docs[1].n === N ? "تواريخ الاستمارات غير مسجلة بعد: أدخلها من «التقارير والتصدير» أو بالمزامنة من منصة المعدات." : "",
    ].filter(Boolean);
    return `<section class="panel eqd-notes"><h3>خلاصة التحليل</h3><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></section>
      <div class="eqd-docs">${docCards}</div>
      <div class="eqd-grid two">
        <section class="panel"><h3>جاهزية كل مشروع</h3><div class="tbl"><table><thead><tr><th>المشروع</th><th>المعدات</th><th>جاهزة</th><th>الجاهزية</th><th>أوراق منتهية</th><th>فحص متأخر</th></tr></thead><tbody>
          ${prj.map((p) => `<tr><td>${esc(p.l)}</td><td class="num">${p.v}</td><td class="num">${p.ready}</td><td><span class="pill ${pct(p.ready, p.v) >= 80 ? "p-ok" : pct(p.ready, p.v) >= 55 ? "p-warn" : "p-bad"}">${pct(p.ready, p.v)}%</span></td><td class="num">${p.exp || "—"}</td><td class="num">${p.insp || "—"}</td></tr>`).join("")}</tbody></table></div></section>
        <section class="panel"><h3>حسب نوع المعدة</h3><div class="tbl"><table><thead><tr><th>النوع</th><th>العدد</th><th>جاهزة</th><th>TUV منتهية / بلا سجل</th></tr></thead><tbody>
          ${typ.map((p) => `<tr><td>${esc(p.l)}</td><td class="num">${p.v}</td><td class="num">${p.ready}</td><td class="num">${p.exp || "—"}</td></tr>`).join("")}</tbody></table></div></section></div>`;
  }

  /* ---------- المتأخرة ---------- */
  const LATE = [
    { k: "insp", t: "الفحص الدوري المتأخر", f: (r) => r.inspOver, d: (r) => r.inspNext, l: (r) => r.ln, empty: "لا فحوصات دورية متأخرة." },
    { k: "ist", t: "استمارات منتهية", f: (r) => r.li != null && r.li < 0, d: (r) => r.istExp, l: (r) => r.li, empty: "لا استمارات منتهية." },
    { k: "tuv", t: "شهادات TUV منتهية", f: (r) => r.tuvSt === "exp", d: (r) => r.tuvExp, l: (r) => r.lt, empty: "لا شهادات TUV منتهية." },
    { k: "none", t: "معدات بلا شهادة TUV", f: (r) => r.tuvSt === "none", d: () => null, l: () => null, empty: "كل المعدات لها سجل TUV." },
  ];
  function late(rows, canExp) {
    return `<div class="eqd-kpis">${LATE.map((g) => tile(rows.filter(g.f).length, g.t, rows.filter(g.f).length ? "bad" : "ok")).join("")}</div>` + LATE.map((g) => {
      const a = rows.filter(g.f).sort((x, y) => (g.l(x) ?? 0) - (g.l(y) ?? 0));
      return `<section class="panel section"><div class="eqd-doch"><h3>${g.t} <span class="count num">${a.length}</span></h3>${a.length && canExp ? `<button class="btn sm" type="button" data-eqlate="${g.k}">تصدير Excel</button>` : ""}</div>
        ${a.length ? `<div class="tbl"><table><thead><tr><th>NP#</th><th>الوصف</th><th>المشروع</th><th>السائق</th><th>الحالة التشغيلية</th><th>تاريخ الانتهاء / الاستحقاق</th><th>التأخر</th></tr></thead><tbody>
          ${a.map((r) => `<tr><td class="num"><b>${esc(r.np)}</b></td><td>${esc(r.desc)}</td><td>${esc(r.projectT)}</td><td>${esc(r.driverT)}</td><td>${esc(r.opT)}</td><td class="num">${U.dmy(g.d(r))}</td><td>${g.l(r) != null ? `<span class="pill p-bad">${-g.l(r)} يوم</span>` : "—"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="hint">${g.empty}</p>`}</section>`;
    }).join("");
  }
  function exportLate(rows, k) {
    const g = LATE.find((x) => x.k === k); if (!g || typeof XLSX === "undefined") return;
    const a = rows.filter(g.f);
    const aoa = [[g.t + " — الوبران نجران"], ["تاريخ التقرير: " + U.dmy(U.iso(U.today())) + " · العدد: " + a.length], [], ["NP#", "الوصف", "المشروع", "السائق", "الحالة التشغيلية", "تاريخ الانتهاء / الاستحقاق", "التأخر (يوم)"]]
      .concat(a.map((r) => [r.np, r.desc, r.projectT, r.driverT, r.opT, g.d(r) ? U.dmy(g.d(r)) : "", g.l(r) != null ? -g.l(r) : ""])).concat([[], ["Project Manager | Eng. Ahmed Zahran"]]);
    const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "المتأخرة"); wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.writeFile(wb, "equipment-late-" + k + "-" + U.iso(U.today()) + ".xlsx");
  }

  /* ---------- المزامنة من منصة المعدات ---------- */
  function fromPayload(p) {
    const eq = (p && p.equipment) || [];
    const rows = eq.filter((e) => e && e.np).map((e) => ({
      np: String(e.np), desc: e.desc || "", type: e.type || "", mfr: [e.mfr, e.model].filter(Boolean).join(" "), project: e.project || "", driver: e.driver || "",
      op: e.op || "", avail: e.availability || "", blockers: e.blockers || "", status: e.tuvStatus || "", tuvExp: e.tuvExpiry || null,
      days: e.tuvExpiry ? -U.daysFrom(e.tuvExpiry) : null, ver: e.tuvVerification || "", loc: e.location || "", act: e.lastActivity || null,
      action: e.requiredAction || "", istExp: e.istExpiry || null, inspLast: e.lastInspection || null, inspNext: e.nextInspection || null, inspStatus: e.inspectionStatus || "", plate: e.plate || "",
    }));
    return rows;
  }
  function dataUrlBlob(u) { const [h, b] = String(u).split(","), mime = (h.match(/data:([^;]+)/) || [])[1] || "image/jpeg", bin = atob(b), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }); }
  function sync(opts) {
    const msg = opts.msg, w = window.open(SYNC_URL, "eqsync", "width=520,height=640");
    if (!w) { msg("اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة.", "err"); return; }
    msg("فُتحت منصة المعدات… ننتظر إرسال البيانات من متصفحك.", "");
    let done = false;
    const timer = setTimeout(() => { if (done) return; window.removeEventListener("message", on); msg("لم تُرسل منصة المعدات بياناتها خلال دقيقة. ميزة المزامنة يجب أن تُضاف أولاً في منصة المعدات نفسها (انظر الملاحظة أعلاه). حتى ذلك الحين صدّر «جميع المعدات» Excel وارفعه هنا.", "err"); }, 60000);
    async function on(e) {
      if (e.origin !== ORIGIN || !e.data || e.data.type !== "fleet-export") return;
      done = true; clearTimeout(timer); window.removeEventListener("message", on);
      try {
        const p = e.data.payload || {}, rows = fromPayload(p);
        if (!rows.length) throw new Error("وصلت المزامنة لكن بلا معدات.");
        msg("وصلت " + rows.length + " معدة. جارٍ الحفظ…", "");
        const val = { asof: U.iso(U.today()), syncedAt: new Date().toISOString(), rows, source: "tuvnajran-sync", summary: p.summary || null };
        const r = await HUB.Store.put("ds_equipment", val); if (!r.ok) throw new Error(r.error || "تعذّر الحفظ");
        // الصور والتواريخ المرسلة تُضاف لأوراق المعدات (بلا تكرار بالاسم)
        const docsList = (p.documents || []).filter((d) => d && d.np && (d.kind === "istimara" || d.kind === "tuv"));
        if (docsList.length) {
          const cur = (await HUB.Store.get("equipdocs")) || { items: {} }, items = { ...(cur.items || {}) };
          let up = 0;
          for (const d of docsList) {
            const t = d.kind === "istimara" ? "ist" : "tuv", it = { ...(items[d.np] || {}) }, fl = { ...(it.files || {}) }, arr = (fl[t] || []).slice();
            if (d.kind === "istimara" && d.expiry && !it.expIst) it.expIst = d.expiry;
            if (d.dataUrl && !arr.some((x) => x.name === (d.name || "") && x.src === "sync")) {
              try { const b = dataUrlBlob(d.dataUrl); const rr = await fetch("/api/files?scope=equip&name=" + encodeURIComponent(d.name || t + ".jpg") + "&type=" + encodeURIComponent(b.type), { method: "PUT", headers: { ...HUB.Auth.headers(), "content-type": b.type }, body: b }); const j = await rr.json(); if (rr.ok) { arr.push({ id: j.id, name: d.name || j.name, type: b.type, at: U.iso(U.today()), src: "sync" }); up++; } } catch (er) {}
            }
            fl[t] = arr; it.files = fl; items[d.np] = it;
          }
          await HUB.Store.put("equipdocs", { asof: U.iso(U.today()), items });
          msg("تمت المزامنة: " + rows.length + " معدة و" + up + " صورة ورقة.", "ok");
        } else msg("تمت المزامنة: " + rows.length + " معدة.", "ok");
        opts.done(val);
      } catch (er) { msg(er.message, "err"); }
    }
    window.addEventListener("message", on);
  }
  function syncPanel(canEdit, ds) {
    const live = ds && ds.source === "tuvnajran";
    return `<div class="panel eqd-sync"><div><h3>الربط المباشر مع منصة المعدات</h3>
      <p class="hint">منصة المعدات مرتبطة بقاعدة الوبران المشتركة وتدخل بحساب الوبران نفسه: أي إضافة أو تعديل فيها (مستقلة أو من تبويب «المنصة الأصلية» هنا) يُحفظ مرة واحدة ويظهر في كل الأجهزة، ويُحدّث هذا الداش بورد تلقائياً.</p>
      <p class="meta" style="margin:8px 0 0">${live ? "آخر تحديث من منصة المعدات: " + esc(new Date(ds.syncedAt).toLocaleString("ar-SA-u-nu-latn")) : ds && ds.seed ? "لم تُفتح منصة المعدات بعد الربط: تُعرض البيانات الأولية حتى أول فتح لها." : "آخر بيانات مرفوعة يدوياً بتاريخ " + U.dmy(ds && ds.asof)}</p></div>
      <div class="eqd-sbtn"><a class="btn pri" href="#/go/equipment">فتح منصة المعدات</a></div></div>`;
  }

  /* ---------- ملخص منصة المعدات في الصفحة الرئيسية ---------- */
  function homeCard(rows, ds, link) {
    const N = rows.length, ready = rows.filter((r) => r.ready).length, tExp = rows.filter((r) => r.tuvSt === "exp").length, tSoon = rows.filter((r) => r.tuvSt === "soon").length, tNone = rows.filter((r) => r.tuvSt === "none").length;
    const iExp = rows.filter((r) => r.li != null && r.li < 0).length, insp = rows.filter((r) => r.inspOver).length, oos = rows.filter((r) => /out_of_service/.test(String(r.op || ""))).length;
    const go = (t) => link("equipment", t);
    const tuvItems = [{ l: "سارية", v: rows.filter((r) => r.tuvSt === "ok90" || r.tuvSt === "ok").length, c: "#0E8A5F" }, { l: "خلال 30 يوماً", v: tSoon, c: "#F37021" }, { l: "منتهية", v: tExp, c: "#C62B22" }, { l: "بلا سجل", v: tNone, c: "#94A3B8" }];
    const ops = count(rows, (r) => r.opT).map((o) => ({ ...o, c: /خارج|محجوب/.test(o.l) ? "#C62B22" : /فحص|انتظار|صيانة/.test(o.l) ? "#F37021" : /تعمل/.test(o.l) ? "#0E8A5F" : undefined }));
    const when = ds.source === "tuvnajran" && ds.syncedAt ? "آخر تحديث من منصة المعدات " + new Date(ds.syncedAt).toLocaleString("ar-SA-u-nu-latn") : ds.seed ? "بيانات أولية حتى أول فتح لمنصة المعدات" : "آخر بيانات " + U.dmy(ds.asof);
    return `<p class="eqd-sum" style="margin-top:0">${N} معدة · جاهزية ${pct(ready, N)}% · ${tExp + iExp} ورقة منتهية · ${insp} فحص متأخر · ${esc(when)}</p>
      ${execKpis(rows, ds, link)}
      <div class="eqd-grid two" style="margin-top:0">${card("حالة شهادات TUV", `${pct(N - tExp - tNone, N)}% بشهادة سارية.`, bars(tuvItems))}${card("الحالة التشغيلية", ops.map((o) => `${esc(o.l)} ${o.v}`).join(" · ") + ".", donut(ops, "حالة"))}</div>`;
  }

  window.EqDash = { homeCard, rowsOf, overview, analysis, late, exportLate, sync, syncPanel };
})();
