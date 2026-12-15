import test from 'node:test';
import assert from 'node:assert/strict';
import {timeline} from '../public/timeline.js';
test('interleave assistant text, actual tool result and subsequent assistant text without duplicates',()=>{
 const state={busy:false,messages:[
 {seq:1,role:'user',text:'fix it'},
 {seq:2,role:'assistant',blocks:[{type:'text',text:'Inspecting'},{type:'toolCall',id:'a',name:'edit',target:'app.js'},{type:'text',text:'Applying'}]},
 {seq:3,role:'toolResult',toolCallId:'a',tool:'edit',status:'done',output:'Done',diff:'@@ -1 +1 @@\n-old\n+new',added:1,removed:1},
 {seq:4,role:'assistant',text:'Complete'}],tools:[{id:'a',name:'edit',after:2,status:'done'}]};
 const items=timeline(state);assert.deepEqual(items.map(x=>x.kind),['user','assistant','tool','assistant','assistant']);
 assert.equal(items[2].diff,'@@ -1 +1 @@\n-old\n+new');assert.equal(items[2].added,1);assert.equal(items[2].removed,1);
});
test('unmatched live tool is displayed once and unknown results are not invented',()=>{
 const items=timeline({busy:true,messages:[{role:'user',seq:1,text:'go'},{role:'assistant',seq:2,blocks:[{type:'toolCall',id:'a',name:'read'}]}],tools:[{id:'b',name:'bash',status:'running',after:2}],partial:'Working'});
 assert.deepEqual(items.map(x=>x.kind),['user','tool','tool','assistant']);assert.equal(items[1].status,'pending');assert.equal(items[2].status,'running');
});