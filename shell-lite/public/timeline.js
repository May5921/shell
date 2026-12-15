// Compose the transcript from Pi's authoritative message blocks and tool IDs.
export function timeline(state){
  const messages=state.messages||[],live=state.tools||[];
  const results=new Map(messages.filter(m=>m.role==='toolResult').map(m=>[m.toolCallId,m]));
  const running=new Map(live.map(t=>[t.id,t]));
  const seen=new Set(),out=[];
  function tool(id,base={}){
    if(!id||seen.has(id))return;seen.add(id);
    const r=results.get(id),t=running.get(id);
    out.push({kind:'tool',key:'tool:'+id,...base,...t,...(r?{name:r.tool||t?.name||base.name,status:r.status,output:r.output,diff:r.diff||t?.diff,added:r.diff?r.added:t?.added,removed:r.diff?r.removed:t?.removed,diffTruncated:r.diff?r.diffTruncated:t?.diffTruncated}:{}),status:r?.status||t?.status||(state.busy?'pending':'unknown')});
  }
  function fallback(seq){for(const t of live)if(t.after===seq)tool(t.id,t)}
  for(const m of messages){
    if(m.role==='user'){if(m.text)out.push({kind:'user',key:'m:'+m.seq,text:m.text})}
    if(m.role==='assistant'){
      if(m.blocks?.length){m.blocks.forEach((b,i)=>{if(b.type==='toolCall')tool(b.id,b);else if(b.text)out.push({kind:'assistant',key:'m:'+m.seq+':'+i,text:b.text})})}
      else if(m.text)out.push({kind:'assistant',key:'m:'+m.seq,text:m.text});
      if(m.error)out.push({kind:'error',key:'error:'+m.seq,text:m.error});
    }
    if(m.role==='toolResult')tool(m.toolCallId,{name:m.tool});
    fallback(m.seq);
  }
  for(const t of live)tool(t.id,t);
  if(state.partial)out.push({kind:'assistant',key:'partial',text:state.partial});
  if(state.error)out.push({kind:'error',key:'error',text:state.error});
  return out;
}