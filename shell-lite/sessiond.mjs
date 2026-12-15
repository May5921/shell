import http from 'node:http';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {StringDecoder} from 'node:string_decoder';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {Hct,SchemeMonochrome,SchemeTonalSpot,MaterialDynamicColors,argbFromHex,hexFromArgb} from '@material/material-color-utilities';

const root=await fs.realpath(process.env.SHELL_ROOT || process.cwd());
const store=path.resolve(process.env.SHELL_DATA || path.join(os.homedir(),'.local/state/shell-lite'));
const password=process.env.SHELL_PASSWORD;
const origin=process.env.SHELL_ORIGIN;
if(!password || password.length<16) throw Error('Set SHELL_PASSWORD (at least 16 characters)');
if(!origin || !/^https?:\/\/[^/]+$/.test(origin)) throw Error('Set SHELL_ORIGIN to the exact browser origin');
await fs.mkdir(store,{recursive:true,mode:0o700});
const socketPath=process.env.SHELL_SOCKET||path.join(store,'session.sock');
const webDir=path.join(path.dirname(fileURLToPath(import.meta.url)),'public');
const sessions=new Map();
const nativeDir=path.resolve(process.env.SHELL_PI_SESSIONS||path.join(process.env.PI_CODING_AGENT_DIR||path.join(os.homedir(),'.pi','agent'),'sessions'));
const textOf=c=>typeof c==='string'?c:Array.isArray(c)?c.filter(x=>x.type==='text').map(x=>x.text).join('\n'):'';
const limit=(s,n)=>typeof s==='string'?s.slice(0,n):'';
const toolArgs=a=>{if(!a||typeof a!=='object')return {description:'',target:''};let description='';try{description=JSON.stringify(a).slice(0,12000)}catch{}return {description,target:limit(a.path||a.file_path||a.command||a.filename,300)}};
function resultOf(r){
  const patch=typeof r?.details?.patch==='string'?r.details.patch:'';
  const display=typeof r?.details?.diff==='string'?r.details.diff:'';
  let added=0,removed=0,inside=false;
  if(patch){for(const l of patch.split('\n')){if(l.startsWith('@@')){inside=true;continue}if(inside&&l.startsWith('+'))added++;if(inside&&l.startsWith('-'))removed++}}
  else if(display){for(const l of display.split('\n')){if(l.startsWith('+'))added++;if(l.startsWith('-'))removed++}}
  const diff=patch||display;
  return {output:limit(textOf(r?.content),16000),diff:limit(diff,48000),diffTruncated:diff.length>48000,added,removed};
}
function cleanMessage(m,seq){
  const role=m?.role;
  if(!['user','assistant','toolResult'].includes(role))return null;
  const base={seq,role,text:limit(textOf(m.content),32000),error:limit(m.errorMessage,2000)};
  if(role==='assistant')base.blocks=(Array.isArray(m.content)?m.content:[]).filter(x=>x.type==='text'||x.type==='toolCall').slice(0,80).map(x=>x.type==='text'?{type:'text',text:limit(x.text,32000)}:{type:'toolCall',id:x.id,name:x.name,...toolArgs(x.arguments)});
  if(role==='toolResult')Object.assign(base,{toolCallId:m.toolCallId,tool:m.toolName,status:m.isError?'error':'done',...resultOf(m)});
  return base;
}
const modelOf=m=>m?{id:m.id,provider:m.provider,name:m.name}:null;
const json=(res,code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
const inside=(base,p)=>p===base||p.startsWith(base.endsWith(path.sep)?base:base+path.sep);
async function safePath(base,input='.') {
  const p=await fs.realpath(path.resolve(base,input));
  if(!inside(base,p))throw Error('Path outside project');
  return p;
}
async function body(req){
  let bytes=0, chunks=[];
  for await(const c of req){bytes+=c.length;if(bytes>256*1024)throw Error('Request too large');chunks.push(c)}
  return JSON.parse(Buffer.concat(chunks).toString()||'{}');
}
function auth(req){
  const a=req.headers.authorization||'';
  if(!a.startsWith('Basic '))return false;
  const val=Buffer.from(a.slice(6),'base64');
  const expected=Buffer.from('shell:'+password);
  return val.length===expected.length&&timingSafeEqual(val,expected);
}
class Session{
  constructor(meta){this.meta=meta;this.seq=0;this.messages=[];this.partial='';this.tools=new Map();this.dialog=null;this.clients=new Set();this.pending=new Map();this.busy=false;this.model=null;this.error='';this.ready=false;}
  view(){return {id:this.meta.id,cwd:this.meta.cwd,title:this.meta.title,busy:this.busy,ready:this.ready,model:this.model,error:this.error,messages:this.messages.slice(-100),partial:this.partial,tools:[...this.tools.values()].slice(-25),dialog:this.dialog}}
  publish(){
    if(this.timer)return;
    this.timer=setTimeout(()=>{this.timer=null;const snapshot=this.view();
      for(const res of this.clients){if(res.destroyed){this.clients.delete(res);continue}if(res.writableLength>256*1024){res.destroy();this.clients.delete(res);continue}const next=Object.fromEntries(Object.entries(snapshot).map(([k,v])=>[k,JSON.stringify(v)]));const patch={};for(const [k,v] of Object.entries(next))if(res.shellSnapshot?.[k]!==v)patch[k]=snapshot[k];if(Object.keys(patch).length)res.write('event: patch\ndata: '+JSON.stringify(patch)+'\n\n');res.shellSnapshot=next}},80);
  }
  async start(){
    if(this.starting)return this.starting;
    if(this.child&&this.ready)return;
    this.starting=this.open().finally(()=>{this.starting=null});
    return this.starting;
  }
  async open(){
    const running=[...sessions.values()].filter(s=>s!==this&&(s.child||s.starting));
    if(running.length>=Number(process.env.SHELL_MAX_SESSIONS||4)){const idle=running.find(s=>s.child&&s.ready&&!s.busy&&!s.dialog&&!s.clients.size);if(!idle)throw Error('Session limit reached; disconnect or finish another session');await idle.stop()}
    const cwd=await safePath(root,this.meta.cwd);
    const dir=path.join(store,this.meta.id);
    await fs.mkdir(dir,{recursive:true,mode:0o700});
    const resume=(await fs.readdir(dir)).some(x=>x.endsWith('.jsonl'));
    const args=['--mode','rpc','--session-dir',dir,...(resume?['--continue']:[])];
    const childEnv={...process.env};delete childEnv.SHELL_PASSWORD;const child=spawn(process.env.PI_BIN||'pi',args,{cwd,env:childEnv,stdio:['pipe','pipe','pipe']});
    this.child=child;this.error='';this.ready=false;this.partial='';this.tools.clear();this.dialog=null;
    const decoder=new StringDecoder('utf8');let buffer='';
    child.stdout.on('data',chunk=>{
      buffer+=decoder.write(chunk);
      if(buffer.length>16*1024*1024){this.error='RPC record too large';child.kill();return}
      let i;while((i=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!line.trim())continue;try{this.record(JSON.parse(line))}catch(e){console.error('RPC record:',e.message)}}
    });
    child.stderr.on('data',c=>console.error('pi:',c.toString().slice(0,4000)));
    child.stdin.on('error',()=>{});
    const ended=e=>{if(this.child!==child)return;this.child=null;this.ready=false;this.busy=false;this.dialog=null;this.error=e;for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error(e))}this.pending.clear();this.publish()};
    child.once('error',e=>ended(e.message));child.once('exit',(code,signal)=>ended('Pi exited: '+(signal||code)));
    try{
      const state=await this.rpc({type:'get_state'});
      const data=await this.rpc({type:'get_messages'});
      this.seq=0;this.messages=(data.messages||[]).map(m=>cleanMessage(m,++this.seq)).filter(Boolean).slice(-300);this.model=modelOf(state.model);this.busy=!!state.isStreaming;this.ready=true;this.publish();
    }catch(e){child.kill();throw e}
  }
  async stop(){const child=this.child;if(!child)return;await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill('SIGKILL')},3000);child.once('close',()=>{clearTimeout(timer);resolve()});child.stdin.end();child.kill('SIGTERM')})}
  rpc(cmd){
    return new Promise((resolve,reject)=>{
      if(!this.child?.stdin.writable)return reject(Error('Pi unavailable'));
      const id=randomUUID(), timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Pi command timed out'))},30000);
      this.pending.set(id,{resolve,reject,timer});
      this.child.stdin.write(JSON.stringify({...cmd,id})+'\n',e=>{if(e&&this.pending.has(id)){clearTimeout(timer);this.pending.delete(id);reject(e)}});
    });
  }
  record(e){
    if(e.type==='response'){
      const p=this.pending.get(e.id);if(!p)return;this.pending.delete(e.id);clearTimeout(p.timer);
      e.success?p.resolve(e.data||{}):p.reject(Error(e.error||'Pi command failed'));return;
    }
    switch(e.type){
      case 'agent_start':this.busy=true;this.error='';break;
      case 'agent_settled':this.busy=false;this.partial='';this.dialog=null;break;
      case 'message_start':if(e.message?.role==='assistant')this.partial='';break;
      case 'message_update':if(e.assistantMessageEvent?.type==='text_delta')this.partial=(this.partial+e.assistantMessageEvent.delta).slice(-100000);break;
      case 'message_end':if(e.message){const m=cleanMessage(e.message,++this.seq);if(m){this.messages.push(m);if(this.messages.length>300)this.messages.shift()}if(e.message.role==='assistant')this.partial=''}break;
      case 'tool_execution_start':case 'tool_execution_update':case 'tool_execution_end':{
        const old=this.tools.get(e.toolCallId)||{};
        this.tools.set(e.toolCallId,{...old,id:e.toolCallId,name:e.toolName||old.name,after:old.after??this.seq,...(e.args?toolArgs(e.args):{}),status:e.type==='tool_execution_end'?(e.isError?'error':'done'):'running',...(e.result||e.partialResult?resultOf(e.result||e.partialResult):{})});
        if(this.tools.size>50)this.tools.delete(this.tools.keys().next().value);break;
      }
      case 'extension_ui_request':
        if(['select','confirm','input','editor'].includes(e.method)){this.dialog={id:e.id,method:e.method,title:e.title,message:e.message,options:e.options,placeholder:e.placeholder,prefill:e.prefill,timeout:e.timeout,at:Date.now()};if(e.timeout)setTimeout(()=>{if(this.dialog?.id===e.id){this.dialog=null;this.publish()}},e.timeout)}
        else if(e.method==='notify')this.error=e.message||'';
        break;
    }
    this.publish();
  }
  async prompt(message){
    if(this.busy)throw Error('Pi is already working');
    this.busy=true;this.error='';this.publish();
    try{const d=await this.rpc({type:'prompt',message});if(d.disposition==='handled'){this.busy=false;this.publish()}}catch(e){this.busy=false;this.publish();throw e}
  }
}
for(const entry of await fs.readdir(store,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^[0-9a-f-]{36}$/.test(entry.name))continue;
  try{const m=JSON.parse(await fs.readFile(path.join(store,entry.name,'meta.json'),'utf8'));if(m.id===entry.name)sessions.set(m.id,new Session(m))}catch{}
}
async function nativeSessions(){
  let base;try{base=await fs.realpath(nativeDir)}catch(e){if(e.code==='ENOENT')return [];throw e}
  const candidates=[];
  for(const folder of (await fs.readdir(base,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()).slice(0,500)){
    for(const file of (await fs.readdir(path.join(base,folder.name),{withFileTypes:true})).filter(e=>e.isFile()&&e.name.endsWith('.jsonl')).slice(0,1000)){
      const id=folder.name+'/'+file.name,p=path.join(base,id);
      try{const stat=await fs.stat(p);if(stat.size>32*1024*1024)continue;candidates.push({id,p,mtime:stat.mtimeMs})}catch{}
    }
  }
  const items=[];
  for(const f of candidates.sort((a,b)=>b.mtime-a.mtime).slice(0,150)){
    try{
      const handle=await fs.open(f.p,'r');let header;
      try{const buffer=Buffer.alloc(65536);const {bytesRead}=await handle.read(buffer,0,buffer.length,0);header=JSON.parse(buffer.subarray(0,bytesRead).toString().split('\n')[0])}finally{await handle.close()}
      if(header.type!=='session'||typeof header.cwd!=='string')continue;
      const cwd=await safePath(root,header.cwd);
      if(!(await fs.stat(cwd)).isDirectory())continue;
      items.push({id:f.id,cwd:path.relative(root,cwd)||'.',title:path.basename(cwd)+' · '+String(header.timestamp||'').slice(0,10),mtime:f.mtime});
    }catch{}
  }return items;
}
function theme(seed,dark){
  const hct=Hct.fromInt(argbFromHex(seed));
  const scheme=seed==='#333333'?new SchemeMonochrome(hct,dark,0):new SchemeTonalSpot(hct,dark,0);
  const names=['primary','onPrimary','primaryContainer','onPrimaryContainer','secondaryContainer','onSecondaryContainer','surface','onSurface','onSurfaceVariant','surfaceContainer','surfaceContainerHigh','outline','outlineVariant','error','onError'];
  return Object.fromEntries(names.map(k=>[k,hexFromArgb(MaterialDynamicColors[k].getArgb(scheme))]));
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  if(!auth(req)){res.setHeader('WWW-Authenticate','Basic realm="Shell", charset="UTF-8"');return json(res,401,{error:'Authentication required'})}
  if(req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==origin))return json(res,403,{error:'Cross-origin request rejected'});
  if(req.method!=='GET'&&(req.headers.origin!==origin||req.headers['content-type']?.split(';')[0]!=='application/json'))return json(res,403,{error:'Origin or content type rejected'});
  try{
    const u=new URL(req.url,origin);
    if(req.method==='GET'&&['/','/app.js','/style.css','/markdown.js','/timeline.js'].includes(u.pathname)){
      const name=u.pathname==='/'?'index.html':u.pathname.slice(1);
      const mime={'index.html':'text/html','app.js':'text/javascript','markdown.js':'text/javascript','timeline.js':'text/javascript','style.css':'text/css'};
      res.writeHead(200,{'Content-Type':mime[name]+'; charset=utf-8','Cache-Control':'no-cache'});return res.end(await fs.readFile(path.join(webDir,name)));
    }
    if(req.method==='GET'&&u.pathname==='/api/theme'){
      const seed=u.searchParams.get('seed')||'#333333';if(!/^#[0-9a-fA-F]{6}$/.test(seed))throw Error('Invalid color');
      return json(res,200,theme(seed,u.searchParams.get('dark')==='1'));
    }
    if(u.pathname==='/api/import'&&req.method==='GET')return json(res,200,await nativeSessions());
    if(u.pathname==='/api/import'&&req.method==='POST'){
      const b=await body(req),item=(await nativeSessions()).find(x=>x.id===b.id);if(!item)throw Error('Native session not available');
      const base=await fs.realpath(nativeDir),source=await safePath(base,item.id),before=await fs.stat(source);
      if(before.size>32*1024*1024)throw Error('Session exceeds import limit');
      const contents=await fs.readFile(source),after=await fs.stat(source);
      if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||contents.at(-1)!==10)throw Error('Session is being written; finish the terminal task and retry');
      const id=randomUUID(),meta={id,cwd:item.cwd,title:item.title,imported:true},dir=path.join(store,id);
      await fs.mkdir(dir,{mode:0o700});
      try{await fs.writeFile(path.join(dir,path.basename(source)),contents,{mode:0o600});await fs.writeFile(path.join(dir,'meta.json'),JSON.stringify(meta),{mode:0o600})}catch(e){await fs.rm(dir,{recursive:true,force:true});throw e}
      sessions.set(id,new Session(meta));return json(res,201,meta);
    }
    if(u.pathname==='/api/sessions'){
      if(req.method==='GET')return json(res,200,[...sessions.values()].map(s=>({ ...s.meta,busy:s.busy,ready:s.ready})).reverse());
      if(req.method==='POST'){
        const b=await body(req),cwd=await safePath(root,b.cwd||'.');
        if(!(await fs.stat(cwd)).isDirectory())throw Error('Choose a directory');
        const id=randomUUID(),meta={id,cwd:path.relative(root,cwd)||'.',title:String(b.title||path.basename(cwd)).slice(0,100)};
        await fs.mkdir(path.join(store,id),{mode:0o700});
        await fs.writeFile(path.join(store,id,'meta.json'),JSON.stringify(meta),{mode:0o600});
        const s=new Session(meta);sessions.set(id,s);return json(res,201,meta);
      }
    }
    if(req.method==='GET'&&u.pathname==='/api/files'){
      const requested=u.searchParams.get('path')||'.';
      if(requested.split(/[\\/]/).some(p=>p.startsWith('.')&&p!=='.'))throw Error('Hidden paths are not browsable');
      const dir=await safePath(root,requested);
      if(path.relative(root,dir).split(path.sep).some(p=>p.startsWith('.')))throw Error('Hidden paths are not browsable');
      const stat=await fs.stat(dir);
      if(stat.isFile()){
        if(stat.size>256*1024)throw Error('File exceeds preview limit');
        const buf=await fs.readFile(dir);if(buf.includes(0))throw Error('Binary file');return json(res,200,{text:buf.toString('utf8')});
      }
      const entries=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>!e.name.startsWith('.')&&e.name!=='node_modules'&&!e.isSymbolicLink()).slice(0,500).map(e=>({name:e.name,directory:e.isDirectory()}));
      return json(res,200,{path:path.relative(root,dir)||'.',entries:entries.sort((a,b)=>Number(b.directory)-Number(a.directory)||a.name.localeCompare(b.name))});
    }
    const m=u.pathname.match(/^\/api\/sessions\/([0-9a-f-]+)\/(events|prompt|abort|models|model|dialog)$/);
    if(m){
      const s=sessions.get(m[1]);if(!s)return json(res,404,{error:'Session not found'});
      if(m[2]==='events'&&req.method==='GET'){
        await s.start();res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no','Connection':'keep-alive'});res.flushHeaders();const initial=s.view();res.write('data: '+JSON.stringify(initial)+'\n\n');res.shellSnapshot=Object.fromEntries(Object.entries(initial).map(([k,v])=>[k,JSON.stringify(v)]));s.clients.add(res);
        const heartbeat=setInterval(()=>{if(res.writableLength>256*1024)res.destroy();else res.write(': ping\n\n')},15000);
        res.on('close',()=>{clearInterval(heartbeat);s.clients.delete(res)});return;
      }
      await s.start();
      if(m[2]==='models'&&req.method==='GET'){const d=await s.rpc({type:'get_available_models'});return json(res,200,(d.models||[]).map(modelOf))}
      if(req.method==='POST'){
        const b=await body(req);
        if(m[2]==='prompt'){if(typeof b.message!=='string'||!b.message.trim()||b.message.length>100000)throw Error('Invalid prompt');await s.prompt(b.message)}
        else if(m[2]==='abort')await s.rpc({type:'abort'});
        else if(m[2]==='model'){if(s.busy)throw Error('Pi is busy');s.model=modelOf(await s.rpc({type:'set_model',provider:b.provider,modelId:b.id}));s.publish()}
        else if(m[2]==='dialog'){if(!s.dialog||s.dialog.id!==b.id)throw Error('Dialog expired');const d=s.dialog;let reply={type:'extension_ui_response',id:d.id};
          if(b.cancelled===true)reply.cancelled=true;else if(d.method==='confirm')reply.confirmed=b.confirmed===true;else{if(typeof b.value!=='string'||(d.method==='select'&&!d.options.includes(b.value)))throw Error('Invalid response');reply.value=b.value}
          s.child.stdin.write(JSON.stringify(reply)+'\n');s.dialog=null;s.publish()
        }else return json(res,405,{error:'Method not allowed'});
        return json(res,200,{ok:true});
      }
    }
    return json(res,404,{error:'Not found'});
  }catch(e){if(!res.headersSent)json(res,400,{error:e.message});else res.end()}
});
// Only the session daemon owns Pi children. A web gateway restart never stops it.
try{
  const stat=await fs.lstat(socketPath);
  if(!stat.isSocket())throw Error('Socket path is not a Unix socket');
  const active=await new Promise((resolve,reject)=>{const c=net.createConnection(socketPath);c.once('connect',()=>{c.destroy();resolve(true)});c.once('error',e=>{if(e.code==='ECONNREFUSED'||e.code==='ENOENT')resolve(false);else reject(e)})});
  if(active)throw Error('Session daemon is already running');
  await fs.unlink(socketPath);
}catch(e){if(e.code!=='ENOENT')throw e}
process.umask(0o077);
server.listen(socketPath,async()=>{await fs.chmod(socketPath,0o600);console.log('Shell session daemon: '+socketPath)});
let stopping=false;
async function shutdown(){if(stopping)return;stopping=true;for(const s of sessions.values())for(const res of s.clients)res.end();server.close();await Promise.allSettled([...sessions.values()].map(s=>s.stop()));await fs.unlink(socketPath).catch(()=>{});process.exit(0)}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
