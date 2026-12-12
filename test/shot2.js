const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:780}});const p=await ctx.newPage();
 await p.goto('http://localhost:8765/');await p.waitForTimeout(500);await p.click('#btn-intro');await p.waitForTimeout(700);await p.screenshot({path:'test/shots/a.png'});
 await p.click('.mode[data-mode=practice]');await p.click('#btn-setup-go');await p.waitForTimeout(900);await p.screenshot({path:'test/shots/b.png'});
 console.log(JSON.stringify(await p.evaluate(()=>{const r=e=>document.querySelector(e).getBoundingClientRect();return {bar:r('#s-game .bar').top,act:r('#actions').bottom,vh:innerHeight}})));
 await p.setViewportSize({width:1280,height:800});await p.waitForTimeout(500);await p.screenshot({path:'test/shots/c.png'});await b.close()})();
