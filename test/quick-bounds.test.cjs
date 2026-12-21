const test=require("node:test"),assert=require("node:assert/strict");
const {quickBounds}=require("../dist-electron/shared/quick-bounds.js");
test("quick bubble sits above the avatar and stays on its monitor",()=>{
 const area={x:-1280,y:0,width:1280,height:960};
 const a={x:-135,y:808,width:119,height:129},b=quickBounds(a,area,90);
 assert.equal(b.y+b.height,a.y-8);assert.ok(b.x>=area.x+8);assert.ok(b.x+b.width<=-8);
});
test("quick bubble opens below an avatar near the top edge",()=>{
 const area={x:0,y:0,width:390,height:600};
 const a={x:20,y:10,width:119,height:129},b=quickBounds(a,area,180);
 assert.equal(b.y,147);assert.equal(b.x,8);
});

const {fullPetBounds}=require("../dist-electron/shared/quick-bounds.js");
test("right-click full panel stays adjacent above a bottom avatar, including expanded height",()=>{
 const a={x:1700,y:900,width:120,height:120}, area={x:0,y:0,width:1920,height:1040};
 for(const height of [116,520,560]){const b=fullPetBounds(a,area,height);assert.equal(b.y+b.height,a.y-10);assert.ok(b.x>=8&&b.x+b.width<=1912);}
});
test("full panel opens below top avatar and keeps edge while expanding",()=>{
 const a={x:0,y:12,width:120,height:120},area={x:0,y:0,width:1920,height:1040};
 assert.equal(fullPetBounds(a,area,116).y,142);assert.equal(fullPetBounds(a,area,520).y,142);
});
test("full panel chooses available side in middle of monitor and never goes off a negative-coordinate screen",()=>{
 const area={x:-1280,y:-80,width:1280,height:900}, a={x:-1250,y:280,width:120,height:120};
 for(const height of [116,520]){const b=fullPetBounds(a,area,height);assert.equal(b.x,a.x+a.width+10);assert.ok(b.y>=area.y+8&&b.y+b.height<=area.y+area.height-8);}
});
test("full panel fits tiny monitor with limited vertical and horizontal room",()=>{
 const area={x:50,y:50,width:420,height:360},a={x:200,y:180,width:120,height:120},b=fullPetBounds(a,area,560);
 assert.ok(b.x>=58&&b.x+b.width<=462);assert.ok(b.y>=58&&b.y+b.height<=402);
});
