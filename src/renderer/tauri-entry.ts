import type {CompanionBridge} from "../shared/contracts";
import type {TauriNativePort} from "../shared/tauri-rpc-transport";
import {makeTauriCompanion} from "./tauri-companion";
import {runHiddenMcpFixture} from "./tauri-mcp-fixture";
declare global{interface Window{companion:CompanionBridge;__TAURI__?:{core:TauriNativePort;event:Pick<TauriNativePort,"listen">}}}
const fixture=location.pathname.endsWith("/tauri-fixture.html");
const report=(result:Record<string,unknown>)=>window.__TAURI__?.core.invoke("platform_fixture_report",{report:result});
if(fixture){window.addEventListener("error",e=>void report({headless:true,error:e.message||"resource error"}));window.addEventListener("unhandledrejection",e=>void report({headless:true,error:String(e.reason)}));}
void (async()=>{
 try{
  const t=window.__TAURI__;if(!t)throw Error("Tauri bridge unavailable");
  const native:TauriNativePort={invoke:(n,a)=>t.core.invoke(n,a),listen:(e,f)=>t.event.listen(e,f)};
  const port:TauriNativePort=fixture?{listen:native.listen,invoke:async<T>(n:string,a?:Record<string,unknown>)=>{if(["rpc_authorized","platform_hotkey","platform_autostart"].includes(n))return false as T;if(n==="platform_read")return {} as T;if(n==="avatar_list")return [] as T;if(["platform_save","platform_avatar","platform_pose","platform_status","overlay_update","platform_resize"].includes(n))return undefined as T;return native.invoke<T>(n,a);}}:native;
  window.companion=await makeTauriCompanion(port);
  if(fixture){let sent=false;const check=()=>{const text=document.body.textContent??"";if(sent||!document.querySelector("textarea"))return;sent=true;observer.disconnect();void Promise.all([native.invoke<boolean>("voice_ready"),runHiddenMcpFixture()]).then(([voice,mcp])=>report({hasEditor:true,hasNewThread:text.includes("Новый тред"),hasConnection:text.includes("Войти в T3 Code")||text.includes("Нет связи"),voiceRuntime:voice,voiceCaptureApi:typeof navigator.mediaDevices?.getUserMedia==="function",cryptoReady:typeof crypto.randomUUID==="function"&&!!crypto.subtle,mcpFixture:mcp,headless:true})).catch(e=>report({headless:true,error:String(e)}));};const observer=new MutationObserver(check);observer.observe(document.body,{childList:true,subtree:true});}
  await import("./main");
 }catch(e){if(fixture)await report({headless:true,error:String(e)});const root=document.querySelector("#root");if(root)root.textContent="Не удалось запустить Tauri Companion: "+String(e);}
})();