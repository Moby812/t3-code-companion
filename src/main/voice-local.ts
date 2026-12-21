import {app} from "electron";
import {spawn,type ChildProcess} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdtemp,readFile,writeFile,unlink,rmdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {checkWav} from "../shared/voice-audio";

let processRef:ChildProcess|undefined,speaker:ChildProcess|undefined;
let epoch=0;
function runtime(){
 const root=app.isPackaged?join(process.resourcesPath,"voice-runtime"):join(app.getAppPath(),"voice-runtime");
 return {exe:join(root,"whisper-cli.exe"),model:join(root,"ggml-tiny.bin"),root};
}
export function voiceAvailable(){const x=runtime();return process.platform==="win32"&&process.arch==="x64"&&existsSync(x.exe)&&existsSync(x.model);}
export function cancelVoice(){epoch++;processRef?.kill();speaker?.kill();}
export async function transcribe(bytes:unknown,language:unknown="ru"){
 if(!voiceAvailable())throw Error("Локальная модель распознавания не установлена.");
 if(!(bytes instanceof Uint8Array))throw Error("Некорректный формат записи.");
 if(language!=="ru"&&language!=="en")throw Error("Выбери русский или английский.");
 checkWav(bytes);
 if(processRef)throw Error("Предыдущая реплика ещё распознаётся.");
 const rev=++epoch;
 const dir=await mkdtemp(join(tmpdir(),"t3-voice-"));
 const wav=join(dir,"input.wav"),out=join(dir,"result"),txt=out+".txt",x=runtime();
 try{
  if(rev!==epoch)return "";
  await writeFile(wav,bytes,{mode:0o600,flag:"wx"});
  if(rev!==epoch)return "";
  await new Promise<void>((resolve,reject)=>{
    const p=spawn(x.exe,["-m",x.model,"-f",wav,"-l",language,"-ng","-nt","-np","-otxt","-of",out,"-t","4","-bs","1","-bo","1"],{cwd:x.root,windowsHide:true,stdio:"ignore",shell:false});
    processRef=p;
    const timeout=setTimeout(()=>{p.kill();reject(Error("Распознавание заняло слишком много времени."));},45000);timeout.unref();
    p.once("error",()=>{clearTimeout(timeout);if(processRef===p)processRef=undefined;reject(Error("Не удалось запустить локальное распознавание."));});
    p.once("close",code=>{clearTimeout(timeout);if(processRef===p)processRef=undefined;if(code===0||rev!==epoch)resolve();else reject(Error("Whisper не смог распознать запись."));});
  });
  if(rev!==epoch)return "";
  const text=(await readFile(txt,"utf8")).replace(/\s+/g," ").trim().slice(0,16000);
  return /^(\[[^\]]*\]|\([^)]*\))$/.test(text)?"":text;
 }finally{await unlink(wav).catch(()=>{});await unlink(txt).catch(()=>{});await rmdir(dir).catch(()=>{});}
}
export async function speakLocal(input:unknown,language:unknown){
 const text=typeof input==="string"?input.trim():"";
 if(!text||text.length>2200||(language!=="ru"&&language!=="en")||process.platform!=="win32")throw Error("Некорректный запрос озвучки.");
 speaker?.kill();
 const script=String.raw`$ErrorActionPreference='Stop'; $p=[Console]::In.ReadLine().Split(':',2); $lang=$p[0];$text=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1])); Add-Type -AssemblyName System.Speech; $s=[System.Speech.Synthesis.SpeechSynthesizer]::new();try{$v=$s.GetInstalledVoices()|Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $lang}|Select-Object -First 1;if(!$v){exit 7};$s.SelectVoice($v.VoiceInfo.Name);$s.Speak($text)}finally{$s.Dispose()}`;
 const encoded=Buffer.from(script,"utf16le").toString("base64");
 const exe=join(process.env.SystemRoot??"C:/Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 await new Promise<void>((resolve,reject)=>{
  const child=spawn(exe,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",encoded],{windowsHide:true,stdio:["pipe","ignore","ignore"],shell:false});
  speaker=child;
  child.stdin.on("error",()=>{});
  child.stdin.end(language+":"+Buffer.from(text,"utf8").toString("base64")+"\n");
  const timer=setTimeout(()=>{child.kill();reject(Error("Озвучка заняла слишком много времени."));},120000);timer.unref();
  child.once("error",()=>{clearTimeout(timer);if(speaker===child)speaker=undefined;reject(Error("Не удалось запустить голос Windows."));});
  child.once("close",(code,signal)=>{clearTimeout(timer);if(speaker===child)speaker=undefined;if(code===0||signal)resolve();else reject(Error(code===7?"В Windows нет локального голоса для выбранного языка.":"Windows не смогла озвучить ответ."));});
 });
}
