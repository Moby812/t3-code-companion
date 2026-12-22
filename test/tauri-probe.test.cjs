const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('Tauri pet bridge uses only local native commands and a single native animation clock',async()=>{
 const calls=[],events=new Map();const ctx={location:{pathname:"/pet.html"},window:{__TAURI__:{core:{invoke:async(n,args)=>{calls.push([n,args]);}},event:{listen:async(n,f)=>{events.set(n,f);return()=>{};}}}},console};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../tauri-probe/bridge.js'),'utf8'),ctx);
 const p=ctx.window.cherepok;let avatar,frame;p.onAvatar(v=>avatar=v);p.onFrame(v=>frame=v);p.ready();assert.equal(avatar.id,'paperclip');
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls.map(x=>x[0]),['avatar_current','pet_ready']);
 events.get('companion-pose')({payload:{pose:'hello',direction:null,generation:1}});assert.equal(frame.pose,'hello');
 p.click();p.drag(3,4);assert.equal(frame.pose,'hello');assert.equal(calls[2][0],'open_panel');assert.equal(calls[3][0],'pet_drag');
 events.get('companion-pose')({payload:{pose:'right',direction:null,generation:2}});assert.equal(frame.pose,'right');
 p.menu();p.hover(true);assert.equal(calls[4][0],'open_panel');assert.equal(calls[5][0],'quota_hover');
 await assert.rejects(p.respondApproval(1,'accept'));await assert.rejects(p.openTask(1));assert.equal(calls.length,6);
});
for(const [page,event,command,register] of [
 ["limits","companion-quota","quota_ready","onQuota"],
 ["task","companion-overlay","overlay_ready","onTask"]
]){
 test(`lazy ${page} receives its first snapshot only after the listener is installed`,async()=>{
  let complete,listener,received;
  const calls=[];
  const ctx={location:{pathname:`/${page}.html`},window:{__TAURI__:{
   event:{listen:(name,fn)=>{if(name==="companion-suspend")return Promise.resolve();assert.equal(name,event);listener=fn;return new Promise(resolve=>{complete=resolve;});}},
   core:{invoke:async name=>{calls.push(name);listener({payload:page==="task"?{sequence:2,task:"current"}:"current"});}}
  }},console};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../tauri-probe/bridge.js"),"utf8"),ctx);
  const api=ctx.window.cherepok;
  api[register](value=>{received=value;});
  api.ready();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]);
  complete();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[command]);
  if(page==="task")listener({payload:{sequence:1,task:"stale"}});
  assert.equal(received,"current");
 });
}
