import type {Json,ThreadSwitchOffer,ThreadSwitchTarget} from "./contracts";
const ACTIVE=new Set(["preparing","queued","starting","running","waiting"]);
const safe=(v:unknown)=>typeof v==="string"&&v.length>0&&v.length<=256&&!/\s|[\x00-\x1f\x7f]/.test(v)?v:"";
const title=(v:unknown)=>typeof v==="string"?v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim().slice(0,160):"";
export const OFFER_MS=6500;
type Candidate=ThreadSwitchTarget & {key:string;waiting:boolean};
export class OtherThreadFollow{
 private active:Candidate[]=[];
 // Keep one last offered run per thread for this session, including dismissed offers.
 private seen=new Map<string,string>();
 private offer:(ThreadSwitchOffer & {candidate:Candidate})|null=null;
 private revision=0;
 observe(data:Json){
  if(!Array.isArray(data.threads))throw Error("Invalid thread list");
  const unique=new Set<string>();
  this.active=data.threads.flatMap(raw=>{
   if(!raw||typeof raw!=="object")return [];
   const r=raw as Json,id=safe(r.threadId),run=safe(r.latestRunId);
   if(!id||!run||!ACTIVE.has(String(r.status))||r.readOnly===true||r.relationshipToParent==="subagent"||r.snoozed===true||unique.has(id))return [];
   unique.add(id);
   return [{id,projectId:safe(r.projectId),title:title(r.title)||"Без названия",link:typeof r.link==="string"?r.link.slice(0,4000):undefined,key:run,waiting:r.status==="waiting"}];
  });
 }
 private remember(c:Candidate){this.seen.delete(c.id);this.seen.set(c.id,c.key);if(this.seen.size>512)this.seen.delete(this.seen.keys().next().value!);}
 clear(){this.active=[];this.offer=null;}
 current(selected:string|null,now:number,allowed:boolean,projectName:(id:string)=>string=()=> ""):ThreadSwitchOffer|null{
  if(this.offer&&(now>=this.offer.expiresAt||!allowed||this.offer.candidate.id===selected||!this.active.some(c=>c.id===this.offer!.candidate.id&&c.key===this.offer!.candidate.key)))this.offer=null;
  // A run already being followed must not invite the user back to it after a switch.
  const followed=this.active.find(c=>c.id===selected);
  if(followed)this.remember(followed);
  if(!allowed)return null;
  if(!this.offer){
   const c=this.active.find(r=>r.id!==selected&&this.seen.get(r.id)!==r.key);
   if(!c)return null;
   this.remember(c);
   this.offer={revision:++this.revision,title:c.title,project:title(projectName(c.projectId)),waiting:c.waiting,expiresAt:now+OFFER_MS,candidate:c};
  }
  const {candidate,...display}=this.offer;return display;
 }
 decide(revision:number,accept:boolean,selected:string|null,now:number,allowed:boolean):ThreadSwitchTarget|null{
  const o=this.offer;
  if(!o||o.revision!==revision||!allowed||now>=o.expiresAt||selected===o.candidate.id||!this.active.some(c=>c.id===o.candidate.id&&c.key===o.candidate.key))return null;
  this.offer=null;
  if(!accept)return null;
  const {key,waiting,...target}=o.candidate;return target;
 }
}
