import type {Json} from "./contracts";
const unref=(timer:unknown)=>{if(timer!==null&&typeof timer==="object"&&"unref" in timer&&typeof timer.unref==="function")timer.unref();};
const ACTIVE=new Set(["preparing","queued","starting","running","waiting"]);
const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const string=(x:unknown)=>typeof x==="string"?x:"";
type Entry={id:string;run:string;status:string;snooze:string;sub:boolean};
function entry(raw:unknown,previous?:Entry):Entry|null{
 const t=obj(raw),id=string(t.id)||previous?.id||"";
 if(!id||id.length>512)return null;
 const run=Object.hasOwn(t,"latestRunId")?string(t.latestRunId):previous?.run??"";
 const status=Object.hasOwn(t,"status")?string(t.status):previous?.status??"";
 const snooze=Object.hasOwn(t,"snoozedUntil")?string(t.snoozedUntil):previous?.snooze??"";
 const sub=Object.hasOwn(t,"delegatedFrom")?Boolean(t.delegatedFrom):previous?.sub??false;
 return {id,run,status,snooze,sub};
}
// Only keep status, run id and thread id; no message bodies, cwd or credentials.
export class ShellChanges{
 private rows=new Map<string,Entry>();
 private signature="";
 private initialized=false;
 accept(raw:unknown):boolean{
  const v=obj(raw);const kind=v.kind;
  if(kind==="snapshot-required")throw Error("T3 resnapshot required");
  if(kind==="snapshot"){
   const snap=obj(v.snapshot);
   if(!Array.isArray(snap.threads))throw Error("Invalid T3 shell snapshot");
   this.rows.clear();for(const t of snap.threads){const r=entry(t);if(r)this.rows.set(r.id,r);}
   this.initialized=true;
  }else if(!this.initialized){if(kind==="synchronized"||kind==="cursor")return false;throw Error("T3 shell snapshot missing");}
  else if(kind==="thread.updated"){
   const r=entry(v.thread);if(r){if(v.location==="archive")this.rows.delete(r.id);else this.rows.set(r.id,r);}
  }else if(kind==="thread.patched"){
   const id=string(v.threadId);if(v.location==="archive")this.rows.delete(id);
   else{const old=this.rows.get(id);if(!old)throw Error("Unknown T3 shell thread");const r=entry({...obj(v.patch),id},old);if(r)this.rows.set(id,r);}
  }else if(kind==="thread.removed")this.rows.delete(string(v.threadId));
  else return false;
  const next=JSON.stringify([...this.rows.values()].filter(r=>r.run&&ACTIVE.has(r.status)&&!r.snooze&&!r.sub).map(r=>[r.id,r.run,r.status]).sort((a,b)=>a[0].localeCompare(b[0])));
  const changed=next!==this.signature;this.signature=next;return changed;
 }
}
export type EventMode="connecting"|"live"|"fallback"|"unpaired";
export class ShellEvents{
 private generation=0;private socket?:WebSocket;private retry?:ReturnType<typeof setTimeout>;private watchdog?:ReturnType<typeof setTimeout>;private pulse?:ReturnType<typeof setInterval>;private retryMs=5000;
 constructor(private open:()=>Promise<WebSocket>,private changed:()=>void,private mode:(m:EventMode)=>void){}
 start(){this.stop();this.retryMs=5000;void this.connect(++this.generation);}
 stop(){this.generation++;if(this.retry)clearTimeout(this.retry);if(this.watchdog)clearTimeout(this.watchdog);if(this.pulse)clearInterval(this.pulse);this.retry=undefined;this.watchdog=undefined;this.pulse=undefined;try{this.socket?.close();}catch{}this.socket=undefined;}
 private async connect(g:number){
  if(g!==this.generation)return;
  this.mode("connecting");let ws:WebSocket|undefined;let dead=false,ready=false,snapshotSeen=false,pendingDirty=false,opened=false,last=Date.now();const changes=new ShellChanges();
  const fail=()=>{
   if(dead||g!==this.generation)return;dead=true;
   if(this.watchdog)clearTimeout(this.watchdog);if(this.pulse)clearInterval(this.pulse);this.watchdog=undefined;this.pulse=undefined;
   try{ws?.close()}catch{}this.socket=undefined;
   this.mode("fallback");const delay=this.retryMs;this.retryMs=Math.min(300000,delay*2);
   this.retry=setTimeout(()=>void this.connect(g),delay);unref(this.retry);
  };
  try{ws=await this.open();if(g!==this.generation){ws.close();return;}this.socket=ws;}catch{fail();return;}
  const send=(m:Json)=>{if(ws!.readyState===WebSocket.OPEN)ws!.send(JSON.stringify(m));};
  this.watchdog=setTimeout(fail,15000);unref(this.watchdog);
  const onOpen=()=>{
   if(dead||opened||g!==this.generation)return;opened=true;
   send({_tag:"Request",id:"1",tag:"orchestration.subscribeShell",payload:{requestCompletionMarker:true,omitIdleSubagents:true,omitOlderSettled:true},headers:[]});
   this.pulse=setInterval(()=>{if(Date.now()-last>90000){fail();return;}try{send({_tag:"Ping"});}catch{fail();}},25000);unref(this.pulse);
  };
  ws.addEventListener("open",onOpen);
  ws.addEventListener("message",e=>{
   if(dead||g!==this.generation)return;
   try{
    last=Date.now();if(typeof e.data!=="string"||e.data.length>32*1024*1024)throw Error("Invalid T3 event frame");
    const raw=JSON.parse(e.data);let dirty=false;
    for(const m0 of Array.isArray(raw)?raw:[raw]){
     const m=obj(m0);
     if(m._tag==="Chunk"&&String(m.requestId)==="1"){
      if(!Array.isArray(m.values))throw Error("Invalid T3 event chunk");
      for(const value of m.values){const v=obj(value);dirty=changes.accept(v)||dirty;
       if(v.kind==="snapshot")snapshotSeen=true;
       if(v.kind==="synchronized"&&!ready){if(!snapshotSeen)throw Error("T3 synchronized without snapshot");ready=true;this.retryMs=5000;if(this.watchdog)clearTimeout(this.watchdog);this.watchdog=undefined;this.mode("live");dirty=true;}
      }
      send({_tag:"Ack",requestId:m.requestId});
     }else if(m._tag==="Exit"||m._tag==="Defect")throw Error("T3 event stream ended");
     else if(m._tag==="Ping")send({_tag:"Pong"});
    }
    pendingDirty=pendingDirty||dirty;if(pendingDirty&&ready){pendingDirty=false;this.changed();}
   }catch{fail();}
  });
  ws.addEventListener("close",fail);ws.addEventListener("error",fail);
  // Native Tauri sockets are already open when returned.
  if(ws.readyState===WebSocket.OPEN)onOpen();
  else if(ws.readyState===WebSocket.CLOSED||ws.readyState===WebSocket.CLOSING)fail();
 }
}
