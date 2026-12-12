const {chromium}=require('playwright');
(async()=>{
 const b=await chromium.launch();const p=await (await b.newContext({viewport:{width:390,height:800}})).newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8765/');await p.waitForTimeout(600);await p.click('#btn-intro-never').catch(()=>{});await p.waitForTimeout(500);
 await p.click('.mode[data-mode=practice]');await p.click('#ai-color button[data-v="w"]');await p.click('#btn-setup-go');await p.waitForTimeout(600);
 await p.evaluate(()=>{const {G,Game,BV}=CHESS_DEBUG;G.game.pos=ChessEngine.fromFen('4k3/8/8/3A4/8/8/8/4K3 w - - 0 1');G.game.moves=[];G.game.sans=[];G.game.infos=[];Game.computeLegal();BV.render(G.game.pos);Game.refresh();});
 const box=await p.locator('#board').boundingBox();const sq=(f,r)=>({x:box.x+(f+.5)*box.width/8,y:box.y+(7-r+.5)*box.height/8});
 let a=sq(3,4),c=sq(6,7);await p.mouse.click(a.x,a.y);await p.waitForTimeout(200);await p.screenshot({path:'test/shots/amz_sel.png'});
 await p.mouse.click(c.x,c.y);await p.waitForTimeout(700);await p.screenshot({path:'test/shots/evo1.png'});
 await p.waitForTimeout(1500);await p.screenshot({path:'test/shots/evo2.png'});
 console.log('piece g8',await p.evaluate(()=>CHESS_DEBUG.G.game.pos.b[62]),'san',await p.evaluate(()=>CHESS_DEBUG.G.game.sans.join(' ')));
 // timeout
 await p.evaluate(()=>{CHESS_DEBUG.G.clk[CHESS_DEBUG.G.game.pos.turn]=300;CHESS_DEBUG.G.turnStart=Date.now()});await p.waitForTimeout(2500);
 console.log('over',await p.evaluate(()=>JSON.stringify(CHESS_DEBUG.G.result)));
 console.log('errs',errs);await b.close()})();
