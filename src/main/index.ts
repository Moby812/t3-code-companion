import {app,BrowserWindow,clipboard,dialog,globalShortcut,ipcMain,Menu,Notification,screen,shell,Tray} from "electron";
import type {IpcMainInvokeEvent,WebContents} from "electron";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {readFileSync,writeFileSync,mkdirSync,renameSync} from "node:fs";
import {quickBounds,fullPetBounds} from "../shared/quick-bounds";
import {IPC,type Json,type Settings,type WindowState,type Connection,type PanelMode,type PromptTarget,type ModelSelection} from "../shared/contracts";
import {createQuotaLookup} from "./provider-quota";
import {browserAuthorize,currentSettings,getAdapter,saveSettings,hasEventPairing,pairEvents} from "./mcp-session";
import {cancelVoice,transcribe,voiceAvailable,speakLocal} from "./voice-local";
import {avatarAnimation,importAvatar,listAvatars,selectAvatar} from "./avatar-library";
import {createPet} from "./pet-window";
import {createTaskBubble} from "./task-bubble";
import {loadTrayIcon} from "./tray-icon";
import {TaskFollow} from "../shared/task-follow";
import {OtherThreadFollow} from "../shared/other-thread-follow";
import {ShellEvents,type EventMode} from "./shell-events";
import {nativeThreadLink} from "../shared/thread-link";
import {localEndpoint,McpNeedsAuth} from "./t3-mcp-adapter";
import {checkedImages} from "./image-uploads";
import {T3RpcAdapter} from "./t3-rpc-adapter";
import {ApprovalFollow,type ApprovalCandidate} from "../shared/rpc-approval";
import type {ApprovalDecision} from "../shared/contracts";

const home=join(__dirname,"../../dist/index.html");
const homeUrl=pathToFileURL(home).href;
const state:WindowState={pinned:false,accelerator:"Alt+Space",shortcutReady:false,connection:"offline"};
const labels:Record<Connection,string>={offline:"Нет связи с T3 Code",auth:"Требуется вход",connected:"Подключено",working:"Агент работает",waiting:"Ждёт пользователя"};
let win:BrowserWindow|undefined,tray:Tray|undefined,quitting=false,requestedHeight=106,animation:ReturnType<typeof setInterval>|undefined;
let selected:string|null=null, timer:ReturnType<typeof setTimeout>|undefined,busy=false,pollEpoch=0,waitKey="",delay=1500,refreshing:Promise<unknown>|undefined;
let voiceOpen=false, micUntil=0;
let mode:PanelMode="full", quickHeight=106;
const targetFile=()=>join(app.getPath("userData"),"prompt-target.json");
function endVoice(){if(!voiceOpen)return;voiceOpen=false;micUntil=0;cancelVoice();win?.webContents.send(IPC.voiceClosed);}
let pet:ReturnType<typeof createPet>|undefined,bubble:ReturnType<typeof createTaskBubble>|undefined;
const task=new TaskFollow(), other=new OtherThreadFollow(), approvals=new ApprovalFollow();
function clearApproval(){bubble?.updateApproval(approvals.clear());}
function showApproval(candidate:ApprovalCandidate|null){const card=approvals.observe(candidate);if(card&&quotaVisible)pet?.dismissQuota();bubble?.updateApproval(card);refreshOffer();}
async function respondApproval(revision:number,decision:ApprovalDecision){
 if(quitting||sendingRequests||currentSettings().transport!=="rpc")throw Error("Запрос уже неактуален.");
 const a=getAdapter();if(!(a instanceof T3RpcAdapter))throw Error("Подтверждения доступны только через RPC.");
 const claim=approvals.claim(revision,decision);if(!claim)throw Error("Запрос уже неактуален.");
 const {candidate}=claim;
 if(candidate.threadId!==selected){approvals.finish(candidate);bubble?.updateApproval(null);throw Error("Выбран другой тред.");}
 bubble?.updateApproval(approvals.view());
 try{
  await a.respondApproval(candidate,decision,()=>!quitting&&selected===candidate.threadId&&currentSettings().transport==="rpc"&&getAdapter()===a&&approvals.current(revision,candidate));
  if(selected===candidate.threadId)bubble?.update({kind:"running",text:"Ответ передан T3"});
 }catch(e){if(selected===candidate.threadId)bubble?.update({kind:"waiting",text:"Проверь подтверждение в T3"},nativeThreadLink(lastApprovalLink,candidate.threadId));throw e;}
 finally{bubble?.updateApproval(approvals.finish(candidate));refreshOffer();schedule(0);}
}
let lastApprovalLink:string|undefined;
let switchReady=false,quotaVisible=false,otherBusy=false,otherDirty=false,otherTimer:ReturnType<typeof setTimeout>|undefined,sendingRequests=0,otherEpoch=0;
let eventMode:EventMode="unpaired",offerTimer:ReturnType<typeof setTimeout>|undefined,scanTimer:ReturnType<typeof setTimeout>|undefined;
function queueOther(){
 otherDirty=true;if(otherBusy||scanTimer||quitting)return;
 scanTimer=setTimeout(()=>{scanTimer=undefined;void scanOther();},250);scanTimer.unref();
}
function fallbackLater(){
 if(otherTimer)clearTimeout(otherTimer);otherTimer=undefined;
 if(eventMode==="live"||quitting)return;
 otherTimer=setTimeout(()=>{if(eventMode!=="live"&&!quitting){queueOther();fallbackLater();}},60000);otherTimer.unref();
}
let unwatch:(()=>void)|undefined,watchEpoch=0,watching:string|null=null,watchPending=false,threadEventTimer:ReturnType<typeof setTimeout>|undefined;
function watchSelected(){
 const a=getAdapter(),tid=selected;
 if(!(a instanceof T3RpcAdapter)||!tid){watchEpoch++;unwatch?.();unwatch=undefined;watching=null;watchPending=false;return;}
 if(watching===tid&&(unwatch||watchPending))return;
 const epoch=++watchEpoch;unwatch?.();unwatch=undefined;watching=tid;watchPending=true;
 const changed=()=>{if(epoch!==watchEpoch||threadEventTimer)return;threadEventTimer=setTimeout(()=>{threadEventTimer=undefined;if(epoch===watchEpoch)schedule(0);},350);threadEventTimer.unref();};
 const ended=()=>{if(epoch===watchEpoch){unwatch=undefined;watchPending=false;watching=null;schedule(3000);}};
 void a.watchThread(tid,changed,ended).then(off=>{if(epoch!==watchEpoch){off();return;}unwatch=off;watchPending=false;}).catch(ended);
}
const events=new ShellEvents(()=>getAdapter().openShellSocket(),()=>{queueOther();if(currentSettings().transport==="rpc"&&selected)schedule(0);},mode=>{
 eventMode=mode;fallbackLater();if(mode==="fallback"){other.clear();refreshOffer();}
});
function startEvents(){
 clearApproval();events.stop();watchEpoch++;unwatch?.();unwatch=undefined;watchPending=false;watching=null;if(hasEventPairing())events.start();else{eventMode="unpaired";fallbackLater();}
 watchSelected();
 queueOther();
}
const projectNames=new Map<string,string>();
function canOffer(){return !quitting&&!approvals.view()&&switchReady&&!voiceOpen&&!sendingRequests&&!quotaVisible&&!!pet?.visible()&&!!win&&!win.isDestroyed()&&!win.isVisible();}
function refreshOffer(){
 if(offerTimer)clearTimeout(offerTimer);offerTimer=undefined;
 const offer=other.current(selected,Date.now(),canOffer(),id=>projectNames.get(id)??"");bubble?.updateOffer(offer);
 if(offer){offerTimer=setTimeout(refreshOffer,Math.max(1,offer.expiresAt-Date.now()+1));offerTimer.unref();}
}
async function scanOther(){
 if(otherBusy||quitting||!otherDirty)return;
 otherDirty=false;otherBusy=true;const epoch=otherEpoch;
 try{
  const a=getAdapter();await a.connect();const rows=await a.activeThreads();
  if(epoch!==otherEpoch||quitting)return;
  other.observe(rows);
  if(!selected&&(state.connection==="offline"||state.connection==="auth"))status("connected");
  refreshOffer();
 }catch{if(epoch===otherEpoch){other.clear();refreshOffer();}}
 finally{otherBusy=false;if(otherDirty&&!quitting)queueOther();}
}
function respondOther(revision:number,accept:boolean){
 const target=other.decide(revision,accept,selected,Date.now(),canOffer());
 // A new offer is considered only on the next scan (never stack multiple prompts).
 bubble?.updateOffer(null);
 if(target)win?.webContents.send(IPC.switchThread,target);else refreshOffer();
}
let lastError=""; let showAfterAuth=false;
const object=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const str=(v:unknown,max:number)=>typeof v==="string"?v.slice(0,max):"";
const id=(v:unknown)=>{const s=str(v,256);if(!s||v!==s||/\s/.test(s))throw Error("Некорректный идентификатор.");return s;};
function normalizeTarget(raw:unknown):PromptTarget{
 const t=object(raw),existing=object(t.thread);
 const projectId=t.projectId?id(t.projectId):"";
 return {projectId,model:str(t.model,1100),reasoning:str(t.reasoning,160),thread:existing.id?{id:id(existing.id),title:str(existing.title,256)||"Тред",link:str(existing.link,4000)||undefined}:null};
}
function loadTarget():PromptTarget{
 try{return normalizeTarget(JSON.parse(readFileSync(targetFile(),"utf8")));}catch{return {projectId:"",model:"",thread:null};}
}
function valid(e:IpcMainInvokeEvent){
 if(!win||e.sender!==win.webContents||e.senderFrame?.url!==homeUrl)throw Error("Rejected IPC sender");
}
function handle(channel:string,fn:(...args:unknown[])=>unknown){
 ipcMain.handle(channel,(e,...args)=>{valid(e);return fn(...args);});
}
function clean(e:unknown){
 const msg=e instanceof Error?e.message:"Ошибка MCP.";
 return msg.replace(/https?:\/\/[^\s]+/g,"[адрес]").replace(/Bearer\s+\S+/gi,"Bearer [скрыто]").slice(0,400);
}
function status(v:Connection){if(state.connection!==v){state.connection=v;pet?.paint(v);sync();}}
let choosingAvatar=false;
function popupAvatars(){endVoice();show();win?.webContents.send(IPC.avatarOpen);}
function popupSettings(){show();win?.webContents.send(IPC.settings);}
function sync(){
 if(win&&!win.isDestroyed())win.webContents.send(IPC.changed,{...state});
 if(!tray)return;
 tray.setToolTip("T3 Companion · "+labels[state.connection]+(state.shortcutReady?"":" · хоткей недоступен"));
 tray.setContextMenu(Menu.buildFromTemplate([
  {label:labels[state.connection],enabled:false},{type:"separator"},
  {label:"Открыть / скрыть",click:toggle},{label:"Закрепить поверх окон",type:"checkbox",checked:state.pinned,click:pin},
  {label:"Переподключиться к T3",click:()=>void connect(false).catch(()=>popupSettings())},
  {label:"Показывать ассистента",type:"checkbox",checked:pet?.visible()??true,click:()=>pet?.show(!pet.visible())},{label:"Библиотека аватаров",click:popupAvatars},{label:"Настройки",click:popupSettings},{type:"separator"},{label:"Выход",click:()=>app.quit()}
 ]));
}
function pin(){state.pinned=!state.pinned;sync();return {...state};}
let fullAnchor:Electron.Rectangle|undefined,fullExpected:Electron.Rectangle|undefined;
function showMode(next:PanelMode,nearPet=false){
 if(!win)return;
 if(animation){clearInterval(animation);animation=undefined;}
 const switched=mode!==next,wasAnchored=!!fullAnchor;
 mode=next;fullAnchor=undefined;fullExpected=undefined;
 if(next==="quick"){
  const p=screen.getCursorScreenPoint(),anchor=pet?.bounds()??{...p,width:0,height:0};
  const area=screen.getDisplayMatching(anchor.width?anchor:{...p,width:1,height:1}).workArea;
  win.setBounds(quickBounds(anchor,area,quickHeight));
 }else if(nearPet&&pet?.bounds()){
  fullAnchor=pet.bounds();if(fullAnchor){fullExpected=fullPetBounds(fullAnchor,screen.getDisplayMatching(fullAnchor).workArea,requestedHeight);win.setBounds(fullExpected);}
 }else if(switched||!win.isVisible()||wasAnchored){
  const a=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width=Math.min(680,Math.max(360,a.width-24)),height=Math.min(requestedHeight,a.height-20);
  win.setBounds({x:Math.round(a.x+(a.width-width)/2),y:Math.min(a.y+Math.round(a.height*.18),a.y+a.height-height-8),width,height});
 }
 win.webContents.send(IPC.modeChanged,mode);
 win.show();refreshOffer();win.focus();win.webContents.send(IPC.focus);pet?.react("hello",620);schedule(0);
}
function show(){showMode("full");}
function showFromPet(){showMode("full",true);}
function showQuick(){if(win?.isVisible()&&mode==="quick"&&win.isFocused())win.hide();else showMode("quick");}
function toggle(){if(mode==="full"&&win?.isVisible()&&win.isFocused())win.hide();else show();}
function resize(height:number,expected:PanelMode){
 if(expected==="quick")quickHeight=height;else requestedHeight=height;
 if(!win?.isVisible()||expected!==mode)return;
 if(animation)clearInterval(animation);
 const w=win,bounds=w.getBounds(),area=screen.getDisplayMatching(bounds).workArea;
 if(expected==="quick"){
  const anchor=pet?.bounds();if(anchor)w.setBounds(quickBounds(anchor,screen.getDisplayMatching(anchor).workArea,height));
  return;
 }
 if(fullAnchor&&fullExpected){
  // Respect an explicitly dragged window; otherwise keep the same pet-side anchor as it expands.
  if(Math.abs(bounds.x-fullExpected.x)<=4&&Math.abs(bounds.y-fullExpected.y)<=4){
   const target=fullPetBounds(fullAnchor,screen.getDisplayMatching(fullAnchor).workArea,height);
   if(target.height<=bounds.height){w.setBounds(target);fullExpected=target;return;}
   const start=Date.now();animation=setInterval(()=>{if(w.isDestroyed()){clearInterval(animation);animation=undefined;return;}const t=Math.min(1,(Date.now()-start)/140),ease=1-(1-t)**3;const frame=fullPetBounds(fullAnchor!,screen.getDisplayMatching(fullAnchor!).workArea,Math.round(bounds.height+(target.height-bounds.height)*ease));w.setBounds(frame);fullExpected=frame;if(t===1){clearInterval(animation);animation=undefined;}},15);return;
  }
  fullAnchor=undefined;fullExpected=undefined;
 }
 const goal=Math.max(100,Math.min(height,area.y+area.height-bounds.y-8));
 if(goal<=bounds.height){
  if(goal!==bounds.height)w.setBounds({...bounds,height:goal});
  return;
 }
 const start=Date.now();
 animation=setInterval(()=>{if(w.isDestroyed()){clearInterval(animation);return;}const t=Math.min(1,(Date.now()-start)/140);w.setSize(bounds.width,Math.round(bounds.height+(goal-bounds.height)*(1-(1-t)**3)));if(t===1)clearInterval(animation);},15);
}
function hotkey(value:string){
 const previous=state.accelerator;
 if(state.shortcutReady&&previous===value)return true;
 let ok=false;try{ok=globalShortcut.register(value,toggle);}catch{}
 if(!ok)return false;
 if(state.shortcutReady&&previous!==value)globalShortcut.unregister(previous);
 state.accelerator=value;state.shortcutReady=true;sync();return true;
}
async function connect(interactive:boolean){
 if(refreshing)return refreshing;
 const work=(async()=>{try{
  if(interactive){showAfterAuth=true;await browserAuthorize();if(showAfterAuth)show();}
  await getAdapter().connect();lastError="";if(state.connection!=="working"&&state.connection!=="waiting")status("connected");
  delay=currentSettings().pollMs;schedule(0);return {features:getAdapter().features()};
 }catch(e){lastError=clean(e);status(e instanceof McpNeedsAuth?"auth":"offline");throw Error(lastError);}finally{showAfterAuth=false;}})();
 refreshing=work;try{return await work;}finally{refreshing=undefined;}
}
function schedule(ms:number){if(timer)clearTimeout(timer);timer=setTimeout(()=>void poll(),ms);timer.unref();}
async function poll(){
 if(busy){schedule(350);return;}
 if(refreshing){schedule(2000);return;}
 if(!selected&&!win?.isVisible()){if(state.connection==="offline")schedule(Math.max(delay,3000));return;}
 if(!win?.isVisible()&&!pet?.visible()&&state.connection==="connected")return;
 busy=true;const epoch=pollEpoch, tid=selected;
 try{
  const a=getAdapter();await a.connect();
  if(epoch!==pollEpoch)return;
  delay=currentSettings().pollMs;lastError="";
  if(!tid){status("connected");schedule(currentSettings().transport==="rpc"?60000:7000);return;}
  watchSelected();
  const data=await a.threadRead(tid);
  if(epoch!==pollEpoch)return;
  const thread=object(data.thread);
  const rawStatus=str(thread.status,80).toLowerCase();
  const waiting=Number(thread.pendingRequestCount)>0||/waiting|approval|input_required/.test(rawStatus);
  const running=!!thread.activeRunId||/running|starting|preparing|queued|in.progress/.test(rawStatus);
  status(waiting?"waiting":running?"working":"connected");
  if(waiting){
   const key=tid+":"+String(thread.activeRunId??"")+":"+String(thread.pendingQuestionRequestIds??thread.pendingRequestCount??"");
   if(key!==waitKey&&!win?.isVisible()&&Notification.isSupported()){
    const notification=new Notification({title:"T3 Companion",body:"Агент ждёт ответа или подтверждения. Открой тред в T3 Code."});
    notification.on("click",show);notification.show();
   }
   waitKey=key;
  }else waitKey="";
  win?.webContents.send(IPC.thread,{id:tid,data});
  const activity=running&&!waiting&&pet?.visible()?await a.threadActivity(tid).catch(()=>undefined):undefined;
  if(epoch!==pollEpoch)return;
  task.present(data,activity,Date.now());
  const feedback=task.current(Date.now());
  const destination=waiting?nativeThreadLink(thread.link,tid):undefined;
  const candidate=waiting&&a instanceof T3RpcAdapter&&Array.isArray(data.approvals)?data.approvals.find((v:ApprovalCandidate)=>v.threadId===tid) as ApprovalCandidate|undefined:undefined;
  lastApprovalLink=typeof thread.link==="string"?thread.link:undefined;
  bubble?.update(candidate?feedback??{kind:"waiting",text:"Ждёт подтверждения"}:feedback,destination);
  showApproval(candidate??null);
  if(currentSettings().transport==="rpc"){schedule(60000);}else if(running||waiting||win?.isVisible()||pet?.visible())schedule(running||waiting?delay:feedback?Math.min(delay,1500):Math.max(7000,delay));
 }catch(e){
  lastError=clean(e);clearApproval();bubble?.update(task.unavailable());
  if(e instanceof McpNeedsAuth)status("auth");else{status("offline");delay=Math.min(30000,Math.max(1500,delay*2));schedule(delay);}
 }finally{busy=false;if(epoch!==pollEpoch)schedule(0);}
}
function checkedReplyUrl(candidate:unknown){
 const base=localEndpoint(currentSettings().url);const raw=str(candidate,4000);
 if(!raw)return new URL("/",base).href;
 const u=new URL(raw,base),hosts=new Set(["localhost","127.0.0.1","[::1]"]);
 if(!hosts.has(u.hostname)||u.protocol!==base.protocol||u.port!==base.port||u.username||u.password)throw Error("Отклонён адрес вне локального T3 Code.");
 return u.href;
}
function wire(){
 handle(IPC.state,()=>({...state}));handle(IPC.pin,pin);
 handle(IPC.hide,expected=>{if(expected!==undefined&&expected!==mode)return;if(mode==="quick"||!state.pinned)win?.hide();});
 handle(IPC.mode,()=>mode);
 handle(IPC.target,loadTarget);
 handle(IPC.saveTarget,raw=>{mkdirSync(app.getPath("userData"),{recursive:true});const name=targetFile();writeFileSync(name+".tmp",JSON.stringify(normalizeTarget(raw)),{mode:0o600});renameSync(name+".tmp",name);});
 handle(IPC.avatarAnimation,avatarAnimation);
 handle(IPC.height,(v,m)=>{if(typeof v==="number"&&Number.isFinite(v)&&(m==="full"||m==="quick"))resize(Math.round(Math.max(82,Math.min(m==="quick"?240:560,v))),m);});
 handle(IPC.get,currentSettings);handle(IPC.eventMode,()=>eventMode);handle(IPC.pairEvents,async code=>{if(sendingRequests)throw Error("Дождись завершения отправки.");const ok=await pairEvents(code);pollEpoch++;otherEpoch++;other.clear();status("offline");startEvents();schedule(0);return ok;});
 handle(IPC.save,async(raw,token)=>{
  const v=object(raw);const prev=currentSettings();
  const url=localEndpoint(str(v.url,400)).href;
  const accelerator=str(v.accelerator,60).trim();if(!/^(?:(?:Alt|Option|Control|Ctrl|Command|Cmd|CommandOrControl|CmdOrCtrl|Shift|Super|Meta)\+)+(?:[A-Z0-9]|Space|F(?:[1-9]|1[0-9]|2[0-4]))$/i.test(accelerator))throw Error("Например: Alt+Space или Ctrl+Alt+K.");
  const pollMs=Number(v.pollMs);if(!Number.isInteger(pollMs)||pollMs<750||pollMs>30000)throw Error("Опрос: от 750 до 30 000 мс.");
  if(token!==undefined&&token!==null&&(typeof token!=="string"||token.length>4096||/\s/.test(token)))throw Error("Некорректный Bearer-токен.");
  const autostart=v.autostart===true;
  if(autostart!==prev.autostart&&(!app.isPackaged||process.platform==="linux"))throw Error("Автозапуск из приложения доступен в готовой сборке Windows/macOS.");
  if(!hotkey(accelerator))throw Error("Не удалось зарегистрировать хоткей. Возможно, он занят.");
  const transport=v.transport==="rpc"||v.transport==="mcp"?v.transport:prev.transport;
  if(sendingRequests)throw Error("Дождись завершения отправки перед переключением подключения.");
  const next:Settings={url,accelerator,pollMs,autostart,transport};
  try{
   const saved=await saveSettings(next,token as string|null|undefined);
   if(autostart!==prev.autostart)app.setLoginItemSettings({openAtLogin:autostart,args:["--hidden"],path:process.execPath});
   delay=pollMs;pollEpoch++;otherEpoch++;other.clear();refreshOffer();if(url!==prev.url||token!==undefined||transport!==prev.transport){status("offline");startEvents();}schedule(0);return saved;
  }catch(e){hotkey(prev.accelerator);throw e;}
 });
 handle(IPC.connect,a=>connect(a===true));handle(IPC.projects,async()=>{const result=await getAdapter().projectList();if(Array.isArray(result.projects)){projectNames.clear();for(const raw of result.projects){const p=object(raw),id=str(p.id,256),title=str(p.title,160);if(id&&title)projectNames.set(id,title);}}return result;});
 handle(IPC.threads,q=>{const s=str(q,250).trim();return s?getAdapter().threadSearch(s):getAdapter().threadList();});
 handle(IPC.models,()=>getAdapter().modelList());
 handle(IPC.switchReady,v=>{switchReady=v===true;refreshOffer();});
 handle(IPC.select,v=>{const target=v===null?null:id(v);if(target!==selected){selected=target;clearApproval();task.select(selected);bubble?.update(null);pollEpoch++;waitKey="";watchSelected();}pet?.reviewing(Boolean(selected&&win?.isVisible()));refreshOffer();schedule(0);});
 handle(IPC.read,v=>getAdapter().threadRead(id(v)));
 handle(IPC.send,async raw=>{
  const x=object(raw),message=str(x.message,120000).trim(),images=checkedImages(x.images);
  if((!message&&!images.length)||typeof x.message!=="string"||x.message.length>120000)throw Error("Введи промпт до 120 000 символов или прикрепи картинку.");
  const requestId=images.length?str(x.imageRequestId,36):undefined;
  if(images.length&&(!requestId||requestId!==x.imageRequestId||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)))throw Error("Некорректный идентификатор отправки.");
  const m=object(x.model);
  const pairs=Object.entries(object(m.options));
  if(pairs.length>32||pairs.some(([k,v])=>!/^[a-z][a-z0-9_.-]{0,95}$/i.test(k)||["constructor","prototype","__proto__"].includes(k)||(typeof v!=="boolean"&&(typeof v!=="string"||v.length>512))))throw Error("Некорректные параметры модели.");
  const model:ModelSelection|undefined=m.instanceId&&m.model?{instanceId:id(m.instanceId),model:id(m.model),...(pairs.length?{options:Object.fromEntries(pairs) as Record<string,string|boolean>}:{})}:undefined;
  sendingRequests++;refreshOffer();
  try{
  const a=getAdapter();const result=x.id?await a.sendThread(id(x.id),message,images,requestId):await a.launchThread(message,x.projectId?id(x.projectId):undefined,model,images,requestId);
  selected=id(result.threadId??x.id);clearApproval();pollEpoch++;watchSelected();task.sent(selected,str(result.runId,256));bubble?.update(task.current(Date.now()));status("working");schedule(0);return result;
  }finally{sendingRequests--;refreshOffer();}
 });
 handle(IPC.open,u=>shell.openExternal(nativeThreadLink(u,selected??undefined)??checkedReplyUrl(u)));
 handle(IPC.copy,t=>clipboard.writeText(str(t,120000)));
 handle(IPC.avatars,listAvatars);
 handle(IPC.avatarPick,value=>{const result=selectAvatar(value);pet?.refreshAvatar();return result;});
 handle(IPC.avatarImport,async()=>{if(choosingAvatar||!win)return listAvatars();endVoice();choosingAvatar=true;try{const picked=await dialog.showOpenDialog(win,{title:"Добавить набор анимаций",properties:["openFile","dontAddToRecent"],filters:[{name:"PNG спрайт-лист",extensions:["png"]}]});if(picked.canceled||!picked.filePaths[0])return listAvatars();const result=importAvatar(picked.filePaths[0]);pet?.refreshAvatar();return result;}finally{choosingAvatar=false;show();}});
 handle(IPC.voiceReady,voiceAvailable);
 handle(IPC.voiceArm,()=>{if(!win?.isVisible()||!win.isFocused()||!voiceAvailable())throw Error("Голос доступен только в открытой панели Windows с локальной моделью.");cancelVoice();voiceOpen=true;micUntil=Date.now()+32000;pet?.react("review",1800);});
 handle(IPC.voiceEnd,endVoice);
 handle(IPC.voiceTranscribe,(wav,lang)=>{if(!voiceOpen||!win?.isVisible()||Date.now()>micUntil)throw Error("Реплика уже закрыта.");micUntil=0;return transcribe(wav,lang);});
 handle(IPC.voiceSay,(text,lang)=>{if(!voiceOpen||!win?.isVisible())throw Error("Звонок завершён.");pet?.react("hello",650);return speakLocal(text,lang);});
}
if(!app.requestSingleInstanceLock()){app.quit();}
else{
 app.on("second-instance",show);
 app.on("before-quit",()=>{quitting=true;endVoice();bubble?.close();events.stop();watchEpoch++;unwatch?.();if(threadEventTimer)clearTimeout(threadEventTimer);void getAdapter().disconnect();if(otherTimer)clearTimeout(otherTimer);if(scanTimer)clearTimeout(scanTimer);if(offerTimer)clearTimeout(offerTimer);globalShortcut.unregisterAll();if(timer)clearTimeout(timer);});
 app.on("window-all-closed",()=>{if(quitting)app.quit();});
 void app.whenReady().then(async()=>{
  const s=currentSettings();state.accelerator=s.accelerator;delay=s.pollMs;
  win=new BrowserWindow({width:680,height:106,show:false,frame:false,resizable:false,alwaysOnTop:true,skipTaskbar:true,backgroundColor:"#18181d",roundedCorners:true,
   ...(process.platform==="win32"?{backgroundMaterial:"acrylic" as const}:{}),...(process.platform==="darwin"?{vibrancy:"under-window" as const}:{}),
   webPreferences:{preload:join(__dirname,"../preload/index.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}
  });
  if(process.platform==="darwin")win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}));win.webContents.on("will-navigate",e=>e.preventDefault());
  const allowedMic=(w:WebContents|null)=>Boolean(w===win?.webContents&&w?.getURL()===homeUrl&&win?.isVisible()&&voiceOpen&&Date.now()<micUntil);
  win.webContents.session.setPermissionCheckHandler((w,p,_origin,details)=>p==="media"&&details.mediaType!=="video"&&allowedMic(w));
  win.webContents.session.setPermissionRequestHandler((w,p,callback,details)=>{const types="mediaTypes" in details?details.mediaTypes:undefined;callback(p==="media"&&Array.isArray(types)&&types.length===1&&types[0]==="audio"&&allowedMic(w));});
  win.on("blur",()=>{if((mode==="quick"||!state.pinned)&&!choosingAvatar)win?.hide();});win.on("hide",()=>{pet?.reviewing(false);endVoice();refreshOffer();});win.on("show",()=>{pet?.reviewing(Boolean(selected));refreshOffer();});win.on("close",e=>{if(!quitting){e.preventDefault();win?.hide();}});
  wire();tray=new Tray(loadTrayIcon(app.getAppPath()));tray.on("click",toggle);hotkey(s.accelerator);
  bubble=createTaskBubble(()=>pet?.visible()?pet.bounds():undefined,url=>shell.openExternal(url),respondOther,respondApproval);
  await win.loadFile(home);pet=createPet(showQuick,showFromPet,()=>{sync();if(task.current(Date.now()))bubble?.refresh();else bubble?.update(null);refreshOffer();schedule(0);},createQuotaLookup(loadTarget,getAdapter,app.getPath("home")),visible=>{quotaVisible=visible;bubble?.suppress(visible);refreshOffer();},()=>!approvals.view());startEvents();pet.paint(state.connection);sync();if(!process.argv.includes("--hidden"))show();
  if(process.argv.includes("--companion-link"))void connect(true).catch(()=>{});else void connect(false).catch(()=>{});
 }).catch(()=>app.exit(1));
}