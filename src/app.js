import {basicSetup,EditorView} from 'codemirror';
import {keymap,ViewPlugin,Decoration,WidgetType,MatchDecorator} from '@codemirror/view';
import {EditorState,Prec} from '@codemirror/state';
import {indentWithTab,indentMore,undo,redo,cursorCharLeft,cursorCharRight,cursorLineUp,cursorLineDown,cursorLineStart,cursorLineEnd} from '@codemirror/commands';
import {snippet,acceptCompletion} from '@codemirror/autocomplete';
import {openSearchPanel,closeSearchPanel,searchPanelOpen} from '@codemirror/search';
import {oneDark} from '@codemirror/theme-one-dark';
import {html} from '@codemirror/lang-html';
import {css} from '@codemirror/lang-css';
import {javascript} from '@codemirror/lang-javascript';
import {json} from '@codemirror/lang-json';
import {markdown} from '@codemirror/lang-markdown';
import {python} from '@codemirror/lang-python';
import {php} from '@codemirror/lang-php';
import expand,{extract} from 'emmet';

const $=s=>document.querySelector(s);
const el=(tag,text,click)=>{const e=document.createElement(tag);e.textContent=text;if(click)e.onclick=click;return e;};
let token=localStorage.getItem('token')||'', active=null, timer, previewKey='';
const tabs=new Map(), opened=new Set();
let proj=localStorage.getItem('proj')||'';
function dialog(title,value,okText='OK',noText='Cancel'){return new Promise(done=>{
  const f=$('#dlg'),box=f.firstElementChild,input=value===undefined?null:el('input',''),ok=el('button',okText),no=el('button',noText);
  const end=r=>{f.hidden=true;done(r);};no.type='button';no.onclick=()=>end(null);ok.className='go';
  if(input)input.value=value;
  box.replaceChildren(el('b',title),...(input?[input]:[]),ok,no);
  f.onsubmit=e=>{e.preventDefault();end(input?input.value.trim():true);};f.hidden=false;input?.focus();
});}
const ask=async(title,value='')=>(await dialog(title,value))||'';
const yes=async title=>!!(await dialog(title));
const P={reload:'M20 11a8 8 0 10-2 6M20 4v7h-7',dots:'M12 5h.01M12 12h.01M12 19h.01',newfile:'M6 3h8l5 5v13H6zM14 3v5h5M12.5 11v6M9.5 14h6',newdir:'M4 5h6l2 3h8v11H4zM12 11v6M9 14h6',import:'M12 3v12M7 10l5 5 5-5M4 20h16',rename:'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',trash:'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',close:'M6 6l12 12M18 6L6 18',menu:'M3 6h18M3 12h18M3 18h18',play:'M7 4l13 8-13 8z',term:'M4 6l6 6-6 6M12 19h8',files:'M4 4h6l2 3h8v13H4z',search:'M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5',settings:'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',file:'M6 3h8l5 5v13H6zM14 3v5h5'};
const svg=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></svg>`;
const img=(key,fallback='file')=>{const i=new Image();i.className='ic'+(key==='md'||key==='github'?' inv':'');i.alt='';i.src=`ic-${key}.svg`;i.onerror=()=>{const s=document.createElement('span');s.innerHTML=svg(fallback);i.replaceWith(s);};return i;};
const fileIcon=n=>img({htm:'html',mjs:'js',cjs:'js'}[ext(n)]||ext(n));
const langs={html,css,js:javascript,ts:()=>javascript({typescript:true}),json,md:markdown,py:python,php};
const ext=n=>n.split('.').pop();
const status=t=>$('#status').textContent=t;
const store=(k,v)=>{try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{status('Draft storage is full')}};

async function api(url,opts={}){
  const r=await fetch(url,{...opts,headers:{'x-token':token,...opts.headers}});
  if(!r.ok) throw Error(await r.text()); return r;
}
const q=(route,p,more='')=>`/api/${route}?p=${encodeURIComponent(p)}${more}`;
const guard=fn=>(...a)=>Promise.resolve(fn(...a)).catch(e=>status(e.message));

function emmet(v){
  const e=ext(active||''); if(e!=='html'&&e!=='css') return false;
  const {from,empty}=v.state.selection.main; if(!empty) return false;
  const line=v.state.doc.lineAt(from), type=e==='css'?'stylesheet':'markup';
  const found=extract(line.text,from-line.from,{type}); if(!found) return false;
  try{
    const out=expand(found.abbreviation,{type,syntax:e,options:{'output.field':(i,p)=>p?`\${${i}:${p}}`:`\${${i}}`}});
    snippet(out)(v,null,line.from+found.start,line.from+found.end);
  }catch{return false;}
  return true;
}
const tab=v=>acceptCompletion(v)||emmet(v)||indentMore(v);

function position(state,name){
  if(!name){$('#pos').textContent='';return;}
  const at=state.selection.main.head,line=state.doc.lineAt(at);
  $('#pos').textContent=`Ln ${line.number}, Col ${at-line.from+1}  ${ext(name).toUpperCase()}`;
}
const COLOR=/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b|(?:rgba?|hsla?)\([^)\n]*\)/gi;
class Swatch extends WidgetType{
  constructor(color){super();this.color=color;}
  eq(o){return o.color===this.color;}
  toDOM(v){const s=el('span','');s.className='swatch';s.style.background=this.color;
    s.onpointerdown=e=>e.preventDefault();
    s.onclick=()=>{const from=v.posAtDOM(s);openPicker({from,to:from+this.color.length});};return s;}
  ignoreEvent(){return true;}
}
const colorMarks=new MatchDecorator({regexp:COLOR,decorate:(add,from,to,m)=>{if(CSS.supports('color',m[0]))add(from,from,Decoration.widget({widget:new Swatch(m[0]),side:-1}));}});
const swatches=ViewPlugin.fromClass(class{
  constructor(v){this.marks=colorMarks.createDeco(v);}
  update(u){this.marks=colorMarks.updateDeco(u,this.marks);}
},{decorations:p=>p.marks});
const makeState=(name,doc)=>EditorState.create({doc,extensions:[
  Prec.highest(keymap.of([{key:'Tab',run:tab}])),basicSetup,keymap.of([indentWithTab]),oneDark,EditorView.lineWrapping,
  langs[ext(name)]?.()||[],
  /^(css|html?|js|ts|svg|json)$/.test(ext(name))?swatches:[],
  EditorView.updateListener.of(u=>{if(u.selectionSet||u.docChanged)position(u.state,name);if(u.docChanged){store('draft:'+name,u.state.doc.toString());clearTimeout(timer);timer=setTimeout(()=>save(name),800);renderTabs();}})
]});
const view=new EditorView({parent:$('#editor'),state:EditorState.create({extensions:[oneDark,EditorState.readOnly.of(true)]})});
const stateOf=n=>n===active?view.state:tabs.get(n).state;
const dirty=n=>stateOf(n).doc.toString()!==tabs.get(n).saved;

function save(name){
  const t=tabs.get(name); if(!t) return Promise.resolve();
  return t.queue=t.queue.then(async()=>{
    if(tabs.get(name)!==t||!dirty(name)) return;
    const text=stateOf(name).doc.toString();
    const r=await api(q('file',name),{method:'PUT',body:text,headers:{'x-mtime':t.mtime}});
    t.mtime=r.headers.get('x-mtime');t.saved=text;
    if(!dirty(name)) store('draft:'+name,null);
    status('Saved '+name);renderTabs();
  }).catch(e=>status('NOT SAVED: '+e.message));
}
function activate(name){
  if(active) tabs.get(active).state=view.state;
  active=name;store('last',name);
  view.setState(name?tabs.get(name).state:EditorState.create({extensions:[oneDark,EditorState.readOnly.of(true)]}));
  status(name||'No file open');position(view.state,name);renderTabs();
}
async function close(name){
  await save(name);
  if(dirty(name)&&!await yes('Not saved. Close anyway? A draft is kept.')) return;
  if(name===active){const next=[...tabs.keys()].find(n=>n!==name)||null;activate(next);}
  tabs.delete(name);renderTabs();
}
function renderTabs(){
  $('#tabs').replaceChildren(...[...tabs.keys()].map(n=>{
    const b=el('button',n.split('/').pop()+(dirty(n)?' ●':' ×'),()=>n===active?guard(close)(n):activate(n));
    if(n===active) b.className='on'; b.prepend(fileIcon(n),' '); return b;}));
}
async function open(name){
  if(/\.(png|jpe?g|gif|webp|ico|pdf|zip|mp3|mp4|ttf|woff2?)$/i.test(name)) return /\.(png|jpe?g|gif|webp|ico|mp3|mp4)$/i.test(name)?view_media(name):status('Binary file: hold it to export or delete');
  if(!tabs.has(name)){
    const r=await api(q('file',name)), disk=(await r.text()).replace(/\r\n/g,'\n');
    if(!tabs.has(name)){
      tabs.set(name,{state:makeState(name,disk),saved:disk,mtime:r.headers.get('x-mtime'),queue:Promise.resolve()});
      activate(name);
      const draft=localStorage.getItem('draft:'+name);
      if(draft!==null&&draft!==disk&&await yes('Restore unsaved draft of '+name+'?')) view.dispatch({changes:{from:0,to:view.state.doc.length,insert:draft}});
    }
  }
  if(active!==name) activate(name);
  $('#side').hidden=true;
}
function goto(name){proj=name;store('proj',name);return refresh();}
async function refresh(){
  const all=(await listAll()).sort(), root=$('#tree');
  if(proj&&!all.includes(proj+'/')) proj='';
  root.replaceChildren();$('#where').textContent=proj||'Projects';
  for(const id of ['newProj','impZip']) $('#'+id).hidden=!!proj;
  for(const id of ['newFile','newDir','impDir']) $('#'+id).hidden=!proj;
  const fileRow=(path,label)=>{const b=el('button','',()=>guard(open)(path));b.append(fileIcon(path),label);if(defaults[topOf(path)]===path)b.append(el('span','▶ default'));b.oncontextmenu=e=>{e.preventDefault();fileSheet(path);};return b;};
  const icon=()=>{const s=el('span','');s.innerHTML=svg('files');return s;};
  if(!proj){
    for(const n of all){
      if(/^[^/]+\/$/.test(n)){const name=n.slice(0,-1),b=el('button','',guard(()=>goto(name)));b.append(icon(),name);b.oncontextmenu=e=>{e.preventDefault();folderSheet(name);};root.append(b);}
      else if(!n.includes('/')) root.append(fileRow(n,n));
    }
    return;
  }
  root.append(el('button','‹ All projects',guard(()=>goto(''))));
  const dirs=new Map([['',root]]);
  for(const n of all.filter(n=>n.startsWith(proj+'/'))){
    const parts=n.slice(proj.length+1).split('/'), file=parts.pop(); let rel='';
    for(const d of parts){
      const parent=dirs.get(rel); rel+=d+'/';
      if(dirs.has(rel)) continue;
      const det=el('details',''),box=el('div',''),dir=proj+'/'+rel.slice(0,-1),head=el('summary','');
      det.open=opened.has(dir);det.ontoggle=()=>det.open?opened.add(dir):opened.delete(dir);
      head.append(icon(),d);head.oncontextmenu=e=>{e.preventDefault();folderSheet(dir);};
      det.append(head,box);parent.append(det);dirs.set(rel,box);
    }
    if(file) dirs.get(rel).append(fileRow(n,file));
  }
}
$('#menu').onclick=()=>{$('#side').hidden=!$('#side').hidden;guard(refresh)();};
let defaults={};
try{defaults=JSON.parse(localStorage.getItem('defaults'))||{}}catch{}
const topOf=p=>p.includes('/')?p.split('/')[0]:'';
const viewable=p=>/\.(html?|svg)$/i.test(p);
async function toggleDefault(path){
  const top=topOf(path);
  if(defaults[top]===path) delete defaults[top]; else defaults[top]=path;
  store('defaults',JSON.stringify(defaults));await refresh();
}
async function preview(){
  const top=active?topOf(active):proj, all=await listAll();
  // Open HTML/SVG wins, then the project default, then index.html
  const target=[active,defaults[top],top?top+'/index.html':'index.html'].find(n=>n&&viewable(n)&&all.includes(n));
  if(!target) return status('Hold an .html or .svg file and set it as default preview');
  for(const n of tabs.keys()) await save(n);
  previewKey=await (await api('/api/preview-key')).text();
  $('#log').textContent='';$('#logBtn').classList.remove('new');$('#preview').hidden=false;
  swapFrame(`http://${location.hostname}:${+location.port+1}/preview/${previewKey}/${target.split('/').map(encodeURIComponent).join('/')}`);
}
$('#ext').onclick=()=>window.open($('#frame').src,'_blank','noopener');
$('#play').onclick=guard(preview);$('#reload').onclick=guard(preview);
$('#close').onclick=()=>{$('#preview').hidden=true;swapFrame('');};
addEventListener('message',e=>{
  if(e.source!==$('#frame').contentWindow||!e.data?.t) return;
  const log=$('#log'),row=el('div',e.data.t+'\n');row.className=e.data.l;log.append(row);
  while(log.childElementCount>300) log.firstChild.remove();
  $('#logBtn').classList.add('new');
});

$('#logBtn').onclick=()=>{$('#console').hidden=!$('#console').hidden;$('#logBtn').classList.remove('new');};
$('#clear').onclick=()=>{$('#log').textContent='';$('#logBtn').classList.remove('new');};
$('#editor').addEventListener('pointerdown',()=>$('#side').hidden=true);

function sheet(title,items){
  $('#menuBox').replaceChildren(el('b',title),...[...items,['close','Close',()=>{}]].map(([icon,label,run])=>{
    const b=el('button','',()=>{$('#sheet').hidden=true;guard(run)();});b.innerHTML=svg(icon);b.append(label);return b;}));
  $('#sheet').hidden=false;
}
$('#sheet').onclick=e=>{if(e.target.id==='sheet')e.target.hidden=true;};
const join=(dir,n)=>dir?dir+'/'+n:n;
const listAll=async()=>(await api('/api/list')).json();
async function release(path){
  for(const n of [...tabs.keys()].filter(n=>n===path||n.startsWith(path+'/'))){
    await save(n);if(dirty(n)) throw Error('Save failed, nothing was changed: '+n);
    if(n===active) activate(null);tabs.delete(n);
  }
  renderTabs();
}
async function newFile(dir){
  dir=dir||proj;const name=await ask('New file name');if(!name)return;const p=join(dir,name),all=await listAll();
  if(all.includes(p+'/')) return status('A folder has that name');
  if(!all.includes(p)) await api(q('file',p),{method:'PUT',body:''});
  if(dir) opened.add(dir);await refresh();await open(p);
}
async function newDir(dir){dir=dir||proj;const name=await ask('New folder name');if(!name)return;await api(q('mkdir',join(dir,name)),{method:'POST'});if(dir)opened.add(dir);await refresh();}
async function rename(path){const to=await ask('New path',path);if(!to||to===path)return;await release(path);await api(q('rename',path,'&to='+encodeURIComponent(to)),{method:'POST'});await refresh();}
async function remove(path){if(!await yes('Move '+path+' to trash?'))return;await release(path);await api(q('file',path),{method:'DELETE'});await refresh();}
async function download(url,name){
  const a=el('a','');a.href=URL.createObjectURL(await (await api(url)).blob());a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function pick(dir,accept='',input='#pickFiles'){
  const box=$(input);box.value='';if(input==='#pickFiles')box.accept=accept;
  box.onchange=guard(async()=>{
    let count=0;
    for(const f of box.files){
      status('Importing '+f.name+'…');
      const url=q('import',join(dir,f.name));
      try{await api(url,{method:'POST',body:f});}
      catch(e){if(e.message!=='exists')throw e;if(!await yes('Replace '+f.name+'?'))continue;await release(join(dir,f.name));await api(url+'&replace=1',{method:'POST',body:f});}
      status('Imported '+(++count));
    }
    if(dir)opened.add(dir);await refresh();
  });
  box.click();
}
const importSheet=dir=>sheet('Import',[
  ['file','Files',()=>pick(dir)],
  ['import','Media',()=>sheet('Media',[['file','Images',()=>pick(dir,'image/*')],['play','Videos',()=>pick(dir,'video/*')],['play','Audio',()=>pick(dir,'audio/*')]])]]);
const starters={Empty:{},HTML:{'index.html':'<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My site</title>\n</head>\n<body>\n  <h1>Hello</h1>\n</body>\n</html>\n'},Node:{'index.js':"console.log('Hello');\n"},Python:{'main.py':"print('Hello')\n"},PHP:{'index.php':"<?php\necho 'Hello';\n"}};
$('#newProj').onclick=guard(async()=>{
  const name=await ask('Project name');if(!name)return;
  if(name.includes('/')||(await listAll()).some(n=>n===name||n===name+'/')) return status('Choose another name');
  sheet('Start with',Object.entries(starters).map(([label,files])=>['file',label,async()=>{
    await api(q('mkdir',name),{method:'POST'});
    for(const [n,t] of Object.entries(files)) await api(q('file',name+'/'+n),{method:'PUT',body:t});
    await goto(name);}]));
});
$('#impZip').onclick=()=>{const box=$('#pickZip');box.value='';box.onchange=guard(async()=>{
  const f=box.files[0];if(!f)return;const name=await ask('Project name',f.name.replace(/\.zip$/i,''));if(!name)return;
  status('Unzipping…');await api(q('unzip',name),{method:'POST',body:f});status('Imported '+name);await goto(name);
});box.click();};
async function view_media(name){
  const kind=/\.(mp4|webm)$/i.test(name)?'video':/\.(mp3|wav|ogg|m4a)$/i.test(name)?'audio':'img';
  const url=URL.createObjectURL(await (await api(q('file',name))).blob()),m=el(kind,''),v=$('#viewer');
  const type={svg:'image/svg+xml'}[ext(name)];m.src=type?URL.createObjectURL(new Blob([await (await fetch(url)).arrayBuffer()],{type})):url;m.controls=true;
  v.replaceChildren(m,el('button','Close',()=>{v.hidden=true;v.replaceChildren();URL.revokeObjectURL(url);}));v.hidden=false;
}
const base=p=>p.split('/').pop();
const folderSheet=dir=>sheet(base(dir),[
  ['rename','Rename',()=>rename(dir)],['newdir','New folder',()=>newDir(dir)],['newfile','New file',()=>newFile(dir)],
  ['files','Export ZIP',async()=>{for(const n of tabs.keys())await save(n);await download(q('zip',dir),base(dir)+'.zip');}],
  ['import','Import',()=>importSheet(dir)],['trash','Delete folder',()=>remove(dir)]]);
const fileSheet=path=>sheet(base(path),[
  ...(viewable(path)?[['play',defaults[topOf(path)]===path?'Remove default preview':'Set as default preview',()=>toggleDefault(path)]]:[]),
  ['rename','Rename file',()=>rename(path)],
  ['import','Export file',async()=>{if(tabs.has(path))await save(path);await download(q('file',path),base(path));}],
  ['trash','Delete file',()=>remove(path)]]);
$('#newFile').onclick=guard(()=>newFile(''));$('#newDir').onclick=guard(()=>newDir(''));
$('#impDir').onclick=()=>importSheet(proj);$('#filesBtn').onclick=guard(refresh);
let cfg={font:14,wrap:true,bar:true,bg:5};
try{Object.assign(cfg,JSON.parse(localStorage.getItem('cfg')))}catch{}
function applyCfg(){const root=document.documentElement;root.style.setProperty('--fs',cfg.font+'px');root.style.setProperty('--bg',cfg.bg/100);
  document.body.classList.toggle('nowrap',!cfg.wrap);document.body.classList.toggle('nobar',!cfg.bar);view.requestMeasure();}
$('#cfg').onclick=()=>{const f=$('#settings').elements;f.font.value=cfg.font;f.wrap.checked=cfg.wrap;f.bar.checked=cfg.bar;f.bg.value=cfg.bg;$('#side').hidden=true;$('#settings').hidden=false;};
$('#settings').onsubmit=e=>{e.preventDefault();const f=e.target.elements;cfg={font:+f.font.value||14,wrap:f.wrap.checked,bar:f.bar.checked,bg:+f.bg.value};store('cfg',JSON.stringify(cfg));applyCfg();$('#settings').hidden=true;};
applyCfg();

let fullHeight=0;
const viewportHeight=()=>window.visualViewport?.height??innerHeight;
const trackHeight=()=>fullHeight=Math.max(fullHeight,viewportHeight());
trackHeight();window.visualViewport?.addEventListener('resize',trackHeight);
addEventListener('orientationchange',()=>fullHeight=0);
function showKeyboard(){view.contentDOM.blur();view.focus();}
view.contentDOM.addEventListener('click',()=>{if(viewportHeight()>fullHeight*.8)showKeyboard();});

const keys={Color:()=>openPicker(),'⌨':showKeyboard,Tab:()=>tab(view),Find:()=>openSearchPanel(view),Undo:()=>undo(view),Redo:()=>redo(view),'←':()=>cursorCharLeft(view),'→':()=>cursorCharRight(view),'↑':()=>cursorLineUp(view),'↓':()=>cursorLineDown(view),Home:()=>cursorLineStart(view),End:()=>cursorLineEnd(view)};
// Two rows filled column by column: the first four columns hold Tab, color and an arrow cluster
for(const k of ['Tab','Color','⌨','←','↑','↓','Undo','→','Redo','Find','!','<','>','/','{','}','(',')','[',']',';',':','"',"'",'=','_','-','+','.','#','Home','End']){
  const b=el('button',k,()=>{if(!active)return;keys[k]?keys[k]():view.dispatch(view.state.replaceSelection(k));if(k!=='Find'&&k!=='⌨'&&k!=='Color')view.focus();});
  b.onpointerdown=e=>e.preventDefault();if(k==='Color'){b.textContent='';b.className='color';b.ariaLabel='Color picker';}$('#keys').append(b);
}
$('#termBtn').onclick=()=>{$('#term').hidden=!$('#term').hidden;showCwd().catch(e=>status(e.message));};
async function runCmd(cmd,out=$('#out'),dir=''){out.textContent+=`$ ${cmd}\n`;
  try{for(const n of tabs.keys()) await save(n);
    const rd=(await api('/api/run'+(dir?'?dir='+encodeURIComponent(dir):''),{method:'POST',body:cmd})).body.getReader(),d=new TextDecoder();
    for(;;){const {done,value}=await rd.read();if(done)break;out.textContent=(out.textContent+d.decode(value,{stream:true})).slice(-50000);out.scrollTop=out.scrollHeight;}
  }catch(x){out.textContent+=x.message+'\n';}
  await showCwd().catch(()=>{});}
async function showCwd(){$('#cwd').textContent=await (await api('/api/cwd')).text();}
$('#run').onsubmit=e=>{e.preventDefault();const c=$('#cmd').value,t=c.trim();$('#cmd').value='';remember(t);
  if(t==='clear')$('#out').textContent='';else if(t==='fg')guard(signal)('CONT');else if(t)runCmd(c);};
const sh=s=>"'"+s.replaceAll("'","'\\''")+"'";
const project=()=>proj||null;
const w={step:0,dir:'',auth:'',token:'',name:'',email:'',repo:'',message:''};
try{Object.assign(w,JSON.parse(localStorage.getItem('gh')))}catch{}
async function wizard(){
  const box=$('#wiz'),add=(...n)=>box.append(...n);box.replaceChildren();
  let ready=()=>true;const next=el('button','Continue');next.className='go';
  const check=()=>next.disabled=!ready();
  const field=(key,label,type='text')=>{const i=el('input','');i.type=type;i.value=w[key];i.autocapitalize='off';i.oninput=()=>{w[key]=i.value.trim();check();};add(el('label',label),i);};
  if(w.step===0){
    const names=(await listAll()).filter(n=>/^[^/]+\/$/.test(n)).map(n=>n.slice(0,-1));
    if(!names.includes(w.dir))w.dir=project()||'';
    add(el('b','Choose your project'),el('button',(w.dir||'Select a project')+' ▾',()=>sheet('Projects',names.map(n=>['files',n,()=>{w.dir=n;return wizard();}]))));
    next.textContent='Start';ready=()=>w.dir;
  }else if(w.step===1){field('name','Your name');field('email','Your email','email');ready=()=>w.name&&w.email.includes('@');}
  else if(w.step===2){add(el('p','Make an empty repository on github.com, then type it here.'));field('repo','yourname/project');ready=()=>/^[\w.-]+\/[\w.-]+$/.test(w.repo);}
  else if(w.step===3){
    add(el('b','How do you sign in?'));
    for(const [key,label] of [['token','I have a token'],['ssh','I have an SSH key']]) add(el('button',(w.auth===key?'● ':'○ ')+label,()=>{w.auth=key;return wizard();}));
    if(w.auth==='token'){add(el('p','A token is not your password. Get it at github.com > Settings > Developer settings > Personal access tokens.'));field('token','Paste token','password');}
    ready=()=>w.auth==='ssh'||(w.auth==='token'&&w.token);
  }else{
    for(const n of tabs.keys()) await save(n);
    add(el('b','Files to send'),el('pre',await (await api(q('changes',w.dir))).text()));
    field('message','What did you change?');next.textContent='Push';ready=()=>w.message;
  }
  next.onclick=guard(async()=>{
    if(w.step<4){w.step++;const {name,email,repo}=w;store('gh',JSON.stringify({name,email,repo}));return wizard();}
    next.disabled=true;next.textContent='Pushing…';
    let text,ok=false;
    try{await api('/api/push',{method:'POST',body:JSON.stringify(w)});ok=true;text='Pushed to github.com/'+w.repo;w.token='';w.message='';}
    catch(e){text='Push failed. Your files are safe.\n\n'+e.message;}
    box.replaceChildren(el('pre',text),el('button',ok?'Done':'Back',()=>{if(ok){w.step=0;$('#gh').hidden=true;}else return wizard();}));
  });
  add(next);check();
  if(w.step) add(el('button','Back',()=>{w.step--;return wizard();}));
}
$('#ghBtn').onclick=guard(async()=>{w.step=0;$('#side').hidden=true;$('#gh').hidden=false;await wizard();});
$('#ghClose').onclick=()=>{w.token='';$('#gh').hidden=true;};
$('#wipe').onclick=()=>$('#out').textContent='';
for(const b of document.querySelectorAll('[data-copy]')) b.onclick=guard(async()=>{await navigator.clipboard.writeText(String(getSelection())||$('#'+b.dataset.copy).textContent);status('Copied');});
for(const g of document.querySelectorAll('.grip')){
  g.onpointerdown=e=>g.setPointerCapture(e.pointerId);
  g.onpointermove=e=>{if(!g.hasPointerCapture(e.pointerId))return;const box=$('#'+g.dataset.for),h=box.getBoundingClientRect().bottom-e.clientY;
    box.style.height=Math.max(100,Math.min(h,innerHeight*.75))+'px';};
}
for(const b of document.querySelectorAll('[data-i]')){
  const n=b.dataset.i,label=b.textContent;b.textContent='';
  if(n==='github') b.append(img('github','files'),el('span',label));
  else {b.innerHTML=svg(n);if(label)b.append(el('span',label));}
}
$('#search').onclick=guard(async()=>{const s=await ask('Search all files for');if(!s)return;
  const hits=await (await api(q('search',s))).json();
  $('#tree').replaceChildren(el('div',hits.length+' matches'),...hits.map(h=>el('button',`${h.file}:${h.line}  ${h.text}`,guard(async()=>{
    await open(h.file);const line=view.state.doc.line(Math.min(h.line,view.state.doc.lines));
    view.dispatch({selection:{anchor:line.from},scrollIntoView:true});view.focus();}))));
});

$('#login').onsubmit=e=>{e.preventDefault();store('token',$('#tok').value.trim());location.reload();};
if(!token) $('#login').hidden=false;
else restore();
navigator.serviceWorker?.register('sw.js');

// A new iframe each time: changing src would add history entries and break the back button
function swapFrame(url){const old=$('#frame'),f=old.cloneNode();f.removeAttribute('src');if(url)f.src=url;old.replaceWith(f);}
$('#dots').onclick=e=>{e.stopPropagation();$('#pmenu').hidden=!$('#pmenu').hidden;};
addEventListener('click',()=>$('#pmenu').hidden=true);

// Phone back button: close the top layer first, ask before leaving
let leaving=false;
const depth=()=>history.state?.d||0;
function arm(){if(leaving)return;for(let d=depth();d<8;d++)history.pushState({d:d+1},'');}
addEventListener('click',arm,true);
const shown=id=>!$(id).hidden;
function back(){
  if(shown('#dlg')) $('#dlg').firstElementChild.lastElementChild.click();
  else if(shown('#picker')) $('#picker').hidden=true;
  else if(shown('#sheet')) $('#sheet').hidden=true;
  else if(shown('#pmenu')) $('#pmenu').hidden=true;
  else if(shown('#viewer')) $('#viewer button').click();
  else if(shown('#preview')) shown('#console')?$('#console').hidden=true:$('#close').click();
  else if(shown('#settings')) $('#settings').hidden=true;
  else if(shown('#gh')){if(w.step){w.step--;guard(wizard)();}else $('#ghClose').click();}
  else if(shown('#side')){if(proj)guard(goto)('');else $('#side').hidden=true;}
  else if(searchPanelOpen(view.state)) closeSearchPanel(view);
  else if(shown('#term')) $('#term').hidden=true;
  else return false;
  return true;
}
addEventListener('popstate',async()=>{
  if(leaving){if(!depth()){window.close();status('Press back once more to exit');}return;}
  if(back()) return;
  if(await dialog('Close this app?',undefined,'Exit','Stay')){
    for(const n of tabs.keys()) await save(n);
    leaving=true;
    if(depth()) history.go(-depth()); else {window.close();history.back();status('Press back once more to exit');}
    setTimeout(()=>leaving=false,4000);
  }else arm();
});

// Reopen the last folder and file; keep trying while the Termux server is off
async function restore(){
  const last=localStorage.getItem('last');
  try{
    await refresh();
    if(last&&!active&&(await listAll()).includes(last)){
      const parts=last.split('/');
      for(let i=2;i<parts.length;i++) opened.add(parts.slice(0,i).join('/'));
      await goto(parts.length>1?parts[0]:'');
      await open(last);
    }else if(!active) status('No file open');
  }catch(e){
    if(e.message==='Wrong token'){$('#login').hidden=false;return status(e.message);}
    status('Waiting for server: run npm start');setTimeout(restore,3000);
  }
}

// Color picker: replaces the selection or the color under the cursor, otherwise inserts
let pickRange=null, format='hex';
function hslToRgb(h,s,l){s/=100;l/=100;const f=n=>{const k=(n+h/30)%12;return Math.round(255*(l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1))));};return [f(0),f(8),f(4)];}
function rgbToHsl(r,g,b){r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
  const h=!d?0:max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
  return [h*60,d?d/(1-Math.abs(2*l-1))*100:0,l*100];}
function colorText(){
  const h=+$('#cH').value,s=+$('#cS').value,l=+$('#cL').value,a=Math.round($('#cA').value)/100,rgb=hslToRgb(h,s,l);
  if(format==='rgba') return `rgba(${rgb.join(', ')}, ${a})`;
  if(format==='hsl') {const [H,S,L]=[h,s,l].map(Math.round);return a<1?`hsla(${H}, ${S}%, ${L}%, ${a})`:`hsl(${H}, ${S}%, ${L}%)`;}
  return '#'+[...rgb,...(a<1?[Math.round(a*255)]:[])].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function drawColor(){const t=colorText();$('#chip').style.background=t;$('#cOut').textContent=t;
  for(const b of $('#formats').children)b.classList.toggle('on',b.dataset.f===format);}
function colorAtCursor(){
  const {from,to,head}=view.state.selection.main;if(from!==to)return {from,to};
  const line=view.state.doc.lineAt(head);
  for(const m of line.text.matchAll(COLOR)){const a=line.from+m.index,b=a+m[0].length;if(head>=a&&head<=b)return {from:a,to:b};}
  return {from:head,to:head};
}
function openPicker(range){
  if(!active)return;
  pickRange=range||colorAtCursor();
  const old=view.state.sliceDoc(pickRange.from,pickRange.to).trim(),known=CSS.supports('color',old);
  const chip=$('#chip');chip.style.color=known?old:'#39ff88';$('#picker').hidden=false;
  const [r,g,b,a=1]=(getComputedStyle(chip).color.match(/[\d.]+/g)||[57,255,136]).map(Number),[h,s,l]=rgbToHsl(r,g,b);
  $('#cH').value=h;$('#cS').value=s;$('#cL').value=l;$('#cA').value=Math.round(a*100);
  if(known)format=old.startsWith('rgb')?'rgba':old.startsWith('hsl')?'hsl':old.startsWith('#')?'hex':format;
  view.contentDOM.blur();drawColor();
}
for(const id of ['cH','cS','cL','cA'])$('#'+id).oninput=drawColor;
for(const b of $('#formats').children)b.onclick=()=>{format=b.dataset.f;drawColor();};
$('#cCancel').onclick=()=>$('#picker').hidden=true;
$('#cOk').onclick=()=>{const insert=colorText();$('#picker').hidden=true;
  view.dispatch({changes:{...pickRange,insert},selection:{anchor:pickRange.from+insert.length}});view.focus();};

// Terminal keys: command history, completion and toggle modifiers
const cmd=$('#cmd'),mods={Ctrl:false,Alt:false},modButtons={};
let past=[];try{past=JSON.parse(localStorage.getItem('history'))||[]}catch{}
let at=past.length,before='';
function remember(c){if(c&&past.at(-1)!==c){past=[...past,c].slice(-100);store('history',JSON.stringify(past));}at=past.length;}
function setMod(name,on){mods[name]=on;modButtons[name].classList.toggle('on',on);modButtons[name].setAttribute('aria-pressed',on);}
const print=t=>{const o=$('#out');o.textContent+=t+'\n';o.scrollTop=o.scrollHeight;};
async function signal(s){const sent=await (await api('/api/signal?s='+s)).text()==='sent';
  if(s==='INT'){print('^C');if(!sent)cmd.value='';}
  else if(s==='STOP')print(sent?'^Z  paused (type fg to resume)':'No process is running');
  else if(!sent)print('No paused process');}
const move=p=>cmd.setSelectionRange(p,p);
function word(dir){const v=cmd.value,p=cmd.selectionStart;
  return move(dir<0?v.slice(0,p).replace(/\S+\s*$/,'').length:p+v.slice(p).match(/^\s*\S*/)[0].length);}
async function complete(){
  const p=cmd.selectionStart,left=cmd.value.slice(0,p),w=left.match(/\S*$/)[0];
  const found=await (await api('/api/complete?w='+encodeURIComponent(w))).json();if(!found.length)return;
  let common=found[0];for(const f of found)while(!f.startsWith(common))common=common.slice(0,-1);
  if(common.length>w.length)cmd.setRangeText(common.slice(w.length),p,p,'end');
  else if(found.length>1)print(found.join('  '));
}
function terminalKey(key){
  const {Ctrl,Alt}=mods,k=key.toLowerCase();setMod('Ctrl',false);setMod('Alt',false);
  if(Ctrl){
    if(k==='c')guard(signal)('INT');else if(k==='z')guard(signal)('STOP');else if(k==='l')$('#out').textContent='';
    else if(k==='u')cmd.value='';else if(k==='a')move(0);else if(k==='e')move(cmd.value.length);
    else if(k==='←')word(-1);else if(k==='→')word(1);
    return;
  }
  if(Alt){
    if(k==='b'||k==='←')word(-1);else if(k==='f'||k==='→')word(1);
    else if(k==='.')cmd.setRangeText((past.at(-1)||'').split(' ').pop(),cmd.selectionStart,cmd.selectionEnd,'end');
    return;
  }
  if(key==='↑'||key==='↓'){at=Math.max(0,Math.min(past.length,at+(key==='↑'?-1:1)));cmd.value=past[at]||'';move(cmd.value.length);}
  else if(key==='←')move(Math.max(0,cmd.selectionStart-1));else if(key==='→')move(Math.min(cmd.value.length,cmd.selectionEnd+1));
  else if(key==='Tab')guard(complete)();else if(key==='Esc')cmd.value='';
}
for(const k of ['Esc','Tab','↑','Alt','Ctrl','←','↓','→']){
  const b=el('button',k,()=>{cmd.focus();if(k in mods)setMod(k,!mods[k]);else terminalKey(k);});
  b.type='button';b.onpointerdown=e=>e.preventDefault();if(k in mods)modButtons[k]=b;$('#tkeys').append(b);
}
// Android keyboards do not report letters on keydown, so read the typed character and undo it
cmd.addEventListener('beforeinput',()=>before={v:cmd.value,p:cmd.selectionStart});
cmd.addEventListener('input',e=>{
  if(!(mods.Ctrl||mods.Alt)||!e.data||!before)return;
  const key=e.data.slice(-1);cmd.value=before.v;move(before.p);terminalKey(key);
});
