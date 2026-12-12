// Server uji: file statis + endpoint /rpc/<fn> yang menjalankan FUNGSI SQL ASLI di Postgres lokal (meniru PostgREST).
const http=require('http'),fs=require('fs'),path=require('path'),{execFile}=require('child_process');
const ROOT=path.join(__dirname,'..'),PORT=+process.env.PORT||8765;
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.json':'application/json'};
const SIG={chess_upsert_player:['p_id','p_name','p_avatar'],chess_leaderboard:['p_id','p_limit'],chess_create_room:['p_id','p_color','p_tc_min','p_tc_inc','p_variant'],chess_join_room:['p_id','p_code'],chess_get_room:['p_id','p_code'],chess_cancel_room:['p_id','p_code'],chess_save_state:['p_id','p_code','p_moves','p_w_ms','p_b_ms'],chess_find_match:['p_id','p_mode','p_tc_min','p_tc_inc'],chess_cancel_match:['p_id'],chess_report_result:['p_id','p_code','p_result','p_reason'],chess_request_rematch:['p_id','p_code']};
function rpc(fn,args){return new Promise(res=>{const names=SIG[fn];if(!names)return res({status:404,body:{message:'no fn'}});
  const vars=[];const params=names.filter(n=>args[n]!==undefined).map((n,i)=>{vars.push('-v',`a${i}=${String(args[n])}`);return `${n} => :'a${i}'`});
  const sql=`select ${fn}(${params.join(',')});`;
  const p=execFile('psql',['-h','/tmp/pgtest','-p','5439','-U','postgres','-d','t','-At','-X',...vars],{timeout:8000},(err,out,errout)=>{
    if(err){const m=/ERROR:\s+([A-Z_]+)/.exec(errout)||/ERROR:\s+(.*)/.exec(errout);return res({status:400,body:{message:m?m[1].trim():'ERR',details:errout}})}
    const t=out.trim();res({status:200,body:t?JSON.parse(t):null})});p.stdin.end(sql)})}
http.createServer((req,res)=>{
  if(req.url.startsWith('/rpc/')){let b='';req.on('data',d=>b+=d);req.on('end',async()=>{const r=await rpc(req.url.slice(5).split('?')[0],JSON.parse(b||'{}'));res.writeHead(r.status,{'content-type':'application/json'});res.end(JSON.stringify(r.body))});return}
  let f=decodeURIComponent(req.url.split('?')[0]);if(f==='/')f='/index.html';
  const fp=path.join(ROOT,f);if(!fp.startsWith(ROOT)||!fs.existsSync(fp)||fs.statSync(fp).isDirectory()){res.writeHead(404);return res.end('nf')}
  res.writeHead(200,{'content-type':MIME[path.extname(fp)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(fp).pipe(res);
}).listen(PORT,()=>console.log('serve',PORT));
