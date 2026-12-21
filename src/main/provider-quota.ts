import {readFile,stat} from "node:fs/promises";
import {join} from "node:path";
import type {Json,PetQuota,PromptTarget} from "../shared/contracts";
import {projectDefaultModel,selectableModels} from "../shared/model-catalog";
import type {T3Adapter} from "./t3-mcp-adapter";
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
export function createQuotaLookup(loadTarget:()=>PromptTarget, adapter:()=>T3Adapter,home:string){
 let last:{key:string;at:number;task:Promise<PetQuota>}|undefined;
 return ()=>{
  const target=loadTarget(),a=adapter();
  const key=JSON.stringify([a.server.origin,target.thread?.id,target.projectId,target.model]);
  if(last?.key===key&&Date.now()-last.at<15_000)return last.task;
  const task=(async()=>{
   if(a.server.port!=="3773")return empty("Лимиты T3 Code","Для этого адреса нет подтверждённого источника лимитов.");
   const catalog=selectableModels(await a.modelList());
   let instance="";
   if(target.thread){
    if(!a.supports("threadConfig"))return empty("Лимиты T3 Code","T3 не сообщает провайдера этого треда.");
    const r=await a.threadModel(target.thread.id);
    instance=value(obj(r.modelSelection).instanceId);
   }else if(target.model){
    const picked:unknown=JSON.parse(target.model);if(Array.isArray(picked))instance=value(picked[0]);
   }else if(target.projectId){
    const r=await a.projectList();const p=arr(r.projects).map(obj).find(x=>x.id===target.projectId);
    if(p)instance=projectDefaultModel(p,catalog)?.instanceId??"";
   }
   if(!instance&&!target.thread&&!target.model){
    const ids=[...new Set(catalog.map(m=>m.instanceId))];if(ids.length===1)instance=ids[0];
   }
   if(!supportedId(instance))return empty("Лимиты T3 Code","Выбери модель в полной панели.");
   const selected=catalog.find(m=>m.instanceId===instance);
   if(!selected)return empty("Лимиты T3 Code","Провайдер сейчас недоступен.");
   const file=join(process.env.T3CODE_HOME||join(home,".t3"),"caches",instance+".json");
   try{
    if((await stat(file)).size>2*1024*1024)return empty("Лимиты T3 Code",noData);
    return parseQuota(JSON.parse(await readFile(file,"utf8")),instance);
   }catch{return empty("Лимиты T3 Code",noData);}
  })();
  last={key,at:Date.now(),task};return task;
 };
}
