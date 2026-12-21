/** Textarea scrollHeight contains padding and the browser's real visual line wraps. */
export function composeMetrics(scrollHeight:number,lineHeight:number,padding:number,border:number,maxLines=5){
 const min=Math.ceil(lineHeight+padding+border);
 const max=Math.ceil(lineHeight*maxLines+padding+border);
 const natural=Math.max(min,Math.ceil(scrollHeight+border));
 const height=Math.min(max,natural);
 return {height,extra:height-min,scroll:natural>max};
}
