export const RATE=16000, MAX_SECONDS=22;
export function pcmWav(samples:Float32Array,inputRate:number){
 if(!Number.isFinite(inputRate)||inputRate<8000||inputRate>192000||samples.length>MAX_SECONDS*inputRate+4096)throw Error("Некорректная запись.");
 const n=Math.min(RATE*MAX_SECONDS,Math.floor(samples.length*RATE/inputRate));
 const bytes=new Uint8Array(44+n*2),v=new DataView(bytes.buffer);
 const text=(at:number,s:string)=>{for(let i=0;i<s.length;i++)bytes[at+i]=s.charCodeAt(i);};
 text(0,"RIFF");v.setUint32(4,36+n*2,true);text(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,RATE,true);v.setUint32(28,RATE*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,"data");v.setUint32(40,n*2,true);
 const ratio=inputRate/RATE;
 for(let i=0;i<n;i++){
  const start=Math.floor(i*ratio),end=Math.min(samples.length,Math.max(start+1,Math.floor((i+1)*ratio)));
  let sum=0;for(let j=start;j<end;j++)sum+=samples[j]||0;
  const x=Math.max(-1,Math.min(1,sum/(end-start)));v.setInt16(44+i*2,Math.round(x*(x<0?32768:32767)),true);
 }
 return bytes;
}
export function checkWav(bytes:Uint8Array){
 if(bytes.length<44+RATE/2||bytes.length>44+MAX_SECONDS*RATE*2||(bytes.length-44)%2)throw Error("Запись слишком короткая или длинная.");
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645||v.getUint32(12)!==0x666d7420||v.getUint32(36)!==0x64617461||v.getUint32(4,true)!==bytes.length-8||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||v.getUint32(24,true)!==RATE||v.getUint32(28,true)!==RATE*2||v.getUint16(32,true)!==2||v.getUint16(34,true)!==16||v.getUint32(40,true)!==bytes.length-44)throw Error("Ожидался PCM WAV: 16 кГц, моно, 16 бит.");
}
export function readAloudText(text:string){
 return text.replace(/\x60{3}[\s\S]*?\x60{3}|~{3}[\s\S]*?~{3}/g," Код в панели. ")
 .replace(/!\[[^\]]*\]\([^)]*\)/g," ").replace(/\[([^\]]+)\]\([^)]*\)/g,"$1").replace(/https?:\/\/\S+/g," ссылка ")
 .replace(/^[\s#>*_-]+/gm,"").replace(/[\x60*_]/g,"").replace(/\s+/g," ").trim().slice(0,2000);
}