import {RpcWire} from "../shared/rpc-wire";
import {normalizeRpcModels,normalizeRpcThread,applyRpcThreadEvent} from "../shared/rpc-projection";
export {RpcWire,normalizeRpcModels,normalizeRpcThread,applyRpcThreadEvent};
import {randomUUID} from "node:crypto";
import {T3Adapter,McpNeedsAuth,type Json} from "./t3-mcp-adapter";
import {imageFingerprint,localUploadUrl,type UploadImage} from "./image-uploads";
import type {ModelSelection,ApprovalDecision} from "../shared/contracts";
import type {ApprovalCandidate} from "../shared/rpc-approval";
import {RpcCore} from "../shared/rpc-core";
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
export async function nativeSocket(server:URL,token:string|undefined){
 if(!token)throw new McpNeedsAuth();
 const r=await fetch(new URL("/api/auth/websocket-ticket/rpc",server),{method:"POST",headers:{Authorization:"Bearer "+token,"x-t3-orchestration-protocol":"2"},redirect:"error",signal:AbortSignal.timeout(8000)});
 if(r.status===401)throw new McpNeedsAuth();
 if(!r.ok)throw Error("T3 RPC: HTTP "+r.status);
 const ticket=ob(await r.json()).ticket;if(typeof ticket!=="string"||!ticket||ticket.length>4096)throw Error("Некорректный билет RPC.");
 const u=new URL("/ws",server);u.protocol=server.protocol==="https:"?"wss:":"ws:";u.searchParams.set("orchestrationProtocol","2");u.searchParams.set("wsTicket",ticket);
 return new WebSocket(u);
}
// Native adapter deliberately exposes the same view model as MCP. No MCP calls on this path.
export class T3RpcAdapter extends T3Adapter {
 private core:RpcCore<UploadImage>;
 constructor(server:URL,private nativeToken:()=>string|undefined){super(server,{get:()=>({}),set:()=>{}});this.core=new RpcCore({authorized:()=>!!this.nativeToken(),authError:()=>new McpNeedsAuth(),openSocket:()=>this.openShellSocket(),shellSnapshot:()=>this.shellSnapshot(),upload:(relativeUrl,image)=>this.uploadNative(relativeUrl,image),newId:randomUUID,fingerprint:imageFingerprint});}
 override openShellSocket(){return nativeSocket(this.server,this.nativeToken());}
 private async shellSnapshot(){
  const token=this.nativeToken();if(!token)throw new McpNeedsAuth();
  const r=await fetch(new URL("/api/orchestration/shell",this.server),{headers:{Authorization:"Bearer "+token,"x-t3-orchestration-protocol":"2"},redirect:"error",signal:AbortSignal.timeout(10000)});
  if(r.status===401)throw new McpNeedsAuth();if(!r.ok)throw Error("T3 RPC: HTTP "+r.status);
  const x=ob(await r.json());if(!Array.isArray(x.threads)||!Array.isArray(x.projects))throw Error("Несовместимый снимок T3 RPC.");return x;
 }

 private async uploadNative(relativeUrl:unknown,image:UploadImage){    const url=localUploadUrl(this.server,relativeUrl);
    const response=await fetch(url,{method:"POST",body:Uint8Array.from(image.bytes),headers:{"Content-Type":image.mimeType},redirect:"error",credentials:"omit",signal:AbortSignal.timeout(20000)});
    void response.body?.cancel().catch(()=>{});if(response.status!==204)throw Error("Не удалось загрузить изображение RPC.");}
 override connect(){return this.core.connect();}
 override disconnect(){return this.core.disconnect();}
 override authorize(open:(url:string)=>Promise<void>){return this.core.authorize(open);}
 override supports(op:string){return this.core.supports(op);}
 override features(){return this.core.features();}
 override projectList(){return this.core.projectList();}
 override threadList(){return this.core.threadList();}
 override activeThreads(){return this.core.activeThreads();}
 override threadSearch(query:string){return this.core.threadSearch(query);}
 override threadRead(id:string){return this.core.threadRead(id);}
 override threadActivity(id:string){return this.core.threadActivity(id);}
 override modelList(){return this.core.modelList();}
 override threadModel(id:string){return this.core.threadModel(id);}
 override pendingList(id:string){return this.core.pendingList(id);}
 respondApproval(candidate:ApprovalCandidate,decision:ApprovalDecision,stillCurrent:()=>boolean){return this.core.respondApproval(candidate,decision,stillCurrent);}
 watchThread(id:string,changed:()=>void,ended:()=>void){return this.core.watchThread(id,changed,ended);}
 override launchThread(message:string,projectId?:string,modelSelection?:ModelSelection,images:UploadImage[]=[],requestId?:string){return this.core.launchThread(message,projectId,modelSelection,images,requestId);}
 override sendThread(threadId:string,message:string,images:UploadImage[]=[],requestId?:string){return this.core.sendThread(threadId,message,images,requestId);}
}
