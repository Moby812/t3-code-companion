import {useCallback,useEffect,useRef,useState} from "react";
import type {CompanionBridge,Json} from "../shared/contracts";
import {captureVoice} from "./voice-capture";
import {readAloudText} from "../shared/voice-audio";

export type VoicePhase="off"|"ready"|"listening"|"transcribing"|"draft"|"waiting"|"speaking";
export const voiceLabels:Record<VoicePhase,string>={off:"Позвонить",ready:"Звонок открыт",listening:"Слушаю…",transcribing:"Распознаю локально…",draft:"Проверь текст перед отправкой",waiting:"Жду ответ T3 Code…",speaking:"Озвучиваю ответ…"};
const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown)=>Array.isArray(x)?x.map(obj):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const failure=(e:unknown)=>e instanceof Error?e.message.replace(/^Error invoking remote method '[^']+': Error: /,""):"Не удалось завершить голосовое действие.";
export function useVoice(api:CompanionBridge,onDraft:(text:string)=>void,onError:(text:string)=>void){
 const [phase,setPhase]=useState<VoicePhase>("off"),[language,setLanguage]=useState<"ru"|"en">("ru");
 const active=useRef(false),rev=useRef(0), cap=useRef<ReturnType<typeof captureVoice>|null>(null);
 const pending=useRef<{id:string;run:string;previousRun:string;rev:number}|null>(null);
 const current=useRef<VoicePhase>("off");
 const change=useCallback((v:VoicePhase)=>{current.current=v;setPhase(v);},[]);
 const fail=useCallback((t:string)=>{onError(t);if(active.current)change("ready");},[onError,change]);
 const end=useCallback(()=>{
  active.current=false;rev.current++;pending.current=null;cap.current?.cancel();cap.current=null;
  change("off");void api.voiceEnd().catch(()=>{});
 },[api,change]);
 const start=useCallback(()=>{
  if(current.current==="listening"||current.current==="transcribing")return;
  active.current=true;const ticket=++rev.current;pending.current=null;onError("");
  change("listening");
  void api.voiceArm().then(()=>{
   if(!active.current||ticket!==rev.current)return;
   cap.current=captureVoice(bytes=>{
    cap.current=null;
    if(!active.current||ticket!==rev.current)return;
    if(!bytes){fail("Не услышал реплику. Нажми «Говорить» и попробуй ещё раз.");return;}
    change("transcribing");
    void api.voiceTranscribe(bytes,language).then(text=>{
     if(!active.current||ticket!==rev.current)return;
     if(!text){fail("Речь не распознана. Попробуй ещё раз.");return;}
     onDraft(text);change("draft");
    }).catch(e=>{if(active.current&&ticket===rev.current)fail(failure(e));});
   },text=>{if(active.current&&ticket===rev.current)fail(text);});
   cap.current.start();
  }).catch(e=>{if(active.current&&ticket===rev.current)fail(failure(e));});
 },[api,change,fail,language,onDraft,onError]);
 useEffect(()=>{const off=api.onVoiceClosed(()=>{active.current=false;rev.current++;pending.current=null;cap.current?.cancel();cap.current=null;change("off");});return()=>{off();cap.current?.cancel();};},[api,change]);
 function sent(id:string,result:Json,previousRun:string){
  if(!active.current)return;
  pending.current={id,run:s(result.runId),previousRun,rev:rev.current};change("waiting");
 }
 function spoke(data:Json,id:string){
  const job=pending.current;if(!active.current||!job||job.id!==id||job.rev!==rev.current)return;
  const thread=obj(data.thread),latest=s(thread.latestRunId);
  if(!job.run&&latest&&latest!==job.previousRun)job.run=latest;
  if(!job.run)return;
  const run=arr(data.recentRuns).find(r=>s(r.runId||r.id)===job.run);
  const terminal=s(run?.status)||((latest===job.run&&!thread.activeRunId)?s(thread.status):"");
  if(/^(failed|cancelled|interrupted)$/.test(terminal)){pending.current=null;change("ready");return;}
  if(terminal!=="completed")return;
  const items=arr(data.items).filter(m=>m.runId===job.run&&m.type==="assistant_message"&&m.visibility!=="inherited"&&s(m.text).trim());
  const text=readAloudText(s(items.sort((a,b)=>Number(b.position)-Number(a.position))[0]?.text));if(!text)return;
  pending.current=null;const ticket=rev.current;change("speaking");
  void api.voiceSay(text,language).then(()=>{if(active.current&&ticket===rev.current)change("ready");}).catch(e=>{if(active.current&&ticket===rev.current)fail(failure(e));});
 }
 return {phase,language,setLanguage,start,end,stop:()=>cap.current?.stop(),sent,spoke,active:phase!=="off"};
}
