import {TauriMcpAdapter} from "../shared/tauri-mcp-adapter";
import type {TauriNativePort} from "../shared/tauri-rpc-transport";
export async function runHiddenMcpFixture(){
 const replies=new Map<number,number[]>();let seq=0,read=false;
 const port:TauriNativePort={listen:async()=>()=>{},invoke:async<T>(command:string,args?:Record<string,unknown>)=>{
  const a=args??{};if(command==="mcp_http_close"){replies.delete(Number(a.id));return undefined as T;}
  if(command==="mcp_http_read"){const id=Number(a.id),data=replies.get(id)??null;replies.delete(id);return data as T;}
  if(command!=="mcp_http_start"||a.url!=="http://127.0.0.1:3773/mcp")throw Error("Unexpected fixture request");
  if(a.method!=="POST")return {id:null,status:405,headers:{}} as T;
  const r=JSON.parse(String(a.body));let result:unknown;
  if(r.method==="initialize")result={protocolVersion:r.params.protocolVersion,serverInfo:{name:"fixture",version:"0.1.17"},capabilities:{tools:{}}};
  else if(r.method==="notifications/initialized")return {id:null,status:202,headers:{}} as T;
  else if(r.method==="tools/list")result={tools:[{name:"t3_thread_list",inputSchema:{type:"object",properties:{allProjects:{type:"boolean"},limit:{type:"number"}},required:["allProjects","limit"]}},{name:"t3_thread_read",inputSchema:{type:"object",properties:{threadId:{type:"string"},view:{type:"string"},limit:{type:"number"}},required:["threadId","view","limit"]}}]};
  else if(r.method==="tools/call"&&r.params.name==="t3_thread_list"){read=true;result={content:[{type:"text",text:'{"threads":[]}'}],structuredContent:{threads:[]}};}
  else throw Error("Unexpected fixture method");
  const id=++seq;replies.set(id,Array.from(new TextEncoder().encode(JSON.stringify({jsonrpc:"2.0",id:r.id,result}))));return {id,status:200,headers:{"content-type":"application/json"}} as T;
 }};
 const a=new TauriMcpAdapter(new URL("http://127.0.0.1:3773/mcp"),port);
 try{await a.connect();const rows=await a.threadList();return read&&Array.isArray(rows.threads)&&a.features().recent;}finally{await a.disconnect();}
}
