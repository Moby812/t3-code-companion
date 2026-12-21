const test=require("node:test"),assert=require("node:assert/strict");const {parseQuota}=require("../dist-electron/main/provider-quota.js");
const now=Date.parse("2026-12-19T20:53:00Z");
const base={instanceId:"codex",enabled:true,displayName:"Codex",usageLimits:{checkedAt:new Date(now-30000).toISOString(),windows:[{kind:"session",usedPercent:15,windowDurationMins:300,resetsAt:"2026-12-19T21:19:07Z"},{kind:"weekly",usedPercent:36,resetsAt:"2026-12-22T19:47:44Z"}]}};
test("T3 cached subscription windows return remaining percentages and real reset dates",()=>{
 const q=parseQuota(base,"codex",now);assert.deepEqual(q.rows.map(r=>r.left),[85,64]);assert.equal(q.rows[0].resetAt,"2026-12-19T21:19:07.000Z");assert.equal(q.rows[0].minutes,300);
});
test("quota never attributes another instance or expired data to the selected provider",()=>{
 assert.equal(parseQuota(base,"different",now).rows.length,0);
 assert.equal(parseQuota({...base,enabled:false},"codex",now).rows.length,0);
 assert.equal(parseQuota(base,"codex",now+21*60000).rows.length,0);
 const b={...base,usageLimits:{...base.usageLimits,windows:[{...base.usageLimits.windows[0],resetsAt:new Date(now-10).toISOString()},base.usageLimits.windows[1]]}};
 assert.equal(parseQuota(b,"codex",now).rows.length,1);
});
