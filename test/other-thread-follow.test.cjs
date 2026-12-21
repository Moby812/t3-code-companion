const test=require("node:test"),assert=require("node:assert/strict");
const {OtherThreadFollow,OFFER_MS}=require("../dist-electron/shared/other-thread-follow");
const row=(threadId,latestRunId,status="running",extra={})=>({threadId,latestRunId,status,title:"Task "+threadId,projectId:"project",...extra});
const rows=(...threads)=>({threads});
test("other active runs only: no current, completed, snoozed, or read-only threads",()=>{
 const f=new OtherThreadFollow();f.observe(rows(row("selected","s"),row("done","d","completed"),row("ro","r","running",{readOnly:true}),row("snoozed","z","running",{snoozed:true}),row("other","a")));
 const offer=f.current("selected",10,true,()=> "Project");assert.equal(offer.title,"Task other");assert.equal(offer.project,"Project");assert.equal(offer.expiresAt,10+OFFER_MS);
 assert.equal(offer.candidate,undefined);assert.equal(f.decide(offer.revision,true,"selected",11,true).id,"other");
 assert.equal(f.current("other",12,true),null);
});
test("dismissed and timed-out offers do not repeat until a new run",()=>{
 const f=new OtherThreadFollow();f.observe(rows(row("t","r1")));
 const a=f.current(null,0,true);assert.equal(f.current(null,100,true).revision,a.revision);
 assert.equal(f.decide(a.revision,false,null,101,true),null);
 assert.equal(f.current(null,102,true),null);
 f.observe(rows(row("t","r2","waiting")));
 const b=f.current(null,103,true);assert.equal(b.waiting,true);
 assert.equal(f.decide(b.revision,true,null,103+OFFER_MS,true),null);
 assert.equal(f.current(null,104+OFFER_MS,true),null);
 f.observe(rows(row("t","r3")));assert.ok(f.current(null,9000,true));
});
test("no prompt while unsafe, withdrawn run cannot be accepted, and stale revision cannot switch",()=>{
 const f=new OtherThreadFollow();f.observe(rows(row("t","r1"),row("u","r2")));
 assert.equal(f.current(null,0,false),null);
 const a=f.current(null,1,true);assert.equal(f.decide(a.revision,true,null,2,false),null);
 f.observe(rows(row("u","r2")));const b=f.current(null,3,true);assert.equal(b.title,"Task u");
 assert.equal(f.decide(a.revision,true,null,4,true),null);assert.equal(f.decide(b.revision,true,null,5,true).id,"u");
});
test("multiple active runs sequentially and no rediscovery after list clears",()=>{
 const f=new OtherThreadFollow();f.observe(rows(row("a","1"),row("b","2")));
 const a=f.current(null,10,true);f.decide(a.revision,false,null,11,true);
 const b=f.current(null,100,true);assert.equal(b.title,"Task b");f.clear();assert.equal(f.decide(b.revision,true,null,101,true),null);
 f.observe(rows(row("a","1"),row("b","2")));assert.equal(f.current(null,102,true),null);
});
