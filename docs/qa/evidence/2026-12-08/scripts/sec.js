const L = require('./lib'); const fs=require('fs');
const fit = (p, body) => p.evaluate(async (body) => { const r = await fetch('/api/tryon/fit', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(()=>null) }; }, body);
const get = (p, path) => p.evaluate(async (path) => { const r = await fetch(path); const ct = r.headers.get('content-type'); const t = ct && ct.includes('json') ? (await r.text()).slice(0,200) : `<${ct}, ${(await r.arrayBuffer()).byteLength} bytes>`; return { status: r.status, t }; }, path);
(async () => { const b = await L.chromium.launch(); const {email,pw}=JSON.parse(fs.readFileSync('userA.json'));
  const ca=await b.newContext(); const A=await ca.newPage(); await L.loginUI(A,email,pw); await A.goto(L.BASE+'/');
  // SEC-04 / 05 with user B
  const aAv = JSON.parse((await L.api(A,'GET','/api/avatar-reconstruct')).body).avatarId;
  const own = await get(A,'/api/tryon/avatars/'+aAv); const ownFit = await fit(A,{avatar_id:aAv,garment_id:'classic-pique-polo',size:'M'});
  const Bu = await L.newUser(b,'secB'); const B = Bu.page; await B.goto(L.BASE+'/');
  const b1 = await get(B,'/api/tryon/avatars/'+aAv); const bl = await get(B,'/api/tryon/avatars');
  const anon = await (await b.newContext()).newPage(); await anon.goto(L.BASE+'/'); const an = await get(anon,'/api/tryon/avatars/'+aAv);
  L.record('QA-SEC-04', own.status===200 && b1.status===403 && an.status===401 && !bl.t.includes(aAv) ? 'Pass':'Fail', `A reads own avatar ${aAv.slice(0,13)}… → ${own.status}; B reads A's avatar → ${b1.status} ${b1.t}; signed out → ${an.status} ${an.t}; B's avatar list contains A's: ${bl.t.includes(aAv)}`);
  const path = ownFit.j?.fitted_glb_path; const aGet = await get(A,'/api/tryon/static/'+path); const bGet = await get(B,'/api/tryon/static/'+path); const bFit = await fit(B,{avatar_id:aAv,garment_id:'classic-pique-polo',size:'M'});
  const anGet = await get(anon,'/api/tryon/static/'+path);
  L.record('QA-SEC-05', ownFit.status===200 && aGet.status===200 && bGet.status===403 && bFit.status===403 && anGet.status===401 ? 'Pass':'Fail', `A's fit file ${path} → A ${aGet.status}; B ${bGet.status}; signed out ${anGet.status}. B runs a fit on A's avatar → ${bFit.status} ${JSON.stringify(bFit.j)}`);
  // SEC-06
  const paths = ['/api/tryon/static/catalog/../../server.py','/api/tryon/static/%2e%2e/server.py','/api/tryon/static/catalog/%2e%2e/%2e%2e/server.py','/api/tryon/static/secrets.txt','/api/tryon/unknown'];
  const r6=[]; let ok6=true;
  for (const pth of paths) { const r = await get(B,pth); ok6 = ok6 && [400,404].includes(r.status) && !/import|def |fastapi/i.test(r.t); r6.push(`${pth} → ${r.status} ${r.t.slice(0,40)}`); }
  L.record('QA-SEC-06', ok6 ? 'Pass':'Fail', r6.join('; '));
  // also check custom_body_obj_path is stripped
  const strip = await fit(B,{avatar_id:'avatar_slim',garment_id:'classic-pique-polo',size:'S',custom_body_obj_path:'/etc/passwd'});
  fs.writeFileSync(L.S+'/qa-evidence-r3/custom-body-path.txt', `custom_body_obj_path=/etc/passwd → ${strip.status} ${JSON.stringify(strip.j).slice(0,200)}`);
  fs.writeFileSync('userB.json', JSON.stringify({email:Bu.email,pw:Bu.pw}));
  await b.close(); })().catch(e => { console.error(e); process.exit(1); });
