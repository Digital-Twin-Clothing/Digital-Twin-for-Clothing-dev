const L = require('./lib'); const fs=require('fs');
(async () => { const b = await L.chromium.launch(); const {email,pw}=JSON.parse(fs.readFileSync('userA.json'));
  const ctx=await b.newContext({viewport:{width:1280,height:900}}); const p=await ctx.newPage(); const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,120))});
  await L.loginUI(p,email,pw);
  // SHP-01
  await p.goto(L.BASE+'/shop',{waitUntil:'networkidle',timeout:60000}); await p.evaluate(async()=>{for(let y=0;y<6000;y+=600){window.scrollTo(0,y);await new Promise(r=>setTimeout(r,250));}}); await p.waitForTimeout(1500);
  const imgs = await p.$$eval('img', is => is.map(i => ({ ok: i.complete && i.naturalWidth > 0, src: i.currentSrc.slice(0,60) })));
  const broken = imgs.filter(i=>!i.ok); const n = (await p.innerText('body')).match(/(\d+) items/)?.[1];
  const prices = ((await p.innerText('body')).match(/\$\d[\d,]*\.\d\d/g)||[]).length;
  await p.screenshot({path:`${L.EV}/QA-SHP-01.png`, fullPage:true});
  L.record('QA-SHP-01', n>0 && broken.length===0 && errs.length===0 ? 'Pass':'Fail', `"${n} items" shown, ${prices} prices; images loaded ${imgs.length-broken.length}/${imgs.length}${broken.length?' broken: '+broken.map(x=>x.src).join(','):''}; console errors: ${errs.length}. Products come live from aimeleondore.com (run ${new Date().toISOString().slice(0,16)}Z)`);
  // SHP-02 incl. out-of-stock check on the tee with only XL
  const res2=[];
  for (const id of ['ald-9531735212129','ald-9560753766497','ald-7384753799265']) {
    await p.goto(L.BASE+'/shop/'+id,{waitUntil:'networkidle'}); const t=await p.innerText('body');
    const name=t.split('\n').find(l=>/ALD|Aimé|Cashmere/i.test(l) && !/^AIMÉ LEON DORE$/.test(l));
    const sizeBtns = await p.$$eval('button', bs => bs.filter(x=>/^(XXS|XS|S|M|L|XL|XXL|3XL|\d{2})$/.test(x.innerText.trim())).map(x=>`${x.innerText.trim()}${x.disabled?'(disabled)':''}`));
    const stock = (t.match(/Sizes in stock\n([^\n]+)/)||[])[1];
    res2.push(`${name}: price ${t.match(/\$\d[\d,]*\.\d\d/)?.[0]}, images ${(await p.$$('button[aria-label^="View image"]')).length}, description ${/•/.test(t)}, size buttons [${sizeBtns.join(' ')}], in stock: ${stock}`);
  }
  L.record('QA-SHP-02', res2.every(r=>/price \$/.test(r)) ? 'Pass':'Fail', res2.join(' | '));
  // SHP-03: with saved measurements (100/85/98) + monotonic check
  const rec = async id => { await p.goto(L.BASE+'/shop/'+id,{waitUntil:'networkidle'}); const t=await p.innerText('body'); return { size:(t.match(/Recommended size: (\S+)/)||[])[1], basis:(t.match(/Based on your [^\n]+/)||[''])[0].replace(' · Edit',''), note:(t.match(/[^\n]*(snug|roomy|tight|loose)[^\n]*/i)||[''])[0] }; };
  const top1 = await rec('ald-9531735212129'), bot1 = await rec('ald-9560753766497');
  await L.api(p,'PUT','/api/measurements',{ chestCm: 120, waistCm: 100, hipCm: 112, bodyType:'male' });
  const top2 = await rec('ald-9531735212129'), bot2 = await rec('ald-9560753766497');
  await L.api(p,'PUT','/api/measurements',{ chestCm: 100, waistCm: 85, hipCm: 98, bodyType:'male' });
  const order=['XXS','XS','S','M','L','XL','XXL','3XL']; const ge=(a,b)=>order.indexOf(a)>=order.indexOf(b);
  L.record('QA-SHP-03', top1.size && bot1.size && ge(top2.size,top1.size) && ge(bot2.size,bot1.size) ? 'Pass':'Fail', `hoodie: chest 100 → ${top1.size} ("${top1.basis}"), chest 120 → ${top2.size}; sweatpant: waist 85/hips 98 → ${bot1.size} ("${bot1.basis}"), waist 100/hips 112 → ${bot2.size}. Snug/roomy note seen: "${top1.note||top2.note||bot1.note||bot2.note||'none on these items'}"`);
  // Edit link target
  await p.goto(L.BASE+'/profile#measurements',{waitUntil:'networkidle'}); const hasAnchor = await p.$('#measurements');
  fs.writeFileSync(L.S+'/qa-evidence-r3/edit-link.txt', `#measurements element on /profile: ${!!hasAnchor}`);
  console.log('edit link target exists:', !!hasAnchor);
  // SHP-04: new user, no measurements, no avatar
  const u = await L.newUser(b,'nomeas'); await u.page.goto(L.BASE+'/shop/ald-9531735212129',{waitUntil:'networkidle'}); const t4=await u.page.innerText('body');
  await u.page.screenshot({path:`${L.EV}/QA-SHP-04.png`, fullPage:true});
  const sec = (t4.match(/YOUR SIZE\n([\s\S]{0,300})/)||['',''])[1].split('\n').filter(Boolean).slice(0,4).join(' / ');
  L.record('QA-SHP-04', !/Recommended size/.test(t4) ? 'Pass':'Fail', `user with no measurements: "${sec}"`);
  await b.close(); })().catch(e => { console.error(e); process.exit(1); });
