// Native Windows tray smoke test with the actual icon and no T3 connection.
const {app,Tray,nativeImage}=require("electron");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const out=process.argv.at(-1), root=process.argv.at(-2);
app.whenReady().then(()=>{
 const {loadTrayIcon}=require("../dist-electron/main/tray-icon");
 const icon=loadTrayIcon(root), exact=nativeImage.createFromPath(path.join(root,"T3 Companion.ico"));
 assert.equal(exact.isEmpty(),false);
 assert.deepEqual(icon.toPNG(),exact.toPNG());
 const tray=new Tray(icon);
 try{tray.setToolTip("T3 Companion · Подключено");assert.equal(tray.isDestroyed(),false);}
 finally{tray.destroy();}
 fs.writeFileSync(out,JSON.stringify({ok:true,size:icon.getSize()}));app.exit(0);
}).catch(error=>{fs.writeFileSync(out,JSON.stringify({ok:false,error:String(error.message)}));app.exit(1);});
