// Electron smoke test of the real composer with a fixture IPC server. No real prompts.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {app,BrowserWindow,ipcMain}=require("electron");
const output=process.argv.at(-1);
const pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(fn){
 for(let i=0;i<100;i++){if(await fn())return;await pause(40);}
 throw Error("Composer did not reach expected state");
}
app.whenReady().then(async()=>{
 let mode="quick", hides=[], pending, w;
 const fixture={
  mode:()=>mode,state:()=>({pinned:false,accelerator:"Alt+Space",shortcutReady:true,connection:"connected"}),
  target:()=>({thread:{id:"fixture",title:"Fixture"},projectId:"",model:""}),
  "save-target":()=>{}, "voice-ready":()=>false, height:()=>{}, select:()=>{},
  connect:()=>({features:{send:true,imageSend:true}}), hide:expected=>{hides.push(expected);},
  send:()=>new Promise((resolve,reject)=>{pending={resolve,reject};})
 };
 for(const [name,handler] of Object.entries(fixture))ipcMain.handle("companion:"+name,(_,...args)=>handler(...args));
 w=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,"../dist-electron/preload/index.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 const js=s=>w.webContents.executeJavaScript(s);
 const field="document.querySelector('textarea')";
 const value=()=>js(field+"?.value");
 const setMode=next=>{mode=next;w.webContents.send("companion:mode-changed",next);};
 const resetSend=async()=>{pending=null;await js(`(() => {const e=${field};Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,"fixture text");e.dispatchEvent(new Event("input",{bubbles:true}));})()`);await waitFor(async()=>await value()==="fixture text");await js("document.querySelector('button.primary').click()");await waitFor(()=>pending);};
 await w.loadFile(path.resolve(__dirname,"../dist/index.html"));
 await waitFor(()=>js("!!document.querySelector('[aria-label=\"Быстрое облачко T3\"]')"));
 await resetSend();
 assert.deepEqual(hides,[]);
 pending.reject(Error("Fixture network failure"));
 await waitFor(()=>js('document.body.innerText.includes("Fixture network failure")'));
 assert.equal(await value(),"fixture text");assert.deepEqual(hides,[]);
 await resetSend();
 pending.resolve({threadId:"fixture"});
 await waitFor(()=>hides.length===1);
 assert.deepEqual(hides,["quick"]);assert.equal(await value(),"");
 await resetSend();
 setMode("full");
 await waitFor(()=>js('!document.querySelector("main[aria-label]") && !!document.querySelector("textarea")'));
 pending.resolve({threadId:"fixture"});
 await waitFor(async()=>await value()==="");
 assert.deepEqual(hides,["quick"]);
 await resetSend();
 pending.resolve({threadId:"fixture"});
 await waitFor(async()=>await value()==="");
 assert.deepEqual(hides,["quick"]);
 fs.writeFileSync(output,JSON.stringify({ok:true,cases:4}));app.exit(0);
}).catch(e=>{fs.writeFileSync(output,JSON.stringify({ok:false,error:String(e.stack??e)}));app.exit(1);});
