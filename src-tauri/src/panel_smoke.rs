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
    run_fixture(false, exercise);
}

#[test]
#[ignore = "verifies native overlay resize transitions across task, offer, approval and limits"]
fn windows_overlay_sizing() {
    run_fixture(false, |app| {
        let pet = app.get_webview_window("pet").unwrap();
        let core = app.get_webview_window("core").unwrap();
        let monitor = pet.current_monitor().unwrap().unwrap();
        let work = monitor.work_area();
        let scale = monitor.scale_factor();
        let expected_size = |w: f64, h: f64| {
            tauri::PhysicalSize::new(
                (w * scale).round().max(1.0) as u32,
                (h * scale).round().max(1.0) as u32,
            )
        };
        let check_bounds = |label: &str, w: f64, h: f64| {
            let want = expected_size(w, h);
            wait_for(
                || {
                    app.get_webview_window(label).is_some_and(|win| {
                        win.is_visible().unwrap_or(false) && win.inner_size().ok() == Some(want)
                    })
                },
                15,
            );
            let win = app.get_webview_window(label).unwrap();
            let pos = win.outer_position().unwrap();
            let size = win.outer_size().unwrap();
            assert!(pos.x >= work.position.x && pos.y >= work.position.y);
            assert!(pos.x + size.width as i32 <= work.position.x + work.size.width as i32);
            assert!(pos.y + size.height as i32 <= work.position.y + work.size.height as i32);
        };
        let (tw, th) = overlay::overlay_dimensions(false, false, work.size.width, work.size.height, scale);
        overlay::overlay_update(
            core.clone(),
            app.state(),
            overlay::OverlaySnapshot {
                sequence: 1,
                task: Some(json!({"kind":"waiting","text":"Ждёт ответа или подтверждения","openRevision":1})),
                ..Default::default()
            },
        )
        .unwrap();
        check_bounds("task", tw, th);

        let (ow, oh) = overlay::overlay_dimensions(false, true, work.size.width, work.size.height, scale);
        overlay::overlay_update(
            core.clone(),
            app.state(),
            overlay::OverlaySnapshot {
                sequence: 2,
                task: Some(json!({"kind":"running","text":"Работает"})),
                offer: Some(json!({"revision":1,"waiting":false,"title":"чем отличаются реализации? https://github.com/Moby812/t3-code-companion","project":"No project","expiresAt":crate::epoch_ms()+60000})),
                ..Default::default()
            },
        )
        .unwrap();
        check_bounds("task", ow, oh);

        let (aw, ah) = overlay::overlay_dimensions(true, true, work.size.width, work.size.height, scale);
        overlay::overlay_update(
            core.clone(),
            app.state(),
            overlay::OverlaySnapshot {
                sequence: 3,
                approval: Some(json!({"revision":1,"threadTitle":"Длинный тред","label":"Выполнение команды","detail":"Get-Content test.txt","busy":false,"openRevision":2})),
                ..Default::default()
            },
        )
        .unwrap();
        check_bounds("task", aw, ah);

        overlay::overlay_update(
            core.clone(),
            app.state(),
            overlay::OverlaySnapshot {
                sequence: 4,
                task: Some(json!({"kind":"done","text":"Задача завершена"})),
                ..Default::default()
            },
        )
        .unwrap();
        check_bounds("task", tw, th);

        quota::quota_hover(pet.clone(), app.clone(), app.state(), true).unwrap();
        let (lw0, lh0) = quota::quota_dimensions(0, true, work.size.width, work.size.height, scale);
        quota::quota_publish(
            core.clone(),
            app.state(),
            1,
            json!({"title":"Лимиты T3 Code","rows":[],"note":"Для этого порта нет подтверждённого источника лимитов."}),
        )
        .unwrap();
        check_bounds("limits", lw0, lh0);

        let (lw2, lh2) = quota::quota_dimensions(2, false, work.size.width, work.size.height, scale);
        quota::quota_publish(
            core.clone(),
            app.state(),
            1,
            json!({"title":"VeryLongProviderName · Лимиты","rows":[{"label":"session","left":90,"resetAt":null},{"label":"weekly","left":70,"resetAt":null}]}),
        )
        .unwrap();
        check_bounds("limits", lw2, lh2);

        let (lw2n, lh2n) = quota::quota_dimensions(2, true, work.size.width, work.size.height, scale);
        quota::quota_publish(
            core,
            app.state(),
            1,
            json!({"title":"VeryLongProviderName · Лимиты","rows":[{"label":"session","left":90,"resetAt":null},{"label":"weekly","left":70,"resetAt":null}],"note":"Обновлено 5 мин назад"}),
        )
        .unwrap();
        check_bounds("limits", lw2n, lh2n);
        println!("overlay sizing transitions passed");
    });
}

#[test]
#[ignore = "displays a synthetic task and avatar for CPU sampling on Windows"]
fn windows_render_benchmark() {
    run_fixture(true, |app| {
        let pet = app.get_webview_window("pet").unwrap();
        let core = app.get_webview_window("core").unwrap();
        let monitor = pet.primary_monitor().unwrap().unwrap();
        let work = monitor.work_area();
        let scale = monitor.scale_factor();
        pet.set_position(tauri::PhysicalPosition::new(
            work.position.x + (150.0 * scale) as i32,
            work.position.y + work.size.height as i32 - (175.0 * scale) as i32,
        ))
        .unwrap();
        pet.show().unwrap();
        pet_motion::context(app, "working", false, None, 1).unwrap();
        overlay::overlay_update(
            core.clone(),
            app.state(),
            overlay::OverlaySnapshot {
                sequence: 1,
                task: Some(
                    json!({"kind":"running","text":"Тест CPU","elapsedSince":crate::epoch_ms()}),
                ),
                ..Default::default()
            },
        )
        .unwrap();
        wait_for(
            || {
                app.get_webview_window("task")
                    .is_some_and(|w| w.is_visible().unwrap_or(false))
            },
            15,
        );
        println!("working");
        std::thread::sleep(Duration::from_secs(52));
        overlay::overlay_update(
            core,
            app.state(),
            overlay::OverlaySnapshot {
                sequence: 2,
                ..Default::default()
            },
        )
        .unwrap();
        pet_motion::context(app, "connected", false, None, 2).unwrap();
        wait_for(
            || {
                app.get_webview_window("task")
                    .is_some_and(|w| !w.is_visible().unwrap_or(true))
            },
            5,
        );
        println!("idle");
        std::thread::sleep(Duration::from_secs(38));
        pet.hide().unwrap();
        pet_motion::hidden(app);
        println!("hidden");
        std::thread::sleep(Duration::from_secs(18));
    });
}

fn run_fixture(start_hidden: bool, scenario: fn(&AppHandle)) {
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
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "pet", WebviewUrl::App("pet.html".into()))
                .title("T3 Companion Tauri Pet")
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .visible(!start_hidden)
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
                    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| scenario(&handle)));
                handle.exit(if result.is_ok() { 0 } else { 1 });
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap();
    assert_eq!(app.run_return(|_, _| {}), 0);
}
