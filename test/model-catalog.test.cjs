const test=require("node:test"),assert=require("node:assert/strict");
const {selectableModels}=require("../dist-electron/shared/model-catalog.js");
const provider=(id,constraints)=>({providerInstanceId:id,displayName:id,models:[{id:"gpt-test",label:"GPT test"}],constraints});
test("MCP models require a configured provider, not a catalog entry",()=>{
 const providers=[provider("Codex",["Provider instance is disabled."]),provider("Claude",["Provider executable is not installed."]),provider("Signed-out",["Provider is not authenticated."]),provider("Unavailable",["CLI startup failed."]),provider("Unknown",undefined),provider("GPT",[]),provider("Top-level only",["No V2 provider adapter is registered."])];
 assert.deepEqual(selectableModels({providers}).map(m=>m.instanceId),["GPT","Top-level only"]);
});
test("missing and duplicate model entries are handled safely",()=>{
 assert.deepEqual(selectableModels({}),[]);
 const p=provider("GPT",[]);p.models.push(p.models[0],{label:"Without id"});
 assert.deepEqual(selectableModels({providers:[p]}),[{instanceId:"GPT",model:"gpt-test",label:"GPT · GPT test"}]);
});
