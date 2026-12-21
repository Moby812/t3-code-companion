import {contextBridge,ipcRenderer} from "electron";
import type {AvatarImage} from "../shared/avatar-library";
import type {PetQuota,PetTask,ThreadSwitchOffer,PetApproval,ApprovalDecision} from "../shared/contracts";
import type {PetFrame} from "../shared/pet-animation";
contextBridge.exposeInMainWorld("cherepok",{
 ready:()=>ipcRenderer.send("pet:ready"),
 openTask:(revision:number)=>ipcRenderer.invoke("pet:task-open",revision),
 respondApproval:(revision:number,decision:ApprovalDecision)=>ipcRenderer.invoke("pet:approval-response",revision,decision),
 onApproval:(callback:(message:(PetApproval&{openRevision?:number})|null)=>void)=>{const handler=(_e:unknown,m:(PetApproval&{openRevision?:number})|null)=>callback(m);ipcRenderer.on("pet:approval",handler);return()=>ipcRenderer.removeListener("pet:approval",handler);},
 respondOffer:(revision:number,accept:boolean)=>ipcRenderer.invoke("pet:offer-response",revision,accept),
 onOffer:(callback:(message:ThreadSwitchOffer|null)=>void)=>{const handler=(_e:unknown,m:ThreadSwitchOffer|null)=>callback(m);ipcRenderer.on("pet:offer",handler);return()=>ipcRenderer.removeListener("pet:offer",handler);},
 hover:(entered:boolean)=>ipcRenderer.send("pet:hover",entered),
 onTask:(callback:(message:PetTask)=>void)=>{const handler=(_e:unknown,m:PetTask)=>callback(m);ipcRenderer.on("pet:task",handler);return()=>ipcRenderer.removeListener("pet:task",handler);},
 onQuota:(callback:(message:PetQuota)=>void)=>{const handler=(_e:unknown,m:PetQuota)=>callback(m);ipcRenderer.on("pet:quota",handler);return()=>ipcRenderer.removeListener("pet:quota",handler);},
 drag:(x:number,y:number)=>ipcRenderer.send("pet:drag",x,y),
 click:()=>ipcRenderer.send("pet:click"),
 menu:()=>ipcRenderer.send("pet:menu"),
 onAvatar:(callback:(message:AvatarImage)=>void)=>{const handler=(_e:unknown,m:AvatarImage)=>callback(m);ipcRenderer.on("pet:avatar",handler);return()=>ipcRenderer.removeListener("pet:avatar",handler);},
 onFrame:(callback:(message:PetFrame)=>void)=>{const handler=(_e:unknown,m:PetFrame)=>callback(m);ipcRenderer.on("pet:frame",handler);return()=>ipcRenderer.removeListener("pet:frame",handler);}
});