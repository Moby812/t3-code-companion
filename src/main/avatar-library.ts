import {app,nativeImage} from "electron";
import {createHash} from "node:crypto";
import {existsSync,mkdirSync,readFileSync,renameSync,statSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {ATLAS,CLIPS} from "../shared/pet-animation";
import {avatarMaxSize,builtins,defaultAvatar,importedAvatarId,normalizeAvatarLabel,pngRows,type AvatarEntry,type AvatarImage,type AvatarLibrary} from "../shared/avatar-library";

type Stored={selected:string;items:AvatarEntry[]};
const folder=()=>join(app.getPath("userData"),"avatar-library");
const db=()=>join(folder(),"library.json");
const fp=(id:string)=>{if(!importedAvatarId(id))throw Error("Неверный ID аватара.");return join(folder(),id+".png");};
function load():Stored{
 try{
  const x=JSON.parse(readFileSync(db(),"utf8")) as Partial<Stored>;
  const items=Array.isArray(x.items)?x.items.filter(a=>a&&typeof a.id==="string"&&importedAvatarId(a.id)&&[9,11].includes(a.rows)&&typeof a.label==="string"&&existsSync(fp(a.id))).slice(0,60).map(a=>({id:a.id,label:normalizeAvatarLabel(a.label),rows:a.rows,builtin:false})):[];
  const previous=x.selected==="midi"?"corgi":x.selected==="spark"?"owl":x.selected;
  const selected=[...builtins,...items].some(a=>a.id===previous)?previous!:defaultAvatar;
  return {selected,items};
 }catch{return {selected:defaultAvatar,items:[]};}
}
function save(state:Stored){
 mkdirSync(folder(),{recursive:true});const name=db(),tmp=name+".tmp";
 writeFileSync(tmp,JSON.stringify(state,null,2),{mode:0o600});renameSync(tmp,name);
}
export function currentAvatar():AvatarImage{return avatarAnimation(load().selected);}
export function avatarAnimation(id:unknown):AvatarImage{
 const st=load(),a=[...builtins,...st.items].find(v=>v.id===id);
 if(!a)throw Error("Этот аватар не найден.");
 return {id:a.id,label:a.label,rows:a.rows,...(!a.builtin?{image:"data:image/png;base64,"+readFileSync(fp(a.id)).toString("base64")}:{})};
}
export function listAvatars():AvatarLibrary{
 const st=load();
 const items=[...builtins,...st.items.map(a=>{
  try{const img=nativeImage.createFromPath(fp(a.id));const preview=img.crop({x:0,y:0,width:ATLAS.cellW,height:ATLAS.cellH}).resize({width:88}).toDataURL();return {...a,preview};}
  catch{return a;}
 })];
 return {selected:st.selected,items};
}
export function selectAvatar(value:unknown){
 const st=load();
 if(typeof value!=="string"||![...builtins,...st.items].some(a=>a.id===value))throw Error("Этот аватар не найден.");
 st.selected=value;save(st);return listAvatars();
}
export function importAvatar(path:string){
 const size=statSync(path);if(!size.isFile()||size.size>avatarMaxSize)throw Error("Выбери PNG до 8 МБ.");
 const original=readFileSync(path),rows=pngRows(original);
 const image=nativeImage.createFromBuffer(original);const shape=image.getSize();
 if(image.isEmpty()||shape.width!==ATLAS.width||shape.height!==rows*ATLAS.cellH)throw Error("Не удалось прочитать спрайт-лист.");
 const pixels=image.toBitmap();
 function occupied(row:number,col:number){
  for(let y=2;y<ATLAS.cellH;y+=4)for(let x=2;x<ATLAS.cellW;x+=4)if(pixels[((row*ATLAS.cellH+y)*ATLAS.width+col*ATLAS.cellW+x)*4+3]>35)return true;
  return false;
 }
 for(const spec of Object.values(CLIPS))for(let i=0;i<spec.count;i++)if(!occupied(spec.row,i))throw Error("В наборе не все кадры. Пустая ячейка: ряд "+(spec.row+1)+", кадр "+(i+1)+".");
 if(rows===11)for(let row=9;row<11;row++)for(let i=0;i<8;i++)if(!occupied(row,i))throw Error("Вид на курсор требует 16 заполненных кадров.");
 const st=load(),png=image.toPNG();
 const id="atlas-"+createHash("sha256").update(png).digest("hex");
 if(!st.items.some(x=>x.id===id)){
  if(st.items.length>=60)throw Error("В локальной библиотеке уже 60 добавленных наборов.");
  mkdirSync(folder(),{recursive:true});if(!existsSync(fp(id)))writeFileSync(fp(id),png,{flag:"wx",mode:0o600});
  st.items.push({id,label:normalizeAvatarLabel(basename(path).replace(/\.png$/i,"")),rows,builtin:false});
 }
 st.selected=id;save(st);return listAvatars();
}