import {markdown} from './markdown.js';
const $=id=>document.getElementById(id);
const icons={settings:'M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.08-.98l2.11-1.65-2-3.46-2.49 1a7.3 7.3 0 0 0-1.7-.98L15 3h-4l-.38 2.93c-.61.24-1.17.57-1.69.98l-2.49-1-2 3.46 2.11 1.65c-.05.32-.08.65-.08.98s.03.66.08.98l-2.11 1.65 2 3.46 2.49-1c.52.41 1.08.74 1.69.98L11 21h4l.34-2.93c.61-.24 1.18-.57 1.7-.98l2.49 1 2-3.46-2.1-1.65zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',history:'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.6 1-1.7-3.3-2V8z',chat:'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 7h12v2H6zm0 4h9v2H6z',folder:'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z',file:'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 2v5h5z',send:'M4 12l1.41 1.41L11 7.83V20h2V7.83l5.59 5.58L20 12l-8-8z',chevron:'M9 18l6-6-6-6-1.41 1.41L12.17 12l-4.58 4.59z'};
function icon(name){const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d',icons[name]||icons.file);s.append(p);return s}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
for(const n of document.querySelectorAll('[data-icon]'))n.append(icon(n.dataset.icon));
$('settings').append(icon('settings'));$('send').append(icon('send'));
let fileRequest=0;
let current=localStorage.getItem('shell-session'),stream,state=null,page='chat',directory='.',fileParent='.',dialogId=null,toastTimer,settingsVersion=0;
const media=matchMedia('(prefers-color-scheme: dark)');
let prefs={seed:'#333333',mode:'system'};
try{prefs={...prefs,...JSON.parse(localStorage.getItem('shell-theme')||'{}')}}catch{}
async function api(path,data){const r=await fetch(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!r.ok){let m;try{m=(await r.json()).error}catch{}throw Error(m||'HTTP '+r.status)}return r.json()}
function toast(msg){$('snack').textContent=String(msg);$('snack').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('snack').hidden=true,4500)}
async function theme(){
  const seq=++settingsVersion;
  const dark=prefs.mode==='dark'||(prefs.mode==='system'&&media.matches);
  const tokens=await api('/api/theme?seed='+encodeURIComponent(prefs.seed)+'&dark='+(dark?1:0));
  if(seq!==settingsVersion)return;
  for(const [k,v] of Object.entries(tokens))document.documentElement.style.setProperty('--'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),v);
  document.documentElement.style.colorScheme=dark?'dark':'light';
  document.querySelector('meta[name=theme-color]').content=tokens.surface;
  localStorage.setItem('shell-theme',JSON.stringify(prefs));
}
media.addEventListener('change',()=>theme().catch(e=>toast(e.message)));
function show(name){
  page=name;for(const s of document.querySelectorAll('.page'))s.hidden=s.id!==name;
  for(const b of document.querySelectorAll('nav button')){if(b.dataset.page===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
  if(name==='sessions')loadSessions().catch(e=>toast(e.message));if(name==='files')loadFiles(state?.cwd||'.').catch(e=>toast(e.message));
}
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>show(b.dataset.page);
function row(name,subtitle,ico,fn){
  const b=el('button','list-row');b.append(icon(ico));const s=el('span','',name);if(subtitle)s.append(el('small','',subtitle));b.append(s,icon('chevron'));b.onclick=fn;return b;
}
async function loadSessions(){
  const list=await api('/api/sessions');$('session-list').replaceChildren();
  if(!list.length)$('session-list').append(el('p','empty','还没有会话。'));
  for(const s of list)$('session-list').append(row(s.title,s.cwd+(s.busy?' · 执行中':''),'chat',()=>openSession(s.id)));
  return list;
}
function sheet(title,content,onOk,okLabel='确定'){
  const d=$('sheet');if(d.open)d.close('cancel');d.dataset.kind='normal';
  $('sheet-title').textContent=title;$('sheet-content').replaceChildren(content);$('sheet-ok').textContent=okLabel;
  $('sheet-form').onsubmit=e=>{e.preventDefault();const ok=e.submitter?.value==='ok';d.close(ok?'ok':'cancel');Promise.resolve().then(()=>onOk?.(ok)).catch(e=>toast(e.message))};
  d.oncancel=e=>{e.preventDefault();d.close('cancel');Promise.resolve().then(()=>onOk?.(false)).catch(e=>toast(e.message))};d.showModal();
}
function field(label,control){const l=el('label','field');l.append(el('span','',label),control);return l}
$('import-session').onclick=async()=>{
  try{const list=await api('/api/import');if(!list.length)return toast('没有可导入的 Pi 会话');
    const select=el('select');for(const item of list){const o=el('option','',item.title+' · '+item.cwd);o.value=item.id;select.append(o)}
    const content=el('div');content.append(field('原生 Pi 会话',select),el('p','','导入会创建独立副本，不会修改终端的原始会话。请先结束原会话的运行任务。'));
    sheet('导入历史',content,async ok=>{if(ok){const s=await api('/api/import',{id:select.value});openSession(s.id)}},'导入');
  }catch(e){toast(e.message)}
};
$('new-session').onclick=()=>{
  const f=el('div'),cwd=el('input'),title=el('input');cwd.value='.';cwd.placeholder='相对服务器项目根目录';title.placeholder='可选';
  f.append(field('项目目录',cwd),field('会话名称',title));
  sheet('新建会话',f,async ok=>{if(!ok)return;const s=await api('/api/sessions',{cwd:cwd.value,title:title.value});openSession(s.id)},'创建');
};
function openSession(id){
  stream?.close();if($('sheet').open)$('sheet').close();current=id;localStorage.setItem('shell-session',id);state=null;dialogId=null;$('messages').replaceChildren();$('connection').textContent='连接中';$('project').textContent='正在加载';$('empty').hidden=false;show('chat');renderControls();
  const s=new EventSource('/api/sessions/'+id+'/events');stream=s;
  const receive=(e,patch=false)=>{if(stream!==s)return;try{const incoming=JSON.parse(e.data);state=patch?{...state,...incoming}:incoming;$('connection').textContent='已连接';renderChat();if(state.dialog&&state.dialog.id!==dialogId)extensionDialog(state.dialog);if(!state.dialog&&dialogId){dialogId=null;if($('sheet').open&&$('sheet').dataset.kind==='extension')$('sheet').close()}}catch(err){toast(err.message)}};
  s.onmessage=e=>receive(e);s.addEventListener('patch',e=>receive(e,true));
  s.onerror=()=>{if(stream!==s)return;$('connection').textContent='重连中';renderControls();if(s.readyState===EventSource.CLOSED){setTimeout(()=>{if(stream===s)openSession(id)},2500)}};
}
function renderControls(){
  $('send').disabled=!state?.ready||state.busy||$('connection').textContent!=='已连接';
  $('abort').hidden=!state?.busy;$('model').disabled=!state?.ready||state.busy;
}
function renderChat(){
  const list=$('messages'),bottom=list.scrollHeight-list.scrollTop-list.clientHeight<90;
  $('project').textContent=state.cwd+' · '+state.title;$('working').textContent=state.busy?'执行中…':state.ready?'就绪':'离线';
  $('model').textContent=state.model?.name||state.model?.id||'模型';renderControls();
  const fragment=document.createDocumentFragment();
  for(const m of state.messages){
    if(m.role==='toolResult')continue;
    if(m.text){const n=el('div','message '+(m.role==='user'?'user':'assistant'));if(m.role==='user')n.textContent=m.text;else n.append(markdown(m.text));fragment.append(n)}
    if(m.error)fragment.append(el('div','message error',m.error));
  }
  for(const t of state.tools){const d=el('details','tool');const label=t.name+' · '+({running:'执行中',done:'完成',error:'失败'}[t.status]||t.status);d.append(el('summary','',label),el('pre','',t.description+'\n'+t.output));fragment.append(d)}
  if(state.partial){const n=el('div','message assistant');n.append(markdown(state.partial));fragment.append(n)}
  if(state.error)fragment.append(el('div','message error',state.error));
  // Preserve expanded tool groups and scroll position when snapshots arrive.
  const opened=[...list.querySelectorAll('details')].map(x=>x.open);
  list.replaceChildren(fragment);[...list.querySelectorAll('details')].forEach((x,i)=>x.open=!!opened[i]);
  $('empty').hidden=!!list.children.length;
  if(bottom)list.scrollTop=list.scrollHeight;
}
$('project').onclick=()=>show('sessions');
$('composer').onsubmit=async e=>{e.preventDefault();const message=$('prompt').value.trim();if(!current||!message||!state?.ready||state.busy)return;$('send').disabled=true;try{await api('/api/sessions/'+current+'/prompt',{message});$('prompt').value=''}catch(e){toast(e.message);renderControls()}};
$('abort').onclick=()=>api('/api/sessions/'+current+'/abort',{}).catch(e=>toast(e.message));
$('model').onclick=async()=>{try{const id=current,models=await api('/api/sessions/'+id+'/models');const select=el('select');models.forEach((m,i)=>{const o=el('option','',m.name||m.provider+'/'+m.id);o.value=i;select.append(o);if(m.provider===state?.model?.provider&&m.id===state?.model?.id)select.value=i});sheet('选择模型',field('可用模型',select),async ok=>{if(ok&&models[select.value])await api('/api/sessions/'+id+'/model',models[select.value])})}catch(e){toast(e.message)}};
function extensionDialog(d){
  dialogId=d.id;const id=current,content=el('div');let control;
  if(d.message)content.append(el('p','',d.message));
  if(d.method==='select'){control=el('select');for(const v of d.options||[]){const o=el('option','',v);o.value=v;control.append(o)}content.append(field('选择',control))}
  if(['input','editor'].includes(d.method)){control=el(d.method==='editor'?'textarea':'input');control.value=d.prefill||'';control.placeholder=d.placeholder||'';content.append(field('输入',control))}
  sheet(d.title||'Pi 需要确认',content,async ok=>{const reply={id:d.id};if(d.method==='confirm')reply.confirmed=ok;else if(!ok)reply.cancelled=true;else reply.value=control.value;await api('/api/sessions/'+id+'/dialog',reply)},'确认');$('sheet').dataset.kind='extension';
}
async function loadFiles(p){
  const request=++fileRequest;const data=await api('/api/files?path='+encodeURIComponent(p));if(request!==fileRequest)return;$('file-list').replaceChildren();$('file-path').textContent=p;
  if('text'in data){$('file-text').hidden=false;$('file-text').textContent=data.text;fileParent=directory;return}
  $('file-text').hidden=true;directory=data.path;$('file-path').textContent=directory;
  for(const entry of data.entries){const dest=(directory==='.'?'':directory+'/')+entry.name;$('file-list').append(row(entry.name,null,entry.directory?'folder':'file',()=>loadFiles(dest).catch(e=>toast(e.message))))}
}
$('up').onclick=()=>{const p=$('file-text').hidden?directory.split('/').slice(0,-1).join('/')||'.':fileParent;loadFiles(p).catch(e=>toast(e.message))};
$('settings').onclick=()=>{
  if(state?.dialog)return toast('请先完成 Pi 的确认');
  const content=el('div'),swatches=el('div','swatches');
  for(const [name,color] of [['黑白灰','#333333'],['蓝','#245DB7'],['红','#B32635'],['紫','#7655B5'],['橙','#A85316'],['粉','#A44875']]){
    const b=el('button','swatch');b.type='button';b.style.background=color;b.title=name;b.setAttribute('aria-label',name);b.setAttribute('aria-pressed',String(prefs.seed===color));b.onclick=()=>{prefs.seed=color;custom.value=color;for(const x of swatches.children)x.setAttribute('aria-pressed',String(x===b));theme().catch(e=>toast(e.message))};swatches.append(b)
  }
  const custom=el('input');custom.type='color';custom.value=prefs.seed;custom.oninput=()=>{prefs.seed=custom.value;for(const x of swatches.children)x.setAttribute('aria-pressed','false');theme().catch(e=>toast(e.message))};
  const mode=el('select');for(const [v,label] of [['system','跟随系统'],['light','浅色'],['dark','深色']]){const o=el('option','',label);o.value=v;mode.append(o)}mode.value=prefs.mode;mode.onchange=()=>{prefs.mode=mode.value;theme().catch(e=>toast(e.message))};
  content.append(el('p','','主题颜色'),swatches,field('自定义主题色',custom),field('外观',mode));sheet('设置',content,null,'完成');
};
theme().catch(e=>toast(e.message));
loadSessions().then(list=>{if(current&&list.some(s=>s.id===current))openSession(current);else if(list.length)openSession(list[0].id);else{show('sessions');renderControls()}}).catch(e=>toast(e.message));