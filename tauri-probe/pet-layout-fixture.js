// Run only in the hidden native test window, never in the interactive pet.
(()=>{
 const canvas=document.querySelector('canvas');
 const rect=()=>{const r=canvas.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
 const within=r=>r.x>=-.5&&r.y>=-.5&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5&&Math.abs(r.width-innerWidth)<1&&Math.abs(r.height-innerHeight)<1;
 function run(){
  if(!innerWidth||!innerHeight){setTimeout(run,100);return;}
  const fixed=rect();const fit=getComputedStyle(canvas).objectFit;
  // Recreate the old layout without touching the actual sprite or window size.
  canvas.style.position='static';canvas.style.minHeight='auto';canvas.style.minWidth='auto';
  const previous=rect();canvas.style.removeProperty('position');canvas.style.removeProperty('min-height');canvas.style.removeProperty('min-width');
  const restored=rect();
  window.__TAURI__.core.invoke('platform_fixture_report',{report:{headless:true,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},fixed,previous,restored,objectFit:fit,bitmap:{width:canvas.width,height:canvas.height},ok:within(fixed)&&within(restored)&&fit==='contain'&&canvas.width===192&&canvas.height===208}});
 }
 window.addEventListener('load',()=>setTimeout(run,100),{once:true});
})();