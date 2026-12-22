const test=require('node:test');const assert=require('node:assert/strict');const {ATLAS,CLIPS,PAPERCLIP_CLIPS,OWL_CLIPS,cell,direction}=require('../dist-electron/shared/pet-animation.js');
test('the 16 compass poses align with the verified atlas',()=>{
 for(let i=0;i<16;i++){const a=i*Math.PI/8;assert.equal(direction(Math.sin(a)*100,-Math.cos(a)*100),i);assert.deepEqual(cell({pose:'idle',direction:i,generation:0},0,false),{row:9+(i>>3),col:i%8});}assert.equal(direction(2,2),null);
});
test('all nine animations stay in occupied frame ranges and reduced motion is still',()=>{
 assert.equal(Object.keys(CLIPS).length,9);assert.equal(ATLAS.width,ATLAS.cellW*8);assert.equal(ATLAS.height,ATLAS.cellH*11);
 for(const [pose,c] of Object.entries(CLIPS)){assert.deepEqual(cell({pose,direction:null,generation:0},c.frameMs*(c.count-1),false),{row:c.row,col:c.count-1});assert.deepEqual(cell({pose,direction:3,generation:0},1000,true),{row:0,col:6});}
});
test("Paperclip uses all eight independently timed frames without changing other avatars",()=>{for(const [pose,c] of Object.entries(PAPERCLIP_CLIPS)){assert.equal(c.count,8);assert.deepEqual(cell({pose,direction:null,generation:0},7*c.frameMs,false,"paperclip"),{row:c.row,col:7});assert.deepEqual(cell({pose,direction:null,generation:0},8*c.frameMs,false,"paperclip"),{row:c.row,col:0});assert.deepEqual(cell({pose,direction:null,generation:0},7*c.frameMs,true,"paperclip"),{row:0,col:6});}});

test("Owl uses every frame in every full animation and existing gaze rows",()=>{for(const [pose,c] of Object.entries(OWL_CLIPS)){assert.equal(c.count,8);for(let n=0;n<8;n++)assert.deepEqual(cell({pose,direction:null,generation:0},n*c.frameMs,false,"owl"),{row:c.row,col:n});assert.deepEqual(cell({pose,direction:null,generation:0},8*c.frameMs,false,"owl"),{row:c.row,col:0});}for(let i=0;i<16;i++)assert.deepEqual(cell({pose:"idle",direction:i,generation:0},123,false,"owl"),{row:9+(i>>3),col:i%8});});
