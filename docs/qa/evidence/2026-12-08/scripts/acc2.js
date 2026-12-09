const L = require('./lib');
(async () => {
  const b = await L.chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  const t = Date.now(); const e1 = `qa.tester1b.${t}@example.test`, pw = 'QaPass!234';
  await L.signupUI(p, 'QA Tester 1', e1, pw); const link = L.lastLinkFor(e1); await p.goto(link);
  // ACC-08
  await L.loginUI(p, e1, pw); await p.goto(L.BASE + '/dashboard'); const b8 = await p.innerText('body'); const u8 = p.url();
  await p.screenshot({ path: `${L.EV}/QA-ACC-08-dashboard.png` });
  await p.goto(L.BASE + '/'); await p.click('button:has-text("Sign out")'); await p.waitForTimeout(2500);
  await p.goto(L.BASE + '/dashboard'); const u8b = p.url().replace(L.BASE,'');
  L.record('QA-ACC-08', u8.endsWith('/dashboard') && /QA Tester 1/.test(b8) && u8b.includes('/login?callbackUrl=%2Fdashboard') ? 'Pass':'Fail', `signed in → /dashboard, name shown: ${/QA Tester 1/.test(b8)}; "Sign out" (top navigation) then /dashboard → ${u8b}`);
  // ACC-09
  await L.loginUI(p, e1, 'WrongPass!1'); const m9a = (await p.innerText('body')).match(/Invalid email or password/);
  await p.screenshot({ path: `${L.EV}/QA-ACC-09.png` });
  await L.loginUI(p, `nobody.${t}@example.test`, 'WrongPass!1'); const m9b = (await p.innerText('body')).match(/Invalid email or password/);
  L.record('QA-ACC-09', m9a && m9b ? 'Pass':'Fail', `wrong password → "${m9a?.[0]}"; unknown email → "${m9b?.[0]}"`);
  // ACC-10
  await L.loginUI(p, `  ${e1.toUpperCase()}  `, pw); await p.goto(L.BASE + '/dashboard'); const u10 = p.url();
  L.record('QA-ACC-10', u10.endsWith('/dashboard') ? 'Pass':'Fail', `"  ${e1.toUpperCase()}  " → ${u10.replace(L.BASE,'')}`);
  // SEC-02 (signed in)
  await p.goto(L.BASE + '/login'); const s2a = p.url().replace(L.BASE,''); await p.goto(L.BASE + '/signup'); const s2b = p.url().replace(L.BASE,'');
  L.record('QA-SEC-02', s2a==='/' && s2b==='/' ? 'Pass':'Fail', `signed in: /login → ${s2a}; /signup → ${s2b}`);
  // SEC-07
  const raw = require('fs').readFileSync(L.S + '/run-571/.local-data/datastore.json','utf8');
  const tok = new URL(link).searchParams.get('token');
  const others = require('fs').readFileSync(L.S + '/qa-evidence-r3/web-server.log','utf8').match(/token=[0-9a-f]{64}/g).map(s=>s.slice(6));
  const leaked = others.filter(x => raw.includes(x)).length;
  L.record('QA-SEC-07', !raw.includes(pw) && leaked===0 && /\$2[aby]\$/.test(raw) ? 'Pass':'Fail', `plain password found in database: ${raw.includes(pw)}; plain tokens found: ${leaked} of ${others.length} printed; bcrypt hashes present: ${/\$2[aby]\$/.test(raw)}`);
  // SEC-01 (signed out)
  const c2 = await b.newContext(); const q = await c2.newPage(); const out = [];
  for (const u of ['/dashboard','/profile','/create-avatar']) { await q.goto(L.BASE+u); out.push(`${u} → ${q.url().replace(L.BASE,'')}`); }
  await q.goto(L.BASE + '/login?callbackUrl=%2Fprofile'); await q.fill('#email', e1); await q.fill('#password', pw); await q.click('button:has-text("Sign in")'); await q.waitForTimeout(3000);
  const landed = q.url().replace(L.BASE,'');
  const ok = out.every((s,i)=>s.includes('/login?callbackUrl=%2F')) && landed==='/profile';
  L.record('QA-SEC-01', ok ? 'Pass':'Fail', `${out.join('; ')}; after sign-in from /login?callbackUrl=/profile → ${landed}`);
  // SEC-03 (signed out)
  await q.goto(L.BASE + '/'); await q.click('button:has-text("Sign out")').catch(()=>{}); await q.waitForTimeout(1500);
  const r = await q.evaluate(async () => {
    const o = {};
    const go = async (k, m, path, body) => { const res = await fetch(path, { method: m, body }); o[k] = res.status; };
    await go('GET /api/avatar-photos/front','GET','/api/avatar-photos/front');
    await go('POST /api/avatar-photos','POST','/api/avatar-photos', new FormData());
    await go('DELETE /api/avatar-photos','DELETE','/api/avatar-photos');
    await go('GET /api/avatar-reconstruct','GET','/api/avatar-reconstruct');
    await go('PUT /api/measurements','PUT','/api/measurements','{}');
    await go('DELETE /api/account','DELETE','/api/account');
    return o; });
  L.record('QA-SEC-03', Object.values(r).every(s=>s===401) ? 'Pass':'Fail', Object.entries(r).map(([k,v])=>`${k} → ${v}`).join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
