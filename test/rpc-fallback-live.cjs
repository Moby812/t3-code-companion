const {app}=require("electron"),fs=require("fs");
const out=process.argv.at(-1),profile=process.argv.at(-2);
app.setPath("userData",profile);
const session=require("../dist-electron/main/mcp-session");
app.whenReady().then(async()=>{
 try{const settings=session.currentSettings();if(settings.transport!=="mcp")throw Error("Current transport is not MCP; no live fallback test performed.");const result=await session.probe();fs.writeFileSync(out,JSON.stringify({ok:true,transport:settings.transport,projects:result.projects,threads:result.threads,features:result.features}));await session.getAdapter().disconnect();app.exit(0);}
 catch(e){fs.writeFileSync(out,JSON.stringify({ok:false,error:String(e?.message??e).replace(/https?:\/\/\S+|Bearer\s+\S+/gi,"[redacted]").slice(0,200)}));app.exit(1);}
});