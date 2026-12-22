//! Run separately with --ignored --nocapture on a Windows desktop.
//! Only fixture commands are registered. No T3 credentials, hotkeys or tray.
use crate::{overlay, pet_motion, quota};
use serde_json::json;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
fn platform_fixture_report() {}

fn wait_for(check: impl Fn() -> bool, seconds: u64) {
    let start = Instant::now();
    while !check() {
        assert!(
            start.elapsed() < Duration::from_secs(seconds),
            "window transition timed out"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn exercise(app: &AppHandle) {
    let pet = app.get_webview_window("pet").unwrap();
    let core = app.get_webview_window("core").unwrap();
    let visible = |label| {
        app.get_webview_window(label)
            .is_some_and(|w| w.is_visible().unwrap_or(false))
    };
    let task = |sequence, active: bool| {
        let snapshot = overlay::OverlaySnapshot {
            sequence,
            task: active.then(|| json!({"kind":"running","text":"T3 · Тест"})),
            ..Default::default()
        };
        overlay::overlay_update(core.clone(), app.state(), snapshot).unwrap();
    };
    let hover =
        |entered| quota::quota_hover(pet.clone(), app.clone(), app.state(), entered).unwrap();
    let publish = |generation| {
        quota::quota_publish(
            core.clone(),
            app.state(),
            generation,
            json!({"title":"T3 · Тест","rows":[]}),
        )
        .unwrap();
    };
    task(1, false);
    hover(true);
    hover(false);
    publish(1); // late quota from a cancelled hover
    std::thread::sleep(Duration::from_secs(5));
    assert_eq!(app.webview_windows().len(), 2);
    println!("cold: 2 WebViews");
    for (sequence, generation) in [(2, 3), (4, 5)] {
        task(sequence, true);
        hover(true);
        publish(generation);
        wait_for(|| visible("task") && visible("limits"), 15);
        println!("visible: 4 WebViews");
        // Toggling the pet restores a pending card even without a new T3 event.
        pet.hide().unwrap();
        app.state::<overlay::Overlay>().panel.refresh();
        wait_for(|| !visible("task"), 5);
        pet.show().unwrap();
        app.state::<overlay::Overlay>().panel.refresh();
        wait_for(|| visible("task"), 5);
        task(sequence + 1, false);
        hover(false);
        wait_for(|| !visible("task") && !visible("limits"), 5);
        assert_eq!(app.webview_windows().len(), 4);
        if sequence == 2 {
            println!("hidden: 4 WebViews");
            wait_for(|| app.webview_windows().len() == 2, 70);
            assert!(app.get_webview_window("core").is_some() && visible("pet"));
            println!("released: 2 WebViews");
            std::thread::sleep(Duration::from_secs(6));
        }
    }
}

#[test]
#[ignore = "opens native test windows and waits for the real idle timeout"]
fn windows_panel_lifecycle() {
    let app = tauri::Builder::default()
        .any_thread()
        .manage(crate::platform::Platform::default())
        .manage(crate::Voice::default())
        .manage(overlay::Overlay::default())
        .manage(quota::Quota::default())
        .manage(pet_motion::PetMotion::default())
        .invoke_handler(tauri::generate_handler![
            overlay::overlay_ready,
            quota::quota_ready,
            pet_motion::pet_ready,
            platform_fixture_report
        ])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "pet", WebviewUrl::App("pet.html".into()))
                .inner_size(119.0, 129.0)
                .position(-32000.0, -32000.0)
                .decorations(false)
                .skip_taskbar(true)
                .focused(false)
                .focusable(false)
                .build()?;
            crate::platform::build_core(app, true)?;
            overlay::start(app.handle().clone());
            quota::start(app.handle().clone());
            pet_motion::start(app.handle().clone());
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let result =
                    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| exercise(&handle)));
                handle.exit(if result.is_ok() { 0 } else { 1 });
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap();
    assert_eq!(app.run_return(|_, _| {}), 0);
}
