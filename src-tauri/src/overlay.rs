use serde::{Deserialize,Serialize};
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle,Emitter,Manager,PhysicalPosition,PhysicalSize,State,WebviewWindow};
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

pub(crate) fn overlay_dimensions(
    has_approval: bool,
    has_offer: bool,
    work_width: u32,
    work_height: u32,
    scale: f64,
) -> (f64, f64) {
    let safe_scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    let max_w = (work_width as f64 / safe_scale).max(1.0);
    let max_h = (work_height as f64 / safe_scale).max(1.0);
    let (wanted_w, wanted_h) = if has_approval {
        (370.0_f64, 216.0_f64)
    } else if has_offer {
        (306.0_f64, 114.0_f64)
    } else {
        (280.0_f64, 48.0_f64)
    };
    (wanted_w.min(max_w), wanted_h.min(max_h))
}

fn render(w: &WebviewWindow, pet: &WebviewWindow, s: OverlaySnapshot) -> Result<(), String> {
 let m=pet.current_monitor().map_err(|e|e.to_string())?.ok_or("No monitor")?;let work=m.work_area();let scale=m.scale_factor();
 let (width,height)=overlay_dimensions(s.approval.is_some(),s.offer.is_some(),work.size.width,work.size.height,scale);
 let wi=(width*scale).round().max(1.0) as i32;let he=(height*scale).round().max(1.0) as i32;let pos=pet.outer_position().map_err(|e|e.to_string())?;let size=pet.outer_size().map_err(|e|e.to_string())?;
 let max_x=work.position.x+(work.size.width as i32-wi).max(0);let max_y=work.position.y+(work.size.height as i32-he).max(0);
 let gap=(7.0*scale).round() as i32;let y=if pos.y-he-gap>=work.position.y{pos.y-he-gap}else{pos.y+size.height as i32+gap};
 crate::panel::set_physical_bounds(
  w,
  PhysicalPosition::new((pos.x+size.width as i32/2-wi/2).clamp(work.position.x,max_x),y.clamp(work.position.y,max_y)),
  PhysicalSize::new(wi as u32,he as u32),
 )?;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlay_dimensions_match_card_types_and_clamp_to_work_area() {
        assert_eq!(overlay_dimensions(false, false, 1920, 1032, 1.0), (280.0, 48.0));
        assert_eq!(overlay_dimensions(false, true, 1920, 1032, 1.0), (306.0, 114.0));
        assert_eq!(overlay_dimensions(true, true, 1920, 1032, 1.0), (370.0, 216.0));
        assert_eq!(overlay_dimensions(true, false, 450, 250, 1.5), (300.0, 166.66666666666666));
    }
}
