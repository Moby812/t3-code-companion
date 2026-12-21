export function taskElapsed(start:number,now:number):string{
 const total=Math.max(0,Math.floor((now-start)/1000));
 const pad=(n:number)=>String(n).padStart(2,"0");
 const hours=Math.floor(total/3600),minutes=Math.floor(total/60)%60,seconds=total%60;
 return (hours?hours+":":"")+pad(minutes)+":"+pad(seconds);
}
