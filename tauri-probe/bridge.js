// The same production sprite renderer runs inside WebView2.
(()=>{const api=window.__TAURI__?.core;if(!api)throw Error('Tauri bridge unavailable');const invoke=(name,args={})=>api.invoke(name,args);
const local={avatar:null,frame:null};let generation=0,poseTimer=0;
function pose(name){local.frame?.({pose:name,direction:null,generation:++generation});clearTimeout(poseTimer);if(name!=="idle")poseTimer=setTimeout(()=>pose("idle"),650);}
const noop=()=>()=>{};
window.cherepok={
ready:()=>{local.avatar?.({id:"paperclip",label:"Скрепыш",rows:11});pose("idle");},
onAvatar:f=>{local.avatar=f;return()=>{local.avatar=null;};},onFrame:f=>{local.frame=f;return()=>{local.frame=null;};},
hover:()=>{},drag:(dx,dy)=>void invoke("pet_drag",{dx,dy}).catch(console.error),
click:()=>{pose("hello");void invoke("open_panel").catch(console.error);},menu:()=>void invoke("open_panel").catch(console.error),
onTask:noop,onQuota:noop,onOffer:noop,onApproval:noop,
openTask:()=>Promise.reject(Error("Not connected")),respondOffer:()=>Promise.reject(Error("Not connected")),respondApproval:()=>Promise.reject(Error("Not connected"))
};
})();