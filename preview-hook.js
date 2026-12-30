// Injected into previewed pages: reports logs, errors and failed requests to the editor
(()=>{
  const RE=/\/preview\/[a-f0-9]+\/([^?#\s)]+?)(?:[?#][^:]*)?:(\d+):\d+/;
  const clean=p=>decodeURIComponent(p);
  const page=clean(location.pathname.replace(/^\/preview\/[a-f0-9]+\//,'')), project=page.includes('/')?page.split('/')[0]:'(root)';
  const send=(l,t)=>parent.postMessage({l,t:String(t).slice(0,2000)},'*');
  const where=stack=>{for(const s of String(stack).split('\n')){const m=!s.includes('__hook.js')&&s.match(RE);if(m)return [clean(m[1]),m[2]];}return [page,'?'];};
  const app=(level,msg,[file,line])=>send(level,`${file} / ${level} / line ${line} / ${msg}`);
  const text=v=>{if(v instanceof Error)return v.name+': '+v.message;if(typeof v!=='object'||v===null)return String(v);try{return JSON.stringify(v)}catch{return String(v)}};
  for(const k of ['log','info','warn','error']){const old=console[k].bind(console);console[k]=(...a)=>{old(...a);app(k,a.map(text).join(' '),where(new Error().stack));};}
  addEventListener('error',e=>{
    const el=e.target;
    if(el&&el!==window&&(el.src||el.href)) return app('error','Failed to load '+(el.getAttribute('src')||el.getAttribute('href')),[page,'?']);
    const m=(e.filename+':'+e.lineno+':0').match(RE);app('error',e.message,m?[clean(m[1]),m[2]]:[page,e.lineno||'?']);
  },true);
  addEventListener('unhandledrejection',e=>app('error','Unhandled promise: '+text(e.reason),where(e.reason&&e.reason.stack)));
  const api=(url,msg)=>{const u=new URL(url,location.href);send('error',`${project} / ${u.origin===location.origin?'local file':u.host} / error / ${msg} (${u.pathname})`);};
  if(window.fetch){const real=window.fetch.bind(window);window.fetch=async(input,opt)=>{
    const url=input&&input.url||String(input);
    try{const r=await real(input,opt);if(!r.ok)r.clone().text().then(b=>api(url,`${r.status} ${r.statusText} ${b.slice(0,300)}`),()=>api(url,r.status));return r;}
    catch(e){api(url,'Request failed (network or CORS): '+e.message);throw e;}
  };}
  if(window.XMLHttpRequest){const open=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,url,...rest){
    this.addEventListener('loadend',()=>{if(this.status===0||this.status>=400)api(url,this.status?this.status+' '+this.statusText:'Request failed (network or CORS)');});
    return open.call(this,m,url,...rest);};}
})();
