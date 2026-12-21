use serde::Serialize;
use std::{sync::{Mutex,OnceLock},time::Instant};
use tauri::{AppHandle,Emitter,Manager,WebviewWindow};

#[derive(Clone,Copy,Debug,PartialEq,Eq,Serialize)]
struct Frame { pose: &'static str, direction: Option<u8>, generation: u64 }
impl Default for Frame { fn default()->Self { Self{pose:"idle",direction:None,generation:0} } }

#[derive(Clone,Copy)]
struct Sample { mouse:(f64,f64), origin:(f64,f64), size:(f64,f64), scale:f64 }
fn direction(s:Sample)->Option<u8>{
    // All coordinates are physical desktop pixels, including negative monitor origins.
    let dx=(s.mouse.0-s.origin.0-s.size.0/2.0)/s.scale;
    let dy=(s.mouse.1-s.origin.1-s.size.1*0.49)/s.scale;
    if dx.hypot(dy)<12.0{return None}
    Some(((dx.atan2(-dy)/(std::f64::consts::PI/8.0)+0.5).floor() as i32).rem_euclid(16) as u8)
}
struct Motion {
    ready:bool, revision:u64, connection:&'static str, reviewing:bool, was_connected:bool,
    long_jump:bool, timed:Option<(&'static str,u64)>, restart:bool,
    last_mouse:Option<(f64,f64)>, changed_at:u64, frame:Frame, sent:Option<Frame>,
}
impl Default for Motion {
    fn default()->Self{Self{ready:false,revision:0,connection:"offline",reviewing:false,was_connected:false,long_jump:true,timed:None,restart:false,last_mouse:None,changed_at:0,frame:Frame::default(),sent:None}}
}
impl Motion {
    fn react(&mut self,pose:&'static str,duration:u64,now:u64){
        self.timed=Some((pose,now.saturating_add(duration)));self.restart=true;
    }
    fn drag(&mut self,dx:f64,now:u64){
        if dx.abs()<=1.0{return}
        let pose=if dx>0.0{"right"}else{"left"};
        if !self.timed.is_some_and(|(p,until)|p==pose&&now<until){self.restart=true;}
        self.timed=Some((pose,now.saturating_add(480)));
    }
    fn context(&mut self,connection:&'static str,reviewing:bool,reaction:Option<&str>,revision:u64,now:u64){
        if revision<=self.revision{return}
        self.revision=revision;let before=self.connection;self.connection=connection;self.reviewing=reviewing;
        if matches!(connection,"connected"|"working"|"waiting"){self.was_connected=true;}
        if matches!(connection,"offline"|"auth")&&before!=connection&&self.was_connected{
            self.react("error",1200,now);
        }else if reaction==Some("done"){
            self.react("jump",if self.long_jump{880}else{620},now);
        }else if reaction==Some("error"){
            self.react("error",1200,now);
        }
    }
    fn hidden(&mut self){self.last_mouse=None;self.sent=None;}
    fn tick(&mut self,now:u64,sample:Option<Sample>)->Option<Frame>{
        if !self.ready{return None}
        if let Some(s)=sample{if self.last_mouse!=Some(s.mouse){self.last_mouse=Some(s.mouse);self.changed_at=now;}}
        if self.timed.is_some_and(|(_,until)|now>=until){self.timed=None;}
        let pose=self.timed.map(|(pose,_)|pose).unwrap_or(match self.connection{
            "working"=>"working","waiting"=>"waiting",_ if self.reviewing=>"review",_=>"idle"});
        if self.restart||self.frame.pose!=pose{self.frame.generation=self.frame.generation.wrapping_add(1);self.restart=false;}
        self.frame.pose=pose;
        self.frame.direction=if pose=="idle"&&now.saturating_sub(self.changed_at)<1150{sample.and_then(direction)}else{None};
        if self.sent==Some(self.frame){None}else{self.sent=Some(self.frame);Some(self.frame)}
    }
}

#[derive(Default)]
pub struct PetMotion(Mutex<Motion>);
fn now()->u64{static CLOCK:OnceLock<Instant>=OnceLock::new();CLOCK.get_or_init(Instant::now).elapsed().as_millis() as u64}
fn change(app:&AppHandle,f:impl FnOnce(&mut Motion)){let state=app.state::<PetMotion>();if let Ok(mut motion)=state.0.lock(){f(&mut motion);};}
pub fn react(app:&AppHandle,pose:&'static str,duration:u64){change(app,|m|m.react(pose,duration,now()));}
pub fn drag(app:&AppHandle,dx:f64){change(app,|m|m.drag(dx,now()));}
pub fn avatar(app:&AppHandle,id:&str){change(app,|m|{m.long_jump=matches!(id,"paperclip"|"owl");m.react("hello",620,now());});}
pub fn context(app:&AppHandle,connection:&str,reviewing:bool,reaction:Option<&str>,revision:u64)->Result<(),String>{
    let c=match connection{"offline"=>"offline","auth"=>"auth","connected"=>"connected","working"=>"working","waiting"=>"waiting",_=>return Err("Invalid connection".into())};
    if reaction.is_some_and(|r|!matches!(r,"done"|"error")){return Err("Invalid reaction".into())}
    change(app,|m|m.context(c,reviewing,reaction,revision,now()));Ok(())
}
#[tauri::command]
pub fn pet_ready(window:WebviewWindow,app:AppHandle)->Result<(),String>{
    if window.label()!="pet"{return Err("Invalid caller".into())}
    change(&app,|m|{m.ready=true;m.sent=None;m.react("hello",620,now());});Ok(())
}
pub fn start(app:AppHandle){
    tauri::async_runtime::spawn(async move{
        loop{
            tokio::time::sleep(std::time::Duration::from_millis(58)).await;
            let Some(w)=app.get_webview_window("pet")else{return};
            let visible=w.is_visible().unwrap_or(false);
            if !visible{change(&app,Motion::hidden);continue;}
            // Read only the current pointer coordinate for gaze. No hooks, input injection, storage, or network.
            let sample=(||{
                let p=w.cursor_position().ok()?;let o=w.inner_position().ok()?;let s=w.inner_size().ok()?;let scale=w.scale_factor().ok()?;
                if !scale.is_finite()||scale<=0.0{return None}
                Some(Sample{mouse:(p.x,p.y),origin:(o.x as f64,o.y as f64),size:(s.width as f64,s.height as f64),scale})
            })();
            let state=app.state::<PetMotion>();
            let frame=state.0.lock().ok().and_then(|mut m|m.tick(now(),sample));
            if let Some(frame)=frame{let _=app.emit_to("pet","companion-pose",frame);}
        }
    });
}
#[cfg(test)]
mod tests{
    use super::*;
    fn sample(mouse:(f64,f64),scale:f64)->Sample{Sample{mouse,origin:(-900.0,-300.0),size:(120.0*scale,130.0*scale),scale}}
    #[test]fn compass_all_dpi_and_negative_origins(){
        for scale in [1.0,1.25,1.5,2.0]{for i in 0..16{
            let a=(i as f64)*std::f64::consts::PI/8.0;
            let origin=(-900.0,-300.0);let center=(origin.0+60.0*scale,origin.1+130.0*scale*0.49);
            assert_eq!(direction(sample((center.0+a.sin()*100.0*scale,center.1-a.cos()*100.0*scale),scale)),Some(i));
            assert_eq!(direction(sample(center,scale)),None);
        }}
    }
    #[test]fn greeting_gaze_drag_and_base(){
        let mut m=Motion::default();assert!(m.tick(0,None).is_none());m.ready=true;m.react("hello",620,0);
        assert_eq!(m.tick(0,None).unwrap().pose,"hello");assert!(m.tick(619,None).is_none());
        let s=sample((-500.0,-236.3),1.0);let p=m.tick(620,Some(s)).unwrap();assert_eq!((p.pose,p.direction),("idle",Some(4)));
        assert!(m.tick(900,Some(s)).is_none());assert_eq!(m.tick(1770,Some(s)).unwrap().direction,None);
        m.context("working",false,None,1,1800);assert_eq!(m.tick(1800,None).unwrap().pose,"working");
        m.drag(10.0,1900);let run=m.tick(1900,None).unwrap();assert_eq!(run.pose,"right");
        m.drag(20.0,2000);assert!(m.tick(2000,None).is_none());m.drag(-20.0,2100);
        let rev=m.tick(2100,None).unwrap();assert_eq!(rev.pose,"left");assert!(rev.generation>run.generation);
        assert_eq!(m.tick(2580,None).unwrap().pose,"working");
    }
    #[test]fn exact_terminal_not_false_success_and_review(){
        let mut m=Motion::default();m.ready=true;m.context("working",false,None,1,0);assert_eq!(m.tick(0,None).unwrap().pose,"working");
        m.context("connected",false,None,2,10);assert_eq!(m.tick(10,None).unwrap().pose,"idle");
        m.context("working",false,None,3,20);m.tick(20,None);
        m.context("connected",true,Some("done"),4,30);assert_eq!(m.tick(30,None).unwrap().pose,"jump");
        assert!(m.tick(909,None).is_none());assert_eq!(m.tick(910,None).unwrap().pose,"review");
        m.context("waiting",true,None,5,930);assert_eq!(m.tick(930,None).unwrap().pose,"waiting");
        m.context("connected",true,Some("error"),6,950);assert_eq!(m.tick(950,None).unwrap().pose,"error");
        m.context("working",false,None,5,960);assert!(m.tick(960,None).is_none());
        assert_eq!(m.tick(2150,None).unwrap().pose,"review");
        m.context("offline",false,None,7,2200);assert_eq!(m.tick(2200,None).unwrap().pose,"error");
        assert_eq!(m.tick(3400,None).unwrap().pose,"idle");
    }
    #[test]fn hidden_resumes_without_stale_frame(){let mut m=Motion::default();m.ready=true;m.tick(0,None);m.hidden();assert!(m.tick(1,None).is_some());}
}