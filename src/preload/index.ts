import {contextBridge,ipcRenderer} from "electron";
import type {CompanionBridge} from "../shared/contracts";
const event=<T>(name:string,fn:(payload:T)=>void)=>{const listener=(_e:unknown,p:T)=>fn(p);ipcRenderer.on("companion:"+name,listener);return()=>ipcRenderer.removeListener("companion:"+name,listener);};
const invoke=(name:string,...args:unknown[])=>ipcRenderer.invoke("companion:"+name,...args);
const b:CompanionBridge={
 mode:()=>invoke("mode"),onMode:f=>event("mode-changed",f),getTarget:()=>invoke("target"),saveTarget:t=>invoke("save-target",t),avatarAnimation:id=>invoke("avatar-animation",id),
 state:()=>invoke("state"),togglePin:()=>invoke("pin"),hide:expected=>invoke("hide",expected),height:(h,m)=>invoke("height",h,m),
 getSettings:()=>invoke("get"),saveSettings:(s,bearer)=>invoke("save",s,bearer),eventMode:()=>invoke("event-mode"),pairEvents:code=>invoke("pair-events",code),
 connect:interactive=>invoke("connect",interactive),projects:()=>invoke("projects"),threads:q=>invoke("threads",q),models:()=>invoke("models"),
 switchReady:ready=>invoke("switch-ready",ready),onSwitchThread:f=>event("switch-thread",f),
 selectThread:id=>invoke("select",id),readThread:id=>invoke("read",id),send:p=>invoke("send",p),
 openThread:u=>invoke("open",u),copy:t=>invoke("copy",t),
 avatars:()=>invoke("avatars"),pickAvatar:id=>invoke("avatar-pick",id),importAvatar:()=>invoke("avatar-import"),onAvatars:f=>event("avatar-open",f),
 voiceReady:()=>invoke("voice-ready"),voiceArm:()=>invoke("voice-arm"),voiceEnd:()=>invoke("voice-end"),voiceTranscribe:(wav,lang)=>invoke("voice-transcribe",wav,lang),voiceSay:(text,lang)=>invoke("voice-say",text,lang),onVoiceClosed:f=>event("voice-closed",f),
 onFocus:f=>event("focus",f),onState:f=>event("changed",f),onSettings:f=>event("settings",f),onThread:f=>event("thread",f)
};
contextBridge.exposeInMainWorld("companion",b);