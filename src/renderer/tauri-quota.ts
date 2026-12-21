import type {Json,PetQuota,PromptTarget} from "../shared/contracts";
import {projectDefaultModel,selectableModels} from "../shared/model-catalog";
import {parseQuota} from "../shared/provider-quota";
import type {TauriNativePort} from "../shared/tauri-rpc-transport";
const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown)=>Array.isArray(x)?x:[];
const val=(x:unknown)=>typeof x==="string"?x:"";
const empty=(note:string):PetQuota=>({title:"Лимиты T3 Code",rows:[],note});
type Adapter={modelList():Promise<unknown>;projectList():Promise<unknown>;threadModel(id:string):Promise<unknown>;supports(op:string):boolean};
export function createTauriQuota(port:TauriNativePort,load:()=>{url:string;target:PromptTarget;adapter:Adapter}){
 let last:{key:string;at:number;task:Promise<PetQuota>}|undefined;
 return ()=>{
 const {url,target,adapter}=load();const key=JSON.stringify([url,target]);
 if(last?.key===key&&Date.now()-last.at<15000)return last.task;
 const task=(async()=>{if(new URL(url).port!=="3773")return empty("Для этого порта нет подтверждённого источника лимитов.");
 const catalog=selectableModels(obj(await adapter.modelList()));let instance="";
 if(target.thread){if(!adapter.supports("threadConfig"))return empty("T3 не сообщает провайдера этого треда.");instance=val(obj(obj(await adapter.threadModel(target.thread.id)).modelSelection).instanceId);}
 else if(target.model){const p:unknown=JSON.parse(target.model);if(Array.isArray(p))instance=val(p[0]);}
 else if(target.projectId){const p=arr(obj(await adapter.projectList()).projects).map(obj).find(x=>x.id===target.projectId);if(p)instance=projectDefaultModel(p,catalog)?.instanceId??"";}
 if(!instance&&!target.thread&&!target.model){const ids=[...new Set(catalog.map(m=>m.instanceId))];if(ids.length===1)instance=ids[0];}
 if(!/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(instance))return empty("Выбери модель в правом меню.");
 if(!catalog.some(m=>m.instanceId===instance))return empty("Провайдер сейчас недоступен.");
 const data=await port.invoke("quota_cache",{url,instance});return parseQuota(data,instance);
 })().catch(()=>empty("Не удалось получить лимиты T3 Code."));
 last={key,at:Date.now(),task};return task;
 };
}
