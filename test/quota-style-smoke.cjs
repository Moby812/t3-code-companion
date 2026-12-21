const {app,BrowserWindow}=require("electron"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict");
const out=process.argv.at(-1);app.setPath("userData",fs.mkdtempSync(path.join(os.tmpdir(),"t3-quota-style-")));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({width:290,height:126,show:false,focusable:false,skipTaskbar:true,frame:false,transparent:true,webPreferences:{preload:path.resolve(__dirname,"../dist-electron/preload/pet.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 await w.loadFile(path.resolve(__dirname,"../dist/pet.html"),{query:{surface:"limits"}});
 const now=Date.now();
 w.webContents.send("pet:quota",{title:"Codex - Лимиты",rows:[{label:"session",left:93,minutes:300,resetAt:new Date(now+229*60000).toISOString()},{label:"weekly",left:83,minutes:10080,resetAt:new Date(now+(6*24+3)*3600000).toISOString()}]});
 w.showInactive();await new Promise(r=>setTimeout(r,250));
 const result=await w.webContents.executeJavaScript(`(()=>{const card=document.querySelector('.quota-card'),bars=[...document.querySelectorAll('progress')],marks=[...document.querySelectorAll('.quota-time-marker')];return {border:getComputedStyle(card).borderTopColor,accent:getComputedStyle(card.querySelector('strong')).color,amount:getComputedStyle(card.querySelector('.quota-row b')).color,reset:getComputedStyle(card.querySelector('.quota-row span')).color,values:bars.map(b=>b.value),markers:marks.map(m=>!m.hidden),text:card.innerText};})()`);
 assert.equal(result.border,"rgb(104, 134, 176)");assert.equal(result.accent,"rgb(168, 199, 255)");assert.equal(result.amount,"rgb(244, 244, 245)");assert.equal(result.reset,"rgb(244, 244, 245)");assert.deepEqual(result.values,[93,83]);assert.deepEqual(result.markers,[true,true]);
 const img=await w.webContents.capturePage();assert.ok(!img.isEmpty());fs.writeFileSync(out.replace(/\.json$/,'.png'),img.toPNG());fs.writeFileSync(out,JSON.stringify({ok:true,...result}));w.destroy();app.exit(0);
}).catch(e=>{fs.writeFileSync(out,JSON.stringify({ok:false,error:String(e.stack??e)}));app.exit(1);});