import type {Json} from "./contracts";
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
// The wire is transport-injected and runs in either Node or WebView2; browser timers are numbers.
const unref=(timer:unknown)=>{if(timer!==null&&typeof timer==="object"&&"unref" in timer&&typeof timer.unref==="function")timer.unref();};
const failureLabel=(tag:string)=>({"orchestration.launchThread":"создание нового треда","orchestration.dispatchCommand":"отправка сообщения или подтверждение","orchestration.getThreadProjection":"чтение треда","projects.ensureScratch":"создание No project","attachments.createUploadUrl":"подготовка вложения","attachments.delete":"удаление временного вложения","server.probe":"проверка связи","server.getConfig":"чтение конфигурации","orchestration.searchThreads":"поиск тредов"} as Record<string,string>)[tag]??"операция T3";
type Pending={tag:string;resolve:(x:unknown)=>void;reject:(x:Error)=>void;timer:ReturnType<typeof setTimeout>};
export class RpcWire {
 private ws?:WebSocket;private starting?:Promise<void>;private generation=0;private next=1;
 private pending=new Map<string,Pending>();private streams=new Map<string,{onValue:(x:unknown)=>void;onEnd:()=>void}>();private heartbeat?:ReturnType<typeof setInterval>;
 constructor(private readonly open:()=>Promise<WebSocket>){}
 isOpen(){return this.ws?.readyState===WebSocket.OPEN;}
 async connect(){
  if(this.ws?.readyState===WebSocket.OPEN)return;
  if(this.starting)return this.starting;
  const g=++this.generation;
  const run=async()=>{const ws=await this.open();if(g!==this.generation){ws.close();throw Error("RPC отменён.");}this.ws=ws;
   await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>{ws.close();reject(Error("Нет ответа RPC."));},12000);unref(timer);
    const done=()=>{clearTimeout(timer);resolve();};
    ws.addEventListener("open",done,{once:true});ws.addEventListener("error",()=>{clearTimeout(timer);reject(Error("Нет связи RPC."));},{once:true});
    ws.addEventListener("close",()=>{clearTimeout(timer);reject(Error("Связь RPC закрыта."));},{once:true});
    ws.addEventListener("message",e=>{if(g===this.generation)this.receive(e.data);});
    ws.addEventListener("close",()=>{if(g===this.generation)this.close();});
    if(ws.readyState===WebSocket.OPEN)done();
   });
   if(g!==this.generation)throw Error("RPC отменён.");
   let last=Date.now();ws.addEventListener("message",()=>{last=Date.now();});
   this.heartbeat=setInterval(()=>{if(Date.now()-last>90000)this.close();else try{this.write({_tag:"Ping"});}catch{this.close();}},25000);unref(this.heartbeat);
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
    const exit=ob(m.exit);if(exit._tag==="Success")p.resolve(exit.value);else p.reject(Error("T3 отклонил запрос RPC: "+failureLabel(p.tag)+"."));
   }
  }catch{this.close();}
 }
 async request(tag:string,payload:Json):Promise<unknown>{
  await this.connect();const id=String(this.next++);
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(Error("Истекло время RPC. Проверь результат в T3 перед повтором."));},20000);unref(timer);
   this.pending.set(id,{tag,resolve,reject,timer});try{this.write({_tag:"Request",id,tag,payload,headers:[]});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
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
