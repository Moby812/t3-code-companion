// Real renderer smoke test; all actions are fixture callbacks, never real T3.
const {app,BrowserWindow,screen}=require("electron"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),os=require("os");
const {createTaskBubble}=require("../dist-electron/main/task-bubble");
const output=process.argv.at(-1),pause=ms=>new Promise(r=>setTimeout(r,ms));
app.setPath("userData",fs.mkdtempSync(path.join(os.tmpdir(),"t3-approval-smoke-")));
async function until(fn){for(let i=0;i<80;i++){const val=await fn();if(val)return val;await pause(40);}throw Error("Timed out");}
app.whenReady().then(async()=>{
 const area=screen.getPrimaryDisplay().workArea,anchor={x:area.x+200,y:area.y+350,width:119,height:129};
 const decisions=[],opened=[];let bubble;
 bubble=createTaskBubble(()=>anchor,async url=>{opened.push(url);},()=>{},async(rev,decision)=>{decisions.push([rev,decision]);bubble.updateApproval(null);});
 const destination="t3code://threads/fixture-env/fixture";
 bubble.update({kind:"waiting",text:"Ждёт ответа или подтверждения"},destination);
 const card={revision:3,threadTitle:"Пример запроса T3",label:"Выполнение команды",detail:"Прочитать файл конфигурации проекта\n\nGet-Content config.toml\n\nПричина: проверить параметры плагина.",busy:false};
 bubble.updateApproval(card);
 const win=await until(()=>BrowserWindow.getAllWindows().find(w=>w.isVisible()));
 const run=s=>win.webContents.executeJavaScript(s);
 await until(()=>run("!document.querySelector('.approval-card').hidden"));
 assert.equal(await run("document.querySelector('.task-card').hidden"),true);
 assert.equal(await run("document.querySelector('.approval-detail').textContent.includes('Get-Content config.toml')"),true);
 assert.equal(await run("document.querySelector('.approval-actions button:first-child').textContent"),"Разрешить один раз");
 assert.equal(win.isFocusable(),false);assert.equal(win.isAlwaysOnTop(),true);assert.ok(win.getBounds().y+win.getBounds().height<anchor.y);
 await pause(250);try{const png=await win.webContents.capturePage();if(!png.isEmpty())fs.writeFileSync(output.replace(/\.json$/,'.png'),png.toPNG());}catch{/* some GPU drivers cannot capture transparent fixture windows */}
 // Synthetic DOM click must not count as a user approval.
 await run("document.querySelector('.approval-actions button:first-child').click()");await pause(80);assert.equal(decisions.length,0);
 await run("window.cherepok.respondApproval(2,'accept').catch(()=>{})");assert.equal(decisions.length,0);
 await run("window.cherepok.respondApproval(3,'acceptAlways').catch(()=>{})");assert.equal(decisions.length,0);
 // Test the isolated IPC path; it cannot reach T3.
 await run("window.cherepok.respondApproval(3,'decline')");await until(()=>decisions.length===1);
 assert.deepEqual(decisions,[[3,"decline"]]);
 await until(()=>run("document.querySelector('.approval-card').hidden && !document.querySelector('.task-card').hidden"));
 await run("document.querySelector('.task-card').click()");await until(()=>opened.length===1);assert.deepEqual(opened,[destination]);
 bubble.updateApproval({...card,revision:4,busy:true});await until(()=>run("document.querySelector('.approval-actions button:first-child').disabled"));
 await run("window.cherepok.respondApproval(4,'accept').catch(()=>{})");assert.equal(decisions.length,1);
 bubble.close();fs.writeFileSync(output,JSON.stringify({ok:true,cases:7,preview:output.replace(/\.json$/,'.png')}));app.exit(0);
}).catch(e=>{fs.writeFileSync(output,JSON.stringify({ok:false,error:String(e.stack??e)}));app.exit(1);});