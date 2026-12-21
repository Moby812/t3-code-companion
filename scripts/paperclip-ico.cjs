// Rasterize each ICO size independently in Chromium, with no network access.
const {app,BrowserWindow,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'), sizes=[16,20,24,32,40,48,64,128,256];
const output=process.argv.at(-1);
async function run(){
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const src='data:image/svg+xml;base64,'+fs.readFileSync(path.join(root,'src/renderer/pet-assets/paperclip-icon.svg')).toString('base64');
 await win.loadURL('data:text/html,%3Cmeta%20charset=utf-8%3E');
 const data=await win.webContents.executeJavaScript(`(async()=>{const img=new Image();img.src=${JSON.stringify(src)};await img.decode();return ${JSON.stringify(sizes)}.map(size=>{const c=document.createElement('canvas');c.width=c.height=size;const ctx=c.getContext('2d');ctx.drawImage(img,0,0,size,size);return c.toDataURL();});})()`);
 const images=data.map(s=>Buffer.from(s.split(',')[1],'base64'));
 const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
 let off=header.length;
 for(let i=0;i<sizes.length;i++){const p=6+16*i,s=sizes[i];header[p]=header[p+1]=s%256;header.writeUInt16LE(1,p+4);header.writeUInt16LE(32,p+6);header.writeUInt32LE(images[i].length,p+8);header.writeUInt32LE(off,p+12);off+=images[i].length;}
 const target=path.join(root,'T3 Companion.ico');
 fs.writeFileSync(target,Buffer.concat([header,...images]));
 const png=nativeImage.createFromPath(target);
 if(png.isEmpty())throw Error('Windows failed to decode ICO');
 if(output.endsWith('.json'))fs.writeFileSync(output,JSON.stringify({ok:true,sizes}));
 win.destroy();
}
app.whenReady().then(run).then(()=>app.exit(0),e=>{if(output.endsWith('.json'))fs.writeFileSync(output,JSON.stringify({ok:false,error:String(e)}));app.exit(1);});

