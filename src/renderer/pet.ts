import {ATLAS,cell,nextFrameDelay,type PetFrame} from "../shared/pet-animation";
import {avatarSources} from "./avatar-sources";
import type {AvatarImage} from "../shared/avatar-library";
import type {PetQuota,PetTask,ThreadSwitchOffer,PetApproval,ApprovalDecision} from "../shared/contracts";
import {quotaCountdown} from "../shared/quota-countdown";
import {taskElapsed} from "../shared/task-elapsed";
import "./pet.css";
declare global{interface Window{cherepok:{ready():void;hover(entered:boolean):void;openTask(revision:number):Promise<void>;respondOffer(revision:number,accept:boolean):Promise<void>;respondApproval(revision:number,decision:ApprovalDecision):Promise<void>;onApproval(fn:(m:(PetApproval&{openRevision?:number})|null)=>void):()=>void;onOffer(fn:(m:ThreadSwitchOffer|null)=>void):()=>void;onQuota(fn:(m:PetQuota)=>void):()=>void;onTask(fn:(m:PetTask)=>void):()=>void;drag(x:number,y:number):void;click():void;menu():void;onFrame(fn:(m:PetFrame)=>void):()=>void;onAvatar(fn:(m:AvatarImage)=>void):()=>void}}}
// A hidden native window can still have a visible document in WebView2.
// The next native snapshot resumes rendering with the current time.
function renderClock(paint:()=>number|undefined){
 let timer:number|undefined, suspended=false;
 const cancel=()=>{
  if(timer!==undefined)window.clearTimeout(timer);
  timer=undefined;
 };
 const redraw=()=>{
  cancel();
  if(document.hidden||suspended)return;
  const delay=paint();
  if(delay!==undefined)timer=window.setTimeout(redraw,Math.max(1,delay));
 };
 const suspend=()=>{suspended=true;cancel();};
 document.addEventListener("visibilitychange",redraw);
 window.addEventListener("companion-suspend",suspend);
 window.addEventListener("unload",()=>{
  suspend();
  document.removeEventListener("visibilitychange",redraw);
  window.removeEventListener("companion-suspend",suspend);
 },{once:true});
 return {redraw,refresh:()=>{suspended=false;redraw();}};
}

const surface = new URLSearchParams(location.search).get("surface")??((location.pathname.endsWith("/task.html")||location.pathname.endsWith("/approval-fixture.html"))?"task":(location.pathname.endsWith("/limits.html")||location.pathname.endsWith("/limits-fixture.html"))?"limits":null);
if(surface==="task"){
 const card=document.createElement("button");card.type="button";card.className="task-card";
 const dot=document.createElement("i");dot.setAttribute("aria-hidden","true");const line=document.createElement("span");
 const arrow=document.createElement("b");arrow.textContent="↗";arrow.setAttribute("aria-hidden","true");arrow.hidden=true;
 card.append(dot,line,arrow);
 const offer=document.createElement("section");offer.className="switch-card";offer.hidden=true;
 const headline=document.createElement("strong"),name=document.createElement("div"),project=document.createElement("small");
 const buttons=document.createElement("div");buttons.className="switch-actions";
 const yes=document.createElement("button"),no=document.createElement("button");
 yes.type=no.type="button";yes.textContent="Переключить";no.textContent="Оставить текущий";
 buttons.append(yes,no);offer.append(headline,name,project,buttons);
 const approval=document.createElement("section");approval.className="approval-card";approval.hidden=true;
 const aprTitle=document.createElement("strong"),aprThread=document.createElement("small"),aprDetail=document.createElement("div"),aprActions=document.createElement("div"),aprYes=document.createElement("button"),aprNo=document.createElement("button"),aprOpen=document.createElement("button");
 aprTitle.textContent="Запрос разрешения";aprDetail.className="approval-detail";aprDetail.tabIndex=0;aprActions.className="switch-actions approval-actions";
 aprYes.type=aprNo.type=aprOpen.type="button";aprYes.textContent="Разрешить один раз";aprNo.textContent="Отклонить";aprOpen.textContent="В T3 ↗";aprOpen.className="approval-open";
 aprActions.append(aprYes,aprNo,aprOpen);approval.append(aprTitle,aprThread,aprDetail,aprActions);document.body.replaceChildren(card,offer,approval);
 let activeApproval:(PetApproval&{openRevision?:number})|null=null,activeOffer:ThreadSwitchOffer|null=null;
 const visibility=()=>{
  approval.hidden=!activeApproval;offer.hidden=!!activeApproval||!activeOffer;
  const hidden=!!activeApproval||!!activeOffer;
  if(card.hidden!==hidden){card.hidden=hidden;clock.redraw();}
 };
 const decide=(decision:ApprovalDecision,e:MouseEvent)=>{if(!e.isTrusted||!activeApproval||activeApproval.busy)return;const rev=activeApproval.revision;aprYes.disabled=aprNo.disabled=true;void window.cherepok.respondApproval(rev,decision).catch(()=>{if(activeApproval?.revision===rev){aprTitle.textContent="Проверь запрос в T3";}});};
 aprYes.onclick=e=>decide("accept",e);aprNo.onclick=e=>decide("decline",e);
 aprOpen.onclick=()=>{const rev=activeApproval?.openRevision;if(typeof rev==="number")void window.cherepok.openTask(rev).catch(()=>{});};
 const stopApproval=window.cherepok.onApproval(value=>{activeApproval=value;visibility();if(!value)return;aprTitle.textContent=value.busy?"Отправляю ответ…":value.error??value.label;aprTitle.title=value.error??value.label;aprThread.textContent=value.threadTitle;aprThread.title=value.threadTitle;if(aprDetail.textContent!==value.detail){aprDetail.textContent=value.detail;aprDetail.scrollTop=0;}aprYes.disabled=aprNo.disabled=value.busy;aprOpen.hidden=typeof value.openRevision!=="number";});
 const respond=(accept:boolean)=>{if(!activeOffer||Date.now()>=activeOffer.expiresAt)return;const r=activeOffer.revision;yes.disabled=no.disabled=true;void window.cherepok.respondOffer(r,accept).catch(()=>{});};
 yes.onclick=()=>respond(true);no.onclick=()=>respond(false);
 const stopOffer=window.cherepok.onOffer(value=>{activeOffer=value;visibility();if(!value)return;headline.textContent=value.waiting?"Другой тред ждёт ответа":"В другом треде идёт работа";name.textContent=value.title;name.title=value.title;project.textContent=value.project;project.hidden=!value.project;yes.disabled=no.disabled=false;});
 let openRevision:number|undefined;
 card.disabled=true;
 card.addEventListener("click",()=>{
  const revision=openRevision;if(revision===undefined)return;
  void window.cherepok.openTask(revision).catch(()=>{
   if(openRevision===revision)line.textContent="Не удалось открыть T3 Code";
  });
 });
 let running:{since:number;text:string}|undefined;
 const clock=renderClock(()=>{
  if(card.hidden||!running)return;
  const now=Date.now();
  const text=running.text+" · "+taskElapsed(running.since,now);
  if(line.textContent!==text)line.textContent=text;
  return 1000-Math.max(0,now-running.since)%1000;
 });
 const stop=window.cherepok.onTask(task=>{
  if(card.dataset.kind!==task.kind)card.dataset.kind=task.kind;
  openRevision=task.openRevision;const clickable=typeof openRevision==="number";
  card.disabled=!clickable;arrow.hidden=!clickable;
  card.title=clickable?"Открыть этот тред в T3 Code":"";
  card.setAttribute("role",clickable?"button":"status");
  const since=task.elapsedSince;
  running=task.kind==="running"&&typeof since==="number"&&Number.isFinite(since)?{since,text:task.text}:undefined;
  if(!running&&line.textContent!==task.text)line.textContent=task.text;
  clock.refresh();
 });
 window.addEventListener("unload",()=>{stop();stopOffer();stopApproval();},{once:true});
 window.cherepok.ready();
}else if(surface==="limits"){
 const card=document.createElement("section");card.className="quota-card";card.setAttribute("role","status");document.body.replaceChildren(card);
 let ticks:((now:number)=>boolean)[]=[];
 const clock=renderClock(()=>{
  const now=Date.now();
  ticks=ticks.filter(tick=>tick(now));
  return ticks.length?1000:undefined;
 });
 const stop=window.cherepok.onQuota(q=>{
  ticks=[];
  const heading=document.createElement("strong");heading.textContent=q.title;card.replaceChildren(heading);
  const known:Record<string,string>={session:"Сессия",weekly:"Неделя",daily:"День",monthly:"Месяц"};
  for(const row of q.rows){
   const line=document.createElement("div");line.className="quota-row";
   const amount=document.createElement("b"),reset=document.createElement("span");
   const label=row.label==="session"&&row.minutes&&row.minutes%60===0?row.minutes/60+" ч":known[row.label]??row.label;
   const head=document.createElement("div");head.className="quota-row-head";head.append(amount,reset);
   const track=document.createElement("div");track.className="quota-track";
   const bar=document.createElement("progress");bar.className="quota-progress";bar.max=100;bar.value=row.left;bar.setAttribute("aria-label",label+" — остаток квоты");
   const marker=document.createElement("i");marker.className="quota-time-marker";marker.setAttribute("aria-hidden","true");track.append(bar,marker);
   ticks.push(now=>{
    const t=quotaCountdown(row.resetAt,row.minutes,now);
    const text=label+": "+(t.expired?"—":row.left+"% осталось");
    if(amount.textContent!==text)amount.textContent=text;
    if(reset.textContent!==t.label)reset.textContent=t.label;
    bar.hidden=t.expired;marker.hidden=t.timeLeftPercent===null||t.expired;
    if(!marker.hidden&&t.timeLeftPercent!==null){
     const left=Math.max(0.5,Math.min(99.5,t.timeLeftPercent)).toFixed(1)+"%";
     if(marker.style.left!==left)marker.style.left=left;
    }
    return !t.expired&&row.resetAt!==null&&Number.isFinite(Date.parse(row.resetAt));
   });
   line.append(head,track);card.append(line);
  }
  if(q.note){const note=document.createElement("small");note.textContent=q.note;card.append(note);}
  clock.refresh();
 });
 window.addEventListener("unload",stop,{once:true});
 window.cherepok.ready();
}else{
const canvas=document.querySelector("canvas")!;
canvas.addEventListener("pointerenter",()=>window.cherepok.hover(true));
canvas.addEventListener("pointerleave",()=>window.cherepok.hover(false));
const ctx=canvas.getContext("2d",{alpha:true})!;
let atlas=new Image(), rows:9|11=11, pending=0, avatarId=""; // The main process supplies the selected preset before the first frame.
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
let state:PetFrame={pose:"idle",direction:null,generation:0}, start=performance.now(), prev="";
const clock=renderClock(()=>{
 if(atlas.complete&&atlas.naturalWidth===ATLAS.width&&atlas.naturalHeight===rows*ATLAS.cellH){
  const effective=rows===9?{...state,direction:null}:state;
  const elapsed=performance.now()-start;
  const pos=cell(effective,elapsed,reduced.matches,avatarId), row=pos.row,col=rows===9&&reduced.matches?0:pos.col,next=row+":"+col;
  if(prev!==next){prev=next;ctx.clearRect(0,0,ATLAS.cellW,ATLAS.cellH);ctx.drawImage(atlas,col*ATLAS.cellW,row*ATLAS.cellH,ATLAS.cellW,ATLAS.cellH,0,0,ATLAS.cellW,ATLAS.cellH);}
  return nextFrameDelay(effective,elapsed,reduced.matches,avatarId);
 }
});
reduced.addEventListener("change",clock.redraw);
const off=window.cherepok.onFrame(m=>{
 if(m.generation!==state.generation)start=performance.now();
 state=m;
 clock.refresh();
});
const stopAvatar=window.cherepok.onAvatar(item=>{
 const src=item.image||avatarSources[item.id];
 if(!src)return;
 const serial=++pending;
 const img=new Image();
 img.onload=()=>{
  if(serial!==pending)return;
  atlas=img;rows=item.rows;avatarId=item.id;
  canvas.setAttribute("aria-label","Анимированный аватар: "+item.label);
  prev="";
  clock.redraw();
 };
 img.src=src;
});
let down:{id:number;x:number;y:number;lastX:number;lastY:number;drag:boolean}|undefined;
canvas.addEventListener("pointerdown",e=>{window.cherepok.hover(false);if(e.button!==0)return;down={id:e.pointerId,x:e.screenX,y:e.screenY,lastX:e.screenX,lastY:e.screenY,drag:false};canvas.setPointerCapture(e.pointerId);e.preventDefault();});
canvas.addEventListener("pointermove",e=>{
 if(!down||down.id!==e.pointerId)return;
 if(Math.hypot(e.screenX-down.x,e.screenY-down.y)>6)down.drag=true;
 if(down.drag){const dx=e.screenX-down.lastX,dy=e.screenY-down.lastY;down.lastX=e.screenX;down.lastY=e.screenY;if(dx||dy)window.cherepok.drag(dx,dy);}
});
canvas.addEventListener("pointerup",e=>{if(!down||down.id!==e.pointerId)return;const drag=down.drag;down=undefined;if(!drag)window.cherepok.click();});
canvas.addEventListener("pointercancel",()=>{down=undefined;});
canvas.addEventListener("contextmenu",e=>{e.preventDefault();window.cherepok.menu();});
window.addEventListener("unload",()=>{off();stopAvatar();reduced.removeEventListener("change",clock.redraw);},{once:true});
window.cherepok.ready();
}
