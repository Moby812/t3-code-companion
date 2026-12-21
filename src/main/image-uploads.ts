import {createHash} from "node:crypto";
import {IMAGE_MIMES,MAX_IMAGE_BYTES,MAX_IMAGE_COUNT,MAX_IMAGES_BYTES,type ImageMime,type PromptImage} from "../shared/images";

const ext:Record<ImageMime,string>={"image/png":"png","image/jpeg":"jpg","image/gif":"gif","image/webp":"webp"};
const signatures:Record<ImageMime,(b:Buffer)=>boolean>={
 "image/png":b=>b.length>=24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString("ascii",12,16)==="IHDR",
 "image/jpeg":b=>b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255,
 "image/gif":b=>b.length>=13&&["GIF87a","GIF89a"].includes(b.toString("ascii",0,6)),
 "image/webp":b=>b.length>=16&&b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"
};
export type UploadImage=PromptImage&{mimeType:ImageMime;bytes:Buffer};
export type AttachmentRef={type:"image";id:string;name:string;mimeType:ImageMime;sizeBytes:number};
export function checkedImages(raw:unknown):UploadImage[]{
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>MAX_IMAGE_COUNT)throw Error("Можно вложить до 8 картинок.");
 let total=0;
 return raw.map((entry,i)=>{
  const {name,mimeType,bytes}=entry&&typeof entry==="object"?entry:{};
  if(!IMAGE_MIMES.includes(mimeType))throw Error("Поддерживаются PNG, JPEG, GIF и WebP.");
  if(!(bytes instanceof Uint8Array)||!bytes.byteLength||bytes.byteLength>MAX_IMAGE_BYTES)throw Error("Картинка должна занимать не больше 10 МиБ.");
  total+=bytes.byteLength;if(total>MAX_IMAGES_BYTES)throw Error("Вложения вместе должны занимать не больше 24 МиБ.");
  const data=Buffer.from(bytes), mime=mimeType as ImageMime;
  if(!signatures[mime](data))throw Error("Содержимое картинки не соответствует формату файла.");
  const stem=(typeof name==="string"?name.split(/[\\/]/).pop()??"":"").replace(/\.[^.]+$/,"").replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g,"").trim().slice(0,100);
  return {name:(stem||"Изображение "+(i+1))+"."+ext[mime],mimeType:mime,bytes:data};
 });
}
export function localUploadUrl(server:URL,raw:unknown):URL {
 if(typeof raw!=="string"||raw.length>4096)throw Error("T3 Code не вернул адрес для вложения.");
 const url=new URL(raw,server);
 if(url.origin!==server.origin||url.username||url.password||url.search||url.hash||
  !/^\/api\/attachments\/upload\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(url.pathname))throw Error("T3 Code вернул недопустимый адрес загрузки.");
 return url;
}
export function imageFingerprint(route:unknown,images:UploadImage[]){
 const hash=createHash("sha256");
 hash.update(JSON.stringify(route));
 for(const image of images){hash.update(JSON.stringify([image.name,image.mimeType,image.bytes.length]));hash.update(image.bytes);}
 return hash.digest("hex");
}
