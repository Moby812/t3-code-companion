import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { CallToolResultSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import Ajv, { type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import {imageFingerprint,localUploadUrl,type UploadImage,type AttachmentRef} from "./image-uploads";

export const DEFAULT_MCP_URL = "http://localhost:3773/mcp";
const loopback = new Set(["localhost","127.0.0.1","[::1]"]);
export type Json = Record<string,unknown>;
export type Credentials={client?:OAuthClientInformationMixed;tokens?:OAuthTokens};
export type Vault={get():Credentials;set(value:Credentials):void};
const record=(v:unknown):Json=>v&&typeof v==="object"&&!Array.isArray(v)?v as Json:{};
export function localEndpoint(s:string): URL {
 const u=new URL(s.trim());
 if(!loopback.has(u.hostname)||!["http:","https:"].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.pathname!=="/mcp")throw Error("Нужен локальный URL вида http://localhost:3773/mcp.");
 return u;
}
function localTo(s:URL,t:URL){
 return loopback.has(s.hostname)&&s.protocol===t.protocol&&s.port===t.port&&!s.username&&!s.password;
}
export class McpNeedsAuth extends Error {constructor(){super("Требуется вход в T3 Code.");}}
class BrowserOAuth implements OAuthClientProvider {
 redirectUrl:URL|undefined;
 verifier="";
 nonce=randomUUID();
 private registration?:OAuthClientInformationMixed;
 private cred:Credentials;
 constructor(private readonly url:URL,private readonly vault:Vault,private readonly launch?: (url:string)=>Promise<void>){this.cred=vault.get();this.registration=launch?undefined:this.cred.client;}
 get clientMetadata():OAuthClientMetadata{
  return {client_name:"T3 Companion",redirect_uris:this.redirectUrl?[this.redirectUrl.href]:[],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"none"};
 }
 state(){return this.nonce;}
 clientInformation(){return this.registration;}
 saveClientInformation(client:OAuthClientInformationMixed){this.registration=client;if(!this.launch||this.cred.tokens){this.cred={...this.cred,client};this.vault.set(this.cred);}}
 tokens(){return this.launch?undefined:this.cred.tokens;}
 saveTokens(tokens:OAuthTokens){this.cred={client:this.registration,tokens};this.vault.set(this.cred);}
 redirectToAuthorization(u:URL){
  if(!this.launch)throw new McpNeedsAuth();
  if(!localTo(u,this.url))throw Error("T3 Code вернул нелокальный адрес OAuth.");
  return this.launch(u.href);
 }
 saveCodeVerifier(v:string){this.verifier=v;}
 codeVerifier(){return this.verifier;}
 invalidateCredentials(scope:string){
  if(scope==="verifier")this.verifier="";
  if(scope==="all"||scope==="tokens")delete this.cred.tokens;
  if(scope==="all"||scope==="client"){delete this.cred.client;this.registration=undefined;}
  if(scope==="all"||scope==="tokens"||scope==="client")this.vault.set(this.cred);
 }
}
const schemas = {
 projects:"t3_project_list", recent:"t3_thread_list", search:"t3_thread_search", read:"t3_thread_read",
 launch:"t3_thread_launch", send:"t3_thread_send", capabilities:"orchestrator_capabilities",
 pending:"t3_pending_request", threadConfig:"t3_thread_configure",
 prepareImage:"t3_attachment_prepare_upload", sendImages:"t3_thread_send_attachments", discardImage:"t3_attachment_discard"
} as const;
type Op=keyof typeof schemas;
const validation = new Ajv({strict:false, allErrors:false});
addFormats(validation);
import type {ModelSelection} from "../shared/contracts";
import {selectableModels} from "../shared/model-catalog";
export class T3Adapter {
 private client?:Client;
 private loaded=new Map<Op,{tool:Tool;validate:ValidateFunction}>();
 private connecting?:Promise<void>;
 private authing?:Promise<void>;
 private readonly imageAttempts=new Map<string,{fingerprint:string;inFlight:boolean;refs?:AttachmentRef[];expiresAt?:number;result?:Json}>();
 constructor(readonly server:URL, private vault:Vault,private bearer?:string,private eventToken?:()=>string|undefined){}
 private makeTransport(auth?:BrowserOAuth){
  return new StreamableHTTPClientTransport(this.server,{
   ...(auth?{authProvider:auth}:{}),
   requestInit:this.bearer?{headers:{Authorization:"Bearer "+this.bearer}}:{},
   fetch:(input,init)=>{const u=new URL(input instanceof Request?input.url:String(input));if(!localTo(u,this.server))throw Error("Отклонён внешний адрес MCP.");return fetch(input,{...init,redirect:"error"});}
  });
 }
 private makeClient(){return new Client({name:"t3-companion",version:"0.1.0"});}
 async openShellSocket():Promise<WebSocket>{
  // Same local environment; use a separately paired read-only RPC session.
  // Exchange the app's own token for a short-lived RPC ticket; never put bearer in the URL.
  const token=this.eventToken?.();
  if(!token)throw new McpNeedsAuth();
  const endpoint=new URL("/api/auth/websocket-ticket",this.server);
  const reply=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"x-t3-orchestration-protocol":"2"},redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!reply.ok)throw Error("T3 event ticket unavailable ("+reply.status+")");
  const ticket=record(await reply.json()).ticket;
  if(typeof ticket!=="string"||ticket.length<1||ticket.length>4096)throw Error("Invalid T3 event ticket");
  const socketUrl=new URL("/ws",this.server);socketUrl.protocol=this.server.protocol==="https:"?"wss:":"ws:";
  socketUrl.searchParams.set("orchestrationProtocol","2");
  socketUrl.searchParams.set("wsTicket",ticket);
  return new WebSocket(socketUrl);
 }
 async disconnect(){const c=this.client;this.client=undefined;this.loaded.clear();await c?.close().catch(()=>{});}
 private async boot(){
  const auth=this.bearer?undefined:new BrowserOAuth(this.server,this.vault);
  const c=this.makeClient();const t=this.makeTransport(auth);
  try{
   await c.connect(t,{timeout:8000});
   const catalog=new Map<Op,{tool:Tool;validate:ValidateFunction}>();
   let cursor:string|undefined;
   const seen=new Set<string>();
   do {
    const page=await c.listTools(cursor?{cursor}:undefined,{timeout:8000});
    for(const [op,name] of Object.entries(schemas) as [Op,string][]){
     const tool=page.tools.find(t=>t.name===name);
     if(tool)catalog.set(op,{tool,validate:validation.compile(tool.inputSchema)});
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
 authorize(open:(url:string)=>Promise<void>){
  if(!this.authing)this.authing=this.doAuthorize(open).finally(()=>{this.authing=undefined;});
  return this.authing;
 }
 private async doAuthorize(open:(url:string)=>Promise<void>){
  if(this.bearer)throw Error("Удали ручной Bearer-токен, чтобы войти через OAuth.");
  await this.disconnect();
  const auth=new BrowserOAuth(this.server,this.vault,open);
  let resolveCode!:(code:string)=>void, rejectCode!:(e:Error)=>void;
  const code=new Promise<string>((res,rej)=>{resolveCode=res;rejectCode=rej;});
  void code.catch(()=>{});
  let used=false;
  const callback=createServer((req,res)=>{
   const u=new URL(req.url??"/","http://127.0.0.1");
   const state=u.searchParams.get("state")??"";
   const a=Buffer.from(state),b=Buffer.from(auth.nonce);
   if(used||req.method!=="GET"||u.pathname!=="/callback"||a.length!==b.length||!timingSafeEqual(a,b)){
    res.writeHead(400,{"Cache-Control":"no-store"}).end("Invalid callback");return;
   }
   used=true;
   const received=u.searchParams.get("code");
   res.writeHead(received?200:400,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}).end(received?"Можно вернуться в T3 Companion.":"Вход не подтверждён.");
   if(received)resolveCode(received);else rejectCode(Error("OAuth не подтверждён."));
  });
  const temp=this.makeClient();
  try{
   await new Promise<void>((res,rej)=>{callback.once("error",rej);callback.listen(0,"127.0.0.1",res);});
   const addr=callback.address();if(!addr||typeof addr==="string")throw Error("Не удалось открыть локальный callback.");
   auth.redirectUrl=new URL("http://127.0.0.1:"+addr.port+"/callback");
   const transport=this.makeTransport(auth);
   let timeout:ReturnType<typeof setTimeout>|undefined;
   try {
    try{await temp.connect(transport,{timeout:10000});}catch(e){if(!(e instanceof UnauthorizedError))throw e;}
    timeout=setTimeout(()=>rejectCode(Error("Время входа истекло.")),240000);timeout.unref();
    await transport.finishAuth(await code);
   }finally{if(timeout)clearTimeout(timeout);}
  } finally{callback.close();await temp.close().catch(()=>{});}
  await this.connect();
 }
 supports(op:Op){return this.loaded.has(op);}
 private imageFeatures(){
  const hasAttachment=(op:Op)=>Object.hasOwn(record(this.loaded.get(op)?.tool.inputSchema.properties),"attachments");
  const ready=this.supports("prepareImage");
  return {imageLaunch:ready&&hasAttachment("launch"),imageSend:ready&&hasAttachment("sendImages")};
 }
 features(){return {...Object.fromEntries(Object.keys(schemas).map(k=>[k,this.supports(k as Op)])),...this.imageFeatures()};}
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
 private async uploadImage(image:UploadImage,allocated:string[]):Promise<{ref:AttachmentRef;expiresAt:number}>{
  const {name,mimeType,bytes}=image;
  const response=await this.invoke("prepareImage",{upload:{type:"image",name,mimeType,sizeBytes:bytes.length}});
  const id=response.attachmentId;
  if(typeof id!=="string"||!/^[a-z0-9._-]{1,256}$/i.test(id))throw Error("T3 Code не вернул идентификатор вложения.");
  allocated.push(id);
  const url=localUploadUrl(this.server,response.relativeUrl??response.uploadUrl);
  const expiresAt=typeof response.expiresAt==="number"?response.expiresAt:0;
  if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw Error("Адрес загрузки вложения уже истёк.");
  // The endpoint is a short-lived signed capability. Never forward our MCP credential.
  const posted=await fetch(url,{method:"POST",body:Uint8Array.from(bytes),headers:{"Content-Type":mimeType},
   credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000)})
   .catch(()=>{throw Error("Не удалось загрузить картинку в локальный T3 Code.");});
  void posted.body?.cancel().catch(()=>{});
  if(posted.status!==204)throw Error("Локальный T3 Code не принял картинку (HTTP "+posted.status+").");
  return {ref:{type:"image",id,name,mimeType,sizeBytes:bytes.length},expiresAt};
 }
 private async attachAndSend(op:"launch"|"sendImages",args:Json,images:UploadImage[],requestId:string):Promise<Json>{
  await this.connect();
  const supported=this.imageFeatures();
  if(!(op==="launch"?supported.imageLaunch:supported.imageSend))throw Error("Этот MCP-сервер не поддерживает картинки для выбранного треда.");
  const fingerprint=imageFingerprint([op,args],images);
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
 async launchThread(message:string,projectId?:string,modelSelection?:ModelSelection,images:UploadImage[]=[],requestId?:string){
  if(modelSelection){
   const candidate=selectableModels(await this.modelList()).find(m=>m.instanceId===modelSelection.instanceId&&m.model===modelSelection.model);
   if(!candidate)throw Error("Модель больше недоступна в T3 Code. Выбери другую модель.");
   for(const [key,value] of Object.entries(modelSelection.options??{})){
    if(!candidate.options?.some(o=>o.id===key&&o.values.includes(value)))throw Error("Параметр модели больше не поддерживается: "+key);
   }
  }
  const args={title:message.slice(0,60)||"Изображение",message,runtimeMode:"approval-required",...(projectId?{projectId}:{scratch:true}),...(modelSelection?{modelSelection}:{})};
  return images.length?this.attachAndSend("launch",args,images,requestId??randomUUID()):this.invoke("launch",{...args,clientRequestId:randomUUID()});
 }
 sendThread(threadId:string,message:string,images:UploadImage[]=[],requestId?:string){
  if(images.length)return this.attachAndSend("sendImages",{threadId,...(message?{message}:{})},images,requestId??randomUUID());
  return this.invoke("send",{threadId,message,mode:"auto",clientRequestId:randomUUID()});
 }
}
