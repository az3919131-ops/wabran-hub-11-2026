// End-to-end checks in real Chromium against the built app (local mode).
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const results = [];
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
  // the hub single-sign-on gate is exercised on the deployed site; local runs use the built-in local login
  await ctx.route('**/wabran-nav.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|fonts\.g|Failed to load resource|ERR_/.test(m.text())) errors.push(m.text()); });

  await page.goto(BASE + '/?login=admin', { waitUntil: 'networkidle' });
  await page.waitForSelector('h1:has-text("Executive Fleet Dashboard")');

  // KPI values from the 17-row seed
  const txt = await page.locator('main').innerText();
  const kpi = (label) => { const m = txt.match(new RegExp(label.replace(/[()]/g, '\\$&') + '\\s*\\n\\s*(\\d+)')); return m ? Number(m[1]) : null; };
  ok('KPI total equipment = 17', kpi('إجمالي المعدات') === 17, String(kpi('إجمالي المعدات')));
  ok('KPI TUV valid by date = 14', kpi('TUV سارية (حسب تاريخ المصدر)') === 14);
  ok('KPI TUV expired = 1', kpi('TUV منتهية') === 1);
  ok('KPI no clear TUV record = 2', kpi('دون سجل TUV واضح') === 2);
  ok('KPI ready for work = 0 (valid date alone is not readiness)', kpi('الجاهزة للعمل') === 0);

  // drill-down: click "TUV expired" → every KPI/table follows
  await page.locator('button:has-text("TUV منتهية")').first().click();
  await page.waitForTimeout(300);
  const t2 = await page.locator('main').innerText();
  ok('drill-down filters the dashboard to the expired item (1339)', /1339/.test(t2) && /عرض 1 من 17/.test(t2));
  await page.getByRole('button', { name: /مسح الاختيار/ }).first().click();

  // equipment 360 for 0880: leading zero preserved, verification separate
  await page.goto(BASE + '/equipment', { waitUntil: 'networkidle' });
  ok('register keeps NP 0880 and 0887 with leading zeros', (await page.locator('main').innerText()).includes('0880') && (await page.locator('main').innerText()).includes('0887'));
  await page.locator('a:visible:has-text("0880")').first().click();
  await page.waitForSelector('text=EQUIPMENT 360° PROFILE');
  const prof = await page.locator('main').innerText();
  ok('360 profile shows "Not independently verified" state', /لم يتم التحقق مستقلاً/.test(prof));
  ok('360 profile marks missing optional fields as not available', /غير متوفر/.test(prof));
  await page.getByRole('tab', { name: /فحص TUV/ }).click();
  ok('TUV tab shows original source text', (await page.locator('main').innerText()).includes('TUV VALID TILL, 16-03-2027'));

  // status guard: expired TUV → manager must give a reason (policy review); blocked by nothing else
  await page.goto(BASE + '/equipment', { waitUntil: 'networkidle' });
  await page.locator('a:visible:has-text("1339")').first().click();
  await page.waitForSelector('text=EQUIPMENT 360° PROFILE');
  ok('expired equipment shows operation-block alert', /تنبيه منع التشغيل/.test(await page.locator('main').innerText()));
  await page.locator('select[aria-label="new status"]').selectOption('available');
  await page.getByRole('button', { name: 'تغيير الحالة' }).click();
  await page.waitForSelector('text=مراجعة مطلوبة وفق سياسة الشركة');
  ok('changing an expired-TUV machine to "available" demands a review reason', true);
  await page.locator('textarea').first().fill('مراجعة معتمدة رقم 123');
  await page.getByRole('button', { name: 'تغيير الحالة' }).click();
  await page.waitForTimeout(500);
  const auditBefore = await page.evaluate(() => document.body.innerText.includes('مراجعة معتمدة رقم 123'));
  ok('a reason without evidence is not enough (review stays open)', await page.locator('text=مراجعة مطلوبة وفق سياسة الشركة').count() > 0, String(auditBefore));
  await page.locator('input[placeholder^="الدليل"]').fill('شهادة TUV جديدة رقم TA-2026-1339');
  await page.getByRole('button', { name: 'تغيير الحالة' }).click();
  await page.waitForTimeout(700);
  ok('override applied only after a documented review (reason + evidence)', await page.locator('text=مراجعة مطلوبة وفق سياسة الشركة').count() === 0 && (await page.locator('main').innerText()).includes('متاحة للعمل'));

  // safety hold blocks everybody
  await page.getByRole('tab', { name: /الصيانة/ }).click();
  await page.locator('textarea[placeholder="وصف الملاحظة"]').fill('تسرب في خط الفرامل');
  await page.locator('select').filter({ hasText: 'حرج' }).first().selectOption('critical');
  await page.getByRole('button', { name: 'تسجيل ملاحظة' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('tab', { name: /نظرة عامة/ }).click();
  await page.locator('select[aria-label="new status"]').selectOption('working');
  await page.getByRole('button', { name: 'تغيير الحالة' }).click();
  await page.waitForSelector('text=التحويل ممنوع');
  ok('open critical safety issue blocks "working" (Safety Hold)', /Safety Hold/.test(await page.locator('main').innerText()));

  // duplicate NP rejected, leading zeros kept on new item
  await page.goto(BASE + '/equipment/new', { waitUntil: 'networkidle' });
  await page.locator('input[dir="ltr"]').first().fill('0880');
  await page.getByPlaceholder('').first();
  await page.locator('input').nth(2).fill('Test');
  ok('duplicate NP is flagged immediately', await page.locator('text=موجود مسبقاً').first().isVisible());

  // Excel re-import is idempotent
  await page.goto(BASE + '/import', { waitUntil: 'networkidle' });
  await page.locator('input[type=file]').setInputFiles(path.join(__dirname, '..', 'data', 'TUV AUSTRIA.xlsx'));
  await page.waitForSelector('text=2) الورقة والرؤوس والربط');
  await page.getByRole('button', { name: /3\) تحقق/ }).click();
  await page.waitForSelector('text=4) مراجعة التغييرات');
  const rv = await page.locator('main').innerText();
  ok('re-importing TUV AUSTRIA.xlsx: 17 rows, all unchanged, none added', /إجمالي: 17/.test(rv) && /دون تغيير: 17/.test(rv) && /إضافة: 0/.test(rv), rv.match(/إجمالي.*?أخطاء: \d+/s)?.[0]?.replace(/\n/g, ' '));
  ok('duplicate SL# 02 reported', /SL# مكرر: 02/.test(rv));

  // language toggle
  await page.getByRole('button', { name: 'language' }).click();
  await page.waitForTimeout(300);
  ok('English toggle switches direction to LTR', (await page.evaluate(() => document.documentElement.dir)) === 'ltr');

  // signature present on every page
  ok('footer signature present', (await page.locator('footer').first().innerText()).includes('Project manager  Eng  Ahmed Zahran'));

  console.log(results.map((r) => r.join(' | ')).join('\n'));
  console.log('JS errors:', errors.length ? errors : 'none');
  await browser.close();
})();
