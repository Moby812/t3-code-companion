import type {CompanionBridge,Connection,Json,PanelMode,PromptTarget,Settings,WindowState,ModelSelection} from "../shared/contracts";
import {builtins,defaultAvatar,type AvatarLibrary,type AvatarEntry,type AvatarImage} from "../shared/avatar-library";
import {IMAGE_MIMES,MAX_IMAGE_BYTES,MAX_IMAGE_COUNT,MAX_IMAGES_BYTES,type ImageMime,type PromptImage} from "../shared/images";
import {TauriRpcTransport,type TauriNativePort} from "../shared/tauri-rpc-transport";
import {RpcCore,type RpcUploadImage} from "../shared/rpc-core";
import {createTauriQuota} from "./tauri-quota";
import {importTauriAvatar} from "./tauri-avatars";
import {TauriMcpAdapter,McpNeedsAuth} from "../shared/tauri-mcp-adapter";
import {ShellEvents,type EventMode} from "../shared/shell-events";
import {nativeThreadLink} from "../shared/thread-link";
import {TaskFollow} from "../shared/task-follow";
import {OtherThreadFollow} from "../shared/other-thread-follow";
import {ApprovalFollow,type ApprovalCandidate} from "../shared/rpc-approval";
import type {PetTask,ApprovalDecision,ThreadSwitchTarget} from "../shared/contracts";
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const string=(x:unknown)=>typeof x==="string"?x:"";
const id=(x:unknown)=>{const s=string(x);if(!s||s.length>256||/\s|[\x00-\x1f\x7f]/.test(s))throw Error("Некорректный идентификатор.");return s;};
const max=(x:unknown,n:number)=>string(x).slice(0,n);
const defaults:Settings={url:"http://localhost:3773/mcp",accelerator:"Alt+Space",pollMs:1500,autostart:false,transport:"rpc"};
function localEndpoint(raw:string){const u=new URL(raw.trim());if(!["localhost","127.0.0.1","[::1]"].includes(u.hostname)||!["http:","https:"].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.pathname!=="/mcp")throw Error("Нужен локальный URL T3 Code /mcp.");return u.href}
function settingsFrom(raw:unknown):Settings{const r=ob(raw);let url=defaults.url;try{url=localEndpoint(string(r.url)||url)}catch{}return {...defaults,url,transport:r.transport==="mcp"?"mcp":"rpc",autostart:r.autostart===true,accelerator:max(r.accelerator,60)||defaults.accelerator,pollMs:Number.isInteger(r.pollMs)&&Number(r.pollMs)>=750&&Number(r.pollMs)<=30000?Number(r.pollMs):defaults.pollMs};}
function targetFrom(raw:unknown):PromptTarget{const r=ob(raw),t=ob(r.thread);try{return {projectId:r.projectId?id(r.projectId):"",model:max(r.model,1100),reasoning:max(r.reasoning,160),thread:t.id?{id:id(t.id),title:max(t.title,256)||"Тред",link:max(t.link,4000)||undefined}:null}}catch{return {projectId:"",model:"",thread:null}}}
const ext:Record<ImageMime,string>={"image/png":"png","image/jpeg":"jpg","image/gif":"gif","image/webp":"webp"};
const ascii=(b:Uint8Array,start:number,end:number)=>String.fromCharCode(...b.subarray(start,end));
function checkedImages(raw?:PromptImage[]):RpcUploadImage[]{if(raw===undefined)return [];if(!Array.isArray(raw)||raw.length>MAX_IMAGE_COUNT)throw Error("Можно прикрепить до 8 картинок.");let total=0;return raw.map((im,i)=>{
 if(!IMAGE_MIMES.includes(im.mimeType as ImageMime)||!(im.bytes instanceof Uint8Array)||!im.bytes.length||im.bytes.length>MAX_IMAGE_BYTES)throw Error("Поддерживаются PNG, JPEG, GIF, WebP до 10 МиБ.");
 total+=im.bytes.length;if(total>MAX_IMAGES_BYTES)throw Error("Суммарно не более 24 МиБ.");
 const b=im.bytes,m=im.mimeType as ImageMime;const ok=m==="image/png"?b.length>=24&&[137,80,78,71,13,10,26,10].every((v,k)=>b[k]===v)&&ascii(b,12,16)==="IHDR":m==="image/jpeg"?b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255:m==="image/gif"?b.length>=13&&["GIF87a","GIF89a"].includes(ascii(b,0,6)):b.length>=16&&ascii(b,0,4)==="RIFF"&&ascii(b,8,12)==="WEBP";
 if(!ok)throw Error("Формат файла не соответствует содержимому.");
 const stem=string(im.name).split(/[\\/]/).pop()!.replace(/\.[^.]+$/,"").replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g,"").trim().slice(0,100);
 return {name:(stem||"Изображение "+(i+1))+"."+ext[m],mimeType:m,bytes:Uint8Array.from(b)};
})}
function modelFrom(raw:unknown):ModelSelection|undefined{const m=ob(raw);if(!m.instanceId||!m.model)return;const pairs=Object.entries(ob(m.options));if(pairs.length>32||pairs.some(([k,v])=>!/^[a-z][a-z0-9_.-]{0,95}$/i.test(k)||["constructor","prototype","__proto__"].includes(k)||(typeof v!=="boolean"&&(typeof v!=="string"||v.length>512))))throw Error("Некорректные параметры модели.");return {instanceId:id(m.instanceId),model:id(m.model),...(pairs.length?{options:Object.fromEntries(pairs) as Record<string,string|boolean>}:{})}}
export async function makeTauriCompanion(port:TauriNativePort):Promise<CompanionBridge>{
 let stored=ob(await port.invoke("platform_read").catch(()=>({})));
 let imported=await port.invoke<AvatarEntry[]>("avatar_list").catch(()=>[]);if(!Array.isArray(imported))imported=[];let settings=settingsFrom(stored.settings),target=targetFrom(stored.target),storedAvatar=stored.avatar==="spark"?"owl":stored.avatar,avatar=[...builtins,...imported].some(a=>a.id===storedAvatar)?String(storedAvatar):defaultAvatar;
 let platform=ob(await port.invoke("platform_state").catch(()=>({}))),mode:PanelMode=platform.mode==="quick"?"quick":"full";
 let state:WindowState={pinned:platform.pinned===true,accelerator:settings.accelerator,shortcutReady:platform.shortcutReady===true,connection:"offline"};
 const handlers=new Map<string,Set<(data:any)=>void>>();
 const on=<T>(key:string,fn:(v:T)=>void)=>{let set=handlers.get(key);if(!set){set=new Set();handlers.set(key,set);}set.add(fn);return()=>set!.delete(fn);};
 const emit=(key:string,data?:unknown)=>{for(const f of handlers.get(key)??[])f(data);};
 const native=new TauriRpcTransport(port,()=>settings.url),rpc=new RpcCore(native);let mcp=new TauriMcpAdapter(new URL(settings.url),port),transportEpoch=0,nextMcpPoll=0;const usingRpc=()=>settings.transport==="rpc";const adapter=()=>usingRpc()?rpc:mcp;
 let selected:string|null=null,watchEpoch=0,unwatch:(()=>void)|undefined,watching:string|null=null,watchPending=false,refreshTimer:number|undefined,refreshing=false,dirty=false,connecting:Promise<{features:Record<string,boolean>}>|undefined,streamStarted=false,eventMode:EventMode="unpaired",sending=0,poseGeneration=0;
 const task=new TaskFollow(),other=new OtherThreadFollow(),approvals=new ApprovalFollow();let refreshRetryMs=5000;
 let panelVisible=platform.visible===true,safeSwitch=false,voiceActive=false,scanBusy=false,scanDirty=false,overlaySeq=0,openRevision=0,lastLink:string|undefined,offerTimer:number|undefined,finishTimer:number|undefined;const projectNames=new Map<string,string>();
 let saveTail=Promise.resolve();function persist(){const value={settings:{...settings},target:structuredClone(target),avatar};const p=saveTail.then(()=>port.invoke<void>("platform_save",{data:value}));saveTail=p.catch(()=>{});return p;}
 const library=():AvatarLibrary=>({selected:avatar,items:[...builtins,...imported]});
 let poseKey="",poseTail=Promise.resolve();function syncPose(reaction?:"done"|"error"){const connection=state.connection,reviewing=!!selected&&panelVisible,key=connection+":"+reviewing;if(!reaction&&key===poseKey)return;poseKey=key;const generation=++poseGeneration;poseTail=poseTail.then(()=>port.invoke<void>("platform_pose",{connection,reviewing,reaction:reaction??null,generation})).catch(()=>{});}
 function status(connection:Connection){if(state.connection!==connection){state={...state,connection};emit("state",{...state});void port.invoke("platform_status",{connection}).catch(()=>{});syncPose();}}
 
 function canOffer(){return !panelVisible&&safeSwitch&&!voiceActive&&!sending&&!approvals.view()&&eventMode==="live";}
 function renderOverlay(fallback?:PetTask|null){
  syncPose();
  if(offerTimer!==undefined){clearTimeout(offerTimer);offerTimer=undefined;}
  const approval=approvals.view();const offer=other.current(selected,Date.now(),canOffer(),id=>projectNames.get(id)??"");
  const feedback=fallback===undefined?task.current(Date.now()):fallback;
  const currentTask=feedback?{...feedback,...(lastLink?{openRevision}:{} )}:null;
  void port.invoke("overlay_update",{snapshot:{sequence:++overlaySeq,task:currentTask,offer,approval:approval?{...approval,...(lastLink?{openRevision}:{} )}:null}}).catch(()=>{});
  if(offer)offerTimer=window.setTimeout(()=>renderOverlay(),Math.max(1,offer.expiresAt-Date.now()+1));
 }
 function updateLink(link:string|undefined){if(link!==lastLink){lastLink=link;openRevision++;}}
 async function scanOther(){if(scanBusy){scanDirty=true;return;}scanBusy=true;try{const projects=await rpc.projectList();projectNames.clear();for(const raw of projects.projects){const p=ob(raw);if(typeof p.id==="string")projectNames.set(p.id,string(p.title));}const rows=await rpc.activeThreads();other.observe(rows);renderOverlay();}catch{other.clear();renderOverlay();}finally{scanBusy=false;if(scanDirty){scanDirty=false;void scanOther();}}}
 async function decideApproval(revision:number,decision:ApprovalDecision){
  if(sending||!usingRpc())return;const claim=approvals.claim(revision,decision);if(!claim)return;const c=claim.candidate,epoch=transportEpoch;
  if(c.threadId!==selected){approvals.fail(c,"Выбран другой тред");renderOverlay();return;}renderOverlay();
  try{await rpc.respondApproval(c,decision,()=>usingRpc()&&epoch===transportEpoch&&selected===c.threadId&&approvals.current(revision,c));approvals.finish(c);}
  catch(e){approvals.fail(c,e instanceof Error?e.message:"Не удалось передать ответ в T3");}
  finally{renderOverlay();requestRefresh(0);}
 }

 function clearWatch(){watchEpoch++;unwatch?.();unwatch=undefined;watching=null;watchPending=false;}
 function requestRefresh(ms=250){dirty=true;if(refreshTimer!==undefined)return;refreshTimer=window.setTimeout(()=>{refreshTimer=undefined;void refresh();},ms);}
 function watch(){const tid=selected;if(!usingRpc()||!tid||!rpc.supports("read"))return;if(watching===tid&&(unwatch||watchPending))return;clearWatch();const epoch=watchEpoch;watching=tid;watchPending=true;const ended=()=>{if(epoch!==watchEpoch)return;watching=null;watchPending=false;unwatch=undefined;requestRefresh(3000);};void rpc.watchThread(tid,()=>{if(epoch===watchEpoch)requestRefresh(350);},ended).then(off=>{if(epoch!==watchEpoch){off();return;}unwatch=off;watchPending=false;}).catch(ended);}
 async function refresh(){if(refreshing)return;dirty=false;refreshing=true;const tid=selected,epoch=transportEpoch,a=adapter();try{if(!tid)return;const data=await (usingRpc()?rpc.threadRead(tid,eventMode!=="live"||state.connection==="offline"):a.threadRead(tid));if(tid!==selected||epoch!==transportEpoch)return;refreshRetryMs=5000;const t=ob(data.thread);const waiting=Number(t.pendingRequestCount)>0||t.status==="waiting";const working=!!t.activeRunId||/^(running|starting|queued|preparing)$/.test(string(t.status));status(waiting?"waiting":working?"working":"connected");const activity=usingRpc()?data:working&&!waiting?await mcp.threadActivity(tid).catch(()=>undefined):undefined;if(tid!==selected||epoch!==transportEpoch)return;const now=Date.now(),before=task.current(now);task.present(data,activity,now);const after=task.current(now);if(after!==before&&(after?.kind==="done"||after?.kind==="error"))syncPose(after.kind);const candidate=usingRpc()&&waiting&&Array.isArray(data.approvals)?data.approvals.find((v:ApprovalCandidate)=>v.threadId===tid) as ApprovalCandidate|undefined:undefined;approvals.observe(candidate??null);updateLink(waiting?nativeThreadLink(t.link,tid):undefined);renderOverlay();if(finishTimer!==undefined)clearTimeout(finishTimer);if(!working&&!waiting)finishTimer=window.setTimeout(()=>renderOverlay(),16000);emit("thread",{id:tid,data});watch();}catch(e){if(tid===selected&&epoch===transportEpoch){status(e instanceof McpNeedsAuth?"auth":"offline");clearWatch();if(usingRpc()){approvals.offline();renderOverlay(task.unavailable());requestRefresh(refreshRetryMs);refreshRetryMs=Math.min(refreshRetryMs*2,60000);}else{approvals.clear();updateLink(undefined);renderOverlay(task.unavailable());}}}finally{refreshing=false;if(dirty)requestRefresh();}}
 const events=new ShellEvents(()=>rpc.openShellSocket(),()=>{void scanOther();if(selected)requestRefresh();},m=>{eventMode=m;if(m==="fallback"){other.clear();renderOverlay();if(selected)requestRefresh(3000);}if(m==="live"&&selected){watch();requestRefresh(0);}});
 function startEvents(){if(!usingRpc()){eventMode="fallback";return;}if(streamStarted)return;streamStarted=true;events.start();watch();}
 async function disconnect(){transportEpoch++;connecting=undefined;events.stop();streamStarted=false;eventMode="unpaired";clearWatch();other.clear();approvals.clear();updateLink(undefined);renderOverlay(task.unavailable());await Promise.allSettled([rpc.disconnect(),mcp.disconnect()]);status("offline");}
 async function connect(interactive=false){if(connecting)return connecting;const epoch=transportEpoch,a=adapter();const p=(async()=>{try{if(interactive&&!usingRpc())await mcp.authorize();await a.connect();if(epoch!==transportEpoch)throw Error("Подключение было изменено");if(state.connection!=="working"&&state.connection!=="waiting")status("connected");startEvents();if(selected)requestRefresh(0);return {features:a.features()};}catch(e){if(epoch===transportEpoch){if(!usingRpc())status(e instanceof McpNeedsAuth?"auth":"offline");else try{status(await native.authorized()?"offline":"auth")}catch{status("offline")}}throw e;}})();connecting=p;try{return await p;}finally{if(connecting===p)connecting=undefined;}}
 const lookupQuota=createTauriQuota(port,()=>({url:settings.url,target,adapter:adapter()}));let hoverTimer:number|undefined;await port.listen<{generation:number;entered:boolean}>("companion-hover",({payload:h})=>{if(hoverTimer!==undefined)clearTimeout(hoverTimer);if(h.entered)hoverTimer=window.setTimeout(()=>void lookupQuota().then(value=>port.invoke("quota_publish",{generation:h.generation,value})).catch(()=>{}),390);}); await port.listen<boolean>("companion-visible",e=>{panelVisible=e.payload;renderOverlay();});
 await port.listen<Json>("companion-platform",e=>{state={...state,pinned:e.payload.pinned===true,shortcutReady:e.payload.shortcutReady===true};emit("state",state);});
 await port.listen<PanelMode>("companion-mode",e=>{mode=e.payload;panelVisible=true;emit("mode",mode);renderOverlay();});
 await port.listen("companion-focus",()=>emit("focus"));
 await port.listen("companion-voice-closed",()=>{voiceActive=false;emit("voice-closed");renderOverlay();});
 await port.listen<{action:string;revision:number;decision?:ApprovalDecision;accept?:boolean}>("companion-overlay-action",({payload:v})=>{if(v.action==="open"&&v.revision===openRevision&&lastLink)void port.invoke("platform_open_thread",{link:lastLink}).catch(()=>{});else if(v.action==="offer"){const target=other.decide(v.revision,v.accept===true,selected,Date.now(),canOffer());renderOverlay();if(target)emit("switch",target);}else if(v.action==="approval"&&v.decision)void decideApproval(v.revision,v.decision);});
 await port.listen("companion-settings",()=>emit("settings"));
 await port.listen("companion-avatar-open",()=>emit("avatars"));
 await port.listen("companion-reconnect",()=>{void disconnect().then(()=>connect()).catch(()=>{})});
 const initial=[...builtins,...imported].find(a=>a.id===avatar);if(initial)await port.invoke("platform_avatar",{id:avatar,label:initial.label,rows:initial.rows}).catch(()=>{});
 state.shortcutReady=await port.invoke<boolean>("platform_hotkey",{accelerator:settings.accelerator}).catch(()=>false);
 settings.autostart=await port.invoke<boolean>("platform_autostart").catch(()=>false);
 const api:CompanionBridge={
  mode:async()=>mode,onMode:f=>on("mode",f),getTarget:async()=>structuredClone(target),saveTarget:async t=>{target=targetFrom(t);await persist();},
  avatarAnimation:async id=>{const a=[...builtins,...imported].find(x=>x.id===id);if(!a)throw Error("Неизвестный аватар.");return a.builtin?{id:a.id,label:a.label,rows:a.rows}:port.invoke<AvatarImage>("avatar_data",{id});},
  state:async()=>({...state}),togglePin:async()=>{platform=ob(await port.invoke("platform_pin"));state={...state,pinned:platform.pinned===true};emit("state",{...state});return {...state};},
  hide:async expected=>{if(mode==="full"&&state.pinned)return;await port.invoke("platform_hide",{expected:expected??null});panelVisible=false;voiceActive=false;renderOverlay();},height:async(height,mode)=>{await port.invoke("platform_resize",{height,mode});},
  getSettings:async()=>({...settings}),saveSettings:async(s,bearer)=>{if(bearer!==undefined&&bearer!==null&&(typeof bearer!=="string"||bearer.length>4096||/\s/.test(bearer)))throw Error("Некорректный Bearer-токен.");const next=settingsFrom(s);if(sending)throw Error("Дождитесь отправки.");if(!/^(?:(?:Alt|Option|Control|Ctrl|Command|Cmd|CommandOrControl|CmdOrCtrl|Shift|Super|Meta)\+)+(?:[A-Z0-9]|Space|F(?:[1-9]|1[0-9]|2[0-4]))$/i.test(next.accelerator))throw Error("Некорректный хоткей.");const previous=settings;const changed=next.url!==previous.url||next.transport!==previous.transport||bearer!==undefined;const hotkeyChanged=next.accelerator!==previous.accelerator;try{if(hotkeyChanged||!state.shortcutReady){const ok=await port.invoke<boolean>("platform_hotkey",{accelerator:next.accelerator});if(!ok&&hotkeyChanged)throw Error("Хоткей уже занят.");state.shortcutReady=ok;}if(next.autostart!==previous.autostart)next.autostart=await port.invoke<boolean>("platform_autostart",{enabled:next.autostart});if(changed){await disconnect();if(bearer!==undefined&&next.transport==="mcp")await port.invoke("mcp_manual",{url:next.url,token:bearer});mcp=new TauriMcpAdapter(new URL(next.url),port);}settings=next;state.accelerator=next.accelerator;emit("state",state);await persist();if(changed)void connect().catch(()=>{});return {...settings};}catch(e){if(hotkeyChanged)await port.invoke("platform_hotkey",{accelerator:previous.accelerator}).catch(()=>{});throw e;}},
  eventMode:async()=>eventMode,pairEvents:async code=>{if(sending)throw Error("Дождитесь отправки.");await disconnect();const ok=await native.pair(settings.url,code);if(ok){settings={...settings,transport:"rpc"};await persist();await connect();}return ok;},
  connect,projects:()=>adapter().projectList(),threads:q=>q?.trim()?adapter().threadSearch(q):adapter().threadList(),models:()=>adapter().modelList(),
  switchReady:async ready=>{safeSwitch=ready;renderOverlay();},onSwitchThread:f=>on("switch",f),selectThread:async v=>{const next=v===null?null:id(v);if(next!==selected){selected=next;clearWatch();task.select(selected);approvals.clear();updateLink(undefined);renderOverlay();}watch();if(selected)requestRefresh(0);},
  readThread:v=>adapter().threadRead(id(v)),send:async x=>{const images=checkedImages(x.images);const message=string(x.message).trim();if((!message&&!images.length)||typeof x.message!=="string"||x.message.length>120000)throw Error("Промпт до 120 000 символов или изображение.");const key=images.length?string(x.imageRequestId):undefined;if(images.length&&(!key||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)))throw Error("Некорректный ID отправки.");sending++;renderOverlay();try{const a=adapter();const result=x.id?await a.sendThread(id(x.id),message,images,key):await a.launchThread(message,x.projectId?id(x.projectId):undefined,modelFrom(x.model),images,key);selected=id(result.threadId??x.id);clearWatch();task.sent(selected,string(result.runId));approvals.clear();updateLink(undefined);status("working");renderOverlay();watch();requestRefresh(0);return result;}finally{sending--;renderOverlay();}},
  openThread:async u=>{const link=nativeThreadLink(u,selected??undefined);if(!link)throw Error("Не удалось определить точный тред T3.");await port.invoke("platform_open_thread",{link});},copy:async text=>{await port.invoke("platform_copy",{text:max(text,120000)});},
  avatars:async()=>library(),pickAvatar:async id=>{const a=[...builtins,...imported].find(x=>x.id===id);if(!a)throw Error("Неизвестный аватар.");await port.invoke("platform_avatar",{id:a.id,label:a.label,rows:a.rows});avatar=id;await persist();return library();},importAvatar:async()=>{const id=await importTauriAvatar(port);if(!id)return library();imported=await port.invoke<AvatarEntry[]>("avatar_list");return api.pickAvatar(id);},onAvatars:f=>on("avatars",f),
  voiceReady:()=>port.invoke("voice_ready"),voiceArm:async()=>{await port.invoke("voice_arm");voiceActive=true;renderOverlay();},voiceEnd:async()=>{await port.invoke("voice_cancel");voiceActive=false;renderOverlay();},voiceTranscribe:(wav,language)=>port.invoke("voice_transcribe",{bytes:Array.from(wav),language}),voiceSay:(text,language)=>port.invoke("voice_say",{text,language}),onVoiceClosed:f=>on("voice-closed",f),
  onFocus:f=>on("focus",f),onSettings:f=>on("settings",f),onState:f=>on("state",f),onThread:f=>on<Json>("thread",f)
 };
 // Selected thread event data must come from an actual T3 projection, not a local timer.
 window.setInterval(()=>{if(usingRpc()&&selected&&(eventMode!=="live"||!watching||state.connection==="offline")&&state.connection!=="auth")requestRefresh();},60000);
 window.setInterval(()=>{if(usingRpc()||!selected||state.connection==="auth"||Date.now()<nextMcpPoll)return;nextMcpPoll=Date.now()+(state.connection==="working"||state.connection==="waiting"||panelVisible?settings.pollMs:15000);requestRefresh(0);},750);
 return api;
}
