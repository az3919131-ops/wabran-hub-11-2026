// Browser checks run against a local build, so the hub is replaced by a signed-in session here (Playwright only).
// The real sign-in screen is exercised in signin-check.cjs and the real hub functions in tests/hub-auth.test.ts.
const ADMIN = { email: 'admin@test.local', name: 'Test admin', role: 'admin', access: { equipment: 'edit' } };
const DRIVER = { email: 'driver@test.local', name: 'Test driver', role: 'custom', access: { equipment: 'edit' } };

/** Every page of `ctx` opened after this call is signed in to the hub as `user`; hub data calls fail, so data stays in the browser. */
async function signInAs(ctx, user = ADMIN) {
  await ctx.unroute('**/wabran-nav.js');
  const u = JSON.stringify(user);
  await ctx.route('**/wabran-nav.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.WabranAuth={user:${u},ready:Promise.resolve(${u}),headers:function(){return {}}};` }));
  await ctx.route('https://wabran-najran-hub.netlify.app/**', (r) => r.abort());
}

/** Adds the fleet profile that makes the DRIVER hub account a driver. */
const linkDriverAccount = (page) =>
  page.evaluate(
    (email) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('fleet-control-center');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const st = open.result.transaction('tables', 'readwrite').objectStore('tables');
          const g = st.get('users_profiles');
          g.onsuccess = () => {
            const p = st.put([...(g.result ?? []), { id: 'e2e-driver', full_name: 'Test driver', email, role: 'driver', active: true, driver_id: null }], 'users_profiles');
            p.onsuccess = () => (open.result.close(), resolve());
            p.onerror = () => reject(p.error);
          };
        };
      }),
    DRIVER.email,
  );
module.exports = { signInAs, linkDriverAccount, ADMIN, DRIVER };
