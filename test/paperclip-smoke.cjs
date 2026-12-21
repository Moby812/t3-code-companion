const {app,BrowserWindow,Tray,nativeImage}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const output=process.argv.at(-1), root=path.join(__dirname,'..');
const isolated=path.join(path.dirname(output),path.basename(output,'.json')+'-profile');
fs.mkdirSync(isolated,{recursive:true});
app.setPath('userData',isolated);
async function run(){
 const {listAvatars,currentAvatar,selectAvatar}=require('../dist-electron/main/avatar-library');
 const {loadTrayIcon}=require('../dist-electron/main/tray-icon');
 const clean=listAvatars();assert.equal(clean.selected,'paperclip');assert.equal(clean.items[0].id,'paperclip');assert.equal(currentAvatar().image,undefined);
 selectAvatar('skull');assert.equal(listAvatars().selected,'skull');
 const tray=new Tray(loadTrayIcon(root));
 try{assert.deepEqual(loadTrayIcon(root).toPNG(),nativeImage.createFromPath(path.join(root,'T3 Companion.ico')).toPNG());}finally{tray.destroy();}
 const name=fs.readdirSync(path.join(root,'dist/assets')).find(x=>/^paperclip-atlas-.*\.svg$/.test(x));assert.ok(name);
 const src='data:image/svg+xml;base64,'+fs.readFileSync(path.join(root,'dist/assets',name)).toString('base64');
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await win.loadURL('data:text/html,%3Cmeta%20charset=utf-8%3E');
 const r=await win.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src=${JSON.stringify(src)};await i.decode();const c=document.createElement('canvas');c.width=1536;c.height=2288;const g=c.getContext('2d');g.drawImage(i,0,0);let occupied=0;for(let n=0;n<88;n++){const {data}=g.getImageData(n%8*192,Math.floor(n/8)*208,192,208);if(data.some((x,j)=>j%4===3&&x>128))occupied++;}const p=document.createElement('canvas');p.width=192;p.height=208;p.getContext('2d').drawImage(c,0,0);const sheet=document.createElement("canvas");sheet.width=768;sheet.height=1144;sheet.getContext("2d").drawImage(c,0,0,768,1144);return {occupied,preview:p.toDataURL(),sheet:sheet.toDataURL()};})()`);
 assert.equal(r.occupied,88);fs.writeFileSync(output.replace(/\.json$/,'.png'),Buffer.from(r.preview.split(',')[1],'base64'));fs.writeFileSync(output.replace(/\.json$/, '-sheet.png'),Buffer.from(r.sheet.split(',')[1],'base64'));win.destroy();
 return {ok:true,occupied:r.occupied,existingSelectionPreserved:true};
}
app.whenReady().then(run).then(x=>{fs.writeFileSync(output,JSON.stringify(x));app.exit(0);},e=>{fs.writeFileSync(output,JSON.stringify({ok:false,error:String(e)}));app.exit(1);});

