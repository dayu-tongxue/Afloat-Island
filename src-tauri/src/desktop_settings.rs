use std::os::windows::ffi::OsStrExt;
use std::sync::atomic::{AtomicIsize, Ordering};
use tauri::WebviewWindow;
use windows::{
    core::w,
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, HWND, RECT},
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONULL},
        System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ},
        UI::WindowsAndMessaging::{GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible},
    },
};

#[tauri::command]
pub fn startup_enabled(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != "settings" { return Err("Unexpected window".into()); }
    let mut size = 0;
    let result = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            w!("IslandRebuild"), RRF_RT_REG_SZ, None, None, Some(&mut size))
    };
    if result == ERROR_FILE_NOT_FOUND { return Ok(false); }
    result.ok().map_err(|e| e.to_string())?;
    let mut value = vec![0u16; size.div_ceil(2) as usize];
    let result = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            w!("IslandRebuild"), RRF_RT_REG_SZ, None, Some(value.as_mut_ptr().cast()), Some(&mut size))
    };
    if result == ERROR_FILE_NOT_FOUND { return Ok(false); }
    result.ok().map_err(|e| e.to_string())?;
    let expected = startup_command()?;
    let value = value.split(|&unit| unit == 0).next().unwrap_or_default();
    Ok(String::from_utf16_lossy(value).eq_ignore_ascii_case(&String::from_utf16_lossy(&expected[..expected.len()-1])))
}

fn startup_command() -> Result<Vec<u16>, String> {
    let path = std::env::current_exe().map_err(|e| e.to_string())?;
    let command: Vec<u16> = std::iter::once(34).chain(path.as_os_str().encode_wide()).chain([34, 0]).collect();
    if command.len() > 260 { return Err("启动路径过长".into()); }
    Ok(command)
}

#[tauri::command]
pub fn set_startup(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    if window.label() != "settings" { return Err("Unexpected window".into()); }
    let key = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let name = w!("IslandRebuild");
    let result = if enabled {
        let command = startup_command()?;
        unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ.0,
            Some(command.as_ptr().cast()), (command.len() * 2) as u32) }
    } else {
        unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key, name) }
    };
    if !enabled && result == ERROR_FILE_NOT_FOUND { return Ok(()); }
    result.ok().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn foreground_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    static FULLSCREEN_WINDOW: AtomicIsize = AtomicIsize::new(0);
    if window.label() != "main" { return Err("Unexpected window".into()); }
    let island = HWND(window.hwnd().map_err(|e| e.to_string())?.0);
    let foreground = unsafe { GetForegroundWindow() };
    // A manual click can focus the island while the same app is still fullscreen.
    let candidate = if foreground == island {
        HWND(FULLSCREEN_WINDOW.load(Ordering::Relaxed) as _)
    } else {
        foreground
    };
    let fullscreen = fullscreen_on_island_monitor(candidate, island);
    FULLSCREEN_WINDOW.store(if fullscreen { candidate.0 as isize } else { 0 }, Ordering::Relaxed);
    Ok(fullscreen)
}

fn fullscreen_on_island_monitor(candidate: HWND, island: HWND) -> bool {
    unsafe {
        if candidate.is_invalid() || candidate == GetDesktopWindow()
            || candidate == GetShellWindow() || IsIconic(candidate).as_bool()
            || !IsWindowVisible(candidate).as_bool() {
            return false;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(candidate, Some(&mut pid));
        if pid == 0 || pid == std::process::id() { return false; }
        let monitor = MonitorFromWindow(candidate, MONITOR_DEFAULTTONULL);
        if monitor.is_invalid() || monitor != MonitorFromWindow(island, MONITOR_DEFAULTTONULL) {
            return false;
        }
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        let mut rect = RECT::default();
        if !GetMonitorInfoW(monitor, &mut info).as_bool() || GetWindowRect(candidate, &mut rect).is_err() {
            return false;
        }
        let m = info.rcMonitor;
        rect.left <= m.left && rect.top <= m.top && rect.right >= m.right && rect.bottom >= m.bottom
    }
}
