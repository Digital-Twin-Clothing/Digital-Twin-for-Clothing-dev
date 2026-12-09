const L = require('./lib'); const D = L.S + '/qa-testdata'; const fs = require('fs');
(async () => {
  const b = await L.chromium.launch(); const u = await L.newUser(b,'av2'); const p = u.page;
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  const count = async () => (await p.innerText('body')).match(/(\d) of 4 added/)?.[1];
  await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/exact10mb.jpg`); await p.waitForTimeout(800);
  const c1 = await count(); const err1 = await p.$('text=Image size must be less than 10MB');
  await p.setInputFiles('input[aria-label="Upload back photo"]', `${D}/over10mb.jpg`); await p.waitForTimeout(800);
  const c2 = await count(); const err2 = await p.$('text=Image size must be less than 10MB');
  // server side boundary
  const send = async (name, size) => p.evaluate(async ({ size }) => { const fd = new FormData(); fd.append('slot','front'); fd.append('batch', crypto.randomUUID()); fd.append('heightCm','175');
      const buf = new Uint8Array(size); buf.set([255,216,255,224]); fd.append('file', new File([buf], 'x.jpg', { type: 'image/jpeg' })); const r = await fetch('/api/avatar-photos', { method: 'POST', body: fd }); return `${r.status} ${(await r.text()).slice(0,80)}`; }, { size });
  const s1 = await send('exact', 10*1024*1024), s2 = await send('over', 10*1024*1024+1);
  L.record('QA-AV-06', c1==='1' && !err1 && c2==='1' && !!err2 && s1.startsWith('200') && s2.startsWith('400') ? 'Pass':'Fail',
    `page: 10,485,760 bytes → accepted ("${c1} of 4 added", no error); 10,485,761 bytes → refused, "Image size must be less than 10MB", still "${c2} of 4 added". Server: 10,485,760 bytes → ${s1}; 10,485,761 bytes → ${s2}. Screenshot QA-AV-06.png`);
  // AV-08
  await p.goto(L.BASE + '/create-avatar', { waitUntil: 'networkidle' });
  await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/front.jpg`); await p.waitForTimeout(500); const a = await count();
  await p.click('button[aria-label="Remove photo"]'); await p.waitForTimeout(300); const bcount = await count();
  await p.setInputFiles('input[aria-label="Upload front photo"]', `${D}/right.jpg`); await p.waitForTimeout(500); const c = await count();
  await p.screenshot({ path: `${L.EV}/QA-AV-08.png` });
  L.record('QA-AV-08', a==='1' && bcount==='0' && c==='1' ? 'Pass':'Fail', `photo added → "${a} of 4"; × (Remove photo) → "${bcount} of 4"; new photo chosen → "${c} of 4"`);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
