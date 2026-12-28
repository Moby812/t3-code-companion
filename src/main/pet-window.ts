import {app,BrowserWindow,ipcMain,screen} from "electron";
import type {IpcMainEvent} from "electron";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {readFileSync,writeFileSync,mkdirSync,renameSync} from "node:fs";
import {direction,type Pose,type PetFrame} from "../shared/pet-animation";
import {currentAvatar} from "./avatar-library";
import {ensureOverlayTopmost,showOverlayInactive} from "./overlay-topmost";
import type {Connection,PetQuota} from "../shared/contracts";
const size={width:119,height:129};
type PetPrefs={show:boolean;x?:number;y?:number};
export function createPet(onQuick:()=>void,onPanel:()=>void,onVisibility:()=>void,lookupQuota:()=>Promise<PetQuota>,onQuotaVisibility:(visible:boolean)=>void=()=>{},allowQuota:()=>boolean=()=>true){
 const prefsPath=join(app.getPath("userData"),"avatar.json");
 let prefs:PetPrefs={show:true};try{const p=JSON.parse(readFileSync(prefsPath,"utf8")) as PetPrefs;prefs={show:p.show!==false,x:Number.isFinite(p.x)?p.x:undefined,y:Number.isFinite(p.y)?p.y:undefined};}catch{}
 const save=()=>{try{mkdirSync(app.getPath("userData"),{recursive:true});writeFileSync(prefsPath+".tmp",JSON.stringify(prefs),{mode:0o600});renameSync(prefsPath+".tmp",prefsPath);}catch{/* current session still works */}};
 const page=join(__dirname,"../../dist/pet.html");
 const w=new BrowserWindow({...size,transparent:true,backgroundColor:"#00000000",frame:false,hasShadow:false,
   movable:true,resizable:false,alwaysOnTop:process.platform!=="win32",skipTaskbar:true,focusable:false,show:false,
   webPreferences:{preload:join(__dirname,"../preload/pet.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 if(process.platform==="darwin")w.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
 w.webContents.setWindowOpenHandler(()=>({action:"deny"}));w.webContents.on("will-navigate",e=>e.preventDefault());
 let selectedAvatarId="",ready=false, closed=false, connection:Connection="offline", pose:Pose="idle", glance:number|null=null, gen=0,
  sent="", until=0, timed:Pose|null=null, mouseX=NaN,mouseY=NaN,changedAt=0, reviewing=false, wasConnected=false,saveLater:ReturnType<typeof setTimeout>|undefined;
 let hoverTimer:ReturnType<typeof setTimeout>|undefined,hoverGeneration=0,tip:BrowserWindow|undefined,tipReady:Promise<void>|undefined;
 function hideQuota(){
  hoverGeneration++;
  if(hoverTimer)clearTimeout(hoverTimer);hoverTimer=undefined;
  if(tip&&!tip.isDestroyed())tip.hide();
  onQuotaVisibility(false);
 }
 async function revealQuota(generation:number){
  const data=await lookupQuota().catch(()=>({title:"Лимиты T3 Code",rows:[],note:"Не удалось получить лимиты."} satisfies PetQuota));
  if(generation!==hoverGeneration||closed||!prefs.show||!w.isVisible()||!allowQuota())return;
  if(!tip||tip.isDestroyed()){
   tip=new BrowserWindow({width:258,height:80,transparent:true,backgroundColor:"#00000000",frame:false,hasShadow:false,
    resizable:false,alwaysOnTop:process.platform!=="win32",skipTaskbar:true,focusable:false,show:false,
    webPreferences:{preload:join(__dirname,"../preload/pet.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
   tip.setIgnoreMouseEvents(true);
   tip.webContents.setWindowOpenHandler(()=>({action:"deny"}));tip.webContents.on("will-navigate",e=>e.preventDefault());
   tipReady=tip.loadFile(page,{query:{surface:"limits"}});
  }
  await tipReady;
  if(generation!==hoverGeneration||closed||!tip||tip.isDestroyed()||!w.isVisible()||!allowQuota())return;
  const b=w.getBounds(),area=screen.getDisplayMatching(b).workArea,pt=screen.getCursorScreenPoint();
  if(pt.x<b.x||pt.y<b.y||pt.x>=b.x+b.width||pt.y>=b.y+b.height)return;
  const width=Math.min(290,area.width),height=data.rows.length>1?126:data.rows.length?79:70;
  const y=b.y-height-7>=area.y?b.y-height-7:Math.max(area.y,Math.min(area.y+area.height-height,b.y+b.height+7));
  tip.setBounds({x:Math.round(Math.max(area.x,Math.min(area.x+area.width-width,b.x+(b.width-width)/2))),y,width,height});
  tip.webContents.send("pet:quota",data);
  showOverlayInactive(tip);
  onQuotaVisibility(true);
 }
 const visible=()=>prefs.show;
 const center=screen.getCursorScreenPoint(), def=screen.getDisplayNearestPoint(center).workArea;
 function clamp(x:number,y:number){
  const area=screen.getDisplayNearestPoint({x:x+size.width/2,y:y+size.height/2}).workArea;
  return [Math.round(Math.min(area.x+area.width-size.width,Math.max(area.x,x))),Math.round(Math.min(area.y+area.height-size.height,Math.max(area.y,y)))] as const;
 }
 const [x,y]=clamp(prefs.x??def.x+def.width-size.width-24,prefs.y??def.y+def.height-size.height-30);
 w.setPosition(x,y);const send=()=>{
  if(!ready||closed||!prefs.show)return;
  const frame:PetFrame={pose,direction:glance,generation:gen};const key=JSON.stringify(frame);
  if(sent!==key){sent=key;w.webContents.send("pet:frame",frame);}
 };
 let nextOrderCheck=0;
 function tick(){
  if(!prefs.show||closed||!ready||!w.isVisible())return;
  const now=Date.now(),p=screen.getCursorScreenPoint(),b=w.getBounds();
  if(process.platform==="win32"&&now>=nextOrderCheck){
   nextOrderCheck=now+750;
   ensureOverlayTopmost(w);
   if(tip&&!tip.isDestroyed()&&tip.isVisible())ensureOverlayTopmost(tip);
  }
  if(p.x!==mouseX||p.y!==mouseY){changedAt=now;mouseX=p.x;mouseY=p.y;}
  const desired=timed&&now<until?timed:connection==="working"?"working":connection==="waiting"?"waiting":reviewing?"review":"idle";
  if(desired!==pose){pose=desired;gen++;}
  glance=pose==="idle"&&now-changedAt<1150?direction(p.x-b.x-b.width/2,p.y-b.y-b.height*.49):null;
  send();
 }
 function react(next:Pose,ms=850){timed=next;until=Date.now()+ms;gen++;tick();}
 function paint(v:Connection){
  const before=connection;connection=v;
  if(v==="connected"){wasConnected=true;if(before==="working")react("jump",(selectedAvatarId==="paperclip"||selectedAvatarId==="owl"||selectedAvatarId==="glados")?880:620);}
  if((v==="offline"||v==="auth")&&before!==v&&wasConnected)react("error",1200);
  tick();
 }
 function reveal(){
  showOverlayInactive(w);
  react("hello",620);
 }
 function show(flag:boolean){
  if(closed)return;prefs.show=flag;if(flag&&ready){reveal();}else {hideQuota();w.hide();}save();onVisibility();
 }
 function refreshAvatar(){if(ready&&!closed){const selected=currentAvatar();selectedAvatarId=selected.id;w.webContents.send("pet:avatar",selected);w.setTitle(selected.label+" · T3 Companion");react("hello",620);}}
 const good=(e:IpcMainEvent)=>e.sender===w.webContents&&e.senderFrame?.url===pathToFileURL(page).href&&!closed;
 const handlers={
  ready:(e:IpcMainEvent)=>{if(!good(e))return;ready=true;refreshAvatar();if(prefs.show){reveal();}},
  hover:(e:IpcMainEvent,entered:unknown)=>{if(!good(e))return;hideQuota();if(entered===true&&prefs.show&&allowQuota()){
   const generation=hoverGeneration;hoverTimer=setTimeout(()=>void revealQuota(generation).catch(()=>hideQuota()),390);hoverTimer.unref();
  }},
  click:(e:IpcMainEvent)=>{if(good(e)){hideQuota();onQuick();}},
  menu:(e:IpcMainEvent)=>{if(good(e)){hideQuota();onPanel();}},
  drag:(e:IpcMainEvent,dx:unknown,dy:unknown)=>{
    if(!good(e)||typeof dx!=="number"||typeof dy!=="number"||!Number.isFinite(dx)||!Number.isFinite(dy))return;
    if(Math.abs(dx)>2000||Math.abs(dy)>2000)return;
    hideQuota();const b=w.getBounds(),[x,y]=clamp(b.x+dx,b.y+dy);w.setPosition(x,y);prefs.x=x;prefs.y=y;
    if(Math.abs(dx)>1){const side=dx>0?"right":"left";if(timed!==side)gen++;timed=side;until=Date.now()+480;}
    if(saveLater)clearTimeout(saveLater);saveLater=setTimeout(save,300);saveLater.unref();
  }
 };
 ipcMain.on("pet:hover",handlers.hover);ipcMain.on("pet:ready",handlers.ready);ipcMain.on("pet:click",handlers.click);ipcMain.on("pet:menu",handlers.menu);ipcMain.on("pet:drag",handlers.drag);
 const ticker=setInterval(tick,58);ticker.unref();
 w.on("closed",()=>{closed=true;hideQuota();if(tip&&!tip.isDestroyed())tip.destroy();ipcMain.removeListener("pet:hover",handlers.hover);clearInterval(ticker);if(saveLater){clearTimeout(saveLater);save();}ipcMain.removeListener("pet:ready",handlers.ready);ipcMain.removeListener("pet:click",handlers.click);ipcMain.removeListener("pet:menu",handlers.menu);ipcMain.removeListener("pet:drag",handlers.drag);});
 void w.loadFile(page).catch(()=>{});
 return {bounds:()=>w.isDestroyed()?undefined:w.getBounds(),visible,show,paint,react,refreshAvatar,dismissQuota:hideQuota,reviewing:(flag:boolean)=>{reviewing=flag;tick();}};
}