const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await (await b.newContext({viewport:{width:390,height:780}})).newPage();
 await p.goto('http://localhost:8765/');await p.waitForTimeout(3900);await p.screenshot({path:'test/shots/x1.png'});
 await p.click('#btn-intro');await p.waitForTimeout(900);await p.screenshot({path:'test/shots/x2.png'});
 await p.click('.mode[data-mode=practice]');await p.waitForTimeout(700);await p.screenshot({path:'test/shots/x3.png'});await b.close()})();
