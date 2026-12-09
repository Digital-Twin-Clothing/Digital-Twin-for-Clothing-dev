const L = require('./lib');
(async () => {
  const b = await L.chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  const t = Date.now(); const e1 = `qa.tester1.${t}@example.test`, pw = 'QaPass!234';
  // ACC-01
  await L.signupUI(p, 'QA Tester 1', e1, pw);
  await p.screenshot({ path: `${L.EV}/QA-ACC-01.png`, fullPage: true });
  const body1 = await p.innerText('body'); const link = L.lastLinkFor(e1);
  L.record('QA-ACC-01', /Check your email/i.test(body1) && link ? 'Pass' : 'Fail', `Page: ${/Check your email/i.test(body1) ? '"Check your email" shown' : body1.slice(0,120)}; link printed in terminal: ${!!link}`);
  // ACC-02 server-side (browser 'required'/type=email block the UI first)
  await p.goto(L.BASE + '/');
  const r2a = await L.api(p, 'POST', '/api/auth/signup', { name: '', email: `x${t}@example.test`, password: 'abcdefgh' });
  const r2b = await L.api(p, 'POST', '/api/auth/signup', { name: 'x', email: 'abc@', password: 'abcdefgh' });
  await L.signupUI(p, 'QA', `qa.mm.${t}@example.test`, 'Abcdefgh1', 'Abcdefgh2');
  const mm = await p.innerText('body'); await p.screenshot({ path: `${L.EV}/QA-ACC-02-mismatch.png` });
  const ui2 = await (async () => { await p.goto(L.BASE + '/signup'); await p.fill('#email','abc@'); return p.$eval('#email', e => e.validity.valid); })();
  const noAcct = !JSON.stringify(L.db()).includes(`x${t}@`) && !JSON.stringify(L.db()).includes(`qa.mm.${t}`);
  L.record('QA-ACC-02', r2a.status===400 && /Missing/.test(r2a.body) && r2b.status===400 && /Invalid email/.test(r2b.body) && /Passwords do not match/.test(mm) && noAcct ? 'Pass':'Fail',
    `empty name → ${r2a.status} ${r2a.body}; "abc@" → ${r2b.status} ${r2b.body}; browser also flags "abc@" invalid: ${!ui2}; mismatch → "Passwords do not match" shown: ${/Passwords do not match/.test(mm)}; no account created: ${noAcct}`);
  // ACC-03
  await p.goto(L.BASE + '/');
  const r3a = await L.api(p, 'POST', '/api/auth/signup', { name: 'Seven', email: `qa.p7.${t}@example.test`, password: '1234567' });
  const r3b = await L.api(p, 'POST', '/api/auth/signup', { name: 'Eight', email: `qa.p8.${t}@example.test`, password: '12345678' });
  L.record('QA-ACC-03', r3a.status===400 && r3b.status===201 && L.lastLinkFor(`qa.p8.${t}@example.test`) && !L.lastLinkFor(`qa.p7.${t}@example.test`) ? 'Pass':'Fail', `7 chars → ${r3a.status} ${r3a.body}; 8 chars → ${r3b.status}, link printed: ${!!L.lastLinkFor(`qa.p8.${t}@example.test`)}. (Browser minLength=8 also blocks 7 in the form.)`);
  // ACC-07 before verifying
  await L.loginUI(p, e1, pw); const b7 = await p.innerText('body'); await p.screenshot({ path: `${L.EV}/QA-ACC-07.png` });
  await p.goto(L.BASE + '/dashboard'); const u7 = p.url();
  L.record('QA-ACC-07', /verif/i.test(b7) && u7.includes('/login') ? 'Pass':'Fail', `Message: "${(b7.match(/[^\n]*verif[^\n]*/i)||['(none)'])[0].trim()}"; /dashboard then goes to ${u7.replace(L.BASE,'')}`);
  // ACC-04
  await p.goto(link); const u4a = p.url(); const b4a = await p.innerText('body'); await p.screenshot({ path: `${L.EV}/QA-ACC-04-first.png` });
  await p.goto(link); const u4b = p.url(); const b4b = await p.innerText('body'); await p.screenshot({ path: `${L.EV}/QA-ACC-04-second.png` });
  L.record('QA-ACC-04', u4a.includes('verified=1') && /Email verified/.test(b4a) && u4b.includes('verify_error=1') ? 'Pass':'Fail', `1st open → ${u4a.replace(L.BASE,'')} "${(b4a.match(/Email verified[^\n]*/)||[''])[0]}"; 2nd open → ${u4b.replace(L.BASE,'')} "${(b4b.match(/[^\n]*(invalid|expired|could not|couldn)[^\n]*/i)||['?'])[0].trim()}"`);
  // ACC-05
  const pend = `qa.pend.${t}@example.test`; await L.api(p, 'POST', '/api/auth/signup', { name: 'Pend', email: pend, password: pw });
  const pl = L.lastLinkFor(pend); const tampered = pl.slice(0, -1) + (pl.endsWith('a') ? 'b' : 'a');
  await p.goto(L.BASE + '/api/auth/verify?token=abc'); const u5a = p.url();
  await p.goto(tampered); const u5b = p.url();
  const stillUnverified = JSON.stringify(L.db()).length > 0; // checked via login below
  await L.loginUI(p, pend, pw); const b5 = await p.innerText('body');
  L.record('QA-ACC-05', u5a.includes('verify_error=1') && u5b.includes('verify_error=1') && /verif/i.test(b5) ? 'Pass':'Fail', `token=abc → ${u5a.replace(L.BASE,'')}; tampered link → ${u5b.replace(L.BASE,'')}; account still unverified (sign-in still asks to verify): ${/verif/i.test(b5)}`);
  // ACC-06
  await p.goto(L.BASE + '/');
  const r6a = await L.api(p, 'POST', '/api/auth/signup', { name: 'Again', email: e1, password: pw });
  const before = (require('fs').readFileSync(L.S + '/qa-evidence-r3/web-server.log','utf8').match(new RegExp(`Verification link for ${pend.replace(/[.+]/g,m=>'\\'+m)}`,'g'))||[]).length;
  const r6b = await L.api(p, 'POST', '/api/auth/signup', { name: 'Pend', email: pend, password: pw });
  const after = (require('fs').readFileSync(L.S + '/qa-evidence-r3/web-server.log','utf8').match(new RegExp(`Verification link for ${pend.replace(/[.+]/g,m=>'\\'+m)}`,'g'))||[]).length;
  const d = L.db(); const count = JSON.stringify(d).split(pend).length - 1;
  L.record('QA-ACC-06', r6a.status===400 && /already exists/.test(r6a.body) && after===before+1 ? 'Pass':'Fail', `verified email → ${r6a.status} ${r6a.body} (reveals the email is registered: see DEF-09); unverified email → ${r6b.status}, new link printed: ${after===before+1}; occurrences of that email in the database: ${count}`);
  // ACC-08
  await L.loginUI(p, e1, pw); await p.goto(L.BASE + '/dashboard'); const b8 = await p.innerText('body'); const u8 = p.url();
  await p.screenshot({ path: `${L.EV}/QA-ACC-08-dashboard.png` });
  const so = await p.$('text=/sign out|log out/i');
  let u8b = '(no sign-out button found)';
  if (so) { await so.click(); await p.waitForTimeout(2000); await p.goto(L.BASE + '/dashboard'); u8b = p.url().replace(L.BASE,''); }
  L.record('QA-ACC-08', u8.endsWith('/dashboard') && /QA Tester 1/.test(b8) && u8b.includes('/login?callbackUrl=%2Fdashboard') ? 'Pass':'Fail', `signed in → ${u8.replace(L.BASE,'')}, name shown: ${/QA Tester 1/.test(b8)}; after sign-out /dashboard → ${u8b}`);
  // ACC-09
  await L.loginUI(p, e1, 'WrongPass!1'); const m9a = (await p.innerText('body')).match(/Invalid email or password/);
  await L.loginUI(p, `nobody.${t}@example.test`, 'WrongPass!1'); const m9b = (await p.innerText('body')).match(/Invalid email or password/);
  L.record('QA-ACC-09', m9a && m9b ? 'Pass':'Fail', `wrong password → "${m9a?.[0]}"; unknown email → "${m9b?.[0]}"`);
  // ACC-10
  await L.loginUI(p, `  ${e1.toUpperCase()}  `, pw); await p.goto(L.BASE + '/dashboard'); const u10 = p.url();
  L.record('QA-ACC-10', u10.endsWith('/dashboard') ? 'Pass':'Fail', `upper case with spaces → ${u10.replace(L.BASE,'')}`);
  // SEC-07
  const raw = require('fs').readFileSync(L.S + '/run-571/.local-data/datastore.json','utf8');
  const tok = new URL(link).searchParams.get('token');
  const tokP = new URL(pl).searchParams.get('token');
  L.record('QA-SEC-07', !raw.includes(pw) && !raw.includes(tokP) && /\$2[aby]\$/.test(raw) ? 'Pass':'Fail', `plain password in database: ${raw.includes(pw)}; plain token in database: ${raw.includes(tokP)}; bcrypt hashes present: ${/\$2[aby]\$/.test(raw)}`);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
