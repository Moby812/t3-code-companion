import { app, safeStorage, shell } from "electron";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_MCP_URL, localEndpoint, T3Adapter, type Credentials, type Vault } from "./t3-mcp-adapter";
import {T3RpcAdapter} from "./t3-rpc-adapter";
import type {Settings} from "../shared/contracts";
export type {Settings} from "../shared/contracts";
const defaults:Settings={url:process.env.T3_COMPANION_MCP_URL||DEFAULT_MCP_URL,accelerator:"Alt+Space",pollMs:1500,autostart:false,transport:"rpc"};
type Saved={settings?:Settings;encrypted?:string};
type Secret={url:string;oauth?:Credentials;bearer?:string;eventBearer?:string;rpcBearer?:string;rpcExpiresAt?:number};
const file=()=>join(app.getPath("userData"),"companion-settings.json");
let secret:Secret|undefined;
let settings:Settings;
let adapter:T3Adapter|undefined;
let initialized=false;
const canEncrypt=()=>safeStorage.isEncryptionAvailable() && !(process.platform==="linux"&&safeStorage.getSelectedStorageBackend()==="basic_text");
function load(){
 if(initialized)return;
 initialized=true;
 let saved:Saved={};
 try{if(existsSync(file()))saved=JSON.parse(readFileSync(file(),"utf8")) as Saved;}catch{/* invalid config: defaults */}
 settings={...defaults,...saved.settings};
 // Keep existing working installations on MCP until native pairing succeeds.
 if(saved.settings&&saved.settings.transport!=="rpc"&&saved.settings.transport!=="mcp")settings.transport="mcp";
 try{settings.url=localEndpoint(settings.url).href;}catch{settings.url=defaults.url;}
 if(saved.encrypted&&canEncrypt()){try{secret=JSON.parse(safeStorage.decryptString(Buffer.from(saved.encrypted,"base64"))) as Secret;}catch{/* no usable credentials */}}
}
function write(){
 const p=file();mkdirSync(app.getPath("userData"),{recursive:true});
 const encrypted=secret&&canEncrypt()?safeStorage.encryptString(JSON.stringify(secret)).toString("base64"):undefined;
 const tmp=p+".tmp";writeFileSync(tmp,JSON.stringify({settings,encrypted},null,2),{encoding:"utf8",mode:0o600});if(process.platform!=="win32")chmodSync(tmp,0o600);renameSync(tmp,p);
}
function vault(url:string):Vault{return{get:()=>secret?.url===url?secret.oauth??{}:{},set:(oauth)=>{if(settings.url===url){secret={...(secret?.url===url?secret:{}),url,oauth};write();}}};}
export function currentSettings(){load();return {...settings};}
export function hasBearer(){load();return !!secret?.bearer&&secret.url===settings.url;}
export function getAdapter(){
 load();
 if(!adapter)adapter=settings.transport==="rpc"?new T3RpcAdapter(localEndpoint(settings.url),()=>secret?.url===settings.url&&(secret.rpcExpiresAt??0)>Date.now()?secret.rpcBearer:undefined):new T3Adapter(localEndpoint(settings.url),vault(settings.url),hasBearer()?secret?.bearer:undefined);
 return adapter;
}
export async function saveSettings(next:Partial<Settings>, bearer?:string|null){
 load();const url=localEndpoint(next.url??settings.url).href;
 const reset=url!==settings.url||bearer!==undefined||next.transport!==undefined&&next.transport!==settings.transport;
 if(reset){await adapter?.disconnect();adapter=undefined;}
 if(url!==settings.url)secret=undefined;
 if(bearer!==undefined)secret={...(secret?.url===url?secret:{}),url,bearer:bearer||undefined,oauth:undefined};
 settings={...settings,...next,url};write();return currentSettings();
}
export function browserAuthorize(){return getAdapter().authorize(u=>shell.openExternal(u));}
export async function probe(){
 const m=getAdapter();await m.connect();
 const count=(v:unknown)=>Array.isArray(v)?v.length:0;
 const projects=await m.projectList();const threads=await m.threadList();
 let providers:number|null=null;try{providers=count((await m.modelList()).providers);}catch{}
 return {features:m.features(),projects:count(projects.projects),threads:count(threads.threads),providers};
}
export function hasEventPairing(){load();return settings.transport==="rpc"&&!!secret?.rpcBearer&&secret.url===settings.url&&(secret.rpcExpiresAt??0)>Date.now();}
export async function pairEvents(code:unknown){
 load();if(typeof code!=="string"||!code.trim()||code.length>4096)throw Error("Вставь одноразовую ссылку или код штатного подключения T3.");
 if(!canEncrypt())throw Error("Недоступно защищённое хранилище.");
 const url=settings.url,base=localEndpoint(url),endpoint=new URL("/oauth/token",base);
 let credential=code.trim();
 if(/^https?:\/\//i.test(credential)){
  const link=new URL(credential);
  if(link.origin!==base.origin&&!(["localhost","127.0.0.1","[::1]"].includes(link.hostname)&&link.protocol===base.protocol&&link.port===base.port))throw Error("Ссылка относится к другому серверу T3.");
  if(link.pathname!=="/pair")throw Error("Нужна ссылка штатного подключения T3.");
  credential=new URLSearchParams(link.hash.slice(1)).get("token")??"";
 }
 if(!credential||credential.length>1024||/\s/.test(credential)||/^(READ|SUPERVISED|EDITS|AUTO|FULL)-/i.test(credential))throw Error("Нужна ссылка родного подключения T3, не код MCP.");
 const scope="orchestration:read orchestration:operate";
 const body=new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:token-exchange",subject_token:credential,subject_token_type:"urn:t3:params:oauth:token-type:environment-bootstrap",requested_token_type:"urn:ietf:params:oauth:token-type:access_token",scope,client_label:"T3 Companion RPC",client_device_type:"bot",client_os:process.platform});
 const r=await fetch(endpoint,{method:"POST",body,headers:{"x-t3-orchestration-protocol":"2"},redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("T3 отклонил ссылку подключения ("+r.status+").");
 const result=await r.json() as {access_token?:unknown;token_type?:unknown;scope?:unknown;expires_in?:unknown};
 if(typeof result.access_token!=="string"||result.token_type!=="Bearer"||typeof result.scope!=="string"||result.scope.split(/\s+/).sort().join(" ")!==scope.split(" ").sort().join(" ")||typeof result.expires_in!=="number"||result.expires_in<=0)throw Error("T3 не выдал запрошенные права чтения и управления.");
 if(settings.url!==url)throw Error("Адрес T3 изменился во время подключения.");
 secret={...(secret?.url===url?secret:{}),url,rpcBearer:result.access_token,rpcExpiresAt:Date.now()+result.expires_in*1000};write();
 const candidate=new T3RpcAdapter(base,()=>secret?.rpcBearer);
 try{await candidate.connect();}catch(e){await candidate.disconnect();throw e;}
 await adapter?.disconnect();adapter=candidate;settings={...settings,transport:"rpc"};write();return true;
}
