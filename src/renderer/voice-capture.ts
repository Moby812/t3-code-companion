import {MAX_SECONDS,pcmWav} from "../shared/voice-audio";
export function captureVoice(done:(wav:Uint8Array|null)=>void,failed:(message:string)=>void){
 let closed=false,stream:MediaStream|undefined,ctx:AudioContext|undefined,processor:ScriptProcessorNode|undefined;
 let source:MediaStreamAudioSourceNode|undefined,mute:GainNode|undefined, watchdog:number|undefined;
 let chunks:Float32Array[]=[];let total=0,speech=0,quiet=0,rate=48000;
 function end(deliver:boolean){
   if(closed)return;closed=true;window.clearTimeout(watchdog);
   if(processor){processor.onaudioprocess=null;processor.disconnect();}
   source?.disconnect();mute?.disconnect();stream?.getTracks().forEach(t=>t.stop());void ctx?.close().catch(()=>{});
   const kept=chunks;chunks=[];if(!deliver)return;
   if(speech<rate*.20||total<rate*.25){done(null);return;}
   const joined=new Float32Array(total);let at=0;for(const c of kept){joined.set(c,at);at+=c.length;}
   try{done(pcmWav(joined,rate));}catch{failed("Не удалось обработать запись.");}
 }
 function start(){
  void (async()=>{
   try{
    const audio=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
    if(closed){audio.getTracks().forEach(t=>t.stop());return;}
    stream=audio;ctx=new AudioContext();rate=ctx.sampleRate;
    processor=ctx.createScriptProcessor(2048,1,1);
    source=ctx.createMediaStreamSource(audio);mute=ctx.createGain();mute.gain.value=0;
    source.connect(processor);processor.connect(mute);mute.connect(ctx.destination);
    processor.onaudioprocess=e=>{
     if(closed)return;
     const c=e.inputBuffer.getChannelData(0);let r=0;for(const v of c)r+=v*v;const active=Math.sqrt(r/c.length)>.009;
     chunks.push(new Float32Array(c));total+=c.length;
     if(active){speech+=c.length;quiet=0;}else{quiet+=c.length;}
     if((speech>rate*.20&&quiet>rate*.92)||total>=rate*MAX_SECONDS)end(true);
    };
    await ctx.resume();
    if(!closed)watchdog=window.setTimeout(()=>end(true),(MAX_SECONDS+1)*1000);
   }catch{if(!closed){end(false);failed("Нет доступа к микрофону. Проверь разрешения Windows и выбранное устройство.");}}
  })();
 }
 return {start,stop:()=>end(true),cancel:()=>end(false)};
}