import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

test('authenticated gateway, M3 palettes, Pi RPC streaming and reconnect', {timeout:90000}, async t=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'shell-test-'));
  const root=path.join(tmp,'project'),store=path.join(tmp,'state'),pi=path.join(tmp,'fake-pi');
  await fs.mkdir(root);await fs.writeFile(path.join(root,'hello.txt'),'hello');
  await fs.writeFile(pi,await fs.readFile(new URL('./fixtures/fake-pi.cjs',import.meta.url)),{mode:0o700});
  const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
  const origin='http://127.0.0.1:'+port,password='test-password-123456789';
  const native=path.join(tmp,'native');await fs.mkdir(path.join(native,'project'),{recursive:true});const nativeFile=path.join(native,'project','fixture.jsonl');await fs.writeFile(nativeFile,JSON.stringify({type:'session',version:3,id:'fixture',timestamp:'2026-12-15T00:00:00Z',cwd:root})+'\n');
  const env={...process.env,SHELL_PI_SESSIONS:native,PORT:String(port),SHELL_ROOT:root,SHELL_DATA:store,SHELL_ORIGIN:origin,SHELL_PASSWORD:password,PI_BIN:pi};
  let errors='';function launch(file){const c=spawn(process.execPath,[file],{env,stdio:['ignore','pipe','pipe']});c.stderr.on('data',d=>errors+=d);return c}
  const daemon=launch('sessiond.mjs');let child=launch('server.mjs');
  async function stop(c){if(c.exitCode!==null||c.signalCode!==null)return;const exited=once(c,'exit');c.kill();await exited}
  async function waitReady(){for(let i=0;i<80;i++){try{if((await get('/api/sessions')).status===200)return}catch{}await sleep(100)}assert.fail(errors||'Server unavailable')}
  const authorization='Basic '+Buffer.from('shell:'+password).toString('base64');
  const get=(p,opts={})=>fetch(origin+p,{...opts,headers:{authorization,...opts.headers}});
  const post=(p,data,o=origin)=>get(p,{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(data)});
  const controllers=[];
  t.after(async()=>{for(const c of controllers)c.abort();await stop(child);await stop(daemon);await fs.rm(tmp,{recursive:true,force:true})});
  await waitReady();
  assert.equal((await fetch(origin+'/api/sessions')).status,401);
  assert.equal((await get('/api/sessions',{headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await post('/api/sessions',{cwd:'.'},'https://other.invalid')).status,403);
  const mono=await (await get('/api/theme?seed=%23333333')).json();
  const red=await (await get('/api/theme?seed=%23B32635')).json();
  assert.match(mono.primaryContainer,/^#[a-f0-9]{6}$/i);
  assert.notEqual(red.primaryContainer,mono.primaryContainer);
  assert.equal((await get('/api/files?path=../')).status,400);
  assert.equal((await get('/markdown.js')).status,200);
  await fs.writeFile(path.join(root,'.env'),'secret');assert.equal((await get('/api/files?path=.env')).status,400);
  assert.equal((await (await get('/api/files?path=hello.txt')).json()).text,'hello');
  const imports=await (await get('/api/import')).json();assert.equal(imports.length,1);
  const imported=await post('/api/import',{id:imports[0].id});assert.equal(imported.status,201);const importedMeta=await imported.json();assert.equal(await fs.readFile(path.join(store,importedMeta.id,'fixture.jsonl'),'utf8'),await fs.readFile(nativeFile,'utf8'));
  const created=await post('/api/sessions',{cwd:'.',title:'Test'});assert.equal(created.status,201);
  const {id}=await created.json(),base='/api/sessions/'+id;
  async function connect(){const controller=new AbortController();controllers.push(controller);const res=await get(base+'/events',{signal:controller.signal});assert.equal(res.status,200);const reader=res.body.getReader();let buf='';const decoder=new TextDecoder();return {controller,async next(){while(true){let i=buf.indexOf('\n\n');if(i>=0){let s=buf.slice(0,i);buf=buf.slice(i+2);if(s.startsWith('data: '))return JSON.parse(s.slice(6));continue}const {value,done}=await reader.read();if(done)throw Error('Stream closed');buf+=decoder.decode(value,{stream:true})}}}}
  const first=await connect();assert.equal((await first.next()).ready,true);
  assert.equal((await post(base+'/prompt',{message:'Test prompt'})).status,200);
  first.controller.abort();
  await stop(child);child=launch('server.mjs');await waitReady();
  await sleep(900);
  const second=await connect();const snapshot=await second.next();
  assert.equal(snapshot.busy,false);assert.equal(snapshot.messages.at(-1).text,'hello world');
  assert.equal(snapshot.messages.filter(m=>m.text==='Test prompt').length,1);
  if(process.env.SHELL_BROWSER_TEST==='1'){
    const {chromium}=await import('playwright');
    const browser=await chromium.launch({headless:true});
    try{
      const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:2,hasTouch:true,httpCredentials:{username:'shell',password}});
      const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(origin);await page.getByText('已连接',{exact:true}).waitFor();
      await page.getByText('Test prompt',{exact:true}).waitFor();
      const initial=await page.locator('.message.user').first().evaluate(el=>getComputedStyle(el).backgroundColor);
      await page.getByRole('button',{name:'设置'}).click();
      await page.getByRole('button',{name:'红',exact:true}).click();
      await page.waitForFunction(prev=>getComputedStyle(document.querySelector('.message.user')).backgroundColor!==prev,initial);
      await page.getByRole('button',{name:'完成',exact:true}).click();
      await page.locator('#prompt').fill('Mobile test');
      await page.getByRole('button',{name:'发送'}).click();
      await page.getByText('Mobile test',{exact:true}).waitFor();
      await page.getByText('确认运行测试',{exact:true}).waitFor();
      const tool=page.locator('details.tool').filter({hasText:'修改文件'});await tool.waitFor();await tool.locator('summary').click();
      await tool.getByText('Pi 实际 Diff',{exact:true}).waitFor();await tool.locator('.diff-add').getByText('+world',{exact:true}).waitFor();
      await page.screenshot({path:'shell-interaction.png'});
      await page.locator('.inline-dialog').getByRole('button',{name:'确认',exact:true}).click();
      await page.getByText('确认完成',{exact:true}).waitFor();
      await page.waitForFunction(()=>document.querySelector('#working').textContent==='就绪');
      await page.locator('nav button[data-page=files]').click();
      await page.getByRole('button',{name:'hello.txt'}).click();
      await page.waitForFunction(()=>document.querySelector('#file-text').textContent==='hello'&&!document.querySelector('#file-text').hidden);
      await page.locator('nav button[data-page=sessions]').click();
      await page.getByRole('button',{name:/Test/}).click();
      await page.getByText('Mobile test',{exact:true}).waitFor();
      await page.screenshot({path:'shell-mobile.png'});
      await page.getByRole('button',{name:'设置'}).click();await page.locator('#sheet select').selectOption('dark');await page.waitForFunction(()=>document.documentElement.style.colorScheme==='dark');await page.getByRole('button',{name:'完成',exact:true}).click();await page.screenshot({path:'shell-dark.png'});
      assert.deepEqual(errors,[]);
      await ctx.close();
    }finally{await browser.close()}
  }
});