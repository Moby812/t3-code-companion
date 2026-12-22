import type {AvatarLibrary} from "./avatar-library";
import type {PromptImage} from "./images";
export type PanelMode="full"|"quick";
export type ModelSelection={instanceId:string;model:string;options?:Record<string,string|boolean>};
export type PromptTarget={projectId:string;model:string;reasoning?:string;thread:{id:string;title:string;link?:string}|null};
export type PetQuota={title:string;rows:{label:string;left:number;resetAt:string|null;minutes?:number}[];note?:string};
export type ThreadSwitchTarget={id:string;projectId:string;title:string;link?:string};
export type ThreadSwitchOffer={revision:number;title:string;project:string;waiting:boolean;expiresAt:number};
export type ApprovalDecision="accept"|"decline";
export type PetApproval={revision:number;threadTitle:string;label:string;detail:string;busy:boolean;error?:string};
export type PetTask={kind:"running"|"waiting"|"done"|"error"|"stopped";text:string;elapsedSince?:number;openRevision?:number};
export type Connection="offline"|"connected"|"auth"|"working"|"waiting";
export interface WindowState{pinned:boolean;accelerator:string;shortcutReady:boolean;connection:Connection}
export type TransportMode="rpc"|"mcp";
export interface Settings{url:string;accelerator:string;pollMs:number;autostart:boolean;transport:TransportMode}
export type Json=Record<string,unknown>;
export interface CompanionBridge{
 mode():Promise<PanelMode>; onMode(callback:(mode:PanelMode)=>void):()=>void;
 getTarget():Promise<PromptTarget>; saveTarget(target:PromptTarget):Promise<void>;
 avatarAnimation(id:string):Promise<import('./avatar-library').AvatarImage>;
 state():Promise<WindowState>; togglePin():Promise<WindowState>; hide(expected?:PanelMode):Promise<void>;
 height(height:number,mode:PanelMode):Promise<void>; getSettings():Promise<Settings>;
 saveSettings(settings:Settings,bearer?:string|null):Promise<Settings>;
 eventMode():Promise<string>;pairEvents(code:string):Promise<boolean>;
 connect(interactive?:boolean):Promise<{features:Record<string,boolean>}>;
 projects():Promise<Json>; threads(query?:string):Promise<Json>; models():Promise<Json>;
 switchReady(ready:boolean):Promise<void>; onSwitchThread(callback:(target:ThreadSwitchTarget)=>void):()=>void;
 selectThread(id:string|null):Promise<void>; readThread(id:string):Promise<Json>;
 send(input:{id?:string;projectId?:string;message:string;model?:ModelSelection;images?:PromptImage[];imageRequestId?:string}):Promise<Json>;
 openThread(url?:string):Promise<void>; copy(text:string):Promise<void>;
 avatars():Promise<AvatarLibrary>; pickAvatar(id:string):Promise<AvatarLibrary>; importAvatar():Promise<AvatarLibrary>; onAvatars(callback:()=>void):()=>void;
 voiceReady():Promise<boolean>;voiceArm():Promise<void>;voiceEnd():Promise<void>;voiceTranscribe(wav:Uint8Array,language:"ru"|"en"):Promise<string>;voiceSay(text:string,language:"ru"|"en"):Promise<void>;onVoiceClosed(callback:()=>void):()=>void;
 onFocus(callback:()=>void):()=>void;onSettings(callback:()=>void):()=>void;onState(callback:(state:WindowState)=>void):()=>void;onThread(callback:(data:Json)=>void):()=>void;
}
export const IPC={mode:"companion:mode",modeChanged:"companion:mode-changed",target:"companion:target",saveTarget:"companion:save-target",avatarAnimation:"companion:avatar-animation",state:"companion:state",pin:"companion:pin",hide:"companion:hide",height:"companion:height",get:"companion:get",save:"companion:save",eventMode:"companion:event-mode",pairEvents:"companion:pair-events",connect:"companion:connect",projects:"companion:projects",threads:"companion:threads",models:"companion:models",select:"companion:select",switchReady:"companion:switch-ready",switchThread:"companion:switch-thread",read:"companion:read",send:"companion:send",open:"companion:open",copy:"companion:copy",focus:"companion:focus",settings:"companion:settings",changed:"companion:changed",thread:"companion:thread",voiceReady:"companion:voice-ready",voiceArm:"companion:voice-arm",voiceEnd:"companion:voice-end",voiceTranscribe:"companion:voice-transcribe",voiceSay:"companion:voice-say",voiceClosed:"companion:voice-closed",avatars:"companion:avatars",avatarPick:"companion:avatar-pick",avatarImport:"companion:avatar-import",avatarOpen:"companion:avatar-open"} as const;