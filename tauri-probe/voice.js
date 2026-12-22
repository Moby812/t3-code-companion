import {captureVoice} from "./voice-capture.js";
const invoke=(name,args={})=>window.__TAURI__.core.invoke(name,args);
const $=s=>document.getElementById(s);
let cap=null,ticket=0,ready=false;
const status=t=>{$("status").textContent=t;};
function reset(){cap=null;$("mic").disabled=!ready;$("stop").disabled=true;}
async function cancel(){ticket++;cap?.cancel();reset();await invoke("voice_cancel").catch(()=>{});}
$("mic").onclick=async()=>{if(!ready||cap)return;const rev=++ticket;$("mic").disabled=true;$("stop").disabled=false;status("Слушаю…");try{await invoke("voice_arm");}catch(e){if(rev===ticket){reset();status(String(e));}return;}if(rev!==ticket)return;cap=captureVoice(async bytes=>{cap=null;$("stop").disabled=true;if(rev!==ticket)return;if(!bytes){reset();status("Речь не распознана");return;}status("Распознаю локально…");try{const t=await invoke("voice_transcribe",{bytes:Array.from(bytes),language:$("lang").value});if(rev===ticket){$("draft").value=t;status(t?"Готово":"Речь не распознана");}}catch(e){if(rev===ticket)status(String(e));}finally{if(rev===ticket)reset();}},e=>{if(rev===ticket){reset();status(e);}});cap.start();};
$("stop").onclick=()=>cap?.stop();$("hide").onclick=async()=>{await cancel();await invoke("hide_panel");};$("exit").onclick=async()=>{await cancel();await invoke("exit_probe");};document.addEventListener("keydown",e=>{if(e.key==="Escape")$("hide").click();});
$("mic").disabled=true;invoke("voice_ready").then(v=>{ready=v;reset();status(v?"Whisper готов":"Нет локального voice-runtime");}).catch(e=>status(String(e)));
