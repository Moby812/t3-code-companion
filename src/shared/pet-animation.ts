export const ATLAS = {width:1536,height:2288,cellW:192,cellH:208,cols:8,rows:11} as const;
export const CLIPS = {
 idle:{row:0,count:6,frameMs:185}, right:{row:1,count:8,frameMs:82}, left:{row:2,count:8,frameMs:82},
 hello:{row:3,count:4,frameMs:132}, jump:{row:4,count:5,frameMs:112},
 error:{row:5,count:8,frameMs:126}, waiting:{row:6,count:6,frameMs:162},
 working:{row:7,count:6,frameMs:100}, review:{row:8,count:6,frameMs:152}
} as const;
export type Pose=keyof typeof CLIPS;
export const PAPERCLIP_CLIPS:Record<Pose,{row:number;count:number;frameMs:number}>={
 idle:{row:0,count:8,frameMs:210}, right:{row:1,count:8,frameMs:70},left:{row:2,count:8,frameMs:70},
 hello:{row:3,count:8,frameMs:75},jump:{row:4,count:8,frameMs:105},error:{row:5,count:8,frameMs:145},
 waiting:{row:6,count:8,frameMs:180},working:{row:7,count:8,frameMs:105},review:{row:8,count:8,frameMs:150}
};
export const OWL_CLIPS:Record<Pose,{row:number;count:number;frameMs:number}>={
 idle:{row:0,count:8,frameMs:185}, right:{row:1,count:8,frameMs:75},left:{row:2,count:8,frameMs:75},
 hello:{row:3,count:8,frameMs:75},jump:{row:4,count:8,frameMs:105},error:{row:5,count:8,frameMs:145},
 waiting:{row:6,count:8,frameMs:180},working:{row:7,count:8,frameMs:95},review:{row:8,count:8,frameMs:150}
};
export const GLADOS_CLIPS:Record<Pose,{row:number;count:number;frameMs:number}>={
 idle:{row:0,count:8,frameMs:185}, right:{row:1,count:8,frameMs:75},left:{row:2,count:8,frameMs:75},
 hello:{row:3,count:8,frameMs:80},jump:{row:4,count:8,frameMs:110},error:{row:5,count:8,frameMs:125},
 waiting:{row:6,count:8,frameMs:170},working:{row:7,count:8,frameMs:100},review:{row:8,count:8,frameMs:150}
};
export type PetFrame={pose:Pose;direction:number|null;generation:number};
export function direction(dx:number,dy:number):number|null{
 if(Math.hypot(dx,dy)<12)return null;
 return (Math.round(Math.atan2(dx,-dy)/(Math.PI/8))+16)%16;
}
function clip(pose:Pose,avatarId?:string){
 return (avatarId==="paperclip"?PAPERCLIP_CLIPS:avatarId==="owl"?OWL_CLIPS:avatarId==="glados"?GLADOS_CLIPS:CLIPS)[pose];
}

// Anchor each wake-up to the original clip start so late timers skip missed
// frames instead of accumulating drift. Static poses wait for a new event.
export function nextFrameDelay(frame:PetFrame,elapsed:number,reduce:boolean,avatarId?:string){
 if(reduce||(frame.pose==="idle"&&frame.direction!==null))return undefined;
 const {frameMs}=clip(frame.pose,avatarId);
 return Math.ceil(frameMs-Math.max(0,elapsed)%frameMs);
}
export function cell(frame:PetFrame,elapsed:number,reduce:boolean,avatarId?:string){
 if(frame.pose==="idle"&&frame.direction!==null&&!reduce){
  const n=frame.direction;
  return {row:9+Math.floor(n/8),col:n%8};
 }
 if(reduce)return {row:0,col:6};
 const spec=clip(frame.pose,avatarId);return {row:spec.row,col:Math.floor(Math.max(0,elapsed)/spec.frameMs)%spec.count};
}
