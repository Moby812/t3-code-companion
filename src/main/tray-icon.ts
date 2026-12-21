import {nativeImage} from "electron";
import {join} from "node:path";

export function loadTrayIcon(appPath:string){
 const icon=nativeImage.createFromPath(join(appPath,"T3 Companion.ico"));
 if(!icon.isEmpty())return icon;
 // Corrupted or incomplete installations still have a tray menu.
 const pixel=Buffer.alloc(16*16*4);
 for(let y=1;y<15;y++)for(let x=1;x<15;x++){
  if((x-7.5)**2+(y-7.5)**2>46)continue;
  const i=(y*16+x)*4;pixel[i]=155;pixel[i+1]=142;pixel[i+2]=135;pixel[i+3]=255;
 }
 return nativeImage.createFromBitmap(pixel,{width:16,height:16,scaleFactor:1});
}
