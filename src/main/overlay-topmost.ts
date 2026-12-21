import type {BrowserWindow} from "electron";

// On Windows Electron's "floating" level inserts the HWND behind the shell
// taskbar. That can discard WS_EX_TOPMOST; moveTop() only uses HWND_TOP.
// "pop-up-menu" uses native topmost without the taskbar restacking. Overlay
// bounds are clamped to the work area, so they don't cover the taskbar.
export function showOverlayInactive(w:BrowserWindow){
 w.showInactive();
 if(process.platform==="win32")w.setAlwaysOnTop(true,"pop-up-menu");
}

export function ensureOverlayTopmost(w:BrowserWindow){
 if(process.platform==="win32"&&!w.isAlwaysOnTop())w.setAlwaysOnTop(true,"pop-up-menu");
}
