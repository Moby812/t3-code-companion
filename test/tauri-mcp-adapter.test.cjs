const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {TauriMcpAdapter,nativeMcpFetch}=require("../dist-electron/shared/tauri-mcp-adapter");
const server=new URL("http://127.0.0.1:3773/mcp");
const schema=JSON.parse(fs.readFileSync("docs/t3-mcp-schema.md","utf8").match(/\`\`\`json\s*([\s\S]*?)\`\`\`/)[1]);
function fixture(){const calls=[],responses=new Map();let seq=0;const port={listen:async()=>()=>{},invoke:async(name,args)=>{
 calls.push({name,args});
 if(name==="mcp_http_close"){responses.delete(args.id);return;}
 if(name==="mcp_http_read"){const data=responses.get(args.id);responses.delete(args.id);return data??null;}
 if(name==="mcp_upload")return;
 assert.equal(name,"mcp_http_start");assert.equal(args.url,server.href);assert.ok(!Object.keys(args.headers).some(k=>k.toLowerCase()==="authorization"));
 if(args.method!=="POST")return {id:null,status:405,headers:{}};
 const req=JSON.parse(args.body);let result;
 if(req.method==="initialize")result={protocolVersion:req.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"fixture",version:"0.1.17"}};
 else if(req.method==="notifications/initialized")return {id:null,status:202,headers:{}};
 else if(req.method==="tools/list")result={tools:schema.tools.filter(t=>["t3_thread_list","t3_thread_read","t3_thread_launch","t3_thread_send","t3_attachment_prepare_upload","t3_thread_send_attachments","t3_attachment_discard"].includes(t.name)).map(({name,inputSchema,description})=>({name,inputSchema,description}))};
 else if(req.method==="tools/call"){const p=req.params;let v={threadId:"fixture-thread",runId:"fixture-run"};if(p.name==="t3_attachment_prepare_upload")v={attachmentId:"pending-fixture",relativeUrl:"/api/attachments/upload/demo.signature",expiresAt:Date.now()+60000};result={content:[{type:"text",text:JSON.stringify(v)}],structuredContent:v};}
 else throw Error("Unexpected "+req.method);
 const id=++seq;responses.set(id,Array.from(Buffer.from(JSON.stringify({jsonrpc:"2.0",id:req.id,result}))));return {id,status:200,headers:{"content-type":"application/json"}};
 }};return {port,calls};}
test("native MCP SDK initializes from real schema and sends only the selected supervised fixture",async()=>{const {port,calls}=fixture();const a=new TauriMcpAdapter(server,port);await a.connect();assert.equal(a.features().launch,true);assert.equal(a.features().imageSend,true);await a.launchThread("fixture");await a.sendThread("fixture-thread","followup");await assert.rejects(a.invoke("send",{threadId:"fixture-thread",message:"x",mode:"bogus"}));const ops=calls.filter(c=>c.name==="mcp_http_start"&&c.args.method==="POST").map(c=>JSON.parse(c.args.body)).filter(r=>r.method==="tools/call");assert.equal(ops.length,2);assert.equal(ops[0].params.arguments.runtimeMode,"approval-required");assert.equal(ops[1].params.arguments.mode,"auto");await a.disconnect();});
test("native MCP fetch rejects external and bearer before IPC",async()=>{const {port,calls}=fixture();const f=nativeMcpFetch(port,server);await assert.rejects(f("https://outside.example/mcp"));await assert.rejects(f(server,{headers:{Authorization:"Bearer fixture"}}));assert.equal(calls.length,0);});
