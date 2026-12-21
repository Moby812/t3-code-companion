const test=require("node:test"),assert=require("node:assert/strict");const {quotaCountdown}=require("../dist-electron/shared/quota-countdown.js");
test("quota timer counts down independently of the remaining quota",()=>{
 const now=Date.parse("2026-12-19T20:50:00Z");
 const reset="2026-12-19T21:20:00Z";
 assert.deepEqual(quotaCountdown(reset,300,now),{label:"через 30 мин",timeLeftPercent:10,expired:false});
 assert.equal(quotaCountdown(reset,300,now+60000).label,"через 29 мин");
 assert.ok(quotaCountdown(reset,300,now+60000).timeLeftPercent<10);
});
test("quota countdown handles multiple days, missing resets and the reset boundary",()=>{
 const now=Date.parse("2026-12-19T20:50:00Z");
 assert.equal(quotaCountdown("2026-12-22T18:50:00Z",10080,now).label,"через 2 д 22 ч");
 assert.equal(quotaCountdown(null,300,now).timeLeftPercent,null);
 assert.deepEqual(quotaCountdown("2026-12-19T20:50:00Z",300,now),{label:"жду обновления",timeLeftPercent:0,expired:true});
});
