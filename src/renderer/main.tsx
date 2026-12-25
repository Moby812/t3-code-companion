import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ClipboardEvent as ReactClipboard,type KeyboardEvent as ReactKey} from "react";
import {createRoot} from "react-dom/client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/github-dark.css";
import type {CompanionBridge,Json,Settings,WindowState,Connection,PanelMode} from "../shared/contracts";
import "./styles.css";
import {AvatarGallery} from "./avatar-gallery";
import {useVoice,voiceLabels} from "./use-voice";
import {composeMetrics} from "../shared/compose-metrics";
import {DraftImages,addImages,attachmentHeight,attachmentPayload,clipboardImages,type DraftImage} from "./draft-images";
import {isNoProject,projectDefaultModel,reasoningOption,reasoningSelection,selectableModels,type T3Model} from "../shared/model-catalog";

declare global{interface Window {companion:CompanionBridge}}
const api=window.companion;
const modelKey=(m:{instanceId:string;model:string})=>JSON.stringify([m.instanceId,m.model]);
const ob=(x:unknown):Json=>x&&typeof x==="object"&&!Array.isArray(x)?x as Json:{};
const arr=(x:unknown):Json[]=>Array.isArray(x)?x.map(ob):[];
const s=(x:unknown)=>typeof x==="string"?x:"";
const errors=(e:unknown)=>s(e instanceof Error?e.message:e).replace(/^Error invoking remote method '[^']+': Error: /,"");
const statusText:Record<Connection,string>={offline:"Нет связи",auth:"Войти в T3 Code",connected:"Подключено",working:"Агент работает",waiting:"Ждёт пользователя"};
function Block({text,language}:{text:string;language:string}){
 const [copied,setCopied]=useState(false);const rendered=language&&hljs.getLanguage(language)?hljs.highlight(text,{language,ignoreIllegals:true}).value:"";
 return <div className="relative my-2 rounded-lg border border-zinc-700 bg-zinc-950"><button className="absolute right-2 top-2 rounded bg-zinc-800 px-2 py-1 text-xs" onClick={()=>void api.copy(text).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),1500);})}>{copied?"Скопировано":"Копировать"}</button><pre className="overflow-auto px-3 pb-3 pt-9 text-xs">{rendered?<code dangerouslySetInnerHTML={{__html:rendered}}/>:<code>{text}</code>}</pre></div>;
}
function Message({item}:{item:Json}){
 const text=s(item.text);if(!text)return null;
 const typ=s(item.type),title=s(item.title);
 return <article className="mb-2 rounded-lg border border-zinc-800 bg-zinc-800/45 p-2.5"><div className="mb-1 text-[11px] text-zinc-400">{title||(/user/i.test(typ)?"Ты":/assistant|agent/i.test(typ)?"Агент":typ||"Сообщение")}</div>
 <div className="markdown"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
   a:({children})=><span className="text-sky-300">{children}</span>,img:({alt})=><span>{alt??"Изображение"}</span>,
   pre:({children})=><>{children}</>,code:({className,children})=>{const val=String(children).replace(/\n$/,"");const lang=/language-([\w-]+)/.exec(className??"")?.[1]??"";return lang||String(children).includes("\n")?<Block text={val} language={lang}/>:<code className="rounded bg-zinc-800 px-1">{children}</code>;}
 }}>{text}</ReactMarkdown></div></article>;
}
function App(){
 const input=useRef<HTMLTextAreaElement>(null);const tail=useRef<HTMLDivElement>(null);
 const [state,setState]=useState<WindowState>({pinned:false,accelerator:"Alt+Space",shortcutReady:false,connection:"offline"});
 const [features,setFeatures]=useState<Record<string,boolean>>({});const [prompt,setPrompt]=useState("");
 const [images,setImages]=useState<DraftImage[]>([]);const imageSequence=useRef(0);const sendInFlight=useRef(false);
 const imageRequest=useRef<{fingerprint:string;id:string}|null>(null);
 const [avatarGallery,setAvatarGallery]=useState(false);
 const [mode,setMode]=useState<PanelMode>("full");
 const panelOpening=useRef(0);
 const [targetReady,setTargetReady]=useState(false);
 const [settings,setSettings]=useState<Settings|null>(null);const [token,setToken]=useState("");const [clearToken,setClearToken]=useState(false);const [eventCode,setEventCode]=useState("");const [eventState,setEventState]=useState("");const [pairing,setPairing]=useState(false);
 const [picker,setPicker]=useState(false);const [query,setQuery]=useState("");const [rows,setRows]=useState<Json[]>([]);
 const [projects,setProjects]=useState<Json[]>([]);const [models,setModels]=useState<T3Model[]>([]);
 const [catalogState,setCatalogState]=useState<"loading"|"loaded"|"error">("loading");
 const [projectId,setProject]=useState("");const [model,setModel]=useState("");const [reasoning,setReasoning]=useState("");const [thread,setThread]=useState<{id:string;title:string;link?:string}|null>(null);
 const [timeline,setTimeline]=useState<Json>({});const [expanded,setExpanded]=useState(false);
 const [sending,setSending]=useState(false);const [message,setMessage]=useState("");const [connecting,setConnecting]=useState(false);
 const addDraft=useCallback((text:string)=>{setPrompt(old=>old.trim()?old.trimEnd()+"\n"+text:text);requestAnimationFrame(()=>input.current?.focus());},[]);
 const voice=useVoice(api,addDraft,setMessage);
 const safeSwitch=targetReady&&!prompt.trim()&&!images.length&&!sending&&!voice.active&&!settings&&!avatarGallery&&!picker&&!connecting;
 const switchSafeRef=useRef(false);switchSafeRef.current=safeSwitch;
 const [voiceOk,setVoiceOk]=useState(false);
 useEffect(()=>{void api.switchReady(safeSwitch).catch(()=>{});},[safeSwitch]);
 useEffect(()=>api.onSwitchThread(target=>{
  if(!switchSafeRef.current||sendInFlight.current)return;
  // Never repurpose a draft. The main process issues this event only on an explicit click.
  setProject(target.projectId);setThread({id:target.id,title:target.title,link:target.link});
  setTimeline({});setExpanded(true);setMessage("");
  void api.selectThread(target.id).catch(err);
 }),[]);
 useEffect(()=>{void api.voiceReady().then(setVoiceOk).catch(()=>{});},[]);
 useEffect(()=>{
  let live=true;
  const off=api.onMode(m=>{panelOpening.current++;setMode(m);if(m==="quick"){setAvatarGallery(false);setSettings(null);setPicker(false);setMessage("");}});
  void api.mode().then(m=>{if(live)setMode(m);}).catch(()=>{});
  void api.getTarget().then(t=>{
   if(!live)return;setProject(t.projectId);setModel(t.model);setReasoning(t.reasoning??"");setThread(t.thread);
   if(t.thread)void api.selectThread(t.thread.id).catch(()=>{});
  }).catch(()=>{}).finally(()=>{if(live)setTargetReady(true);});
  return()=>{live=false;off();};
 },[]);
 useEffect(()=>{if(targetReady)void api.saveTarget({projectId,model,reasoning,thread}).catch(()=>setMessage("Не удалось сохранить цель отправки."));},[targetReady,projectId,model,reasoning,thread]);
 const err=(e:unknown)=>setMessage(errors(e)||"Операция не завершилась.");
 const openGallery=useCallback(()=>{if(voice.active)voice.end();setSettings(null);setPicker(false);setAvatarGallery(true);},[voice.active,voice.end]);
 useEffect(()=>api.onAvatars(openGallery),[openGallery]);
 useEffect(()=>{if(!settings)return;const t=setInterval(()=>void api.eventMode().then(setEventState).catch(()=>{}),1000);return()=>clearInterval(t);},[!!settings]);
 const openSettings=useCallback(()=>{setAvatarGallery(false);setPicker(false);setMessage("");void api.getSettings().then(setSettings).catch(err);void api.eventMode().then(setEventState).catch(()=>{});},[]);
 const reset=useCallback(()=>{setAvatarGallery(false);setThread(null);setTimeline({});setPicker(false);setExpanded(false);setSettings(null);setMessage("");void api.selectThread(null);requestAnimationFrame(()=>input.current?.focus());},[]);
 const ready=state.connection==="connected"||state.connection==="working"||state.connection==="waiting";
 const connect=useCallback(async(interactive=false)=>{
  if(interactive)setConnecting(true);try{const r=await api.connect(interactive);setFeatures(r.features);setMessage("");}catch(e){if(interactive)err(e);}finally{if(interactive)setConnecting(false);}
 },[]);
 useEffect(()=>{
  void api.state().then(setState);void connect();
  const subscriptions=[api.onState(setState),api.onSettings(openSettings),api.onFocus(()=>requestAnimationFrame(()=>input.current?.focus()))];
  input.current?.focus();return()=>subscriptions.forEach(f=>f());
 },[connect,openSettings]);
 useEffect(()=>{if(ready)void connect();},[ready,connect]);
 useEffect(()=>{if(ready&&features.projects)void api.projects().then(r=>setProjects(arr(r.projects))).catch(()=>{});},[ready,features.projects]);
 useEffect(()=>{
  if(!ready||!features.capabilities){setModels([]);setCatalogState("loading");return;}
  let active=true,inFlight=false;
  const refresh=async()=>{
   if(inFlight)return;inFlight=true;
   try{const r=await api.models();if(active){setModels(selectableModels(r));setCatalogState("loaded");}}
   catch{if(active){setModels([]);setCatalogState("error");}}
   finally{inFlight=false;}
  };
  void refresh();
  const onFocus=()=>void refresh();
  window.addEventListener("focus",onFocus);
  return()=>{active=false;window.removeEventListener("focus",onFocus);};
 },[ready,features.capabilities]);
 useEffect(()=>{
  if(!picker||!ready)return;let current=true;const t=setTimeout(()=>void api.threads(query).then(x=>{if(current)setRows(arr(query.trim()?x.matches:x.threads));}).catch(e=>{if(current)err(e);}),200);
  return()=>{current=false;clearTimeout(t);};
 },[picker,query,ready]);
 useEffect(()=>api.onThread(e=>{if(thread?.id===e.id)setTimeline(ob(e.data));}),[thread?.id]);
 useEffect(()=>{if(expanded)tail.current?.scrollIntoView({block:"end"});},[timeline,expanded]);
 const [draftExtra,setDraftExtra]=useState(0);
 const imagesExtra=images.length?attachmentHeight:0;
 const catalogNotice=!thread&&ready&&features.capabilities&&!models.length&&catalogState!=="loading";
 useLayoutEffect(()=>{
  const field=input.current;if(!field)return;
  let frame=0,lastWidth=field.getBoundingClientRect().width;
  function fit(){
   if(!field||field.getBoundingClientRect().width<=0)return;
   const css=getComputedStyle(field),n=(v:string)=>parseFloat(v)||0;
   const line=n(css.lineHeight)||n(css.fontSize)*1.5||22;
   const padding=n(css.paddingTop)+n(css.paddingBottom);
   const border=n(css.borderTopWidth)+n(css.borderBottomWidth);
   const previousScroll=field.scrollTop;
   field.style.overflowY="hidden";field.style.height="0px";
   const measured=composeMetrics(field.scrollHeight,line,padding,border);
   field.style.height=measured.height+"px";
   field.style.overflowY=measured.scroll?"auto":"hidden";
   if(measured.scroll)field.scrollTop=document.activeElement===field&&field.selectionEnd===field.value.length?field.scrollHeight:previousScroll;
   setDraftExtra(measured.extra);
  }
  fit();
  const observer=new ResizeObserver(()=>{
   const width=field.getBoundingClientRect().width;
   if(width===lastWidth)return;
   lastWidth=width;cancelAnimationFrame(frame);frame=requestAnimationFrame(fit);
  });
  observer.observe(field);
  return()=>{observer.disconnect();cancelAnimationFrame(frame);};
 },[prompt,mode,avatarGallery,settings,picker]);
 useEffect(()=>{
  const full=avatarGallery||settings||picker||expanded?520:116+draftExtra+imagesExtra+(message?29:0)+(voice.active?42:0)+(catalogNotice?17:0);
  void api.height(mode==="quick"?90+draftExtra+imagesExtra+(message?25:0)+(voice.active?40:0):full,mode);
 },[mode,avatarGallery,settings,picker,expanded,draftExtra,imagesExtra,message,voice.active,catalogNotice]);
 useEffect(()=>{
   const shortcut=(e:KeyboardEvent)=>{
    const mod=e.ctrlKey||e.metaKey;
    if(e.key==="Escape"){e.preventDefault();if(avatarGallery){setAvatarGallery(false);}else if(settings){setSettings(null);setToken("");setEventCode("");setMessage("");}else if(picker){setPicker(false);setQuery("");}else if(voice.active){voice.end();}else void api.hide();return;}
    if(!mod||mode==="quick")return;
    if(e.code==="KeyN"){e.preventDefault();reset();}
    else if(e.code==="KeyK"){e.preventDefault();setSettings(null);setPicker(p=>!p);}
    else if(e.code==="KeyP"&&e.shiftKey){e.preventDefault();void api.togglePin().then(setState);}
    else if(e.code==="Comma"){e.preventDefault();openSettings();}
   };
   window.addEventListener("keydown",shortcut);return()=>window.removeEventListener("keydown",shortcut);
 },[mode,avatarGallery,settings,picker,reset,openSettings,voice.active,voice.end]);
 async function loadThread(row:Json){
  const id=s(row.threadId);if(!id)return;setPicker(false);setSettings(null);setMessage("");setThread({id,title:s(row.title)||"Тред",link:s(row.link)});setExpanded(true);setTimeline({});
  await api.selectThread(id); void api.readThread(id).then(setTimeline).catch(err);
 }
 const project=projects.find(p=>s(p.id)===projectId)??{};
 const effectiveProjectId=isNoProject(project)?"":projectId;
 const explicitModel=models.find(item=>modelKey(item)===model);
 const defaultModel=effectiveProjectId?projectDefaultModel(project,models):undefined;
 const reasoningModel=model?explicitModel:defaultModel;
 const effort=reasoningOption(reasoningModel), levels=effort?.values.filter((v):v is string=>typeof v==="string")??[];
 const preferredEffort=ob(project.defaultModelSelection).options;
 const levelLabel=(value:string)=>({none:"Без рассуждений",minimal:"Минимальная",low:"Низкая",medium:"Средняя",high:"Высокая",xhigh:"Очень высокая",max:"Максимальная",ultra:"Ультра",persistent:"Длительная"} as Record<string,string>)[value]??value;
 const supportsImages=thread?features.imageSend:features.imageLaunch;
 function pasteImages(e:ReactClipboard<HTMLTextAreaElement>){
  const files=clipboardImages(e.clipboardData);
  if(!files.length)return;
  // Preserve native insertion when the clipboard also includes ordinary text.
  if(!e.clipboardData.getData("text/plain")||sendInFlight.current)e.preventDefault();
  if(sendInFlight.current)return;
  if(ready&&supportsImages===false){
   setMessage("T3 Code не принимает изображения для этой цели.");
   return;
  }
  const added=addImages(images,files,()=>++imageSequence.current);
  setImages(added.images);setMessage(added.warning);
 }
 async function send(){
  const draft=prompt.trim(); if(!targetReady||(!draft&&!images.length)||sendInFlight.current||voice.phase==="listening"||voice.phase==="transcribing"||voice.phase==="waiting")return;
  if(!ready){setMessage("Сначала подключись к T3 Code в настройках.");return;}
  if(!(thread?features.send:features.launch)){setMessage("Отправка недоступна для этого подключения.");return;}
  if(images.length&&!supportsImages){setMessage("T3 Code не принимает изображения для этой цели. Убери вложения или выбери другую цель.");return;}
  const m=explicitModel;
  if(!thread&&model&&!m){setMessage("Выбранная модель недоступна. Выбери модель в полной панели (правый клик).");return;}
  if(!thread&&!effectiveProjectId&&!m){setMessage(models.length?"Выбери модель в полной панели (правый клик).":"В T3 Code пока нет доступной модели для треда без проекта.");return;}
  const opening=panelOpening.current;
  const autoHide=mode==="quick"&&!voice.active;
  sendInFlight.current=true;setSending(true);setMessage("");try{
   if(!thread&&reasoning&&(!reasoningModel||!levels.includes(reasoning)))throw Error("Сохранённая глубина недоступна. Выбери модель и уровень в полной панели либо сбрось глубину.");
   const selection=thread?undefined:reasoning&&reasoningModel?reasoningSelection(reasoningModel,reasoning,model?undefined:preferredEffort):m?{instanceId:m.instanceId,model:m.model}:undefined;
   const target={id:thread?.id,projectId:effectiveProjectId||undefined,message:draft,model:selection};
   const payload=await attachmentPayload(images);
   if(payload){
    const fingerprint=JSON.stringify([target,images.map(i=>i.id)]);
    if(imageRequest.current?.fingerprint!==fingerprint)imageRequest.current={fingerprint,id:crypto.randomUUID()};
   }
   const r=await api.send({...target,...(payload?{images:payload,imageRequestId:imageRequest.current!.id}:{})});
   const id=s(r.threadId)||thread?.id;if(!id)throw Error("Сервер не вернул идентификатор треда.");
   imageRequest.current=null;setPrompt("");setImages([]);setThread({id,title:thread?.title||draft.slice(0,60)||"Изображение",link:s(r.link)||thread?.link});setExpanded(true);
   voice.sent(id,r,s(ob(timeline.thread).latestRunId));
   // The main process has already selected and begun following the accepted thread.
   // Do not hide a panel that the user reopened or switched while the send was pending.
   if(autoHide&&panelOpening.current===opening)await api.hide("quick");
  }catch(e){err(e);}finally{sendInFlight.current=false;setSending(false);}
 }
 useEffect(()=>{if(thread)voice.spoke(timeline,thread.id);},[timeline,thread?.id,voice.phase]);
 const threadInfo=ob(timeline.thread);const items=arr(timeline.items);
 const promptKey=(e:ReactKey<HTMLTextAreaElement>)=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}};
 const startCall=()=>{setAvatarGallery(false);setSettings(null);setPicker(false);voice.start();};
 const callBar=voice.active&&<div className="flex h-10 shrink-0 items-center gap-2 border-b border-zinc-800 px-3 text-xs"><span role="status" className="min-w-0 flex-1 truncate text-zinc-300" title={voiceLabels[voice.phase]}>{voiceLabels[voice.phase]}</span>{mode==="full"&&<select aria-label="Язык звонка" className="field" disabled={voice.phase==="listening"||voice.phase==="transcribing"} value={voice.language} onChange={e=>voice.setLanguage(e.target.value==="en"?"en":"ru")}><option value="ru">Русский</option><option value="en">English</option></select>}{voice.phase==="listening"?<button className="tool" onClick={voice.stop}>Стоп</button>:<button className="tool" disabled={voice.phase==="transcribing"||voice.phase==="waiting"} onClick={voice.start}>Говорить</button>}<button className="tool text-rose-300" onClick={voice.end}>Завершить</button></div>;
 const imageStrip=<DraftImages images={images} busy={sending} onRemove={id=>{
  if(sendInFlight.current)return;
  setImages(previous=>previous.filter(i=>i.id!==id));setMessage("");requestAnimationFrame(()=>input.current?.focus());
 }}/>;
 const canSend=targetReady&&!sending&&(!!prompt.trim()||images.length>0)&&voice.phase!=="listening"&&voice.phase!=="transcribing"&&voice.phase!=="waiting";
 if(mode==="quick"){
  const target=thread?.title||[effectiveProjectId?s(project.title)||effectiveProjectId:"No project",reasoningModel?.label,reasoning&&levels.includes(reasoning)?levelLabel(reasoning):""].filter(Boolean).join(" · ");
  return <main aria-label="Быстрое облачко T3" className="flex h-screen flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900/95 text-zinc-100">
   <div className="flex h-7 shrink-0 items-center gap-2 px-3 text-[11px] text-zinc-400"><span title={statusText[state.connection]} className={"h-1.5 w-1.5 shrink-0 rounded-full "+(ready?"bg-emerald-400":"bg-zinc-500")}/><span className="truncate" title={target}>{target}</span></div>
   {callBar}
   <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
    <div className="px-3">{imageStrip}</div>
    <div className="flex min-h-min flex-1 items-end gap-2 px-3 py-1">
    <textarea autoFocus ref={input} aria-label="Быстрый промпт" className="min-w-0 flex-1 resize-none bg-transparent text-sm leading-5 outline-none placeholder:text-zinc-500" rows={1} placeholder="Сообщение для T3 Code…" maxLength={120000} value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={promptKey} onPaste={pasteImages} readOnly={sending}/>
    {!voice.active&&<button type="button" className="tool disabled:opacity-40" disabled={!voiceOk||sending} aria-label="Начать звонок" title={voiceOk?"Начать звонок":"Голосовой модуль недоступен"} onClick={startCall}><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/></svg></button>}
    <button className="primary shrink-0 text-xs" aria-label={voice.active?"Подтвердить отправку":"Отправить"} disabled={!canSend} onClick={()=>void send()}>{sending?"…":voice.active?"Отправить":"↑"}</button>
    </div>
   </div>
   {message&&<p role="status" className="shrink-0 truncate border-t border-zinc-800 px-3 py-1 text-[11px] text-amber-300" title={message}>{message}</p>}
  </main>;
 }
 return <main className="layout flex h-screen flex-col overflow-hidden rounded-xl border border-zinc-700/60 bg-zinc-900/95 text-zinc-100">
 <header className="drag flex h-9 shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3 text-xs">
  <div className="no-drag flex min-w-0 items-center gap-1.5">
   <button className="tool shrink-0" onClick={reset}>＋ Новый тред</button>
   <button className="tool shrink-0" onClick={()=>{setAvatarGallery(false);setSettings(null);setPicker(!picker);}}>⌕ Треды</button>
   {thread&&!expanded&&<button className="tool min-w-0 truncate" aria-label="Развернуть тред" onClick={()=>setExpanded(true)}>{thread.title} ▾</button>}
  </div>
  <div className="no-drag flex shrink-0 items-center gap-1">
   <button className="tool" role="status" onClick={openSettings}><span className={"mr-1 inline-block h-2 w-2 rounded-full "+(ready?"bg-emerald-400":state.connection==="auth"?"bg-amber-400":"bg-zinc-500")}/>{statusText[state.connection]}</button>
   <button className="tool" aria-pressed={state.pinned} onClick={()=>void api.togglePin().then(setState)}>{state.pinned?"Открепить":"Закрепить"}</button>
   {voiceOk&&!voice.active&&<button className="tool" onClick={startCall}>☎ Позвонить</button>}
   <button className="tool" aria-label="Библиотека аватаров" title="Библиотека аватаров" onClick={openGallery}>◇</button>
   <button className="tool" aria-label="Настройки" onClick={openSettings}>⚙</button>
  </div>
 </header>
 {callBar}
 {avatarGallery?<AvatarGallery close={()=>setAvatarGallery(false)}/>:settings?<section className="min-h-0 flex-1 space-y-3 overflow-auto p-4 text-sm">
  <div className="flex justify-between"><h1 className="font-semibold">Настройки</h1><button className="tool" onClick={()=>{setSettings(null);setToken("");setEventCode("");setMessage("");}}>Закрыть</button></div>
  <label className="setting">Протокол подключения<select aria-label="Протокол подключения" value={settings.transport??"mcp"} onChange={e=>setSettings({...settings,transport:e.target.value==="rpc"?"rpc":"mcp"})}><option value="rpc">RPC (рекомендуемый)</option><option value="mcp">MCP (резервный)</option></select></label>
   <p className="text-xs text-zinc-400">{settings.transport==="rpc"?"Родной протокол T3: события в реальном времени, одна авторизация.":"Стандартный MCP: резерв при несовместимости новой версии T3. Статусы проверяются опросом."}</p>
   {settings.transport==="mcp"&&<label className="setting">Адрес MCP<input aria-label="MCP URL" value={settings.url} onChange={e=>setSettings({...settings,url:e.target.value})}/></label>}
  {settings.transport==="rpc"?<div className="setting">
    <strong>Подключение RPC</strong>
    <div>{eventState==="live"?"Подписка активна":eventState==="unpaired"?"Нужна авторизация RPC":eventState==="connecting"?"Подключение…":"Резервная проверка раз в минуту"}</div>
    <div className="text-xs text-zinc-400">Вставь одноразовую ссылку штатного подключения T3 (не MCP-код). Запрашиваются только чтение и управление тредами; подтверждения задач остаются включены.</div>
    <div className="flex min-w-0 gap-2"><input type="password" aria-label="Ссылка RPC" className="min-w-0 flex-1" autoComplete="off" value={eventCode} onChange={e=>setEventCode(e.target.value)}/><button className="tool shrink-0" disabled={pairing||!eventCode.trim()} onClick={()=>{setPairing(true);void api.pairEvents(eventCode).then(()=>{setEventCode("");setEventState("connecting");void api.getSettings().then(setSettings);setMessage("RPC подключается.");void connect();}).catch(err).finally(()=>setPairing(false));}}>Подключить</button></div>
   </div>:<>
   <label className="setting">Bearer-токен (вместо OAuth)<input aria-label="Bearer-токен" autoComplete="off" type="password" placeholder="Пусто: оставить как есть" value={token} onChange={e=>setToken(e.target.value)}/></label>
  <label className="flex gap-2 text-zinc-400"><input type="checkbox" checked={clearToken} onChange={e=>setClearToken(e.target.checked)}/>Удалить ручной токен при сохранении</label></>}
  <div className={"grid gap-3 "+(settings.transport==="mcp"?"grid-cols-2":"grid-cols-1")}><label className="setting">Глобальный хоткей<input aria-label="Глобальный хоткей" value={settings.accelerator} onChange={e=>setSettings({...settings,accelerator:e.target.value})}/></label>{settings.transport==="mcp"&&<label className="setting">Опрос MCP, мс<input aria-label="Опрос MCP" type="number" min={750} max={30000} value={settings.pollMs} onChange={e=>setSettings({...settings,pollMs:Number(e.target.value)})}/></label>}</div>
  <label className="flex gap-2"><input type="checkbox" checked={settings.autostart} onChange={e=>setSettings({...settings,autostart:e.target.checked})}/>Запускать вместе с системой</label>
  <div className="flex flex-wrap gap-2"><button className="primary" onClick={()=>void api.saveSettings(settings,settings.transport==="mcp"?(token|| (clearToken?null:undefined)):undefined).then(v=>{setSettings(v);setToken("");setClearToken(false);setMessage("Настройки сохранены.");void connect();}).catch(err)}>Сохранить</button>{settings.transport==="mcp"&&<button className="tool" disabled={connecting} onClick={()=>void connect(true)}>{connecting?"Жду OAuth…":"Войти через OAuth"}</button>}<button className="tool" onClick={()=>void connect()}>Проверить связь</button></div>
 </section>:picker?<section className="min-h-0 flex-1 overflow-auto px-4 py-3">
  <input autoFocus aria-label="Поиск тредов" placeholder="Поиск по тредам" className="field w-full" value={query} onChange={e=>setQuery(e.target.value)}/>
  {!ready&&<p className="my-3 text-sm text-zinc-400">Для списка подключись к T3 Code.</p>}
  {ready&&!rows.length&&<p className="my-3 text-sm text-zinc-400">Треды не найдены.</p>}
  {rows.map((row,i)=><button key={s(row.threadId)||i} className="tool mt-2 block w-full text-left" onClick={()=>void loadThread(row)}>{s(row.title)||"Без названия"}{s(row.status)&&<span className="ml-2 text-zinc-400">{s(row.status)}</span>}</button>)}
 </section>:<>
 {expanded&&thread&&<section className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
  <div className="mb-2 flex items-center justify-between gap-2 text-xs"><strong className="truncate">{thread.title}</strong><span className="shrink-0"><button className="tool" onClick={()=>void api.openThread(s(threadInfo.link)||thread.link).catch(err)}>Открыть в T3 Code</button><button className="tool" onClick={()=>setExpanded(false)}>Свернуть</button></span></div>
  {state.connection==="waiting"&&<aside className="mb-2 rounded border border-amber-500/60 bg-amber-950/60 p-2 text-sm">Агент ждёт ответа или подтверждения. <button className="underline" onClick={()=>void api.openThread(s(threadInfo.link)||thread.link).catch(err)}>Открыть тред</button></aside>}
  {state.connection==="working"&&<p className="mb-2 text-xs text-sky-300"><span className="mr-1 inline-block animate-spin">◌</span>{s(threadInfo.status)||"Агент работает"}</p>}
  {items.map((item,i)=><Message key={s(item.itemId)||i} item={item}/>)}<div ref={tail}/>
 </section>}
 <div className="shrink-0 px-3 py-1.5">
  {!thread&&(projects.length>0||models.length>0||!!model||!!reasoning)&&<div className="mb-1 flex min-w-0 gap-1.5 text-xs">
   {projects.length>0&&<select aria-label="Проект" className="field min-w-0 max-w-56" value={effectiveProjectId} onChange={e=>{setProject(e.target.value);setReasoning("");}}><option value="">No project</option>{projects.filter(p=>!isNoProject(p)).map(p=><option key={s(p.id)} value={s(p.id)}>{s(p.title)||s(p.id)}</option>)}</select>}
   {(models.length>0||!!model)&&<select aria-label="Агент и модель" className="field min-w-0 max-w-56" value={model&&models.some(m=>modelKey(m)===model)?model:model?"__unavailable":""} onChange={e=>{setModel(e.target.value);setReasoning("");}}><option value="">{effectiveProjectId?"Модель проекта по умолчанию":"Выбери агента и модель"}</option>{model&&!models.some(m=>modelKey(m)===model)&&<option value="__unavailable" disabled>Сохранённая модель недоступна</option>}{models.map(m=><option key={modelKey(m)} value={modelKey(m)}>{m.label}</option>)}</select>}
   {(levels.length>0||!!reasoning)&&<select aria-label="Глубина рассуждений" title="Глубина рассуждений" className="field min-w-0 max-w-48" value={reasoning&&levels.includes(reasoning)?reasoning:reasoning?"__unavailable":""} onChange={e=>setReasoning(e.target.value)}>
    <option value="">Глубина: по умолчанию</option>
    {reasoning&&!levels.includes(reasoning)&&<option value="__unavailable" disabled>Уровень недоступен</option>}
    {levels.map(value=><option key={value} value={value}>{levelLabel(value)}</option>)}
   </select>}
  </div>}
  {catalogNotice&&<p className="mb-1 truncate text-xs text-zinc-400">{catalogState==="error"?"Не удалось обновить список моделей T3 Code.":"Нет моделей от доступных провайдеров T3 Code."}</p>}
  {imageStrip}
  <div className="flex items-end gap-2"><textarea ref={input} aria-label="Промпт" className="min-w-0 flex-1 resize-none bg-transparent py-0.5 text-base outline-none placeholder:text-zinc-500" rows={1} placeholder={thread?"Продолжить тред…":"Промпт для нового треда…"} maxLength={120000} value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={promptKey} onPaste={pasteImages} readOnly={sending}/>
  <button className="primary" disabled={!canSend} onClick={()=>void send()}>{sending?"…":voice.active?"Подтвердить отправку":"Отправить"}</button></div>
 </div>
 </>}
 {message&&<p role="alert" className="shrink-0 truncate border-t border-zinc-800 px-3 py-1 text-xs text-amber-300" title={message}>{message}</p>}
 {!state.shortcutReady&&<span className="sr-only">Глобальный хоткей занят.</span>}
 </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);