#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod native_rpc;
mod platform;
mod panel;
#[cfg(all(test, windows))]
mod panel_smoke;
mod overlay;
mod quota;
mod avatar_native;
mod native_mcp;
mod pet_motion;
use std::{path::PathBuf, process::{Child, Command, Stdio}, sync::{Mutex, atomic::{AtomicBool, AtomicU64, Ordering}}, time::{Duration, Instant}};
use tauri::{Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, AppHandle, State};
#[cfg(windows)] use std::os::windows::process::CommandExt;

#[derive(Default)]
pub(crate) struct Voice { child: Mutex<Option<Child>>, busy: AtomicBool, generation: AtomicU64, in_call: AtomicBool, armed_until: AtomicU64 }
impl Voice {
    pub(crate) fn active(&self)->bool{self.in_call.load(Ordering::SeqCst)}
    pub(crate) fn cancel(&self) {
        self.in_call.store(false,Ordering::SeqCst);self.armed_until.store(0,Ordering::SeqCst);
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut c)=self.child.lock() { if let Some(p)=c.as_mut() { let _=p.kill(); } }
    }
}
fn runtime() -> Result<PathBuf,String> {
    let dir=std::env::current_exe().map_err(|e|e.to_string())?.parent().ok_or("No executable directory")?.join("voice-runtime");
    if !dir.join("whisper-cli.exe").is_file() || !dir.join("ggml-tiny.bin").is_file() {return Err("Локальная модель Whisper не найдена.".into());}
    Ok(dir)
}
fn validate_wav(b:&[u8])->Result<(),String>{
    let u16le=|i:usize|u16::from_le_bytes([b[i],b[i+1]]);
    let u32le=|i:usize|u32::from_le_bytes([b[i],b[i+1],b[i+2],b[i+3]]);
    if b.len()<44+8000 || b.len()>44+22*16000*2 || (b.len()-44)%2!=0 {return Err("Недопустимый размер WAV".into());}
    if &b[0..4]!=b"RIFF"|| &b[8..16]!=b"WAVEfmt "|| &b[36..40]!=b"data"||u32le(4) as usize!=b.len()-8||u32le(16)!=16||u16le(20)!=1||u16le(22)!=1||u32le(24)!=16000||u32le(28)!=32000||u16le(32)!=2||u16le(34)!=16||u32le(40) as usize!=b.len()-44 {return Err("Нужен PCM WAV 16 кГц, моно, 16 бит".into());}
    Ok(())
}
fn transcribe(voice:&Voice, bytes:&[u8], language:&str)->Result<String,String>{
    validate_wav(bytes)?;
    if !matches!(language,"ru"|"en") {return Err("Неподдерживаемый язык".into());}
    let root=runtime()?;
    if voice.busy.swap(true,Ordering::SeqCst) {return Err("Распознавание уже выполняется".into());}
    // Clear the busy state on all exits, even cancellation/error.
    struct Reset<'a>(&'a Voice); impl Drop for Reset<'_>{fn drop(&mut self){if let Ok(mut child)=self.0.child.lock(){if let Some(mut c)=child.take(){let _=c.kill();let _=c.wait();}}self.0.busy.store(false,Ordering::SeqCst);}}
    let _reset=Reset(voice);
    let epoch=voice.generation.load(Ordering::SeqCst);
    let dir=tempfile::Builder::new().prefix("t3-tauri-voice-").tempdir().map_err(|e|e.to_string())?;
    let wav=dir.path().join("input.wav"); let output=dir.path().join("result");
    std::fs::write(&wav,bytes).map_err(|e|e.to_string())?;
    let mut cmd=Command::new(root.join("whisper-cli.exe"));
    cmd.arg("-m").arg(root.join("ggml-tiny.bin")).arg("-f").arg(&wav).args(["-l",language,"-ng","-nt","-np","-otxt","-of"]).arg(&output).args(["-t","4","-bs","1","-bo","1"]).current_dir(&root).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)] cmd.creation_flags(0x08000000);
    {
      let mut child=voice.child.lock().map_err(|_|"Voice lock")?;
      if voice.generation.load(Ordering::SeqCst)!=epoch{return Ok(String::new());}
      *child=Some(cmd.spawn().map_err(|_|"Не удалось запустить Whisper")?);
    }
    let started=Instant::now();
    loop {
      if voice.generation.load(Ordering::SeqCst)!=epoch{return Ok(String::new());}
      if started.elapsed()>Duration::from_secs(45){return Err("Превышено время распознавания".into());}
      let done={let mut child=voice.child.lock().map_err(|_|"Voice lock")?;let p=child.as_mut().ok_or("No voice process")?; p.try_wait().map_err(|e|e.to_string())?};
      if let Some(status)=done {if !status.success(){return Err("Whisper завершился с ошибкой".into());}break;}
      std::thread::sleep(Duration::from_millis(50));
    }
    let text=std::fs::read_to_string(output.with_extension("txt")).map_err(|_|"Нет результата Whisper")?;
    let text=text.split_whitespace().collect::<Vec<_>>().join(" ");
    if (text.starts_with('[')&&text.ends_with(']'))||(text.starts_with('(')&&text.ends_with(')')){return Ok(String::new());}
    Ok(text.chars().take(16000).collect())
}
fn epoch_ms()->u64{std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64}
#[tauri::command]
fn voice_arm(window:WebviewWindow,voice:State<'_,Voice>)->Result<(),String>{
 if !matches!(window.label(),"panel"|"core")||!window.is_visible().unwrap_or(false)||!window.is_focused().unwrap_or(false)||runtime().is_err(){return Err("Микрофон доступен только в открытой голосовой панели".into());}
 voice.cancel();voice.in_call.store(true,Ordering::SeqCst);voice.armed_until.store(epoch_ms()+32000,Ordering::SeqCst);pet_motion::react(window.app_handle(),"review",1800);Ok(())
}
#[tauri::command]
fn voice_ready(window:WebviewWindow)->Result<bool,String>{if !matches!(window.label(),"panel"|"core"){return Err("Invalid caller".into())}Ok(runtime().is_ok())}
#[tauri::command]
async fn voice_transcribe(window:WebviewWindow, app:AppHandle, bytes:Vec<u8>, language:String)->Result<String,String>{
    if !matches!(window.label(),"panel"|"core"){return Err("Invalid caller".into());}
    if bytes.len()>44+22*16000*2 {return Err("Недопустимый размер WAV".into());}
    if !window.is_visible().unwrap_or(false)||!app.state::<Voice>().in_call.load(Ordering::SeqCst)||app.state::<Voice>().armed_until.swap(0,Ordering::SeqCst)<epoch_ms(){return Err("Запись уже закрыта".into());}
    tauri::async_runtime::spawn_blocking(move||transcribe(&app.state::<Voice>(),&bytes,&language)).await.map_err(|e|e.to_string())?
}
#[tauri::command]
fn voice_cancel(window:WebviewWindow, voice:State<'_,Voice>)->Result<(),String>{
    if !matches!(window.label(),"panel"|"core"){return Err("Invalid caller".into());}
    voice.cancel(); Ok(())
}

fn speak(voice:&Voice,text:&str,lang:&str)->Result<(),String>{
 use std::io::Write;
 use base64::{Engine,engine::general_purpose::STANDARD};
 if text.trim().is_empty()||text.chars().count()>2200||!matches!(lang,"ru"|"en"){return Err("Некорректный текст озвучки".into())}
 if voice.busy.swap(true,Ordering::SeqCst){return Err("Голосовой модуль занят".into())}
 struct Reset<'a>(&'a Voice);impl Drop for Reset<'_>{fn drop(&mut self){if let Ok(mut c)=self.0.child.lock(){if let Some(mut p)=c.take(){let _=p.kill();let _=p.wait();}}self.0.busy.store(false,Ordering::SeqCst);}}
 let _reset=Reset(voice);let rev=voice.generation.load(Ordering::SeqCst);
 let script=r#"$ErrorActionPreference='Stop'; $p=[Console]::In.ReadLine().Split(':',2); $lang=$p[0];$text=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1])); Add-Type -AssemblyName System.Speech; $s=[System.Speech.Synthesis.SpeechSynthesizer]::new();try{$v=$s.GetInstalledVoices()|Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $lang}|Select-Object -First 1;if(!$v){exit 7};$s.SelectVoice($v.VoiceInfo.Name);$s.Speak($text)}finally{$s.Dispose()}"#;
 let encoded=STANDARD.encode(script.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>());
 let exe=PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(||"C:/Windows".into())).join("System32/WindowsPowerShell/v1.0/powershell.exe");
 let mut cmd=Command::new(exe);cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",&encoded]).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
 #[cfg(windows)]cmd.creation_flags(0x08000000);
 {let mut c=voice.child.lock().map_err(|_|"Voice lock")?;if voice.generation.load(Ordering::SeqCst)!=rev{return Ok(())}let mut child=cmd.spawn().map_err(|_|"Не удалось запустить речь Windows")?;if let Some(mut stdin)=child.stdin.take(){let line=format!("{}:{}\n",lang,STANDARD.encode(text.as_bytes()));let _=stdin.write_all(line.as_bytes());}*c=Some(child);}
 let start=Instant::now();loop{if voice.generation.load(Ordering::SeqCst)!=rev{return Ok(())}if start.elapsed()>Duration::from_secs(120){return Err("Истекло время озвучки".into())}let status={let mut c=voice.child.lock().map_err(|_|"Voice lock")?;c.as_mut().ok_or("Нет процесса речи")?.try_wait().map_err(|_|"Ошибка озвучки")?};if let Some(st)=status{return if st.success(){Ok(())}else if st.code()==Some(7){Err("В Windows нет локального голоса выбранного языка".into())}else{Err("Ошибка озвучки Windows".into())}}std::thread::sleep(Duration::from_millis(50));}
}
#[tauri::command]
async fn voice_say(window:WebviewWindow,app:AppHandle,text:String,language:String)->Result<(),String>{if !matches!(window.label(),"panel"|"core")||!window.is_visible().unwrap_or(false)||!app.state::<Voice>().in_call.load(Ordering::SeqCst){return Err("Звонок завершён".into())}pet_motion::react(&app,"hello",650);tauri::async_runtime::spawn_blocking(move||speak(&app.state::<Voice>(),&text,&language)).await.map_err(|e|e.to_string())?}

#[tauri::command]
fn pet_drag(window:WebviewWindow, dx:f64,dy:f64)->Result<(),String>{
    if window.label()!="pet"||!dx.is_finite()||!dy.is_finite()||dx.abs()>1000.0||dy.abs()>1000.0{return Err("Invalid move".into());}
    let mut p=window.outer_position().map_err(|e|e.to_string())?;
    let scale=window.scale_factor().map_err(|e|e.to_string())?;
    p.x=p.x.saturating_add((dx*scale).round() as i32); p.y=p.y.saturating_add((dy*scale).round() as i32);
    window.set_position(p).map_err(|e|e.to_string())?;pet_motion::drag(window.app_handle(),dx);Ok(())
}
#[tauri::command]
fn open_panel(window:WebviewWindow,app:AppHandle,mode:Option<String>)->Result<(),String>{
    if window.label()!="pet"{return Err("Invalid caller".into());}
    if app.get_webview_window("core").is_some(){return platform::show_mode(&app,mode.as_deref().unwrap_or("quick"),true);}
    pet_motion::react(&app,"hello",620);let panel=app.get_webview_window("panel").ok_or("No panel")?;
    let p=window.outer_position().map_err(|e|e.to_string())?;let scale=window.scale_factor().map_err(|e|e.to_string())?;
    let m=window.current_monitor().map_err(|e|e.to_string())?.ok_or("No monitor")?;
    let work=m.work_area();let size=panel.outer_size().map_err(|e|e.to_string())?;
    let mut y=p.y-size.height as i32-(10.0*scale) as i32;
    if y<work.position.y{y=p.y+window.outer_size().map_err(|e|e.to_string())?.height as i32+10;}
    let max_x=work.position.x+(work.size.width as i32-size.width as i32).max(0);
    let max_y=work.position.y+(work.size.height as i32-size.height as i32).max(0);
    panel.set_position(PhysicalPosition::new(p.x.clamp(work.position.x,max_x),y.clamp(work.position.y,max_y))).map_err(|e|e.to_string())?;
    panel.show().map_err(|e|e.to_string())?;panel.set_focus().map_err(|e|e.to_string())
}
#[tauri::command]
fn hide_panel(window:WebviewWindow,voice:State<'_,Voice>)->Result<(),String>{
    if !matches!(window.label(),"panel"|"core"){return Err("Invalid caller".into());}
    voice.cancel();window.hide().map_err(|e|e.to_string())
}
#[tauri::command]
fn exit_probe(window:WebviewWindow,app:AppHandle)->Result<(),String>{
    if !matches!(window.label(),"panel"|"core"){return Err("Invalid caller".into());}
    app.state::<Voice>().cancel();app.exit(0);Ok(())
}
struct FixtureReport(Option<PathBuf>, &'static str);
#[tauri::command]
fn platform_fixture_report(window:WebviewWindow,app:AppHandle,state:State<'_,FixtureReport>,report:serde_json::Value)->Result<(),String>{if window.label()!=state.1{return Err("Invalid caller".into())}let path=state.0.as_ref().ok_or("Not a test run")?;let data=serde_json::to_vec_pretty(&report).map_err(|_|"Bad report")?;if data.len()>16384{return Err("Result too large".into())}std::fs::write(path,data).map_err(|_|"Result write failed")?;app.exit(0);Ok(())}
fn main(){
    let args:Vec<_>=std::env::args_os().collect();
    // Read a synthetic WAV and place a result in a caller-chosen test file; no T3 connectivity.
    if args.len()==4&&args[1]=="--probe-transcribe" {
      let result=std::fs::read(&args[2]).map_err(|e|e.to_string()).and_then(|b|transcribe(&Voice::default(),&b,"ru"));
      let (status,text)=match result{Ok(t)=>(0,t),Err(e)=>(1,e)};let _=std::fs::write(&args[3],text);std::process::exit(status);
    }
    let pet_fixture=args.iter().any(|a|a=="--headless-pet-fixture");let approval_fixture=args.iter().any(|a|a=="--headless-approval-fixture");let limits_fixture=args.iter().any(|a|a=="--headless-limits-fixture");let fixture=args.iter().position(|a|a=="--headless-fixture"||a=="--headless-pet-fixture"||a=="--headless-approval-fixture"||a=="--headless-limits-fixture").and_then(|i|args.get(i+1)).map(PathBuf::from);let is_fixture=fixture.is_some();let fixture_label=if approval_fixture{"task"}else if limits_fixture{"limits"}else if pet_fixture{"pet"}else{"core"};
    tauri::Builder::default().manage(FixtureReport(fixture,fixture_label)).plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app,_,event|{if event.state()==tauri_plugin_global_shortcut::ShortcutState::Pressed{let _=platform::toggle(app);}}).build()).plugin(tauri_plugin_autostart::Builder::new().args(["--full"]).build()).manage(Voice::default()).manage(pet_motion::PetMotion::default()).manage(platform::Platform::default()).manage(overlay::Overlay::default()).manage(quota::Quota::default()).manage(native_rpc::NativeRpc::new().expect("RPC client")).manage(native_mcp::NativeMcp::new().expect("MCP client")).invoke_handler(tauri::generate_handler![pet_motion::pet_ready,pet_drag,open_panel,hide_panel,exit_probe,voice_ready,voice_arm,voice_transcribe,voice_cancel,voice_say,native_rpc::rpc_authorized,native_rpc::rpc_pair,native_rpc::rpc_shell,native_rpc::rpc_socket_open,native_rpc::rpc_socket_send,native_rpc::rpc_socket_close,native_rpc::rpc_upload,platform::platform_read,platform::platform_save,platform::platform_state,platform::platform_resize,platform::platform_hide,platform::platform_pin,platform::platform_avatar,platform::platform_pose,platform::platform_open_thread,platform::platform_copy,overlay::overlay_update,overlay::overlay_ready,overlay::overlay_action,platform::platform_hotkey,platform::platform_autostart,platform_fixture_report,quota::quota_cache,quota::quota_hover,quota::quota_ready,quota::quota_publish,avatar_native::avatar_data,avatar_native::avatar_current,avatar_native::avatar_list,avatar_native::avatar_import,platform::platform_modal,platform::platform_status,native_mcp::mcp_manual,native_mcp::mcp_http_start,native_mcp::mcp_http_read,native_mcp::mcp_http_close,native_mcp::mcp_upload,native_mcp::mcp_authorize])
      .setup(move |app|{
        if is_fixture&&approval_fixture{let _task=WebviewWindowBuilder::new(app,"task",WebviewUrl::App("approval-fixture.html".into())).title("T3 hidden approval layout fixture").inner_size(306.0,182.0).decorations(false).transparent(true).shadow(false).focusable(false).focused(false).skip_taskbar(true).resizable(false).visible(false).build()?;return Ok(());}
        if is_fixture&&limits_fixture{let _limits=WebviewWindowBuilder::new(app,"limits",WebviewUrl::App("limits-fixture.html".into())).title("T3 hidden limits layout fixture").inner_size(290.0,126.0).decorations(false).transparent(true).shadow(false).focusable(false).focused(false).skip_taskbar(true).resizable(false).visible(false).build()?;return Ok(());}
        let pet=WebviewWindowBuilder::new(app,"pet",WebviewUrl::App(if pet_fixture{"pet-fixture.html"}else{"pet.html"}.into())).title("T3 Companion Tauri Pet").inner_size(119.0,129.0).decorations(false).transparent(true).shadow(false).always_on_top(true).focusable(false).focused(false).skip_taskbar(true).resizable(false).visible(false).build()?;
        if is_fixture{if !pet_fixture{platform::build_core(app,true)?;}}else if !args.iter().any(|a|a=="--probe-ui"){platform::build_core(app,false)?;overlay::start(app.handle().clone());quota::start(app.handle().clone());platform::build_tray(app)?;}else{let _panel=WebviewWindowBuilder::new(app,"panel",WebviewUrl::App("voice.html".into())).title("T3 Companion Tauri - Voice Probe").inner_size(390.0,255.0).decorations(false).always_on_top(true).skip_taskbar(true).resizable(false).visible(false).build()?;}
        if let Some(m)=pet.primary_monitor()?{let work=m.work_area();let s=pet.outer_size()?;pet.set_position(PhysicalPosition::new(work.position.x+work.size.width as i32-s.width as i32-20,work.position.y+work.size.height as i32-s.height as i32-40))?;}
        if !is_fixture{pet.show()?;pet.set_always_on_top(true)?;platform::guard_overlays(app.handle().clone());pet_motion::start(app.handle().clone());}
        Ok(())
      }).run(tauri::generate_context!()).expect("Tauri startup failed");
}

#[cfg(test)]
mod tests {
 use super::*;
 fn wav(samples:usize)->Vec<u8>{let mut b=vec![0;44+samples*2];let len=b.len();b[0..4].copy_from_slice(b"RIFF"); b[4..8].copy_from_slice(&((len-8) as u32).to_le_bytes());b[8..16].copy_from_slice(b"WAVEfmt ");b[16..20].copy_from_slice(&16u32.to_le_bytes());b[20..22].copy_from_slice(&1u16.to_le_bytes());b[22..24].copy_from_slice(&1u16.to_le_bytes());b[24..28].copy_from_slice(&16000u32.to_le_bytes());b[28..32].copy_from_slice(&32000u32.to_le_bytes());b[32..34].copy_from_slice(&2u16.to_le_bytes());b[34..36].copy_from_slice(&16u16.to_le_bytes());b[36..40].copy_from_slice(b"data");b[40..44].copy_from_slice(&((len-44) as u32).to_le_bytes());b}
 #[test] fn valid_wav(){assert!(validate_wav(&wav(16000)).is_ok());}
 #[test] fn rejects_other_rate_and_malformed(){let mut b=wav(16000);b[24..28].copy_from_slice(&48000u32.to_le_bytes());assert!(validate_wav(&b).is_err());assert!(validate_wav(&[0;44]).is_err());assert!(validate_wav(&wav(23*16000)).is_err());}
 #[test] fn cancel_advances_generation(){let v=Voice::default();v.cancel();assert_eq!(v.generation.load(Ordering::SeqCst),1);}
}
