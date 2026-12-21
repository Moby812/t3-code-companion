import {BrowserWindow,screen} from "electron";
import {join} from "node:path";
import type {PetTask,ThreadSwitchOffer,PetApproval,ApprovalDecision} from "../shared/contracts";
import {ensureOverlayTopmost,showOverlayInactive} from "./overlay-topmost";

export function createTaskBubble(anchor:()=>Electron.Rectangle|undefined,openThread?:(url:string)=>Promise<void>,respond?:(revision:number,accept:boolean)=>void,respondApproval?:(revision:number,decision:ApprovalDecision)=>Promise<void>){
 let win:BrowserWindow|undefined,ready=false,loading=false,suppressed=false,closed=false;
 let data:PetTask|null=null,sent="",position="",target:string|undefined,revision=0,opening=false;
 let acceptingClicks=false,offer:ThreadSwitchOffer|null=null,sentOffer="",approval:PetApproval|null=null,sentApproval="";
 function align(){
  if(offer&&Date.now()>=offer.expiresAt){offer=null;show();return;}
  if(!win||win.isDestroyed()||!ready||(!data&&!offer&&!approval)||suppressed)return;
  const b=anchor();if(!b){win.hide();return;}
  const area=screen.getDisplayMatching(b).workArea;
  const width=Math.min(approval?370:offer?306:260,area.width),height=Math.min(area.height,approval?214:offer?(offer.project?108:90):41);
  const y=b.y-height-5>=area.y?b.y-height-5:Math.min(area.y+area.height-height,b.y+b.height+5);
  const bounds={x:Math.round(Math.max(area.x,Math.min(area.x+area.width-width,b.x+(b.width-width)/2))),y:Math.max(area.y,y),width,height};
  const key=JSON.stringify(bounds);
  if(position!==key){position=key;win.setBounds(bounds);}
  if(!win.isVisible())showOverlayInactive(win);
  else ensureOverlayTopmost(win);
 }
 function show(){
  if(closed)return;
  if(offer&&Date.now()>=offer.expiresAt)offer=null;
  if((!data&&!offer&&!approval)||suppressed||!anchor()){win?.hide();return;}
  if(!win&&!loading){
   loading=true;
   const w=new BrowserWindow({width:260,height:41,transparent:true,backgroundColor:"#00000000",
    frame:false,hasShadow:false,resizable:false,alwaysOnTop:process.platform!=="win32",skipTaskbar:true,focusable:false,show:false,
    webPreferences:{preload:join(__dirname,"../preload/pet.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
   win=w;w.setTitle("Статус задачи · T3 Companion");w.setIgnoreMouseEvents(true);acceptingClicks=false;sent="";sentOffer="";sentApproval="";
   w.webContents.ipc.handle("pet:task-open",async(e,value:unknown)=>{
    if(e.senderFrame!==w.webContents.mainFrame||(offer&&!approval)||!target||!openThread||opening||
     value!==revision||suppressed||closed||!w.isVisible()||!anchor())return;
    opening=true;
    try{await openThread(target);}finally{opening=false;}
   });
   w.webContents.ipc.handle("pet:offer-response",(e,value:unknown,accept:unknown)=>{
    if(e.senderFrame!==w.webContents.mainFrame||approval||!offer||!respond||value!==offer.revision||typeof accept!=="boolean"||
      Date.now()>=offer.expiresAt||suppressed||closed||!w.isVisible()||!anchor())return;
    const r=offer.revision;offer=null;show();respond(r,accept);
   });
   w.webContents.ipc.handle("pet:approval-response",async(e,value:unknown,decision:unknown)=>{
    if(e.senderFrame!==w.webContents.mainFrame||!approval||!respondApproval||approval.busy||value!==approval.revision||
     (decision!=="accept"&&decision!=="decline")||suppressed||closed||!w.isVisible()||!anchor())throw Error("Запрос уже неактуален.");
    await respondApproval(approval.revision,decision);
   });
   if(process.platform==="darwin")w.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
   w.webContents.setWindowOpenHandler(()=>({action:"deny"}));w.webContents.on("will-navigate",e=>e.preventDefault());
   void w.loadFile(join(__dirname,"../../dist/pet.html"),{query:{surface:"task"}}).then(()=>{
    if(closed||w.isDestroyed())return;loading=false;ready=true;show();
   }).catch(()=>{loading=false;ready=false;if(win===w)win=undefined;if(!w.isDestroyed())w.destroy();});
   return;
  }
  if(!ready||!win||win.isDestroyed())return;
  const clickable=!!approval||!!offer||!!target;
  const approvalPayload=approval?{...approval,...(target?{openRevision:revision}:{})}:null;
  const approvalKey=JSON.stringify(approvalPayload);
  if(sentApproval!==approvalKey){sentApproval=approvalKey;win.webContents.send("pet:approval",approvalPayload);}
  const offerKey=JSON.stringify(offer);
  if(sentOffer!==offerKey){sentOffer=offerKey;win.webContents.send("pet:offer",offer);}
  if(acceptingClicks!==clickable){acceptingClicks=clickable;win.setIgnoreMouseEvents(!clickable);}
  const payload=data?{...data,...(target?{openRevision:revision}:{})}:null;
  const key=JSON.stringify(payload);
  if(data&&sent!==key){sent=key;win.webContents.send("pet:task",payload);}
  align();
 }
 const timer=setInterval(align,200);timer.unref();
 return {
  update(next:PetTask|null,nextTarget?:string){
   const safe=next?.kind==="waiting"&&openThread?nextTarget:undefined;
   if(safe!==target){target=safe;revision++;}
   data=next;show();
  },
  updateOffer(next:ThreadSwitchOffer|null){offer=next;show();},
  updateApproval(next:PetApproval|null){approval=next;show();},
  refresh:show,
  suppress(flag:boolean){suppressed=flag;show();},
  close(){closed=true;clearInterval(timer);if(win&&!win.isDestroyed())win.destroy();}
 };
}
