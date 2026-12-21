#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{path::PathBuf, process::{Child, Command, Stdio}, sync::{Mutex, atomic::{AtomicBool, AtomicU64, Ordering}}, time::{Duration, Instant}};
use tauri::{Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, AppHandle, State};
#[cfg(windows)] use std::os::windows::process::CommandExt;

#[derive(Default)]
struct Voice { child: Mutex<Option<Child>>, busy: AtomicBool, generation: AtomicU64 }
impl Voice {
    fn cancel(&self) {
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
#[tauri::command]
fn voice_ready(window:WebviewWindow)->Result<bool,String>{if window.label()!="panel"{return Err("Invalid caller".into())}Ok(runtime().is_ok())}
#[tauri::command]
async fn voice_transcribe(window:WebviewWindow, app:AppHandle, bytes:Vec<u8>, language:String)->Result<String,String>{
    if window.label()!="panel"{return Err("Invalid caller".into());}
    if bytes.len()>44+22*16000*2 {return Err("Недопустимый размер WAV".into());}
    tauri::async_runtime::spawn_blocking(move||transcribe(&app.state::<Voice>(),&bytes,&language)).await.map_err(|e|e.to_string())?
}
#[tauri::command]
fn voice_cancel(window:WebviewWindow, voice:State<'_,Voice>)->Result<(),String>{
    if window.label()!="panel"{return Err("Invalid caller".into());}
    voice.cancel(); Ok(())
}
#[tauri::command]
fn pet_drag(window:WebviewWindow, dx:f64,dy:f64)->Result<(),String>{
    if window.label()!="pet"||!dx.is_finite()||!dy.is_finite()||dx.abs()>1000.0||dy.abs()>1000.0{return Err("Invalid move".into());}
    let mut p=window.outer_position().map_err(|e|e.to_string())?;
    let scale=window.scale_factor().map_err(|e|e.to_string())?;
    p.x=p.x.saturating_add((dx*scale).round() as i32); p.y=p.y.saturating_add((dy*scale).round() as i32);
    window.set_position(p).map_err(|e|e.to_string())
}
#[tauri::command]
fn open_panel(window:WebviewWindow,app:AppHandle)->Result<(),String>{
    if window.label()!="pet"{return Err("Invalid caller".into());}
    let panel=app.get_webview_window("panel").ok_or("No panel")?;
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
    if window.label()!="panel"{return Err("Invalid caller".into());}
    voice.cancel();window.hide().map_err(|e|e.to_string())
}
#[tauri::command]
fn exit_probe(window:WebviewWindow,app:AppHandle)->Result<(),String>{
    if window.label()!="panel"{return Err("Invalid caller".into());}
    app.state::<Voice>().cancel();app.exit(0);Ok(())
}
fn main(){
    let args:Vec<_>=std::env::args_os().collect();
    // Read a synthetic WAV and place a result in a caller-chosen test file; no T3 connectivity.
    if args.len()==4&&args[1]=="--probe-transcribe" {
      let result=std::fs::read(&args[2]).map_err(|e|e.to_string()).and_then(|b|transcribe(&Voice::default(),&b,"ru"));
      let (status,text)=match result{Ok(t)=>(0,t),Err(e)=>(1,e)};let _=std::fs::write(&args[3],text);std::process::exit(status);
    }
    tauri::Builder::default().manage(Voice::default()).invoke_handler(tauri::generate_handler![pet_drag,open_panel,hide_panel,exit_probe,voice_ready,voice_transcribe,voice_cancel])
      .setup(|app|{
        let pet=WebviewWindowBuilder::new(app,"pet",WebviewUrl::App("pet.html".into())).title("T3 Companion Tauri Probe Pet").inner_size(119.0,129.0).decorations(false).transparent(true).shadow(false).always_on_top(true).focusable(false).focused(false).skip_taskbar(true).resizable(false).visible(false).build()?;
        let _panel=WebviewWindowBuilder::new(app,"panel",WebviewUrl::App("voice.html".into())).title("T3 Companion Tauri - Voice Probe").inner_size(390.0,255.0).decorations(false).always_on_top(true).skip_taskbar(true).resizable(false).visible(false).build()?;
        if let Some(m)=pet.primary_monitor()?{let work=m.work_area();let s=pet.outer_size()?;pet.set_position(PhysicalPosition::new(work.position.x+work.size.width as i32-s.width as i32-20,work.position.y+work.size.height as i32-s.height as i32-40))?;}
        pet.show()?;pet.set_always_on_top(true)?;
        Ok(())
      }).run(tauri::generate_context!()).expect("Tauri probe failed");
}

#[cfg(test)]
mod tests {
 use super::*;
 fn wav(samples:usize)->Vec<u8>{let mut b=vec![0;44+samples*2];let len=b.len();b[0..4].copy_from_slice(b"RIFF"); b[4..8].copy_from_slice(&((len-8) as u32).to_le_bytes());b[8..16].copy_from_slice(b"WAVEfmt ");b[16..20].copy_from_slice(&16u32.to_le_bytes());b[20..22].copy_from_slice(&1u16.to_le_bytes());b[22..24].copy_from_slice(&1u16.to_le_bytes());b[24..28].copy_from_slice(&16000u32.to_le_bytes());b[28..32].copy_from_slice(&32000u32.to_le_bytes());b[32..34].copy_from_slice(&2u16.to_le_bytes());b[34..36].copy_from_slice(&16u16.to_le_bytes());b[36..40].copy_from_slice(b"data");b[40..44].copy_from_slice(&((len-44) as u32).to_le_bytes());b}
 #[test] fn valid_wav(){assert!(validate_wav(&wav(16000)).is_ok());}
 #[test] fn rejects_other_rate_and_malformed(){let mut b=wav(16000);b[24..28].copy_from_slice(&48000u32.to_le_bytes());assert!(validate_wav(&b).is_err());assert!(validate_wav(&[0;44]).is_err());assert!(validate_wav(&wav(23*16000)).is_err());}
 #[test] fn cancel_advances_generation(){let v=Voice::default();v.cancel();assert_eq!(v.generation.load(Ordering::SeqCst),1);}
}