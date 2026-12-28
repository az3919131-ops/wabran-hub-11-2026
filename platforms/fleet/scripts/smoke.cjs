// Drives the built app in Chromium: logs in (local mode), visits every route, records console errors + screenshots.
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const { signInAs } = require('./hub-session.cjs');
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
  await signInAs(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|fonts\.g|Failed to load resource|ERR_/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 300)));
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Executive Fleet Dashboard', { timeout: 15000 });
  const routes = ['/', '/equipment', '/equipment/new', '/locations', '/drivers', '/operators', '/tuv', '/inspections', '/maintenance', '/ready', '/stopped', '/needs-inspection', '/expired', '/assignments', '/daily', '/whatsapp', '/import', '/sharepoint', '/alerts', '/reports', '/audit', '/users', '/settings'];
  const out = [];
  for (const r of routes) {
    await page.goto(BASE + r, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const h1 = (await page.locator('h1').first().textContent().catch(() => null)) || '(no h1)';
    const body = await page.locator('main').innerText().catch(() => '');
    out.push(`${r.padEnd(20)} ${h1.trim().slice(0, 60)} | ${body.length} chars`);
    if (process.env.SHOT) await page.screenshot({ path: `screenshots/${r === '/' ? 'dashboard' : r.slice(1).replace(/\//g, '-')}.png`, fullPage: false });
  }
  console.log(out.join('\n'));
  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})();
