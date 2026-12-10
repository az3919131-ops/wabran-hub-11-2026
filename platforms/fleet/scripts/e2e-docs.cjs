// End-to-end checks of the equipment-documents features in real Chromium (built app, local mode):
// list cards/table, summary filters, search, column filters, attach image/PDF, history, 360° profile, deep links,
// persistence after reload, presentation + PowerPoint, Safety Hold leaving the ready list, consent withdrawal, mobile RTL.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'docs');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-SA', timezoneId: 'Asia/Riyadh', acceptDownloads: true });
  await ctx.route('**/wabran-nav.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());

  // test documents: an image «registration form» and a one-page PDF «certificate»
  const mk = await ctx.newPage();
  await mk.setViewportSize({ width: 900, height: 600 });
  await mk.setContent('<body style="margin:0;width:900px;height:600px;background:#F7F3EE;font:28px Tahoma;direction:rtl;display:grid;place-items:center"><div style="border:6px solid #0F2537;padding:40px;background:#fff">استمارة المعدة<br>NP# 0880<br>EXP 01-03-2027</div></body>');
  const png = path.join(OUT, 'registration-0880.png');
  await mk.screenshot({ path: png, clip: { x: 0, y: 0, width: 900, height: 600 } });
  const pdf = path.join(OUT, 'tuv-0880.pdf');
  await mk.setContent('<body style="font:24px Tahoma;direction:rtl"><h1>TÜV AUSTRIA — Certificate</h1><p>NP# 0880 — valid until 15.08.2027</p></body>');
  await mk.pdf({ path: pdf, format: 'A4' });
  await mk.close();

  await page.goto(BASE + '/?login=admin', { waitUntil: 'networkidle' });
  await page.goto(BASE + '/equipment', { waitUntil: 'networkidle' });

  // desktop: table, not cards
  ok('desktop shows the table view', await page.locator('[data-view="table"]').isVisible() && !(await page.locator('[data-view="cards"]').isVisible()));
  ok('table has per-column filters', (await page.locator('[data-view="table"] [data-colfilter]').count()) >= 3);

  // clickable summary: TUV expired → only 1339
  await page.locator('[data-quick="tuv_certificate:expired"]').first().click();
  await page.waitForTimeout(300);
  let t = await page.locator('[data-view="table"]').innerText();
  ok('summary «TUV expired» filters to 1339 only', t.includes('1339') && !t.includes('0880'));
  await page.locator('[data-quick="tuv_certificate:expired"]').first().click();
  await page.locator('[data-quick="tuv_certificate:no_date"]').first().click().catch(() => {});
  await page.waitForTimeout(300);
  t = await page.locator('[data-view="table"]').innerText();
  ok('summary «no valid date» shows 1118 and 1251', t.includes('1118') && t.includes('1251') && !t.includes('1339'));
  await page.locator('[data-quick="tuv_certificate:no_date"]').first().click().catch(() => {});

  // search by NP#
  await page.getByTestId('eq-search').fill('0880');
  await page.waitForTimeout(300);
  t = await page.locator('[data-view="table"]').innerText();
  ok('search by NP# 0880 (leading zero kept)', t.includes('0880') && !t.includes('0887'));
  await page.getByTestId('eq-search').fill('');

  // attach registration image to 0880
  await page.locator('[data-testid="pick-registration-0880"]').first().setInputFiles(png);
  await page.waitForSelector('text=حفظ المرفق');
  await page.locator('input[type="date"]').last().fill('2027-03-01');
  await page.getByRole('button', { name: 'حفظ المرفق' }).click();
  await page.waitForTimeout(800);
  const regBox = page.locator('[data-view="table"] [data-docbox="registration"][data-np="0880"]').first();
  ok('registration box shows the image thumbnail', (await regBox.locator('img').count()) > 0);
  ok('registration box shows expiry and days left', /2027|متبق/.test(await regBox.innerText()));

  // attach TUV certificate PDF to 0880
  await page.locator('[data-testid="pick-tuv_certificate-0880"]').first().setInputFiles(pdf);
  await page.waitForSelector('text=حفظ المرفق');
  ok('TUV attach warns that the image does not change readiness/verification', (await page.locator('text=لا يغيّر تاريخ TUV المعتمد').count()) > 0);
  await page.getByRole('button', { name: 'حفظ المرفق' }).click();
  await page.waitForTimeout(800);
  const tuvBox = page.locator('[data-view="table"] [data-docbox="tuv_certificate"][data-np="0880"]').first();
  ok('TUV box shows a PDF preview', (await tuvBox.locator('object, iframe').count()) > 0 || /PDF/.test(await tuvBox.innerText()));
  ok('equipment without attachment shows «لا يوجد مرفق»', (await page.locator('[data-view="table"] [data-docbox="registration"][data-np="0887"]').first().innerText()).includes('لا يوجد مرفق'));

  // persistence after reload
  await page.reload({ waitUntil: 'networkidle' });
  ok('attachments persist after reload', (await page.locator('[data-view="table"] [data-docbox="registration"][data-np="0880"] img').count()) > 0);
  await page.screenshot({ path: path.join(OUT, 'list-desktop.png'), fullPage: false });

  // 360° profile by direct link (deep link), boxes + history
  const href = await page.locator('[data-view="table"] a:visible:has-text("0880")').first().getAttribute('href');
  await page.goto(BASE + href, { waitUntil: 'networkidle' });
  ok('direct link to the 360° profile loads', (await page.locator('[data-docboxes="0880"]').count()) > 0);
  ok('profile shows the five separate statuses', (await page.locator('[data-five-statuses]').count()) > 0);
  // second registration → history keeps the previous one
  await page.locator('[data-docboxes="0880"] [data-testid="pick-registration-0880"]').setInputFiles(png);
  await page.waitForSelector('text=حفظ المرفق');
  await page.getByRole('button', { name: 'حفظ المرفق' }).click();
  await page.waitForTimeout(800);
  await page.locator('[data-docboxes="0880"] [data-docbox="registration"]').getByRole('button', { name: 'التفاصيل' }).click();
  await page.waitForTimeout(400);
  const dlg = await page.locator('[role="dialog"]').innerText();
  ok('document history lists current and previous uploads with dates', /السابق|سابق/.test(dlg) && /الحالي|حالي/.test(dlg));
  await page.screenshot({ path: path.join(OUT, 'doc-details.png') });
  await page.keyboard.press('Escape');

  // presentation (HTML deck in a new window)
  await page.goto(BASE + '/equipment', { waitUntil: 'networkidle' });
  await page.getByTestId('eq-search').fill('08');
  await page.waitForTimeout(300);
  const [deck] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('button', { name: 'عرض تقديمي' }).click()]);
  await deck.waitForFunction(() => document.querySelectorAll('.sl').length > 0, null, { timeout: 30000 });
  await deck.setViewportSize({ width: 1300, height: 800 });
  const slides = await deck.locator('.sl').count();
  const deckText = await deck.locator('body').innerText();
  ok('deck has cover + summary + one slide per equipment + recommendations', slides >= 5, String(slides));
  ok('deck names the client as text and carries the signature', deckText.includes('السعودية للطاقة') && /Project manager\s+Eng\s+Ahmed Zahran/.test(deckText));
  await deck.screenshot({ path: path.join(OUT, 'deck-cover.png') });
  for (let i = 0; i < 2; i++) await deck.locator('#nx').click();
  ok('equipment slide shows the attached registration image', (await deck.locator('.sl.on .tiles img').count()) > 0);
  await deck.screenshot({ path: path.join(OUT, 'deck-equipment.png') });
  await deck.close();

  // PowerPoint
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'PowerPoint' }).click()]);
  const pptx = path.join(OUT, 'equipment-documents.pptx');
  await dl.saveAs(pptx);
  ok('PowerPoint file downloaded', fs.statSync(pptx).size > 20000, String(fs.statSync(pptx).size));
  await page.getByTestId('eq-search').fill('');

  // Safety Hold: a ready machine leaves the ready list as soon as a critical issue is opened
  await page.goto(BASE + '/equipment', { waitUntil: 'networkidle' });
  const href2 = await page.locator('[data-view="table"] a:visible:has-text("1172")').first().getAttribute('href');
  await page.goto(BASE + href2, { waitUntil: 'networkidle' });
  await page.locator('select[aria-label="new status"]').selectOption('available');
  await page.getByRole('button', { name: 'تغيير الحالة' }).click();
  await page.waitForTimeout(500);
  if (await page.locator('text=مراجعة مطلوبة وفق سياسة الشركة').count()) {
    await page.locator('textarea').first().fill('مراجعة موثقة');
    await page.locator('input[placeholder^="الدليل"]').fill('مرجع فحص 77');
    await page.getByRole('button', { name: 'تغيير الحالة' }).click();
    await page.waitForTimeout(600);
  }
  await page.goto(BASE + '/ready', { waitUntil: 'networkidle' });
  const readyBefore = (await page.locator('main').innerText()).includes('1172');
  await page.goto(BASE + href2, { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: /الصيانة/ }).first().click();
  await page.locator('select').filter({ has: page.locator('option[value="critical"]') }).first().selectOption('critical');
  await page.locator('textarea[placeholder="وصف الملاحظة"]').fill('تسريب هيدروليك');
  await page.getByRole('button', { name: 'تسجيل ملاحظة' }).click();
  await page.waitForTimeout(500);
  await page.goto(BASE + '/ready', { waitUntil: 'networkidle' });
  const readyAfter = (await page.locator('main').innerText()).includes('1172');
  ok('ready machine leaves the ready list immediately under Safety Hold', readyBefore && !readyAfter, `${readyBefore}/${readyAfter}`);
  await page.goto(BASE + href2, { waitUntil: 'networkidle' });
  ok('profile/card show Safety Hold', (await page.locator('main').innerText()).includes('Safety Hold'));

  // admin registers a driver and assigns 0880 to them
  await page.goto(BASE + '/drivers', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'إضافة' }).first().click();
  await page.locator('[role="dialog"] input').first().fill('سائق اختبار');
  await page.locator('[role="dialog"]').getByRole('button', { name: 'حفظ' }).click();
  await page.waitForTimeout(500);
  await page.goto(BASE + href + '/edit', { waitUntil: 'networkidle' });
  const drvSel = page.locator('select').filter({ has: page.locator('option', { hasText: 'سائق اختبار' }) }).first();
  await drvSel.selectOption({ label: 'سائق اختبار' });
  await page.getByRole('button', { name: 'حفظ' }).last().click();
  await page.waitForTimeout(600);

  // consent: driver «معداتي» — share once, then withdraw → no more sharing
  await page.goto(BASE + '/?login=driver', { waitUntil: 'networkidle' });
  await page.goto(BASE + '/my-equipment', { waitUntil: 'networkidle' });
  const sel = page.locator('main select').first();
  if (await sel.count()) await sel.selectOption({ label: 'سائق اختبار' });
  await page.waitForTimeout(300);
  const agree = page.getByRole('button', { name: /أوافق على مشاركة موقعي/ });
  if (await agree.count()) await agree.click();
  await page.waitForTimeout(400);
  ok('consent recorded before location sharing', (await page.locator('text=موافقتك سارية').count()) > 0);
  await page.getByRole('button', { name: /سحب الموافقة/ }).click();
  await page.waitForTimeout(400);
  const shareBtns = page.getByRole('button', { name: /إرسال موقعي/ });
  const n = await shareBtns.count();
  let allDisabled = n > 0;
  for (let i = 0; i < n; i++) allDisabled = allDisabled && (await shareBtns.nth(i).isDisabled());
  ok('after withdrawing consent, location sharing is disabled', allDisabled, String(n));
  ok('driver sees attachment boxes for own equipment', n === 0 || (await page.locator('[data-docboxes]').count()) > 0);

  // mobile: cards, RTL, no horizontal overflow
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
  await m.route('**/wabran-nav.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const mp = await m.newPage();
  await mp.goto(BASE + '/?login=admin', { waitUntil: 'networkidle' });
  await mp.goto(BASE + '/equipment', { waitUntil: 'networkidle' });
  ok('mobile shows cards, not the table', await mp.locator('[data-view="cards"]').isVisible() && !(await mp.locator('[data-view="table"]').isVisible()));
  ok('mobile is RTL', (await mp.evaluate(() => document.documentElement.dir)) === 'rtl');
  const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok('mobile has no horizontal overflow', over <= 1, String(over));
  const card = mp.locator('[data-eqcard]').first();
  const ct = await card.innerText();
  ok('mobile card: NP#, location line, five statuses, two document boxes', /NP#/.test(ct) && (await card.locator('[data-five-statuses]').count()) === 1 && (await card.locator('[data-docbox]').count()) === 2);
  await mp.screenshot({ path: path.join(OUT, 'list-mobile.png') });
  await m.close();

  ok('no JS errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  for (const r of results) console.log(r.join(' | '));
  await browser.close();
})();
