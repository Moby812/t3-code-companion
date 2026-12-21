import {useEffect,useState} from "react";
import {IMAGE_MIMES,MAX_IMAGE_BYTES,MAX_IMAGE_COUNT,MAX_IMAGES_BYTES,type PromptImage} from "../shared/images";

export type DraftImage={id:number;file:File;name:string};
const mimeExtensions:Record<string,string>={"image/png":"png","image/jpeg":"jpg","image/webp":"webp","image/gif":"gif"};
const allowedMimes:ReadonlySet<string>=new Set(IMAGE_MIMES);
export const attachmentHeight=49;

export function clipboardImages(clipboard:DataTransfer):File[]{
 const images=Array.from(clipboard.files).filter(f=>f.type.startsWith("image/"));
 if(images.length)return images;
 return Array.from(clipboard.items)
  .filter(it=>it.kind==="file"&&it.type.startsWith("image/"))
  .flatMap(it=>{const f=it.getAsFile();return f?[f]:[];});
}

export function addImages(current:DraftImage[],files:File[],nextId:()=>number){
 const images=[...current];
 let total=current.reduce((sum,image)=>sum+image.file.size,0);
 const warnings=new Set<string>();
 for(const file of files){
  if(!allowedMimes.has(file.type)){warnings.add("Поддерживаются PNG, JPEG, WebP и GIF.");continue;}
  if(!file.size){warnings.add("Одно из изображений пустое.");continue;}
  if(file.size>MAX_IMAGE_BYTES){warnings.add("Один файл может занимать не больше 10 МБ.");continue;}
  if(images.length>=MAX_IMAGE_COUNT){warnings.add("Можно прикрепить не больше 8 изображений.");break;}
  if(total+file.size>MAX_IMAGES_BYTES){warnings.add("Общий размер изображений не должен превышать 24 МБ.");continue;}
  const id=nextId();
  // Clipboard images commonly have the generic name "image.png"; give each a
  // distinct name without retaining a source file path or other clipboard types.
  const name="Изображение "+id+"."+mimeExtensions[file.type];
  images.push({id,file,name});total+=file.size;
 }
 return {images,warning:[...warnings].join(" ")};
}

export async function attachmentPayload(images:DraftImage[]):Promise<PromptImage[]|undefined>{
 if(!images.length)return undefined;
 return Promise.all(images.map(async ({file,name})=>({name,mimeType:file.type,bytes:new Uint8Array(await file.arrayBuffer())})));
}

function Thumbnail({image}:{image:DraftImage}){
 const [url,setUrl]=useState("");
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const objectUrl=URL.createObjectURL(image.file);setUrl(objectUrl);
  return()=>URL.revokeObjectURL(objectUrl);
 },[image.file]);
 return url&&!failed?<img src={url} alt={image.name} className="h-full w-full object-contain" onError={()=>setFailed(true)}/>:<span aria-label="Нет предпросмотра" className="text-[9px] text-zinc-400">Файл</span>;
}

export function DraftImages({images,busy,onRemove}:{images:DraftImage[];busy:boolean;onRemove:(id:number)=>void}){
 if(!images.length)return null;
 return <ul aria-label="Изображения к сообщению" className="flex h-[49px] shrink-0 items-center gap-1.5 overflow-x-auto px-1">
  {images.map(image=><li key={image.id} title={image.name} className="relative flex h-10 w-11 shrink-0 items-center justify-center overflow-hidden rounded border border-zinc-600 bg-zinc-950">
    <Thumbnail image={image}/>
    <button type="button" aria-label={"Убрать "+image.name} title="Убрать" disabled={busy} onClick={()=>onRemove(image.id)} className="absolute right-0 top-0 h-4 w-4 rounded-bl bg-zinc-950/90 text-xs leading-none text-zinc-200 hover:bg-zinc-600 focus-visible:outline focus-visible:outline-1 disabled:opacity-40">×</button>
  </li>)}
 </ul>;
}
