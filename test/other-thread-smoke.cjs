// Real packaged renderer + task surface, with a fixture API. No real prompts or personal thread titles.
const {app,BrowserWindow,ipcMain,screen}=require("electron"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const output=process.argv.at(-1),{createTaskBubble}=require("../dist-electron/main/task-bubble"),{OtherThreadFollow}=require("../dist-electron/shared/other-thread-follow");
app.setPath("userData",fs.mkdtempSync(path.join(os.tmpdir(),"t3-switch-smoke-")));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn){for(let i=0;i<100;i++){if(await fn())return;await pause(40);}throw Error("Timed out");}
app.whenReady().then(async()=>{
 let ready=false,selected="first",saved=null,decisions=[],w;
 const fixture={mode:()=>"quick",state:()=>({pinned:false,accelerator:"Alt+Space",shortcutReady:true,connection:"connected"}),target:()=>({thread:{id:"first",title:"Первый тред"},projectId:"first-project",model:""}),"save-target":v=>{saved=v;},"switch-ready":v=>{ready=v;},"voice-ready":()=>false,height:()=>{},select:v=>{selected=v;},connect:()=>({features:{send:true}})};
 for(const [name,handler] of Object.entries(fixture))ipcMain.handle("companion:"+name,(_,...args)=>handler(...args));
 w=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,"../dist-electron/preload/index.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 await w.loadFile(path.resolve(__dirname,"../dist/index.html"));await waitFor(()=>ready&&saved?.thread?.id==="first");
 const area=screen.getPrimaryDisplay().workArea,anchor={x:area.x+280,y:area.y+260,width:119,height:129},other=new OtherThreadFollow();
 let bubble=createTaskBubble(()=>anchor,undefined,(rev,accept)=>{
  decisions.push(accept);const target=other.decide(rev,accept,selected,Date.now(),ready);
  if(target)w.webContents.send("companion:switch-thread",target);
 });
 const fresh=(id,run)=>{other.observe({threads:[{threadId:id,projectId:"vk-plugin",title:"Исправление воспроизведения VK Music",status:"running",latestRunId:run}]});return other.current(selected,Date.now(),ready,()=> "yajarvis-plugin-vkpymusic");};
 bubble.update({kind:"running",text:"Работает · 00:12"});
 bubble.updateOffer(fresh("second","r1"));
 const b=await (async()=>{let b;await waitFor(()=>{b=BrowserWindow.getAllWindows().find(v=>v!==w&&v.isVisible());return b;});return b;})();
 const js=code=>b.webContents.executeJavaScript(code),visible=()=>js("!document.querySelector('.switch-card').hidden");
 await waitFor(visible);assert.equal(b.isFocusable(),false);assert.equal(b.isAlwaysOnTop(),true);assert.ok(b.getBounds().y+b.getBounds().height<anchor.y);
 assert.equal(await js("document.querySelector('.switch-card strong').textContent"),"В другом треде идёт работа");
 assert.equal(await js("document.querySelectorAll('.switch-card .switch-actions button').length"),2);
 await pause(120);const png=await b.webContents.capturePage();assert.ok(!png.isEmpty());fs.writeFileSync(output.replace(/\.json$/,'.png'),png.toPNG());
 assert.equal(selected,"first");await js("document.querySelector('.switch-card .switch-actions button:last-child').click()");await waitFor(()=>decisions.length===1);assert.equal(selected,"first");assert.equal(decisions[0],false);
 await waitFor(async()=>!(await visible()));assert.equal(await js("document.querySelector('.task-card').hidden"),false);
 bubble.updateOffer(fresh("second","r2"));await waitFor(visible);await js("document.querySelector('.switch-card .switch-actions button:first-child').click()");await waitFor(()=>selected==="second"&&saved.thread.id==="second"&&saved.projectId==="vk-plugin");
 assert.equal(decisions[1],true);assert.equal(await w.webContents.executeJavaScript("document.body.innerText.includes('Исправление воспроизведения VK Music')"),true);
 // A late event delivered after the user drafts text must not change the destination.
 await w.webContents.executeJavaScript(`(()=>{const e=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'not yet sent');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await waitFor(()=>!ready);
 w.webContents.send("companion:switch-thread",{id:"third",projectId:"elsewhere",title:"Unexpected"});await pause(200);assert.equal(selected,"second");assert.equal(await w.webContents.executeJavaScript("document.querySelector('textarea').value"),"not yet sent");
 bubble.updateOffer({revision:99,title:"Timeout",project:"",waiting:false,expiresAt:Date.now()+350});await waitFor(visible);await waitFor(async()=>!(await visible()));assert.equal(decisions.length,2);
 bubble.close();w.destroy();fs.writeFileSync(output,JSON.stringify({ok:true,cases:["switch","dismiss","expire","draft guard","topmost","status restored"],screenshot:output.replace(/\.json$/,'.png')}));app.exit(0);
}).catch(e=>{fs.writeFileSync(output,JSON.stringify({ok:false,error:String(e.stack??e)}));app.exit(1);});
