use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle,Emitter,Manager,PhysicalPosition,LogicalSize,State,WebviewWindow};
#[derive(Clone,Default,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct OverlaySnapshot{pub sequence:u64,pub task:Option<Value>,pub offer:Option<Value>,pub approval:Option<Value>}
#[derive(Default)]
pub struct Overlay {
    snapshot: Mutex<OverlaySnapshot>,
    pub panel: crate::panel::Panel,
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<Overlay>();
        state.panel.run(&app, "task", "T3 Companion Tauri Status", || {
            let s = state.snapshot.lock().ok()?;
            (s.task.is_some() || s.offer.is_some() || s.approval.is_some()).then(|| s.clone())
        }, render).await;
    });
}

fn render(w: &WebviewWindow, pet: &WebviewWindow, s: OverlaySnapshot) -> Result<(), String> {
 let m=pet.current_monitor().map_err(|e|e.to_string())?.ok_or("No monitor")?;let work=m.work_area();let scale=m.scale_factor();
 let width=(if s.approval.is_some(){350.0_f64}else if s.offer.is_some(){280.0}else{250.0}).min(work.size.width as f64/scale);
 let height=(if s.approval.is_some(){216.0_f64}else if s.offer.is_some(){114.0}else{48.0}).min(work.size.height as f64/scale);
 let wi=(width*scale).round() as i32;let he=(height*scale).round() as i32;let pos=pet.outer_position().map_err(|e|e.to_string())?;let size=pet.outer_size().map_err(|e|e.to_string())?;
 let max_x=work.position.x+(work.size.width as i32-wi).max(0);let max_y=work.position.y+(work.size.height as i32-he).max(0);
 let gap=(7.0*scale).round() as i32;let y=if pos.y-he-gap>=work.position.y{pos.y-he-gap}else{pos.y+size.height as i32+gap};
 w.set_size(LogicalSize::new(width,height)).map_err(|e|e.to_string())?;
 w.set_position(PhysicalPosition::new((pos.x+size.width as i32/2-wi/2).clamp(work.position.x,max_x),y.clamp(work.position.y,max_y))).map_err(|e|e.to_string())?;
 w.emit_to("task","companion-overlay",s).map_err(|e|e.to_string())?;
 w.show().map_err(|e|e.to_string())?;w.set_always_on_top(true).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn overlay_update(window:WebviewWindow,state:State<'_,Overlay>,snapshot:OverlaySnapshot)->Result<(),String>{
 if window.label()!="core"{return Err("Недоступно этому окну".into())}
 if serde_json::to_string(&snapshot).map_err(|_|"Invalid card")?.len()>16384{return Err("Слишком большая карточка".into())}
 let mut s=state.snapshot.lock().map_err(|_|"Overlay lock")?;if snapshot.sequence<=s.sequence{return Ok(())}
 *s=snapshot;drop(s);state.panel.refresh();Ok(())
}
#[tauri::command]
pub fn overlay_ready(window:WebviewWindow,state:State<'_,Overlay>)->Result<(),String>{
 if window.label()!="task"{return Err("Недоступно этому окну".into())}state.panel.ready();Ok(())
}
#[tauri::command]
pub fn overlay_action(window:WebviewWindow,app:AppHandle,state:State<'_,Overlay>,action:String,revision:u64,accept:Option<bool>,decision:Option<String>)->Result<(),String>{
 if window.label()!="task"||!window.is_visible().unwrap_or(false){return Err("Карточка недоступна".into())}
 let s=state.snapshot.lock().map_err(|_|"Overlay lock")?;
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
