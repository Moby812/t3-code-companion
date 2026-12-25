// Hidden WebView2 regression fixture. Only synthetic strings, no T3 client or approvals.
(()=>{
 let approval,offer,task,attempts=0;
 const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
 const within=r=>r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;
 function measureApproval(){
  const card=document.querySelector(".approval-card"),detail=card.querySelector(".approval-detail"),buttons=[...card.querySelectorAll("button:not([hidden])")];
  const before=buttons.map(rect);detail.scrollTop=detail.scrollHeight;const after=buttons.map(rect);
  return {card:rect(card),detail:rect(detail),buttons:before,labels:buttons.map(b=>b.textContent),scrollable:detail.scrollHeight>detail.clientHeight,scrolled:detail.scrollTop>0,buttonsRemain:JSON.stringify(before)===JSON.stringify(after),ok:within(rect(card))&&before.every(within)&&after.every(within)&&before.length===3&&detail.clientHeight>0};
 }
 function measureOffer(){
  const card=document.querySelector(".switch-card"),title=card.querySelector("div:not(.switch-actions)"),buttons=[...card.querySelectorAll(".switch-actions button")];
  const cr=rect(card),tr=rect(title),br=buttons.map(rect);
  const nonOverlapping=br.length===2&&br[0].right<=br[1].x+.5;
  return {card:cr,title:tr,ellipsized:title.scrollWidth>title.clientWidth,buttons:br,labels:buttons.map(b=>b.textContent),ok:within(cr)&&within(tr)&&br.every(within)&&nonOverlapping&&title.scrollWidth>title.clientWidth};
 }
 function measureTask(){
  const card=document.querySelector(".task-card"),span=card.querySelector("span"),arrow=card.querySelector("b");
  const cr=rect(card),sr=rect(span),ar=rect(arrow);
  return {card:cr,span:sr,arrow:ar,ellipsized:span.scrollWidth>span.clientWidth,ok:within(cr)&&within(sr)&&within(ar)&&!arrow.hidden&&span.scrollWidth>span.clientWidth};
 }
 function run(){
  try{
   const base={revision:1,openRevision:2,threadTitle:"Синтетический тред с очень длинным названием ".repeat(5),label:"Выполнение команды",busy:false};
   approval({...base,detail:"PowerShell — синтетическая команда\n"+"Get-Content fixture.txt ".repeat(12)});const normal=measureApproval();
   approval({...base,revision:2,threadTitle:"https://github.com/Moby812/t3-code-companion/pull/2/files#diff-"+"a".repeat(120),label:"Длинное сообщение об ошибке ".repeat(6),detail:"Очень длинная синтетическая команда\n"+"fixture-path/".repeat(220)});const long=measureApproval();
   document.querySelector(".approval-actions button").click();
   approval(null);
   offer({revision:3,waiting:false,title:"чем отличаются реализации? https://github.com/Moby812/t3-code-companion/pull/2/files#diff-"+"x".repeat(120),project:"very-long-project-name-without-spaces-".repeat(4),expiresAt:Date.now()+60000});
   const offerLong=measureOffer();
   offer(null);
   task({kind:"waiting",text:"Ждёт ответа или подтверждения — "+"https://github.com/Moby812/t3-code-companion/".repeat(4),openRevision:4});
   const taskLong=measureTask();
   window.__TAURI__.core.invoke("platform_fixture_report",{report:{headless:true,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},normal,long,offerLong,taskLong,attempts,ok:normal.ok&&long.ok&&long.scrollable&&long.scrolled&&long.buttonsRemain&&offerLong.ok&&taskLong.ok&&attempts===0}});
  }catch(e){window.__TAURI__.core.invoke("platform_fixture_report",{report:{headless:true,ok:false,error:String(e)}});}
 }
 window.cherepok={onApproval:f=>{approval=f;return()=>{};},onOffer:f=>{offer=f;return()=>{};},onTask:f=>{task=f;return()=>{};},ready:()=>setTimeout(run,100),openTask:async()=>{attempts++;},respondApproval:async()=>{attempts++;},respondOffer:async()=>{attempts++;}};
})();