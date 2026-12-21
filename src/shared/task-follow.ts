import type {Json,PetTask} from "./contracts";

const obj=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const rows=(x:unknown)=>Array.isArray(x)?x.map(obj):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const outcomes:Readonly<Record<string,PetTask>>=Object.freeze({
 completed:{kind:"done",text:"Задача завершена"},
 failed:{kind:"error",text:"Задача завершилась с ошибкой"},
 cancelled:{kind:"stopped",text:"Задача отменена"},
 interrupted:{kind:"stopped",text:"Задача прервана"},
 rolled_back:{kind:"stopped",text:"Изменения задачи отменены"},
});
const names=["Get-Content","Get-ChildItem","Select-String","Get-Item","Resolve-Path","Test-Path","git","npm","pnpm","bun","node","cargo","go","dotnet","python","pytest","rg","curl","cmake","make","tsc","vite"];
const commands=new Map(names.map(name=>[name.toLowerCase(),name]));
function commandLabel(input:unknown){
 let line=s(input).slice(0,480).trim();
 // Strip shell wrappers, but never render full commands, arguments or output.
 line=line.replace(/^(?:"[^"]*(?:pwsh|powershell|cmd|bash|sh)(?:\.exe)?"|(?:[^\s]*[\\/])?(?:pwsh|powershell|cmd|bash|sh)(?:\.exe)?)\s+[^"';&|]*?(?:-Command\b|\/[ck]\b|-[lc]*c\b)\s*/i,"");
 line=line.replace(/^["']?\s*&?\s*["']?\s*/,"");
 const command=line.match(/^(?:[^\s"';&|]*[\\/])?([a-z][a-z0-9-]*)(?:\.(?:exe|cmd|bat))?(?=$|[\s"';&|])/i);
 const name=command&&commands.get(command[1].toLowerCase());
 if(!command||!name)return "Выполняет команду…";
 const action=name.toLowerCase()+" "+line.slice(command[0].length).trim().toLowerCase();
 if(/^(?:(?:npm|pnpm|bun) (?:run )?test|(?:cargo|go|dotnet) test|pytest)(?=$|\s)/.test(action))return "Запускает тесты ("+name+")…";
 if(/^(?:(?:npm|pnpm|bun) (?:run )?build|(?:cargo|go|dotnet) build|cmake --build)(?=$|\s)/.test(action))return "Собирает проект ("+name+")…";
 return "Выполняет "+name+"…";
}
function stageLabel(item:Json):string|null{
 if(item.status==="pending"){
  if(item.type==="command_execution")return "Готовит команду…";
  if(item.type==="subagent")return "Запускает помощника…";
  return null;
 }
 if(item.status!=="running")return null;
 switch(item.type){
  case "reasoning":return "Думает…";
  case "assistant_message":return "Пишет ответ…";
  case "command_execution":return commandLabel(item.commandInput);
  case "file_search":return "Ищет по файлам…";
  case "web_search":return "Ищет в интернете…";
  case "file_change":
   switch(item.fileOperation){
    case "create":return "Создаёт файл…";
    case "edit":return "Редактирует файл…";
    case "move":return "Перемещает файл…";
    case "delete":return "Удаляет файл…";
    default:return "Меняет файлы…";
   }
  case "proposed_plan":case "todo_list":return "Составляет план…";
  case "subagent":return "Работает помощник…";
  case "compaction":return "Сжимает контекст…";
  case "dynamic_tool":return "Использует инструмент…";
  default:return null;
 }
}
function activityText(data:Json,tid:string,run:string,phase:string,now:number){
 if(phase==="queued")return "В очереди на запуск…";
 if(phase==="starting"||phase==="preparing")return "Запускает задачу…";
 const items=rows(data.items).filter(i=>i.runId===run&&i.sourceThreadId===tid&&i.visibility!=="inherited")
  .sort((a,b)=>(Number(b.position)||0)-(Number(a.position)||0));
 for(const item of items){if(item.status==="running"){const label=stageLabel(item);if(label)return label;}}
 for(const item of items){if(item.status==="pending"){const label=stageLabel(item);if(label)return label;}}
 const latest=items.find(i=>i.type!=="notification"&&i.type!=="system_notice");
 const age=now-Date.parse(s(latest?.updatedAt));
 if(latest?.type==="command_execution"&&latest.status==="completed"&&age>=0&&age<5000)return "Команда выполнена";
 return null;
}

export class TaskFollow {
 private tid:string|null=null;
 private baseline:string|null=null;
 private run:string|null=null;
 private expected:string|null=null;
 private shown:PetTask|null=null;
 private until=0;
 private startedAt:number|undefined;
 select(tid:string|null){
  if(this.tid===tid)return;
  this.tid=tid;this.baseline=null;this.run=null;this.expected=null;this.shown=null;this.until=0;this.startedAt=undefined;
 }
 sent(tid:string,run:string){
  this.select(tid);this.expected=run||null;this.run=null;this.until=0;this.startedAt=undefined;
  this.shown={kind:"running",text:"Запускает задачу…"};
 }
 current(now:number){return this.until&&now>=this.until?null:this.shown;}
 present(data:Json,activity:Json|undefined,now:number){
  const thread=obj(data.thread),latest=s(thread.latestRunId),active=s(thread.activeRunId);
  const recent=rows(data.recentRuns);
  const runState=(id:string)=>s(recent.find(r=>r.runId===id)?.status);
  if(this.expected&&!recent.some(r=>r.runId===this.expected)&&active!==this.expected&&latest!==this.expected)return;
  const waiting=Number(thread.pendingRequestCount)>0 || /waiting|approval|input_required/.test(s(thread.status));
  const live=active||((waiting||/^(running|starting|queued|preparing)$/.test(s(thread.status))||/^(running|starting|queued|preparing|waiting)$/.test(runState(latest)))?latest:"");
  const candidate=this.expected||live||latest;
  if(!candidate){this.baseline??="";return;}
  const previous=this.baseline;
  const known=this.run===candidate||this.expected===candidate||Boolean(live&&candidate===live)||Boolean(previous!==null&&latest!==previous);
  if(latest)this.baseline=latest;
  if(!known)return;
  if(this.run!==candidate){this.run=candidate;this.until=0;this.shown=null;this.startedAt=undefined;}
  const runInfo=recent.find(r=>r.runId===candidate), phase=s(runInfo?.status);
  const onset=Date.parse(s(runInfo?.startedAt));
  if(Number.isFinite(onset))this.startedAt=onset;
  const result=Object.hasOwn(outcomes,phase)?outcomes[phase]:undefined;
  if(result){if(!this.until){this.shown=result;this.until=now+16000;}this.expected=null;return;}
  if(this.until)return;
  if(!this.expected||candidate===latest||candidate===active)this.expected=null;
  const stage=activityText(activity??data,this.tid??"",candidate,phase,now);
  this.shown=waiting?{kind:"waiting",text:"Ждёт ответа или подтверждения"}:
   stage?{kind:"running",text:stage}:{kind:"running",text:"Работает",elapsedSince:this.startedAt};
 }
 unavailable(){if(this.shown&&!this.until)return {kind:"waiting",text:"Нет связи с T3 Code"} satisfies PetTask;return null;}
}
