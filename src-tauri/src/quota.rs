use serde_json::{Value,json};
use std::sync::Mutex;
use tauri::{AppHandle,Emitter,Manager,PhysicalPosition,LogicalSize,State,WebviewUrl,WebviewWindow,WebviewWindowBuilder};
#[derive(Default)]
pub struct Quota(Mutex<Hover>);
#[derive(Default)]
struct Hover{generation:u64,entered:bool,value:Option<Value>}
fn valid_id(id:&str)->bool{!id.is_empty()&&id.len()<=81&&id.as_bytes()[0].is_ascii_alphanumeric()&&id.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))}
fn sanitize(data:Value,id:&str)->Value{
 if data["instanceId"]!=id||data["enabled"]!=true{return Value::Null}
 let usage=&data["usageLimits"];
 let str_field=|v:&Value,n:usize| v.as_str().map(|s|s.chars().take(n).collect::<String>());
 let windows=usage["windows"].as_array().into_iter().flatten().take(2).map(|w|json!({
  "kind":str_field(&w["kind"],20),"label":str_field(&w["label"],20),"usedPercent":w["usedPercent"].as_f64(),"resetsAt":str_field(&w["resetsAt"],64),"windowDurationMins":w["windowDurationMins"].as_f64()
 })).collect::<Vec<_>>();
 json!({"instanceId":id,"enabled":true,"displayName":str_field(&data["displayName"],55),"usageLimits":{"checkedAt":str_field(&usage["checkedAt"],64),"windows":windows}})
}
#[tauri::command]
pub fn quota_cache(window:WebviewWindow,app:AppHandle,url:String,instance:String)->Result<Value,String>{
 if window.label()!="core"||!valid_id(&instance){return Err("Недоступный провайдер".into())}
 let u=url::Url::parse(&url).map_err(|_|"Invalid URL")?;
 if !matches!(u.host_str(),Some("localhost"|"127.0.0.1"|"[::1]"))||!matches!(u.scheme(),"http"|"https")||u.port()!=Some(3773)||u.path()!="/mcp"||u.query().is_some()||u.fragment().is_some()||!u.username().is_empty()||u.password().is_some(){return Ok(Value::Null)}
 let path=std::env::var_os("T3CODE_HOME").map(std::path::PathBuf::from).or_else(||app.path().home_dir().ok().map(|p|p.join(".t3"))).ok_or("Нет папки T3")?.join("caches").join(format!("{instance}.json"));
 use std::io::Read;let Ok(f)=std::fs::File::open(path)else{return Ok(Value::Null)};let mut data=Vec::new();
 if f.take(2*1024*1024+1).read_to_end(&mut data).is_err()||data.len()>2*1024*1024{return Ok(Value::Null)}
 Ok(sanitize(serde_json::from_slice(&data).unwrap_or(Value::Null),&instance))
}
#[tauri::command]
pub fn quota_hover(window:WebviewWindow,app:AppHandle,state:State<'_,Quota>,entered:bool)->Result<(),String>{
 if window.label()!="pet"{return Err("Invalid caller".into())}
 let generation={let mut s=state.0.lock().map_err(|_|"Quota lock")?;s.generation+=1;s.entered=entered;s.value=None;s.generation};
 if let Some(w)=app.get_webview_window("limits"){let _=w.hide();}
 app.emit_to("core","companion-hover",json!({"generation":generation,"entered":entered})).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn quota_ready(window:WebviewWindow,state:State<'_,Quota>)->Result<Option<Value>,String>{if window.label()!="limits"{return Err("Invalid caller".into())}Ok(state.0.lock().map_err(|_|"Quota lock")?.value.clone())}
#[tauri::command]
pub fn quota_publish(window:WebviewWindow,app:AppHandle,state:State<'_,Quota>,generation:u64,value:Value)->Result<(),String>{
 if window.label()!="core"||serde_json::to_string(&value).map_err(|_|"Invalid quota")?.len()>8192{return Err("Invalid caller or quota".into())}
 let rows=value["rows"].as_array().ok_or("Invalid quota")?;if rows.len()>2{return Err("Invalid quota".into())}
 let mut s=state.0.lock().map_err(|_|"Quota lock")?;if s.generation!=generation||!s.entered{return Ok(())}
 let pet=app.get_webview_window("pet").ok_or("No pet")?;if !pet.is_visible().unwrap_or(false){return Ok(())}
 let w=app.get_webview_window("limits").ok_or("No limits")?;let m=pet.current_monitor().map_err(|e|e.to_string())?.ok_or("No monitor")?;let work=m.work_area();let scale=m.scale_factor();
 let width=290.0_f64;let height=if rows.len()>1{126.0_f64}else if rows.len()==1{79.0}else{70.0};
 let pos=pet.outer_position().map_err(|e|e.to_string())?;let size=pet.outer_size().map_err(|e|e.to_string())?;let wi=(width*scale).round() as i32;let he=(height*scale).round() as i32;let gap=(7.0*scale).round() as i32;
 let anchor=app.get_webview_window("task").filter(|t|t.is_visible().unwrap_or(false)).and_then(|t|t.outer_position().ok()).map(|p|p.y.min(pos.y)).unwrap_or(pos.y);
 let y=if anchor-he-gap>=work.position.y{anchor-he-gap}else{pos.y+size.height as i32+gap};
 w.set_size(LogicalSize::new(width,height)).map_err(|e|e.to_string())?;w.set_position(PhysicalPosition::new((pos.x+size.width as i32/2-wi/2).clamp(work.position.x,work.position.x+(work.size.width as i32-wi).max(0)),y.clamp(work.position.y,work.position.y+(work.size.height as i32-he).max(0)))).map_err(|e|e.to_string())?;
 s.value=Some(value.clone());app.emit_to("limits","companion-quota",value).map_err(|e|e.to_string())?;w.show().map_err(|e|e.to_string())?;w.set_always_on_top(true).map_err(|e|e.to_string())
}
pub fn dismiss(app:&AppHandle){if let Ok(mut s)=app.state::<Quota>().0.lock(){s.generation+=1;s.entered=false;s.value=None;}if let Some(w)=app.get_webview_window("limits"){let _=w.hide();}}
pub fn build(app:&mut tauri::App)->Result<(),Box<dyn std::error::Error>>{
 let _=WebviewWindowBuilder::new(app,"limits",WebviewUrl::App("limits.html".into())).title("T3 Companion · Лимиты").inner_size(290.0,126.0).decorations(false).transparent(true).shadow(false).always_on_top(true).focusable(false).focused(false).skip_taskbar(true).resizable(false).visible(false).build()?;Ok(())
}
#[cfg(test)]
mod tests{use super::*;#[test]fn safe_cache_projection(){let x=sanitize(json!({"instanceId":"codex","enabled":true,"accessToken":"fixture-secret","usageLimits":{"checkedAt":"2026-12-21T11:00:00Z","windows":[{"kind":"session","usedPercent":27,"secret":"no"}]}}),"codex");assert!(x["accessToken"].is_null());assert!(x["usageLimits"]["windows"][0]["secret"].is_null());assert_eq!(x["usageLimits"]["windows"][0]["usedPercent"],27.0);assert!(!valid_id("../codex"));assert!(!valid_id("a/b"));assert!(valid_id("codex"));}}
