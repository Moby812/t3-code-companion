import {useEffect,useRef,useState} from "react";
import type {AvatarEntry,AvatarImage,AvatarLibrary} from "../shared/avatar-library";
import {ATLAS,CLIPS,cell,type Pose} from "../shared/pet-animation";
import {avatarSources} from "./avatar-sources";
function TilePicture({item}:{item:AvatarEntry}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  let live=true;
  const src=item.preview||avatarSources[item.id];if(!src)return;
  const i=new Image();i.onload=()=>{if(!live)return;const ctx=ref.current?.getContext("2d");if(!ctx)return;ctx.clearRect(0,0,96,104);ctx.drawImage(i,0,0,item.preview?i.width:192,item.preview?i.height:208,0,0,96,104);};i.src=src;
  return()=>{live=false;};
 },[item.id,item.preview]);
 return <canvas ref={ref} width={96} height={104} className="h-[86px] w-[79px]" aria-hidden="true"/>;
}
const poses:Record<Pose,string>={idle:"Покой",hello:"Приветствие",jump:"Прыжок",working:"Работа",waiting:"Ожидание",review:"Просмотр",error:"Ошибка",left:"Бег влево",right:"Бег вправо"};
function poseLabel(id:string,p:Pose){
 if(id==="owl"&&p==="jump")return "Мышцы (победа)";
 if(id==="glados"){
  if(p==="jump")return "Торт (победа)";
  if(p==="error")return "Ошибка (нейротоксин)";
  if(p==="review")return "Просмотр (Куб)";
 }
 return poses[p];
}
function AnimationPreview({id}:{id:string}){
 const ref=useRef<HTMLCanvasElement>(null);
 const [pose,setPose]=useState<Pose>("idle"),[direction,setDirection]=useState<number|null>(null);
 const [item,setItem]=useState<AvatarImage|null>(null),[error,setError]=useState(false);
 useEffect(()=>{let live=true;void window.companion.avatarAnimation(id).then(a=>{if(live)setItem(a);}).catch(()=>{if(live)setError(true);});return()=>{live=false;};},[id]);
 useEffect(()=>{
  const image=item&&(item.image||avatarSources[item.id]);if(!image)return;
  const atlas=new Image(),reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let tick=0,live=true;const start=performance.now();
  atlas.onload=()=>{
   const canvas=ref.current,ctx=canvas?.getContext("2d");if(!live||!canvas||!ctx)return;
   function draw(now:number){
    if(!live||!canvas||!ctx)return;
    const pos=cell({pose,direction,generation:0},now-start,reduced.matches,item?.id);
    const col=reduced.matches&&item?.rows===9?0:pos.col;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(atlas,col*ATLAS.cellW,pos.row*ATLAS.cellH,ATLAS.cellW,ATLAS.cellH,0,0,canvas.width,canvas.height);
    tick=requestAnimationFrame(draw);
   }
   tick=requestAnimationFrame(draw);
  };
  atlas.onerror=()=>{if(live)setError(true);};atlas.src=image;
  return()=>{live=false;cancelAnimationFrame(tick);};
 },[item,pose,direction]);
 return <div className="flex min-w-0 items-center gap-3 rounded-xl border border-zinc-700 p-2 text-xs">
  <canvas ref={ref} width={96} height={104} className="h-[68px] w-[63px] shrink-0" aria-label="Предпросмотр анимации"/>
  <div className="min-w-0"><p className="mb-1 truncate">{item?.label||"Предпросмотр"}</p>{error?<p>Не удалось загрузить спрайт-лист.</p>:<select className="field max-w-full" aria-label="Анимация аватара" value={direction===null?pose:"look-"+direction} onChange={e=>{const value=e.target.value;if(value.startsWith("look-")){setPose("idle");setDirection(Number(value.slice(5)));}else{setDirection(null);setPose(value as Pose);}}}>{(Object.keys(CLIPS) as Pose[]).map(p=><option key={p} value={p}>{poseLabel(id,p)}</option>)}{item?.rows===11&&Array.from({length:16},(_,i)=><option key={i} value={"look-"+i}>Взгляд {i+1} / 16</option>)}</select>}</div>
 </div>;
}
export function AvatarGallery({close}:{close:()=>void}){
 const [library,setLibrary]=useState<AvatarLibrary>();const [preview,setPreview]=useState<string|null>(null);const [error,setError]=useState("");const [working,setWorking]=useState(false);
 const err=(e:unknown)=>setError(e instanceof Error?e.message.replace(/^Error invoking remote method '[^']+': Error: /,""):"Не удалось открыть библиотеку.");
 useEffect(()=>{void window.companion.avatars().then(setLibrary).catch(err);},[]);
 async function act(run:()=>Promise<AvatarLibrary>){setWorking(true);setError("");try{setLibrary(await run());}catch(e){err(e);}finally{setWorking(false);}}
 return <section className="flex min-h-0 flex-1 flex-col gap-3 p-4">
  <div className="flex items-center justify-between gap-2"><h1 className="font-semibold">Библиотека аватаров</h1><button className="tool text-sm" onClick={close}>Закрыть</button></div>
  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400"><span>Выбранный набор меняется сразу.</span><button className="primary shrink-0" disabled={working} onClick={()=>void act(()=>window.companion.importAvatar())}>＋ Добавить PNG</button></div>
  <div className="grid min-h-0 grid-cols-3 gap-2 overflow-auto">
   {library?.items.map(item=><button type="button" key={item.id} disabled={working} aria-pressed={library.selected===item.id}
    className={"flex min-w-0 flex-col items-center gap-1 rounded-xl border p-2 text-xs "+(library.selected===item.id?"border-sky-400 bg-sky-950/40":"border-zinc-700 bg-zinc-800/45 hover:border-zinc-500")}
    onClick={()=>{if(preview)setPreview(item.id);void act(()=>window.companion.pickAvatar(item.id));}}>
    <TilePicture item={item}/><span className="block w-full truncate" title={item.label}>{item.label}</span>
    <span className={library.selected===item.id?"text-sky-300":"text-zinc-400"}>{library.selected===item.id?"Выбран":item.builtin?"Готовый набор":"Мой набор"}</span>
   </button>)}
  </div>
  {library&&<div className="shrink-0">{preview?<><AnimationPreview key={preview} id={preview}/><button className="tool mt-1 text-xs" onClick={()=>setPreview(null)}>Скрыть предпросмотр</button></>:<button className="tool text-xs" onClick={()=>setPreview(library.selected)}>Предпросмотр анимаций</button>}</div>}
  {error&&<p role="alert" className="text-sm text-amber-300">{error}</p>}
  <p className="text-xs text-zinc-400">PNG 1536 × 1872 или 1536 × 2288. Расширенный набор поддерживает взгляд за курсором.</p>
 </section>;
}