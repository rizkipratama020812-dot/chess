const {chromium}=require('playwright');const fs=require('fs');
const mock=fs.readFileSync(__dirname+'/mock-supabase.js','utf8');
const log=(...a)=>console.log(...a);let fail=0;const ok=(c,m)=>{if(!c)fail++;log(c?'ok  ':'FAIL',m)};
(async()=>{
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:800}});
 await ctx.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"window.CHESS_CONFIG={SUPABASE_URL:'http://x',SUPABASE_ANON_KEY:'k'}"}));
 await ctx.route('**/cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'text/javascript',body:mock}));
 async function mk(name){const ctx2=ctx;const p=await ctx2.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));
   await p.addInitScript(n=>{const g=Storage.prototype.getItem,s=Storage.prototype.setItem,d=Storage.prototype.removeItem;const k=x=>x.startsWith('chess.')?n+'|'+x:x;
     Storage.prototype.getItem=function(x){return g.call(this,k(x))};Storage.prototype.setItem=function(x,v){return s.call(this,k(x),v)};Storage.prototype.removeItem=function(x){return d.call(this,k(x))};
     if(!g.call(localStorage,n+'|chess.name')){s.call(localStorage,n+'|chess.name',JSON.stringify(n));s.call(localStorage,n+'|chess.pid',JSON.stringify(n+'-'+Math.random().toString(36).slice(2)+'xxxx'))}},name);
   await p.goto('http://localhost:8765/');await p.waitForTimeout(900);return p}
 const A=await mk('Alice'),B=await mk('Bobby');
 ok(await A.textContent('#net-pill')==='Online','pill Online');
 // ---- ranked ----
 for(const p of [A,B]){await p.click('#btn-intro-never').catch(()=>{});await p.waitForTimeout(500);await p.click('.mode[data-mode=ranked]');await p.click('#tc-list button[data-m="5"][data-i="0"]');await p.click('#btn-setup-go')}
 await A.waitForFunction(()=>CHESS_DEBUG.G.active,null,{timeout:15000});await B.waitForFunction(()=>CHESS_DEBUG.G.active,null,{timeout:15000});
 const ca=await A.evaluate(()=>CHESS_DEBUG.G.myColor),cb=await B.evaluate(()=>CHESS_DEBUG.G.myColor);
 ok(ca===-cb,'warna berlawanan '+ca+','+cb);
 const W=ca===1?A:B,Bk=ca===1?B:A;const bkColor=await Bk.evaluate(()=>CHESS_DEBUG.G.myColor);
 const play=async(p,uci)=>{const box=await p.locator('#board').boundingBox();const o=await p.evaluate(()=>CHESS_DEBUG.BV.orient);
   const q=s=>{const f=s.charCodeAt(0)-97,r=+s[1]-1;const c=o===1?f:7-f,rw=o===1?7-r:r;return{x:box.x+(c+.5)*box.width/8,y:box.y+(rw+.5)*box.height/8}};
   const a=q(uci.slice(0,2)),c=q(uci.slice(2,4));await p.mouse.click(a.x,a.y);await p.waitForTimeout(80);await p.mouse.click(c.x,c.y);await p.waitForTimeout(300)};
 await play(W,'e2e4');await Bk.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===1,null,{timeout:5000});ok(true,'langkah 1 tersinkron realtime');
 await play(Bk,'e7e5');await W.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===2);
 await play(W,'d2d4');await Bk.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===3);
 // pemain salah giliran tidak bisa
 await play(W,'a2a3');ok((await W.evaluate(()=>CHESS_DEBUG.G.game.moves.length))===3,'tidak bisa melangkah di luar giliran');
 await A.waitForTimeout(500);
 // ---- reconnect: reload Bk mid-game ----
 await Bk.reload();await Bk.waitForFunction(()=>CHESS_DEBUG.G.active&&CHESS_DEBUG.G.game.moves.length===3,null,{timeout:10000});
 ok(true,'reconnect: reload mengembalikan pertandingan + 3 langkah dari DB');
 ok((await Bk.evaluate(()=>CHESS_DEBUG.G.myColor))===bkColor,'warna sama setelah reconnect');
 await play(Bk,'e5d4');await W.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===4);ok(true,'langkah setelah reconnect sampai');
 await W.screenshot({path:'test/shots/online.png'});
 // ---- resign -> ELO ----
 await Bk.click('#act-resign');await Bk.waitForTimeout(200);await Bk.click('#sheet .btn.danger');
 await W.waitForFunction(()=>CHESS_DEBUG.G.over,null,{timeout:6000});ok(true,'lawan melihat menyerah');
 await W.waitForTimeout(3500);
 const txtW=await W.textContent('#sheet'),txtB=await Bk.textContent('#sheet');log('W modal:',txtW.replace(/\s+/g,' ').slice(0,120));log('B modal:',txtB.replace(/\s+/g,' ').slice(0,120));
 ok(/\+20/.test(txtW),'pemenang +20 ELO');ok(/-20/.test(txtB),'penyerah -20 ELO');
 await W.screenshot({path:'test/shots/online_result.png'});
 for(const p of [A,B]){await p.click('#sheet [data-a=menu]');await p.waitForTimeout(500)}
 // leaderboard
 await A.click('.dock [data-go=leader]');await A.waitForTimeout(1200);
 const lb=await A.textContent('#lb-list');ok(/Alice|Bobby/.test(lb)&&/1220/.test(lb)&&/1180/.test(lb),'leaderboard memuat dua pemain: '+lb.replace(/\s+/g,' ').slice(0,100));
 await A.screenshot({path:'test/shots/lb.png'});
 // ---- privat ----
 await A.click('#s-leader [data-back]');await A.click('.mode[data-mode=private]');await A.click('#pv-color button[data-v=white]');await A.click('#btn-pv-create');
 await A.waitForSelector('#pv-wait:not(.hidden)');const code=await A.textContent('#pv-code');ok(/^[A-Z0-9]{6}$/.test(code),'kode room '+code);
 await A.screenshot({path:'test/shots/private.png'});
 await B.click('.mode[data-mode=private]');await B.click('#pv-tabs [data-t=join]');await B.fill('#pv-input',code);await B.click('#btn-pv-join');
 await A.waitForFunction(()=>CHESS_DEBUG.G.active,null,{timeout:8000});await B.waitForFunction(()=>CHESS_DEBUG.G.active);
 ok((await A.evaluate(()=>CHESS_DEBUG.G.myColor))===1,'host memilih putih');
 // Amazon: e2? buka jalur: d2d3 lalu Amazon d1->(d2 bukan diagonal). Pakai c2c3 lalu Amazon d1->c2
 await play(A,'c2c3');await B.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===1);await play(B,'a7a6');await A.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===2);
 await play(A,'d1c2');await B.waitForFunction(()=>CHESS_DEBUG.G.game.moves.length===3);
 ok(await B.evaluate(()=>CHESS_DEBUG.G.game.sans[2]),'Amazon bergerak: '+await B.evaluate(()=>CHESS_DEBUG.G.game.sans[2]));
 // Amazon tidak boleh melompat/lurus: d1->d3 ilegal sudah dites engine
 // remis disepakati
 await A.click('#act-draw');await B.waitForSelector('#sheet .btn.gold');await B.click('#sheet .btn.gold');
 await A.waitForFunction(()=>CHESS_DEBUG.G.over,null,{timeout:6000});ok(true,'remis disepakati kedua sisi');
 await A.waitForTimeout(800);
 // rematch
 await A.click('#sheet [data-a=rematch]');await B.waitForTimeout(500);const bt=await B.textContent('#sheet');ok(/Terima|Rematch/.test(bt),'B melihat ajakan rematch: '+bt.replace(/\s+/g,' ').slice(-60));
 await B.click('#sheet [data-a=rematch]');await A.waitForFunction(()=>CHESS_DEBUG.G.gameNo===2&&!CHESS_DEBUG.G.over,null,{timeout:8000});await B.waitForFunction(()=>CHESS_DEBUG.G.gameNo===2&&!CHESS_DEBUG.G.over,null,{timeout:8000});
 ok((await A.evaluate(()=>CHESS_DEBUG.G.myColor))===-1,'rematch menukar warna');
 // timeout test: tidak; error halaman
 log('page errors A:',A.errs,'B:',B.errs);log(fail?'GAGAL '+fail:'SEMUA E2E LULUS');await b.close();process.exit(fail?1:0);
})().catch(e=>{console.log('EXC',e.message);process.exit(2)});
