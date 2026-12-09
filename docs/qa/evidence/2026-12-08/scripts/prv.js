const L = require('./lib'); const fs=require('fs'); const path=require('path');
const D = L.S + '/qa-testdata'; const ROOT = L.S + '/run-571';
function findAll(needle) { const hits=[]; const walk = d => { for (const f of fs.readdirSync(d,{withFileTypes:true})) { const p = path.join(d,f.name); if (p.includes(needle)) hits.push(p.replace(ROOT+'/','')); if (f.isDirectory()) walk(p); else if (f.size < 5e6 || true) { try { const st=fs.statSync(p); if (st.size<5e6 && fs.readFileSync(p,'utf8').includes(needle)) hits.push(p.replace(ROOT+'/','')+' (contains it)'); } catch {} } } };
  for (const d of ['.local-data','tryon-service/fitted_outputs']) if (fs.existsSync(path.join(ROOT,d))) walk(path.join(ROOT,d)); return [...new Set(hits)]; }
function kindsFor(userId, email) { const db = L.db(); const out=[]; const s = JSON.stringify(db);
  for (const [k,v] of Object.entries(db)) { const j = JSON.stringify(v); if (j.includes(userId) || j.includes(email) || k.includes(userId) || k.includes(email)) out.push(k.split(/[:|]/)[0] + ' ' + k.slice(0,60)); } return out; }
(async () => { const b = await L.chromium.launch();
  // PRV-01: new user C
  const C = await L.newUser(b,'prv'); const p = C.page; p.on('dialog', d => d.accept());
  await p.goto(L.BASE+'/create-avatar',{waitUntil:'networkidle'});
  for (const [k,f] of Object.entries({ front:'front.jpg', back:'back.png', 'left side':'left.webp', 'right side':'right.jpg' })) await p.setInputFiles(`input[aria-label="Upload ${k} photo"]`, `${D}/${f}`);
  await p.fill('input[aria-label="Height in centimetres"]','170'); await p.click('button:has-text("Create my avatar")'); await p.waitForTimeout(8000);
  const cAv = JSON.parse((await L.api(p,'GET','/api/avatar-reconstruct')).body).avatarId; const cId = cAv.replace(/^user_/,'');
  await p.evaluate(async (av) => fetch('/api/tryon/fit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({avatar_id:av,garment_id:'relaxed-denim-jeans',size:'M'})}), cAv);
  const before1 = findAll(cId);
  await p.goto(L.BASE+'/profile',{waitUntil:'networkidle'}); await p.click('button:has-text("Delete photos & 3D avatar")'); await p.waitForTimeout(4000);
  await p.screenshot({path:`${L.EV}/QA-PRV-01.png`, fullPage:true});
  const after1 = findAll(cId); const recC = kindsFor(cId, C.email);
  await p.goto(L.BASE+'/dashboard'); const still = p.url().endsWith('/dashboard');
  const leftover1 = after1.filter(x=>!/^\.local-data\/storage\/avatars\/[0-9a-f-]+$/.test(x));
  L.record('QA-PRV-01', leftover1.length===0 && !recC.some(r=>/AvatarPhotos/.test(r)) && still ? 'Pass':'Fail', `before: ${before1.length} files/folders with the user's id (${before1.join(', ')}); after "Delete photos & 3D avatar": ${after1.length ? after1.join(', ') : 'none'}${after1.length && !leftover1.length ? ' (only an empty folder named with the user id is left)':''}; database records for the user now: ${recC.join(', ')}; account still works: ${still}`);
  // PRV-02 / 03: user A (photos, avatar, fit, measurements)
  const {email,pw}=JSON.parse(fs.readFileSync('userA.json')); const ca=await b.newContext(); const A=await ca.newPage(); A.on('dialog', d => d.accept());
  await L.loginUI(A,email,pw); await A.goto(L.BASE+'/'); const aAv = JSON.parse((await L.api(A,'GET','/api/avatar-reconstruct')).body).avatarId; const aId = aAv.replace(/^user_/,'');
  const recBefore = kindsFor(aId,email); const filesBefore = findAll(aId);
  await A.goto(L.BASE+'/profile',{waitUntil:'networkidle'}); await A.click('button:has-text("Delete my account & all data")'); await A.waitForTimeout(5000);
  const urlAfter = A.url().replace(L.BASE,'');
  await A.goto(L.BASE+'/dashboard'); const dash = A.url().replace(L.BASE,'');
  await L.loginUI(A,email,pw); const msg = ((await A.innerText('body')).match(/Invalid email or password/)||['(no message)'])[0];
  L.record('QA-PRV-02', /login/.test(dash) && msg==='Invalid email or password' ? 'Pass':'Fail', `after "Delete my account & all data": page ${urlAfter}, /dashboard → ${dash}; signing in again → "${msg}"`);
  const recAfter = kindsFor(aId,email); const filesAfter = findAll(aId);
  const raw = fs.readFileSync(ROOT+'/.local-data/datastore.json','utf8'); const bp = (raw.match(new RegExp(`[^\\n]{0,80}${aId}[^\\n]{0,160}`))||[''])[0];
  fs.writeFileSync(L.S+'/qa-evidence-r3/QA-PRV-03-leftovers.txt', `User id ${aId}\nRecords before: ${recBefore.join('\n  ')}\nFiles before: ${filesBefore.join('\n  ')}\n\nRecords after: ${recAfter.join('\n  ')}\nFiles after: ${filesAfter.join('\n  ')}\n\nDatabase excerpt after deletion:\n${bp}\n`);
  L.record('QA-PRV-03', recAfter.length===0 && filesAfter.filter(x=>!/^\.local-data\/storage\/avatars\/[0-9a-f-]+$/.test(x)).length===0 ? 'Pass':'Fail', `before deletion: records ${recBefore.join(', ')}; files ${filesBefore.length}. After deletion: records left ${recAfter.length ? recAfter.join(', ') : 'none'}; files left ${filesAfter.length ? filesAfter.join(', ') : 'none'}. Evidence: QA-PRV-03-leftovers.txt`);
  await b.close(); })().catch(e => { console.error(e); process.exit(1); });
