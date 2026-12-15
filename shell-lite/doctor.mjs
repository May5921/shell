import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const pi=process.env.PI_BIN||'pi';
const cwd=process.env.SHELL_ROOT||process.cwd();
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'shell-doctor-'));
let child;
try{
  await fs.access(cwd);
  const env={...process.env};delete env.SHELL_PASSWORD;
  child=spawn(pi,['--mode','rpc','--no-session','--session-dir',dir],{cwd,env,stdio:['pipe','pipe','pipe']});
  const pending=new Map();let buffer='';const decoder=new StringDecoder('utf8');
  const fail=e=>{for(const p of pending.values()){clearTimeout(p.timeout);p.reject(e)}pending.clear()};
  child.once('error',fail);child.once('exit',(code,signal)=>fail(Error('Pi exited: '+(signal||code))));
  child.stdin.on('error',fail);child.stderr.resume();
  child.stdout.on('data',chunk=>{buffer+=decoder.write(chunk);if(buffer.length>16*1024*1024){fail(Error('Pi RPC record too large'));child.kill();return}
    let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);try{const r=JSON.parse(line);if(r.type!=='response'||!pending.has(r.id))continue;const p=pending.get(r.id);pending.delete(r.id);clearTimeout(p.timeout);r.success?p.resolve(r.data||{}):p.reject(Error(r.error||'RPC failed'))}catch{}}});
  let id=0;
  function rpc(type){return new Promise((resolve,reject)=>{const request=String(++id);const timeout=setTimeout(()=>{pending.delete(request);reject(Error('Pi did not answer '+type))},20000);pending.set(request,{resolve,reject,timeout});child.stdin.write(JSON.stringify({id:request,type})+'\n')})}
  const state=await rpc('get_state');const messages=await rpc('get_messages');
  if(!Array.isArray(messages.messages))throw Error('Unexpected get_messages response');
  console.log('Pi RPC: OK');
  console.log('Model: '+(state.model?.id||'not selected'));
  console.log('No model request was sent. Model credentials were not tested.');
}catch(e){console.error('Pi RPC check failed: '+e.message);process.exitCode=1}
finally{if(child&&child.exitCode===null&&child.signalCode===null){child.stdin.end();await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},3000);child.once('close',()=>{clearTimeout(timer);resolve()})})}await fs.rm(dir,{recursive:true,force:true})}
