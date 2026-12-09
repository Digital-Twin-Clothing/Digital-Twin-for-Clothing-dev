const L = require('./lib');
(async () => { const b = await L.chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:900}}); const p=await ctx.newPage();
  const add = async (id, size) => { await p.goto(L.BASE+'/shop/'+id,{waitUntil:'networkidle'}); await p.click(`button:text-is("${size}")`); await p.click('button:has-text("Add to bag")'); await p.waitForTimeout(800); };
  const summary = async () => { const t = await p.innerText('body'); return { lines: (t.match(/Size \S+\n\n\$[\d.,]+\n\n−\n\d+/g)||[]).map(s=>s.replace(/\n+/g,' ')), items: (t.match(/(\d+) items?/)||[])[0], sub: (t.match(/Subtotal\n(\$[\d.,]+)/)||[])[1], header: (t.match(/\nBag\n(\d+)/)||[])[1] }; };
  await add('ald-9531735212129','M'); await add('ald-9531735212129','M'); await add('ald-9531735212129','L');
  await p.goto(L.BASE+'/cart',{waitUntil:'networkidle'}); const s1 = await summary();
  await p.click('button[aria-label="One fewer"] >> nth=0'); await p.click('button[aria-label="One fewer"] >> nth=0'); await p.waitForTimeout(500); const s2 = await summary();
  await p.click('button:has-text("Remove")'); await p.waitForTimeout(500); const s3 = await summary();
  const ok1 = s1.lines.length===2 && /Size M \$380.00 − 2/.test(s1.lines[0]) && s2.lines.length===1 && /Size L/.test(s2.lines[0]) && s3.lines.length===0;
  L.record('QA-CRT-01', ok1 ? 'Pass':'Fail', `M added twice + L once → ${JSON.stringify(s1.lines)} (${s1.items}, header ${s1.header}); M quantity 2→0 with "−" → ${JSON.stringify(s2.lines)} (${s2.items}, header ${s2.header}); "Remove" on L → ${s3.lines.length} lines`);
  // CRT-02: 3 different items, subtotal, refresh
  await add('ald-9531735212129','S'); await add('ald-9560753766497','M'); await add('ald-7384753799265','XL');
  await p.goto(L.BASE+'/cart',{waitUntil:'networkidle'}); const a = await summary(); await p.screenshot({path:`${L.EV}/QA-CRT-02.png`, fullPage:true});
  await p.reload({waitUntil:'networkidle'}); const r = await summary();
  const ok2 = a.sub==='$640.00' && r.sub==='$640.00' && JSON.stringify(a.lines)===JSON.stringify(r.lines);
  L.record('QA-CRT-02', ok2 ? 'Pass':'Fail', `hoodie $190 + sweatpant $300 + tee $150 → subtotal ${a.sub} (${a.items}); after refresh → ${r.sub}, same lines: ${JSON.stringify(a.lines)===JSON.stringify(r.lines)}. Checkout is a placeholder ("Checkout is not connected yet").`);
  // SMK-02 / 03
  const errs=[]; const q = await ctx.newPage(); q.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,120))}); q.on('pageerror',e=>errs.push(e.message.slice(0,120)));
  await q.goto(L.BASE+'/',{waitUntil:'networkidle'}); await q.screenshot({path:`${L.EV}/QA-SMK-02.png`, fullPage:true}); const h = (await q.innerText('body')).length;
  L.record('QA-SMK-02', h>200 && errs.length===0 ? 'Pass':'Fail', `landing page rendered (${h} characters of text); console errors: ${errs.length}${errs.length?': '+errs.join(' | '):''}`);
  const links = await q.$$eval('a[href^="/"]', as => [...new Set(as.map(a=>a.getAttribute('href')))]);
  const res=[]; for (const l of links) { const r = await q.request.get(L.BASE+l); res.push(`${l} ${r.status()}`); }
  const ph = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true }); const m = await ph.newPage(); await m.goto(L.BASE+'/',{waitUntil:'networkidle'});
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); await m.screenshot({path:`${L.EV}/QA-SMK-03-phone.png`, fullPage:true});
  const mlinks = await m.$$eval('a[href^="/"]', as => as.filter(a=>a.offsetParent!==null).map(a=>a.getAttribute('href')));
  L.record('QA-SMK-03', res.every(s=>/ (200|307)$/.test(s)) && overflow<=0 ? 'Pass':'Fail', `links on the landing page: ${res.join(', ')}; phone width 390 px: horizontal overflow ${overflow}px, visible links ${[...new Set(mlinks)].join(' ')}. Layout checked by screenshot QA-SMK-03-phone.png`);
  await b.close(); })().catch(e => { console.error(e); process.exit(1); });
