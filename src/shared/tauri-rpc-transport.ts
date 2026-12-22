import type {RpcTransport,RpcUploadImage} from "./rpc-core";
type NativeEvent={id:number;kind:"message"|"close";data?:string|null};
export type TauriNativePort={
 invoke<T>(command:string,args?:Record<string,unknown>):Promise<T>;
 listen<T>(event:string,callback:(event:{payload:T})=>void):Promise<()=>void>;
};
const MAX_FRAME=32*1024*1024;
class HostSocket extends EventTarget{
 readyState=1;
 private tail:Promise<unknown>=Promise.resolve();
 constructor(readonly id:number,private readonly port:TauriNativePort,private readonly remove:()=>void){super();}
 send(frame:string){
  if(this.readyState!==1)throw Error("RPC отключён");
  if(typeof frame!=="string"||frame.length>MAX_FRAME)throw Error("Invalid RPC frame");
  // Native invocations are asynchronous. Preserve wire ordering; never replay a failed mutation.
  this.tail=this.tail.then(()=>{if(this.readyState!==1)throw Error("RPC отключён");return this.port.invoke("rpc_socket_send",{id:this.id,frame});}).catch(()=>{if(this.readyState===1){this.dispatchEvent(new Event("error"));this.close();}});
 }
 receive(value:NativeEvent){
  if(this.readyState!==1)return;
  if(value.kind==="message"&&typeof value.data==="string"&&value.data.length<=MAX_FRAME)this.dispatchEvent(new MessageEvent("message",{data:value.data}));
  else this.end();
 }
 private end(){if(this.readyState===3)return;this.readyState=3;this.remove();this.dispatchEvent(new Event("close"));}
 close(){if(this.readyState===3)return;this.end();void this.port.invoke("rpc_socket_close",{id:this.id}).catch(()=>{});}
}
/** RPC core runs in the isolated local Tauri core WebView. Rust owns HTTP, WebSocket and DPAPI. */
export class TauriRpcTransport implements RpcTransport<RpcUploadImage>{
 private sockets=new Map<number,HostSocket>();
 private opening=0;
 private early=new Map<number,NativeEvent[]>();
 private listener?:Promise<()=>void>;
 private disposed=false;
 constructor(private readonly port:TauriNativePort,private readonly expectedUrl?:()=>string){}
 authorized(){return this.port.invoke<boolean>("rpc_authorized",this.expectedUrl?{url:this.expectedUrl()}:undefined);}
 authError(){return Error("Требуется подключение RPC к T3 Code.");}
 private ensureListener(){
  return this.listener??=this.port.listen<NativeEvent>("native-rpc-socket",({payload})=>{
   if(this.disposed||!payload||!Number.isSafeInteger(payload.id))return;
   const socket=this.sockets.get(payload.id);
   if(socket)socket.receive(payload);
   else if(this.opening>0&&this.early.size<4){const rows=this.early.get(payload.id)??[];if(rows.length<4&&(payload.data?.length??0)<1024*1024){rows.push(payload);this.early.set(payload.id,rows);}}
  });
 }
 async openSocket():Promise<WebSocket>{
  if(this.disposed)throw Error("RPC транспорт закрыт.");
  await this.ensureListener();this.opening++;
  try{
   const id=await this.port.invoke<number>("rpc_socket_open");if(!Number.isSafeInteger(id)||id<1)throw Error("Некорректное соединение RPC.");
   if(this.disposed){await this.port.invoke("rpc_socket_close",{id}).catch(()=>{});throw Error("RPC отключён.");}
   const socket=new HostSocket(id,this.port,()=>this.sockets.delete(id));this.sockets.set(id,socket);
   const early=this.early.get(id)??[];this.early.delete(id);
   // RpcWire and ShellEvents use only readyState, send, close and DOM events.
   // Return already-open socket; pending frames are delivered after subscribers install their listeners.
   setTimeout(()=>{for(const m of early)socket.receive(m);},0);
   return socket as unknown as WebSocket;
  }finally{this.opening--;if(!this.opening)this.early.clear();}
 }
 shellSnapshot(){return this.port.invoke("rpc_shell");}
 async upload(relativeUrl:unknown,image:RpcUploadImage){
  if(typeof relativeUrl!=="string")throw Error("Некорректный адрес загрузки.");
  await this.port.invoke("rpc_upload",{relativeUrl,mimeType:image.mimeType,bytes:Array.from(image.bytes)});
 }
 newId(){return crypto.randomUUID();}
 async fingerprint(route:unknown,images:RpcUploadImage[]){
  const enc=new TextEncoder(),chunks:Uint8Array[]=[enc.encode(JSON.stringify(route))];
  for(const image of images){chunks.push(enc.encode(JSON.stringify([image.name,image.mimeType,image.bytes.length])),image.bytes);}
  const size=chunks.reduce((n,b)=>n+b.length,0);if(size>26*1024*1024)throw Error("Вложения слишком велики.");
  const joined=new Uint8Array(size);let offset=0;for(const c of chunks){joined.set(c,offset);offset+=c.length;}
  const hash=await crypto.subtle.digest("SHA-256",joined);return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join("");
 }
 async pair(url:string,code:string){return this.port.invoke<boolean>("rpc_pair",{url,code});}
 async dispose(){this.disposed=true;for(const socket of [...this.sockets.values()])socket.close();this.early.clear();if(this.listener)await this.listener.then(off=>off()).catch(()=>{});}
}
