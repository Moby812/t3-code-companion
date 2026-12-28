export type AvatarEntry={id:string;label:string;rows:9|11;builtin:boolean;preview?:string};
export type AvatarLibrary={selected:string;items:AvatarEntry[]};
export type AvatarImage={id:string;label:string;rows:9|11;image?:string};
export const defaultAvatar="paperclip";
export const builtins:readonly AvatarEntry[]=[
 {id:"paperclip",label:"Скрепыш",rows:11,builtin:true},
 {id:"skull",label:"Черепок",rows:11,builtin:true},
 {id:"corgi",label:"Корги",rows:11,builtin:true},
 {id:"owl",label:"Совёнок Duo",rows:11,builtin:true},
 {id:"glados",label:"GLaDOS",rows:11,builtin:true},
];
export const avatarMaxSize=8*1024*1024;
export function pngRows(data:Uint8Array):9|11{
 const signature=[137,80,78,71,13,10,26,10];
 if(data.length<33||data.length>avatarMaxSize||signature.some((v,i)=>data[i]!==v))throw Error("Нужен PNG до 8 МБ.");
 const d=new DataView(data.buffer,data.byteOffset,data.byteLength);
 if(d.getUint32(8)!==13||d.getUint32(12)!==0x49484452)throw Error("Некорректный заголовок PNG.");
 const w=d.getUint32(16),h=d.getUint32(20);
 if(w!==1536||(h!==1872&&h!==2288))throw Error("Спрайт-лист должен быть 1536 × 1872 или 1536 × 2288 пикселей.");
 return h===2288?11:9;
}
export function importedAvatarId(id:string){return /^atlas-[a-f0-9]{64}$/.test(id);}
export function normalizeAvatarLabel(s:string){return s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,"").trim().slice(0,55)||"Новый аватар";}