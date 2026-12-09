const L = require('./lib'); const fs = require('fs');
(async () => {
  const b = await L.chromium.launch(); const {email,pw}=JSON.parse(fs.readFileSync('userA.json'));
  const ctx=await b.newContext(); const p=await ctx.newPage(); await L.loginUI(p,email,pw); await p.goto(L.BASE+'/');
  const put = (body) => L.api(p,'PUT','/api/measurements',body);
  const r1 = await put({ chestCm: 100, waistCm: 85, hipCm: 98, bodyType: 'male' });
  const saved = JSON.stringify(L.db()).includes('"chestCm":100');
  L.record('QA-PRF-01', r1.status===200 && saved ? 'Pass':'Fail', `Form is hidden in the UI on purpose (src/app/profile/page.tsx:80), so tested through the API: PUT chest 100 / waist 85 / hips 98 / male → ${r1.status} ${r1.body}; stored in BodyProfile: ${saved}`);
  const cases = [['chestCm',59.9,400],['chestCm',60,200],['chestCm',180,200],['chestCm',180.1,400],['waistCm',44.9,400],['waistCm',45,200],['waistCm',170,200],['waistCm',170.1,400],['hipCm',59.9,400],['hipCm',60,200],['hipCm',180,200],['hipCm',180.1,400],['chestCm','abc',400]];
  const out=[]; let ok=true;
  for (const [k,v,exp] of cases) { const r = await put({ [k]: v }); ok = ok && r.status===exp; out.push(`${k}=${v} → ${r.status}${r.status===400?' '+JSON.parse(r.body).error:''}`); }
  const bodyType = await put({ bodyType: 'other' }); ok = ok && bodyType.status===400; out.push(`bodyType=other → ${bodyType.status}`);
  await put({ chestCm: 100, waistCm: 85, hipCm: 98, bodyType: 'male' });
  L.record('QA-PRF-02', ok ? 'Pass':'Fail', `API: ${out.join('; ')}`);
  L.record('QA-PRF-03', 'Not applicable', 'The warning is shown only in the measurements form, which is hidden in this build. The warning logic itself passes its dev unit tests (measurements.test.ts, measurementWarnings).');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
