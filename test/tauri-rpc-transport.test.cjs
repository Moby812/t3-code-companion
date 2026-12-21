const test=require("node:test"),assert=require("node:assert/strict");const {TauriRpcTransport}=require("../dist-electron/shared/tauri-rpc-transport");const {RpcCore}=require("../dist-electron/shared/rpc-core");const {imageFingerprint}=require("../dist-electron/main/image-uploads");
test("native Tauri transport uses the exact injected handshake without exposing bearer",async()=>{
 let cb,off=false;const calls=[];const port={listen:async(name,f)=>{assert.equal(name,"native-rpc-socket");cb=f;return()=>{off=true;}},invoke:async(name,args)=>{calls.push({name,args});if(name==="rpc_authorized")return true;if(name==="rpc_socket_open")return 11;if(name==="rpc_shell")return {threads:[],projects:[]};if(name==="rpc_socket_send"){const m=JSON.parse(args.frame);if(m._tag==="Request"){const payload=m.tag==="server.getConfig"?{environment:{environmentId:"env1",orchestrationProtocolVersion:2},providers:[]}:{};queueMicrotask(()=>cb({payload:{id:11,kind:"message",data:JSON.stringify({_tag:"Exit",requestId:m.id,exit:{_tag:"Success",value:payload}})}}));}}}};
 const tr=new TauriRpcTransport(port),core=new RpcCore(tr);await core.connect();assert.deepEqual((await core.projectList()).projects,[]);const sends=calls.filter(c=>c.name==="rpc_socket_send").map(c=>JSON.parse(c.args.frame).tag);assert.deepEqual(sends,["server.probe","server.getConfig"]);assert.equal(JSON.stringify(calls).includes("Bearer"),false);await core.disconnect();await tr.dispose();assert.equal(off,true);
});
test("image fingerprint is identical to Electron for exact bytes and route",async()=>{const tr=new TauriRpcTransport({});const route=["hello",null,"p"],images=[{name:"a.png",mimeType:"image/png",bytes:Buffer.from([1,2,3,4])}];assert.equal(await tr.fingerprint(route,images),imageFingerprint(route,images));});
test("failed native send closes socket instead of replaying",async()=>{let sent=0,closed=0;const tr=new TauriRpcTransport({listen:async()=>()=>{},invoke:async(n)=>{if(n==="rpc_socket_open")return 1;if(n==="rpc_socket_send"){sent++;throw Error("unavailable");}if(n==="rpc_socket_close")closed++;}});const ws=await tr.openSocket();let events=0;ws.addEventListener("close",()=>events++);ws.send("one");ws.send("two");await new Promise(r=>setTimeout(r,20));assert.equal(sent,1);assert.equal(events,1);assert.equal(closed,1);await tr.dispose();});

test("Tauri creates a fresh thread rather than requiring an existing empty projection; retry is idempotent",async()=>{
 const provider={instanceId:"codex",enabled:true,installed:true,status:"ready",availability:"available",auth:{status:"authenticated"},models:[{slug:"gpt-test",name:"GPT",capabilities:{optionDescriptors:[]}}]};
 const project={id:"p",title:"Project",workspaceRoot:"C:/fixture",defaultModelSelection:{instanceId:"codex",model:"gpt-test"}};
 const created=new Map(),commands=[],seen=[];let cb,refuse=false;
 const port={listen:async(n,f)=>{cb=f;return()=>{};},invoke:async(n,args)=>{
  if(n==="rpc_authorized")return true;if(n==="rpc_socket_open")return 11;if(n==="rpc_shell")return {threads:[],projects:[project]};if(n==="rpc_socket_close")return;
  if(n!=="rpc_socket_send")throw Error("unexpected "+n);const m=JSON.parse(args.frame);if(m._tag!=="Request")return;const p=m.payload;seen.push(m.tag);let value={},failure;
  if(m.tag==="server.getConfig")value={environment:{environmentId:"env1",orchestrationProtocolVersion:2},providers:[provider]};
  else if(m.tag==="projects.ensureScratch")value={projectId:"scratch-fixture"};
  else if(m.tag==="orchestration.launchThread"){
   commands.push(p);if(p.reuseExistingThread===true){failure={_tag:"Failure",cause:"ProjectionStoreThreadNotFoundError: no orchestration projection exists"};}
   else{assert.equal(p.reuseExistingThread,false);assert.equal(p.runtimeMode,"approval-required");const projection={thread:{id:p.threadId,projectId:p.projectId,title:p.title},runs:[],runtimeRequests:[],visibleTurnItems:[]};created.set(p.threadId,projection);value={threadId:p.threadId,projection};}
  }else if(m.tag==="orchestration.getThreadProjection"){value=created.get(p.threadId);assert.ok(value);}
  else if(m.tag==="orchestration.dispatchCommand"){if(refuse)failure={_tag:"Failure",cause:"synthetic-private-payload-do-not-expose"};else assert.equal(p.type,"message.dispatch");}
  else if(m.tag!=="server.probe")throw Error("unexpected "+m.tag);
  queueMicrotask(()=>cb({payload:{id:11,kind:"message",data:JSON.stringify({_tag:"Exit",requestId:m.id,exit:failure??{_tag:"Success",value}})}}));
 }};
 const tr=new TauriRpcTransport(port),core=new RpcCore(tr),model={instanceId:"codex",model:"gpt-test"};
 try{
  const fresh=await core.launchThread("fixture","p",model,[],"stable-retry");assert.ok(fresh.threadId);assert.deepEqual(await core.launchThread("fixture","p",model,[],"stable-retry"),fresh);assert.equal(commands.length,1);
  const noProject=await core.launchThread("fixture",undefined,model,[],"scratch-retry");assert.ok(noProject.threadId);assert.equal(commands[1].projectId,"scratch-fixture");assert.ok(seen.includes("projects.ensureScratch"));
  await core.sendThread(fresh.threadId,"next");refuse=true;
  await assert.rejects(core.sendThread(fresh.threadId,"refused"),e=>e.message.includes("отправка сообщения")&&!e.message.includes("private-payload"));assert.equal(seen.filter(x=>x==="orchestration.dispatchCommand").length,2);
 }finally{await core.disconnect();await tr.dispose();}
});

test("Tauri RPC waiting approval maps to the accurate live card and rechecks before sending only the selected decision",async()=>{
 const thread={id:"test-thread",title:"Fixture"};
 const request={id:"waiting-fixture",nodeId:"n",providerTurnId:"pt",nativeRequestRef:"fixture",kind:"command",status:"pending",responseCapability:{type:"live",providerSessionId:"fixture"},createdAt:"2026-01-01"};
 const item={id:"test-item",threadId:thread.id,runId:"r",nodeId:"n",providerTurnId:"pt",status:"waiting",title:"Confirm command",type:"approval_request",requestId:request.id,requestKind:"command",prompt:"Get-Content fixture.txt",updatedAt:"2026-01-01"};
 const projection={thread,runs:[{id:"r",ordinal:1,status:"running"}],runtimeRequests:[request],visibleTurnItems:[{sourceThreadId:thread.id,visibility:"local",item}]};
 let cb,confirm=false;const writes=[];const port={listen:async(n,f)=>{cb=f;return()=>{};},invoke:async(n,args)=>{
  if(n==="rpc_authorized")return true;if(n==="rpc_socket_open")return 11;if(n==="rpc_shell")return {threads:[],projects:[]};if(n==="rpc_socket_close")return;
  if(n!=="rpc_socket_send")throw Error("unexpected "+n);const m=JSON.parse(args.frame);if(m._tag!=="Request")return;
  let value={};if(m.tag==="server.getConfig")value={environment:{environmentId:"env1",orchestrationProtocolVersion:2},providers:[]};else if(m.tag==="orchestration.getThreadProjection")value=m.payload.fields?{...projection,visibleTurnItems:[]}:projection;else if(m.tag==="orchestration.dispatchCommand"){writes.push(m.payload);if(confirm){request.status="resolved";request.decision=m.payload.decision;}}else if(m.tag!=="server.probe")throw Error("unexpected "+m.tag);
  queueMicrotask(()=>cb({payload:{id:11,kind:"message",data:JSON.stringify({_tag:"Exit",requestId:m.id,exit:{_tag:"Success",value}})}}));
 }};
 const tr=new TauriRpcTransport(port),core=new RpcCore(tr);
 try{const data=await core.threadRead(thread.id);assert.equal(data.thread.status,"waiting");const candidate=data.approvals[0];assert.ok(candidate);assert.match(candidate.detail,/Get-Content fixture.txt/);
  await assert.rejects(core.respondApproval(candidate,"acceptAlways",()=>true));await assert.rejects(core.respondApproval(candidate,"accept",()=>false),/Карточка изменилась/);assert.equal(writes.length,0);
  await assert.rejects(core.respondApproval(candidate,"decline",()=>true),/не подтвердил/);assert.equal(writes.length,1);assert.equal((await core.threadRead(thread.id,true)).approvals.length,1);
  confirm=true;await core.respondApproval(candidate,"decline",()=>true);assert.equal(writes.length,2);assert.equal(writes[1].decision,"decline");assert.equal(writes[1].type,"runtime-request.respond");assert.equal(writes[1].requestId,request.id);
  await assert.rejects(core.respondApproval(candidate,"accept",()=>true));assert.equal(writes.length,2);
 }finally{await core.disconnect();await tr.dispose();}
});
