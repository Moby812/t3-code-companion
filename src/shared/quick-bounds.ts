type Rect={x:number;y:number;width:number;height:number};
export function quickBounds(anchor:Rect,area:Rect,wantedHeight:number):Rect{
 const margin=8,gap=8;
 const width=Math.min(374,Math.max(1,area.width-2*margin)),height=Math.min(wantedHeight,Math.max(1,area.height-2*margin));
 const clamp=(n:number,lo:number,hi:number)=>Math.round(Math.max(lo,Math.min(n,hi)));
 const top=anchor.y-gap-height,below=anchor.y+anchor.height+gap;
 const roomAbove=anchor.y-area.y,roomBelow=area.y+area.height-anchor.y-anchor.height;
 const y=top>=area.y+margin||roomAbove>=roomBelow?top:below;
 return {x:clamp(anchor.x+anchor.width/2-width/2,area.x+margin,area.x+area.width-margin-width),y:clamp(y,area.y+margin,area.y+area.height-margin-height),width,height};
}

/** Full panel stays on the avatar's monitor and reserves room for the expanded view. */
export function fullPetBounds(anchor:Rect,area:Rect,wantedHeight:number):Rect{
 const margin=8,gap=10;
 const width=Math.min(680,Math.max(1,area.width-margin*2)),height=Math.min(wantedHeight,Math.max(1,area.height-margin*2));
 const expanded=Math.min(560,Math.max(1,area.height-margin*2));
 const clamp=(n:number,lo:number,hi:number)=>Math.round(Math.max(lo,Math.min(n,hi)));
 const left=anchor.x-area.x-margin,right=area.x+area.width-margin-(anchor.x+anchor.width);
 const above=anchor.y-area.y-margin,below=area.y+area.height-margin-(anchor.y+anchor.height);
 let x=anchor.x+(anchor.width-width)/2,y=anchor.y-gap-height;
 if(above>=expanded+gap){/* keep lower edge adjacent */}
 else if(below>=expanded+gap)y=anchor.y+anchor.height+gap;
 else if(Math.max(left,right)>=width+gap){
  x=right>=left?anchor.x+anchor.width+gap:anchor.x-gap-width;
  y=anchor.y+(anchor.height-height)/2;
 }else if(below>above)y=anchor.y+anchor.height+gap;
 return {x:clamp(x,area.x+margin,area.x+area.width-margin-width),y:clamp(y,area.y+margin,area.y+area.height-margin-height),width,height};
}
