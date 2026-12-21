import type {Json,PetApproval,ApprovalDecision} from "./contracts";
const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const rows=(x:unknown)=>Array.isArray(x)?x.map(obj):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const kinds:Record<string,string>={command:"Выполнение команды", "file-read":"Чтение файла","file-change":"Изменение файлов",permission:"Запрос доступа","mcp-elicitation":"Подтверждение MCP"};
export type ApprovalCandidate={threadId:string;requestId:string;fingerprint:string;threadTitle:string;label:string;detail:string};
function canonical(x:unknown):unknown{if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==="object")return Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));return x;}
function validId(id:string){return id.length>0&&id.length<=512&&!/[\s\x00-\x1f\x7f]/.test(id);}
export function rpcApprovals(projection:Json):ApprovalCandidate[]{
 const thread=obj(projection.thread),threadId=s(thread.id);
 if(!validId(threadId)||thread.archivedAt||thread.deletedAt)return [];
 if(thread.linkOrigin&&obj(thread.linkOrigin).access!=="full-access"&&!obj(thread.linkOrigin).adopted)return [];
 const items=rows(projection.visibleTurnItems);
 return rows(projection.runtimeRequests).flatMap(request=>{
  const requestId=s(request.id),kind=s(request.kind);
  if(!validId(requestId)||request.status!=="pending"||obj(request.responseCapability).type!=="live"||!Object.hasOwn(kinds,kind))return [];
  const matches=items.filter(row=>row.sourceThreadId===threadId&&row.visibility!=="inherited"&&obj(row.item).type==="approval_request"&&obj(row.item).requestId===requestId);
  if(matches.length!==1)return [];
  const item=obj(matches[0].item);
  // T3 0.1.17 emits approval_request item.status="waiting" while its live runtime request is pending.
  if(item.threadId!==threadId||item.requestKind!==kind||!["pending","running","waiting"].includes(s(item.status))||item.fullAccessOverride||item.pushHooks)return [];
  // Native T3's default options include one-time accept and decline. For custom
  // options do not invent alternatives or approve project/session-wide access.
  const options:Json[]=item.options===undefined?[{decision:"accept"},{decision:"decline"}]:rows(item.options);
  const allow=options.filter(o=>o.decision==="accept"&&!o.scope),deny=options.filter(o=>o.decision==="decline"&&!o.scope);
  if(allow.length!==1||deny.length!==1)return [];
  const prompt=s(item.prompt),reason=s(item.reason);
  if(!prompt.trim()&&!reason.trim())return [];
  const threadTitle=s(thread.title)||"Тред T3";
  const parts=[s(item.title),prompt,reason,s(allow[0].warning),s(deny[0].warning)].filter(x=>x.trim());
  const detail=[...new Set(parts)].join("\n\n");
  // A truncated request must be reviewed in the native UI instead.
  if(!detail||detail.length>3000||/[\u202a-\u202e\u2066-\u2069]/.test(detail))return [];
  const fingerprint=JSON.stringify(canonical([threadId,requestId,request.kind,request.responseCapability,request.nativeRequestRef,request.providerTurnId,item.id,item.runId,item.requestKind,item.title,item.prompt,item.reason,item.options]));
  return [{threadId,requestId,fingerprint,threadTitle:threadTitle.slice(0,160),label:kinds[kind],detail}];
 });
}
export class ApprovalFollow{
 private active:ApprovalCandidate|null=null;private revision=0;private blocked=new Set<string>();private busy=false;private error?:string;
 observe(next:ApprovalCandidate|null):PetApproval|null{
  const c=next&&!this.blocked.has(JSON.stringify([next.threadId,next.requestId]))?next:null;
  if(this.active?.fingerprint!==c?.fingerprint){this.active=c;this.revision++;this.error=undefined;}
  return this.view();
 }
 view():PetApproval|null{
  if(!this.active)return null;
  const {threadTitle,label,detail}=this.active;
  return {revision:this.revision,threadTitle,label,detail,busy:this.busy,error:this.error};
 }
 claim(revision:number,decision:ApprovalDecision){
  if(!this.active||this.busy||revision!==this.revision||!["accept","decline"].includes(decision))return null;
  this.busy=true;this.error=undefined;return {candidate:this.active,revision,decision};
 }
 current(revision:number,candidate:ApprovalCandidate){return this.busy&&this.revision===revision&&this.active?.fingerprint===candidate.fingerprint;}
 finish(candidate:ApprovalCandidate){
  this.blocked.add(JSON.stringify([candidate.threadId,candidate.requestId]));if(this.blocked.size>256)this.blocked.delete(this.blocked.values().next().value!);
  this.busy=false;if(this.active?.fingerprint===candidate.fingerprint){this.active=null;this.revision++;}
  return this.view();
 }
 fail(candidate:ApprovalCandidate,error:string){
  this.busy=false;
  if(this.active?.fingerprint===candidate.fingerprint){this.error=error;this.revision++;}
  return this.view();
 }
 offline(){if(this.active&&!this.busy){this.error="Нет связи с T3. Проверь запрос";}return this.view();}
 clear(){this.active=null;this.error=undefined;this.revision++;return null;}
}
