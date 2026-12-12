const {chromium}=require('playwright');const fs=require('fs');
const mock=fs.readFileSync(__dirname+'/mock-supabase.js','utf8');let fail=0;const ok=(c,m)=>{if(!c)fail++;console.log(c?'ok  ':'FAIL',m)};
(async()=>{
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:780}});
 await ctx.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"window.CHESS_CONFIG={SUPABASE_URL:'http://x',SUPABASE_ANON_KEY:'k'}"}));
 await ctx.route('**/cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'text/javascript',body:mock}));
 async function mk(name){const p=await ctx.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));
   await p.addInitScript(n=>{const g=Storage.prototype.getItem,s=Storage.prototype.setItem,d=Storage.prototype.removeItem;const k=x=>x.startsWith('chess.')?n+'|'+x:x;
     Storage.prototype.getItem=function(x){return g.call(this,k(x))};Storage.prototype.setItem=function(x,v){return s.call(this,k(x),v)};Storage.prototype.removeItem=function(x){return d.call(this,k(x))};
     if(!g.call(localStorage,n+'|chess.name')){s.call(localStorage,n+'|chess.name',JSON.stringify(n));s.call(localStorage,n+'|chess.pid',JSON.stringify(n+'-'+Math.random().toString(36).slice(2)+'xxxx'))}},name);
   await p.goto('http://localhost:8765/');await p.waitForTimeout(800);return p}
 // ---- intro + jangan tampilkan lagi ----
 const A=await mk('Alice');
 ok(await A.isVisible('#intro'),'intro tampil di kunjungan pertama');
 await A.click('#btn-intro-never');await A.waitForTimeout(600);ok(!(await A.isVisible('#intro')),'intro tertutup');
 await A.reload();await A.waitForTimeout(800);ok(!(await A.isVisible('#intro')),'intro tidak muncul lagi setelah "Jangan tampilkan lagi"');
 // ---- latihan: waktu FIDE + chat AI ----
 await A.click('.mode[data-mode=practice]');ok((await A.locator('#tc-list button').count())===6,'pilihan waktu kembali (6 kartu termasuk tanpa batas)');
 await A.click('#ai-color button[data-v=w]');await A.click('#btn-setup-go');await A.waitForTimeout(700);
 ok((await A.textContent('#g-sub')).includes('FIDE 15+10'),'waktu otomatis FIDE: '+await A.textContent('#g-sub'));
 ok((await A.textContent('#bot-clock')).trim()==='15:00','jam 15:00');
 await A.click('#act-chat');await A.waitForTimeout(1500);
 const ask=async(t)=>{await A.fill('#chat-input',t);await A.press('#chat-input','Enter');await A.waitForTimeout(900);await A.waitForFunction(()=>document.querySelector('#chat-typing').classList.contains('hidden'),null,{timeout:8000});return await A.evaluate(()=>[...document.querySelectorAll('#chat-log .msg.them p')].pop().textContent)};
 let r;
 r=await ask('halo');console.log('  halo ->',r);ok(r.length>5,'AI menjawab sapaan');await A.waitForTimeout(800);
 r=await ask('apa itu amazon?');console.log('  amazon ->',r);ok(/diagonal/.test(r),'AI menjelaskan Amazon');await A.waitForTimeout(800);
 r=await ask('siapa yang unggul?');console.log('  unggul ->',r);ok(/seimbang|unggul/.test(r),'AI menilai posisi');await A.waitForTimeout(800);
 r=await ask('kasih saran langkah');console.log('  saran ->',r);ok(/[a-hNBRQKA]/.test(r)&&r.length>8,'AI memberi saran langkah');await A.waitForTimeout(800);
 r=await ask('sisa waktu?');console.log('  waktu ->',r);ok(/14:|15:/.test(r),'AI menyebut sisa waktu');
 await A.screenshot({path:'test/shots/chat_ai.png'});
 await A.click('#chat-close');
 // tidak ada animasi mengambang: pilih bidak
 const box=await A.locator('#board').boundingBox();await A.mouse.click(box.x+4.5*box.width/8,box.y+6.5*box.height/8);await A.waitForTimeout(300);
 ok((await A.evaluate(()=>{const e=document.querySelector('.pc.sel');return e?getComputedStyle(e).animationName:'none'}))==='none','bidak terpilih tidak beranimasi melayang');
 // ---- online chat ----
 const B=await mk('Bobby');await B.click('#btn-intro-never');
 await A.evaluate(()=>CHESS_DEBUG.Modes.stopSearch&&0);
 await A.click('#btn-game-back');await A.waitForTimeout(600);
 for(const p of [A,B]){await p.click('.mode[data-mode=casual]');await p.click('#btn-setup-go')}
 await A.waitForFunction(()=>CHESS_DEBUG.G.active&&CHESS_DEBUG.G.online,null,{timeout:15000});await B.waitForFunction(()=>CHESS_DEBUG.G.active&&CHESS_DEBUG.G.online,null,{timeout:15000});
 ok((await A.textContent('#g-sub')).includes('FIDE 15+10'),'online juga FIDE 15+10');
 await A.click('#act-chat');await A.fill('#chat-input','Halo Bobby, siap?');await A.press('#chat-input','Enter');
 await B.waitForTimeout(800);
 ok(await B.isVisible('#chat-badge'),'lawan melihat badge pesan baru');
 await B.click('#act-chat');await B.waitForTimeout(400);
 ok((await B.textContent('#chat-log')).includes('Halo Bobby, siap?'),'pesan sampai ke lawan real-time');
 await B.fill('#chat-input','<b>siap</b> GG');await B.press('#chat-input','Enter');await A.waitForTimeout(700);
 const t=await A.textContent('#chat-log');ok(t.includes('siap')&&!t.includes('<b>'),'balasan masuk & HTML dibersihkan');
 await B.screenshot({path:'test/shots/chat_on.png'});
 console.log('errs',A.errs,B.errs);console.log(fail?'GAGAL '+fail:'SEMUA LULUS');await b.close();process.exit(fail)})().catch(e=>{console.log('EXC',e.message);process.exit(2)});
