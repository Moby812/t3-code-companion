use serde::{Serialize,Deserialize};
use serde_json::{Value,json};
use std::{collections::HashMap, sync::{Arc,atomic::{AtomicU64,AtomicBool,Ordering}},time::{Duration,Instant,SystemTime,UNIX_EPOCH},path::PathBuf};
use tauri::{Manager,AppHandle,State,WebviewWindow};
use tokio::sync::Mutex;
use url::Url;
use reqwest::{Client,Response};
use base64::{Engine as _,engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Sha256,Digest};
use crate::native_rpc::{endpoint,crypt,valid_upload};
#[derive(Clone,Serialize,Deserialize)]
struct Credential{url:String,token:String,refresh:Option<String>,client_id:Option<String>,token_url:Option<String>,expires:Option<u64>}
fn vault(app:&AppHandle)->Result<PathBuf,String>{Ok(app.path().app_config_dir().map_err(|_|"Нет папки настроек")?.join("mcp-vault.bin"))}
fn valid_token(t:&str)->bool{!t.is_empty()&&t.len()<=32768&&!t.chars().any(|c|c.is_control()||c.is_whitespace())}
fn read_credential(app:&AppHandle,url:&Url)->Option<Credential>{use std::io::Read;let f=std::fs::File::open(vault(app).ok()?).ok()?;let mut b=Vec::new();f.take(128*1024+1).read_to_end(&mut b).ok()?;if b.len()>128*1024{return None}let v:Credential=serde_json::from_slice(&crypt(&b,false).ok()?).ok()?;if v.url!=url.as_str()||!valid_token(&v.token){return None}Some(v)}
fn save_credential(app:&AppHandle,c:&Credential)->Result<(),String>{use std::io::Write;let p=vault(app)?;let dir=p.parent().ok_or("Нет папки")?;std::fs::create_dir_all(dir).map_err(|_|"Ошибка хранилища")?;let data=crypt(&serde_json::to_vec(c).map_err(|_|"Ошибка хранилища")?,true)?;let mut f=tempfile::NamedTempFile::new_in(dir).map_err(|_|"Ошибка хранилища")?;f.write_all(&data).map_err(|_|"Ошибка хранилища")?;f.as_file().sync_all().map_err(|_|"Ошибка хранилища")?;f.persist(p).map_err(|_|"Ошибка хранилища")?;Ok(())}
fn now()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()}
type Entry=Arc<Mutex<(Response,usize)>>;
pub struct NativeMcp{http:Client,responses:Mutex<HashMap<u64,Entry>>,next:AtomicU64,authing:AtomicBool,credential_lock:Mutex<()>}
impl NativeMcp{pub fn new()->Result<Self,String>{let http=Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(40)).build().map_err(|_|"Ошибка HTTP")?;Ok(Self{http,responses:Mutex::new(HashMap::new()),next:AtomicU64::new(1),authing:AtomicBool::new(false),credential_lock:Mutex::new(())})}}
fn core(w:&WebviewWindow)->Result<(),String>{if w.label()=="core"{Ok(())}else{Err("Недоступно этому окну".into())}}
fn same_origin(base:&Url,raw:&str)->Result<Url,String>{let u=base.join(raw).map_err(|_|"Invalid URL")?;if u.origin()!=base.origin()||!u.username().is_empty()||u.password().is_some()||u.fragment().is_some(){return Err("Внешний OAuth адрес отклонён".into())}Ok(u)}
async fn json_response(r:Response)->Result<Value,String>{if !r.status().is_success(){return Err(format!("T3 OAuth HTTP {}",r.status().as_u16()))}if r.content_length().is_some_and(|n|n>256*1024){return Err("Слишком большой ответ OAuth".into())}let b=r.bytes().await.map_err(|_|"Ошибка чтения OAuth")?;if b.len()>256*1024{return Err("Слишком большой ответ OAuth".into())}serde_json::from_slice(&b).map_err(|_|"Несовместимый ответ OAuth".into())}
fn token_response(v:Value,base:&Url,client:String,token_url:String,old_refresh:Option<String>)->Result<Credential,String>{let token=v["access_token"].as_str().filter(|t|valid_token(t)).ok_or("Нет токена MCP")?;if !v["token_type"].as_str().is_some_and(|t|t.eq_ignore_ascii_case("bearer")){return Err("Несовместимый OAuth токен".into())}let refresh=v["refresh_token"].as_str().filter(|t|valid_token(t)).map(str::to_owned).or(old_refresh);Ok(Credential{url:base.to_string(),token:token.into(),refresh,client_id:Some(client),token_url:Some(token_url),expires:v["expires_in"].as_u64().map(|n|now().saturating_add(n.min(365*86400)))})}
async fn credential(state:&NativeMcp,app:&AppHandle,base:&Url)->Result<Option<Credential>,String>{
 let _guard=state.credential_lock.lock().await;let Some(c)=read_credential(app,base)else{return Ok(None)};
 if c.expires.is_none_or(|t|t>now()+15){return Ok(Some(c))}
 let (Some(refresh),Some(client),Some(token_url))=(c.refresh.clone(),c.client_id.clone(),c.token_url.clone())else{return Ok(None)};
 let token_url=same_origin(base,&token_url)?;
 let r=state.http.post(token_url.clone()).form(&[("grant_type","refresh_token"),("refresh_token",refresh.as_str()),("client_id",client.as_str()),("resource",base.as_str())]).send().await.map_err(|_|"Ошибка обновления OAuth")?;
 let next=token_response(json_response(r).await?,base,client,token_url.to_string(),Some(refresh))?;save_credential(app,&next)?;Ok(Some(next))
}
#[tauri::command]
pub async fn mcp_manual(window:WebviewWindow,app:AppHandle,state:State<'_,NativeMcp>,url:String,token:Option<String>)->Result<(),String>{
 core(&window)?;let base=endpoint(&url)?;let _guard=state.credential_lock.lock().await;
 if let Some(t)=token{if t.len()>4096||!valid_token(&t){return Err("Некорректный Bearer-токен".into())}save_credential(&app,&Credential{url:base.to_string(),token:t,refresh:None,client_id:None,token_url:None,expires:None})?;}
 else if read_credential(&app,&base).is_some(){std::fs::remove_file(vault(&app)?).map_err(|_|"Не удалось очистить MCP токен")?;}
 Ok(())
}
const TOOLS:&[&str]=&["t3_project_list","t3_thread_list","t3_thread_search","t3_thread_read","t3_thread_launch","t3_thread_send","orchestrator_capabilities","t3_pending_request","t3_thread_configure","t3_attachment_prepare_upload","t3_thread_send_attachments","t3_attachment_discard"];
fn allowed_body(body:&str)->bool{
 if body.len()>4*1024*1024{return false}let Ok(v)=serde_json::from_str::<Value>(body)else{return false};if v["jsonrpc"]!="2.0"{return false}
 match v["method"].as_str(){
 Some("initialize"|"notifications/initialized"|"notifications/cancelled"|"tools/list"|"ping")=>true,
 Some("tools/call")=>{let Some(name)=v["params"]["name"].as_str()else{return false};if !TOOLS.contains(&name){return false}
 let args=&v["params"]["arguments"];match name{"t3_thread_launch"=>args["runtimeMode"]=="approval-required","t3_thread_send"=>args["mode"]=="auto","t3_pending_request"=>args["action"]=="list","t3_thread_configure"=>args.as_object().is_some_and(|o|o.len()==1&&o.contains_key("threadId")),_=>true}},
 None=>v.get("id").is_some()&&(v.get("result").is_some()||v.get("error").is_some()),_=>false}
}
#[derive(Serialize)]pub(crate) struct Started{id:Option<u64>,status:u16,headers:HashMap<String,String>}
#[tauri::command]
pub async fn mcp_http_start(window:WebviewWindow,app:AppHandle,state:State<'_,NativeMcp>,url:String,method:String,headers:HashMap<String,String>,body:Option<String>)->Result<Started,String>{
 core(&window)?;let base=endpoint(&url)?;if !matches!(method.as_str(),"GET"|"POST"|"DELETE")||method=="POST"&&!body.as_deref().is_some_and(allowed_body)||method!="POST"&&body.is_some(){return Err("Некорректный MCP запрос".into())}
 let mut req=state.http.request(reqwest::Method::from_bytes(method.as_bytes()).map_err(|_|"Invalid method")?,base.clone());
 for (k,v) in headers{if !matches!(k.to_ascii_lowercase().as_str(),"accept"|"content-type"|"mcp-session-id"|"mcp-protocol-version"|"last-event-id")||v.len()>4096||v.contains(['\r','\n']){return Err("Недопустимый MCP заголовок".into())}req=req.header(k,v);}
 if let Some(c)=credential(&state,&app,&base).await?{req=req.bearer_auth(c.token);}
 if let Some(b)=body{req=req.body(b);}
 let r=req.send().await.map_err(|_|"Нет связи с T3 MCP")?;let status=r.status().as_u16();let mut headers=HashMap::new();for k in ["content-type","mcp-session-id","mcp-protocol-version","www-authenticate","retry-after"]{if let Some(v)=r.headers().get(k).and_then(|v|v.to_str().ok()).filter(|v|v.len()<=8192){headers.insert(k.into(),v.into());}}
 if matches!(status,204|205|304)||r.content_length()==Some(0){return Ok(Started{id:None,status,headers})}
 if r.content_length().is_some_and(|n|n>32*1024*1024){return Err("MCP ответ слишком большой".into())}
 let mut entries=state.responses.lock().await;if entries.len()>=16{return Err("Слишком много MCP соединений".into())}let id=state.next.fetch_add(1,Ordering::SeqCst);entries.insert(id,Arc::new(Mutex::new((r,0))));Ok(Started{id:Some(id),status,headers})
}
#[tauri::command]
pub async fn mcp_http_read(window:WebviewWindow,state:State<'_,NativeMcp>,id:u64)->Result<Option<Vec<u8>>,String>{
 core(&window)?;let entry=state.responses.lock().await.get(&id).cloned().ok_or("Соединение MCP закрыто")?;let mut e=entry.lock().await;
 match e.0.chunk().await{Ok(Some(b))=>{e.1+=b.len();if e.1>32*1024*1024{drop(e);state.responses.lock().await.remove(&id);return Err("MCP ответ слишком большой".into())}Ok(Some(b.to_vec()))},Ok(None)=>{drop(e);state.responses.lock().await.remove(&id);Ok(None)},Err(_)=>{drop(e);state.responses.lock().await.remove(&id);Err("MCP поток прерван".into())}}
}
#[tauri::command]
pub async fn mcp_http_close(window:WebviewWindow,state:State<'_,NativeMcp>,id:u64)->Result<(),String>{core(&window)?;state.responses.lock().await.remove(&id);Ok(())}
#[tauri::command]
pub async fn mcp_upload(window:WebviewWindow,state:State<'_,NativeMcp>,url:String,relative_url:String,mime_type:String,bytes:Vec<u8>)->Result<(),String>{core(&window)?;let base=endpoint(&url)?;let path=valid_upload(&base,&relative_url,&mime_type,&bytes)?;let r=state.http.post(path).header("content-type",mime_type).body(bytes).send().await.map_err(|_|"Не удалось загрузить изображение")?;if r.status().as_u16()!=204{return Err(format!("MCP загрузка HTTP {}",r.status().as_u16()))}Ok(())}
fn random()->Result<String,String>{let mut b=[0u8;32];getrandom::fill(&mut b).map_err(|_|"Нет безопасной случайности")?;Ok(URL_SAFE_NO_PAD.encode(b))}
fn wait_callback(listener:std::net::TcpListener,state:String)->Result<String,String>{
 use std::io::{Read,Write};let start=Instant::now();listener.set_nonblocking(true).map_err(|_|"Ошибка callback")?;
 while start.elapsed()<Duration::from_secs(240){match listener.accept(){
  Ok((mut stream,_))=>{let _=stream.set_read_timeout(Some(Duration::from_secs(2)));let mut b=[0;8192];let n=stream.read(&mut b).unwrap_or(0);let raw=String::from_utf8_lossy(&b[..n]);let target=raw.lines().next().and_then(|l|{let mut p=l.split_whitespace();if p.next()!=Some("GET"){return None}p.next()});
   if let Some(url)=target.and_then(|t|Url::parse(&format!("http://127.0.0.1{t}")).ok()).filter(|u|u.path()=="/callback"){
    let q=url.query_pairs().collect::<HashMap<_,_>>();if q.get("state").is_some_and(|s|s.as_ref()==state){let code=q.get("code").filter(|c|!c.is_empty()&&c.len()<8192).map(|c|c.to_string());let body=if code.is_some(){"Connected. You can close this tab."}else{"Authorization declined."};let _=write!(stream,"HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body);return code.ok_or("Вход не подтверждён".into());}}
   let _=stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  },Err(e) if e.kind()==std::io::ErrorKind::WouldBlock=>std::thread::sleep(Duration::from_millis(60)),Err(_)=>return Err("Ошибка callback OAuth".into())}}
 Err("Время входа истекло".into())
}
async fn authorize(state:&NativeMcp,app:&AppHandle,base:Url)->Result<(),String>{
 let _guard=state.credential_lock.lock().await;
 if read_credential(app,&base).is_some_and(|c|c.client_id.is_none()){return Err("Удали ручной Bearer-токен перед OAuth".into())}
 let meta=json_response(state.http.get(same_origin(&base,"/.well-known/oauth-authorization-server")?).send().await.map_err(|_|"Сервер OAuth недоступен")?).await?;
 let field=|k:&str|meta[k].as_str().ok_or("T3 не предоставил OAuth endpoint").and_then(|v|same_origin(&base,v).map_err(|_|"Внешний OAuth endpoint"));
 let mut auth=field("authorization_endpoint")?;let register=field("registration_endpoint")?;let token=field("token_endpoint")?;
 let listener=std::net::TcpListener::bind(("127.0.0.1",0)).map_err(|_|"Не удалось открыть callback")?;let redirect=format!("http://127.0.0.1:{}/callback",listener.local_addr().map_err(|_|"Ошибка callback")?.port());
 let reg=json_response(state.http.post(register).json(&json!({"client_name":"T3 Companion Tauri MCP","redirect_uris":[redirect],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none"})).send().await.map_err(|_|"Ошибка регистрации MCP")?).await?;
 let client=reg["client_id"].as_str().filter(|s|valid_token(s)).ok_or("Нет идентификатора MCP клиента")?.to_owned();
 let nonce=random()?;let verifier=random()?;let challenge=URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
 auth.query_pairs_mut().extend_pairs([("response_type","code"),("client_id",client.as_str()),("redirect_uri",redirect.as_str()),("state",nonce.as_str()),("code_challenge",challenge.as_str()),("code_challenge_method","S256"),("resource",base.as_str())]);
 // Only invoked by the user's explicit OAuth button. No background browser opens.
 open::that(auth.as_str()).map_err(|_|"Не удалось открыть вход T3")?;
 let code=tauri::async_runtime::spawn_blocking(move||wait_callback(listener,nonce)).await.map_err(|_|"Ошибка callback")??;
 let r=state.http.post(token.clone()).form(&[("grant_type","authorization_code"),("code",code.as_str()),("redirect_uri",redirect.as_str()),("client_id",client.as_str()),("code_verifier",verifier.as_str()),("resource",base.as_str())]).send().await.map_err(|_|"Ошибка обмена OAuth")?;
 let c=token_response(json_response(r).await?,&base,client,token.to_string(),None)?;save_credential(app,&c)
}
#[tauri::command]
pub async fn mcp_authorize(window:WebviewWindow,app:AppHandle,state:State<'_,NativeMcp>,url:String)->Result<(),String>{core(&window)?;let base=endpoint(&url)?;if state.authing.swap(true,Ordering::SeqCst){return Err("OAuth уже выполняется".into())}let r=authorize(&state,&app,base).await;state.authing.store(false,Ordering::SeqCst);r}
#[cfg(test)]
mod tests{use super::*;#[test]fn restricted_mcp(){let v=json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"t3_thread_launch","arguments":{"runtimeMode":"approval-required"}}});assert!(allowed_body(&v.to_string()));let mut bad=v.clone();bad["params"]["arguments"]["runtimeMode"]=json!("full-access");assert!(!allowed_body(&bad.to_string()));bad["params"]["name"]=json!("t3_project_update");assert!(!allowed_body(&bad.to_string()));assert!(allowed_body(r#"{"jsonrpc":"2.0","method":"tools/list","id":1}"#));let b=endpoint("http://localhost:3773/mcp").unwrap();assert!(same_origin(&b,"https://outside.example/token").is_err());assert!(valid_token("fixture-only"));assert!(!valid_token("bad token"));assert_eq!(random().unwrap().len(),43);}}
