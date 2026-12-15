import {markdown} from './markdown.js';
import {timeline} from './timeline.js';
const $=id=>document.getElementById(id);
const icons={settings:'M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.08-.98l2.11-1.65-2-3.46-2.49 1a7.3 7.3 0 0 0-1.7-.98L15 3h-4l-.38 2.93c-.61.24-1.17.57-1.69.98l-2.49-1-2 3.46 2.11 1.65c-.05.32-.08.65-.08.98s.03.66.08.98l-2.11 1.65 2 3.46 2.49-1c.52.41 1.08.74 1.69.98L11 21h4l.34-2.93c.61-.24 1.18-.57 1.7-.98l2.49 1 2-3.46-2.1-1.65zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',history:'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.6 1-1.7-3.3-2V8z',chat:'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 7h12v2H6zm0 4h9v2H6z',folder:'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z',file:'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 2v5h5z',send:'M4 12l1.41 1.41L11 7.83V20h2V7.83l5.59 5.58L20 12l-8-8z',terminal:'M3 4h18v16H3zm2 2v12h14V6zm2 2 4 4-4 4 1.4 1.4L14 12 8.4 6.6zM13 15h4v2h-4z',edit:'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0L15.13 5.1l3.75 3.75z',chevron:'M9 18l6-6-6-6-1.41 1.41L12.17 12l-4.58 4.59z'};
function icon(name){const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d',icons[name]||icons.file);s.append(p);return s}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
for(const n of document.querySelectorAll('[data-icon]'))n.append(icon(n.dataset.icon));
$('settings').append(icon('settings'));$('send').append(icon('send'));
let fileRequest=0;const rendered=new Map();let submitting=false;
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
  stream?.close();if($('sheet').open)$('sheet').close();current=id;localStorage.setItem('shell-session',id);state=null;dialogId=null;rendered.clear();$('messages').replaceChildren();$('connection').textContent='连接中';$('project').textContent='正在加载';$('empty').hidden=false;show('chat');renderControls();
  const s=new EventSource('/api/sessions/'+id+'/events');stream=s;
  const receive=(e,patch=false)=>{if(stream!==s)return;try{const incoming=JSON.parse(e.data);state=patch?{...state,...incoming}:incoming;$('connection').textContent='已连接';renderChat();}catch(err){toast(err.message)}};
  s.onmessage=e=>receive(e);s.addEventListener('patch',e=>receive(e,true));
  s.onerror=()=>{if(stream!==s)return;$('connection').textContent='重连中';renderControls();if(s.readyState===EventSource.CLOSED){setTimeout(()=>{if(stream===s)openSession(id)},2500)}};
}
function renderControls(){
  $('send').disabled=submitting||!state?.ready||state.busy||$('connection').textContent!=='已连接'||!$('prompt').value.trim();
  $('abort').hidden=!state?.busy;$('model').disabled=!state?.ready||state.busy;
}
function toolNode(t,previous){
  const d=el('details','tool');d.open=!!previous?.open;
  const s=el('summary','tool-summary');
  const name=t.name||'tool',category=name==='read'?'读取文件':name==='edit'?'修改文件':name==='write'?'写入文件':name==='bash'?'执行命令':name;
  s.append(icon(name==='bash'?'terminal':name==='edit'||name==='write'?'edit':'file'));
  const label=el('span','tool-label',category);
  if(t.target)label.append(el('small','tool-target',t.target));s.append(label);
  if(t.diff){const n=el('span','diff-count','+'+(t.added||0)+' −'+(t.removed||0));s.append(n)}
  const status={running:'执行中',pending:'等待',done:'完成',error:'失败',unknown:'状态未知'}[t.status]||t.status;
  s.append(el('span','tool-status '+t.status,status),icon('chevron'));d.append(s);
  const content=el('div','tool-detail');
  if(t.description){const pre=el('pre','',t.description);content.append(el('div','tool-caption','参数'),pre)}
  if(t.diff){
    const wrap=el('div','diff-view'),pre=el('pre','diff-lines');
    for(const line of t.diff.split('\n'))pre.append(el('span',line.startsWith('+')&&!line.startsWith('+++')?'diff-add':line.startsWith('-')&&!line.startsWith('---')?'diff-remove':'',line+'\n'));
    wrap.append(pre);content.append(el('div','tool-caption',t.diffTruncated?'Pi 实际 Diff（部分预览）':'Pi 实际 Diff'),wrap);
  }
  if(t.output)content.append(el('div','tool-caption','输出'),el('pre','',t.output));
  d.append(content);return d;
}
function dialogNode(d){
  const n=el('section','inline-dialog');n.setAttribute('aria-label','Pi 需要确认');
  n.append(el('h3','',d.title||'Pi 需要确认'));if(d.message)n.append(el('p','',d.message));
  let control;
  if(d.method==='select'){control=el('select');for(const v of d.options||[]){const o=el('option','',v);o.value=v;control.append(o)}n.append(field('选择',control))}
  if(['input','editor'].includes(d.method)){control=el(d.method==='editor'?'textarea':'input');control.value=d.prefill||'';control.placeholder=d.placeholder||'';n.append(field('输入',control))}
  const actions=el('div','dialog-actions'),cancel=el('button','text-button','取消'),ok=el('button','filled',d.method==='confirm'?'确认':'提交');actions.append(cancel,ok);n.append(actions);
  const id=current;
  async function reply(yes){cancel.disabled=ok.disabled=true;const payload={id:d.id};if(d.method==='confirm')payload.confirmed=yes;else if(!yes)payload.cancelled=true;else payload.value=control.value;
    try{await api('/api/sessions/'+id+'/dialog',payload)}catch(e){toast(e.message);cancel.disabled=ok.disabled=false}}
  cancel.onclick=()=>reply(false);ok.onclick=()=>reply(true);return n;
}
function renderChat(){
  const list=$('messages'),bottom=list.scrollHeight-list.scrollTop-list.clientHeight<90;
  $('project').textContent=state.cwd+' · '+state.title;$('working').textContent=state.dialog?'等待确认':state.busy?'执行中…':state.ready?'就绪':'离线';
  $('model').textContent=state.model?.name||state.model?.id||'模型';renderControls();
  const items=timeline(state);
  if(state.dialog)items.push({kind:'dialog',key:'dialog:'+state.dialog.id,dialog:state.dialog});
  if(state.busy&&!state.partial&&!state.dialog)items.push({kind:'working',key:'working',text:'Pi 正在工作…'});
  if(!state.ready)items.push({kind:'retry',key:'retry',text:'重新连接 Pi'});
  const wanted=new Set(items.map(x=>x.key));
  for(const [key,v] of rendered)if(!wanted.has(key)){v.node.remove();rendered.delete(key)}
  items.forEach((item,i)=>{
    const signature=JSON.stringify(item),old=rendered.get(item.key);let n=old?.node;
    if(!old||old.signature!==signature){
      if(item.kind==='tool')n=toolNode(item,old?.node);
      else if(item.kind==='dialog')n=dialogNode(item.dialog);
      else if(item.kind==='retry'){n=el('button','outlined',item.text);n.onclick=()=>openSession(current)}
      else if(item.kind==='working'){n=el('div','working-indicator',item.text);n.setAttribute('role','status')}
      else {n=el('div','message '+item.kind);if(item.kind==='assistant')n.append(markdown(item.text));else n.textContent=item.text}
      if(old?.node.parentNode===list)old.node.replaceWith(n);
      rendered.set(item.key,{node:n,signature});
    }
    if(list.children[i]!==n)list.insertBefore(n,list.children[i]||null);
  });
  $('empty').hidden=!!items.length;
  if(bottom)list.scrollTop=list.scrollHeight;
}
$('project').onclick=()=>show('sessions');
function resizePrompt(){const p=$('prompt');p.style.height='auto';p.style.height=Math.min(p.scrollHeight,160)+'px';renderControls()}
$('prompt').addEventListener('input',resizePrompt);
$('composer').onsubmit=async e=>{e.preventDefault();const message=$('prompt').value.trim(),id=current;if(!id||!message||!state?.ready||state.busy||submitting)return;submitting=true;renderControls();try{await api('/api/sessions/'+id+'/prompt',{message});if(current===id&&$('prompt').value.trim()===message)$('prompt').value=''}catch(e){toast(e.message)}finally{submitting=false;resizePrompt()}};
$('abort').onclick=()=>api('/api/sessions/'+current+'/abort',{}).catch(e=>toast(e.message));
$('model').onclick=async()=>{try{const id=current,models=await api('/api/sessions/'+id+'/models');const select=el('select');models.forEach((m,i)=>{const o=el('option','',m.name||m.provider+'/'+m.id);o.value=i;select.append(o);if(m.provider===state?.model?.provider&&m.id===state?.model?.id)select.value=i});sheet('选择模型',field('可用模型',select),async ok=>{if(ok&&models[select.value])await api('/api/sessions/'+id+'/model',models[select.value])})}catch(e){toast(e.message)}};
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