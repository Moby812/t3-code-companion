const test=require("node:test"),assert=require("node:assert/strict");const {composeMetrics}=require("../dist-electron/shared/compose-metrics.js");
test("measure displayed lines even without a newline in the draft",()=>{
 assert.deepEqual(composeMetrics(24,24,0,0),{height:24,extra:0,scroll:false});
 assert.deepEqual(composeMetrics(76,24,4,0),{height:76,extra:48,scroll:false});
});
test("composer caps at five visual lines and returns to compact on clear",()=>{
 assert.deepEqual(composeMetrics(200,20,0,0),{height:100,extra:80,scroll:true});
 assert.deepEqual(composeMetrics(21,20,0,2),{height:23,extra:1,scroll:false});
});
