import {avatarMaxSize,normalizeAvatarLabel,pngRows} from "../shared/avatar-library";
import {ATLAS,CLIPS} from "../shared/pet-animation";
import type {TauriNativePort} from "../shared/tauri-rpc-transport";
function chooseFile():Promise<File|null>{return new Promise((resolve,reject)=>{
 const el=document.createElement("input");el.type="file";el.accept="image/png,.png";el.hidden=true;document.body.append(el);
 const clean=()=>el.remove();el.addEventListener("change",()=>{const file=el.files?.[0]??null;clean();resolve(file);},{once:true});el.addEventListener("cancel",()=>{clean();resolve(null);},{once:true});
 try{el.click();}catch(e){clean();reject(e);}
 });}
export async function importTauriAvatar(port:TauriNativePort):Promise<string|null>{
 await port.invoke("platform_modal",{active:true});
 try{const file=await chooseFile();if(!file)return null;if(file.size>avatarMaxSize)throw Error("Выбери PNG до 8 МБ.");
 const original=new Uint8Array(await file.arrayBuffer());const rows=pngRows(original);
 const bitmap=await createImageBitmap(file);try{
 if(bitmap.width!==ATLAS.width||bitmap.height!==rows*ATLAS.cellH)throw Error("Не удалось прочитать спрайт-лист.");
 const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext("2d",{willReadFrequently:true})!;ctx.drawImage(bitmap,0,0);
 const pixels=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
 function occupied(row:number,col:number){for(let y=2;y<ATLAS.cellH;y+=4)for(let x=2;x<ATLAS.cellW;x+=4)if(pixels[((row*ATLAS.cellH+y)*ATLAS.width+col*ATLAS.cellW+x)*4+3]>35)return true;return false;}
 for(const spec of Object.values(CLIPS))for(let i=0;i<spec.count;i++)if(!occupied(spec.row,i))throw Error("Пустая ячейка: ряд "+(spec.row+1)+", кадр "+(i+1)+".");
 if(rows===11)for(let r=9;r<11;r++)for(let i=0;i<8;i++)if(!occupied(r,i))throw Error("Взгляд на курсор требует 16 заполненных кадров.");
 const preview=document.createElement("canvas");preview.width=88;preview.height=Math.round(ATLAS.cellH*88/ATLAS.cellW);preview.getContext("2d")!.drawImage(bitmap,0,0,ATLAS.cellW,ATLAS.cellH,0,0,preview.width,preview.height);
 const data=canvas.toDataURL("image/png").split(",")[1];if(data.length>avatarMaxSize*4/3+8)throw Error("Набор после проверки больше 8 МБ.");
 return await port.invoke<string>("avatar_import",{label:normalizeAvatarLabel(file.name.replace(/\.png$/i,"")),png:data,preview:preview.toDataURL("image/png").split(",")[1]});
 }finally{bitmap.close();}
 }finally{await port.invoke("platform_modal",{active:false}).catch(()=>{});}
}
