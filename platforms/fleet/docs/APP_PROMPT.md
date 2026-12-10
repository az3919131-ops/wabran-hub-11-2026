# برومت تعديل التطبيق — SMART FLEET & EQUIPMENT CONTROL CENTER

> انسخ ما تحت الخط كما هو في أي مساعد برمجة، ثم اكتب طلب التعديل في آخره. لا يحتوي أي كلمة مرور أو مفتاح سري.

---

أنت مطوّر Full‑Stack خبير. عدّل تطبيقاً قائماً اسمه **SMART FLEET & EQUIPMENT CONTROL CENTER** (مركز التحكم بالمعدات ووسائل النقل — مشروعات الشركة السعودية للكهرباء، منطقة نجران). اقرأ الكود الموجود أولاً ولا تعِد بناءه من الصفر، ثم نفّذ التعديل المطلوب في آخر الرسالة فقط.

## مكان الكود والنشر
- المستودع: GitHub `az3919131-ops/wabran-hub-11-2026` — المجلد `platforms/fleet` — الفرع `claude/admiring-goodall-0mxnu4`.
- الموقع المنشور: https://tuvnajran.netlify.app — دخول مباشر بدون كلمة مرور: `https://tuvnajran.netlify.app/?login=admin` (أدوار أخرى: `?login=viewer` وغيرها).
- Netlify: Base directory `platforms/fleet`، البناء `npm run build`، النشر `dist`، الدوال `netlify/functions`. بعد كل تعديل: ابنِ، اختبر، احفظ في GitHub، وانشر على Netlify.
- في نهاية كل صفحة وكل تصدير يجب أن يظهر: **Project Manager Eng. Ahmed Zahran**.

## التقنية
React 18 + TypeScript + Vite + Tailwind 3 + مكوّنات بأسلوب shadcn (Radix Dialog) + Recharts + Leaflet + `@e965/xlsx` (SheetJS) + Supabase (قاعدة PostgreSQL وAuth وStorage) + Netlify Functions (والمجدولة منها). الواجهة عربية RTL مع تبديل للإنجليزية (الدالة `tr('عربي','English')`). الألوان: Navy `#142B45`، Blue `#245B78`، Teal `#159A92`، Success `#18A76B`، Warning `#F59E0B`، Danger `#E5484D`، الخلفية `#F4F7FB`.

## الهيكل
- `src/lib/*` منطق الأعمال النقي المشترك بين المتصفح والدوال: `tuv.ts` (تحليل النص وعدّاد الأيام والألوان)، `readiness.ts` (محرك الجاهزية والـ Safety Hold والـ KPIs)، `importer.ts` (معالج الاستيراد)، `alerts.ts`، `whatsapp.ts`، `reports.ts` (18 تقريراً)، `filters.ts`، `permissions.ts`، `dates.ts` (توقيت Asia/Riyadh).
- `src/data/*` الأنواع (`types.ts`) والمحوّلان: `supabaseAdapter` (قاعدة مشتركة) و`localAdapter` (IndexedDB عند غياب Supabase). `seed.generated.json` مولَّد من `data/TUV AUSTRIA.xlsx`.
- `src/store/*` حالة التطبيق (`AppProvider`) والفلاتر المشتركة (`FilterContext`) للتصفية المتقاطعة.
- `src/pages/*` صفحة لكل عنصر في القائمة، و`src/components/*` المكوّنات المشتركة.
- `netlify/functions/*` ‏`whatsapp-webhook`, `whatsapp-send`, `reminders-scheduled`, `retry-scheduled`, `notifications-retry`, `send-test-email`, `sharepoint-*`, `auth-login`, `auth-forgot`, `auth-reset`, `health`. و`netlify/lib/*` المنطق الخاص بها.
- `supabase/migrations/0001..0003` و`supabase/seed.sql` (مولَّد بـ `npm run seed:build`).
- `tests/*` (112 اختباراً بينها PostgreSQL حقيقي عبر PGlite)، و`scripts/e2e.cjs` و`scripts/responsive-check.cjs`.

## الوظائف الموجودة
القائمة الجانبية (الترتيب الحالي): لوحة الإدارة التنفيذية ← **مركز استيراد Excel** ← جميع المعدات ← إضافة معدة ← مواقع المعدات ← السائقون ← المشغلون ← شهادات TUV ← الفحص الدوري ← الصيانة ← الجاهزة ← المتوقفة ← تحتاج فحصاً ← الشهادات المنتهية ← التوزيع على المواقع ← الحالة اليومية ← تحديثات WhatsApp ← SharePoint ← التنبيهات ← التقارير ← سجل العمليات ← المستخدمون والصلاحيات ← الإعدادات. وصفحات: ملف المعدة 360° و«معداتي» للسائق.
البيانات الأولية: 17 معدة من ملف TUV AUSTRIA (NP نص يحتفظ بالأصفار، SL# غير فريد، 14 شهادة مستقبلية، 1 منتهية، 2 غير مكتملة).

## قواعد لا تُكسر
1. **NP#** هو المعرّف (نص) وليس SL#. احتفظ بالنص الأصلي ومصدر الصف وتاريخ الاستيراد لكل صف. لا تحذف سجلات قديمة تلقائياً.
2. خمسة مؤشرات منفصلة دائماً: حالة انتهاء TUV، التحقق من الشهادة (الافتراضي «لم يتم التحقق مستقلاً»)، الفحص، الصيانة، الجاهزية التشغيلية. تاريخ TUV المستقبلي لا يجعل المعدة «جاهزة».
3. لا أرقام ثابتة ولا بيانات أو مواقع مخترعة. الأيام المتبقية تُحسب ديناميكياً بتوقيت الرياض. الموقع القديم يُعرض «قديم» وليس مباشراً.
4. ملاحظة سلامة حرجة مفتوحة = Safety Hold تمنع تحويل المعدة لحالة جاهزة. TUV منتهٍ يتطلب مراجعة موثقة بسبب، ولا يعتمد على رد السائق وحده.
5. الموقع يُجمع بموافقة صريحة مسبقة من السائق (غرض، مدة احتفاظ، من يطلع) ويمكن سحبها. لا تتبع خفياً. WhatsApp يعطي موقعاً منفرداً لا Live.
6. لا تدّعِ نجاح إرسال بريد/واتساب أو مزامنة قبل رد المزود الفعلي. لا ربط مع TÜV AUSTRIA.
7. الأسرار (WhatsApp/Microsoft/البريد/Supabase service role) في متغيرات خادم Netlify فقط وليس في `VITE_*` ولا في الكود أو المستودع. لا تكتب أي كلمة مرور نصاً في الكود.
8. أي تغيير في الجداول يكون بملف migration جديد (لا تعدّل القديمة) مع سياسات RLS واختبارها.
9. الوضع الحالي بدون Supabase («وضع محلي»: البيانات داخل كل متصفح)؛ حافظ على عمل التطبيق في الوضعين.

## طريقة العمل المطلوبة
اقرأ الملفات المعنية، عدّل أقل ما يلزم، أضف/حدّث الاختبارات، ثم شغّل: `npm run typecheck && npm test && npm run build` و`npm run test:e2e` و`npm run test:responsive`. اعرض 320/390/768/1440 بكسل. اكتب رسالة commit واضحة، وادفع للفرع، وانشر على Netlify. لخّص ما تغيّر وما لم تستطع اختباره بصدق.

## طلب التعديل
(اكتب هنا ما تريد تعديله)
