const {app,BrowserWindow,ipcMain}=require("electron"),fs=require("fs"),path=require("path"),assert=require("node:assert/strict");const out=process.argv.at(-1),pause=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn){for(let i=0;i<80;i++){if(await fn())return;await pause(50);}throw Error("UI timeout");}
app.whenReady().then(async()=>{
 let saved={url:"http://localhost:3773/mcp",accelerator:"Alt+Space",pollMs:1500,autostart:false,transport:"mcp"};
 let updates=[],paired=false;
 const handlers={mode:()=>"full",state:()=>({pinned:false,accelerator:"Alt+Space",shortcutReady:true,connection:"connected"}),target:()=>({projectId:"",model:"",thread:null}),"save-target":()=>{},"switch-ready":()=>{},"voice-ready":()=>false,height:()=>{},connect:()=>({features:{}}),get:()=>saved,"event-mode":()=>paired?"live":"unpaired",save:(_e,next)=>{updates.push(next);saved=next;return saved;}};
 for(const [k,v] of Object.entries(handlers))ipcMain.handle("companion:"+k,v);
 const w=new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,"../dist-electron/preload/index.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 const run=s=>w.webContents.executeJavaScript(s);
 await w.loadFile(path.join(__dirname,"../dist/index.html"));await waitFor(()=>run('!!document.querySelector("[aria-label=Настройки]")'));await run('document.querySelector("[aria-label=Настройки]").click()');
 await waitFor(()=>run('!!document.querySelector("select[aria-label=\\"Протокол подключения\\"]")'));
 assert.equal(await run('document.querySelector("select[aria-label=\\"Протокол подключения\\"]").value'),'mcp');
 assert.equal(await run('document.body.innerText.includes("резерв при несовместимости")'),true);
 assert.equal(await run("Array.from(document.querySelectorAll('input')).some(e=>e.getAttribute('aria-label')==='MCP URL')"),true);
 assert.equal(await run("Array.from(document.querySelectorAll('input')).some(e=>e.getAttribute('aria-label')==='Опрос MCP')"),true);
 await run('(()=>{const e=document.querySelector("select[aria-label=\\"Протокол подключения\\"]");e.value="rpc";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await waitFor(()=>run('!!document.querySelector("[aria-label=\\"Ссылка RPC\\"]")'));assert.equal(await run('!!document.querySelector("[aria-label=\\"Bearer-токен\\"]")'),false);
 assert.equal(await run("Array.from(document.querySelectorAll('input')).some(e=>e.getAttribute('aria-label')==='MCP URL')"),false);
 assert.equal(await run("Array.from(document.querySelectorAll('input')).some(e=>e.getAttribute('aria-label')==='Опрос MCP')"),false);
 assert.equal(await run("Array.from(document.querySelectorAll('input')).some(e=>e.getAttribute('aria-label')==='Глобальный хоткей')"),true);
 await run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Сохранить").click()');
 await waitFor(()=>updates.length===1);assert.equal(saved.transport,"rpc");
 await run('(()=>{const e=document.querySelector("select[aria-label=\\"Протокол подключения\\"]");e.value="mcp";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await waitFor(()=>run('!!document.querySelector("[aria-label=\\"Bearer-токен\\"]")'));
 await run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Сохранить").click()');await waitFor(()=>updates.length===2);assert.equal(saved.transport,"mcp");
 fs.writeFileSync(out,JSON.stringify({ok:true,cases:2}));app.exit(0);
}).catch(e=>{fs.writeFileSync(out,JSON.stringify({ok:false,error:String(e.stack??e)}));app.exit(1);});