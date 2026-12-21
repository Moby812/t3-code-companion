// Original, locally drawn vector owl inspired by expressive flat cartoon mascots.
// No external artwork, fonts or sprite files are embedded.
const fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,".."), W=192,H=208;
const C={body:"#79c900",dark:"#58a800",wing:"#69b900",light:"#a2e82b",belly:"#8fdb1c",ink:"#243c29",cream:"#fffefa",beak:"#ffb520",feet:"#f69413",blue:"#78d6ff"};
const circle=(x,y,r,fill)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const ell=(x,y,rx,ry,fill)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const rect=(x,y,w,h,r,fill)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const shape=(d,f)=>`<path d="${d}" fill="${f}"/>`;
const stroke=(d,c,w)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const group=(s,content)=>`<g transform="${s}">${content}</g>`;
const f=n=>Math.round(n*100)/100;
function wing(angle=0,mirror=false){
 const a=group(`rotate(${f(angle)} 43 102)`,shape("M45 95 C29 88 16 104 17 123 Q17 144 33 151 Q42 155 51 142 Q58 124 54 110 Z",C.wing)+shape("M24 128 Q30 137 41 139 Q36 145 33 145 Q26 141 24 128",C.dark));
 return mirror?group("translate(192 0) scale(-1 1)",a):a;
}
function muscleWing(power,mirror=false){
 const scale=f(.77+.23*power),angle=f(-64*(1-power));
 const silhouette=shape("M55 103 C46 85 34 79 24 88 Q19 83 25 72 Q35 56 26 51 Q17 45 9 55 Q0 66 2 82 Q-1 102 8 117 Q21 140 43 138 Q59 137 64 118Z",C.wing)
  +shape("M8 108 Q20 129 42 129 Q57 127 64 118 Q60 137 43 138 Q21 140 8 117Z",C.dark)
  +shape("M13 103 Q17 87 34 86 Q51 86 55 102 Q58 119 39 123 Q17 124 13 103Z","#87d714")
  +stroke("M16 98 Q21 86 34 86","#58a800",3)
  +ell(29,93,7.5,4.2,"#b8ee69")+ell(13,66,4,7,"#b4e863");
 const a=group(`rotate(${angle} 46 106) translate(46 106) scale(${scale}) translate(-46 -106)`,silhouette);
 return mirror?group("translate(192 0) scale(-1 1)",a):a;
}
function foot(x,y,angle){return group(`rotate(${angle} ${x} ${y})`,ell(x,y,15,9,C.feet)+ell(x-6,y-2,6,6,"#ffab20")+ell(x+5,y-2,6,6,"#ffab20"));}
function eye(x,y,dx,dy,blink,expression){
 const height=25*Math.max(.09,blink);
 let r=group(`translate(0 ${y}) scale(1 ${f(Math.max(.09,blink))}) translate(0 ${-y})`,
   ell(x,y,23,25,C.cream)+ell(x+dx,y+dy,11.8,14,expression==="angry"?"#783722":C.ink)+circle(x+dx-4.1,y+dy-5.8,4.2,"#fff")+circle(x+dx+4.4,y+dy+5.0,1.8,"#9db39b"));
 if(expression==="wait")r+=shape(`M${x-25} ${y-15} Q${x} ${y-13} ${x+25} ${y-15} L${x+25} ${y-2} Q${x} ${y+2} ${x-25} ${y-2} Z`,C.light);
 if(["smug","impatient","angry","focused"].includes(expression)) {
  const inward=x<96?1:-1,degree=expression==="angry"?11:expression==="impatient"?7:expression==="focused"?5:3;
  const outer=y-(expression==="smug"?18:15),inner=outer+degree*2;
  const a=x-25,b=x+25,ay=inward>0?outer:inner,by=inward>0?inner:outer;
  r+=shape(`M${a} ${y-26} L${b} ${y-26} L${b} ${by} Q${x} ${(ay+by)/2+1} ${a} ${ay} Z`,C.light);
 }
 if(expression==="sad")r+=stroke(`M${x-15} ${y-28} Q${x} ${y-31} ${x+13} ${y-37}`,C.dark,5);
 if(blink<.15)r=stroke(`M${x-17} ${y} Q${x} ${y+5} ${x+17} ${y}`,C.dark,4.8);
 return r;
}
function owl(o={}){
 const {dx=0,dy=0,blink=1,tilt=0,lift=0,squash=1,wl=0,wr=0,leftStep=0,rightStep=0,expression="happy",beak=0,prop="",phase=0,confetti=0,lower=0,aim=0,flex=0}=o;
 const legs=foot(70,174+leftStep,Math.round(-leftStep*2))+foot(122,174+rightStep,Math.round(rightStep*2));
 const body=shape("M96 35 C77 35 64 21 49 25 Q32 27 31 49 L31 66 C22 90 21 119 35 141 C47 163 68 174 96 174 C124 174 145 163 157 141 C171 119 170 90 161 66 L161 49 Q160 27 143 25 C128 21 115 35 96 35Z",C.body)
 +shape("M36 116 Q46 156 96 164 Q146 156 156 116 Q154 149 130 163 Q96 180 62 163 Q38 149 36 116Z","#70bf00")
 +shape("M96 55 Q83 39 70 42 Q46 42 39 67 Q32 96 48 110 Q62 122 83 117 Q96 112 109 117 Q130 122 144 110 Q160 96 153 67 Q146 42 122 42 Q109 39 96 55Z",C.light)
 +shape("M53 54 Q62 45 74 48 L65 58Z","#b6f044")+shape("M139 54 Q130 45 118 48 L127 58Z","#b6f044");
 const eyes=eye(65,81,dx,dy,blink,expression)+eye(127,81,dx,dy,blink,expression);
 const brows=expression==="angry"?stroke("M44 60 Q61 60 82 73 M110 73 Q131 60 148 60","#3e8800",6.2):
 expression==="impatient"?stroke("M45 55 Q60 51 82 68 M110 68 Q133 51 147 55","#4e9700",5.5):
 expression==="focused"?stroke("M47 54 Q65 53 81 63 M111 63 Q128 53 145 54","#5aa800",5):
 expression==="smug"?stroke("M47 51 Q65 44 82 57 M110 57 Q128 53 145 49","#56a500",5):
 expression==="sad"?"":expression==="wait"?"":stroke("M48 51 Q59 44 73 47 M119 47 Q133 44 144 51","#66b500",4.4);
 const cheeks=ell(47,103,10,5,expression==="angry"?"#e1a943":"#b2ed45")+ell(145,103,10,5,expression==="angry"?"#e1a943":"#b2ed45");
 const mouth=beak>0?ell(96,103,9.5,8+beak*6,"#934317")+ell(96,108+beak*2,4.6,3.8,"#f99e79"):"";
 const bill=mouth+shape("M83 94 Q96 80 109 94 Q112 99 104 101 L96 106 L88 101 Q80 99 83 94Z",C.beak)+shape("M87 92 Q96 85 105 92 Q96 90 87 92Z","#ffe15a");
 const belly=shape("M73 135 Q82 131 91 135 Q87 143 82 143 Q77 143 73 135 M101 135 Q110 131 119 135 Q115 143 110 143 Q105 143 101 135 M87 150 Q96 147 105 150 Q101 158 96 158 Q91 158 87 150",C.belly);
 let tears="";
 if(expression==="sad"){const ty=109+8*Math.sin(phase*Math.PI*2);tears=shape(`M53 ${ty} Q46 ${ty+13} 53 ${ty+17} Q60 ${ty+13} 53 ${ty}Z`,C.blue)+shape(`M139 ${ty-2} Q132 ${ty+11} 139 ${ty+15} Q146 ${ty+11} 139 ${ty-2}Z`,C.blue);}
 let accessory="";
 if(prop==="laptop"){
  accessory=group("translate(0 -2)",rect(48,117,96,47,7,"#304750")+rect(53,122,86,36,4,"#526d7c")+rect(43,161,106,7,3,"#a3bcc9")+rect(56,127,80,3,1.5,"#6e8995")+
  stroke("M78 142 L71 148 L78 154 M114 142 L121 148 L114 154 M101 141 L91 154","#c8f6df",3.3)+ell(54,158+2*Math.sin(phase*6.28),11,7,C.wing)+ell(138,158-2*Math.sin(phase*6.28),11,7,C.wing));
 }else if(prop==="sunglasses"){
  // Thick, softly curved lenses; lower them with the same foreground wing that grips the rim.
  const lenses=shape("M34 65 Q54 55 74 64 Q86 69 96 76 Q106 69 118 64 Q140 55 158 65 Q163 69 162 78 Q159 104 141 109 Q122 116 111 101 Q102 88 96 88 Q90 88 81 101 Q70 116 51 109 Q33 104 30 78 Q29 69 34 65Z","#25232d")
   +shape("M35 67 Q57 57 77 67 Q87 72 92 77 Q74 74 58 76 Q42 78 35 67Z","#403b4b")
   +shape("M100 77 Q120 59 151 66 Q148 76 129 78 Q112 76 100 77Z","#403b4b")
   +stroke("M35 65 Q55 57 76 65 M116 66 Q138 57 155 65","#6c6171",2.5);
  const y=65+lower;
  const hand=shape(`M149 ${y} Q156 ${y-6} 164 ${y+2} Q176 ${y+9} 179 ${y+26} Q183 116 173 134 Q167 145 159 149 Q144 143 137 126 Q132 113 138 ${y+26} Q141 ${y+12} 149 ${y}Z`,C.wing)
   +stroke(`M149 ${y+1} Q157 ${y-4} 166 ${y+6} Q173 ${y+13} 175 ${y+20}`,"#a3e634",3.1)
   +shape("M157 143 Q170 128 173 114 Q174 132 159 149Z",C.dark);
  accessory=group(`translate(0 ${lower})`,lenses)+bill+hand;
 }else if(prop==="cartoon-pistol"){
  // Purely graphic, exaggerated comic prop aimed toward the viewer. No discharge or mechanics.
  const held=shape("M45 99 Q55 92 65 100 Q77 110 76 129 Q73 143 62 146 Q48 141 44 131 Q39 117 45 99Z",C.wing)
   +shape("M47 125 Q55 136 66 137 Q63 143 61 145 Q50 140 47 125Z",C.dark)
   +shape("M42 96 Q52 91 61 97 L61 119 Q59 126 52 126 L43 121Z","#373640")
   +shape("M24 82 Q27 77 35 77 L53 79 Q61 81 63 88 L63 103 Q61 109 52 111 L30 109 Q20 106 18 98 L18 90Z","#45434f")
   +shape("M31 80 L51 81 Q58 82 59 86 L37 88Z","#656470")
   +ell(28,94,15,17,"#74737e")+ell(27,94,11.3,12.5,"#30303b")+ell(27,94,7.3,8.2,"#191922")
   +stroke("M19 88 Q21 82 27 81","#a2a1ad",2.4)
   +shape("M42 114 Q47 107 53 111 Q59 115 56 122 Q51 129 44 125 Q39 121 42 114Z",C.light);
  accessory=group(`translate(${f(-3*aim)} ${f(24*(1-aim))}) rotate(${f(-13*(1-aim))} 49 123)`,held);
 }else if(prop==="book"){
  accessory=shape("M45 114 Q70 107 96 121 Q122 107 147 114 L147 161 Q120 154 96 170 Q72 154 45 161Z","#40649b")+
  shape("M51 111 Q73 105 94 118 L94 162 Q72 150 51 156Z","#fefdf5")+
  shape("M98 118 Q119 105 141 111 L141 156 Q120 150 98 162Z","#f1f0de")+
  stroke("M59 123 Q76 121 86 128 M59 132 Q76 130 86 137 M106 128 Q119 121 133 123 M106 137 Q119 130 133 132","#9ba6a2",2)+ell(49,144,11,8,C.wing)+ell(143,144,11,8,C.wing);
 }
 let stars="";
 if(confetti){const s=confetti;stars=group(`translate(0 ${f(-6*s)})`,shape("M17 49 L22 42 L27 49 L22 56Z","#ffd45a")+shape("M165 39 L170 31 L175 39 L170 47Z","#ffab72")+circle(157,27,3.7,"#9ddfff"));}
 const steam=expression==="angry"?group(`translate(0 ${f(-3*Math.sin(phase*Math.PI*2))})`,stroke("M32 46 Q22 40 29 33 Q34 27 27 22","#a5bca4",4.1)+stroke("M160 46 Q170 40 163 33 Q158 27 165 22","#a5bca4",4.1)):"";
 const flexing=prop==="muscles";
 const arms=flexing?muscleWing(flex)+muscleWing(flex,true):wing(wl)+wing(wr,true);
 const chest=flexing?`<g opacity="${f(.28+.72*flex)}">`+
  shape("M51 118 Q75 107 96 123 Q117 107 141 118 Q147 133 136 144 Q113 151 96 141 Q79 151 56 144 Q45 133 51 118Z","#86d01d")
  +stroke("M53 119 Q73 112 89 121 M103 121 Q119 112 139 119","#62b500",3.3)
  +stroke("M53 141 Q78 151 96 139 Q114 151 139 141 M96 124 L96 139","#58a800",3.5)
  +stroke("M96 149 Q96 160 89 161 M96 149 Q96 160 103 161","#62b500",3.2)
  +ell(63,124,7,3.4,"#b8eb59")+ell(114,121,6.6,3,"#b8eb59")+"</g>":"";
 const base=legs+(flexing?"":arms)+body+(flexing?arms:"")+cheeks+eyes+brows+bill+belly+chest+tears+accessory+steam;
 return ell(96,193,52+Math.abs(lift)*.1,4.4,"#00000012")+stars+group(`translate(0 ${lift}) rotate(${f(tilt)} 96 159) translate(96 174) scale(${f(1+(1-squash)*.45)} ${f(squash)}) translate(-96 -174)`,base);
}
function pose(r,c){
 const t=c/8,a=t*2*Math.PI,s=Math.sin(a),z=Math.cos(a);
 if(r===0)return owl({expression:"smug",dx:[0,0,1,1,0,-1,-1,0][c],dy:0,blink:[1,1,1,.48,.12,.65,1,1][c],squash:1-.014*(1-z),wl:2*s,wr:-2*s});
 if(r===1||r===2){const dir=r===1?1:-1;return owl({dx:dir*6,dy:-1,tilt:dir*(7+3*s),lift:-4-4*Math.abs(s),leftStep:Math.round(7*s),rightStep:Math.round(-7*s),wl:dir>0?22+10*z:12-10*z,wr:dir<0?22+10*z:12-10*z,squash:1-.025*z,beak:.18});}
 if(r===3)return owl({dx:[0,-1,-2,-2,-1,0,1,0][c],dy:-1,wl:[0,28,54,73,55,72,29,0][c],wr:4*s,tilt:[0,-2,-4,-1,2,-1,-2,0][c],beak:[0,.2,.6,.8,.6,.8,.2,0][c],blink:[1,1,1,1,.62,1,1,1][c]});
 if(r===4)return owl({prop:"muscles",flex:[0,.25,.68,.94,1,.84,.42,.1][c],expression:"smug",squash:[1,.99,.97,.95,.94,.96,.98,1][c],beak:[.1,.2,.4,.6,.7,.55,.3,.1][c],dy:1,blink:[1,1,.93,.8,.76,.84,.94,1][c]});
 if(r===5)return owl({prop:"cartoon-pistol",aim:[0,.25,.68,1,1,.86,.46,.12][c],expression:"angry",dx:[-1,-1,0,0,0,0,-1,-1][c],dy:1,tilt:[0,-2,-4,-4,-3,-2,-1,0][c],squash:.97+.012*z,blink:[1,1,1,1,1,1,.8,1][c],wl:9,wr:8,beak:[0,.05,.1,.14,.12,.08,.04,0][c],phase:t});
 if(r===6)return owl({prop:"sunglasses",expression:"impatient",dx:[-1,0,1,1,1,0,-1,-1][c],dy:[1,1,0,-2,-2,-2,0,1][c],tilt:[0,0,-1,-1,-1,0,1,0][c],blink:[1,1,1,1,1,1,.68,1][c],lower:[0,3,10,19,25,22,12,3][c],squash:1-.012*z,rightStep:Math.round(-2*Math.abs(s))});
 if(r===7)return owl({prop:"laptop",expression:"focused",dx:2*s,dy:6,tilt:1.8*s,squash:1-.015*z,phase:t,blink:[1,1,1,1,1,.5,.12,.75][c]});
 if(r===8)return owl({prop:"book",dx:5*s,dy:5,tilt:1.5*s,squash:1-.012*z,blink:[1,1,1,1,.6,.12,.7,1][c]});
 const dir=(r-9)*8+c,rad=dir*Math.PI/8;
 return owl({expression:"smug",dx:f(Math.sin(rad)*7),dy:f(-Math.cos(rad)*6),tilt:f(Math.sin(rad)*3),wl:0,wr:0});
}
function cell(r,c){return group("translate(9.6 10.4) scale(.9)",pose(r,c));}
function svg(w,h,objects){return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${objects}</svg>\n`;}
const atlas=Array.from({length:88},(_,i)=>{const r=i>>3,c=i%8;return group(`translate(${c*W} ${r*H})`,cell(r,c));}).join("\n");
fs.writeFileSync(path.join(root,"src/renderer/pet-assets/owl-atlas.svg"),svg(W*8,H*11,atlas));
module.exports={cell,svg};