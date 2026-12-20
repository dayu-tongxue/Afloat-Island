use serde::Serialize;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex,
};
use std::time::{Duration, Instant};
use tauri::Manager;
use windows::{
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM},
        System::{
            WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
        },
        UI::{
            WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible},
        },
    },
    UI::Notifications::{
        Management::{UserNotificationListener, UserNotificationListenerAccessStatus as Access},
        NotificationKinds,
    },
};

#[derive(Clone, Serialize)]
struct Item {
    id: String,
    time: i64,
}
#[derive(Clone, Serialize, Default)]
pub struct Snapshot {
    status: String,
    items: Vec<Item>,
    flash: u64,
    activated: u64,
    foreground: bool,
    retry_after_ms: u64,
}
impl Snapshot {
    fn status(status: &'static str) -> Self {
        Self {
            status: status.into(),
            items: Vec::new(),
            ..Default::default()
        }
    }
}
struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() };
    }
}

fn read_notification(
    notification: &windows::UI::Notifications::UserNotification,
    wechat: bool,
) -> windows::core::Result<Option<Item>> {
    let app_id = notification.AppInfo()?.AppUserModelId()?;
    if !notification_source(&app_id.to_string_lossy(), wechat) {
        return Ok(None);
    }
    let time = notification.CreationTime()?.UniversalTime;
    let id = format!("{}:{}", notification.Id()?, time);
    // A notification supplies its identity and timestamp only. Its content is never opened.
    Ok(Some(Item {
        id,
        time: time / 10_000 - 11_644_473_600_000,
    }))
}

// Exact Windows AppUserModelId allowlist. Unknown client identifiers fall back to
// shell attention signals. No display-name heuristics or client data access.
fn notification_source(app_id: &str, wechat: bool) -> bool {
    let accepted = if wechat { &["WeChat", "Weixin", "Tencent.WeChat", "Tencent.Weixin"][..] } else { &["QQ"][..] };
    accepted.iter().any(|name| app_id.eq_ignore_ascii_case(name))
}

fn wechat_notifications() -> windows::core::Result<Snapshot> {
    let listener = UserNotificationListener::Current()?;
    match listener.GetAccessStatus()? {
        Access::Allowed => {},
        Access::Denied => return Ok(Snapshot::status("denied")),
        _ => return Ok(Snapshot::status("permission")),
    }
    let mut items: Vec<_> = listener.GetNotificationsAsync(NotificationKinds::Toast)?.get()?
        .into_iter()
        .filter_map(|notification| read_notification(&notification, true).ok().flatten())
        .collect();
    items.sort_by_key(|item| item.time);
    if items.len() > 100 {
        items.drain(..items.len() - 100);
    }
    Ok(Snapshot { status: "connected".into(), items, ..Default::default() })
}

#[cfg(test)]
mod source_tests {
    use super::notification_source;
    #[test]
    fn notification_identity_is_exact() {
        assert!(notification_source("WeChat", true));
        assert!(notification_source("Weixin", true));
        assert!(!notification_source("QQ", true));
        assert!(!notification_source("untrusted.WeChat", true));
        assert!(notification_source("QQ", false));
    }

    #[test]
    fn notification_payload_contains_only_identity_and_time() {
        let item = super::Item { id: "7:100".into(), time: 123 };
        assert_eq!(serde_json::to_value(item).unwrap(), serde_json::json!({"id":"7:100","time":123}));
    }

    #[test]
    fn stopping_qq_clears_cached_and_pending_notifications() {
        use super::*;
        let mut monitor = QqMonitor { cache: Some((0, Instant::now(), Snapshot::status("connected"))), watch: None };
        QQ_PENDING.lock().unwrap().insert(7, true);
        let epoch = QQ_WATCH_EPOCH.load(Ordering::Relaxed);
        stop_qq(&mut monitor);
        assert!(monitor.cache.is_none());
        assert!(QQ_PENDING.lock().unwrap().is_empty());
        assert_ne!(QQ_WATCH_EPOCH.load(Ordering::Relaxed), epoch);
    }
}

struct QqMonitor {
    cache: Option<(u64, Instant, Snapshot)>,
    watch: Option<(UserNotificationListener, i64)>,
}
static QQ_MONITOR: Mutex<QqMonitor> = Mutex::new(QqMonitor { cache: None, watch: None });
static QQ_PENDING: Mutex<std::collections::BTreeMap<u32, bool>> =
    Mutex::new(std::collections::BTreeMap::new());
static QQ_CHANGE: AtomicU64 = AtomicU64::new(0);
static QQ_WATCH_EPOCH: AtomicU64 = AtomicU64::new(0);
static QQ_REQUEST_EPOCH: AtomicU64 = AtomicU64::new(0);

fn stop_qq(monitor: &mut QqMonitor) {
    QQ_WATCH_EPOCH.fetch_add(1, Ordering::Relaxed);
    if let Some((listener, token)) = monitor.watch.take() {
        let _ = listener.RemoveNotificationChanged(token);
    }
    QQ_PENDING.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
    monitor.cache = None;
}

#[tauri::command]
pub async fn message_clear_qq(window: tauri::WebviewWindow) -> Result<(), String> {
    if !matches!(window.label(), "main" | "settings") { return Err("无权清理通知缓存。".into()); }
    QQ_REQUEST_EPOCH.fetch_add(1, Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(|| {
        let _apartment = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok().then(|| Apartment);
        let mut monitor = QQ_MONITOR.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        stop_qq(&mut monitor);
    }).await.map_err(|e| e.to_string())
}

fn qq(request_epoch: u64) -> windows::core::Result<Snapshot> {
    let mut monitor = QQ_MONITOR.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if request_epoch != QQ_REQUEST_EPOCH.load(Ordering::Relaxed) {
        return Ok(Snapshot::status("off"));
    }
    let (listener, access) = match UserNotificationListener::Current()
        .and_then(|listener| listener.GetAccessStatus().map(|access| (listener, access))) {
        Ok(result) => result,
        Err(error) => { stop_qq(&mut monitor); return Err(error); }
    };
    match access {
        Access::Allowed => {}
        Access::Denied => {
            stop_qq(&mut monitor);
            return Ok(Snapshot::status("denied"));
        }
        _ => {
            stop_qq(&mut monitor);
            return Ok(Snapshot::status("permission"));
        }
    }
    if monitor.watch.is_none() {
        use windows::Foundation::TypedEventHandler;
        let watch_epoch = QQ_WATCH_EPOCH.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
        let handler = TypedEventHandler::<
            UserNotificationListener,
            windows::UI::Notifications::UserNotificationChangedEventArgs,
        >::new(move |_, args| {
            use windows::UI::Notifications::UserNotificationChangedKind;
            let mut pending = QQ_PENDING
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if QQ_WATCH_EPOCH.load(Ordering::Relaxed) != watch_epoch
                || QQ_REQUEST_EPOCH.load(Ordering::Relaxed) != request_epoch {
                return Ok(());
            }
            if pending.len() >= 512 {
                pending.clear();
                pending.insert(0, false);
            }
            if !pending.contains_key(&0) {
                if let Ok(args) = args.ok() {
                    match (args.UserNotificationId(), args.ChangeKind()) {
                        (Ok(id), Ok(kind)) => {
                            pending.insert(id, kind == UserNotificationChangedKind::Added);
                        }
                        _ => {
                            pending.insert(0, false);
                        }
                    }
                } else {
                    pending.insert(0, false);
                }
            }
            QQ_CHANGE.fetch_add(1, Ordering::Relaxed);
            Ok(())
        });
        if let Ok(token) = listener.NotificationChanged(&handler) {
            monitor.watch = Some((listener.clone(), token));
        }
    }
    let revision = QQ_CHANGE.load(Ordering::Relaxed);
    let interval = if monitor.watch.is_some() { 60 } else { 15 };
    if let Some((previous, time, result)) = monitor.cache.as_ref() {
        if *previous == revision && time.elapsed() < Duration::from_secs(interval) {
            return Ok(result.clone());
        }
    }
    let changes = {
        let mut pending = QQ_PENDING
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        std::mem::take(&mut *pending)
    };
    let incremental = monitor.cache.as_ref().filter(|(_, time, _)| {
        time.elapsed() < Duration::from_secs(interval)
            && !changes.is_empty()
            && !changes.contains_key(&0)
    });
    let (items, calibration) = if let Some((_, time, prior)) = incremental {
        let mut items = prior.items.clone();
        let mut retry = Vec::new();
        for (id, added) in changes {
            let prefix = format!("{id}:");
            items.retain(|item| !item.id.starts_with(&prefix));
            if added {
                match listener
                    .GetNotification(id)
                    .and_then(|notification| read_notification(&notification, false))
                {
                    Ok(Some(item)) => items.push(item),
                    Ok(None) => {}
                    Err(_) => retry.push(id),
                }
            }
        }
        let started = Instant::now();
        for delay in [250, 1000, 3000] {
            if retry.is_empty() {
                break;
            }
            std::thread::sleep(Duration::from_millis(delay).saturating_sub(started.elapsed()));
            if request_epoch != QQ_REQUEST_EPOCH.load(Ordering::Relaxed) {
                stop_qq(&mut monitor);
                return Ok(Snapshot::status("off"));
            }
            retry.retain(|id| {
                let changed = QQ_PENDING
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .contains_key(id);
                if changed {
                    return false;
                }
                match listener
                    .GetNotification(*id)
                    .and_then(|notification| read_notification(&notification, false))
                {
                    Ok(result) => {
                        items.extend(result);
                        false
                    }
                    Err(_) => true,
                }
            });
        }
        if retry.is_empty() {
            (items, *time)
        } else {
            (read_qq_notifications(&listener)?, Instant::now())
        }
    } else {
        (read_qq_notifications(&listener)?, Instant::now())
    };
    if request_epoch != QQ_REQUEST_EPOCH.load(Ordering::Relaxed) {
        stop_qq(&mut monitor);
        return Ok(Snapshot::status("off"));
    }
    let result = qq_snapshot(items);
    monitor.cache = Some((revision, calibration, result.clone()));
    Ok(result)
}

// Settings can check the channel without creating a background notification subscription.
fn qq_settings_snapshot() -> windows::core::Result<Snapshot> {
    let listener = UserNotificationListener::Current()?;
    match listener.GetAccessStatus()? {
        Access::Allowed => Ok(qq_snapshot(read_qq_notifications(&listener)?)),
        Access::Denied => Ok(Snapshot::status("denied")),
        _ => Ok(Snapshot::status("permission")),
    }
}

fn qq_snapshot(mut items: Vec<Item>) -> Snapshot {
    items.sort_by_key(|i| i.time);
    if items.len() > 100 {
        items.drain(..items.len() - 100);
    }
    use windows::{
        core::HSTRING,
        UI::Notifications::{NotificationSetting, ToastNotificationManager},
    };
    let channel_ready = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from("QQ"))
        .and_then(|notifier| notifier.Setting())
        .is_ok_and(|setting| setting == NotificationSetting::Enabled);
    Snapshot {
        status: if items.is_empty() && !channel_ready {
            "channel-not-ready"
        } else {
            "connected"
        }.into(),
        items,
        ..Default::default()
    }
}

fn read_qq_notifications(listener: &UserNotificationListener) -> windows::core::Result<Vec<Item>> {
    let list = listener
        .GetNotificationsAsync(NotificationKinds::Toast)?
        .get()?;
    Ok(list
        .into_iter()
        .filter_map(|notification| read_notification(&notification, false).ok().flatten())
        .collect())
}

#[tauri::command]
pub async fn message_snapshot(
    window: tauri::WebviewWindow,
    id: String,
    source: String,
) -> Result<Snapshot, String> {
    if !(window.label() == "main" || window.label() == "settings" && matches!(source.as_str(), "qq" | "wechat"))
        || !window
            .try_state::<crate::plugins::PluginStore>()
            .is_some_and(|store| store.messages_enabled(&id))
    {
        return Err("消息插件未启用".into());
    }
    let main_window = window.label() == "main";
    let request_epoch = QQ_REQUEST_EPOCH.load(Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || {
        if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
            let mut result = Snapshot::status("unavailable");
            if source == "wechat" { (result.flash, result.activated, result.foreground) = crate::wechat_signals::signals(); }
            return result;
        }
        let _apartment = Apartment;
        match source.as_str() {
            "qq" => (if main_window { qq(request_epoch) } else { qq_settings_snapshot() })
                .unwrap_or_else(|_| Snapshot::status("unavailable")),
            "wechat" => {
                let mut result = wechat_notifications().unwrap_or_else(|_| Snapshot::status("unavailable"));
                (result.flash, result.activated, result.foreground) = crate::wechat_signals::signals();
                result
            },

            _ => Snapshot::status("unavailable"),
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn message_open(
    window: tauri::WebviewWindow,
    id: String,
    source: String,
) -> Result<&'static str, String> {
    if window.label() != "main"
        || !window
            .try_state::<crate::plugins::PluginStore>()
            .is_some_and(|store| store.messages_enabled(&id))
    {
        return Err("消息插件未启用".into());
    }
    tauri::async_runtime::spawn_blocking(move || match source.as_str() {
        "wechat" => {
            open_message_window(true)
        }
        "qq" => open_message_window(false),
        _ => Err("未知消息来源".into()),
    })
    .await
    .map_err(|_| "无法打开消息来源".to_owned())?
}
fn open_message_window(wechat: bool) -> Result<&'static str, String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
    };
    let (hwnd, _) = find_message_window(wechat)
        .ok_or("请先从任务栏或托盘打开客户端。")?;
    unsafe {
        if IsIconic(hwnd).as_bool() || !IsWindowVisible(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        if SetForegroundWindow(hwnd).as_bool() {
            return Ok("window");
        }
    }
    Err("Windows 未能切换窗口，请从任务栏或托盘打开。".into())
}

fn find_message_window(wechat: bool) -> Option<(HWND, u32)> {
    use windows::{
        core::PWSTR,
        Win32::{
            Foundation::RECT,
            System::Threading::{
                OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION,
            },
            UI::WindowsAndMessaging::{GetWindowRect, IsIconic},
        },
    };
    struct Search {
        wechat: bool,
        best: Option<(HWND, u32, bool, i64)>,
    }
    unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> windows::core::BOOL {
        let state = unsafe { &mut *(data.0 as *mut Search) };
        let visible = unsafe { IsWindowVisible(hwnd).as_bool() };
        let iconic = unsafe { IsIconic(hwnd).as_bool() };
        if !visible && !state.wechat {
            return true.into();
        }
        let mut rect = RECT::default();
        if unsafe { GetWindowRect(hwnd, &mut rect) }.is_err() {
            return true.into();
        }
        let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
        if !iconic && (width < 300 || height < 280) {
            return true.into();
        }
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
        }
        let Ok(process) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) })
        else {
            return true.into();
        };
        let mut name = [0u16; 1024];
        let mut len = name.len() as u32;
        let path = unsafe {
            QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(name.as_mut_ptr()),
                &mut len,
            )
        };
        let _ = unsafe { CloseHandle(process) };
        if path.is_err() {
            return true.into();
        }
        let name = String::from_utf16_lossy(&name[..len as usize]);
        let expected = if state.wechat {
            &["wechat.exe", "weixin.exe"][..]
        } else {
            &["qq.exe"][..]
        };
        if !name
            .rsplit('\\')
            .next()
            .is_some_and(|name| expected.iter().any(|exe| name.eq_ignore_ascii_case(exe)))
        {
            return true.into();
        }
        let area = i64::from(width) * i64::from(height);
        if state
            .best
            .is_none_or(|(_, _, shown, size)| (visible, area) > (shown, size))
        {
            state.best = Some((hwnd, pid, visible, area));
        }
        true.into()
    }
    let mut search = Search { wechat, best: None };
    let _ = unsafe { EnumWindows(Some(visit), LPARAM((&mut search as *mut Search) as isize)) };
    search.best.map(|(hwnd, pid, _, _)| (hwnd, pid))
}

#[tauri::command]
pub async fn message_request_qq(
    window: tauri::WebviewWindow,
    id: String,
) -> Result<&'static str, String> {
    if window.label() != "settings"
        || !window
            .try_state::<crate::plugins::PluginStore>()
            .is_some_and(|store| store.messages_enabled(&id))
    {
        return Err("消息插件未启用".into());
    }
    let (send, receive) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let operation = UserNotificationListener::Current()
                .and_then(|listener| listener.RequestAccessAsync());
            let _ = send.send(operation);
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        // Resolve off the UI thread so Windows can display and process its consent dialog.
        let initialized = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok();
        let _apartment = initialized.then_some(()).map(|_| Apartment);
        let result = receive
            .recv_timeout(std::time::Duration::from_secs(5))
            .ok()
            .and_then(Result::ok)
            .and_then(|operation| operation.get().ok());
        match result {
            Some(Access::Allowed) => "allowed",
            Some(Access::Denied) => "denied",
            Some(_) => "permission",
            None => "unavailable",
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn message_preview_event(
    window: tauri::WebviewWindow,
    id: String,
    source: String,
    sequence: f64,
    accepted: Option<bool>,
) -> Result<(), String> {
    use tauri::Emitter;
    if !matches!(source.as_str(), "wechat" | "qq") || !sequence.is_finite() {
        return Err("无效预览请求".into());
    }
    let (target, event) = match (window.label(), accepted) {
        ("settings", None)
            if window
                .try_state::<crate::plugins::PluginStore>()
                .is_some_and(|s| s.messages_enabled(&id)) =>
        {
            ("main", "island-message-preview")
        }
        ("main", Some(_)) => ("settings", "island-message-preview-result"),
        _ => return Err("消息插件未启用或窗口无权预览".into()),
    };
    window
        .emit_to(
            target,
            event,
            serde_json::json!({"id":id,"source":source,"sequence":sequence,"accepted":accepted}),
        )
        .map_err(|e| e.to_string())
}
