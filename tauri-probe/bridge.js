// The same production sprite renderer runs inside WebView2.
(()=>{const api=window.__TAURI__?.core;if(!api)throw Error('Tauri bridge unavailable');const invoke=(name,args={})=>api.invoke(name,args);
const isPetFixture=location.pathname.endsWith("/pet-fixture.html");const isTask=location.pathname.endsWith("/task.html"),isLimits=location.pathname.endsWith("/limits.html");let lastSequence=0;const local={avatar:null,frame:null,task:null,offer:null,approval:null,quota:null};function render(s){if(!s||s.sequence<lastSequence)return;lastSequence=s.sequence;if(s.task)local.task?.(s.task);local.offer?.(s.offer??null);local.approval?.(s.approval??null);}
const listen=window.__TAURI__.event.listen;
// Install the subscription before asking Rust to send the latest snapshot.
// A new WebView may take longer to load than the task or hover that opened it.
const content=isTask ? listen("companion-overlay",({payload})=>render(payload))
  : isLimits ? listen("companion-quota",({payload})=>local.quota?.(payload))
  : Promise.all([
      listen("companion-avatar",({payload})=>local.avatar?.(payload)),
      listen("companion-pose",({payload})=>local.frame?.(payload))
    ]);
const subscribed=Promise.all([content,listen("companion-suspend",()=>window.dispatchEvent(new Event("companion-suspend")))]);
window.cherepok={
ready:()=>{
 if(isTask||isLimits){
  void Promise.resolve(subscribed).then(()=>invoke(isTask?"overlay_ready":"quota_ready")).catch(console.error);
  return;
 }
 local.avatar?.({id:"paperclip",label:"Скрепыш",rows:11});if(isPetFixture){local.frame?.({pose:"idle",direction:null,generation:0});return;}void Promise.resolve(subscribed).then(()=>invoke("avatar_current")).then(v=>{if(v&&typeof v.id==="string")local.avatar?.(v);}).catch(()=>{}).then(()=>invoke("pet_ready")).catch(console.error);},
onAvatar:f=>{local.avatar=f;return()=>{local.avatar=null;};},onFrame:f=>{local.frame=f;return()=>{local.frame=null;};},
hover:entered=>void invoke("quota_hover",{entered}).catch(()=>{}),drag:(dx,dy)=>void invoke("pet_drag",{dx,dy}).catch(console.error),
click:()=>void invoke("open_panel",{mode:"quick"}).catch(console.error),menu:()=>void invoke("open_panel",{mode:"full"}).catch(console.error),
onTask:f=>{local.task=f;return()=>{local.task=null;};},onQuota:f=>{local.quota=f;return()=>{local.quota=null;};},onOffer:f=>{local.offer=f;return()=>{local.offer=null;};},onApproval:f=>{local.approval=f;return()=>{local.approval=null;};},
openTask:revision=>isTask?invoke("overlay_action",{action:"open",revision}):Promise.reject(Error("Not connected")),respondOffer:(revision,accept)=>isTask?invoke("overlay_action",{action:"offer",revision,accept}):Promise.reject(Error("Not connected")),respondApproval:(revision,decision)=>isTask?invoke("overlay_action",{action:"approval",revision,decision}):Promise.reject(Error("Not connected"))
};
})();
