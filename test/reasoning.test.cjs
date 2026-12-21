const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),Ajv=require("ajv");
const {T3Adapter}=require("../dist-electron/main/t3-mcp-adapter.js");
const {selectableModels,reasoningSelection,projectDefaultModel,isNoProject}=require("../dist-electron/shared/model-catalog.js");
const raw={providers:[{providerInstanceId:"codex",constraints:[],models:[{id:"gpt-test",options:[{id:"reasoningEffort",values:["medium","high"]},{id:"fastMode",values:[true,false]}]}]}]};
test("No project recognizes the managed scratch record but preserves ordinary projects",()=>{
 assert.ok(isNoProject({title:"No project",workspaceRoot:"C:\\Users\\p\\.t3\\scratch"}));
 assert.ok(!isNoProject({title:"No project",workspaceRoot:"D:\\repos\\demo"}));
});
test("launch sends the exact chosen reasoning effort and preserves supported project defaults",async()=>{
 const schema=JSON.parse(fs.readFileSync("docs/t3-mcp-schema.md","utf8").match(/```json\s*([\s\S]*?)```/)[1]).tools.find(t=>t.name==="t3_thread_launch").inputSchema;
 const ajv=new Ajv({strict:false});require("ajv-formats")(ajv);const validate=ajv.compile(schema);
 const project={defaultModelSelection:{instanceId:"codex",model:"gpt-test",options:[{id:"fastMode",value:true},{id:"reasoningEffort",value:"medium"}]}},m=projectDefaultModel(project,selectableModels(raw));
 const payload=reasoningSelection(m,"high",project.defaultModelSelection.options);
 const a=new T3Adapter(new URL("http://localhost:3773/mcp"),{});const calls=[];
 a.invoke=async(op,args)=>{calls.push({op,args});if(op==="capabilities")return raw;assert.ok(validate(args),JSON.stringify(validate.errors));return {threadId:"local-test"};};
 await a.launchThread("test prompt",undefined,payload);
 assert.equal(calls[1].op,"launch");assert.equal(calls[1].args.scratch,true);assert.equal(calls[1].args.runtimeMode,"approval-required");
 assert.deepEqual(calls[1].args.modelSelection,{instanceId:"codex",model:"gpt-test",options:{fastMode:true,reasoningEffort:"high"}});
 await assert.rejects(a.launchThread("test",undefined,{...payload,options:{reasoningEffort:"unknown"}}),/reasoningEffort/);
 assert.equal(calls.filter(c=>c.op==="launch").length,1);
});
