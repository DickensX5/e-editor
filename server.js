const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawn}=require('child_process');
const PORT=+process.env.PORT||8080, PUB=path.join(__dirname,'public');
const ROOT=path.resolve(process.env.E_ROOT||path.join(process.env.HOME,'e-projects'));
fs.mkdirSync(ROOT,{recursive:true});
const tf=path.join(__dirname,'.token');
if(!fs.existsSync(tf)) fs.writeFileSync(tf,crypto.randomBytes(24).toString('hex'),{mode:0o600});
const TOKEN=fs.readFileSync(tf,'utf8').trim(), REAL=fs.realpathSync(ROOT);
let child=null, cwd=null;
const PKEY=crypto.randomBytes(16).toString('hex'), KEEP=path.join(ROOT,'.e');
const stamp=f=>String(fs.statSync(f).mtimeMs), last=new Map();
const keepPath=(kind,f)=>{const d=path.join(KEEP,kind);fs.mkdirSync(d,{recursive:true});return path.join(d,Date.now()+'__'+path.relative(ROOT,f).split(path.sep).join('__'))};
const HOOK=`<script src="/preview/${PKEY}/__hook.js"></script>`;
function safe(p){
  const full=path.resolve(ROOT,p||'');
  if(!full.startsWith(ROOT+path.sep)) throw Error('Path outside projects folder');
  let probe=full; while(!fs.existsSync(probe)) probe=path.dirname(probe);
  const real=fs.realpathSync(probe);
  if(real!==REAL && !real.startsWith(REAL+path.sep)) throw Error('Symlink escapes projects folder');
  return full;
}
function walk(d,out=[]){
  for(const e of fs.readdirSync(d,{withFileTypes:true})){
    if(e.name==='.git'||e.name==='.e'||e.name==='node_modules') continue;
    const f=path.join(d,e.name);
    if(e.isDirectory()){out.push(path.relative(ROOT,f)+'/');walk(f,out);} else if(e.isFile()) out.push(path.relative(ROOT,f));
  }
  return out;
}
const receive=async(req,file)=>{let n=0;const max=2e8;
  await require('stream/promises').pipeline(req,async function*(src){for await(const c of src){n+=c.length;if(n>max)throw Error('File over 200 MB');yield c;}},fs.createWriteStream(file));};
const exec=(cmd,args,opt={})=>new Promise(ok=>require('child_process').execFile(cmd,args,{timeout:120000,...opt},(e,o,er)=>ok({fail:!!e,out:String(o)+er+(e&&e.code==='ENOENT'?'Missing program: '+cmd:'')})));
const body=r=>new Promise((ok,no)=>{const a=[];let n=0;r.on('data',c=>{n+=c.length;if(n>2e6){no(Error('File over 2 MB'));r.destroy();}else a.push(c)});r.on('end',()=>ok(Buffer.concat(a).toString()))});
const kill=()=>{if(child){try{process.kill(-child.pid,'SIGKILL')}catch{}}};
const TYPES={'.html':'text/html','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png'};
// Preview runs on its own port: a different origin, so previewed code cannot read the editor token
http.createServer((req,res)=>{
  if(req.url.startsWith('/preview/'+PKEY+'/')&&[`127.0.0.1:${PORT+1}`,`localhost:${PORT+1}`].includes(req.headers.host)&&req.method==='GET'){
    if(req.url==='/preview/'+PKEY+'/__hook.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(fs.readFileSync(path.join(__dirname,'preview-hook.js')));}
    try{
      const f=safe(decodeURIComponent(req.url.split('?')[0].slice(('/preview/'+PKEY+'/').length)));
      const types={...TYPES,'.css':'text/css','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.mp4':'video/mp4','.mp3':'audio/mpeg'};
      let data=fs.readFileSync(f);
      if(f.endsWith('.html')){const t=data.toString();data=/<head[^>]*>/i.test(t)?t.replace(/<head[^>]*>/i,m=>m+HOOK):HOOK+t;}
      res.writeHead(200,{'content-type':(types[path.extname(f)]||'application/octet-stream'),'access-control-allow-origin':'*','cache-control':'no-store'});return res.end(data);
    }catch{res.writeHead(404);return res.end('Not found');}
  }
  res.writeHead(404);res.end('Not found');
}).listen(PORT+1,'127.0.0.1');
http.createServer(async(req,res)=>{
  const hosts=[`127.0.0.1:${PORT}`,`localhost:${PORT}`];
  const o=req.headers.origin;
  if(!hosts.includes(req.headers.host)||(o&&!hosts.includes(o.replace('http://','')))){res.writeHead(403);return res.end('Forbidden');}
  const u=new URL(req.url,'http://x');
  try{
    if(!u.pathname.startsWith('/api/')){
      const name=u.pathname==='/'?'index.html':path.basename(u.pathname);
      const data=fs.readFileSync(path.join(PUB,name));
      res.writeHead(200,{'content-type':TYPES[path.extname(name)]||'text/plain'});return res.end(data);
    }
    if(req.headers['x-token']!==TOKEN){res.writeHead(401);return res.end('Wrong token');}
    const p=u.searchParams.get('p');
    if(u.pathname==='/api/search'){
      const hits=[];
      for(const n of walk(ROOT)){
        if(n.endsWith('/'))continue; const f=safe(n); if(!p||hits.length>=200||fs.statSync(f).size>5e5) continue;
        fs.readFileSync(f,'utf8').split('\n').forEach((t,i)=>{if(hits.length<200&&t.toLowerCase().includes(p.toLowerCase()))hits.push({file:n,line:i+1,text:t.trim().slice(0,100)})});
      }
      return res.end(JSON.stringify(hits));
    }
    if(u.pathname==='/api/zip'){
      const dir=safe(p); if(!fs.statSync(dir).isDirectory()) throw Error('Not a folder');
      const z=spawn('zip',['-qr','-','.','-x','.git/*','*/.git/*','node_modules/*','*/node_modules/*','.env*','*/.env*'],{cwd:dir});
      z.on('error',()=>{res.statusCode=400;res.end('Run: pkg install zip')});
      z.stdout.once('data',d=>{res.write(d);z.stdout.pipe(res)});
      z.on('close',c=>{if(c)res.destroy()});return;
    }
    if(u.pathname==='/api/mkdir'&&req.method==='POST'){fs.mkdirSync(safe(p),{recursive:true});return res.end('Created');}
    if(u.pathname==='/api/import'&&req.method==='POST'){
      const f=safe(p),there=fs.existsSync(f);
      if(there&&!u.searchParams.get('replace'))throw Error('exists');
      fs.mkdirSync(path.dirname(f),{recursive:true});await receive(req,f+'.tmp');
      if(there)fs.copyFileSync(f,keepPath('backup',f));fs.renameSync(f+'.tmp',f);return res.end('Imported');
    }
    if(u.pathname==='/api/unzip'&&req.method==='POST'){
      const dest=safe(p);if(fs.existsSync(dest))throw Error('A project with that name already exists');
      fs.mkdirSync(KEEP,{recursive:true});const zip=path.join(KEEP,'upload.zip');await receive(req,zip);
      fs.mkdirSync(dest);const r=await exec('unzip',['-q',zip,'-d',dest]);fs.unlinkSync(zip);
      if(r.fail){fs.rmSync(dest,{recursive:true,force:true});throw Error('Unzip failed: '+r.out);}
      const top=fs.readdirSync(dest,{withFileTypes:true});
      if(top.length===1&&top[0].isDirectory()){const hold=dest+'.unzip';fs.renameSync(path.join(dest,top[0].name),hold);fs.rmdirSync(dest);fs.renameSync(hold,dest);}
      return res.end('Imported');
    }
    if(u.pathname==='/api/changes'){
      const dir=safe(p);
      if(!fs.existsSync(path.join(dir,'.git')))return res.end('New repository: all project files will be added.');
      return res.end((await exec('git',['status','--short'],{cwd:dir})).out||'No new changes.');
    }
    if(u.pathname==='/api/push'&&req.method==='POST'){
      const d=JSON.parse(await body(req)),dir=safe(d.dir);
      if(!/^[\w.-]+\/[\w.-]+$/.test(d.repo))throw Error('Repository must look like yourname/project');
      const env={...process.env,GIT_TERMINAL_PROMPT:'0',GIT_SSH_COMMAND:'ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new'};
      const url=d.auth==='ssh'?`git@github.com:${d.repo}.git`:`https://github.com/${d.repo}.git`;
      if(d.auth!=='ssh')Object.assign(env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'http.https://github.com/.extraheader',GIT_CONFIG_VALUE_0:'AUTHORIZATION: basic '+Buffer.from('x-access-token:'+d.token).toString('base64')});
      const git=async(...a)=>{const r=await exec('git',a,{cwd:dir,env});if(r.fail)throw Error(r.out);return r.out;};
      if(!fs.existsSync(path.join(dir,'.git'))){await git('init');await git('symbolic-ref','HEAD','refs/heads/main');}
      const ig=path.join(dir,'.gitignore');if(!fs.existsSync(ig))fs.writeFileSync(ig,'node_modules/\n.env\n');
      await git('config','user.name',d.name);await git('config','user.email',d.email);
      await git('add','-A');if(await git('status','--porcelain'))await git('commit','-m',d.message);
      const had=(await exec('git',['remote'],{cwd:dir})).out.includes('origin');
      await git('remote',had?'set-url':'add','origin',url);
      return res.end(await git('push','-u','origin','HEAD'));
    }
    if(u.pathname==='/api/cwd') return res.end((cwd||ROOT).replace(process.env.HOME,'~'));
    if(u.pathname==='/api/preview-key') return res.end(PKEY);
    if(u.pathname==='/api/rename'&&req.method==='POST'){const from=safe(p),to=safe(u.searchParams.get('to'));if(fs.existsSync(to))throw Error('Target already exists');fs.mkdirSync(path.dirname(to),{recursive:true});fs.renameSync(from,to);return res.end('Renamed');}
    if(u.pathname==='/api/list') return res.end(JSON.stringify(walk(ROOT)));
    if(u.pathname==='/api/file'){
      const f=safe(p);
      if(req.method==='GET'){res.setHeader('x-mtime',stamp(f));return res.end(fs.readFileSync(f));}
      if(req.method==='PUT'){const t=await body(req),base=req.headers['x-mtime'];
        if(base&&(!fs.existsSync(f)||stamp(f)!==base)) throw Error('File changed on disk. Copy your text, close the tab and reopen.');
        if(fs.existsSync(f)&&!(Date.now()-last.get(f)<300000)){fs.copyFileSync(f,keepPath('backup',f));last.set(f,Date.now());}fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f+'.tmp',t);fs.renameSync(f+'.tmp',f);res.setHeader('x-mtime',stamp(f));return res.end('Saved');}
      if(req.method==='DELETE'){fs.renameSync(f,keepPath('trash',f));return res.end('Deleted');}
    }
    if(u.pathname==='/api/stop'){kill();return res.end('Stopped');}
    if(u.pathname==='/api/run'&&req.method==='POST'){
      const cmd=await body(req);
      if(child){res.writeHead(409);return res.end('A command is already running');}
      const dir=u.searchParams.get('dir'),mark=path.join(KEEP,'cwd');fs.mkdirSync(KEEP,{recursive:true});
      const at=dir?safe(dir):(cwd&&fs.existsSync(cwd)?cwd:ROOT);
      const script=dir?cmd:`${cmd}\n__s=$?; pwd > '${mark}'; exit $__s`;
      res.writeHead(200,{'content-type':'text/plain; charset=utf-8'});res.flushHeaders();
      const c=child=spawn('sh',['-c',script],{cwd:at,env:{...process.env,GIT_TERMINAL_PROMPT:'0'},detached:true,stdio:['ignore','pipe','pipe']});
      c.stdout.on('data',d=>res.write(d));c.stderr.on('data',d=>res.write(d));
      c.on('close',code=>{child=null;if(!dir){try{cwd=fs.readFileSync(mark,'utf8').trim()}catch{}}res.end(`\n[exit ${code??'killed'}]\n`)});
      res.on('close',()=>{if(child===c)kill()});
      return;
    }
    res.writeHead(404);res.end('Not found');
  }catch(e){res.writeHead(400);res.end(e.message);}
}).listen(PORT,'127.0.0.1',()=>console.log(`E EDITOR: http://127.0.0.1:${PORT}\nToken: ${TOKEN}\nProjects: ${ROOT}`));
