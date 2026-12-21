const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const Ajv=require("ajv");
const {T3Adapter}=require("../dist-electron/main/t3-mcp-adapter");
const {checkedImages,localUploadUrl}=require("../dist-electron/main/image-uploads");
const schema=JSON.parse(fs.readFileSync("docs/t3-mcp-schema.md","utf8").match(/```json\s*([\s\S]*?)```/)[1]);
const names={launch:"t3_thread_launch",send:"t3_thread_send",sendImages:"t3_thread_send_attachments",prepareImage:"t3_attachment_prepare_upload",discardImage:"t3_attachment_discard"};
const server=new URL("http://127.0.0.1:3773/mcp");
const bytePng=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=","base64");
const picture={name:"capture.png",mimeType:"image/png",bytes:bytePng};
test("verifies size and format and refuses external, redirected or unrelated targets",()=>{
 assert.equal(checkedImages([picture])[0].name,"capture.png");
 assert.throws(()=>checkedImages([{...picture,mimeType:"image/gif"}]));
 assert.throws(()=>checkedImages([{...picture,bytes:new Uint8Array(10*1024*1024+1)}]));
 assert.throws(()=>checkedImages(new Array(9).fill(picture)));
 const big=new Uint8Array(9*1024*1024);big.set(bytePng);
 assert.throws(()=>checkedImages(new Array(3).fill({...picture,bytes:big})),/24/);
 assert.equal(localUploadUrl(server,"/api/attachments/upload/demo.signature").origin,server.origin);
 for(const wrong of ["http://localhost:3773/api/attachments/upload/demo.signature","https://evil.example/api/attachments/upload/demo.signature","http://127.0.0.1:3774/api/attachments/upload/demo.signature","/mcp","/api/attachments/upload/demo.signature?q=1","/api/attachments/upload/demo.signature#x"])
  assert.throws(()=>localUploadUrl(server,wrong));
});
function harness(mock){
 const a=new T3Adapter(server,{}), calls=[];let prepareCount=0;
 const ajv=new Ajv({strict:false});require("ajv-formats")(ajv);
 for(const [op,name] of Object.entries(names)){
  const tool=schema.tools.find(t=>t.name===name);
  assert.ok(tool,name);
  a.loaded.set(op,{tool,validate:ajv.compile(tool.inputSchema)});
 }
 a.connect=async()=>{};
 a.invoke=async(op,args)=>{
  calls.push({op,args});const valid=a.loaded.get(op).validate;assert.ok(valid(args),JSON.stringify(valid.errors));
  if(op==="prepareImage"){const n=++prepareCount;return {attachmentId:"pending-"+n,relativeUrl:"/api/attachments/upload/demo.signature",expiresAt:Date.now()+60000};}
  if(op==="discardImage")return {};
  return mock?.(op,args)??{threadId:"test",runId:"r"};
 };
 return {a,calls};
}
test("uploads original bytes only to the same origin; uses validated tools for new and existing thread",async(t)=>{
 const {a,calls}=harness();
 assert.equal(a.features().imageLaunch,true);assert.equal(a.features().imageSend,true);
 const post=t.mock.method(globalThis,"fetch",async(url,init)=>{
  assert.equal(url.origin,server.origin);
  assert.equal(init.redirect,"error");assert.equal(init.credentials,"omit");
  assert.deepEqual(init.headers,{"Content-Type":"image/png"});
  assert.deepEqual(Buffer.from(init.body),bytePng);
  return new Response(null,{status:204});
 });
 const images=checkedImages([picture]);
 await a.launchThread("",undefined,undefined,images,"new-req");
 await a.sendThread("existing","",images,"existing-req");
 await a.sendThread("existing","text only");
 assert.deepEqual(calls.map(x=>x.op),["prepareImage","launch","prepareImage","sendImages","send"]);
 assert.equal(calls[1].args.message,"");assert.equal(calls[1].args.runtimeMode,"approval-required");
 assert.equal(calls[3].args.message,undefined);
 assert.ok(calls[3].args.attachments[0].id.startsWith("pending-"));
 assert.equal(post.mock.callCount(),2);
});
test("retries an uncertain send using the original refs and does not upload again",async(t)=>{
 let sent=0;const {a,calls}=harness(()=>{if(++sent===1)throw Error("timeout");return {threadId:"test",runId:"r"};});
 const post=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:204}));
 const images=checkedImages([picture]);
 await assert.rejects(a.sendThread("existing","hello",images,"same"),/timeout/);
 await a.sendThread("existing","hello",images,"same");
 await assert.rejects(a.sendThread("existing","changed",images,"same"),/содержимое/);
 assert.equal(post.mock.callCount(),1);
 assert.deepEqual(calls[1].args,calls[2].args);
});
test("discards pending attachments after failed POST and never sends the prompt",async(t)=>{
 const {a,calls}=harness();
 t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:413}));
 await assert.rejects(a.sendThread("existing","hello",checkedImages([picture]),"fail"),/413/);
 assert.deepEqual(calls.map(x=>x.op),["prepareImage","discardImage"]);
});
