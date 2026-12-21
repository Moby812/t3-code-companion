// Run with the local Electron executable. Uses fixtures only; no T3 access.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {app,BrowserWindow,screen}=require("electron");
const {createTaskBubble}=require("../dist-electron/main/task-bubble");
const {TaskFollow}=require("../dist-electron/shared/task-follow");
const output=process.argv.at(-1);
app.setPath("userData",fs.mkdtempSync(path.join(os.tmpdir(),"t3-task-smoke-")));
const pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(fn){
 for(let i=0;i<60;i++){const value=await fn();if(value)return value;await pause(50);}
 throw Error("Status surface did not reach expected state");
}
app.whenReady().then(async()=>{
 const area=screen.getPrimaryDisplay().workArea;
 const anchor={x:area.x+130,y:area.y+230,width:119,height:129};
 const opened=[];
 const bubble=createTaskBubble(()=>anchor,async url=>{opened.push(url);});
 const task=new TaskFollow();task.select("fixture");task.sent("fixture","run");
 const command={thread:{latestRunId:"run",activeRunId:"run",status:"running"},recentRuns:[{runId:"run",status:"running",startedAt:new Date(Date.now()-8000).toISOString()}]};
 task.present(command,{items:[{runId:"run",sourceThreadId:"fixture",status:"running",type:"command_execution",commandInput:"Get-Content fixture.txt"}]},Date.now());
 bubble.update(task.current(Date.now()));
 const win=await waitFor(()=>BrowserWindow.getAllWindows().find(w=>w.isVisible()));
 const read=()=>win.webContents.executeJavaScript("document.querySelector('.task-card')?.innerText");
 await waitFor(async()=>await read()==="Выполняет Get-Content…");
 assert.equal(win.isFocusable(),false);
 assert.equal(win.isAlwaysOnTop(),true);
 assert.ok(win.getBounds().y+win.getBounds().height<anchor.y);
 task.present(command,{items:[{runId:"run",sourceThreadId:"fixture",status:"running",type:"reasoning"}]},Date.now());
 bubble.update(task.current(Date.now()));
 await waitFor(async()=>await read()==="Думает…");
 task.present(command,{items:[{runId:"run",sourceThreadId:"fixture",status:"running",type:"command_execution",commandInput:"npm run build"}]},Date.now());
 bubble.update(task.current(Date.now()));
 await waitFor(async()=>await read()==="Собирает проект (npm)…");
 task.present(command,undefined,Date.now());bubble.update(task.current(Date.now()));
 const first=await waitFor(async()=>{const label=await read();return /^Работает · \d\d:\d\d$/.test(label)?label:null;});
 await waitFor(async()=>{const label=await read();return label!==first&&label.startsWith("Работает · ");});
 const destination="t3code://threads/fixture-env/fixture";
 bubble.update({kind:"waiting",text:"Ждёт ответа или подтверждения"},destination);
 await waitFor(()=>win.webContents.executeJavaScript("document.querySelector('.task-card:enabled') !== null"));
 assert.equal(win.isFocusable(),false);
 await win.webContents.executeJavaScript("document.querySelector('.task-card').click()");
 await waitFor(()=>opened.length===1);
 assert.deepEqual(opened,[destination]);
 // Suppressed or non-waiting surfaces cannot open anything, even with a stale revision.
 bubble.suppress(true);
 await win.webContents.executeJavaScript("document.querySelector('.task-card').click()");
 await pause(100);assert.equal(opened.length,1);
 bubble.suppress(false);
 task.present({thread:{latestRunId:"run",status:"completed"},recentRuns:[{runId:"run",status:"completed"}]},undefined,Date.now());
 bubble.update(task.current(Date.now()));
 await waitFor(async()=>await read()==="Задача завершена");
 assert.equal(await win.webContents.executeJavaScript("document.querySelector('.task-card').disabled"),true);
 assert.equal(opened.length,1);
 bubble.suppress(true);assert.equal(win.isVisible(),false);
 bubble.close();
 fs.writeFileSync(output,JSON.stringify({ok:true,states:["running","completed"],topmost:true,focusable:false}));app.exit(0);
}).catch(e=>{fs.writeFileSync(output,JSON.stringify({ok:false,error:String(e)}));app.exit(1);});
