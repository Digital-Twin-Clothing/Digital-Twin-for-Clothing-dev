const L = require('./lib'); const fs=require('fs');
const fit = (p, body) => p.evaluate(async (body) => { body = { ...body, force_recompute: true }; return (async () => { const r = await fetch('/api/tryon/fit', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(()=>null) }; })(); }, body);
const get = (p, path) => p.evaluate(async (path) => { const r = await fetch(path); const ct = r.headers.get('content-type'); const t = ct && ct.includes('json') ? (await r.text()).slice(0,200) : `<${ct}, ${(await r.arrayBuffer()).byteLength} bytes>`; return { status: r.status, t }; }, path);
(async () => { const b = await L.chromium.launch(); const {email,pw}=JSON.parse(fs.readFileSync('userB.json'));
  const ca=await b.newContext(); const A=await ca.newPage(); await L.loginUI(A,email,pw); await A.goto(L.BASE+'/');
  // TRY-01: each preset avatar
  const r1=[]; let ok1=true;
  for (const av of ['avatar_slim','avatar_athletic','avatar_plus']) { const r = await fit(A,{avatar_id:av,garment_id:'classic-pique-polo',size:'M'}); const g = r.j?.fitted_glb_path ? await get(A,'/api/tryon/static/'+r.j.fitted_glb_path) : {status:'-'};
    const pen = r.j?.collision_stats?.remaining_penetrating_vertices; ok1 = ok1 && r.status===200 && g.status===200 && pen===0;
    r1.push(`${av}: fit ${r.status}, fitted 3D file ${g.status} ${g.t}, garment points left inside body: ${pen}`); }
  L.record('QA-TRY-01', ok1 ? 'Partial':'Fail', `Try-on engine (through the app's /api/tryon proxy) works on all three preset avatars: ${r1.join('; ')}. Browser view not testable here: the try-on pages require a body built by the GPU worker and show "Your 3D body comes first" (screenshot tryon-page.png). Re-test the view after the GPU test.`);
  // TRY-02: size grading
  const r2=[]; for (const s of ['S','M','L','XL']) { const r = await fit(A,{avatar_id:'avatar_athletic',garment_id:'smart-button-shirt',size:s}); r2.push({s, chest:r.j?.region_scores?.chest?.garment_cm, fitc:r.j?.region_scores?.chest?.fit}); }
  const inc = r2.every((x,i)=> i===0 || x.chest > r2[i-1].chest);
  L.record('QA-TRY-02', inc ? 'Partial':'Fail', `Engine: shirt chest size grows with size: ${r2.map(x=>`${x.s} ${x.chest} cm (${x.fitc})`).join(', ')}. Browser view blocked as in QA-TRY-01.`);
  // TRY-03: top and bottom
  const top = await fit(A,{avatar_id:'avatar_athletic',garment_id:'tailored-suit-blazer',size:'M'}); const bot = await fit(A,{avatar_id:'avatar_athletic',garment_id:'relaxed-denim-jeans',size:'M'});
  const regs = j => Object.keys(j?.region_scores||{}).join('/');
  L.record('QA-TRY-03', top.status===200 && bot.status===200 ? 'Partial':'Fail', `Engine: blazer → ${top.status}, scored regions ${regs(top.j)}; jeans → ${bot.status}, scored regions ${regs(bot.j)}; points left inside body: ${top.j?.collision_stats?.remaining_penetrating_vertices}/${bot.j?.collision_stats?.remaining_penetrating_vertices}. Placement on the body is visual and needs the browser view (blocked).`);
  // TRY-04: heat map + fit result changes with size
  const h1 = await fit(A,{avatar_id:'avatar_plus',garment_id:'classic-pique-polo',size:'S',heatmap:true}); const h2 = await fit(A,{avatar_id:'avatar_plus',garment_id:'classic-pique-polo',size:'XL',heatmap:true});
  const hg = await get(A,'/api/tryon/static/'+h1.j?.fitted_glb_path);
  L.record('QA-TRY-04', h1.status===200 && /heatmap/.test(h1.j?.fitted_glb_path) && hg.status===200 && JSON.stringify(h1.j.region_scores)!==JSON.stringify(h2.j.region_scores) ? 'Partial':'Fail', `Engine: plus avatar, polo S → score ${h1.j?.fit_summary?.overall_score}, chest ${h1.j?.region_scores?.chest?.fit}, recommended ${h1.j?.fit_summary?.recommended_size}; XL → score ${h2.j?.fit_summary?.overall_score}, chest ${h2.j?.region_scores?.chest?.fit}; heat-map 3D file ${h1.j?.fitted_glb_path} → ${hg.status} ${hg.t}. Colours on screen need the browser view (blocked).`);
  
  await b.close(); })().catch(e => { console.error(e); process.exit(1); });
