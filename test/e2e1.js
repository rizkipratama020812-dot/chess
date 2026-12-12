const {chromium}=require('playwright');const fs=require('fs');
const mock=fs.readFileSync(__dirname+'/mock-supabase.js','utf8');
(async()=>{
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:800},deviceScaleFactor:1});
 await ctx.addInitScript(()=>{window.CHESS_CONFIG={SUPABASE_URL:'http://x',SUPABASE_ANON_KEY:'k'}});
 await ctx.addInitScript(mock);
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push('PE '+e.message));p.on('console',m=>{if(m.type()==='error')errs.push('CE '+m.text())});
 await p.goto('http://localhost:8765/');await p.waitForTimeout(800);
 await p.screenshot({path:'test/shots/menu.png'});
 await p.click('.mode[data-mode=practice]');await p.waitForTimeout(300);
 await p.click('#ai-levels button[data-v="2"]');await p.click('#ai-color button[data-v="w"]');
 await p.screenshot({path:'test/shots/setup.png'});
 await p.click('#btn-setup-go');await p.waitForTimeout(600);
 // klik e2 -> e4
 const box=await p.locator('#board').boundingBox();const sq=(f,r)=>({x:box.x+(f+.5)*box.width/8,y:box.y+(7-r+.5)*box.height/8});
 let s=sq(4,1);await p.mouse.click(s.x,s.y);await p.waitForTimeout(150);await p.screenshot({path:'test/shots/sel.png'});
 s=sq(4,3);await p.mouse.click(s.x,s.y);await p.waitForTimeout(2500);
 const mv=await p.evaluate(()=>CHESS_DEBUG.G.game.moves.slice());console.log('moves',mv);
 // drag d2->d4
 let a=sq(3,1),c=sq(3,3);await p.mouse.move(a.x,a.y);await p.mouse.down();await p.mouse.move(a.x,a.y-30,{steps:4});await p.mouse.move(c.x,c.y,{steps:6});await p.mouse.up();await p.waitForTimeout(2500);
 console.log('moves',await p.evaluate(()=>CHESS_DEBUG.G.game.moves.slice()));
 await p.screenshot({path:'test/shots/game.png'});
 // undo
 await p.click('#act-undo');await p.waitForTimeout(400);console.log('after undo',await p.evaluate(()=>CHESS_DEBUG.G.game.moves.length));
 // resign
 await p.click('#act-resign');await p.waitForTimeout(300);await p.click('#sheet .btn.danger');await p.waitForTimeout(1200);
 await p.screenshot({path:'test/shots/result.png'});
 console.log('over',await p.evaluate(()=>CHESS_DEBUG.G.over));
 // desktop
 await p.setViewportSize({width:1280,height:800});await p.click('#sheet [data-a=view]');await p.waitForTimeout(300);await p.screenshot({path:'test/shots/desk.png'});
 console.log('ERRORS',errs);await b.close();
})();
