export function quotaCountdown(resetAt:string|null,minutes?:number,now=Date.now()):{label:string;timeLeftPercent:number|null;expired:boolean}{
 const end=resetAt===null?NaN:Date.parse(resetAt);
 if(!Number.isFinite(end))return {label:"сброс не указан",timeLeftPercent:null,expired:false};
 const left=end-now;
 if(left<=0)return {label:"жду обновления",timeLeftPercent:0,expired:true};
 const timeLeftPercent=typeof minutes==="number"&&minutes>0&&Number.isFinite(minutes)?Math.min(100,100*left/(minutes*60000)):null;
 const seconds=Math.ceil(left/1000);
 const wholeMinutes=Math.floor(seconds/60),days=Math.floor(wholeMinutes/1440),hours=Math.floor(wholeMinutes/60)%24,mins=wholeMinutes%60;
 const d=days?days+" д"+(hours?" "+hours+" ч":""):hours?hours+" ч"+(mins?" "+mins+" мин":""):mins?mins+" мин":seconds+" сек";
 return {label:"через "+d,timeLeftPercent,expired:false};
}
