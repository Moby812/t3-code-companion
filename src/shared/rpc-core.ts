import type {Json,ModelSelection,ApprovalDecision} from "./contracts";
import type {ImageMime} from "./images";
import {RpcWire} from "./rpc-wire";
import {normalizeRpcModels,normalizeRpcThread,applyRpcThreadEvent} from "./rpc-projection";
import {selectableModels,projectDefaultModel,isNoProject} from "./model-catalog";
import {rpcApprovals,type ApprovalCandidate} from "./rpc-approval";
export type RpcUploadImage={name:string;mimeType:ImageMime;bytes:Uint8Array};
export type AttachmentRef={type:"image";id:string;name:string;mimeType:ImageMime;sizeBytes:number};
/** The native host owns authorization and validates exact local endpoints. No bearer crosses the renderer bridge. */
export interface RpcTransport<I extends RpcUploadImage>{
 authorized():boolean|Promise<boolean>;authError():Error;openSocket():Promise<WebSocket>;shellSnapshot():Promise<unknown>;upload(relativeUrl:unknown,image:I):Promise<void>;newId():string;fingerprint(route:unknown,images:I[]):string|Promise<string>;
}
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown):Json[]=>Array.isArray(x)?x.map(ob):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const active=new Set(["preparing","queued","starting","running","waiting"]);
const safeId=(v:unknown)=>typeof v==="string"&&/^[a-z0-9][a-z0-9_:-]{0,255}$/i.test(v);
const featureKeys=["projects","recent","search","read","launch","send","capabilities","pending","threadConfig","prepareImage","sendImages","discardImage","imageLaunch","imageSend"];
export class RpcCore<I extends RpcUploadImage=RpcUploadImage> {
 private wire:RpcWire;private booting?:Promise<void>;private ready=false;private modelConfig?:Json;private modelAt=0;private environmentId="";
 private projectionCache?:{id:string;at:number;data:Json};private watchedId?:string;private streamProjection?:Json;
 private attempts=new Map<string,{fingerprint:string;commandId:string;threadId:string;messageId:string;refs?:AttachmentRef[];expiresAt?:number;result?:Json;inFlight?:boolean}>();
 constructor(private readonly transport:RpcTransport<I>){this.wire=new RpcWire(()=>this.openShellSocket());}
 openShellSocket(){return this.transport.openSocket();}
 async connect(){
  if(!await this.transport.authorized())throw this.transport.authError();
  if(this.ready&&this.wire.isOpen())return;
  if(this.booting)return this.booting;
  const work=(async()=>{await this.wire.request("server.probe",{});await this.config();await this.shellSnapshot();this.ready=true;})();this.booting=work;
  try{await work;}finally{if(this.booting===work)this.booting=undefined;}
 }
 async disconnect(){this.ready=false;this.modelConfig=undefined;this.projectionCache=undefined;this.streamProjection=undefined;this.watchedId=undefined;this.wire.close();}
 authorize(_open:(url:string)=>Promise<void>):Promise<void>{return Promise.reject(Error("Для RPC используй одноразовую ссылку подключения T3 в настройках."));}
 supports(op:string){return this.ready&&featureKeys.includes(op);}
 features(){return {...Object.fromEntries(featureKeys.map(k=>[k,this.ready])),imageLaunch:this.ready,imageSend:this.ready};}
 private async rpc(tag:string,payload:Json):Promise<Json>{return ob(await this.wire.request(tag,payload));}
 private async config(){
  if(this.modelConfig&&Date.now()-this.modelAt<15000)return this.modelConfig;
  const r=await this.rpc("server.getConfig",{});const env=ob(r.environment);
  if(!safeId(env.environmentId)||!Array.isArray(r.providers)||env.orchestrationProtocolVersion!==2)throw Error("Эта версия RPC T3 не подтверждена. Выбери MCP.");
  this.environmentId=s(env.environmentId);this.modelAt=Date.now();this.modelConfig=normalizeRpcModels(r);return this.modelConfig;
 }
 private async shellSnapshot(){
  const x=ob(await this.transport.shellSnapshot());if(!Array.isArray(x.threads)||!Array.isArray(x.projects))throw Error("Несовместимый снимок T3 RPC.");return x;
 }
 private link(id:unknown){return safeId(id)&&safeId(this.environmentId)?"t3-thread://v2/"+this.environmentId+"/"+encodeURIComponent(s(id)):"";}
 private row(t:Json):Json{return {threadId:t.id,projectId:t.projectId,title:t.title,status:t.status,latestRunId:t.latestRunId,activeRunId:t.activeRunId,updatedAt:t.updatedAt,readOnly:!!t.linkOrigin&&!ob(t.linkOrigin).adopted&&ob(t.linkOrigin).access!=="full-access",relationshipToParent:t.delegatedFrom?"subagent":ob(t.lineage).relationshipToParent,snoozed:!!t.snoozedUntil,link:this.link(t.id)};}
 async projectList(){await this.connect();return {projects:arr((await this.shellSnapshot()).projects).filter(p=>!p.archivedAt).map(p=>({id:p.id,title:p.title,workspaceRoot:p.workspaceRoot,defaultModelSelection:p.defaultModelSelection,repositoryIdentity:p.repositoryIdentity,isScratch:isNoProject(p)}))};}
 async threadList(){await this.connect();return {threads:arr((await this.shellSnapshot()).threads).filter(t=>!t.archivedAt&&!t.delegatedFrom).sort((a,b)=>s(b.updatedAt).localeCompare(s(a.updatedAt))).slice(0,30).map(t=>this.row(t))};}
 async activeThreads(){await this.connect();return {threads:arr((await this.shellSnapshot()).threads).filter(t=>active.has(s(t.status))&&!t.archivedAt).map(t=>this.row(t))};}
 async threadSearch(query:string){await this.connect();if(query.trim().length<2){const r=await this.threadList();return {matches:r.threads.filter(t=>s(t.title).toLowerCase().includes(query.toLowerCase()))};}
  const r=await this.rpc("orchestration.searchThreads",{query:query.trim().slice(0,200),limit:30});const rows=arr(r.threads),byId=new Map(rows.map(t=>[t.id,t]));return {matches:arr(r.matches).map(m=>{const t=byId.get(m.threadId);return t?this.row(t):{threadId:m.threadId,projectId:m.projectId,title:s(m.snippet)||"Тред",link:this.link(m.threadId)};})};
 }
 private async projection(id:string, fresh=false){await this.connect();if(!fresh&&this.projectionCache?.id===id&&Date.now()-this.projectionCache.at<1000)return this.projectionCache.data;
  // T3 0.1.17 intentionally empties visibleTurnItems whenever fields is supplied,
  // even when that list includes turnItems. Request its bounded full snapshot;
  // the exact visible item is needed for approval validation and task details.
  const data=await this.rpc("orchestration.getThreadProjection",{threadId:id,omitCheckpointFiles:true,acceptPrunedOffWindowMessages:true});
  if(ob(data.thread).id!==id||!Array.isArray(data.runs)||!Array.isArray(data.visibleTurnItems))throw Error("Несовместимая проекция T3 RPC.");
  this.projectionCache={id,at:Date.now(),data};if(this.watchedId===id&&!this.streamProjection)this.streamProjection=data;return data;
 }
 async threadRead(id:string,fresh=false){return normalizeRpcThread(!fresh&&this.watchedId===id&&this.streamProjection?this.streamProjection:await this.projection(id,true),this.link(id));}
 async threadActivity(id:string){return normalizeRpcThread(this.watchedId===id&&this.streamProjection?this.streamProjection:await this.projection(id),this.link(id));}
 async modelList(){await this.connect();return this.config();}
 async threadModel(id:string){return {modelSelection:ob((await this.projection(id)).thread).modelSelection};}
 async pendingList(id:string){return {requests:arr((await this.projection(id)).runtimeRequests).filter(r=>r.status==="pending")};}
 async respondApproval(candidate:ApprovalCandidate,decision:ApprovalDecision,stillCurrent:()=>boolean){
  if(decision!=="accept"&&decision!=="decline")throw Error("Недопустимый ответ.");
  const p=await this.projection(candidate.threadId,true);
  const actual=rpcApprovals(p).find(a=>a.requestId===candidate.requestId);
  if(!actual)throw Error("T3 не вернул ожидающий запрос. Проверь его в T3.");
  if(actual.fingerprint!==candidate.fingerprint)throw Error("Данные запроса изменились. Проверь его в T3.");
  if(!stillCurrent())throw Error("Карточка изменилась во время проверки. Повтори вручную.");
  // User chose one specific displayed, live approval. Never send session/project-wide decisions.
  await this.rpc("orchestration.dispatchCommand",{type:"runtime-request.respond",commandId:this.transport.newId(),threadId:candidate.threadId,requestId:candidate.requestId,decision,createdBy:"user",creationSource:"web"});
  this.projectionCache=undefined;this.streamProjection=undefined;
  const after=await this.projection(candidate.threadId,true);
  const resolved=arr(after.runtimeRequests).find(r=>r.id===candidate.requestId);
  if(resolved?.status!=="resolved"||resolved.decision!==decision)throw Error("T3 не подтвердил ответ. Проверь запрос в T3.");
 }
 async watchThread(id:string,changed:()=>void,ended:()=>void){
  await this.connect();this.watchedId=id;this.streamProjection=undefined;
  let pending:Json|undefined,synchronized=false;
  const off=await this.wire.subscribe("orchestration.subscribeThread",{threadId:id,requestCompletionMarker:true},value=>{
   if(this.watchedId!==id)return;
   const v=ob(value);
   if(v.kind==="snapshot"){const p=ob(v.projection);synchronized=false;this.streamProjection=undefined;pending=ob(p.thread).id===id&&Array.isArray(p.runs)&&Array.isArray(p.visibleTurnItems)?p:undefined;}
   else if(v.kind==="synchronized"){synchronized=true;this.streamProjection=pending;changed();}
   else if(v.kind==="event"&&pending){if(applyRpcThreadEvent(pending,ob(v.event),id)&&synchronized){this.streamProjection=pending;changed();}}
   else if(v.kind==="unknown-event"||v.kind==="text-delta"){pending=undefined;this.streamProjection=undefined;changed();}
  },()=>{if(this.watchedId===id){this.watchedId=undefined;this.streamProjection=undefined;}ended();});
  return ()=>{off();if(this.watchedId===id){this.watchedId=undefined;this.streamProjection=undefined;}};
 }
 private async refs(images:I[],attempt:{refs?:AttachmentRef[];expiresAt?:number}){
  if(attempt.refs){if((attempt.expiresAt??0)<=Date.now())throw Error("Срок загрузки истёк. Проверь сообщение в T3 перед повтором.");return attempt.refs;}
  const refs:AttachmentRef[]=[];let expires=Infinity;
  try{for(const image of images){const r=await this.rpc("attachments.createUploadUrl",{type:"image",name:image.name,mimeType:image.mimeType,sizeBytes:image.bytes.length});
    const id=s(r.attachmentId);if(!/^[a-z0-9_-]{1,256}$/i.test(id)||typeof r.expiresAt!=="number"||r.expiresAt<=Date.now())throw Error("Не удалось подготовить вложение RPC.");
    refs.push({type:"image",id,name:image.name,mimeType:image.mimeType,sizeBytes:image.bytes.length});expires=Math.min(expires,r.expiresAt);
    await this.transport.upload(r.relativeUrl,image);
  }}catch(e){await Promise.allSettled(refs.map(r=>this.rpc("attachments.delete",{attachmentId:r.id})));throw e;}
  attempt.refs=refs;attempt.expiresAt=expires;return refs;
 }
 private async deliver(message:string,threadId:string|undefined,projectId:string|undefined,model:ModelSelection|undefined,images:I[],requestId:string){
  await this.connect();const fingerprint=await this.transport.fingerprint([message,threadId,projectId,model],images);
  let a=this.attempts.get(requestId);if(a&&a.fingerprint!==fingerprint)throw Error("Изменился запрос повторной отправки.");
  if(a?.result)return a.result;if(a?.inFlight)throw Error("Предыдущая отправка ещё выполняется.");
  if(!a){a={fingerprint,commandId:this.transport.newId(),threadId:threadId??this.transport.newId(),messageId:this.transport.newId()};if(this.attempts.size>=32){const stale=[...this.attempts].find(([,x])=>!x.inFlight);if(!stale)throw Error("Слишком много запросов.");this.attempts.delete(stale[0]);}this.attempts.set(requestId,a);}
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
    const r=await this.rpc("orchestration.launchThread",{commandId:a.commandId,threadId:a.threadId,reuseExistingThread:false,creationSource:"web",projectId:target,title:message.slice(0,60)||"Изображение",modelSelection:{instanceId:selection.instanceId,model:selection.model,options:opts},runtimeMode:"approval-required",interactionMode:"default",workspaceStrategy:{type:"root"},initialMessage:{messageId:a.messageId,text:message,attachments:refs}});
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
 launchThread(message:string,projectId?:string,modelSelection?:ModelSelection,images:I[]=[],requestId?:string){return this.deliver(message,undefined,projectId,modelSelection,images,requestId??this.transport.newId());}
 sendThread(threadId:string,message:string,images:I[]=[],requestId?:string){return this.deliver(message,threadId,undefined,undefined,images,requestId??this.transport.newId());}
}
