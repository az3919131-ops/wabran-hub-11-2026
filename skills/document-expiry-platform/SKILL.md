---
name: document-expiry-platform
description: Build an Arabic RTL platform that tracks expiry dates and photos of documents per record — worker safety cards (عامل مشارك، إقامة، TUV، سكيكو), equipment papers (استمارة، TUV)، vehicle licenses, permits — with a per-column-filter dashboard, three-way photo attachment (camera / paste / file), AI import from card photos, Excel/CSV/PDF export, a branded slide presentation and PowerPoint export, in the Wabran Najran identity. Use when the user asks for a cards / documents / certificates / licenses expiry platform «مثل منصة بطاقات السلامة».
---

# منصة متابعة صلاحية الأوراق (على نمط منصة بطاقات السلامة)

المرجع العامل: `public/js/safety-app.js` (العمال) و`public/js/equip-app.js` (المعدات) في المستودع az3919131-ops/wabran-hub-11-2026. ابدأ بقراءتهما وأعد استخدام أنماطهما بدل الكتابة من الصفر.

## 1. اسأل سؤالاً واحداً إن كان ناقصاً
- ما السجل؟ (عامل / معدة / مركبة / رخصة) وما مفتاحه (رقم الموظف، NP#، رقم اللوحة…)
- ما أنواع الأوراق؟ لكل نوع: اسم عربي، حقل تاريخ الانتهاء، وصفة شكلية تساعد الذكاء الاصطناعي (مثل: سكيكو = البطاقة الصفراء).
وإلا افترض من سياق الطلب واذكر الافتراض.

## 2. نموذج البيانات
```js
const CT = { shared: { label: "عامل مشارك", field: "exp" }, iqama: { label: "الإقامة", field: "expIqama" }, ... };
// الصف: { key, name, ...حقول وصفية, [CT.x.field]: "YYYY-MM-DD", files: { [type]: [{ id, name, type, at }] } }
```
- الأيام المتبقية `daysTo(date)`، والحالة: منتهية <0، 7 أيام، 30 يوماً، سارية، بلا تاريخ.
- التخزين: مفتاح JSON واحد في القاعدة المشتركة (`/api/data?key=<name>`) + ملفات `/api/files?scope=<scope>` (5 ميجا، تصغير الصور لـ 2200px jpeg 0.85). سجّل المفتاح في `KEY_PLATFORM` والنطاق في `SCOPE` بالخادم وإلا يُرفض الحفظ (400) — واختبر الحفظ على الخادم الحقيقي لا بمحاكاة فقط.

## 3. الواجهة (كلها في وحدة واحدة `XApp.mount(el, opts)` تعمل في البوابة وموقع مستقل)
1. **لوحة تحليل** فوق الجدول للفلتر الحالي: إجمالي + لكل نوع شريط مكدس (أحمر/برتقالي/أخضر/رمادي) + الصور المرفقة والناقصة؛ كل جزء `data-cfset="field|value"` يضبط فلتر العمود.
2. **جدول بفلتر لكل عمود**: مصفوفة `COLS` بنوع فلتر (text / sel / date / left / img)، صف فلاتر ثانٍ في `thead`، رأس ثابت، شريط تمرير علوي متزامن، زر ملاءمة الأعمدة؛ احفظ موضع التمرير والتركيز عند إعادة الرسم.
3. **عمود صورة لكل نوع**: مربع يعرض أول صورة (يفتح نافذة المرفقات: عرض، حذف، تاريخ الانتهاء) وتحته 📷 `capture="environment"` و📋 `navigator.clipboard.read()` (وإلا انتظار حدث paste) و📁 صورة/PDF.
4. **الاستيراد** لكل نوع بثلاث طرق: لصق (جدول TSV أو أسطر) / صورة (دالة استخراج بأداة tool_use إجبارية تعيد {key, iqama, name, expiry, expiryHijri}) / ملف (Excel/CSV/PDF/صورة)؛ مطابقة بالمفتاح ثم الرقم الثانوي ثم الاسم المطبّع؛ معاينة قبل الحفظ.
5. **التصدير**: Excel (RTL، عنوان ووصف الفلتر والتوقيع)، CSV مع BOM، طباعة.
6. **العرض التقديمي**: افتح النافذة متزامناً مع الضغطة، حمّل الصور (6 بالتوازي)، ثم `w.location.replace(URL.createObjectURL(new Blob([html])))` — لا `document.write` للمستند النهائي (سكربت التنقل لا يعمل). استخدم `SafetyApp.deckDoc(title, slidesHtml, extraCss, hookName)`: غلاف (شعار + «السعودية للطاقة — مشاريع منطقة نجران» نصاً + مشهد `NJ.scene`)، ملخص تنفيذي، شريحة لكل سجل (المفتاح/الاسم أعلى، صور الأوراق أسفل مع التاريخ والحالة)، توصيات. شرائح 1280×720 و`@page{size:1280px 720px}`.
7. **PowerPoint**: PptxGenJS 3.12 من ملف محلي بجانب السكربت (المصادر الخارجية قد تُحجب)؛ استخدم `SafetyApp.pptKit({logo,title,footer,total})` → {pp, frame, cover, img, C, R, F}؛ مخططات أصلية مع `dataLabelFormatCode:"0;;;"`، وصور محتواة بحساب الأبعاد.
8. **تنبيه في الصفحة الرئيسية** بعدد المنتهي لكل نوع والذي ينتهي خلال 7 أيام، يفتح القائمة المفلترة عبر `sessionStorage` preset.

## 4. الهوية والقواعد
- كحلي #0F2537، برتقالي #F37021، رمل #C89B6E، طيني #F7F3EE، IBM Plex Sans Arabic، فئات CSS `sa-*` الموجودة.
- لا تستخدم شعار الشركة السعودية للكهرباء/للطاقة الرسمي (علامة تجارية): اسمها نصاً بجانب رمز كهرباء عام.
- التوقيع في كل صفحة وتقرير وشريحة: **Project manager  Eng  Ahmed Zahran**.
- احترم الصلاحيات: canEdit للإرفاق والاستيراد، canExport للتصدير والعرض.

## 5. التحقق قبل التسليم
اختبار Playwright بمحاكاة `/api/**`: الأعمدة، فلتر عمود واحد على الأقل، رفع ولصق صورة، فتح العرض (عدد الشرائح + عدّاد التنقل)، تنزيل PPTX وتحويله بـ LibreOffice لصور ومراجعتها، وبلا أخطاء صفحة. ثم انشر على Netlify واحفظ على GitHub (az3919131@gmail.com).
