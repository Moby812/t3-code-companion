// Hidden WebView2 regression fixture. Only synthetic strings, no T3 client or approvals.
(()=>{
 let approval,attempts=0;
 const noop=()=>()=>{};
 const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
 const within=r=>r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;
 function measure(){
  const card=document.querySelector(".approval-card"),detail=card.querySelector(".approval-detail"),buttons=[...card.querySelectorAll("button:not([hidden])")];
  const before=buttons.map(rect);detail.scrollTop=detail.scrollHeight;const after=buttons.map(rect);
  return {card:rect(card),detail:rect(detail),buttons:before,labels:buttons.map(b=>b.textContent),scrollable:detail.scrollHeight>detail.clientHeight,scrolled:detail.scrollTop>0,buttonsRemain:JSON.stringify(before)===JSON.stringify(after),ok:within(rect(card))&&before.every(within)&&after.every(within)&&before.length===3&&detail.clientHeight>0};
 }
 function run(){
  try{
   const base={revision:1,openRevision:2,threadTitle:"Синтетический тред с очень длинным названием ".repeat(5),label:"Выполнение команды",busy:false};
   approval({...base,detail:"PowerShell — синтетическая команда\n"+"Get-Content fixture.txt ".repeat(12)});const normal=measure();
   approval({...base,revision:2,detail:"Очень длинная синтетическая команда\n"+"fixture-path/".repeat(220)});const long=measure();
   document.querySelector(".approval-actions button").click();
   window.__TAURI__.core.invoke("platform_fixture_report",{report:{headless:true,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},normal,long,attempts,ok:normal.ok&&long.ok&&long.scrollable&&long.scrolled&&long.buttonsRemain&&attempts===0}});
  }catch(e){window.__TAURI__.core.invoke("platform_fixture_report",{report:{headless:true,ok:false,error:String(e)}});}
 }
 window.cherepok={onApproval:f=>{approval=f;return()=>{};},onOffer:noop,onTask:noop,ready:()=>setTimeout(run,100),openTask:async()=>{attempts++;},respondApproval:async()=>{attempts++;},respondOffer:async()=>{attempts++;}};
})();