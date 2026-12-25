use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tokio::sync::Notify;
use tokio::time::{timeout_at, Instant};

const RETAIN_HIDDEN: Duration = Duration::from_secs(60);

/// Place and size borderless windows in physical pixels on the target monitor.
/// Moving before resizing avoids scaling LogicalSize against the previous monitor's DPI.
pub(crate) fn set_physical_bounds(
    w: &WebviewWindow,
    pos: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
) -> Result<(), String> {
    if w.outer_position().ok() != Some(pos) {
        w.set_position(pos).map_err(|e| e.to_string())?;
    }
    if w.inner_size().ok() != Some(size) {
        w.set_size(size).map_err(|e| e.to_string())?;
    }
    if w.outer_position().ok() != Some(pos) {
        w.set_position(pos).map_err(|e| e.to_string())?;
    }
    if w.inner_size().ok() != Some(size) {
        w.set_size(size).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// One worker per optional WebView. Notifications coalesce. The owner keeps
/// the actual snapshot, including changes made while WebView2 is starting.
#[derive(Default)]
pub struct Panel {
    changed: Notify,
    ready: AtomicBool,
}

#[derive(Default)]
struct Idle {
    deadline: Option<Instant>,
}

impl Idle {
    fn update(&mut self, hidden: bool, now: Instant) -> Option<Instant> {
        if hidden {
            self.deadline.get_or_insert(now + RETAIN_HIDDEN);
        } else {
            self.deadline = None;
        }
        self.deadline
    }
}

impl Panel {
    pub fn refresh(&self) {
        self.changed.notify_one();
    }

    pub fn ready(&self) {
        self.ready.store(true, Ordering::Release);
        self.refresh();
    }

    pub async fn run<T: Send>(
        &self,
        app: &AppHandle,
        label: &'static str,
        title: &'static str,
        snapshot: impl Fn() -> Option<T>,
        render: impl Fn(&WebviewWindow, &WebviewWindow, T) -> Result<(), String>,
    ) {
        let mut idle = Idle::default();
        let mut closing = false;
        self.changed.notified().await;
        loop {
            let Some(pet) = app.get_webview_window("pet") else {
                return;
            };
            let window = app.get_webview_window(label);
            // destroy() queues a native event. Never use a closing window or
            // reuse its label before Tauri has removed it from the manager.
            if closing && window.is_some() {
                tokio::time::sleep(Duration::from_millis(25)).await;
                continue;
            }
            closing = false;
            let data = snapshot().filter(|_| pet.is_visible().unwrap_or(false));
            let now = Instant::now();
            let deadline = idle.update(window.is_some() && data.is_none(), now);
            match (window, data) {
                (None, Some(_)) => {
                    // Windows can deadlock when building from a synchronous IPC handler.
                    self.ready.store(false, Ordering::Release);
                    let result = WebviewWindowBuilder::new(
                        app,
                        label,
                        WebviewUrl::App(format!("{label}.html").into()),
                    )
                    .title(title)
                    .inner_size(280.0, 48.0)
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .always_on_top(true)
                    .focusable(false)
                    .focused(false)
                    .skip_taskbar(true)
                    .resizable(false)
                    .visible(false)
                    .build();
                    if let Err(error) = result {
                        eprintln!("Cannot create {label}: {error}");
                        tokio::time::sleep(Duration::from_secs(2)).await;
                    }
                    // Re-read after the potentially slow build, even if the
                    // hover ended or the avatar was hidden during creation.
                    continue;
                }
                (Some(w), Some(value)) if self.ready.load(Ordering::Acquire) => {
                    if let Err(error) = render(&w, &pet, value) {
                        eprintln!("Cannot display {label}: {error}");
                        let _ = w.hide();
                    }
                }
                (Some(w), None) => {
                    if deadline.is_some_and(|at| now >= at) {
                        closing = w.destroy().is_ok();
                        idle.deadline = None;
                        continue;
                    }
                    if w.is_visible().unwrap_or(false) && w.hide().is_ok() {
                        let _ = w.emit_to(label, "companion-suspend", ());
                    }
                }
                _ => {}
            }
            if let Some(at) = deadline {
                let _ = timeout_at(at, self.changed.notified()).await;
            } else {
                self.changed.notified().await;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_updates_do_not_extend_idle_timeout() {
        let now = Instant::now();
        let mut idle = Idle::default();
        let deadline = idle.update(true, now).unwrap();
        assert_eq!(deadline, now + RETAIN_HIDDEN);
        assert_eq!(
            idle.update(true, now + Duration::from_secs(40)),
            Some(deadline)
        );
        assert_eq!(idle.update(true, deadline), Some(deadline));
    }

    #[test]
    fn reopening_cancels_the_old_deadline() {
        let now = Instant::now();
        let mut idle = Idle::default();
        idle.update(true, now);
        assert_eq!(idle.update(false, now + Duration::from_secs(59)), None);
        assert_eq!(
            idle.update(true, now + RETAIN_HIDDEN),
            Some(now + RETAIN_HIDDEN * 2)
        );
    }
}
