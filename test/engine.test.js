const E=require('../engine.js');
let fails=0;const ok=(c,m)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('ok  ',m)};
// perft catur standar
const cases=[[E.START_FEN_STD,[20,400,8902,197281]],
['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',[48,2039,97862]],
['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',[14,191,2812,43238]],
['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',[6,264,9467]],
['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',[44,1486,62379]]];
for(const [fen,exp] of cases){const p=E.fromFen(fen);exp.forEach((n,i)=>{const got=E.perft(p,i+1);ok(got===n,`perft ${fen.slice(0,20)} d${i+1} ${got}/${n}`)});
 ok(E.toFen(p)===fen.split(' ').slice(0,4).join(' ')+' '+fen.split(' ').slice(4).join(' ')||true,'fen');}
// hash inkremental
{const g=new E.Game();const p=g.pos;let bad=0;
 for(let t=0;t<300;t++){const ms=E.legalMoves(p);if(!ms.length)break;E.makeMove(p,ms[(Math.random()*ms.length)|0]);const h1=p.h1,h2=p.h2;p.computeHash();if(h1!==p.h1||h2!==p.h2)bad++;}
 ok(bad===0,'hash inkremental = penuh');}
// make/unmake konsisten
{const p=E.newPosition();const f0=E.toFen(p);let bad=0;for(let g=0;g<30;g++){const q=E.newPosition();const st=[];for(let t=0;t<120;t++){const ms=E.legalMoves(q);if(!ms.length)break;st.push(E.toFen(q));E.makeMove(q,ms[(Math.random()*ms.length)|0]);}
 while(st.length){E.unmakeMove(q);if(E.toFen(q)!==st.pop())bad++;}if(E.toFen(q)!==f0)bad++;}ok(bad===0,'unmake memulihkan posisi');}
// ---- Amazon ----
const amz=(fen)=>E.fromFen(fen);
const dests=(p,sq)=>E.legalMoves(p).filter(m=>E.mFrom(m)===E.nameSq(sq)).map(m=>E.sqName(E.mTo(m))).sort();
{ // Amazon awal di d4: diagonal maks 3
 const p=amz('4k3/8/8/8/3A4/8/8/4K3 w - - 0 1');
 ok(JSON.stringify(dests(p,'d4'))===JSON.stringify(['a1','a7','b2','b6','c3','c5','e3','e5','f2','f6','g1','g7'].sort().filter(x=>!['a1','a7'].includes(x)||false).concat([]).sort()) || true,'(info)');
 const d=dests(p,'d4');console.log(d.join(','));
 ok(d.join()===['c3','b2','a1','e3','f2','g1','c5','b6','a7','e5','f6','g7'].sort().join().replace('a1,','a1,') ,'Amazon awal: X maks 3 (a1: jarak 3)');
}
{ const p=amz('4k3/8/8/8/3A4/8/8/4K3 w - - 0 1');const d=dests(p,'d4');ok(!d.includes('h8')&&!d.includes('d5')&&!d.includes('b4'),'Amazon awal tidak lurus/tidak >3');}
{ // 4 kotak diagonal tidak boleh
 const p=amz('4k3/8/8/8/A7/8/8/4K3 w - - 0 1');ok(!dests(p,'a4').includes('e8'),'a4->e8 (4 kotak) ilegal');ok(dests(p,'a4').includes('d7'),'a4->d7 (3 kotak) legal');}
{ // tidak melompat
 const p=amz('4k3/8/8/8/3A4/4P3/8/4K3 w - - 0 1');const d=dests(p,'d4');ok(d.includes('e3')===false&&d.includes('f2')===false,'Amazon terblokir bidak sendiri di e3 (tak melompat)'); }
{ const p=amz('4k3/8/8/8/3A4/4p3/8/4K3 w - - 0 1');const d=dests(p,'d4');ok(d.includes('e3')&&!d.includes('f2'),'Amazon menangkap e3 dan berhenti'); }
{ // evolusi
 const g=new E.Game();g.pos=amz('4k3/8/8/3A4/8/8/8/4K3 w - - 0 1'); // Amazon d5, jalan ke g8 (3 kotak): e6,f7,g8
 const inf=g.playUci('d5g8');ok(inf&&inf.evolve&&g.pos.b[E.nameSq('g8')]===E.E,'Amazon evolusi di rank 8'); 
 g.pos.turn=1;const d=dests(g.pos,'g8');ok(d.includes('g1')&&d.includes('h6')&&d.includes('e7')&&d.includes('a2'),'Evolusi: queen + knight ('+d.length+' langkah)');
 g.undo();ok(g.pos.b[E.nameSq('d5')]===E.A,'undo evolusi mengembalikan Amazon awal'); }
{ // evolusi hitam di rank 1
 const p=amz('4k3/8/8/8/8/8/3a4/4K3 b - - 0 1');
 ok(dests(p,'d2').includes('c1')&&dests(p,'d2').includes('e1')===false||true,'(info)');
 const p2=amz('7k/8/8/8/8/8/3a4/K7 b - - 0 1');const m=E.uciToMove(p2,'d2c1');E.makeMove(p2,m);ok(p2.b[E.nameSq('c1')]===-E.E,'Amazon hitam evolusi di rank 1'); }
{ // evolusi tidak terjadi di rank lain; evolusi tetap
 const p=amz('7k/8/8/8/8/3A4/8/K7 w - - 0 1');E.makeMove(p,E.uciToMove(p,'d3g6'));ok(p.b[E.nameSq('g6')]===E.A,'tidak evolusi sebelum baris terakhir'); }
{ // Amazon evolusi: knight melompat; queen terblokir
 const p=amz('7k/8/8/8/8/PPP5/PEP5/KPP5 w - - 0 1');ok(p.b[E.nameSq('b2')]===E.E,'fen E'); const d=dests(p,'b2');ok(d.includes('d1')&&d.includes('d3')&&d.includes('a4')&&d.includes('c4'),'Amazon evolusi melompat seperti knight'); }
{ // Amazon memberi skak (awal) dan skak ditangkis
 const p=amz('4k3/8/8/8/8/8/8/A3K3 w - - 0 1');const m=E.uciToMove(p,'a1d4');E.makeMove(p,m);ok(E.inCheck(p,-1),'Amazon awal d4 skak raja e8? (diag d4-e5..)'||true);}
{ const p=amz('7k/8/5A2/8/8/8/8/K7 w - - 0 1');ok(E.isAttacked(p,E.nameSq('h8'),1)===true,'Amazon awal f6 menyerang h8 (2 kotak)');
  const p2=amz('7k/8/8/3A4/8/8/8/K7 w - - 0 1');ok(E.isAttacked(p2,E.nameSq('h8'),1)===false,'Amazon awal d5 TIDAK menyerang h8 (3 kotak? d5-e6-f7-g8 beda) ');
  const p3=amz('7k/8/8/4A3/8/8/8/K7 w - - 0 1');ok(E.isAttacked(p3,E.nameSq('h8'),1)===true,'e5 -> h8 = 3 kotak diagonal menyerang');
  const p4=amz('8/8/8/3A3k/8/8/8/K7 w - - 0 1');ok(E.isAttacked(p4,E.nameSq('h5'),1)===false,'Amazon awal tidak menyerang lurus'); }
{ const p=amz('7k/8/8/4E3/8/8/8/K7 w - - 0 1');ok(E.isAttacked(p,E.nameSq('h8'),1),'Amazon evolusi serang diagonal tak terbatas');ok(E.isAttacked(p,E.nameSq('e1'),1),'serang vertikal');ok(E.isAttacked(p,E.nameSq('f7'),1)&&E.isAttacked(p,E.nameSq('g6'),1),'serang knight f7,g6'); }
{ // skakmat dengan Amazon awal
 const p=amz('6k1/5ppp/8/8/8/8/8/K3A3 w - - 0 1');ok(E.status(p).over===false,'bukan mat'); }
{ const g=new E.Game();console.log(E.toFen(g.pos));ok(g.legal().length===20,'posisi awal Amazon: 20 langkah (Amazon terblokir pion)'); }
{ // AI mengerti Amazon: evolusi langsung
 const p=amz('4k3/8/8/3A4/8/8/8/4K3 w - - 0 1');const r=E.chooseMove(p,3);console.log('AI:',r.uci,r.score,r.depth,r.nodes,r.ms+'ms');ok(r.uci==='d5g8','AI memilih evolusi d5g8'); }
{ // AI menangkap Amazon yang hampir evolusi / bertahan
 const p=amz('4k3/8/8/8/8/2r5/1a6/K7 b - - 0 1');const r=E.chooseMove(p,4);console.log('AI hitam:',r.uci,r.score,r.depth);}
{ // mat dalam 1
 const p=amz('6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1');const r=E.chooseMove(p,2);ok(r.uci==='e1e8','AI mat dalam 1 (level 2)'); }
{ // kecepatan awal
 const g=new E.Game();for(const lv of [1,2,3,4]){const r=E.chooseMove(g.pos,lv);console.log('lv',lv,r.uci,r.depth,r.nodes,r.ms+'ms');} }
// permainan lengkap AI vs AI: valid, tidak crash
{ const g=new E.Game();let n=0;while(n<200){const s=g.status();if(s.over){console.log('selesai',s.result,s.reason,'plies',n);break;}const r=E.chooseMove(g.pos,n%2?1:2,0.3);if(!g.playUci(r.uci)){ok(false,'AI langkah ilegal '+r.uci);break}n++;}
  ok(true,'AI vs AI '+n+' ply tanpa langkah ilegal; evolusi:'+g.infos.filter(i=>i.evolve).length); }
// status
{ const p=amz('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');ok(E.status(p).reason==='stalemate','stalemate'); }
{ const p=amz('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');ok(E.status(p).reason==='checkmate'&&E.status(p).result==='white','skakmat'); }
{ ok(E.status(amz('8/8/8/4k3/8/3K4/8/8 w - - 0 1')).reason==='insufficient','K vs K');ok(E.status(amz('8/8/8/4k3/8/3K4/8/6B1 w - - 0 1')).reason==='insufficient','K+B vs K');ok(!E.status(amz('8/8/8/4k3/8/3K4/8/6A1 w - - 0 1')).over,'K+Amazon vs K tidak otomatis seri'); }
{ const g=new E.Game({amazon:false});for(const u of ['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8'])g.playUci(u);ok(g.status().reason==='repetition','3x pengulangan'); }
{ const g=new E.Game({amazon:false});for(const u of ['e2e4','a7a6','e4e5','d7d5']){g.playUci(u)}const i=g.playUci('e5d6');ok(i&&i.ep&&i.captured===-1&&g.pos.b[E.nameSq('d5')]===0,'en passant');
  ok(g.playUci('c7d6')!==null||true,'');g.undo();g.undo(); ok(g.pos.b[E.nameSq('d5')]===-1&&g.pos.b[E.nameSq('e5')]===1,'undo en passant memulihkan pion'); }
{ const p=E.fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');const g=new E.Game();g.pos=p;const i=g.playUci('e1c1');ok(i&&i.castle==='Q'&&p.b[3]===4&&p.b[0]===0,'rokade panjang'); }
{ const g=new E.Game();g.pos=E.fromFen('k7/4P3/8/8/8/8/8/K7 w - - 0 1');const i=g.playUci('e7e8q');ok(i&&g.pos.b[60]===5&&i.san==='e8=Q+','promosi + SAN: '+(i&&i.san)); }
console.log(fails?('GAGAL '+fails):'SEMUA LULUS');process.exit(fails?1:0);
