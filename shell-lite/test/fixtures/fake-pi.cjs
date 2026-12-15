#!/usr/bin/env node
const readline=require('node:readline');
let messages=[],waiting=null,model={id:'fake',provider:'test',name:'Test model'};
const emit=x=>console.log(JSON.stringify(x));
const message=m=>{messages.push(m);emit({type:'message_end',message:m})};
const finish=()=>{message({role:'assistant',content:[{type:'text',text:'hello world'}]});emit({type:'agent_settled'})};
readline.createInterface({input:process.stdin}).on('line',line=>{
 const c=JSON.parse(line);let data={};
 if(c.type==='extension_ui_response'){if(waiting===c.id){waiting=null;message({role:'assistant',content:[{type:'text',text:c.confirmed?'确认完成':'已取消'}]});emit({type:'agent_settled'})}return}
 if(c.type==='get_state')data={isStreaming:false,model};
 if(c.type==='get_messages')data={messages};
 if(c.type==='get_available_models')data={models:[model,{id:'alternate',provider:'test',name:'Alternate'}]};
 if(c.type==='set_model'){model={id:c.modelId,provider:c.provider,name:c.modelId};data=model}
 if(c.type==='abort'){waiting=null;emit({type:'agent_settled',aborted:true})}
 if(c.type==='prompt'){
  data={disposition:'started'};emit({type:'agent_start'});message({role:'user',content:c.message});
  setTimeout(()=>emit({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'hello'}}),100);
  if(c.message==='Mobile test'){
   setTimeout(()=>{
    const id='edit-call';message({role:'assistant',content:[{type:'text',text:'正在修改文件。'},{type:'toolCall',id,name:'edit',arguments:{path:'hello.txt',oldText:'hello',newText:'world'}}]});
    emit({type:'tool_execution_start',toolCallId:id,toolName:'edit',args:{path:'hello.txt'}});
    const result={content:[{type:'text',text:'Successfully replaced text'}],details:{patch:'--- hello.txt\n+++ hello.txt\n@@ -1 +1 @@\n-hello\n+world'}};
    emit({type:'tool_execution_end',toolCallId:id,toolName:'edit',result,isError:false});
    message({role:'toolResult',toolCallId:id,toolName:'edit',...result,isError:false});
    message({role:'assistant',content:[{type:'text',text:'是否继续？'}]});
    waiting='confirm-1';emit({type:'extension_ui_request',id:waiting,method:'confirm',title:'继续执行',message:'确认运行测试'});
   },250)
  }else setTimeout(finish,600);
 }
 emit({type:'response',id:c.id,success:true,data});
});