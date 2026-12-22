const test=require('node:test'),assert=require('node:assert/strict');
const {normalizeRpcModels,normalizeRpcThread,applyRpcThreadEvent,RpcWire}=require('../dist-electron/main/t3-rpc-adapter.js');
const {selectableModels}=require('../dist-electron/shared/model-catalog.js');
test('native provider catalog hides unavailable providers and maps real options',()=>{
 const config={providers:[{instanceId:'codex',displayName:'Codex',enabled:true,installed:true,status:'ready',availability:'available',auth:{status:'authenticated'},models:[{slug:'gpt-test',name:'GPT',capabilities:{optionDescriptors:[{id:'reasoningEffort',type:'select',currentValue:'medium',options:[{id:'medium'},{id:'high'}]}]}}]},{instanceId:'disabled',enabled:false,installed:true,models:[{slug:'bad'}]}]};
 const models=selectableModels(normalizeRpcModels(config));assert.equal(models.length,1);assert.deepEqual(models[0].options,[{id:'reasoningEffort',values:['medium','high'],default:'medium'}]);
});
test('native selected thread retains actual run status and detail, final result and pending approvals',()=>{
 const data={thread:{id:'t',projectId:'p'},runs:[{id:'r',ordinal:1,status:'running',startedAt:'2026-01-01T00:00:00Z'}],runtimeRequests:[],visibleTurnItems:[]};
 const update=(type,payload)=>applyRpcThreadEvent(data,{type,payload},'t');
 update('turn-item.updated',{id:'i',threadId:'t',runId:'r',type:'command_execution',status:'running',input:'npm test'});
 let view=normalizeRpcThread(data,'t3-thread://v2/env/t');assert.equal(view.thread.activeRunId,'r');assert.equal(view.items[0].commandInput,'npm test');
 update('runtime-request.updated',{id:'q',kind:'command',status:'pending'});view=normalizeRpcThread(data,'');assert.equal(view.thread.status,'waiting');assert.equal(view.thread.pendingRequestCount,1);
 update('runtime-request.updated',{id:'q',kind:'command',status:'resolved'});update('run.updated',{id:'r',ordinal:1,status:'completed'});view=normalizeRpcThread(data,'');assert.equal(view.recentRuns[0].status,'completed');assert.equal(view.thread.activeRunId,undefined);
});
test('native RPC wire correlates unary and streaming messages, acknowledges and interrupts',async()=>{
 class FakeSocket extends EventTarget{
  readyState=1;messages=[];send(x){const m=JSON.parse(x);this.messages.push(m);if(m._tag==='Request'&&m.tag==='server.probe')queueMicrotask(()=>this.emit({_tag:'Exit',requestId:m.id,exit:{_tag:'Success',value:{serverTime:'ok'}}}));}
  emit(m){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(m)}));}
  close(){this.readyState=3;}
 }
 const sock=new FakeSocket(),wire=new RpcWire(async()=>sock);
 assert.deepEqual(await wire.request('server.probe',{}),{serverTime:'ok'});
 let events=[];const off=await wire.subscribe('orchestration.subscribeThread',{threadId:'t'},v=>events.push(v),()=>{});
 const req=sock.messages.find(m=>m.tag==='orchestration.subscribeThread');sock.emit({_tag:'Chunk',requestId:req.id,values:[{kind:'snapshot'}]});
 assert.deepEqual(events,[{kind:'snapshot'}]);assert.ok(sock.messages.some(m=>m._tag==='Ack'&&m.requestId===req.id));off();assert.ok(sock.messages.some(m=>m._tag==='Interrupt'&&m.requestId===req.id));wire.close();
});

test('native adapter uses only native endpoints, launches supervised and keeps requested effort and image',async()=>{
 const {T3RpcAdapter}=require('../dist-electron/main/t3-rpc-adapter.js');
 const origFetch=global.fetch,origSocket=global.WebSocket;const sent=[],http=[];
 const project={id:'p',title:'Project',workspaceRoot:'C:/project',defaultModelSelection:{instanceId:'codex',model:'gpt-test'}};
 const thread={id:'t',projectId:'p',title:'Thread',status:'running',latestRunId:'run',runtimeMode:'approval-required'};
 const projection={thread,runs:[{id:'run',ordinal:1,status:'running',userMessageId:'old'}],runtimeRequests:[],visibleTurnItems:[]};
 const provider={instanceId:'codex',enabled:true,installed:true,status:'ready',availability:'available',auth:{status:'authenticated'},models:[{slug:'gpt-test',name:'GPT',capabilities:{optionDescriptors:[{id:'reasoningEffort',type:'select',options:[{id:'high'}]}]}}]};
 class FakeSocket extends EventTarget{
  static OPEN=1;readyState=0;
  constructor(url){super();assert.equal(new URL(url).pathname,'/ws');queueMicrotask(()=>{this.readyState=1;this.dispatchEvent(new Event('open'));});}
  send(raw){const m=JSON.parse(raw);sent.push(m);if(m._tag!=='Request')return;
   const args=m.payload;let result;
   if(m.tag==='server.probe')result={};
   if(m.tag==='server.getConfig')result={environment:{environmentId:'env',orchestrationProtocolVersion:2},providers:[provider]};
   if(m.tag==='orchestration.getThreadProjection')result=args.fields?{...projection,visibleTurnItems:[]}:projection;
   if(m.tag==='attachments.createUploadUrl')result={attachmentId:'image1',relativeUrl:'/api/attachments/upload/a.b',expiresAt:Date.now()+60000};
   if(m.tag==='orchestration.launchThread')result={threadId:args.threadId,projection:{...projection,thread:{...thread,id:args.threadId}}};
   if(m.tag==='orchestration.dispatchCommand'){result={sequence:3};if(args.type==='runtime-request.respond'){const r=projection.runtimeRequests.find(x=>x.id===args.requestId);r.status='resolved';r.decision=args.decision;}}
   if(result===undefined)throw Error('Unexpected '+m.tag);
   queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({_tag:'Exit',requestId:m.id,exit:{_tag:'Success',value:result}})})));
  }
  close(){this.readyState=3;}
 }
 global.WebSocket=FakeSocket;
 global.fetch=async (url,options)=>{const u=new URL(url);http.push({path:u.pathname,headers:options?.headers});
  if(u.pathname==='/api/auth/websocket-ticket/rpc')return new Response(JSON.stringify({ticket:'test-ticket'}),{status:200});
  if(u.pathname==='/api/orchestration/shell')return new Response(JSON.stringify({projects:[project],threads:[thread]}),{status:200});
  if(u.pathname==='/api/attachments/upload/a.b'){assert.equal(options.headers.Authorization,undefined);return new Response(null,{status:204});}
  throw Error('Unexpected '+u.pathname);
 };
 const a=new T3RpcAdapter(new URL('http://localhost:3773/mcp'),()=> 'synthetic-only');
 try{
  await a.connect();assert.equal((await a.projectList()).projects[0].id,'p');assert.equal((await a.activeThreads()).threads[0].threadId,'t');
  const img={name:'test.png',mimeType:'image/png',bytes:Buffer.from([1,2,3])};
  const requestId='mock-image-id';
  const launch=await a.launchThread('test','p',{instanceId:'codex',model:'gpt-test',options:{reasoningEffort:'high'}},[img],requestId);
  assert.ok(launch.threadId);const launchPayload=sent.find(x=>x.tag==='orchestration.launchThread').payload;
  assert.equal(launchPayload.runtimeMode,'approval-required');assert.equal(launchPayload.reuseExistingThread,false);assert.equal(launchPayload.modelSelection.options.reasoningEffort,'high');assert.equal(launchPayload.initialMessage.attachments[0].id,'image1');
  await a.launchThread('test','p',{instanceId:'codex',model:'gpt-test',options:{reasoningEffort:'high'}},[img],requestId);
  assert.equal(sent.filter(x=>x.tag==='orchestration.launchThread').length,1);
  for(const mode of ['approval-required','auto-accept-edits','auto','full-access']){thread.runtimeMode=mode;await a.sendThread('t','next');const payload=sent.filter(x=>x.tag==='orchestration.dispatchCommand').at(-1).payload;assert.equal(payload.dispatchMode.type,'queue_after_active');assert.equal(payload.type,'message.dispatch');assert.equal(payload.threadId,'t');assert.equal(Object.hasOwn(payload,'runtimeMode'),false);assert.equal(thread.runtimeMode,mode);}
  assert.equal(sent.filter(x=>x.tag==='orchestration.dispatchCommand').length,4);
  const {rpcApprovals}=require('../dist-electron/shared/rpc-approval');
  projection.runtimeRequests=[{id:'approval-fixture',kind:'command',status:'pending',responseCapability:{type:'live',providerSessionId:'fixture'}}];projection.visibleTurnItems=[{sourceThreadId:'t',visibility:'local',item:{id:'item',threadId:'t',runId:'run',status:'waiting',type:'approval_request',requestKind:'command',requestId:'approval-fixture',prompt:'Get-Content fixture.txt'}}];
  const c=rpcApprovals(projection)[0];assert.ok(c);const before=sent.filter(x=>x.tag==='orchestration.dispatchCommand').length;
  await assert.rejects(a.respondApproval(c,'acceptAlways',()=>true));await assert.rejects(a.respondApproval(c,'accept',()=>false));assert.equal(sent.filter(x=>x.tag==='orchestration.dispatchCommand').length,before);
  await a.respondApproval(c,'decline',()=>true);const answer=sent.filter(x=>x.tag==='orchestration.dispatchCommand').at(-1).payload;assert.equal(answer.type,'runtime-request.respond');assert.equal(answer.requestId,'approval-fixture');assert.equal(answer.decision,'decline');assert.equal(answer.threadId,'t');assert.equal(Object.hasOwn(answer,'runtimeMode'),false);
  projection.runtimeRequests[0].status='resolved';await assert.rejects(a.respondApproval(c,'accept',()=>true));assert.equal(sent.filter(x=>x.tag==='orchestration.dispatchCommand').length,before+1);
  assert.equal(http.some(x=>x.path==='/mcp'),false);
 }finally{await a.disconnect();global.fetch=origFetch;global.WebSocket=origSocket;}
});
