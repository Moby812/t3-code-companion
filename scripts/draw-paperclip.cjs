// Original vector artwork. No Microsoft Office or clippy.js sprites.
const fs=require('node:fs'),path=require('node:path');
const defs=`<defs>
<linearGradient id="wire" x1="0" x2="1" y1=".1" y2=".9" objectBoundingBox=""><stop stop-color="#f4f6f7"/><stop offset=".19" stop-color="#929ba2"/><stop offset=".32" stop-color="#e7ebee"/><stop offset=".40" stop-color="#ffffff"/><stop offset=".54" stop-color="#b8c0c6"/><stop offset=".73" stop-color="#68727b"/><stop offset=".86" stop-color="#a8b1b8"/><stop offset="1" stop-color="#e0e4e6"/></linearGradient>
<radialGradient id="eye" cx=".35" cy=".29" r=".75"><stop stop-color="#fff"/><stop offset=".76" stop-color="#f2f3f4"/><stop offset="1" stop-color="#b4b9bd"/></radialGradient>
<linearGradient id="badge" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#454b50"/><stop offset="1" stop-color="#1b2024"/></linearGradient>
</defs>`.replace(' objectBoundingBox=""','');
const rect=(x,y,w,h,r,fill)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const dot=(x,y,r,fill)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const line=(d,stroke,w)=>`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
function face(lookX=0,lookY=0,{tilt=0,lift=0,blink=1,brow=0,squash=1,bend=0,spread=0,wave=0,scratch=0,write=0,headset=0,orbit=0,lookLid=1,asym=0}={}){
 const b=bend, sp=spread, e=0.57*b, top=24+orbit*12;
 // The upper loop and free end flex around the planted lower loop; the eyes ride the same head coordinates.
 const outerBase="M"+(66+e)+" 110 C"+(66+e)+" 99 "+(66+b-sp)+" 78 "+(66+b-sp)+" 62 C"+(66+b-sp)+" 40 "+(79+b-sp)+" "+top+" "+(97+b)+" "+top+" C"+(116+b+sp)+" "+top+" "+(129+b+sp)+" 39 "+(129+b+sp)+" 60 C"+(129+b+sp)+" 90 "+(129+sp)+" 119 "+(129+sp)+" 146 C"+(129+sp)+" 171 "+(116+sp/3)+" 188 95 188 C"+(71-sp/3)+" 188 "+(55-sp)+" 170 "+(55-sp)+" 145 C"+(55-sp)+" 130 "+(55-sp-wave*0.55)+" "+(118-wave*.22)+" "+(55-sp-wave)+" "+(107-wave*.9);
 const outer=scratch>0?outerBase.slice(0,outerBase.lastIndexOf(" C"))+" C"+(55-sp)+" 125 "+(39-sp)+" "+(103-scratch*.3)+" "+(37-sp)+" "+(92-scratch*.5)+" C"+(27-sp)+" "+(78-scratch*.35)+" "+(33-sp)+" "+(68-scratch*.6)+" "+(55+e)+" "+(75-scratch*.8):outerBase;
 const inner="M"+(84+e)+" 110 C"+(84+e)+" 123 84 135 84 146 C84 156 89 163 96 163 C104 163 109 156 109 146 C"+(109+write*.42)+" "+(130-write*.18)+" "+(109+write*.88)+" "+(113-write*.08)+" "+(109+write)+" "+(99+write*.58);
 const tube=outer+" "+inner;
 const eyes=[[76+e-sp*.11,82,18,16],[119+e+sp*.11,87,20,17]].map(([x,y,rx,ry],i)=>{
  let sy=Math.max(.12,blink*(i?lookLid:1)),px=x+lookX+(i?1:0),py=y+lookY+1;
  return "<g transform=\"translate(0 "+y+") scale(1 "+sy+") translate(0 "+(-y)+")\"><ellipse cx=\""+x+"\" cy=\""+y+"\" rx=\""+rx+"\" ry=\""+ry+"\" fill=\"url(#eye)\" stroke=\"#31363a\" stroke-width=\"2.8\"/>"+dot(px,py,8.5,"#171a1c")+dot(px-2.7,py-2.8,2.4,"#fff")+"</g>";
 }).join('');
 const eyebrows=line("M"+(61+e)+" "+(56-brow-asym)+" Q"+(72+e)+" "+(46-brow-asym)+" "+(87+e)+" "+(52-brow-asym)+" M"+(105+e)+" "+(54+brow/2+asym)+" Q"+(123+e)+" "+(47+brow/2-asym)+" "+(135+e)+" "+(60+brow/2-asym),"#31363a",6.3);
 const headphones=headset?'<g opacity="'+headset+'" transform="translate('+e+' 0)">'+line("M43 79 C38 38 59 12 96 12 C133 12 154 38 149 79","#252a2f",15)+line("M43 77 C38 38 59 12 96 12 C133 12 154 38 149 77","#77838e",9)+line("M48 51 C58 23 71 17 96 17 C120 17 135 26 144 51","#c5cdd1",3)+rect(29,62,30,51,13,"#23292e")+rect(133,62,30,51,13,"#23292e")+rect(31,65,21,45,10,"#818d98")+rect(140,65,21,45,10,"#818d98")+rect(35,70,12,35,6,"#b9c4ca")+rect(145,70,12,35,6,"#b9c4ca")+rect(50,67,9,42,4,"#3d454c")+rect(133,67,9,42,4,"#3d454c")+line("M36 99h10 M146 99h10","#8cd6dc",3)+'</g>':'';
 const thought=orbit>0.25?'<g opacity="'+Math.min(1,(orbit-.25)*2)+'" fill="none" stroke="#a8b1b8" stroke-width="4"><ellipse cx="96" cy="127" rx="48" ry="25" transform="rotate(-36 96 127)"/><ellipse cx="96" cy="127" rx="48" ry="25" transform="rotate(36 96 127)"/></g>':'';
 const pad=write?'<g transform="translate('+Math.max(0,write*.025)+' 0)"><path d="M124 108 H164 L181 125 V184 H124 Z" fill="#fff1cd" stroke="#685a43" stroke-width="2.8" stroke-linejoin="round"/><path d="M164 109 V125 H180 Z" fill="#d9bd82" stroke="#9d8760" stroke-width="1.8" stroke-linejoin="round"/>'+line("M131 118h21","#82683c",3.5)+line("M131 129h40 M131 139h40 M131 149h34 M131 159h"+Math.max(4,Math.min(31,(write-25)*2.5)),"#9b8150",2.5)+line("M131 172h21","#baa071",2)+'</g>':'';
 // Put the paper behind the writing end so it never covers the face.
 return '<g transform="translate(96 '+(105+lift)+') rotate('+tilt+') scale(1 '+squash+') translate(-96 -105)">'+thought+pad+line(tube,"#383e43",15)+line(tube,"url(#wire)",10)+eyebrows+eyes+headphones+'</g>';
}
const star=(x,y,r,color)=>`<path d="M${x} ${y-r}q${r*.2} ${r*.8} ${r} ${r}q${-r*.8} ${r*.2} ${-r} ${r}q${-r*.2} ${-r*.8} ${-r} ${-r}q${r*.8} ${-r*.2} ${r} ${-r}Z" fill="${color}"/>`;
function pose(row,col){
 const n=col%8, a=n*Math.PI/4, swing=Math.sin(a), pulse=(1-Math.cos(a))/2;
 if(row>=9){const d=((row-9)*8+col)*Math.PI/8;const x=Math.sin(d),y=-Math.cos(d);return face(7*x,5*y,{bend:4*x,brow:2*(-y),asym:2*x,lookLid:1-.06*Math.abs(x)});}
 if(row===0)return face([0,1,1,0,0,-1,0,0][n],0,{bend:[0,1,1,0,-1,0,0,0][n],brow:[0,3,5,3,1,0,0,0][n],asym:[0,1,3,2,0,0,0,0][n],blink:[1,1,1,.48,.12,.65,1,1][n]});
 if(row===1||row===2){const s=row===1?1:-1;return face(s*[1,4,7,7,7,6,3,1][n],0,{bend:s*[0,5,12,16,13,9,5,0][n],tilt:s*[0,2,4,6,5,4,2,0][n],brow:2,asym:s*3});}
 if(row===3){return face(0,-1,{bend:[0,4,9,3,-7,-4,2,0][n],wave:[0,8,24,32,28,21,9,0][n],brow:[0,4,7,5,5,4,2,0][n],asym:[0,2,3,-2,2,-2,1,0][n],tilt:[0,1,3,-2,3,-1,0,0][n]});}
 if(row===4){return face([0,2,4,0,-2,-3,1,0][n],[-1,-3,-1,1,-1,0,-2,0][n],{lift:[0,4,-7,-13,-13,-7,1,0][n],squash:[1,.88,.92,.79,.78,.85,.92,1][n],spread:[0,3,7,10,10,7,2,0][n],bend:[0,1,-8,-12,9,10,3,0][n],brow:[0,3,6,6,4,3,1,0][n],tilt:[0,-12,-56,-112,-188,-257,-326,-360][n],wave:[0,0,9,12,10,4,0,0][n],blink:[1,1,1,1,.75,1,1,1][n]});}
 if(row===5)return face([-1,-4,-5,-5,-4,-5,-2,0][n],[-1,-4,-6,-5,-6,-4,-1,0][n],{bend:[0,3,5,7,5,6,2,0][n],scratch:[0,15,37,44,37,44,18,0][n],brow:[0,-1,-3,-4,-3,-4,-1,0][n],asym:[0,-3,-5,-4,-5,-3,-1,0][n],lookLid:[1,.85,.7,.52,.7,.58,.9,1][n],tilt:[0,3,5,6,5,6,2,0][n]});
 if(row===6)return face(3+2*swing,-1,{headset:1,bend:2*swing,brow:2+2*pulse,asym:1,blink:[1,1,1,1,.5,.15,.65,1][n],tilt:1.6*swing});
 if(row===7){return face([3,5,6,5,4,5,5,3][n],5,{bend:[2,4,6,8,6,4,5,3][n],write:[32,35,38,33,30,36,38,32][n],brow:1+swing,asym:2,tilt:2*swing});}
 if(row===8){const orb=[0,.18,.52,.9,1,.75,.35,0][n];return face([2,4,5,4,-3,-4,1,2][n],-4,{spread:[0,8,15,21,20,12,5,0][n],bend:[0,-3,-6,1,3,-2,-3,0][n],orbit:orb,brow:2+4*orb,squash:1-.2*orb,tilt:-4*swing});}
 return face();
}
function svg(w,h,objects){return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}${objects}</svg>\n`;}
const atlas=Array.from({length:88},(_,i)=>{let r=i>>3,c=i%8;return `<g transform="translate(${c*192} ${r*208})">${pose(r,c)}</g>`;}).join("\n");
const icon=svg(192,192,rect(5,5,182,182,43,"#a3abb1")+rect(9,9,174,174,40,"url(#badge)")+`<g transform="translate(10 1) scale(.91)">${face(1,0,{tilt:9,brow:2})}</g>`+star(151,58,8,"#f6c578"));
const root=path.join(__dirname,'..');
fs.writeFileSync(path.join(root,'src/renderer/pet-assets/paperclip-atlas.svg'),svg(1536,2288,atlas));
fs.writeFileSync(path.join(root,'src/renderer/pet-assets/paperclip-icon.svg'),icon);

