const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:800}});const p=await ctx.newPage();
 await p.goto('http://localhost:8765/');await p.waitForTimeout(600);await p.screenshot({path:'test/shots/i0.png'});
 await p.waitForTimeout(3300);await p.screenshot({path:'test/shots/i1.png'});
 await p.click('#btn-intro');await p.waitForTimeout(900);await p.screenshot({path:'test/shots/n_menu.png'});
 await p.click('.mode[data-mode=practice]');await p.click('#btn-setup-go');await p.waitForTimeout(900);await p.screenshot({path:'test/shots/n_game.png'});
 await p.setViewportSize({width:1280,height:800});await p.waitForTimeout(400);await p.screenshot({path:'test/shots/n_desk.png'});
 await b.close()})();
