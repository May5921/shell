import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

test('authenticated gateway, M3 palettes, Pi RPC streaming and reconnect', {timeout:25000}, async t=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'shell-test-'));
  const root=path.join(tmp,'project'),store=path.join(tmp,'state'),pi=path.join(tmp,'fake-pi');
  await fs.mkdir(root);await fs.writeFile(path.join(root,'hello.txt'),'hello');
  await fs.writeFile(pi,'#!/usr/bin/env node\n'+
    "const readline=require('node:readline');let messages=[];const emit=x=>console.log(JSON.stringify(x));readline.createInterface({input:process.stdin}).on('line',line=>{const c=JSON.parse(line);let data={};if(c.type==='get_state')data={isStreaming:false,model:{id:'fake',provider:'test'}};if(c.type==='get_messages')data={messages};if(c.type==='prompt'){data={disposition:'started'};emit({type:'agent_start'});const m={role:'user',content:c.message};messages.push(m);emit({type:'message_end',message:m});setTimeout(()=>emit({type:'message_update',assistantMessageEvent:{type:'text_delta',delta:'hello'}}),200);setTimeout(()=>{const m={role:'assistant',content:[{type:'text',text:'hello world'}]};messages.push(m);emit({type:'message_end',message:m});emit({type:'agent_settled'})},600)}emit({type:'response',id:c.id,success:true,data})});\n",{mode:0o700});
  const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
  const origin='http://127.0.0.1:'+port,password='test-password-123456789';
  const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),SHELL_ROOT:root,SHELL_DATA:store,SHELL_ORIGIN:origin,SHELL_PASSWORD:password,PI_BIN:pi},stdio:['ignore','pipe','pipe']});
  let errors='';child.stderr.on('data',d=>errors+=d);
  const authorization='Basic '+Buffer.from('shell:'+password).toString('base64');
  const get=(p,opts={})=>fetch(origin+p,{...opts,headers:{authorization,...opts.headers}});
  const post=(p,data,o=origin)=>get(p,{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(data)});
  const controllers=[];
  t.after(async()=>{for(const c of controllers)c.abort();child.kill();if(child.exitCode===null&&child.signalCode===null)await once(child,'exit');await fs.rm(tmp,{recursive:true,force:true})});
  for(let i=0;i<50;i++){try{await get('/api/sessions');break}catch{if(i===49)assert.fail(errors||'Server unavailable');await sleep(100)}}
  assert.equal((await fetch(origin+'/api/sessions')).status,401);
  assert.equal((await post('/api/sessions',{cwd:'.'},'https://other.invalid')).status,403);
  const mono=await (await get('/api/theme?seed=%23333333')).json();
  const red=await (await get('/api/theme?seed=%23B32635')).json();
  assert.match(mono.primaryContainer,/^#[a-f0-9]{6}$/i);
  assert.notEqual(red.primaryContainer,mono.primaryContainer);
  assert.equal((await get('/api/files?path=../')).status,400);
  assert.equal((await (await get('/api/files?path=hello.txt')).json()).text,'hello');
  const created=await post('/api/sessions',{cwd:'.',title:'Test'});assert.equal(created.status,201);
  const {id}=await created.json(),base='/api/sessions/'+id;
  async function connect(){const controller=new AbortController();controllers.push(controller);const res=await get(base+'/events',{signal:controller.signal});assert.equal(res.status,200);const reader=res.body.getReader();let buf='';const decoder=new TextDecoder();return {controller,async next(){while(true){let i=buf.indexOf('\n\n');if(i>=0){let s=buf.slice(0,i);buf=buf.slice(i+2);if(s.startsWith('data: '))return JSON.parse(s.slice(6));continue}const {value,done}=await reader.read();if(done)throw Error('Stream closed');buf+=decoder.decode(value,{stream:true})}}}}
  const first=await connect();assert.equal((await first.next()).ready,true);
  assert.equal((await post(base+'/prompt',{message:'Test prompt'})).status,200);
  first.controller.abort();
  await sleep(900);
  const second=await connect();const snapshot=await second.next();
  assert.equal(snapshot.busy,false);assert.equal(snapshot.messages.at(-1).text,'hello world');
  assert.equal(snapshot.messages.filter(m=>m.text==='Test prompt').length,1);
});