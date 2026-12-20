#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod shortcuts;
mod backdrop;
mod codex_link;
mod agent_cache;
mod codex_desktop;
mod codex_usage;
mod claude;
mod module_recovery;
mod workbuddy;
mod desktop_settings;
mod media;
mod media_timeline;
mod library;
mod diagnostics;
mod data_dir;
mod shelf_icon;
mod plugins;
mod network_traffic;
mod bundled_plugins;
mod messages;
mod mail;
mod phone_random;
mod phone_receipts;
mod phone_package;
mod translation_plugin;
mod page_plugins;
mod phone_worker_host;
mod phone_transfer;
mod wechat_signals;
mod pomodoro;
mod note_drop;
mod task_export;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::{Arc, Mutex}, time::Duration};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize};
use windows::Win32::{
    Foundation::{POINT, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY},
    UI::WindowsAndMessaging::{GetCursorPos, GetForegroundWindow, SetWindowPos, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE, SWP_NOACTIVATE},
};

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HitRegion { x: f64, y: f64, points: Vec<[f64; 2]>, band: HitBand }

#[derive(Clone, Default, Deserialize)]
struct HitBand { top:f64, bottom:f64, width:f64, center:f64 }

impl HitRegion {
    fn contains(&self, x: f64, y: f64) -> bool {
        let center = self.band.center;
        if y >= self.band.top && y < self.band.bottom && (x-center).abs() < self.band.width / 2.0 { return true; }
        let x = x - self.x;
        let y = y - self.y;
        let mut hit = false;
        for ([ax, ay], [bx, by]) in self.points.iter().copied()
            .zip(self.points.iter().copied().cycle().skip(1)) {
            if (ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax {
                hit = !hit;
            }
        }
        hit
    }
}

#[derive(Default)]
struct Shape(Arc<Mutex<HitRegion>>);

#[derive(Default)]
struct WindowHeight(Mutex<u32>);

#[tauri::command]
fn update_shape(window: tauri::WebviewWindow, value: HitRegion, state: tauri::State<Shape>) {
    if window.label() != "main" { return; }
    if let Ok(mut region) = state.0.lock() { *region = value; }
}

#[tauri::command]
fn work_area(window: tauri::WebviewWindow, requested_height: u32, height: tauri::State<WindowHeight>) -> Result<(), String> {
    if window.label() != "main" { return Err("Unexpected window".into()); }
    let requested_height = requested_height.clamp(650, 1024);
    *height.0.lock().map_err(|error| error.to_string())? = requested_height;
    place_window(window, requested_height)
}

fn reaffirm_topmost(window: &tauri::WebviewWindow) -> Result<(), String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    unsafe { SetWindowPos(windows::Win32::Foundation::HWND(hwnd.0), Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) }
        .map_err(|e| e.to_string())
}

fn place_window(window: tauri::WebviewWindow, requested_height: u32) -> Result<(), String> {
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    // The structure is correctly sized and lives for the duration of the call.
    let valid = unsafe {
        let monitor = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        GetMonitorInfoW(monitor, &mut info).as_bool()
    };
    if !valid { return Err("Windows work area unavailable".into()); }
    let RECT { left, top, right, bottom } = info.rcWork;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let width = (820.0 * scale).round().min(f64::from(right - left)) as u32;
    let height = (f64::from(requested_height) * scale).round().min(f64::from(bottom - top)) as u32;
    window.set_size(PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
    window.set_position(PhysicalPosition::new(left + (right - left - width as i32) / 2, top)).map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    reaffirm_topmost(&window)
}

fn open_visual_settings(app: &tauri::AppHandle) -> Result<(), String> {
    let settings = app.get_webview_window("settings").ok_or("Missing settings window")?;
    settings.unminimize().map_err(|error| error.to_string())?;
    settings.show().map_err(|error| error.to_string())?;
    settings.set_focus().map_err(|error| error.to_string())?;
    settings.emit("island-settings-visibility", true).map_err(|error| error.to_string())
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum PreviewPage { Current, Animation, Todo, Music, Timer, Translation, Agent, Shelf, Clipboard }

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum CapsuleActivity { Empty, Todo, Music, Timer, Message }

#[derive(Clone, Deserialize, Serialize)]
#[serde(untagged)]
enum VisualSettingValue { Number(f64), Text(String), Ids(Vec<String>) }

#[derive(Clone, Deserialize, Serialize)]
struct VisualSettingsUpdate {
    #[serde(skip_serializing_if = "Option::is_none")]
    settings: Option<BTreeMap<String, VisualSettingValue>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    activity: Option<CapsuleActivity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "previewPage")]
    preview_page: Option<PreviewPage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "endPreview")]
    end_preview: Option<bool>,
    #[serde(rename = "hiddenGlass", skip_serializing_if = "Option::is_none")]
    hidden_glass: Option<Vec<String>>,
}

#[tauri::command]
fn sync_visual_settings(window: tauri::WebviewWindow, update: VisualSettingsUpdate) -> Result<(), String> {
    if window.label() != "settings" { return Err("Unexpected window".into()); }
    window.emit_to("main", "island-visual-settings", update).map_err(|error| error.to_string())
}

fn startup_error(reason: &str) -> ! {
    use windows::{core::PCWSTR, Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK}};
    let message = if reason.contains("另一个 Island Rebuild 版本正在使用") {
        format!("{reason}。请从系统托盘退出旧版，再打开这个 EXE。")
    } else {
        format!("Island Rebuild 启动失败：{reason}")
    };
    diagnostics::critical("startup", if reason.contains("另一个 Island Rebuild 版本正在使用") {"启动时检测到其他实例"} else {"应用初始化失败"});
    let body: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
    unsafe { MessageBoxW(None, PCWSTR(body.as_ptr()), windows::core::w!("Afloat Island"), MB_OK | MB_ICONERROR); }
    std::process::exit(1);
}

#[tauri::command]
fn idle_battery(window: tauri::WebviewWindow) -> Option<serde_json::Value> {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    if window.label() != "main" { return None; }
    let mut status = SYSTEM_POWER_STATUS::default();
    unsafe { GetSystemPowerStatus(&mut status) }.ok()?;
    if (status.BatteryFlag != 255 && status.BatteryFlag & 128 != 0) || status.BatteryLifePercent > 100 {
        return None;
    }
    Some(serde_json::json!({"percent":status.BatteryLifePercent,"onBattery":status.ACLineStatus == 0}))
}

#[tauri::command]
fn open_project_link(window: tauri::WebviewWindow, key: String) -> Result<(), String> {
    if window.label() != "settings" || !matches!(key.as_str(), "homepage" | "feedback" | "releases" | "community" | "support") {
        return Err("此项目链接不可用。".into());
    }
    let links: serde_json::Value = serde_json::from_str(include_str!("../../src/project-links.json"))
        .map_err(|_| "项目链接配置无效。")?;
    let url = links[&key].as_str().and_then(|value| url::Url::parse(value).ok())
        .filter(|url| url.scheme() == "https" && url.host_str().is_some() && url.username().is_empty() && url.password().is_none())
        .ok_or("项目链接尚未开放或地址无效。")?;
    open_in_default_browser(&url)
}

fn collected_address(address: &str) -> Result<url::Url, String> {
    if !(address.get(..7).is_some_and(|prefix| prefix.eq_ignore_ascii_case("http://"))
        || address.get(..8).is_some_and(|prefix| prefix.eq_ignore_ascii_case("https://")))
        || address.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return Err("仅支持有效的 HTTP 或 HTTPS 链接。".into());
    }
    url::Url::parse(address).ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some()
            && url.username().is_empty() && url.password().is_none())
        .ok_or_else(|| "仅支持有效的 HTTP 或 HTTPS 链接。".into())
}

#[tauri::command]
fn open_collected_link(window: tauri::WebviewWindow, address: String) -> Result<(), String> {
    if window.label() != "main" || !window.try_state::<plugins::PluginStore>()
        .is_some_and(|store|store.external_page("afloat-tools.link-collector").is_some())
    {
        return Err("链接收集插件未启用。".into());
    }
    open_in_default_browser(&collected_address(&address)?)
}

fn open_in_default_browser(url: &url::Url) -> Result<(), String> {
    use windows::{core::{w, HSTRING, PCWSTR}, Win32::UI::{
        Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL,
    }};
    let result = unsafe {
        ShellExecuteW(None, w!("open"), &HSTRING::from(url.as_str()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL)
    };
    if result.0 as isize <= 32 { return Err("无法打开系统浏览器。".into()); }
    Ok(())
}

#[cfg(test)]
#[test]
fn collected_links_allow_web_urls_only() {
    let address = "https://example.com/path?q=%E4%B8%AD&source=island#section";
    assert_eq!(collected_address(address).unwrap().as_str(), address);
    assert!(collected_address("http://example.org/").is_ok());
    for address in ["file:///C:/test", "javascript:alert(1)", "https:example.org",
        "https://", "https://user:pass@example.org", "https://example.org/\npath"] {
        assert!(collected_address(address).is_err(), "{address}");
    }
}

fn main() {
    // A retired worker invocation must never start a second island.
    if std::env::args_os().nth(1).is_some_and(|arg| arg == "--afloat-wechat-summary-worker") { return; }
    if std::env::args_os().nth(1).is_some_and(|arg| arg == claude::ARG) {
        claude::hook();
        return;
    }
    if std::env::args_os().nth(1).is_some_and(|arg| arg == codex_link::HOOK_ARG) {
        if codex_link::hook().is_err() { std::process::exit(1); }
        return;
    }
    diagnostics::initialize();
    let result = tauri::Builder::default().register_uri_scheme_protocol("island-page",page_plugins::response).register_uri_scheme_protocol("island-phone",phone_package::desktop_response).manage(Shape::default()).manage(WindowHeight::default()).manage(note_drop::TextDrop::default())
        .invoke_handler(tauri::generate_handler![network_traffic::traffic_snapshot, network_traffic::traffic_preferences, module_recovery::module_recovery, wechat_signals::wechat_signals, messages::message_preview_event, messages::message_snapshot, messages::message_open, mail::mail_manage, mail::mail_cleanup, mail::reader::mail_read, mail::reader::mail_open_link, mail::reader::mail_save_attachment, phone_transfer::phone_transfer, phone_transfer::phone_pick_files, phone_package::phone_update_inspect, phone_package::native_plugin_inspect, phone_package::phone_package_install, phone_package::phone_package_metadata, translation_plugin::translation_plugin, messages::message_request_qq, messages::message_clear_qq, idle_battery, shortcuts::shortcut_manage, diagnostics::diagnostic_manage, diagnostics::diagnostic_event, update_shape, work_area, backdrop::sample_backdrop, sync_visual_settings,
            open_project_link, open_collected_link, note_drop::plugin_text_drop, task_export::task_export_folder, task_export::task_export_write, task_export::task_export_reveal, pomodoro::pomodoro, bundled_plugins::bundled_status, bundled_plugins::bundled_restore, plugins::plugin_remove, plugins::plugins_list, plugins::plugin_inspect, plugins::plugin_install, plugins::plugin_change, plugins::plugin_copy_image,
            codex_usage::codex_usage, codex_link::codex_configure, codex_link::codex_snapshot, codex_link::codex_open_session, codex_link::codex_beep,
            workbuddy::workbuddy_snapshot, workbuddy::workbuddy_open_session, workbuddy::workbuddy_open_usage,
            claude::claude_configure, claude::claude_snapshot, claude::claude_usage, claude::claude_open_session,
            library::library_preferences, library::library_set_preferences, library::library_clips, library::library_thumb,
            library::library_clip_action, library::library_shelf, library::library_shelf_count, library::library_shelf_preview, library::library_shelf_icon, library::library_add_paths, library::library_shelf_action,
            media::media_state, media::media_cover, media::media_control,
            desktop_settings::startup_enabled, desktop_settings::set_startup, desktop_settings::foreground_fullscreen])
        .on_window_event(|window, event| {
            if window.label() == "settings" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    let _ = window.emit("island-settings-visibility", false);
                }
            }
        })
        .setup(|app| {
            let initialize = || -> Result<(), Box<dyn std::error::Error>> {
            let local = app.path().app_local_data_dir()?;
            let installed = data_dir::installed_root();
            let roaming=app.path().app_data_dir()?;
            if let Some(root) = &installed {
                data_dir::prepare(root, &local, &roaming)
                    .map_err(|error| format!("无法初始化安装目录的数据文件夹。请退出旧版，并确认安装目录可写。{error}"))?;
            }
            let data = installed.as_ref().unwrap_or(&local);
            app.manage(module_recovery::ModuleRecovery::new(data.clone(),installed.is_some()));
            module_recovery::initialize(app.handle())?;
            network_traffic::initialize(app.handle(), data);
            for config in &app.config().app.windows {
                let builder = tauri::WebviewWindowBuilder::from_config(app, config)?;
                let builder = if config.label == "settings" {
                    builder.icon(tauri::image::Image::new(include_bytes!("../icons/tray.rgba"), 32, 32))?
                } else { builder };
                if let Some(root) = &installed {
                    builder.data_directory(root.join("WebView2")).build()?;
                } else {
                    builder.build()?;
                }
            }
            let window = app.get_webview_window("main").ok_or("missing window")?;
            page_plugins::guard(&window);
            let _ = reaffirm_topmost(&window);
            app.manage(shortcuts::Shortcuts::start(app.handle().clone(), data.join("shortcuts.json")));
            note_drop::install(&window);
            let shape = app.state::<Shape>().0.clone();
            let tray_window = window.clone();
            let show = tauri::menu::MenuItem::with_id(app, "show", "显示小岛", true, None::<&str>)?;
            let quit = tauri::menu::MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let settings = tauri::menu::MenuItem::with_id(app, "settings", "小岛设置", true, None::<&str>)?;
            let menu = tauri::menu::Menu::with_items(app, &[&show, &settings, &quit])?;
            tauri::tray::TrayIconBuilder::new()
                .tooltip("Afloat Island")
                .icon(tauri::image::Image::new(include_bytes!("../icons/tray.rgba"), 32, 32))
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "quit" => { phone_transfer::stop(); app.exit(0); },
                    "settings" => {
                        if let Err(error) = open_visual_settings(app) {
                            eprintln!("Unable to open visual settings: {error}");
                        }
                    }
                    "show" => {
                        let height = app.state::<WindowHeight>().0.lock().map(|value| *value).unwrap_or(650);
                        let _ = place_window(tray_window.clone(), height.max(650));
                    }
                    _ => {}
                }).build(app)?;
            std::thread::spawn(move || {
                let mut last = None;
                let mut last_point = None;
                let mut last_foreground = 0usize;
                let mut last_frame = std::time::Instant::now();
                while let (Ok(position), Ok(scale)) = (window.inner_position(), window.scale_factor()) {
                    let now = std::time::Instant::now();
                    let foreground = unsafe { GetForegroundWindow() }.0 as usize;
                    if foreground != last_foreground || now.duration_since(last_frame) > Duration::from_millis(500) {
                        last_foreground = foreground;
                        if window.is_visible().unwrap_or(false) { let _ = reaffirm_topmost(&window); }
                    }
                    last_frame = now;
                    let mut point = POINT::default();
                    // Windows writes into the provided point.
                    if unsafe { GetCursorPos(&mut point) }.is_ok() {
                        let x = f64::from(point.x - position.x) / scale;
                        let y = f64::from(point.y - position.y) / scale;
                        if last_point != Some((x, y)) && window.emit("island-pointer", [x, y]).is_ok() {
                            last_point = Some((x, y));
                        }
                        let ignore = shape.lock().map(|r| !r.contains(x, y)).unwrap_or(true);
                        if last != Some(ignore) && window.set_ignore_cursor_events(ignore).is_ok() {
                            last = Some(ignore);
                        }
                    }
                    std::thread::sleep(Duration::from_millis(6));
                }
            });
            Ok(())
            };
            if let Err(error) = initialize() { startup_error(&error.to_string()); }
            Ok(())
        }).run(tauri::generate_context!());
    if let Err(error) = result { startup_error(&error.to_string()); }
}







