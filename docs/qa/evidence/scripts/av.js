const L = require('./lib'); const D = L.S + '/qa-testdata';
const fs = require('fs');
(async () => {
  const b = await L.chromium.launch(); const u = await L.newUser(b,'av'); const p = u.page;
  const submit = () => p.$eval('button:has-text("Create my avatar")', e => e.disabled);
  const files = { front: `${D}/front.jpg`, back: `${D}/back.png`, 'left side': `${D}/left.webp`, 'right side': `${D}/right.jpg` };
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  // AV-07: progressive
  const prog = []; prog.push(`0 photos, no height: ${await submit() ? 'disabled' : 'ENABLED'}`);
  let n = 0;
  for (const [k, f] of Object.entries(files)) { await p.setInputFiles(`input[aria-label="Upload ${k} photo"]`, f); n++; prog.push(`${n} photos: ${await submit() ? 'disabled' : 'ENABLED'}`); }
  const h = 'input[aria-label="Height in centimetres"]';
  // AV-01
  const res1 = {};
  for (const v of ['99.9','100','250','250.1']) { await p.fill(h, v); res1[v] = await submit() ? 'disabled' : 'enabled'; }
  L.record('QA-AV-01', res1['99.9']==='disabled' && res1['100']==='enabled' && res1['250']==='enabled' && res1['250.1']==='disabled' ? 'Pass':'Fail', Object.entries(res1).map(([k,v])=>`${k} cm → submit ${v}`).join('; '));
  await p.fill(h, ''); prog.push(`4 photos, no height: ${await submit() ? 'disabled' : 'ENABLED'}`);
  await p.fill(h, '175'); prog.push(`4 photos + 175 cm: ${await submit() ? 'disabled' : 'enabled'}`);
  L.record('QA-AV-07', prog.slice(0,4).every(s=>s.endsWith('disabled')) && prog[5].endsWith('disabled') && prog[6].endsWith('enabled') && prog[4].endsWith('disabled') ? 'Pass':'Fail', prog.join('; '));
  // AV-02
  await p.click('button:has-text("Use ft / in")');
  const ins = await p.$$eval('input[type=number]', es => es.map(e => e.getAttribute('aria-label')));
  const ft = `input[aria-label="${ins.find(a=>/feet/i.test(a))}"]`, inch = `input[aria-label="${ins.find(a=>/inch/i.test(a))}"]`;
  const res2 = [];
  for (const [f,i,exp] of [['5','9',true],['5','12',false],['3','3',false],['8','3',false],['5','',true]]) {
    await p.fill(ft, f); await p.fill(inch, i); const en = !(await submit());
    const shown = (await p.innerText('body').catch(()=>'')).match(/\d+(\.\d)? ?cm/g);
    res2.push({ txt: `${f} ft ${i||'(empty)'} in → submit ${en?'enabled':'disabled'}${shown?` (page shows ${[...new Set(shown)].join(', ')})`:''}`, ok: en===exp });
  }
  await p.screenshot({ path: `${L.EV}/QA-AV-02.png`, fullPage: true });
  L.record('QA-AV-02', res2.every(r=>r.ok) ? 'Pass':'Fail', res2.map(r=>r.txt).join('; ') + `; inputs found: ${ins.join(' / ')}`);
  // AV-05: file type
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  const acc = await p.$eval('input[aria-label="Upload front photo"]', e => e.accept);
  await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/doc.pdf`); await p.waitForTimeout(500);
  const t5 = await p.innerText('body'); await p.screenshot({ path: `${L.EV}/QA-AV-05.png`, fullPage: true });
  const msg5 = (t5.match(/[^\n]*(JPG|PNG|WebP|format|type)[^\n]*/i)||[''])[0].trim();
  L.record('QA-AV-05', acc==='image/jpeg,image/png,image/webp' && msg5 ? 'Pass':'Fail', `file picker accepts: ${acc}; PDF forced in → message "${msg5}"`);
  // AV-06: size
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/exact10mb.jpg`); await p.waitForTimeout(800);
  const t6a = await p.innerText('body');
  await p.setInputFiles('input[aria-label="Upload back photo"]', `${D}/over10mb.jpg`); await p.waitForTimeout(800);
  const t6b = await p.innerText('body'); await p.screenshot({ path: `${L.EV}/QA-AV-06.png`, fullPage: true });
  const sizeMsg = (t6b.match(/[^\n]*(10 ?MB|too large|size)[^\n]*/i)||[''])[0].trim();
  const preview = await p.$$eval('img', is => is.length);
  L.record('QA-AV-06', !/10 ?MB|too large/i.test(t6a) && sizeMsg ? 'Pass':'Fail', `10,485,760 bytes → accepted (no error); 10,485,761 bytes → "${sizeMsg}"`);
  // AV-08: replace
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/front.jpg`); await p.waitForTimeout(500);
  const rm = await p.$('button:has-text("Remove photo")');
  let r8 = 'no "Remove photo" button found';
  if (rm) { await rm.click(); await p.waitForTimeout(300); const emptied = await p.$('input[aria-label="Upload front photo"]') !== null;
    await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/right.jpg`); await p.waitForTimeout(300);
    r8 = `Remove photo → slot empty again: ${emptied}; new photo chosen: ${!!(await p.$('button:has-text("Remove photo")'))}`; }
  L.record('QA-AV-08', /true.*true/.test(r8) ? 'Pass':'Fail', r8);
  // AV-04 + AV-09: real upload
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  const reqs = []; p.on('response', r => { if (r.url().includes('/api/avatar-photos') && r.request().method()==='POST') reqs.push(r.status()); });
  for (const [k, f] of Object.entries(files)) await p.setInputFiles(`input[aria-label="Upload ${k} photo"]`, f);
  await p.fill(h, '175'); await p.click('button:has-text("Create my avatar")');
  await p.waitForTimeout(8000);
  const uid = Object.values(L.db()).flat ? null : null;
  const dbs = JSON.stringify(L.db());
  await p.screenshot({ path: `${L.EV}/QA-AV-04-after-submit.png`, fullPage: true });
  const url4 = p.url().replace(L.BASE,'');
  const st = fs.readdirSync(L.S + '/qa-run/.local-data/storage/avatars').map(d => [d, fs.readdirSync(L.S + '/qa-run/.local-data/storage/avatars/' + d).filter(f=>!f.endsWith('.meta.json'))]);
  const mine = st[st.length-1];
  L.record('QA-AV-04', reqs.length===4 && reqs.every(s=>s===200) && /"status":"uploaded"/.test(dbs) ? 'Pass':'Fail', `4 uploads → statuses ${reqs.join(',')}; files stored: ${JSON.stringify(st.map(s=>s[1]))}; record status "uploaded": ${/"status":"uploaded"/.test(dbs)}; page after submit: ${url4}`);
  const states = [];
  for (let i = 0; i < 6; i++) { const r = await L.api(p, 'GET', '/api/avatar-reconstruct'); states.push(`${r.status} ${r.body.slice(0,140)}`); await p.waitForTimeout(4000); }
  fs.writeFileSync(L.S + '/qa-evidence/QA-AV-09-states.txt', states.join('\n'));
  await p.goto(L.BASE + '/profile', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  await p.screenshot({ path: `${L.EV}/QA-AV-09-profile.png`, fullPage: true });
  const prof = (await p.innerText('body')).replace(/\s+/g,' ').slice(0, 400);
  L.record('QA-AV-09', 'Observation', `build status API (every 4 s): ${states[0]} … last: ${states[states.length-1]}; profile page text: ${prof}`);
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  const again = await L.api(p, 'GET', '/api/avatar-reconstruct');
  L.record('QA-AV-10', again.status === Number(states[states.length-1].slice(0,3)) ? 'Pass':'Fail', `after refresh: ${again.status} ${again.body.slice(0,140)}`);
  // AV-03: server rejects bad height
  const r3 = await p.evaluate(async () => { const fd = new FormData(); fd.append('slot','front'); fd.append('batch', crypto.randomUUID()); fd.append('heightCm','300'); fd.append('file', new File([new Uint8Array([255,216,255,224])], 'f.jpg', { type: 'image/jpeg' })); const r = await fetch('/api/avatar-photos', { method:'POST', body: fd }); return `${r.status} ${await r.text()}`; });
  L.record('QA-AV-03', r3.startsWith('400') && /between 100 and 250/.test(r3) ? 'Pass':'Fail', `heightCm=300 sent directly → ${r3}`);
  fs.writeFileSync(L.S + '/qa-scripts/userA.json', JSON.stringify({ email: u.email, pw: u.pw }));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
