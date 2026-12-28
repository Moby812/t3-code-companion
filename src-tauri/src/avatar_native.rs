use serde::{Serialize,Deserialize};
use serde_json::{Value,json};
use std::path::{Path,PathBuf};
use tauri::{Manager,AppHandle,WebviewWindow};
use base64::{Engine as _,engine::general_purpose::STANDARD};
use sha2::{Sha256,Digest};
const MAX:usize=8*1024*1024;
#[derive(Clone,Serialize,Deserialize)]
struct Entry{id:String,label:String,rows:u8}
fn id_ok(id:&str)->bool{id.len()==70&&id.starts_with("atlas-")&&id[6..].bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))}
fn dims(bytes:&[u8])->Option<(u32,u32)>{if bytes.len()<33||&bytes[..8]!=b"\x89PNG\r\n\x1a\n"||&bytes[8..16]!=b"\x00\x00\x00\x0dIHDR"{return None}Some((u32::from_be_bytes(bytes[16..20].try_into().ok()?),u32::from_be_bytes(bytes[20..24].try_into().ok()?)))}
fn rows(bytes:&[u8])->Result<u8,String>{if bytes.len()>MAX{return Err("PNG больше 8 МБ".into())}match dims(bytes){Some((1536,1872))=>Ok(9),Some((1536,2288))=>Ok(11),_=>Err("Неверные размеры спрайт-листа".into())}}
fn lib(app:&AppHandle)->Result<PathBuf,String>{Ok(app.path().app_config_dir().map_err(|_|"Нет папки аватаров")?.join("avatar-library"))}
fn read_bounded(p:&Path,max:usize)->Option<Vec<u8>>{use std::io::Read;let f=std::fs::File::open(p).ok()?;let mut b=Vec::new();f.take(max as u64+1).read_to_end(&mut b).ok()?;(b.len()<=max).then_some(b)}
fn load(dir:&Path)->Vec<Entry>{let b=read_bounded(&dir.join("library.json"),128*1024).unwrap_or_default();let mut es:Vec<Entry>=serde_json::from_slice(&b).unwrap_or_default();es.retain(|e|id_ok(&e.id)&&matches!(e.rows,9|11)&&e.label.chars().count()<=55&&dir.join(format!("{}.png",e.id)).is_file());es.truncate(60);es}
fn write(path:&Path,data:&[u8])->Result<(),String>{use std::io::Write;let dir=path.parent().ok_or("Нет папки")?;std::fs::create_dir_all(dir).map_err(|_|"Нет папки")?;let mut f=tempfile::NamedTempFile::new_in(dir).map_err(|_|"Ошибка сохранения")?;f.write_all(data).map_err(|_|"Ошибка сохранения")?;f.as_file().sync_all().map_err(|_|"Ошибка сохранения")?;f.persist(path).map_err(|_|"Ошибка сохранения")?;Ok(())}
fn as_data(b:&[u8])->String{format!("data:image/png;base64,{}",STANDARD.encode(b))}
fn builtin_label(id:&str)->Option<&'static str>{match id{"paperclip"=>Some("Скрепыш"),"skull"=>Some("Черепок"),"corgi"=>Some("Корги"),"owl"=>Some("Совёнок Duo"),"glados"=>Some("GLaDOS"),_=>None}}
pub fn data(app:&AppHandle,id:&str)->Result<Value,String>{
 if let Some(label)=builtin_label(id){return Ok(json!({"id":id,"label":label,"rows":11}))}
 if !id_ok(id){return Err("Неизвестный аватар".into())}
 let dir=lib(app)?;let e=load(&dir).into_iter().find(|e|e.id==id).ok_or("Неизвестный аватар")?;let b=read_bounded(&dir.join(format!("{id}.png")),MAX).ok_or("Нет PNG")?;if rows(&b)?!=e.rows{return Err("Повреждён PNG".into())}Ok(json!({"id":e.id,"label":e.label,"rows":e.rows,"image":as_data(&b)}))
}
#[tauri::command]
pub fn avatar_data(window:WebviewWindow,app:AppHandle,id:String)->Result<Value,String>{if window.label()!="core"{return Err("Invalid caller".into())}data(&app,&id)}
#[tauri::command]
pub fn avatar_current(window:WebviewWindow,app:AppHandle)->Result<Value,String>{if window.label()!="pet"{return Err("Invalid caller".into())}let id=crate::platform::selected_avatar(&app).unwrap_or_else(||"paperclip".into());let id=if id=="spark"{"owl".to_owned()}else{id};let value=data(&app,&id).or_else(|_|data(&app,"paperclip"))?;if let Some(id)=value["id"].as_str(){crate::pet_motion::avatar(&app,id);}Ok(value)}
#[tauri::command]
pub fn avatar_list(window:WebviewWindow,app:AppHandle)->Result<Vec<Value>,String>{if window.label()!="core"{return Err("Invalid caller".into())}let dir=lib(&app)?;Ok(load(&dir).into_iter().map(|e|{let preview=read_bounded(&dir.join(format!("{}.preview.png",e.id)),256*1024).map(|p|as_data(&p));json!({"id":e.id,"label":e.label,"rows":e.rows,"builtin":false,"preview":preview})}).collect())}
#[tauri::command]
pub fn avatar_import(window:WebviewWindow,app:AppHandle,label:String,png:String,preview:String)->Result<String,String>{
 if window.label()!="core"||png.len()>MAX*4/3+8||preview.len()>350*1024{return Err("Invalid caller or size".into())}
 let b=STANDARD.decode(png).map_err(|_|"Неверный PNG")?;let row=rows(&b)?;
 let pre=STANDARD.decode(preview).map_err(|_|"Неверное превью")?;if pre.len()>256*1024||dims(&pre).is_none_or(|(w,h)|w!=88||h>104||h==0){return Err("Неверное превью".into())}
 let label=label.chars().filter(|c|!c.is_control()&&!matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')).take(55).collect::<String>().trim().to_owned();let label=if label.is_empty(){"Новый аватар".into()}else{label};
 let id=format!("atlas-{}",Sha256::digest(&b).iter().map(|n|format!("{n:02x}")).collect::<String>());let dir=lib(&app)?;let mut items=load(&dir);
 if items.iter().any(|e|e.id==id){return Ok(id)}
 if items.len()>=60{return Err("В библиотеке уже 60 наборов".into())}
 write(&dir.join(format!("{id}.png")),&b)?;write(&dir.join(format!("{id}.preview.png")),&pre)?;
 items.push(Entry{id:id.clone(),label,rows:row});write(&dir.join("library.json"),&serde_json::to_vec(&items).map_err(|_|"Ошибка библиотеки")?)?;Ok(id)
}
#[cfg(test)]
mod tests{use super::*;#[test]fn format_and_path(){let mut b=vec![0;33];b[..16].copy_from_slice(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR");b[16..20].copy_from_slice(&1536u32.to_be_bytes());b[20..24].copy_from_slice(&2288u32.to_be_bytes());assert_eq!(rows(&b).unwrap(),11);assert!(!id_ok("../evil"));assert!(id_ok(&format!("atlas-{}","a".repeat(64))));b[0]=0;assert!(rows(&b).is_err());}#[test]fn builtin_labels(){for (id,label) in [("paperclip","Скрепыш"),("skull","Черепок"),("corgi","Корги"),("owl","Совёнок Duo"),("glados","GLaDOS")]{assert_eq!(builtin_label(id),Some(label));}assert_eq!(builtin_label("unknown"),None);}}
