use serde::{Deserialize,Serialize};
use serde_json::Value;
#[cfg(test)] use serde_json::json;
use std::{collections::HashMap, sync::{Arc,Mutex,atomic::{AtomicBool,AtomicU64,Ordering}}, time::{Duration,SystemTime,UNIX_EPOCH}, path::Path};
use tauri::{AppHandle,Emitter,Manager,State,WebviewWindow};
use tokio::sync::mpsc;
use tokio_tungstenite::{connect_async,tungstenite::Message};
use futures_util::{SinkExt,StreamExt};
use url::Url;

const SCOPE:&str="orchestration:read orchestration:operate";
const MAX_FRAME:usize=32*1024*1024;
const MAX_IMAGE:usize=10*1024*1024;
fn now_ms()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64}
pub(crate) fn endpoint(raw:&str)->Result<Url,String>{
 let u=Url::parse(raw.trim()).map_err(|_|"Некорректный адрес T3")?;
 if !matches!(u.host_str(),Some("localhost"|"127.0.0.1"|"[::1]"))||!matches!(u.scheme(),"http"|"https")||!u.username().is_empty()||u.password().is_some()||u.query().is_some()||u.fragment().is_some()||u.path()!="/mcp"{return Err("Допускается только локальный адрес T3 Code /mcp".into());}Ok(u)
}
fn path_at(base:&Url,path:&str)->Result<Url,String>{let u=base.join(path).map_err(|_|"Некорректный адрес")?;if u.origin()!=base.origin()||!u.username().is_empty()||u.password().is_some(){return Err("Внешний адрес заблокирован".into());}Ok(u)}
fn extract_pair(base:&Url,raw:&str)->Result<String,String>{
 let raw=raw.trim();if raw.is_empty()||raw.len()>4096{return Err("Нужна авторизованная ссылка RPC".into());}
 let token=if raw.starts_with("http://")||raw.starts_with("https://"){
   let u=Url::parse(raw).map_err(|_|"Некорректная ссылка")?;
   if !matches!(u.host_str(),Some("localhost"|"127.0.0.1"|"[::1]"))||u.scheme()!=base.scheme()||u.port_or_known_default()!=base.port_or_known_default()||!u.username().is_empty()||u.password().is_some()||u.path()!="/pair"{return Err("Ссылка относится к другому серверу".into());}
   url::form_urlencoded::parse(u.fragment().unwrap_or("").as_bytes()).find(|(k,_)|k=="token").map(|(_,v)|v.into_owned()).unwrap_or_default()
 }else{raw.to_owned()};
 if token.is_empty()||token.len()>1024||token.chars().any(|c|c.is_whitespace()||c.is_control())||["READ-","SUPERVISED-","EDITS-","AUTO-","FULL-"].iter().any(|prefix|token.to_ascii_uppercase().starts_with(prefix)){return Err("Нужна нативная ссылка RPC, не код MCP".into())}
 Ok(token)
}
#[derive(Clone,Serialize,Deserialize)]
struct Credential{url:String,token:String,expires_at:u64}
impl Credential{fn valid(&self)->bool{self.expires_at>now_ms()&&!self.token.is_empty()&&endpoint(&self.url).is_ok()}}

#[cfg(windows)]
pub(crate) fn crypt(input:&[u8],encrypt:bool)->Result<Vec<u8>,String>{
 use windows_sys::Win32::{Security::Cryptography::{CryptProtectData,CryptUnprotectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN},Foundation::LocalFree};
 let mut in_blob=CRYPT_INTEGER_BLOB{cbData:input.len().try_into().map_err(|_|"Данные слишком велики")?,pbData:input.as_ptr() as *mut u8};
 let mut output=CRYPT_INTEGER_BLOB{cbData:0,pbData:std::ptr::null_mut()};
 let status=unsafe{if encrypt{CryptProtectData(&mut in_blob,std::ptr::null(),std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null_mut(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}else{CryptUnprotectData(&mut in_blob,std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null_mut(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}};
 if status==0{return Err("Не удалось использовать защищённое хранилище Windows".into());}
 if output.pbData.is_null() || output.cbData==0{if !output.pbData.is_null(){unsafe{LocalFree(output.pbData as *mut _);}}return Err("Пустые защищённые данные".into());}
 let result=unsafe{std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec()};
 unsafe{LocalFree(output.pbData as *mut _);};Ok(result)
}
#[cfg(not(windows))]
pub(crate) fn crypt(_: &[u8],_: bool)->Result<Vec<u8>,String>{Err("Защищённое хранилище не реализовано для этой ОС".into())}
fn store_credential(path:&Path,credential:&Credential)->Result<(),String>{
 use std::io::Write;
 let parent=path.parent().ok_or("Нет папки настроек")?;std::fs::create_dir_all(parent).map_err(|_|"Не удалось создать настройки")?;
 let data=crypt(&serde_json::to_vec(credential).map_err(|_|"Некорректные данные")?,true)?;
 let mut tmp=tempfile::NamedTempFile::new_in(parent).map_err(|_|"Не удалось создать файл настроек")?;
 tmp.write_all(&data).map_err(|_|"Не удалось сохранить настройки")?;tmp.as_file().sync_all().map_err(|_|"Не удалось сохранить настройки")?;
 tmp.persist(path).map_err(|_|"Не удалось сохранить настройки")?;Ok(())
}
fn load_credential(path:&Path)->Option<Credential>{let data=std::fs::read(path).ok()?;if data.len()>128*1024{return None}let json=crypt(&data,false).ok()?;let c:Credential=serde_json::from_slice(&json).ok()?;c.valid().then_some(c)}
fn vault_path(app:&AppHandle)->Result<std::path::PathBuf,String>{Ok(app.path().app_config_dir().map_err(|_|"Не удалось открыть настройки")?.join("rpc-vault.bin"))}

struct SocketEntry{tx:mpsc::Sender<Message>,generation:u64,closed:Arc<AtomicBool>}
pub struct NativeRpc{
 auth:Mutex<Option<Credential>>,client:reqwest::Client,sockets:tokio::sync::Mutex<HashMap<u64,SocketEntry>>,next:AtomicU64,generation:AtomicU64
}
impl NativeRpc{
 pub fn new()->Result<Self,String>{
  let client=reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(25)).build().map_err(|_|"Не удалось создать локальный HTTP клиент")?;
  Ok(Self{auth:Mutex::new(None),client,sockets:tokio::sync::Mutex::new(HashMap::new()),next:AtomicU64::new(1),generation:AtomicU64::new(1)})
 }
 fn credential(&self,app:&AppHandle)->Result<Credential,String>{
  let mut c=self.auth.lock().map_err(|_|"Ошибка хранилища")?;
  if c.as_ref().is_none_or(|v|!v.valid()){*c=load_credential(&vault_path(app)?);}
  c.clone().filter(|v|v.valid()).ok_or_else(||"Требуется подключение RPC".into())
 }
 async fn pair(&self,base:Url,code:String)->Result<Credential,String>{
  let r=self.client.post(path_at(&base,"/oauth/token")?).header("x-t3-orchestration-protocol","2").form(&[("grant_type","urn:ietf:params:oauth:grant-type:token-exchange"),("subject_token",code.as_str()),("subject_token_type","urn:t3:params:oauth:token-type:environment-bootstrap"),("requested_token_type","urn:ietf:params:oauth:token-type:access_token"),("scope",SCOPE),("client_label","T3 Companion Tauri RPC"),("client_device_type","bot"),("client_os","win32")]).send().await.map_err(|_|"Нет связи с T3 Code")?;
  if !r.status().is_success(){return Err(format!("T3 отклонил ссылку подключения ({})",r.status().as_u16()));}
  let v:Value=r.json().await.map_err(|_|"Некорректный ответ авторизации T3")?;
  let mut scopes=v["scope"].as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>();scopes.sort_unstable();
  let seconds=v["expires_in"].as_u64().unwrap_or(0);
  let token=v["access_token"].as_str().unwrap_or("");
  if v["token_type"]!="Bearer"||scopes!=["orchestration:operate","orchestration:read"]||seconds==0||seconds>365*24*3600||token.is_empty()||token.len()>32768{return Err("Неверные права или срок действия RPC".into());}
  Ok(Credential{url:base.to_string(),token:token.to_owned(),expires_at:now_ms().saturating_add(seconds*1000)})
 }
 async fn shell(&self,c:&Credential)->Result<Value,String>{
  let r=self.client.get(path_at(&endpoint(&c.url)?,"/api/orchestration/shell")?).bearer_auth(&c.token).header("x-t3-orchestration-protocol","2").send().await.map_err(|_|"Нет связи с T3 Code")?;
  if !r.status().is_success(){return Err(format!("T3 RPC HTTP {}",r.status().as_u16()));}
  if r.content_length().is_some_and(|n|n>MAX_FRAME as u64){return Err("Ответ T3 слишком велик".into());}
  let b=r.bytes().await.map_err(|_|"Не удалось прочитать ответ T3")?;if b.len()>MAX_FRAME{return Err("Ответ T3 слишком велик".into())}let v:Value=serde_json::from_slice(&b).map_err(|_|"Несовместимый снимок T3")?;if !v["threads"].is_array()||!v["projects"].is_array(){return Err("Несовместимый снимок T3".into());}Ok(v)
 }
 async fn ticket(&self,c:&Credential)->Result<Url,String>{
  let base=endpoint(&c.url)?;
  let r=self.client.post(path_at(&base,"/api/auth/websocket-ticket/rpc")?).bearer_auth(&c.token).header("x-t3-orchestration-protocol","2").send().await.map_err(|_|"Нет связи с T3 Code")?;
  if !r.status().is_success(){return Err(format!("T3 RPC HTTP {}",r.status().as_u16()));}
  let v:Value=r.json().await.map_err(|_|"Некорректный билет RPC")?;
  let ticket=v["ticket"].as_str().filter(|t|!t.is_empty()&&t.len()<=4096).ok_or("Некорректный билет RPC")?;
  let mut u=path_at(&base,"/ws")?;u.set_scheme(if base.scheme()=="https"{"wss"}else{"ws"}).map_err(|_|"Некорректный протокол")?;u.query_pairs_mut().append_pair("orchestrationProtocol","2").append_pair("wsTicket",ticket);Ok(u)
 }
 async fn stop_all(&self){self.generation.fetch_add(1,Ordering::SeqCst);let mut sockets=self.sockets.lock().await;for (_,s) in sockets.drain(){s.closed.store(true,Ordering::SeqCst);let _=s.tx.try_send(Message::Close(None));}}
}
fn core(window:&WebviewWindow)->Result<(),String>{if window.label()=="core"{Ok(())}else{Err("Недоступно этому окну".into())}}
fn allowed_frame(raw:&str)->bool{
 if raw.len()>MAX_FRAME{return false}
 let Ok(v)=serde_json::from_str::<Value>(raw) else{return false};
 match v["_tag"].as_str(){
  Some("Ping"|"Pong")=>true,
  Some("Ack"|"Interrupt")=>v["requestId"].is_string(),
  Some("Request")=>{
   if !v["id"].is_string(){return false}
   let tag=v["tag"].as_str().unwrap_or("");
   match tag {
    "server.probe"|"server.getConfig"|"orchestration.searchThreads"|"orchestration.getThreadProjection"|"orchestration.subscribeShell"|"orchestration.subscribeThread"|"projects.ensureScratch"|"attachments.createUploadUrl"|"attachments.delete"=>v["payload"].is_object(),
    "orchestration.launchThread"=>v["payload"]["runtimeMode"]=="approval-required"&&v["payload"]["creationSource"]=="web"&&v["payload"]["reuseExistingThread"]==false,
    "orchestration.dispatchCommand"=>match v["payload"]["type"].as_str(){Some("message.dispatch")=>v["payload"]["createdBy"]=="user"&&v["payload"]["creationSource"]=="web"&&v["payload"].get("runtimeMode").is_none(),Some("runtime-request.respond")=>matches!(v["payload"]["decision"].as_str(),Some("accept"|"decline"))&&v["payload"]["createdBy"]=="user"&&v["payload"]["creationSource"]=="web",_=>false},
    _=>false
   }
  },_=>false
 }
}
pub(crate) fn valid_upload(base:&Url,raw:&str,mime:&str,bytes:&[u8])->Result<Url,String>{
 if raw.len()>4096||bytes.is_empty()||bytes.len()>MAX_IMAGE{return Err("Некорректный размер вложения".into());}
 let valid=match mime{"image/png"=>bytes.len()>=24&&bytes.starts_with(b"\x89PNG\r\n\x1a\n")&&&bytes[12..16]==b"IHDR","image/jpeg"=>bytes.starts_with(&[255,216,255])&&bytes.len()>=4,"image/gif"=>bytes.len()>=13&&(bytes.starts_with(b"GIF87a")||bytes.starts_with(b"GIF89a")),"image/webp"=>bytes.len()>=16&&bytes.starts_with(b"RIFF")&&&bytes[8..12]==b"WEBP",_=>false};if !valid{return Err("Несовместимое вложение".into())}
 let u=path_at(base,raw)?;
 let rest=u.path().strip_prefix("/api/attachments/upload/").ok_or("Некорректный путь загрузки")?;
 let mut parts=rest.split('.');
 let ok=|s:&str|!s.is_empty()&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-');
 if !parts.next().is_some_and(ok)||!parts.next().is_some_and(ok)||parts.next().is_some()||u.query().is_some()||u.fragment().is_some(){return Err("Некорректный путь загрузки".into());}Ok(u)
}
#[derive(Clone,Serialize)]
struct SocketEvent{id:u64,kind:String,data:Option<String>}
fn emit(app:&AppHandle,id:u64,kind:&str,data:Option<String>){let _=app.emit_to("core","native-rpc-socket",SocketEvent{id,kind:kind.into(),data});}

#[tauri::command]
pub fn rpc_authorized(window:WebviewWindow,app:AppHandle,state:State<'_,NativeRpc>,url:Option<String>)->Result<bool,String>{core(&window)?;Ok(state.credential(&app).is_ok_and(|c|url.as_ref().is_none_or(|u|endpoint(u).is_ok_and(|v|v.as_str()==c.url))))}
#[tauri::command]
pub async fn rpc_pair(window:WebviewWindow,app:AppHandle,state:State<'_,NativeRpc>,url:String,code:String)->Result<bool,String>{
 core(&window)?;let base=endpoint(&url)?;let code=extract_pair(&base,&code)?;
 let c=state.pair(base,code).await?;store_credential(&vault_path(&app)?,&c)?;state.stop_all().await;*state.auth.lock().map_err(|_|"Ошибка хранилища")?=Some(c);Ok(true)
}
#[tauri::command]
pub async fn rpc_shell(window:WebviewWindow,app:AppHandle,state:State<'_,NativeRpc>)->Result<Value,String>{core(&window)?;state.shell(&state.credential(&app)?).await}
#[tauri::command]
pub async fn rpc_socket_open(window:WebviewWindow,app:AppHandle,state:State<'_,NativeRpc>)->Result<u64,String>{
 core(&window)?;let c=state.credential(&app)?;let gen=state.generation.load(Ordering::SeqCst);
 let u=state.ticket(&c).await?;
 let (socket,_)=tokio::time::timeout(Duration::from_secs(12),connect_async(u.as_str())).await.map_err(|_|"Нет ответа RPC")?.map_err(|_|"Нет связи RPC")?;
 if gen!=state.generation.load(Ordering::SeqCst){return Err("Сессия изменена".into())}
 let (tx,mut rx)=mpsc::channel::<Message>(64);let (mut write,mut read)=socket.split();let id=state.next.fetch_add(1,Ordering::SeqCst);let closed=Arc::new(AtomicBool::new(false));
 {let mut rows=state.sockets.lock().await;if rows.len()>=4{return Err("Слишком много RPC соединений".into());}rows.insert(id,SocketEntry{tx,generation:gen,closed:closed.clone()});}
 tauri::async_runtime::spawn(async move{
  loop{if closed.load(Ordering::SeqCst){break;}tokio::select!{
   next=rx.recv()=>{match next{Some(m)=>{if closed.load(Ordering::SeqCst){break;}let closing=matches!(m,Message::Close(_));if write.send(m).await.is_err()||closing{break;}},None=>break}}
   next=read.next()=>{match next{Some(Ok(Message::Text(t))) if t.len()<=MAX_FRAME=>emit(&app,id,"message",Some(t.to_string())),Some(Ok(Message::Ping(v)))=>{if write.send(Message::Pong(v)).await.is_err(){break}},Some(Ok(Message::Pong(_)))=>{},_=>break}}
  }}
  let _=app.state::<NativeRpc>().sockets.lock().await.remove(&id);emit(&app,id,"close",None);
 });
 Ok(id)
}
#[tauri::command]
pub async fn rpc_socket_send(window:WebviewWindow,state:State<'_,NativeRpc>,id:u64,frame:String)->Result<(),String>{
 core(&window)?;if !allowed_frame(&frame){return Err("Недопустимый кадр RPC".into());}
 let tx={let rows=state.sockets.lock().await;rows.get(&id).filter(|s|!s.closed.load(Ordering::SeqCst)&&s.generation==state.generation.load(Ordering::SeqCst)).map(|s|s.tx.clone()).ok_or("RPC отключён")?};
 tx.try_send(Message::Text(frame.into())).map_err(|_|"RPC канал занят или закрыт".into())
}
#[tauri::command]
pub async fn rpc_socket_close(window:WebviewWindow,state:State<'_,NativeRpc>,id:u64)->Result<(),String>{core(&window)?;if let Some(row)=state.sockets.lock().await.remove(&id){row.closed.store(true,Ordering::SeqCst);let _=row.tx.try_send(Message::Close(None));}Ok(())}
#[tauri::command]
pub async fn rpc_upload(window:WebviewWindow,app:AppHandle,state:State<'_,NativeRpc>,relative_url:String,mime_type:String,bytes:Vec<u8>)->Result<(),String>{
 core(&window)?;let c=state.credential(&app)?;let u=valid_upload(&endpoint(&c.url)?,&relative_url,&mime_type,&bytes)?;
 let r=state.client.post(u).header("Content-Type",&mime_type).body(bytes).send().await.map_err(|_|"Ошибка загрузки вложения")?;
 if r.status().as_u16()!=204{return Err("Не удалось загрузить вложение RPC".into())}Ok(())
}
#[cfg(test)] mod tests{
 use super::*;
 #[test]fn local_only(){assert!(endpoint("http://localhost:3773/mcp").is_ok());assert!(endpoint("https://127.0.0.1:3773/mcp").is_ok());for bad in ["http://192.168.1.1:3773/mcp","http://localhost:3773/anything","http://evil@localhost:3773/mcp","http://localhost:3773/mcp?token=bad"]{assert!(endpoint(bad).is_err());}}
 #[test]fn pair_scope(){let base=endpoint("http://localhost:3773/mcp").unwrap();assert_eq!(extract_pair(&base,"http://127.0.0.1:3773/pair#token=fixture").unwrap(),"fixture");assert!(extract_pair(&base,"http://example.org:3773/pair#token=fixture").is_err());assert!(extract_pair(&base,"SUPERVISED-test").is_err());}
 #[test]fn restricted_commands(){let f=|tag:&str,payload:Value|json!({"_tag":"Request","id":"1","tag":tag,"payload":payload}).to_string();assert!(allowed_frame(&f("server.probe",json!({}))));assert!(!allowed_frame(&f("settings.set",json!({}))));assert!(!allowed_frame(&f("orchestration.launchThread",json!({"runtimeMode":"full-access","creationSource":"web","reuseExistingThread":false}))));assert!(!allowed_frame(&f("orchestration.launchThread",json!({"runtimeMode":"approval-required","creationSource":"web","reuseExistingThread":true}))));assert!(allowed_frame(&f("orchestration.launchThread",json!({"runtimeMode":"approval-required","creationSource":"web","reuseExistingThread":false}))));assert!(allowed_frame(&f("orchestration.dispatchCommand",json!({"type":"runtime-request.respond","decision":"accept","createdBy":"user","creationSource":"web"}))));assert!(!allowed_frame(&f("orchestration.dispatchCommand",json!({"type":"runtime-request.respond","decision":"acceptForSession","createdBy":"user","creationSource":"web"}))));}
 #[test]fn upload_path_and_magic(){let base=endpoint("http://localhost:3773/mcp").unwrap();let mut png=b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR".to_vec();png.resize(24,0);assert!(valid_upload(&base,"/api/attachments/upload/a.b","image/png",&png).is_ok());assert!(valid_upload(&base,"https://evil.example/api/attachments/upload/a.b","image/png",&png).is_err());assert!(valid_upload(&base,"/api/attachments/upload/a.b?token=x","image/png",&png).is_err());}
}

#[cfg(all(test,windows))] mod vault_tests {
 use super::*;
 #[test] fn protected_fixture_round_trip(){let d=tempfile::tempdir().unwrap();let p=d.path().join("test-vault");let c=Credential{url:"http://localhost:3773/mcp".into(),token:"fixture-not-a-real-token".into(),expires_at:now_ms()+60000};store_credential(&p,&c).unwrap();let b=std::fs::read(&p).unwrap();assert!(!b.windows(c.token.len()).any(|x|x==c.token.as_bytes()));let r=load_credential(&p).unwrap();assert_eq!(r.token,c.token);assert_eq!(r.url,c.url);}
}
