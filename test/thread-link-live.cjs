// Read selected thread metadata only; never prints thread IDs or URLs.
const {app}=require("electron");
const fs=require("node:fs"),path=require("node:path");
const out=process.argv.at(-1),profile=process.argv.at(-2);
app.setPath("userData",profile);
const {getAdapter}=require("../dist-electron/main/mcp-session");
const {nativeThreadLink}=require("../dist-electron/shared/thread-link");
app.whenReady().then(async()=>{
 const target=JSON.parse(fs.readFileSync(path.join(profile,"prompt-target.json"),"utf8"));
 const id=target.thread?.id;if(typeof id!=="string")throw Error("No selected thread");
 const a=getAdapter();let valid=false;
 try{
  const result=await a.threadRead(id), link=result.thread?.link;
  valid=!!nativeThreadLink(link,id);
  const u=typeof link==="string"?new URL(link):null;
  fs.writeFileSync(out,JSON.stringify({ok:valid,hasLink:typeof link==="string",scheme:typeof link==="string"?(/^([a-z-]+):/.exec(link)?.[1]??null):null,waiting:Number(result.thread?.pendingRequestCount)>0,hosted:u?.origin==="https://app.t3.codes",routed:u?.pathname.startsWith("/threads/")}));
 }finally{await a.disconnect();}
 app.exit(valid?0:1);
}).catch(error=>{fs.writeFileSync(out,JSON.stringify({ok:false,error:String(error.message).replace(/https?:\/\/\S+|Bearer\s+\S+/gi,"[redacted]").slice(0,200)}));app.exit(1);});
