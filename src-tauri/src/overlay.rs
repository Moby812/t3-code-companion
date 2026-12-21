use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle,Emitter,Manager,PhysicalPosition,LogicalSize,State,WebviewUrl,WebviewWindow,WebviewWindowBuilder};
#[derive(Clone,Default,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct OverlaySnapshot{pub sequence:u64,pub task:Option<Value>,pub offer:Option<Value>,pub approval:Option<Value>}
#[derive(Default)]
pub struct Overlay(pub Mutex<OverlaySnapshot>);
fn render(app:&AppHandle,s:&OverlaySnapshot)->Result<(),String>{
 let w=app.get_webview_window("task").ok_or("No task window")?;
 let visible=s.task.is_some()||s.offer.is_some()||s.approval.is_some();
 if !visible{let _=w.hide();return Ok(())}
 let pet=app.get_webview_window("pet").ok_or("No pet")?;
 if !pet.is_visible().unwrap_or(false){let _=w.hide();return Ok(())}
 let m=pet.current_monitor().map_err(|e|e.to_string())?.ok_or("No monitor")?;let work=m.work_area();let scale=m.scale_factor();
 let width=(if s.approval.is_some(){350.0_f64}else if s.offer.is_some(){280.0}else{250.0}).min(work.size.width as f64/scale);
 let height=(if s.approval.is_some(){216.0_f64}else if s.offer.is_some(){114.0}else{48.0}).min(work.size.height as f64/scale);
 let wi=(width*scale).round() as i32;let he=(height*scale).round() as i32;let pos=pet.outer_position().map_err(|e|e.to_string())?;let size=pet.outer_size().map_err(|e|e.to_string())?;
 let max_x=work.position.x+(work.size.width as i32-wi).max(0);let max_y=work.position.y+(work.size.height as i32-he).max(0);
 let gap=(7.0*scale).round() as i32;let y=if pos.y-he-gap>=work.position.y{pos.y-he-gap}else{pos.y+size.height as i32+gap};
 w.set_size(LogicalSize::new(width,height)).map_err(|e|e.to_string())?;
 w.set_position(PhysicalPosition::new((pos.x+size.width as i32/2-wi/2).clamp(work.position.x,max_x),y.clamp(work.position.y,max_y))).map_err(|e|e.to_string())?;
 app.emit_to("task","companion-overlay",s.clone()).map_err(|e|e.to_string())?;
 w.show().map_err(|e|e.to_string())?;w.set_always_on_top(true).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn overlay_update(window:WebviewWindow,app:AppHandle,state:State<'_,Overlay>,snapshot:OverlaySnapshot)->Result<(),String>{
 if window.label()!="core"{return Err("Недоступно этому окну".into())}
 if serde_json::to_string(&snapshot).map_err(|_|"Invalid card")?.len()>16384{return Err("Слишком большая карточка".into())}
 let mut s=state.0.lock().map_err(|_|"Overlay lock")?;if snapshot.sequence<=s.sequence{return Ok(())}
 *s=snapshot;render(&app,&s)
}
#[tauri::command]
pub fn overlay_ready(window:WebviewWindow,state:State<'_,Overlay>)->Result<OverlaySnapshot,String>{
 if window.label()!="task"{return Err("Недоступно этому окну".into())}Ok(state.0.lock().map_err(|_|"Overlay lock")?.clone())
}
#[tauri::command]
pub fn overlay_action(window:WebviewWindow,app:AppHandle,state:State<'_,Overlay>,action:String,revision:u64,accept:Option<bool>,decision:Option<String>)->Result<(),String>{
 if window.label()!="task"||!window.is_visible().unwrap_or(false){return Err("Карточка недоступна".into())}
 let s=state.0.lock().map_err(|_|"Overlay lock")?;
 let valid=match action.as_str(){
  "open"=>s.task.as_ref().and_then(|v|v["openRevision"].as_u64())==Some(revision)||s.approval.as_ref().and_then(|v|v["openRevision"].as_u64())==Some(revision),
  "offer"=>s.offer.as_ref().and_then(|v|v["revision"].as_u64())==Some(revision)&&accept.is_some()&&s.approval.is_none(),
  "approval"=>s.approval.as_ref().and_then(|v|v["revision"].as_u64())==Some(revision)&&s.approval.as_ref().is_some_and(|v|v["busy"]==false)&&matches!(decision.as_deref(),Some("accept"|"decline")),
  _=>false
 };
 if !valid{return Err("Запрос уже неактуален".into())}
 // Core rechecks the exact displayed revision and a fresh T3 projection before dispatch.
 app.emit_to("core","companion-overlay-action",serde_json::json!({"action":action,"revision":revision,"accept":accept,"decision":decision})).map_err(|e|e.to_string())
}
pub fn build(app:&mut tauri::App)->Result<(),Box<dyn std::error::Error>>{
 let _=WebviewWindowBuilder::new(app,"task",WebviewUrl::App("task.html".into())).title("T3 Companion Tauri Status").inner_size(250.0,48.0).decorations(false).transparent(true).shadow(false).always_on_top(true).focusable(false).focused(false).skip_taskbar(true).resizable(false).visible(false).build()?;Ok(())
}
