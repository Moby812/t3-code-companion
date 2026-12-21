import type {Json,PetQuota} from "./contracts";
const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown)=>Array.isArray(x)?x:[];
const value=(x:unknown)=>typeof x==="string"?x:"";
const time=(x:unknown)=>typeof x==="string"?Date.parse(x):NaN;
const supportedId=(id:string)=>/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(id);
const empty=(title:string,note:string):PetQuota=>({title,rows:[],note});
const noData="T3 Code пока не передал данные.";
export function parseQuota(data:unknown,id:string,now=Date.now()):PetQuota{
 const provider=obj(data),usage=obj(provider.usageLimits);
 const title=(value(provider.displayName)||id).slice(0,55)+" · Лимиты";
 if(provider.instanceId!==id||provider.enabled!==true)return empty(title,noData);
 const checked=time(usage.checkedAt);
 if(!Number.isFinite(checked)||checked>now+90_000||now-checked>20*60_000)return empty(title,"Жду свежие данные от T3 Code.");
 const rows=arr(usage.windows).flatMap(item=>{
  const w=obj(item),percent=w.usedPercent,reset=time(w.resetsAt);
  if(typeof percent!=="number"||!Number.isFinite(percent)||percent<0||percent>100||(Number.isFinite(reset)&&reset<=now))return [];
  const label=(value(w.kind)||value(w.label)||"Лимит").slice(0,20);
  return [{label,left:Math.round(100-percent),resetAt:Number.isFinite(reset)?new Date(reset).toISOString():null,minutes:typeof w.windowDurationMins==="number"?w.windowDurationMins:undefined}];
 }).slice(0,2);
 return rows.length?{title,rows}:empty(title,noData);
}
