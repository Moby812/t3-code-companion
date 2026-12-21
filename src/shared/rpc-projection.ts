import type {Json} from "./contracts";
import {rpcApprovals} from "./rpc-approval";
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown):Json[]=>Array.isArray(x)?x.map(ob):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const active=new Set(["preparing","queued","starting","running","waiting"]);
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
