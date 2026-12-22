const test=require("node:test"),assert=require("node:assert/strict");const {rpcApprovals,ApprovalFollow}=require("../dist-electron/shared/rpc-approval");
function fixture(){
 const request={id:"req-1",kind:"command",status:"pending",responseCapability:{type:"live",providerSessionId:"s"}};
 const item={id:"item-1",threadId:"t",runId:"r",type:"approval_request",requestKind:"command",requestId:"req-1",status:"pending",title:"Выполнить команду",prompt:"Get-Content fixture.txt",reason:"Прочитать тестовый файл",updatedAt:"2026-01-01"};
 return {thread:{id:"t",title:"Тестовый тред"},runtimeRequests:[request],visibleTurnItems:[{sourceThreadId:"t",visibility:"local",item}]};
}
test("native approval requires a matching live pending request and includes exact action",()=>{
 const p=fixture(),[c]=rpcApprovals(p);assert.ok(c);assert.equal(c.requestId,"req-1");assert.ok(c.detail.includes("Get-Content fixture.txt"));assert.ok(c.detail.includes("Прочитать тестовый файл"));
 p.visibleTurnItems[0].item.prompt="Different action";assert.notEqual(rpcApprovals(p)[0].fingerprint,c.fingerprint);
 p.runtimeRequests[0].status="resolved";assert.deepEqual(rpcApprovals(p),[]);
});
test("unsupported, truncated or non-local approval uses native link rather than unsafe buttons",()=>{
 for(const change of [
  p=>{p.runtimeRequests[0].kind="user_input";},
  p=>{p.runtimeRequests[0].responseCapability={type:"not_resumable"};},
  p=>{p.visibleTurnItems[0].visibility="inherited";},
  p=>{p.visibleTurnItems[0].item.prompt="x".repeat(3001);},
  p=>{p.visibleTurnItems[0].item.options=[{decision:"acceptAlways"},{decision:"decline"}];},
  p=>{p.visibleTurnItems[0].item.fullAccessOverride="ask_rule";},
  p=>{p.visibleTurnItems[0].item.pushHooks={branch:"main"};},
  p=>{p.thread.linkOrigin={access:"read-only"};}
 ]){const p=fixture();change(p);assert.deepEqual(rpcApprovals(p),[]);}
});
test("approval follows exact displayed revision, rejects stale, repeated and broad decisions",()=>{
 const p=fixture(),a=new ApprovalFollow(),c=rpcApprovals(p)[0],v=a.observe(c);
 assert.equal(a.claim(v.revision,"acceptAlways"),null);
 assert.equal(a.claim(v.revision+1,"accept"),null);
 const claim=a.claim(v.revision,"accept");assert.ok(claim);assert.equal(a.view().busy,true);assert.equal(a.claim(v.revision,"decline"),null);
 assert.equal(a.current(v.revision,c),true);a.finish(c);assert.equal(a.observe(c),null);
 p.visibleTurnItems[0].item.updatedAt="changed";assert.equal(a.observe(rpcApprovals(p)[0]),null);
 const q=fixture();q.runtimeRequests[0].id=q.visibleTurnItems[0].item.requestId="req-2";
 const newView=a.observe(rpcApprovals(q)[0]);assert.ok(newView);assert.equal(a.claim(v.revision,"decline"),null);a.clear();assert.equal(a.claim(newView.revision,"decline"),null);
});

test("T3 0.1.17 waiting item with a live pending runtime request gets one-time buttons",()=>{
 const p=fixture(),item=p.visibleTurnItems[0].item;item.status="waiting";delete item.reason;
 const [candidate]=rpcApprovals(p);assert.ok(candidate);assert.match(candidate.detail,/Get-Content fixture.txt/);
 const {normalizeRpcThread}=require("../dist-electron/shared/rpc-projection");const mapped=normalizeRpcThread({...p,runs:[{id:"r",status:"running",ordinal:1}]}, "");assert.equal(mapped.thread.status,"waiting");assert.equal(mapped.approvals[0].requestId,"req-1");
 const follow=new ApprovalFollow(),view=follow.observe(candidate);assert.ok(view);assert.ok(follow.claim(view.revision,"decline"));
 item.status="completed";assert.deepEqual(rpcApprovals(p),[]);item.status="waiting";p.runtimeRequests[0].status="resolved";assert.deepEqual(rpcApprovals(p),[]);
});

test("a failed response leaves the same card retryable and never repeats automatically",()=>{const c=rpcApprovals(fixture())[0],a=new ApprovalFollow(),v=a.observe(c);assert.ok(a.claim(v.revision,"accept"));a.fail(c,"T3 не подтвердил ответ");const after=a.observe(c);assert.ok(after);assert.equal(after.busy,false);assert.equal(after.error,"T3 не подтвердил ответ");assert.equal(a.claim(v.revision,"accept"),null);assert.ok(a.claim(after.revision,"accept"));});

test("the same permission survives property reordering and harmless timestamps but not changed commands",()=>{const p=fixture(),c=rpcApprovals(p)[0],r=p.runtimeRequests[0];r.responseCapability={providerSessionId:"s",type:"live"};p.visibleTurnItems[0].item.updatedAt="later";assert.equal(rpcApprovals(p)[0].fingerprint,c.fingerprint);p.visibleTurnItems[0].item.prompt="Different";assert.notEqual(rpcApprovals(p)[0].fingerprint,c.fingerprint);});
