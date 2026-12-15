// DOM-only Markdown subset. No model-supplied HTML, scripts or remote images.
function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n}
function inline(parent,source){
  const re=/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^\s)]+\))/g;let at=0;
  for(const m of source.matchAll(re)){
    parent.append(document.createTextNode(source.slice(at,m.index)));const t=m[0];let n;
    if(t.startsWith('\x60'))n=node('code',t.slice(1,-1));
    else if(t.startsWith('**'))n=node('strong',t.slice(2,-2));
    else if(t.startsWith('*'))n=node('em',t.slice(1,-1));
    else{const i=t.indexOf(']('),label=t.slice(1,i),href=t.slice(i+2,-1);try{const u=new URL(href);if(!['http:','https:'].includes(u.protocol))throw Error();n=node('a',label);n.href=u.href;n.target='_blank';n.rel='noopener noreferrer'}catch{n=node('span',label)}}
    parent.append(n);at=m.index+t.length;
  }parent.append(document.createTextNode(source.slice(at)));
}
export function markdown(source){
  const out=node('div');out.className='markdown';const lines=String(source).split('\n');let i=0;
  while(i<lines.length){let l=lines[i];if(!l.trim()){i++;continue}
    if(/^\x60{3}/.test(l)){const label=l.slice(3).trim();let block=[];i++;while(i<lines.length&&!/^\x60{3}/.test(lines[i]))block.push(lines[i++]);if(i<lines.length)i++;
      const wrap=node('div');wrap.className='code-block';const head=node('div',label||'代码');head.className='code-head';const copy=node('button','复制');copy.type='button';copy.className='text-button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(block.join('\n'));copy.textContent='已复制'}catch{copy.textContent='复制失败'}};head.append(copy);const pre=node('pre'),code=node('code',block.join('\n'));pre.append(code);wrap.append(head,pre);out.append(wrap);continue}
    const h=l.match(/^(#{1,6})\s+(.*)$/);if(h){const n=node('h'+Math.min(h[1].length+2,6));inline(n,h[2]);out.append(n);i++;continue}
    const isList=x=>x.match(/^\s*([-+*]|\d+\.)\s+(.*)$/);
    if(isList(l)){const ordered=/\d/.test(isList(l)[1]),list=node(ordered?'ol':'ul');while(i<lines.length&&isList(lines[i])&&/\d/.test(isList(lines[i])[1])===ordered){const li=node('li');inline(li,isList(lines[i++])[2]);list.append(li)}out.append(list);continue}
    if(/^>\s?/.test(l)){const n=node('blockquote');inline(n,l.replace(/^>\s?/,''));out.append(n);i++;continue}
    const p=node('p');inline(p,l);i++;while(i<lines.length&&lines[i].trim()&&!/^(?:\x60{3}|#{1,6}\s|>)/.test(lines[i])&&!isList(lines[i])){p.append(document.createTextNode('\n'));inline(p,lines[i++])}out.append(p);
  }return out;
}