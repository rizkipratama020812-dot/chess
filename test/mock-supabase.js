// Pengganti supabase-js untuk uji: rpc -> /rpc/<fn> (SQL asli), channel -> BroadcastChannel antar tab (meniru Realtime broadcast+presence).
(function(){
  const bcs={};
  function createClient(url,key){
    const client={
      async rpc(fn,args){try{const r=await fetch('/rpc/'+fn,{method:'POST',body:JSON.stringify(args)});const j=await r.json();if(!r.ok)return{data:null,error:{message:j.message}};return{data:j,error:null}}catch(e){return{data:null,error:{message:'Failed to fetch'}}}},
      channel(name,opts){
        const key=(opts&&opts.config&&opts.config.presence&&opts.config.presence.key)||Math.random().toString(36).slice(2);
        const bc=new BroadcastChannel('mock:'+name);const handlers={};const ps={};let myPresence=null,subscribed=false;
        const ch={
          on(type,filter,cb){(handlers[type+':'+(filter.event)]=handlers[type+':'+(filter.event)]||[]).push(cb);return ch},
          subscribe(cb){subscribed=true;setTimeout(()=>{cb&&cb('SUBSCRIBED');bc.postMessage({k:'pq',from:key});},30);return ch},
          send(m){bc.postMessage({k:'b',ev:m.event,p:m.payload,from:key});return Promise.resolve('ok')},
          track(p){myPresence=p;ps[key]=[p];bc.postMessage({k:'pr',from:key,p});fire();return Promise.resolve('ok')},
          presenceState(){return Object.assign({},ps)},
          _close(){if(myPresence)bc.postMessage({k:'pl',from:key});bc.close()}
        };
        function fire(){(handlers['presence:sync']||[]).forEach(f=>f())}
        bc.onmessage=e=>{const d=e.data;if(d.from===key)return;
          if(d.k==='b'){(handlers['broadcast:'+d.ev]||[]).forEach(f=>f({payload:d.p}))}
          else if(d.k==='pr'){ps[d.from]=[d.p];fire()}
          else if(d.k==='pl'){delete ps[d.from];fire()}
          else if(d.k==='pq'&&myPresence){bc.postMessage({k:'pr',from:key,p:myPresence})}};
        window.addEventListener('beforeunload',()=>{if(myPresence)bc.postMessage({k:'pl',from:key})});
        return ch;
      },
      removeChannel(ch){ch._close()}
    };
    return client;
  }
  window.supabase={createClient};
})();
