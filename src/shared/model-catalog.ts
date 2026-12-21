import type {Json,ModelSelection} from "./contracts";
type Option={id:string;values:(string|boolean)[];default?:string|boolean};
export type T3Model = {instanceId:string;model:string;label:string;options?:Option[]};
const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const string=(x:unknown)=>typeof x==="string"?x:"";
const models=(x:unknown):unknown[]=>Array.isArray(x)?x:[];
// v0.1.17 reports blocking readiness failures in constraints. The V2
// adapter note applies only to child tasks, not top-level t3_thread_launch.
const childOnly="No V2 provider adapter is registered.";
export function selectableModels(result:Json):T3Model[]{
 const items:T3Model[]=[], seen=new Set<string>();
 for(const raw of models(result.providers)){
  const provider=obj(raw),instanceId=string(provider.providerInstanceId);
  if(!instanceId||!Array.isArray(provider.constraints)||provider.constraints.some(c=>c!==childOnly))continue;
  const name=string(provider.displayName)||string(provider.driverKind)||instanceId;
  for(const entry of models(provider.models)){
   const m=obj(entry),model=string(m.id);
   if(!model)continue;
   const key=JSON.stringify([instanceId,model]);
   if(seen.has(key))continue;
   seen.add(key);
   const options=models(m.options).map(raw=>{
    const v=obj(raw);return {id:string(v.id),values:models(v.values).filter((x):x is string|boolean=>typeof x==="string"||typeof x==="boolean"),default:typeof v.default==="string"||typeof v.default==="boolean"?v.default:undefined};
   }).filter(o=>validOptionId(o.id)&&o.values.length);
   items.push({instanceId,model,label:name+" · "+(string(m.label)||model),...(options.length?{options}:{})});
  }
 }
 return items;
}

export function validOptionId(id:string){return /^[a-z][a-z0-9_.-]{0,95}$/i.test(id)&&!["constructor","prototype","__proto__"].includes(id);}
export function isNoProject(p:Json){
 const root=string(p.workspaceRoot).replace(/\\/g,"/").replace(/\/+$/,"");
 return p.isScratch===true||(!p.repositoryIdentity&&(/\/\.t3\/scratch$/i.test(root)||(string(p.title).trim().toLowerCase()==="no project"&&/\/scratch$/i.test(root))));
}
export function projectDefaultModel(p:Json, catalog:T3Model[]){
 const d=obj(p.defaultModelSelection);
 const instanceId=string(d.instanceId)||string(d.provider);
 return catalog.find(m=>m.instanceId===instanceId&&m.model===string(d.model));
}
export function reasoningOption(model?:T3Model){
 return model?.options?.find(o=>["reasoningEffort","effort","reasoning_effort"].includes(o.id)&&o.values.some(v=>typeof v==="string"));
}
export function reasoningSelection(model:T3Model,value:string,defaults?:unknown):ModelSelection{
 const option=reasoningOption(model);
 if(!option?.values.includes(value))throw Error("Этот уровень рассуждений недоступен для выбранной модели.");
 const desired=Array.isArray(defaults)?Object.fromEntries(defaults.map(obj).filter(x=>validOptionId(string(x.id))).map(x=>[x.id,x.value])):obj(defaults);
 const supported=(model.options??[]).flatMap(o=>{
  const v=desired[o.id];
  return (typeof v==="string"||typeof v==="boolean")&&o.values.includes(v)?[[o.id,v] as const]:[];
 });
 return {instanceId:model.instanceId,model:model.model,options:{...Object.fromEntries(supported),[option.id]:value}};
}
