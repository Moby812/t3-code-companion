// Hidden WebView2 regression fixture for the quota card. Synthetic strings only.
(()=>{
 let quota;
 const noop=()=>()=>{};
 const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
 const within=r=>r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;
 function measure(){
  const card=document.querySelector(".quota-card"),heading=card.querySelector("strong");
  const rows=[...card.querySelectorAll(".quota-row")];
  const resets=[...card.querySelectorAll(".quota-row span")];
  const note=card.querySelector("small");
  const cr=rect(card),hr=rect(heading),rr=rows.map(rect),sr=resets.map(rect),nr=note?rect(note):null;
  return {
   card:cr,heading:hr,rows:rr,resets:sr,note:nr,
   headingEllipsized:heading.scrollWidth>heading.clientWidth,
   ok:within(cr)&&within(hr)&&rr.every(within)&&sr.every(within)&&(!nr||within(nr))
  };
 }
 function run(){
  try{
   const now=Date.now();
   quota({
    title:"VeryLongProviderDisplayNameWithoutSpacesForOverflowCheck · Лимиты",
    rows:[
     {label:"VeryLongSessionLabelWithoutSpaces",left:73,minutes:300,resetAt:new Date(now+185*60000).toISOString()},
     {label:"weekly",left:41,minutes:10080,resetAt:new Date(now+(5*24+7)*3600000).toISOString()}
    ]
   });
   const full=measure();
   quota({title:"Лимиты T3 Code",rows:[],note:"Для этого порта нет подтверждённого источника лимитов."});
   const noteOnly=measure();
   const noteFitsCompact=!!noteOnly.note&&noteOnly.note.bottom<=82-8;
   window.__TAURI__.core.invoke("platform_fixture_report",{report:{headless:true,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},full,noteOnly,noteFitsCompact,ok:full.ok&&full.headingEllipsized&&noteOnly.ok&&noteFitsCompact}});
  }catch(e){window.__TAURI__.core.invoke("platform_fixture_report",{report:{headless:true,ok:false,error:String(e)}});}
 }
 window.cherepok={onQuota:f=>{quota=f;return()=>{};},onApproval:noop,onOffer:noop,onTask:noop,ready:()=>setTimeout(run,100)};
})();
