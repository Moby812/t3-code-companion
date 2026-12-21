import {randomUUID} from "node:crypto";
import {T3Adapter,McpNeedsAuth,type Json} from "./t3-mcp-adapter";
import {imageFingerprint,localUploadUrl,type UploadImage,type AttachmentRef} from "./image-uploads";
import {selectableModels,projectDefaultModel,isNoProject} from "../shared/model-catalog";
import type {ModelSelection,ApprovalDecision} from "../shared/contracts";
import {rpcApprovals,type ApprovalCandidate} from "../shared/rpc-approval";
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown):Json[]=>Array.isArray(x)?x.map(ob):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const active=new Set(["preparing","queued","starting","running","waiting"]);
const safeId=(v:unknown)=>typeof v==="string"&&/^[a-z0-9][a-z0-9_:-]{0,255}$/i.test(v);
const featureKeys=["projects","recent","search","read","launch","send","capabilities","pending","threadConfig","prepareImage","sendImages","discardImage","imageLaunch","imageSend"];
export async function nativeSocket(server:URL,token:string|undefined){
 if(!token)throw new McpNeedsAuth();
 const r=await fetch(new URL("/api/auth/websocket-ticket/rpc",server),{method:"POST",headers:{Authorization:"Bearer "+token,"x-t3-orchestration-protocol":"2"},redirect:"error",signal:AbortSignal.timeout(8000)});
 if(r.status===401)throw new McpNeedsAuth();
 if(!r.ok)throw Error("T3 RPC: HTTP "+r.status);
 const ticket=ob(await r.json()).ticket;if(typeof ticket!=="string"||!ticket||ticket.length>4096)throw Error("Некорректный билет RPC.");
 const u=new URL("/ws",server);u.protocol=server.protocol==="https:"?"wss:":"ws:";u.searchParams.set("orchestrationProtocol","2");u.searchParams.set("wsTicket",ticket);
 return new WebSocket(u);
}
type Pending={resolve:(x:unknown)=>void;reject:(x:Error)=>void;timer:ReturnType<typeof setTimeout>};
export class RpcWire {
 private ws?:WebSocket;private starting?:Promise<void>;private generation=0;private next=1;
 private pending=new Map<string,Pending>();private streams=new Map<string,{onValue:(x:unknown)=>void;onEnd:()=>void}>();private heartbeat?:ReturnType<typeof setInterval>;
 constructor(private readonly open:()=>Promise<WebSocket>){}
 async connect(){
  if(this.ws?.readyState===WebSocket.OPEN)return;
  if(this.starting)return this.starting;
  const g=++this.generation;
  const run=async()=>{const ws=await this.open();if(g!==this.generation){ws.close();throw Error("RPC отменён.");}this.ws=ws;
   await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>{ws.close();reject(Error("Нет ответа RPC."));},12000);timer.unref();
    const done=()=>{clearTimeout(timer);resolve();};
    ws.addEventListener("open",done,{once:true});ws.addEventListener("error",()=>{clearTimeout(timer);reject(Error("Нет связи RPC."));},{once:true});
    ws.addEventListener("close",()=>{clearTimeout(timer);reject(Error("Связь RPC закрыта."));},{once:true});
    ws.addEventListener("message",e=>{if(g===this.generation)this.receive(e.data);});
    ws.addEventListener("close",()=>{if(g===this.generation)this.close();});
    if(ws.readyState===WebSocket.OPEN)done();
   });
   if(g!==this.generation)throw Error("RPC отменён.");
   let last=Date.now();ws.addEventListener("message",()=>{last=Date.now();});
   this.heartbeat=setInterval(()=>{if(Date.now()-last>90000)this.close();else this.write({_tag:"Ping"});},25000);this.heartbeat.unref();
  };
  const task=run();this.starting=task;try{await task;}finally{if(this.starting===task)this.starting=undefined;}
 }
 private write(m:Json){if(this.ws?.readyState!==WebSocket.OPEN)throw Error("RPC отключён.");this.ws.send(JSON.stringify(m));}
 private receive(data:unknown){
  try{
   if(typeof data!=="string"||data.length>32*1024*1024)throw Error("Invalid RPC frame");
   const value=JSON.parse(data);
   for(const raw of Array.isArray(value)?value:[value]){
    const m=ob(raw),id=String(m.requestId??"");
    if(m._tag==="Ping"){this.write({_tag:"Pong"});continue;}
    if(m._tag==="Defect")throw Error("T3 RPC defect");
    if(m._tag==="Chunk"){
     const sub=this.streams.get(id);if(sub&&Array.isArray(m.values)){for(const v of m.values)sub.onValue(v);this.write({_tag:"Ack",requestId:m.requestId});}continue;
    }
    if(m._tag!=="Exit")continue;
    const sub=this.streams.get(id);if(sub){this.streams.delete(id);sub.onEnd();continue;}
    const p=this.pending.get(id);if(!p)continue;
    this.pending.delete(id);clearTimeout(p.timer);
    const exit=ob(m.exit);if(exit._tag==="Success")p.resolve(exit.value);else p.reject(Error("T3 отклонил запрос RPC."));
   }
  }catch{this.close();}
 }
 async request(tag:string,payload:Json):Promise<unknown>{
  await this.connect();const id=String(this.next++);
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(Error("Истекло время RPC. Проверь результат в T3 перед повтором."));},20000);timer.unref();
   this.pending.set(id,{resolve,reject,timer});try{this.write({_tag:"Request",id,tag,payload,headers:[]});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
  });
 }
 async subscribe(tag:string,payload:Json,onValue:(v:unknown)=>void,onEnd:()=>void){
  await this.connect();const id=String(this.next++);this.streams.set(id,{onValue,onEnd});
  try{this.write({_tag:"Request",id,tag,payload,headers:[]});}catch(e){this.streams.delete(id);throw e;}
  return ()=>{if(this.streams.delete(id)){try{this.write({_tag:"Interrupt",requestId:id,interruptors:[]});}catch{}}};
 }
 close(){
  this.generation++;this.starting=undefined;if(this.heartbeat)clearInterval(this.heartbeat);this.heartbeat=undefined;
  const ws=this.ws;this.ws=undefined;try{ws?.close();}catch{}
  for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error("RPC отключён. Проверь результат перед повтором."));}this.pending.clear();
  const subs=[...this.streams.values()];this.streams.clear();for(const sub of subs)sub.onEnd();
 }
}
export function normalizeRpcModels(config:Json):Json {
 const providers=arr(config.providers).map(p=>({providerInstanceId:p.instanceId,displayName:p.displayName,driverKind:p.driver,
  constraints:p.enabled===true&&p.installed===true&&p.status!=="disabled"&&p.status!=="error"&&p.availability!=="unavailable"&&ob(p.auth).status!=="unauthenticated"&&p.supportsTextGeneration!==false?[]:["Provider unavailable"],
  models:arr(p.models).filter(m=>m.supportsTextGeneration!==false).map(m=>{
   const capabilities=ob(m.capabilities),profile=ob(config.modelCapabilityProfiles)[s(capabilities.optionProfileId)];
   const options=arr(capabilities.optionDescriptors??profile).map(d=>({id:d.id,values:d.type==="boolean"?[true,false]:arr(d.options).map(o=>o.id),default:d.currentValue??arr(d.options).find(o=>o.isDefault)?.id}));
   return {id:m.slug,label:m.name,options};
  })
 }));return {providers};
}
export function normalizeRpcThread(projection:Json,link:string):Json {
 const t=ob(projection.thread),runs=arr(projection.runs).sort((a,b)=>Number(b.ordinal)-Number(a.ordinal));
 const latest=runs[0],live=runs.find(r=>active.has(s(r.status)));
 const pending=arr(projection.runtimeRequests).filter(r=>r.status==="pending");
 const id=s(t.id);
 const items=arr(projection.visibleTurnItems).map(row=>{const i=ob(row.item);return {itemId:i.id,runId:i.runId,sourceThreadId:row.sourceThreadId,visibility:row.visibility,position:row.position,type:i.type,status:i.status,title:i.title,text:i.text??i.markdown,updatedAt:i.updatedAt,commandInput:i.input,fileOperation:i.operation};});
 return {approvals:rpcApprovals(projection),thread:{threadId:id,title:t.title,projectId:t.projectId,modelSelection:t.modelSelection,link,status:pending.length?"waiting":live?.status??latest?.status??"idle",activeRunId:live?.id,latestRunId:latest?.id,pendingRequestCount:pending.length,pendingQuestionRequestIds:pending.map(r=>r.id)},recentRuns:runs.slice(0,8).map(r=>({runId:r.id,status:r.status,startedAt:r.startedAt,completedAt:r.completedAt})),items:items.slice(-40)};
}
// Apply full native updates received by the subscription. No repeated RPC reads for normal streaming.
export function applyRpcThreadEvent(p:Json,event:Json,id:string){
 const type=s(event.type),payload=ob(event.payload);
 const upsert=(key:string)=>{if(!payload.id)return false;const rows=arr(p[key]),i=rows.findIndex(x=>x.id===payload.id);if(i<0)rows.push(payload);else rows[i]=payload;p[key]=rows;return true;};
 if(type==="run.created"||type==="run.updated")return upsert("runs");
 if(type==="runtime-request.updated")return upsert("runtimeRequests");
 if(type==="turn-item.updated"&&payload.threadId===id&&payload.id){
  const rows=arr(p.visibleTurnItems),i=rows.findIndex(x=>ob(x.item).id===payload.id);
  if(i>=0)rows[i]={...rows[i],item:payload};
  else rows.push({position:Math.max(0,...rows.map(x=>Number(x.position)||0))+1,visibility:"local",sourceThreadId:id,sourceItemId:payload.id,item:payload});
  p.visibleTurnItems=rows.slice(-250);return true;
 }
 if(type.startsWith("thread.")&&payload.id===id){p.thread=payload;return true;}
 return false;
}
// Native adapter deliberately exposes the same view model as MCP. No MCP calls on this path.
export class T3RpcAdapter extends T3Adapter {
 private wire:RpcWire;private booting?:Promise<void>;private ready=false;private modelConfig?:Json;private modelAt=0;private environmentId="";
 private projectionCache?:{id:string;at:number;data:Json};private watchedId?:string;private streamProjection?:Json;
 private attempts=new Map<string,{fingerprint:string;commandId:string;threadId:string;messageId:string;refs?:AttachmentRef[];expiresAt?:number;result?:Json;inFlight?:boolean}>();
 constructor(server:URL,private nativeToken:()=>string|undefined){super(server,{get:()=>({}),set:()=>{}});this.wire=new RpcWire(()=>this.openShellSocket());}
 override openShellSocket(){return nativeSocket(this.server,this.nativeToken());}
 override async connect(){
  if(!this.nativeToken())throw new McpNeedsAuth();
  if(this.ready)return;
  if(this.booting)return this.booting;
  const work=(async()=>{await this.wire.request("server.probe",{});await this.config();await this.shellSnapshot();this.ready=true;})();this.booting=work;
  try{await work;}finally{if(this.booting===work)this.booting=undefined;}
 }
 override async disconnect(){this.ready=false;this.modelConfig=undefined;this.projectionCache=undefined;this.streamProjection=undefined;this.watchedId=undefined;this.wire.close();}
 override authorize(_open:(url:string)=>Promise<void>):Promise<void>{return Promise.reject(Error("Для RPC используй одноразовую ссылку подключения T3 в настройках."));}
 override supports(op:string){return this.ready&&featureKeys.includes(op);}
 override features(){return {...Object.fromEntries(featureKeys.map(k=>[k,this.ready])),imageLaunch:this.ready,imageSend:this.ready};}
 private async rpc(tag:string,payload:Json):Promise<Json>{return ob(await this.wire.request(tag,payload));}
 private async config(){
  if(this.modelConfig&&Date.now()-this.modelAt<15000)return this.modelConfig;
  const r=await this.rpc("server.getConfig",{});const env=ob(r.environment);
  if(!safeId(env.environmentId)||!Array.isArray(r.providers)||env.orchestrationProtocolVersion!==2)throw Error("Эта версия RPC T3 не подтверждена. Выбери MCP.");
  this.environmentId=s(env.environmentId);this.modelAt=Date.now();this.modelConfig=normalizeRpcModels(r);return this.modelConfig;
 }
 private async shellSnapshot(){
  const token=this.nativeToken();if(!token)throw new McpNeedsAuth();
  const r=await fetch(new URL("/api/orchestration/shell",this.server),{headers:{Authorization:"Bearer "+token,"x-t3-orchestration-protocol":"2"},redirect:"error",signal:AbortSignal.timeout(10000)});
  if(r.status===401)throw new McpNeedsAuth();if(!r.ok)throw Error("T3 RPC: HTTP "+r.status);
  const x=ob(await r.json());if(!Array.isArray(x.threads)||!Array.isArray(x.projects))throw Error("Несовместимый снимок T3 RPC.");return x;
 }
 private link(id:unknown){return safeId(id)&&safeId(this.environmentId)?"t3-thread://v2/"+this.environmentId+"/"+encodeURIComponent(s(id)):"";}
 private row(t:Json):Json{return {threadId:t.id,projectId:t.projectId,title:t.title,status:t.status,latestRunId:t.latestRunId,activeRunId:t.activeRunId,updatedAt:t.updatedAt,readOnly:!!t.linkOrigin&&!ob(t.linkOrigin).adopted&&ob(t.linkOrigin).access!=="full-access",relationshipToParent:t.delegatedFrom?"subagent":ob(t.lineage).relationshipToParent,snoozed:!!t.snoozedUntil,link:this.link(t.id)};}
 override async projectList(){await this.connect();return {projects:arr((await this.shellSnapshot()).projects).filter(p=>!p.archivedAt).map(p=>({id:p.id,title:p.title,workspaceRoot:p.workspaceRoot,defaultModelSelection:p.defaultModelSelection,repositoryIdentity:p.repositoryIdentity,isScratch:isNoProject(p)}))};}
 override async threadList(){await this.connect();return {threads:arr((await this.shellSnapshot()).threads).filter(t=>!t.archivedAt&&!t.delegatedFrom).sort((a,b)=>s(b.updatedAt).localeCompare(s(a.updatedAt))).slice(0,30).map(t=>this.row(t))};}
 override async activeThreads(){await this.connect();return {threads:arr((await this.shellSnapshot()).threads).filter(t=>active.has(s(t.status))&&!t.archivedAt).map(t=>this.row(t))};}
 override async threadSearch(query:string){await this.connect();if(query.trim().length<2){const r=await this.threadList();return {matches:r.threads.filter(t=>s(t.title).toLowerCase().includes(query.toLowerCase()))};}
  const r=await this.rpc("orchestration.searchThreads",{query:query.trim().slice(0,200),limit:30});const rows=arr(r.threads),byId=new Map(rows.map(t=>[t.id,t]));return {matches:arr(r.matches).map(m=>{const t=byId.get(m.threadId);return t?this.row(t):{threadId:m.threadId,projectId:m.projectId,title:s(m.snippet)||"Тред",link:this.link(m.threadId)};})};
 }
 private async projection(id:string, fresh=false){await this.connect();if(!fresh&&this.projectionCache?.id===id&&Date.now()-this.projectionCache.at<1000)return this.projectionCache.data;
  const data=await this.rpc("orchestration.getThreadProjection",{threadId:id,fields:["runs","messages","runtimeRequests","turnItems"],omitCheckpointFiles:true});
  if(ob(data.thread).id!==id||!Array.isArray(data.runs)||!Array.isArray(data.visibleTurnItems))throw Error("Несовместимая проекция T3 RPC.");
  this.projectionCache={id,at:Date.now(),data};if(this.watchedId===id&&!this.streamProjection)this.streamProjection=data;return data;
 }
 override async threadRead(id:string){return normalizeRpcThread(this.watchedId===id&&this.streamProjection?this.streamProjection:await this.projection(id,true),this.link(id));}
 override async threadActivity(id:string){return normalizeRpcThread(this.watchedId===id&&this.streamProjection?this.streamProjection:await this.projection(id),this.link(id));}
 override async modelList(){await this.connect();return this.config();}
 override async threadModel(id:string){return {modelSelection:ob((await this.projection(id)).thread).modelSelection};}
 override async pendingList(id:string){return {requests:arr((await this.projection(id)).runtimeRequests).filter(r=>r.status==="pending")};}
 async respondApproval(candidate:ApprovalCandidate,decision:ApprovalDecision,stillCurrent:()=>boolean){
  if(decision!=="accept"&&decision!=="decline")throw Error("Недопустимый ответ.");
  const p=await this.projection(candidate.threadId,true);
  const actual=rpcApprovals(p).find(a=>a.requestId===candidate.requestId);
  if(!actual||actual.fingerprint!==candidate.fingerprint||!stillCurrent())throw Error("Запрос изменился или уже обработан. Открой его в T3.");
  // User chose one specific displayed, live approval. Never send session/project-wide decisions.
  await this.rpc("orchestration.dispatchCommand",{type:"runtime-request.respond",commandId:randomUUID(),threadId:candidate.threadId,requestId:candidate.requestId,decision,createdBy:"user",creationSource:"web"});
  this.projectionCache=undefined;this.streamProjection=undefined;
 }
 async watchThread(id:string,changed:()=>void,ended:()=>void){
  await this.connect();this.watchedId=id;this.streamProjection=undefined;
  const off=await this.wire.subscribe("orchestration.subscribeThread",{threadId:id,requestCompletionMarker:true},value=>{
   if(this.watchedId!==id)return;
   const v=ob(value);
   if(v.kind==="snapshot"){const p=ob(v.projection);if(ob(p.thread).id===id&&Array.isArray(p.runs)&&Array.isArray(p.visibleTurnItems)){this.streamProjection=p;changed();}else{this.streamProjection=undefined;changed();}}
   else if(v.kind==="event"&&this.streamProjection){if(applyRpcThreadEvent(this.streamProjection,ob(v.event),id))changed();}
   else if(v.kind==="unknown-event"||v.kind==="text-delta"){this.streamProjection=undefined;changed();}
  },()=>{if(this.watchedId===id){this.watchedId=undefined;this.streamProjection=undefined;}ended();});
  return ()=>{off();if(this.watchedId===id){this.watchedId=undefined;this.streamProjection=undefined;}};
 }
 private async refs(images:UploadImage[],attempt:{refs?:AttachmentRef[];expiresAt?:number}){
  if(attempt.refs){if((attempt.expiresAt??0)<=Date.now())throw Error("Срок загрузки истёк. Проверь сообщение в T3 перед повтором.");return attempt.refs;}
  const refs:AttachmentRef[]=[];let expires=Infinity;
  try{for(const image of images){const r=await this.rpc("attachments.createUploadUrl",{type:"image",name:image.name,mimeType:image.mimeType,sizeBytes:image.bytes.length});
    const id=s(r.attachmentId);if(!/^[a-z0-9_-]{1,256}$/i.test(id)||typeof r.expiresAt!=="number"||r.expiresAt<=Date.now())throw Error("Не удалось подготовить вложение RPC.");
    refs.push({type:"image",id,name:image.name,mimeType:image.mimeType,sizeBytes:image.bytes.length});expires=Math.min(expires,r.expiresAt);
    const url=localUploadUrl(this.server,r.relativeUrl);
    const response=await fetch(url,{method:"POST",body:Uint8Array.from(image.bytes),headers:{"Content-Type":image.mimeType},redirect:"error",credentials:"omit",signal:AbortSignal.timeout(20000)});
    void response.body?.cancel().catch(()=>{});if(response.status!==204)throw Error("Не удалось загрузить изображение RPC.");
  }}catch(e){await Promise.allSettled(refs.map(r=>this.rpc("attachments.delete",{attachmentId:r.id})));throw e;}
  attempt.refs=refs;attempt.expiresAt=expires;return refs;
 }
 private async deliver(message:string,threadId:string|undefined,projectId:string|undefined,model:ModelSelection|undefined,images:UploadImage[],requestId:string){
  await this.connect();const fingerprint=imageFingerprint([message,threadId,projectId,model],images);
  let a=this.attempts.get(requestId);if(a&&a.fingerprint!==fingerprint)throw Error("Изменился запрос повторной отправки.");
  if(a?.result)return a.result;if(a?.inFlight)throw Error("Предыдущая отправка ещё выполняется.");
  if(!a){a={fingerprint,commandId:randomUUID(),threadId:threadId??randomUUID(),messageId:randomUUID()};if(this.attempts.size>=32){const stale=[...this.attempts].find(([,x])=>!x.inFlight);if(!stale)throw Error("Слишком много запросов.");this.attempts.delete(stale[0]);}this.attempts.set(requestId,a);}
  a.inFlight=true;
  try{
   if(!threadId){
    const projects=await this.projectList();const catalog=selectableModels(await this.modelList());
    const p=arr(projects.projects).find(p=>projectId?p.id===projectId:isNoProject(p));
    if(projectId&&!p)throw Error("Проект недоступен.");
    const selection=model??(p?projectDefaultModel(p,catalog):undefined);
    if(!selection)throw Error("Выбери модель в полной панели.");
    const candidate=catalog.find(m=>m.instanceId===selection.instanceId&&m.model===selection.model);
    if(!candidate)throw Error("Модель недоступна.");
    const options=model?.options??(p?ob(p.defaultModelSelection).options:undefined);
    const opts=Array.isArray(options)?Object.fromEntries(arr(options).map(o=>[s(o.id),o.value])):ob(options);
    if(Object.entries(opts).some(([k,v])=>!candidate.options?.some(o=>o.id===k&&o.values.includes(v as string|boolean))))throw Error("Параметры модели недоступны.");
    const pid=projectId??s(p?.id)??"";
    const target=pid||s((await this.rpc("projects.ensureScratch",{})).projectId);if(!safeId(target))throw Error("Не удалось выбрать No project.");
    const refs=images.length?await this.refs(images,a):[];
    const r=await this.rpc("orchestration.launchThread",{commandId:a.commandId,threadId:a.threadId,reuseExistingThread:true,creationSource:"web",projectId:target,title:message.slice(0,60)||"Изображение",modelSelection:{instanceId:selection.instanceId,model:selection.model,options:opts},runtimeMode:"approval-required",interactionMode:"default",workspaceStrategy:{type:"root"},initialMessage:{messageId:a.messageId,text:message,attachments:refs}});
    if(r.threadId!==a.threadId)throw Error("T3 вернул другой тред; проверь результат вручную.");
    const data=normalizeRpcThread(ob(r.projection),this.link(a.threadId));const run=arr(data.recentRuns).find(x=>active.has(s(x.status)));
    a.result={threadId:a.threadId,link:this.link(a.threadId),runId:run?.runId};
   }else{
    // Continuing an existing thread leaves its selected T3 runtime mode unchanged. The T3 server enforces its own authorization and approvals.
    const before=await this.projection(threadId,true);const running=arr(before.runs).find(r=>active.has(s(r.status)));
    if(ob(before.thread).linkOrigin&&ob(ob(before.thread).linkOrigin).access!=="full-access"&&!ob(ob(before.thread).linkOrigin).adopted)throw Error("Этот тред доступен только с ограничениями.");
    const refs=images.length?await this.refs(images,a):[];
    await this.rpc("orchestration.dispatchCommand",{type:"message.dispatch",commandId:a.commandId,threadId,messageId:a.messageId,text:message,attachments:refs,createdBy:"user",creationSource:"web",deliveryIntent:"auto",dispatchMode:{type:running?"queue_after_active":"start_immediately"}});
    a.result={threadId,link:this.link(threadId)};
    try{const after=await this.projection(threadId,true);const run=arr(after.runs).find(r=>r.userMessageId===a!.messageId);if(run)a.result.runId=run.id;}catch{/* mutation already accepted; never retry just because read failed */}
   }
   this.projectionCache=undefined;return a.result;
  }finally{a.inFlight=false;}
 }
 override launchThread(message:string,projectId?:string,modelSelection?:ModelSelection,images:UploadImage[]=[],requestId?:string){return this.deliver(message,undefined,projectId,modelSelection,images,requestId??randomUUID());}
 override sendThread(threadId:string,message:string,images:UploadImage[]=[],requestId?:string){return this.deliver(message,threadId,undefined,undefined,images,requestId??randomUUID());}
}
