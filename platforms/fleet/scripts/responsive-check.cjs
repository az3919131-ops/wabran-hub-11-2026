// Responsive check: every route at 1440 / 768 / 390 / 320 — no horizontal page scroll, content visible, menu reachable on small screens.
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const SIZES = [[1440, 900], [768, 1024], [390, 844], [320, 640]];
const ROUTES = ['/', '/equipment', '/equipment/new', '/locations', '/drivers', '/tuv', '/inspections', '/maintenance', '/assignments', '/daily', '/whatsapp', '/import', '/sharepoint', '/alerts', '/reports', '/audit', '/users', '/settings'];
(async () => {
  const browser = await chromium.launch();
  let bad = 0;
  for (const [w, h] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
    // the hub single-sign-on gate is exercised on the deployed site; local runs use the built-in local login
  await ctx.route('**/wabran-nav.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
    await page.goto(BASE + '/?login=admin', { waitUntil: 'networkidle' });
    await page.waitForSelector('h1');
    const problems = [];
    for (const r of ROUTES) {
      await page.goto(BASE + r, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const de = document.documentElement;
        const offenders = [...document.querySelectorAll('main *')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > de.clientWidth + 1 && !e.closest('.overflow-x-auto') && !e.closest('.leaflet-container') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 3).map((e) => e.tagName + '.' + String(e.className).slice(0, 40));
        return { overflow: de.scrollWidth - de.clientWidth, offenders, h1: !!document.querySelector('h1') };
      });
      if (m.overflow > 1 || !m.h1) problems.push(`${r}: overflow ${m.overflow}px ${m.offenders.join(',')}${m.h1 ? '' : ' (no h1)'}`);
    }
    if (w < 1024) {
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'menu' }).click();
      const vis = await page.locator('nav[aria-label=main] a:visible').first().isVisible();
      if (!vis) problems.push('mobile menu not reachable');
    }
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.screenshot({ path: `screenshots/resp-${w}.png` });
    console.log(`${w}px: ${problems.length ? 'ISSUES\n  ' + problems.join('\n  ') : 'OK (' + ROUTES.length + ' routes, no horizontal page scroll)'}`);
    bad += problems.length;
    await ctx.close();
  }
  await browser.close();
  process.exitCode = bad ? 1 : 0;
})();
