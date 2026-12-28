const {app,BrowserWindow}=require("electron");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const out=process.argv.at(-1), root=path.join(__dirname,"..");
const profile=path.join(path.dirname(out),"glados-render-test-profile");
fs.mkdirSync(profile,{recursive:true});app.setPath("userData",profile);
(async()=>{
 await app.whenReady();
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const src="data:image/svg+xml;base64,"+fs.readFileSync(path.join(root,"src/renderer/pet-assets/glados-atlas.svg")).toString("base64");
 await win.loadURL("data:text/html,%3Cmeta%20charset=utf-8%3E");
 const result=await win.webContents.executeJavaScript(`(async()=>{
  const img=new Image();img.src=${JSON.stringify(src)};await img.decode();
  const a=document.createElement("canvas");a.width=img.width;a.height=img.height;const g=a.getContext("2d",{willReadFrequently:true});g.drawImage(img,0,0);
  const bounds=[],unique=[];let total=0;
  for(let r=0;r<11;r++){const hashes=new Set();for(let c=0;c<8;c++){let minX=192,minY=208,maxX=-1,maxY=-1,n=0,h=2166136261;const {data}=g.getImageData(c*192,r*208,192,208);
    for(let y=0;y<208;y++)for(let x=0;x<192;x++){const i=(y*192+x)*4;for(let j=0;j<4;j++)h=Math.imul(h^data[i+j],16777619)>>>0;if(data[i+3]>35){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);n++;}}
    if(n>1500)total++;bounds.push({r,c,minX,minY,maxX,maxY,n});hashes.add(h);
  }unique.push(hashes.size);}
  const c=document.createElement("canvas");c.width=900;c.height=990;const x=c.getContext("2d");
  x.fillStyle="#181d22";x.fillRect(0,0,900,990);x.textAlign="left";x.font="700 33px Segoe UI";x.fillStyle="#f2f5f7";x.fillText("GLaDOS",34,55);x.font="16px Segoe UI";x.fillStyle="#9aa7b2";x.fillText("Девять состояний · оригинальная векторная раскадровка",35,84);
  const cells=[[0,0,"Покой"],[3,3,"Приветствие"],[4,3,"Торт (победа)"],[1,2,"Бег вправо"],[2,2,"Бег влево"],[5,3,"Нейротоксин"],[6,3,"Ожидание"],[7,2,"Работа"],[8,3,"Просмотр (Куб)"]];
  for(let i=0;i<cells.length;i++){const [r,col,label]=cells[i],px=30+(i%3)*290,py=110+Math.floor(i/3)*280;x.fillStyle="#242b33";x.beginPath();x.roundRect(px,py,260,256,20);x.fill();x.strokeStyle="#3a4550";x.lineWidth=1.5;x.stroke();x.drawImage(a,col*192,r*208,192,208,px+25,py+5,210,228);x.fillStyle="#e6edf2";x.font="600 18px Segoe UI";x.textAlign="center";x.fillText(label,px+130,py+244);}
  return {total,unique,bounds,preview:c.toDataURL("image/png")};
 })()`);
 assert.equal(result.total,88);assert.equal(result.unique.length,11);assert.ok(result.unique.every(x=>x>=6),JSON.stringify(result.unique));assert.ok(result.bounds.every(b=>b.minX>1&&b.minY>1&&b.maxX<190&&b.maxY<206),JSON.stringify(result.bounds.filter(b=>b.minX<=1||b.minY<=1||b.maxX>=190||b.maxY>=206)));
 fs.writeFileSync(out,Buffer.from(result.preview.split(",")[1],"base64"));const data={ok:true,total:result.total,unique:result.unique,minMargin:Math.min(...result.bounds.map(b=>Math.min(b.minX,b.minY,191-b.maxX,207-b.maxY)))};fs.writeFileSync(out.replace(/\.png$/, ".json"),JSON.stringify(data));win.destroy();app.exit(0);
})().catch(e=>{fs.writeFileSync(out.replace(/\.png$/, ".json"),JSON.stringify({ok:false,error:String(e)}));app.exit(1);});
