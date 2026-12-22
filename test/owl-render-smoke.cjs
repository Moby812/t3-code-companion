const {app,BrowserWindow}=require("electron");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const out=process.argv.at(-1), root=path.join(__dirname,"..");
const profile=path.join(path.dirname(out),"owl-render-test-profile");
fs.mkdirSync(profile,{recursive:true});app.setPath("userData",profile);
(async()=>{
 await app.whenReady();
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 const src="data:image/svg+xml;base64,"+fs.readFileSync(path.join(root,"src/renderer/pet-assets/owl-atlas.svg")).toString("base64");
 await win.loadURL("data:text/html,%3Cmeta%20charset=utf-8%3E");
 const result=await win.webContents.executeJavaScript(`(async()=>{
  const img=new Image();img.src=${JSON.stringify(src)};await img.decode();
  const a=document.createElement("canvas");a.width=img.width;a.height=img.height;const g=a.getContext("2d",{willReadFrequently:true});g.drawImage(img,0,0);
  const bounds=[],unique=[];let total=0;
  for(let r=0;r<11;r++){const hashes=new Set();for(let c=0;c<8;c++){let minX=192,minY=208,maxX=-1,maxY=-1,n=0,h=2166136261;const {data}=g.getImageData(c*192,r*208,192,208);
    for(let y=0;y<208;y++)for(let x=0;x<192;x++){const i=(y*192+x)*4;for(let j=0;j<4;j++)h=Math.imul(h^data[i+j],16777619)>>>0;if(data[i+3]>35){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);n++;}}
    if(n>2000)total++;bounds.push({r,c,minX,minY,maxX,maxY,n});hashes.add(h);
  }unique.push(hashes.size);}
  const c=document.createElement("canvas");c.width=900;c.height=990;const x=c.getContext("2d");
  x.fillStyle="#eef2ea";x.fillRect(0,0,900,990);x.textAlign="left";x.font="700 33px Segoe UI";x.fillStyle="#29442b";x.fillText("Совёнок Duo",34,55);x.font="16px Segoe UI";x.fillStyle="#647966";x.fillText("Девять состояний · оригинальная векторная раскадровка",35,84);
  const cells=[[0,0,"Покой"],[3,3,"Приветствие"],[4,4,"Мышцы"],[1,2,"Бег вправо"],[2,2,"Бег влево"],[5,3,"Ошибка"],[6,4,"Ожидание"],[7,2,"Работа"],[8,3,"Просмотр"]];
  for(let i=0;i<cells.length;i++){const [r,col,label]=cells[i],px=30+(i%3)*290,py=110+Math.floor(i/3)*280;x.fillStyle="#ffffff";x.beginPath();x.roundRect(px,py,260,256,20);x.fill();x.strokeStyle="#dce8d9";x.lineWidth=1.5;x.stroke();x.drawImage(a,col*192,r*208,192,208,px+25,py+5,210,228);x.fillStyle="#354e39";x.font="600 18px Segoe UI";x.textAlign="center";x.fillText(label,px+130,py+244);}
  const strip=document.createElement("canvas");strip.width=900;strip.height=365;const q=strip.getContext("2d");q.fillStyle="#eef2ea";q.fillRect(0,0,900,365);q.fillStyle="#29442b";q.font="700 30px Segoe UI";q.fillText("Ожидание · Duo",32,50);q.font="16px Segoe UI";q.fillStyle="#647966";q.fillText("Опускает очки, смотрит поверх оправы и поднимает обратно",32,79);const states=[[0,"В очках"],[4,"Требовательный взгляд"],[6,"Поднимает очки"]];
  for(let i=0;i<states.length;i++){const [col,label]=states[i],px=30+i*290;q.fillStyle="#ffffff";q.beginPath();q.roundRect(px,100,260,245,20);q.fill();q.strokeStyle="#dce8d9";q.stroke();q.drawImage(a,col*192,6*208,192,208,px+25,100,210,228);q.textAlign="center";q.fillStyle="#354e39";q.font="600 17px Segoe UI";q.fillText(label,px+130,330);}
  const error=document.createElement("canvas");error.width=900;error.height=365;const e=error.getContext("2d");e.fillStyle="#eef2ea";e.fillRect(0,0,900,365);e.fillStyle="#29442b";e.font="700 30px Segoe UI";e.fillText("Ошибка · Duo",32,50);e.font="16px Segoe UI";e.fillStyle="#647966";e.fillText("Мультяшная реакция на ошибку · без выстрела",32,79);const errStates=[[0,"Поднимает"],[3,"Целится"],[6,"Опускает"]];
  for(let i=0;i<errStates.length;i++){const [col,label]=errStates[i],px=30+i*290;e.fillStyle="#ffffff";e.beginPath();e.roundRect(px,100,260,245,20);e.fill();e.strokeStyle="#dce8d9";e.stroke();e.drawImage(a,col*192,5*208,192,208,px+25,100,210,228);e.textAlign="center";e.fillStyle="#354e39";e.font="600 17px Segoe UI";e.fillText(label,px+130,330);}
  const winPose=document.createElement("canvas");winPose.width=900;winPose.height=365;const m=winPose.getContext("2d");m.fillStyle="#eef2ea";m.fillRect(0,0,900,365);m.fillStyle="#29442b";m.font="700 30px Segoe UI";m.fillText("Победа · Duo",32,50);m.font="16px Segoe UI";m.fillStyle="#647966";m.fillText("Показывает мышцы вместо прыжка",32,79);const flexStates=[[0,"Разминка"],[4,"Победная поза"],[6,"Опускает крылья"]];
  for(let i=0;i<flexStates.length;i++){const [col,label]=flexStates[i],px=30+i*290;m.fillStyle="#ffffff";m.beginPath();m.roundRect(px,100,260,245,20);m.fill();m.strokeStyle="#dce8d9";m.stroke();m.drawImage(a,col*192,4*208,192,208,px+25,100,210,228);m.textAlign="center";m.fillStyle="#354e39";m.font="600 17px Segoe UI";m.fillText(label,px+130,330);}
  return {total,unique,bounds,preview:c.toDataURL("image/png"),waiting:strip.toDataURL("image/png"),error:error.toDataURL("image/png"),winPose:winPose.toDataURL("image/png")};
 })()`);
 assert.equal(result.total,88);assert.equal(result.unique.length,11);assert.ok(result.unique.every(x=>x>=5),JSON.stringify(result.unique));assert.ok(result.bounds.every(b=>b.minX>1&&b.minY>1&&b.maxX<190&&b.maxY<206),JSON.stringify(result.bounds.filter(b=>b.minX<=1||b.minY<=1||b.maxX>=190||b.maxY>=206)));
 fs.writeFileSync(out,Buffer.from(result.preview.split(",")[1],"base64"));fs.writeFileSync(out.replace(/\.png$/, "-waiting.png"),Buffer.from(result.waiting.split(",")[1],"base64"));fs.writeFileSync(out.replace(/\.png$/, "-error.png"),Buffer.from(result.error.split(",")[1],"base64"));fs.writeFileSync(out.replace(/\.png$/, "-success.png"),Buffer.from(result.winPose.split(",")[1],"base64"));const data={ok:true,total:result.total,unique:result.unique,minMargin:Math.min(...result.bounds.map(b=>Math.min(b.minX,b.minY,191-b.maxX,207-b.maxY)))};fs.writeFileSync(out.replace(/\.png$/, ".json"),JSON.stringify(data));win.destroy();app.exit(0);
})().catch(e=>{fs.writeFileSync(out.replace(/\.png$/, ".json"),JSON.stringify({ok:false,error:String(e)}));app.exit(1);});