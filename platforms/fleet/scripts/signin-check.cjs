// Sign-in checks in real Chromium with the real hub sign-in screen (public/wabran-nav.js); the hub API is answered here.
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const HUB = 'https://wabran-najran-hub.netlify.app';
const DASH = 'h1:has-text("Executive Fleet Dashboard")';
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const open = async ({ nav = true, legacy = false } = {}) => {
    const ctx = await browser.newContext({ locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
    const calls = [];
    await ctx.route(HUB + '/**', async (r) => {
      const q = r.request(), path = new URL(q.url()).pathname;
      const cors = { 'access-control-allow-origin': BASE, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const send = (status, body) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
      const user = { email: 'owner@test.local', name: 'Owner', role: 'admin', access: { equipment: 'edit' } };
      if (path.startsWith('/api/auth/')) calls.push({ path, body: q.postDataJSON?.() });
      if (path === '/api/auth/login') return q.postDataJSON().password === 'right-pass1' ? send(200, { token: 'good', user }) : send(401, { error: 'البريد أو كلمة المرور غير صحيحة' });
      if (path === '/api/auth/me') return q.headers().authorization === 'Bearer good' ? send(200, { user }) : send(401, { error: 'x' });
      if (path === '/api/auth/forgot') return send(200, { ok: true, message: 'أُرسل الرابط' });
      return send(503, { error: 'offline' });
    });
    if (!nav) await ctx.route('**/wabran-nav.js', (r) => r.abort());
    if (legacy) await ctx.addInitScript(() => localStorage.setItem('fleet-local-user', JSON.stringify({ id: 'local-admin', email: 'admin@local', name: 'x', role: 'admin' })));
    return { ctx, calls, page: await ctx.newPage() };
  };
  const inside = async (page) => { await page.waitForTimeout(1200); return (await page.locator(DASH).count()) > 0; };

  for (const [name, opt, path] of [
    ['/?login=admin', {}, '/?login=admin'],
    ['/users?login=admin', {}, '/users?login=admin'],
    ['a remembered passwordless admin', { legacy: true }, '/'],
    ['/?login=admin with the sign-in script blocked', { nav: false }, '/?login=admin'],
    ['a remembered admin with the sign-in script blocked', { nav: false, legacy: true }, '/'],
  ]) {
    const { ctx, page } = await open(opt);
    await page.goto(BASE + path);
    ok(`refused: ${name}`, !(await inside(page)) && (await page.locator('aside').count()) === 0);
    if (opt.nav !== false) ok('  the hub sign-in screen is shown', await page.locator('#wbnLf').isVisible());
    else ok('  no way in is offered without the hub', (await page.locator('select, input').count()) === 0);
    ok('  ?login is removed from the address', !page.url().includes('login='), page.url());
    await ctx.close();
  }

  const { ctx, page, calls } = await open();
  await page.goto(BASE + '/');
  await page.fill('#wbnE', 'owner@test.local');
  await page.fill('#wbnP', 'wrong');
  await page.click('#wbnLf button');
  await page.waitForFunction(() => document.querySelector('#wbnM').textContent.includes('غير صحيحة'));
  ok('wrong password is refused', !(await inside(page)));
  await page.click('#wbnForgot');
  await page.click('#wbnFf button');
  await page.waitForFunction(() => document.querySelector('#wbnFm').textContent.includes('أُرسل'));
  ok('forgot password asks the hub to e-mail a link', calls.some((c) => c.path === '/api/auth/forgot' && c.body.email === 'owner@test.local'));
  await page.click('#wbnBack');
  await page.fill('#wbnE', 'owner@test.local');
  await page.fill('#wbnP', 'right-pass1');
  await page.click('#wbnLf button');
  await page.waitForSelector(DASH);
  ok('right password opens the dashboard', true);
  await page.reload();
  await page.waitForSelector(DASH);
  ok('the session survives a reload', true);
  await page.getByRole('button', { name: 'sign out' }).click();
  await page.waitForSelector('#wbnLf');
  ok('signing out returns to the sign-in screen', !(await inside(page)));
  await ctx.close();
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
