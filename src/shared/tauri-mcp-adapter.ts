import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {UnauthorizedError} from "@modelcontextprotocol/sdk/client/auth.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {CallToolResultSchema,type Tool} from "@modelcontextprotocol/sdk/types.js";
async function makeValidator(){const {CfWorkerJsonSchemaValidator}=await import("@modelcontextprotocol/sdk/validation/cfworker");return new CfWorkerJsonSchemaValidator();}
import type {Json,ModelSelection} from "./contracts";
import type {RpcUploadImage,AttachmentRef} from "./rpc-core";
import {selectableModels} from "./model-catalog";
import type {TauriNativePort} from "./tauri-rpc-transport";
import {TauriRpcTransport} from "./tauri-rpc-transport";
const record=(v:unknown):Json=>v&&typeof v==="object"&&!Array.isArray(v)?v as Json:{};
export class McpNeedsAuth extends Error{constructor(){super("Требуется вход в T3 Code через MCP.");}}
type Started={id:number|null;status:number;headers:Record<string,string>};
export function nativeMcpFetch(port:TauriNativePort,server:URL):typeof fetch{
 return async(input,init)=>{
 const req=new Request(input,init);const u=new URL(req.url);
 if(u.href!==server.href||req.redirect==="follow"&&req.url!==server.href)throw Error("Внешний MCP адрес отклонён.");
 if(!["GET","POST","DELETE"].includes(req.method))throw Error("Недопустимый MCP метод.");
 const headers:Record<string,string>={};
 req.headers.forEach((v,k)=>{if(!["accept","content-type","mcp-session-id","mcp-protocol-version","last-event-id"].includes(k.toLowerCase()))throw Error("Недопустимый MCP заголовок.");headers[k]=v;});
 if(req.signal.aborted)throw new DOMException("Aborted","AbortError");
 const started=await port.invoke<Started>("mcp_http_start",{url:u.href,method:req.method,headers,body:req.method==="POST"?await req.text():null});
 const id=started.id;let closed=false;
 const close=()=>{if(closed)return;closed=true;req.signal.removeEventListener("abort",close);if(id!==null)void port.invoke("mcp_http_close",{id}).catch(()=>{});};
 if(req.signal.aborted){close();throw new DOMException("Aborted","AbortError");}
 if(id===null)return new Response(null,{status:started.status,headers:started.headers});
 req.signal.addEventListener("abort",close,{once:true});
 const stream=new ReadableStream<Uint8Array>({async pull(controller){
  if(closed){controller.error(new DOMException("Aborted","AbortError"));return;}
  try{const b=await port.invoke<number[]|null>("mcp_http_read",{id});if(closed){controller.error(new DOMException("Aborted","AbortError"));return;}
   if(b===null){controller.close();close();}else controller.enqueue(Uint8Array.from(b));
  }catch(e){controller.error(e);close();}
 },cancel(){close();}});
 return new Response(stream,{status:started.status,headers:started.headers});
 };
}

const schemas = {
 projects:"t3_project_list", recent:"t3_thread_list", search:"t3_thread_search", read:"t3_thread_read",
 launch:"t3_thread_launch", send:"t3_thread_send", capabilities:"orchestrator_capabilities",
 pending:"t3_pending_request", threadConfig:"t3_thread_configure",
 prepareImage:"t3_attachment_prepare_upload", sendImages:"t3_thread_send_attachments", discardImage:"t3_attachment_discard"
} as const;
type Op=keyof typeof schemas;

export class TauriMcpAdapter {
 private client?:Client;
 private loaded=new Map<Op,{tool:Tool;validate:(data:Json)=>boolean}>();
 private connecting?:Promise<void>;
 private authing?:Promise<void>;
 private readonly imageAttempts=new Map<string,{fingerprint:string;inFlight:boolean;refs?:AttachmentRef[];expiresAt?:number;result?:Json}>();

 private hashing:TauriRpcTransport;
 constructor(readonly server:URL,private port:TauriNativePort){this.hashing=new TauriRpcTransport(port,()=>server.href);}
 private makeClient(validator:Awaited<ReturnType<typeof makeValidator>>){return new Client({name:"t3-companion",version:"0.1.0"},{jsonSchemaValidator:validator});}
 private makeTransport(){return new StreamableHTTPClientTransport(this.server,{fetch:nativeMcpFetch(this.port,this.server)});}
 authorize(){if(!this.authing)this.authing=(async()=>{await this.disconnect();await this.port.invoke("mcp_authorize",{url:this.server.href});await this.connect();})().finally(()=>{this.authing=undefined;});return this.authing;}

 async disconnect(){const c=this.client;this.client=undefined;this.loaded.clear();await c?.close().catch(()=>{});}
 private async boot(){

  const validator=await makeValidator();const c=this.makeClient(validator);const t=this.makeTransport();
  try{
   await c.connect(t,{timeout:8000});
   const catalog=new Map<Op,{tool:Tool;validate:(data:Json)=>boolean}>();
   let cursor:string|undefined;
   const seen=new Set<string>();
   do {
    const page=await c.listTools(cursor?{cursor}:undefined,{timeout:8000});
    for(const [op,name] of Object.entries(schemas) as [Op,string][]){
     const tool=page.tools.find(t=>t.name===name);
     if(tool){const validate=validator.getValidator(tool.inputSchema);catalog.set(op,{tool,validate:data=>validate(data).valid});}
    }
    cursor=page.nextCursor;
    if(cursor){if(seen.size>=20||seen.has(cursor))throw Error("Некорректная пагинация MCP.");seen.add(cursor);}
   }while(cursor);
   if(!catalog.has("recent")||!catalog.has("read"))throw Error("Этот сервер не предоставляет инструменты чтения T3 Code.");
   this.loaded=catalog;this.client=c;
   c.onclose=()=>{if(this.client===c){this.client=undefined;this.loaded.clear();}};
  }catch(e){await c.close().catch(()=>{});if(e instanceof UnauthorizedError)throw new McpNeedsAuth();throw e;}
 }
 async connect(){
  if(this.client)return;
  if(!this.connecting)this.connecting=this.boot().finally(()=>{this.connecting=undefined;});
  return this.connecting;
 }
 supports(op:Op){return this.loaded.has(op);}
 private imageFeatures(){
  const hasAttachment=(op:Op)=>Object.hasOwn(record(this.loaded.get(op)?.tool.inputSchema.properties),"attachments");
  const ready=this.supports("prepareImage");
  return {imageLaunch:ready&&hasAttachment("launch"),imageSend:ready&&hasAttachment("sendImages")};
 }
 features():Record<string,boolean>{return {...Object.fromEntries(Object.keys(schemas).map(k=>[k,this.supports(k as Op)])),...this.imageFeatures()};}
 async invoke(op:Op,args:Json):Promise<Json>{
  await this.connect();const c=this.client,entry=this.loaded.get(op);
  if(!c||!entry)throw Error("Возможность недоступна в этой версии T3 Code.");
  if(!entry.validate(args))throw Error("Аргументы не соответствуют схеме T3 Code.");
  let r:Awaited<ReturnType<Client["callTool"]>>;
  try{r=await c.callTool({name:entry.tool.name,arguments:args},CallToolResultSchema,{timeout:12000});}
  catch(e){await this.disconnect();if(e instanceof UnauthorizedError)throw new McpNeedsAuth();throw e;}
  const content=Array.isArray(r.content)?r.content:[];const text=content.flatMap(v=>{const item=record(v);return item.type==="text"&&typeof item.text==="string"?[item.text]:[];}).join("\n");
  if(r.isError)throw Error(text.slice(0,550)||"T3 Code отклонил запрос.");
  if(r.structuredContent && typeof r.structuredContent==="object")return record(r.structuredContent);
  if(text){try{return record(JSON.parse(text));}catch{return {text};}}
  return {};
 }
 projectList(){return this.invoke("projects",{limit:50});}
 threadList(){return this.invoke("recent",{allProjects:true,limit:30});}
 async activeThreads():Promise<Json>{
  // Status filter and pagination are declared by the real local MCP schema.
  const args={allProjects:true,includeSubagents:false,snoozed:false,statuses:["preparing","queued","starting","running","waiting"],limit:50};
  const threads:unknown[]=[];let cursor:number|undefined;const seen=new Set<number>();
  for(let page=0;page<10;page++){
   const r=await this.invoke("recent",{...args,...(cursor===undefined?{}:{cursor})});
   if(!Array.isArray(r.threads))throw Error("Invalid active thread list");
   threads.push(...r.threads);
   if(typeof r.nextCursor!=="number")break;
   if(!Number.isSafeInteger(r.nextCursor)||r.nextCursor<0||seen.has(r.nextCursor))break;
   seen.add(r.nextCursor);cursor=r.nextCursor;
  }
  return {threads};
 }
 threadSearch(query:string){return this.invoke("search",{query,limit:30});}
 threadRead(threadId:string){return this.invoke("read",{threadId,view:"messages",limit:40});}
 threadActivity(threadId:string){return this.invoke("read",{threadId,view:"activity",limit:16,runLimit:2,maxCharsPerItem:120});}
 modelList(){return this.invoke("capabilities",{});}
 threadModel(threadId:string){return this.invoke("threadConfig",{threadId});}
 pendingList(threadId:string){return this.invoke("pending",{action:"list",threadId});}
 private async uploadImage(image:RpcUploadImage,allocated:string[]):Promise<{ref:AttachmentRef;expiresAt:number}>{
  const {name,mimeType,bytes}=image;
  const response=await this.invoke("prepareImage",{upload:{type:"image",name,mimeType,sizeBytes:bytes.length}});
  const id=response.attachmentId;
  if(typeof id!=="string"||!/^[a-z0-9._-]{1,256}$/i.test(id))throw Error("T3 Code не вернул идентификатор вложения.");
  allocated.push(id);
  const expiresAt=typeof response.expiresAt==="number"?response.expiresAt:0;
  if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw Error("Адрес загрузки вложения уже истёк.");
  const relativeUrl=response.relativeUrl??response.uploadUrl;if(typeof relativeUrl!=="string")throw Error("Некорректный адрес загрузки.");
  await this.port.invoke("mcp_upload",{url:this.server.href,relativeUrl,mimeType,bytes:Array.from(bytes)});
  return {ref:{type:"image",id,name,mimeType,sizeBytes:bytes.length},expiresAt};
 }
 private async attachAndSend(op:"launch"|"sendImages",args:Json,images:RpcUploadImage[],requestId:string):Promise<Json>{
  await this.connect();
  const supported=this.imageFeatures();
  if(!(op==="launch"?supported.imageLaunch:supported.imageSend))throw Error("Этот MCP-сервер не поддерживает картинки для выбранного треда.");
  const fingerprint=await this.hashing.fingerprint([op,args],images);
  let attempt=this.imageAttempts.get(requestId);
  if(attempt&&attempt.fingerprint!==fingerprint)throw Error("Изменилось содержимое повторной отправки картинки.");
  if(attempt?.result)return attempt.result;
  if(attempt?.inFlight)throw Error("Предыдущая отправка ещё не завершена.");
  if(!attempt){
   attempt={fingerprint,inFlight:false};
   if(this.imageAttempts.size>=32){
    const stale=[...this.imageAttempts].find(([,a])=>!a.inFlight)?.[0];
    if(!stale)throw Error("Слишком много одновременных отправок картинок.");
    this.imageAttempts.delete(stale);
   }
   this.imageAttempts.set(requestId,attempt);
  }
  attempt.inFlight=true;
  try{
   if(!attempt.refs){
    const allocated:string[]=[];
    try{
     const uploaded=[];
     // Sequential POSTs bound memory as well as work on the local server.
     for(const image of images)uploaded.push(await this.uploadImage(image,allocated));
     attempt.refs=uploaded.map(x=>x.ref);
     attempt.expiresAt=Math.min(...uploaded.map(x=>x.expiresAt));
    }catch(error){
     if(this.supports("discardImage")){
      const cleanup=allocated.map(attachmentId=>this.invoke("discardImage",{attachmentId}));
      void Promise.allSettled(cleanup);
     }
     throw error;
    }
   }
   if((attempt.expiresAt??0)<=Date.now())throw Error("Срок повторной отправки истёк. Проверь в T3 Code, было ли доставлено сообщение.");
   // Keep the original refs after an ambiguous send; retry the exact server request.
   attempt.result=await this.invoke(op,{...args,attachments:attempt.refs,clientRequestId:requestId});
   return attempt.result;
  }finally{attempt.inFlight=false;}
 }
 async launchThread(message:string,projectId?:string,modelSelection?:ModelSelection,images:RpcUploadImage[]=[],requestId?:string){
  if(modelSelection){
   const candidate=selectableModels(await this.modelList()).find(m=>m.instanceId===modelSelection.instanceId&&m.model===modelSelection.model);
   if(!candidate)throw Error("Модель больше недоступна в T3 Code. Выбери другую модель.");
   for(const [key,value] of Object.entries(modelSelection.options??{})){
    if(!candidate.options?.some(o=>o.id===key&&o.values.includes(value)))throw Error("Параметр модели больше не поддерживается: "+key);
   }
  }
  const args={title:message.slice(0,60)||"Изображение",message,runtimeMode:"approval-required",...(projectId?{projectId}:{scratch:true}),...(modelSelection?{modelSelection}:{})};
  return images.length?this.attachAndSend("launch",args,images,requestId??crypto.randomUUID()):this.invoke("launch",{...args,clientRequestId:crypto.randomUUID()});
 }
 sendThread(threadId:string,message:string,images:RpcUploadImage[]=[],requestId?:string){
  if(images.length)return this.attachAndSend("sendImages",{threadId,...(message?{message}:{})},images,requestId??crypto.randomUUID());
  return this.invoke("send",{threadId,message,mode:"auto",clientRequestId:crypto.randomUUID()});
 }
}
