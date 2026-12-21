use std::{sync::Mutex,path::Path};
use serde::{Serialize,Deserialize};
use serde_json::Value;
use tauri::{Manager,AppHandle,Emitter,WebviewWindow,State,PhysicalPosition,LogicalSize,WebviewUrl,WebviewWindowBuilder};
#[derive(Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct PanelPrefs{mode:String,pinned:bool,quick_height:f64,full_height:f64,visible:bool,shortcut_ready:bool,near:bool}
impl Default for PanelPrefs{fn default()->Self{Self{mode:"full".into(),pinned:false,quick_height:90.0,full_height:116.0,visible:false,shortcut_ready:false,near:true}}}
#[derive(Default)]
pub struct Platform(pub Mutex<PanelPrefs>,Mutex<Option<String>>,std::sync::atomic::AtomicBool,Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>);
fn core(w:&WebviewWindow)->Result<(),String>{if w.label()=="core"{Ok(())}else{Err("Недоступно этому окну".into())}}
fn settings_path(app:&AppHandle)->Result<std::path::PathBuf,String>{Ok(app.path().app_config_dir().map_err(|_|"Нет папки настроек")?.join("companion-ui.json"))}
pub fn selected_avatar(app:&AppHandle)->Option<String>{read_settings(&settings_path(app).ok()?)["avatar"].as_str().map(str::to_owned)}
fn read_settings(path:&Path)->Value{let Ok(bytes)=std::fs::read(path)else{return Value::Null};if bytes.len()>128*1024{return Value::Null}serde_json::from_slice(&bytes).unwrap_or(Value::Null)}
fn write_settings(path:&Path,data:&Value)->Result<(),String>{
 use std::io::Write;
 let bytes=serde_json::to_vec(data).map_err(|_|"Некорректные настройки")?;
 if bytes.len()>128*1024{return Err("Настройки слишком велики".into())}
 let dir=path.parent().ok_or("Нет папки настроек")?;std::fs::create_dir_all(dir).map_err(|_|"Не удалось создать папку")?;
 let mut tmp=tempfile::NamedTempFile::new_in(dir).map_err(|_|"Не удалось создать настройки")?;
 tmp.write_all(&bytes).map_err(|_|"Не удалось сохранить настройки")?;tmp.as_file().sync_all().map_err(|_|"Не удалось сохранить настройки")?;tmp.persist(path).map_err(|_|"Не удалось сохранить настройки")?;Ok(())
}
#[tauri::command]
pub fn platform_read(window:WebviewWindow,app:AppHandle)->Result<Value,String>{core(&window)?;Ok(read_settings(&settings_path(&app)?))}
#[tauri::command]
pub fn platform_save(window:WebviewWindow,app:AppHandle,data:Value)->Result<(),String>{
 core(&window)?;
 // Only non-secret UI state may reach this file. Native RPC credentials use a separate DPAPI vault.
 let o=data.as_object().ok_or("Некорректные настройки")?;
 if o.keys().any(|k|!matches!(k.as_str(),"settings"|"target"|"avatar")){return Err("Недопустимый параметр".into());}
 if let Some(s)=o.get("settings"){let s=s.as_object().ok_or("Некорректные настройки")?;if s.keys().any(|k|!matches!(k.as_str(),"url"|"accelerator"|"pollMs"|"autostart"|"transport")){return Err("Недопустимый параметр".into())}}
 write_settings(&settings_path(&app)?,&data)
}
#[tauri::command]
pub fn platform_state(window:WebviewWindow,state:State<'_,Platform>)->Result<PanelPrefs,String>{core(&window)?;Ok(state.0.lock().map_err(|_|"Ошибка состояния")?.clone())}
fn place(app:&AppHandle,panel:&WebviewWindow,mode:&str,height:f64,near:bool)->Result<(),String>{
 let pet=app.get_webview_window("pet").ok_or("No pet")?;
 let m=pet.current_monitor().map_err(|e|e.to_string())?.ok_or("No monitor")?;
 let work=m.work_area();let scale=m.scale_factor();
 let width=(if mode=="quick"{465_f64}else{680_f64}).min((work.size.width as f64/scale-16.0).max(200.0));
 let height=height.clamp(64.0,(work.size.height as f64/scale-16.0).max(64.0));
 panel.set_size(LogicalSize::new(width,height)).map_err(|e|e.to_string())?;
 let w=(width*scale).round() as i32;let h=(height*scale).round() as i32;let gap=(10.0*scale).round() as i32;
 let max_x=work.position.x+(work.size.width as i32-w).max(0);
 let max_y=work.position.y+(work.size.height as i32-h).max(0);
 let (x,y)=if near {
  let anchor=pet.outer_position().map_err(|e|e.to_string())?;let ps=pet.outer_size().map_err(|e|e.to_string())?;
  let y=if anchor.y-h-gap>=work.position.y{anchor.y-h-gap}else{anchor.y+ps.height as i32+gap};
  (anchor.x+ps.width as i32/2-w/2,y)
 }else{(work.position.x+(work.size.width as i32-w)/2,work.position.y+(work.size.height as f64*0.18) as i32)};
 panel.set_position(PhysicalPosition::new(x.clamp(work.position.x,max_x),y.clamp(work.position.y,max_y))).map_err(|e|e.to_string())
}
pub fn show_mode(app:&AppHandle,mode:&str,near:bool)->Result<(),String>{
 if !matches!(mode,"quick"|"full"){return Err("Invalid panel mode".into())}crate::quota::dismiss(app);
 let panel=app.get_webview_window("core").ok_or("No core")?;
 let h={let state=app.state::<Platform>();let mut p=state.0.lock().map_err(|_|"Ошибка состояния")?;p.mode=mode.into();p.visible=true;p.near=near;if mode=="quick"{p.quick_height}else{p.full_height}};
 place(app,&panel,mode,h,near)?;
 let _=app.emit_to("core","companion-mode",mode);let _=app.emit_to("core","companion-visible",true);
 panel.show().map_err(|e|e.to_string())?;panel.set_focus().map_err(|e|e.to_string())?;
 let _=app.emit_to("core","companion-focus",());Ok(())
}
#[tauri::command]
pub fn platform_resize(window:WebviewWindow,app:AppHandle,state:State<'_,Platform>,height:f64,mode:String)->Result<(),String>{
 core(&window)?;if !height.is_finite()||!matches!(mode.as_str(),"quick"|"full"){return Err("Invalid panel size".into())}
 let h=height.clamp(64.0,720.0);let (is_visible,near)={let mut p=state.0.lock().map_err(|_|"Ошибка состояния")?;if mode=="quick"{p.quick_height=h}else{p.full_height=h};(p.visible&&p.mode==mode,p.near)};
 if is_visible{place(&app,&window,&mode,h,near)?;}Ok(())
}
#[tauri::command]
pub fn platform_hide(window:WebviewWindow,app:AppHandle,state:State<'_,Platform>,expected:Option<String>)->Result<(),String>{
 core(&window)?;{let mut p=state.0.lock().map_err(|_|"Ошибка состояния")?;if expected.as_ref().is_some_and(|s|s!=&p.mode){return Ok(())}p.visible=false;}app.state::<crate::Voice>().cancel();let _=app.emit_to("core","companion-voice-closed",());let _=app.emit_to("core","companion-visible",false);window.hide().map_err(|e|e.to_string())
}
#[tauri::command]
pub fn platform_pin(window:WebviewWindow,state:State<'_,Platform>)->Result<PanelPrefs,String>{
 core(&window)?;let mut p=state.0.lock().map_err(|_|"Ошибка состояния")?;p.pinned=!p.pinned;Ok(p.clone())
}
#[tauri::command]
pub fn platform_avatar(window:WebviewWindow,app:AppHandle,id:String,label:String,rows:u8)->Result<(),String>{
 core(&window)?;let data=crate::avatar_native::data(&app,&id)?;if data["rows"].as_u64()!=Some(rows as u64)||label.len()>256{return Err("Неизвестный аватар".into())}
 app.emit_to("pet","companion-avatar",data).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn platform_pose(window:WebviewWindow,app:AppHandle,pose:String,generation:u64)->Result<(),String>{
 core(&window)?;if !matches!(pose.as_str(),"idle"|"waiting"|"working"|"review"|"hello"|"jump"|"error"){return Err("Invalid pose".into())}
 app.emit_to("pet","companion-pose",serde_json::json!({"pose":pose,"direction":null,"generation":generation})).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn platform_open_thread(window:WebviewWindow,link:String)->Result<(),String>{
 core(&window)?;let u=url::Url::parse(&link).map_err(|_|"Некорректная ссылка T3")?;
 if u.scheme()!="t3code"||u.host_str()!=Some("threads")||u.query().is_some()||u.fragment().is_some()||!u.username().is_empty()||u.password().is_some(){return Err("Допускается только ссылка треда T3".into());}
 let ids=u.path().trim_start_matches('/').split('/').collect::<Vec<_>>();
 if ids.len()!=2||ids[0].is_empty()||ids[0].len()>256||!ids[0].bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))||ids[1].is_empty()||ids[1].len()>512||!ids[1].replace("%3A",":").replace("%3a",":").bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b':')){return Err("Некорректный тред".into());}
 open::that(link).map_err(|_|"Не удалось открыть T3 Code".into())
}
#[tauri::command]
pub fn platform_copy(window:WebviewWindow,text:String)->Result<(),String>{core(&window)?;if text.len()>2*1024*1024{return Err("Текст слишком большой".into())}arboard::Clipboard::new().and_then(|mut c|c.set_text(text)).map_err(|_|"Не удалось скопировать".into())}
#[tauri::command]
pub fn platform_modal(window:WebviewWindow,state:State<'_,Platform>,active:bool)->Result<(),String>{core(&window)?;state.2.store(active,std::sync::atomic::Ordering::SeqCst);Ok(())}
pub fn build_core(app:&mut tauri::App,fixture:bool)->Result<(),Box<dyn std::error::Error>>{
 let core_window=WebviewWindowBuilder::new(app,"core",WebviewUrl::App(if fixture{"tauri-fixture.html"}else{"tauri.html"}.into())).title("T3 Companion Tauri Experimental").inner_size(680.0,116.0).decorations(false).always_on_top(true).skip_taskbar(true).resizable(false).visible(false).on_navigation(|u|(u.scheme()=="http"&&u.host_str()==Some("tauri.localhost")&&u.port().is_none())||(u.scheme()=="tauri"&&u.host_str()==Some("localhost"))).build()?;
 let h=app.handle().clone();core_window.on_window_event(move|event|{if let tauri::WindowEvent::Focused(false)=event{let visible={let state=h.state::<Platform>();let x=state.0.lock();x.as_ref().is_ok_and(|p|p.visible&&(p.mode=="quick"||!p.pinned))};if visible&&!h.state::<Platform>().2.load(std::sync::atomic::Ordering::SeqCst)&&!h.state::<crate::Voice>().active(){let _=hide(&h);}}});
 Ok(())
}

pub(crate) fn hide(app:&AppHandle)->Result<(),String>{
 if let Some(window)=app.get_webview_window("core"){
  app.state::<crate::Voice>().cancel();if let Ok(mut p)=app.state::<Platform>().0.lock(){p.visible=false;}
  let _=app.emit_to("core","companion-voice-closed",());let _=app.emit_to("core","companion-visible",false);window.hide().map_err(|e|e.to_string())?;
 }Ok(())
}
pub(crate) fn toggle(app:&AppHandle)->Result<(),String>{if let Some(w)=app.get_webview_window("core"){if w.is_visible().unwrap_or(false)&&w.is_focused().unwrap_or(false){return hide(app);}}show_mode(app,"full",false)}
#[tauri::command]
pub fn platform_hotkey(window:WebviewWindow,app:AppHandle,state:State<'_,Platform>,accelerator:String)->Result<bool,String>{
 use tauri_plugin_global_shortcut::GlobalShortcutExt;
 core(&window)?;if accelerator.is_empty()||accelerator.len()>60{return Err("Некорректная комбинация".into());}
 let mut old=state.1.lock().map_err(|_|"Ошибка хоткея")?;
 if old.as_deref()==Some(accelerator.as_str()){return Ok(true)}
 // Register new first; if occupied by the stable app, do not revoke or replace it.
 if app.global_shortcut().register(accelerator.as_str()).is_err(){return Ok(false)}
 if let Some(prev)=old.as_ref(){let _=app.global_shortcut().unregister(prev.as_str());}
 *old=Some(accelerator);state.0.lock().map_err(|_|"Ошибка состояния")?.shortcut_ready=true;Ok(true)
}
#[tauri::command]
pub fn platform_autostart(window:WebviewWindow,app:AppHandle,enabled:Option<bool>)->Result<bool,String>{
 use tauri_plugin_autostart::ManagerExt;
 core(&window)?;let manager=app.autolaunch();if let Some(v)=enabled{if v{manager.enable().map_err(|_|"Не удалось включить автозапуск")?}else{manager.disable().map_err(|_|"Не удалось выключить автозапуск")?}}
 manager.is_enabled().map_err(|_|"Не удалось проверить автозапуск".into())
}
pub fn build_tray(app:&mut tauri::App)->Result<(),Box<dyn std::error::Error>>{
 use tauri::menu::{Menu,MenuItem,PredefinedMenuItem};use tauri::tray::{TrayIconBuilder,TrayIconEvent,MouseButton,MouseButtonState};
 let status=MenuItem::with_id(app,"status","Нет связи",false,None::<&str>)?;if let Ok(mut item)=app.state::<Platform>().3.lock(){*item=Some(status.clone());}
 let show=MenuItem::with_id(app,"show","Открыть / скрыть",true,None::<&str>)?;
 let pin=MenuItem::with_id(app,"pin","Закрепить / открепить",true,None::<&str>)?;
 let reconnect=MenuItem::with_id(app,"reconnect","Переподключиться к T3",true,None::<&str>)?;
 let pet=MenuItem::with_id(app,"pet","Показывать / скрыть ассистента",true,None::<&str>)?;
 let avatars=MenuItem::with_id(app,"avatars","Библиотека аватаров",true,None::<&str>)?;
 let settings=MenuItem::with_id(app,"settings","Настройки",true,None::<&str>)?;
 let quit=MenuItem::with_id(app,"quit","Выход",true,None::<&str>)?;
 let separator=PredefinedMenuItem::separator(app)?;
 let menu=Menu::with_items(app,&[&status,&separator,&show,&pin,&reconnect,&pet,&avatars,&settings,&quit])?;
 let mut tray=TrayIconBuilder::with_id("companion-tray").tooltip("T3 Companion · Tauri experimental").menu(&menu).show_menu_on_left_click(false);
 if let Some(icon)=app.default_window_icon(){tray=tray.icon(icon.clone());}
 let _=tray.on_menu_event(|app,event|match event.id().as_ref(){
  "show"=>{let _=toggle(app);},
  "pin"=>{let state=app.state::<Platform>();if let Ok(mut p)=state.0.lock(){p.pinned=!p.pinned;let _=app.emit_to("core","companion-platform",p.clone());};},
  "reconnect"=>{let _=app.emit_to("core","companion-reconnect",());},
  "pet"=>{if let Some(w)=app.get_webview_window("pet"){if w.is_visible().unwrap_or(false){let _=w.hide();crate::quota::dismiss(app);if let Some(t)=app.get_webview_window("task"){let _=t.hide();}}else{let _=w.show();}}},
  "avatars"=>{let _=show_mode(app,"full",false);let _=app.emit_to("core","companion-avatar-open",());},
  "settings"=>{let _=show_mode(app,"full",false);let _=app.emit_to("core","companion-settings",());},
  "quit"=>{app.state::<crate::Voice>().cancel();app.exit(0);},_=>{}
 }).on_tray_icon_event(|tray,event|{if let TrayIconEvent::Click{button:MouseButton::Left,button_state:MouseButtonState::Up,..}=event{let _=toggle(tray.app_handle());}}).build(app)?;Ok(())
}

#[tauri::command]
pub fn platform_status(window:WebviewWindow,app:AppHandle,state:State<'_,Platform>,connection:String)->Result<(),String>{
 core(&window)?;let label=match connection.as_str(){"offline"=>"Нет связи","auth"=>"Требуется вход в T3 Code","connected"=>"Подключено","working"=>"Агент работает","waiting"=>"Ждёт пользователя",_=>return Err("Invalid connection".into())};
 if let Some(tray)=app.tray_by_id("companion-tray"){let _=tray.set_tooltip(Some(format!("T3 Companion · {label}")));}
 if let Ok(item)=state.3.lock(){if let Some(item)=item.as_ref(){let _=item.set_text(label);}}Ok(())
}
pub fn guard_overlays(app:AppHandle){
 #[cfg(windows)] tauri::async_runtime::spawn(async move{
  use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowLongPtrW,SetWindowPos,GWL_EXSTYLE,WS_EX_TOPMOST,HWND_TOPMOST,SWP_NOACTIVATE,SWP_NOMOVE,SWP_NOSIZE,SWP_NOOWNERZORDER};
  loop{tokio::time::sleep(std::time::Duration::from_millis(750)).await;
   for label in ["pet","task","limits"]{if let Some(w)=app.get_webview_window(label){if !w.is_visible().unwrap_or(false){continue;}if let Ok(hwnd)=w.hwnd(){let handle=hwnd.0 as windows_sys::Win32::Foundation::HWND;unsafe{if GetWindowLongPtrW(handle,GWL_EXSTYLE)&WS_EX_TOPMOST as isize==0{SetWindowPos(handle,HWND_TOPMOST,0,0,0,0,SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOSIZE|SWP_NOOWNERZORDER);}}}}}
  }
 });
}
