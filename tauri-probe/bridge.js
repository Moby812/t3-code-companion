// The same production sprite renderer runs inside WebView2.
(()=>{const api=window.__TAURI__?.core;if(!api)throw Error('Tauri bridge unavailable');const invoke=(name,args={})=>api.invoke(name,args);
const isTask=location.pathname.endsWith("/task.html");let lastSequence=0;const local={avatar:null,frame:null,task:null,offer:null,approval:null};function render(s){if(!s||s.sequence<lastSequence)return;lastSequence=s.sequence;if(s.task)local.task?.(s.task);local.offer?.(s.offer??null);local.approval?.(s.approval??null);}if(isTask)window.__TAURI__.event.listen("companion-overlay",({payload})=>render(payload));window.__TAURI__.event.listen("companion-avatar",({payload})=>local.avatar?.(payload));window.__TAURI__.event.listen("companion-pose",({payload})=>local.frame?.(payload));let generation=0,poseTimer=0;
function pose(name){local.frame?.({pose:name,direction:null,generation:++generation});clearTimeout(poseTimer);if(name!=="idle")poseTimer=setTimeout(()=>pose("idle"),650);}
const noop=()=>()=>{};
window.cherepok={
ready:()=>{if(isTask){void invoke("overlay_ready").then(render).catch(console.error);return;}local.avatar?.({id:"paperclip",label:"Скрепыш",rows:11});pose("idle");},
onAvatar:f=>{local.avatar=f;return()=>{local.avatar=null;};},onFrame:f=>{local.frame=f;return()=>{local.frame=null;};},
hover:()=>{},drag:(dx,dy)=>void invoke("pet_drag",{dx,dy}).catch(console.error),
click:()=>{pose("hello");void invoke("open_panel",{mode:"quick"}).catch(console.error);},menu:()=>void invoke("open_panel",{mode:"full"}).catch(console.error),
onTask:f=>{local.task=f;return()=>{local.task=null;};},onQuota:noop,onOffer:f=>{local.offer=f;return()=>{local.offer=null;};},onApproval:f=>{local.approval=f;return()=>{local.approval=null;};},
openTask:revision=>isTask?invoke("overlay_action",{action:"open",revision}):Promise.reject(Error("Not connected")),respondOffer:(revision,accept)=>isTask?invoke("overlay_action",{action:"offer",revision,accept}):Promise.reject(Error("Not connected")),respondApproval:(revision,decision)=>isTask?invoke("overlay_action",{action:"approval",revision,decision}):Promise.reject(Error("Not connected"))
};
})();