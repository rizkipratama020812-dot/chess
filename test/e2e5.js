const {chromium}=require('playwright');const fs=require('fs');
const mock=fs.readFileSync(__dirname+'/mock-supabase.js','utf8');let fail=0;const ok=(c,m)=>{if(!c)fail++;console.log(c?'ok  ':'FAIL',m)};
(async()=>{
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:800}});
 await ctx.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"window.CHESS_CONFIG={SUPABASE_URL:'http://x',SUPABASE_ANON_KEY:'k'}"}));
 await ctx.route('**/cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'text/javascript',body:mock}));
 async function mk(name){const p=await ctx.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));
   await p.addInitScript(n=>{const g=Storage.prototype.getItem,s=Storage.prototype.setItem,d=Storage.prototype.removeItem;const k=x=>x.startsWith('chess.')?n+'|'+x:x;
     Storage.prototype.getItem=function(x){return g.call(this,k(x))};Storage.prototype.setItem=function(x,v){return s.call(this,k(x),v)};Storage.prototype.removeItem=function(x){return d.call(this,k(x))};
     if(!g.call(localStorage,n+'|chess.name')){s.call(localStorage,n+'|chess.name',JSON.stringify(n));s.call(localStorage,n+'|chess.pid',JSON.stringify(n+'-'+Math.random().toString(36).slice(2)+'xxxx'));s.call(localStorage,n+'|chess.introHide','true')}},name);
   await p.goto('http://localhost:8765/');await p.waitForTimeout(800);return p}
 const A=await mk('Alice'),B=await mk('Bobby');
 // pilihan waktu ranked
 await A.click('.mode[data-mode=ranked]');await A.waitForTimeout(500);await A.screenshot({path:'test/shots/t_setup.png'});
 ok((await A.locator('#tc-list button').count())===5,'ranked: 5 pilihan waktu');
 ok((await A.textContent('#tc-help')).includes('15 menit')&&(await A.textContent('#tc-help')).includes('10 detik'),'penjelasan default FIDE: '+await A.textContent('#tc-help'));
 await A.click('#tc-list button[data-m="5"]');ok((await A.textContent('#tc-help')).includes('5 menit'),'penjelasan berubah saat memilih 5 menit');
 await A.click('#s-setup [data-back]');
 // privat catur biasa 10+0
 await A.click('.mode[data-mode=private]');await A.click('#pv-variant button[data-v=standard]');await A.click('#pv-tc button[data-m="10"]');await A.click('#pv-color button[data-v=white]');await A.waitForTimeout(300);
 await A.screenshot({path:'test/shots/t_private.png'});
 await A.click('#btn-pv-create');await A.waitForSelector('#pv-wait:not(.hidden)');const code=await A.textContent('#pv-code');
 await B.click('.mode[data-mode=private]');await B.click('#pv-tabs [data-t=join]');await B.fill('#pv-input',code);await B.click('#btn-pv-join');
 await A.waitForFunction(()=>CHESS_DEBUG.G.active,null,{timeout:8000});await B.waitForFunction(()=>CHESS_DEBUG.G.active);
 for(const p of [A,B]){ok(await p.evaluate(()=>CHESS_DEBUG.G.variant)==='standard','varian standar di kedua sisi');
   ok(await p.evaluate(()=>CHESS_DEBUG.G.game.pos.b[3]===5||CHESS_DEBUG.G.game.pos.b[59]===-5),'ada Menteri (Queen) di d1/d8 — bukan Amazon');
   ok((await p.textContent('#g-sub')).includes('Catur Biasa')&&(await p.textContent('#g-sub')).includes('10+0'),'header: '+await p.textContent('#g-sub'));}
 ok((await A.textContent('#bot-clock')).trim()==='10:00','jam 10:00 sesuai pilihan');
 // langkah queen d1->d3? ilegal; bermain e2e4 e7e5 Qh5 sinkron
 const play=async(p,uci)=>{const box=await p.locator('#board').boundingBox();const o=await p.evaluate(()=>CHESS_DEBUG.BV.orient);const q=s=>{const f=s.charCodeAt(0)-97,r=+s[1]-1;const c=o===1?f:7-f,rw=o===1?7-r:r;return{x:box.x+(c+.5)*box.width/8,y:box.y+(rw+.5)*box.height/8}};const a=q(uci.slice(0,2)),c=q(uci.slice(2,4));await p.mouse.click(a.x,a.y);await p.waitForTimeout(80);await p.mouse.click(c.x,c.y);await p.waitForTimeout(300)};
 await play(A,'e2e4');await B.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===1);await play(B,'e7e5');await A.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===2);
 await play(A,'d1h5');await B.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===3);ok((await B.evaluate(()=>CHESS_DEBUG.G.game.sans[2]))==='Qh5','Menteri bergerak: Qh5');
 // reload B -> varian dipulihkan dari DB
 await B.reload();await B.waitForFunction(()=>CHESS_DEBUG.G.active&&CHESS_DEBUG.G.game.moves.length===3,null,{timeout:10000});ok(await B.evaluate(()=>CHESS_DEBUG.G.variant)==='standard','reconnect memulihkan varian standar');
 await B.screenshot({path:'test/shots/t_game.png'});
 console.log('errs',A.errs,B.errs);console.log(fail?'GAGAL '+fail:'SEMUA LULUS');await b.close();process.exit(fail)})().catch(e=>{console.log('EXC',e.message);process.exit(2)});
