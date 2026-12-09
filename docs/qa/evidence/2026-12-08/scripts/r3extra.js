const L = require('./lib');
(async () => {
  const b = await L.chromium.launch();
  // QA-SMK-01
  { const c = await b.newContext(); const p = await c.newPage();
    const r = await p.request.get(L.BASE + '/api/health'); const t = await r.text();
    const tr = await p.request.get(L.BASE + '/api/tryon/health');
    L.record('QA-SMK-01', r.status() === 200 && /"status":"ok"/.test(t) && (r.headers()['cache-control'] || '').includes('no-store') ? 'Pass' : 'Fail', `GET /api/health → ${r.status()} ${t}, cache-control: ${r.headers()['cache-control']}; /api/tryon/health → ${tr.status()} ${(await tr.text()).slice(0, 80)}`);
    await c.close(); }
  // QA-ACC-06 / DEF-09: same answer for an existing verified email as for a new one
  { const u = await L.newUser(b, 'acc6');
    const c = await b.newContext(); const p = await c.newPage(); await p.goto(L.BASE + '/signup');
    const fresh = `qa.acc6new.${Date.now()}@example.test`;
    const ask = (email) => L.api(p, 'POST', '/api/auth/signup', { name: 'QA', email, password: 'QaPass!234', confirmPassword: 'QaPass!234' });
    const a = await ask(u.email), n = await ask(fresh);
    const strip = (s) => s.replace(/"email":"[^"]*"/, '"email":"…"');
    const same = a.status === n.status && strip(a.body) === strip(n.body);
    await p.goto(L.BASE + '/signup'); await p.fill('#name', 'QA'); await p.fill('#email', u.email); await p.fill('#password', 'QaPass!234'); await p.fill('#confirmPassword', 'QaPass!234');
    await p.click('button:has-text("Create account")'); await p.waitForTimeout(1500);
    const shown = ((await p.innerText('body')).match(/Check your email[^\n]*/) || [''])[0];
    await p.screenshot({ path: `${L.EV}/QA-ACC-06-existing.png`, fullPage: true });
    L.record('QA-ACC-06', same ? 'Pass' : 'Fail', `existing verified email → ${a.status} ${strip(a.body)}; new email → ${n.status} ${strip(n.body)}; identical: ${same}; page for the existing email shows: "${shown}". DEF-09 re-test.`);
    await u.ctx.close(); await c.close(); }
  // QA-PRF-01 / QA-PRF-03 / DEF-15: the form on /profile
  { const u = await L.newUser(b, 'prf'); const p = u.page;
    await p.goto(L.BASE + '/shop'); await p.waitForTimeout(1500);
    const first = await p.$('a[href^="/shop/"]'); await first.click(); await p.waitForTimeout(2500);
    const link = await p.$('a:has-text("Add your measurements")'); const href = link ? await link.getAttribute('href') : null;
    if (link) { await link.click(); await p.waitForTimeout(2500); } else { await p.goto(L.BASE + '/profile'); await p.waitForTimeout(2500); }
    const at = p.url(); const formThere = await p.$('#measurements');
    await p.click('button:text-is("cm")').catch(() => {});
    const fill = async (lab, v) => { await p.fill(`input[aria-label^="${lab}"]`, String(v)); };
    await fill('Chest', 70); await fill('Waist', 100); await fill('Hips', 98); await p.waitForTimeout(500);
    const warn = ((await p.innerText('#measurements')).match(/Your chest is much smaller[^\n]*/) || [''])[0];
    await p.screenshot({ path: `${L.EV}/QA-PRF-03-warning.png` });
    L.record('QA-PRF-03', warn ? 'Pass' : 'Fail', `chest 70 / waist 100 / hips 98 cm → warning: "${warn}" (saving still allowed)`);
    await fill('Chest', 100); await fill('Waist', 85); await fill('Hips', 98);
    await p.click('button:has-text("Save measurements")'); await p.waitForTimeout(1500);
    const saved = (await p.innerText('#measurements')).includes('Saved');
    const all = L.db(); const user = Object.values(all).find(r => r && r.email === u.email); const rec = user ? JSON.stringify(all[`BodyProfile::${user.id}`] || null) : 'unknown';
    await p.reload(); await p.waitForTimeout(2000); const kept = await p.inputValue('input[aria-label^="Chest"]');
    await p.screenshot({ path: `${L.EV}/QA-PRF-01-form.png`, fullPage: true });
    L.record('QA-PRF-01', formThere && saved && /"chestCm":100/.test(rec) ? 'Pass' : 'Fail', `"Add your measurements" link on a product page: ${href} → ${at.replace(L.BASE, '')}; form shown: ${!!formThere}; saved 100/85/98 cm in the form → "Saved": ${saved}; BodyProfile: ${rec}; after reload the chest field shows ${kept}. DEF-15 re-test.`);
    await u.ctx.close(); }
  // QA-CRT-02 with the new Checkout link; QA-SMK-02 and 03
  { const c = await b.newContext(); const p = await c.newPage();
    await p.goto(L.BASE + '/shop'); await p.waitForTimeout(1500);
    const ids = (await p.$$eval('a[href^="/shop/"]', as => [...new Set(as.map(a => a.getAttribute('href')))])).filter(h => !h.includes('try-on')).slice(0, 2);
    for (const h of ids) {
      await p.goto(L.BASE + h, { waitUntil: 'networkidle' });
      const sz = await p.$$('button:text-matches("^(XXS|XS|S|M|L|XL|XXL|\\\\d+)$")'); if (sz.length) await sz[0].click();
      await p.click('button:has-text("Add to bag")'); await p.waitForTimeout(800);
    }
    await p.goto(L.BASE + '/cart', { waitUntil: 'networkidle' });
    const sub = async () => (((await p.innerText('body')).match(/Subtotal[^\n]*\n?[^\n]*/) || [''])[0]).replace(/\s+/g, ' ');
    const sub1 = await sub();
    const co = await p.$$eval('a', as => as.filter(a => /Checkout/.test(a.textContent)).map(a => ({ text: a.textContent.trim(), href: a.href, target: a.target, rel: a.rel })));
    await p.reload({ waitUntil: 'networkidle' }); const sub2 = await sub();
    await p.screenshot({ path: `${L.EV}/QA-CRT-02.png`, fullPage: true });
    const ok = co.length >= 1 && co.every(x => /^https:\/\//.test(x.href) && x.target === '_blank' && /noopener/.test(x.rel)) && sub1 === sub2 && sub1 !== '';
    L.record('QA-CRT-02', ok ? 'Pass' : 'Fail', `2 products in the bag (${ids.join(', ')}): ${sub1}; after refresh: ${sub2}. Checkout (new in dev PR #57): ${JSON.stringify(co)}. It opens the selling shop in a new tab; this app charges nothing.`);
    const errs = []; const q = await c.newPage(); q.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await q.goto(L.BASE + '/', { waitUntil: 'networkidle' }); await q.screenshot({ path: `${L.EV}/QA-SMK-02.png`, fullPage: true }); const len = (await q.innerText('body')).length;
    L.record('QA-SMK-02', len > 200 && !errs.length ? 'Pass' : 'Fail', `landing page rendered (${len} characters of text); console errors: ${errs.length}${errs.length ? ': ' + errs.join(' | ') : ''}`);
    const links = [...new Set(await q.$$eval('a[href^="/"]', as => as.map(a => a.getAttribute('href'))))]; const res = [];
    for (const l of links) { const r = await q.request.get(L.BASE + l, { maxRedirects: 0 }); res.push(`${l} ${r.status()}`); }
    const ph = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); const m = await ph.newPage(); await m.goto(L.BASE + '/', { waitUntil: 'networkidle' });
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); await m.screenshot({ path: `${L.EV}/QA-SMK-03-phone.png`, fullPage: true });
    L.record('QA-SMK-03', res.every(s => / (200|307)$/.test(s)) && overflow <= 0 ? 'Pass' : 'Fail', `links on the landing page: ${res.join(', ')}; phone width 390 px: horizontal overflow ${overflow}px`);
    await c.close(); await ph.close(); }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
