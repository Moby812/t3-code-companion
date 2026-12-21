const test=require("node:test"),assert=require("node:assert/strict");const {ShellChanges,ShellEvents}=require("../dist-electron/main/shell-events");
const snapshot=(threads)=>({kind:"snapshot",snapshot:{threads}});
const item=(id,status,latestRunId)=>({id,status,latestRunId,snoozedUntil:null,delegatedFrom:null});
test("shell updates only invalidate MCP list when active state changes",()=>{
 const c=new ShellChanges();assert.equal(c.accept(snapshot([item("a","idle",null)])),true);
 assert.equal(c.accept({kind:"thread.updated",location:"active",thread:{...item("a","idle",null),latestVisibleMessage:{text:"test"}}}),false);
 assert.equal(c.accept({kind:"thread.updated",location:"active",thread:item("a","running","r1")}),true);
 assert.equal(c.accept({kind:"thread.updated",location:"active",thread:{...item("a","running","r1"),latestVisibleMessage:{text:"more"}}}),false);
 assert.equal(c.accept({kind:"thread.patched",location:"active",threadId:"a",patch:{status:"waiting"}}),true);
 assert.equal(c.accept({kind:"thread.patched",location:"active",threadId:"a",patch:{status:"completed"}}),true);
 assert.equal(c.accept({kind:"thread.removed",location:"archive",threadId:"a"}),false);
});
test("ignore snoozed and delegated threads and re-snapshot rather than guessing",()=>{
 const c=new ShellChanges();c.accept(snapshot([]));
 assert.equal(c.accept({kind:"thread.updated",location:"active",thread:{...item("a","running","r"),snoozedUntil:"later"}}),false);
 assert.equal(c.accept({kind:"thread.updated",location:"active",thread:{...item("b","running","r2"),delegatedFrom:{threadId:"a"}}}),false);
 assert.throws(()=>c.accept({kind:"snapshot-required"}));
});
test("socket subscribes, acks, ignores text-only updates, and falls back on disconnect",async()=>{
 class Fake extends EventTarget{readyState=1;messages=[];send(x){this.messages.push(JSON.parse(x))}close(){this.readyState=3;}}
 const socket=new Fake(),modes=[],changes=[];const stream=new ShellEvents(async()=>socket,()=>changes.push("change"),s=>modes.push(s));
 stream.start();await new Promise(r=>setImmediate(r));socket.dispatchEvent(new Event("open"));
 assert.equal(socket.messages[0].tag,"orchestration.subscribeShell");assert.equal(socket.messages.filter(m=>m._tag==="Request").length,1);
 const chunk=(v)=>socket.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({_tag:"Chunk",requestId:"1",values:[v]})}));
 chunk(snapshot([item("a","idle",null)]));assert.equal(modes.at(-1),"connecting");assert.equal(changes.length,0);assert.equal(socket.messages.at(-1)._tag,"Ack");
 chunk({kind:"synchronized"});assert.equal(modes.at(-1),"live");assert.equal(changes.length,1);
 chunk({kind:"thread.updated",location:"active",thread:item("a","running","r1")});assert.equal(changes.length,2);
 chunk({kind:"thread.updated",location:"active",thread:{...item("a","running","r1"),title:"same"}});assert.equal(changes.length,2);
 socket.dispatchEvent(new Event("close"));assert.equal(modes.at(-1),"fallback");stream.stop();
});

test("already-open native socket subscribes immediately without synthetic open events",async()=>{class Fake extends EventTarget{readyState=1;messages=[];send(x){this.messages.push(JSON.parse(x))}close(){this.readyState=3;}}const socket=new Fake(),modes=[];const stream=new ShellEvents(async()=>socket,()=>{},m=>modes.push(m));try{stream.start();await new Promise(r=>setImmediate(r));assert.equal(socket.messages.length,1);assert.equal(socket.messages[0].tag,"orchestration.subscribeShell");for(const v of [snapshot([]),{kind:"synchronized"}])socket.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({_tag:"Chunk",requestId:"1",values:[v]})}));assert.equal(modes.at(-1),"live");}finally{stream.stop();}});
