// Read only: verify the active-list schema against the local T3 server; save counts, not user data.
const {app}=require("electron"),fs=require("node:fs"),path=require("node:path");
const out=process.argv.at(-1);app.setPath("userData",process.argv.at(-2));
const {getAdapter}=require("../dist-electron/main/mcp-session");
app.whenReady().then(async()=>{const a=getAdapter();try{const r=await a.activeThreads();const threads=r.threads;const valid=Array.isArray(threads)&&threads.every(t=>["preparing","queued","starting","running","waiting"].includes(t.status));fs.writeFileSync(out,JSON.stringify({ok:valid,count:threads.length}));app.exit(valid?0:1);}finally{await a.disconnect();}}).catch(e=>{fs.writeFileSync(out,JSON.stringify({ok:false,error:String(e.message).replace(/https?:\/\/\S+|Bearer\s+\S+/gi,"[redacted]").slice(0,200)}));app.exit(1);});
