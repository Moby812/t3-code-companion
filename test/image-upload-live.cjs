// Optional smoke test: upload/discard a synthetic PNG on the configured loopback server.
// Does not send a prompt, create/modify any thread, or print an upload URL or credential.
const {app}=require("electron");
const fs=require("node:fs");
const path=require("node:path");
const out=process.argv.at(-1), profile=process.argv.at(-2);
app.setPath("userData",profile);
const {getAdapter}=require("../dist-electron/main/mcp-session");
const {checkedImages}=require("../dist-electron/main/image-uploads");
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=","base64");
app.whenReady().then(async()=>{
 const a=getAdapter(), ids=[];
 try{
  await a.connect();
  const features=a.features();
  if(!features.imageSend||!features.imageLaunch||!features.discardImage)throw Error("Installed server did not advertise image upload, send and discard.");
  try{await a.uploadImage(checkedImages([{name:"companion-test-pixel.png",mimeType:"image/png",bytes:png}])[0],ids);}
  finally{for(const attachmentId of ids)await a.invoke("discardImage",{attachmentId});}
  fs.writeFileSync(out,JSON.stringify({ok:true,uploaded:true,discarded:true,newThread:true,existingThread:true}));
 }finally{await a.disconnect();}
 app.exit(0);
}).catch(error=>{fs.writeFileSync(out,JSON.stringify({ok:false,error:String(error.message).replace(/https?:\/\/\S+|Bearer\s+\S+/gi,"[redacted]").slice(0,300)}));app.exit(1);});
