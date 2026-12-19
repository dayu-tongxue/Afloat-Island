#[path = "wechat_summary.rs"]
pub(crate) mod summary_worker;
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex, OnceLock,
};
use std::time::{Duration, Instant};
use tauri::Manager;
use windows::{
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM},
        System::{
            Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
            Diagnostics::ToolHelp::*,
            WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
        },
        UI::{
            Accessibility::*,
            WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible},
        },
    },
    UI::Notifications::{
        KnownNotificationBindings,
        Management::{UserNotificationListener, UserNotificationListenerAccessStatus as Access},
        NotificationKinds,
    },
};

#[derive(Clone, Deserialize, Serialize)]
struct Item {
    id: String,
    title: String,
    body: String,
    time: i64,
    unread: u32,
    muted: bool,
    mentioned: bool,
    mentions_me: bool,
    selected: bool,
}
#[derive(Clone, Deserialize, Serialize, Default)]
pub struct Snapshot {
    status: String,
    items: Vec<Item>,
    flash: u64,
    activated: u64,
    foreground: bool,
    #[serde(default)]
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

fn read_qq(
    notification: &windows::UI::Notifications::UserNotification,
) -> windows::core::Result<Option<Item>> {
    if notification.AppInfo()?.AppUserModelId()? != "QQ" {
        return Ok(None);
    }
    let time = notification.CreationTime()?.UniversalTime;
    let id = format!("{}:{}", notification.Id()?, time);
    let mut parts = Vec::new();
    if let Ok(binding) = notification
        .Notification()?
        .Visual()?
        .GetBinding(&KnownNotificationBindings::ToastGeneric()?)
    {
        for element in binding.GetTextElements()? {
            if let Ok(text) = element.Text() {
                parts.push(text.to_string_lossy());
            }
        }
    }
    let title: String = parts
        .first()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.chars().take(120).collect())
        .unwrap_or_else(|| "QQ 有新消息".into());
    let body: String = parts
        .iter()
        .skip(1)
        .cloned()
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(500)
        .collect();
    let title = if body.trim().is_empty()
        && matches!(
            title.trim(),
            "QQ" | "新消息" | "你有新消息" | "您有新消息" | "New message"
        ) {
        "QQ 有新消息".into()
    } else {
        title
    };
    Ok(Some(Item {
        id,
        title,
        body,
        time: time / 10_000 - 11_644_473_600_000,
        unread: 0,
        muted: false,
        mentioned: false,
        mentions_me: false,
        selected: false,
    }))
}

fn qq() -> windows::core::Result<Snapshot> {
    type Watch = (UserNotificationListener, i64);
    static WATCH: OnceLock<Watch> = OnceLock::new();
    static PENDING: Mutex<std::collections::BTreeMap<u32, bool>> =
        Mutex::new(std::collections::BTreeMap::new());
    static CHANGE: AtomicU64 = AtomicU64::new(0);
    static CACHE: Mutex<Option<(u64, Instant, Snapshot)>> = Mutex::new(None);
    let listener = UserNotificationListener::Current()?;
    let mut cache = CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    match listener.GetAccessStatus()? {
        Access::Allowed => {}
        Access::Denied => {
            *cache = None;
            return Ok(Snapshot::status("denied"));
        }
        _ => {
            *cache = None;
            return Ok(Snapshot::status("permission"));
        }
    }
    if WATCH.get().is_none() {
        use windows::Foundation::TypedEventHandler;
        let handler = TypedEventHandler::<
            UserNotificationListener,
            windows::UI::Notifications::UserNotificationChangedEventArgs,
        >::new(|_, args| {
            use windows::UI::Notifications::UserNotificationChangedKind;
            let mut pending = PENDING
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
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
            CHANGE.fetch_add(1, Ordering::Relaxed);
            Ok(())
        });
        if let Ok(token) = listener.NotificationChanged(&handler) {
            if WATCH.set((listener.clone(), token)).is_err() {
                let _ = listener.RemoveNotificationChanged(token);
            }
        }
    }
    let revision = CHANGE.load(Ordering::Relaxed);
    let interval = if WATCH.get().is_some() { 60 } else { 15 };
    if let Some((previous, time, result)) = cache.as_ref() {
        if *previous == revision && time.elapsed() < Duration::from_secs(interval) {
            return Ok(result.clone());
        }
    }
    let changes = {
        let mut pending = PENDING
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        std::mem::take(&mut *pending)
    };
    let incremental = cache.as_ref().filter(|(_, time, _)| {
        time.elapsed() < Duration::from_secs(interval)
            && !changes.is_empty()
            && !changes.contains_key(&0)
    });
    let (mut items, calibration) = if let Some((_, time, prior)) = incremental {
        let mut items = prior.items.clone();
        let mut retry = Vec::new();
        for (id, added) in changes {
            let prefix = format!("{id}:");
            items.retain(|item| !item.id.starts_with(&prefix));
            if added {
                match listener
                    .GetNotification(id)
                    .and_then(|notification| read_qq(&notification))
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
            retry.retain(|id| {
                let changed = PENDING
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .contains_key(id);
                if changed {
                    return false;
                }
                match listener
                    .GetNotification(*id)
                    .and_then(|notification| read_qq(&notification))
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
    let result = Snapshot {
        status: if items.is_empty() && !channel_ready {
            "channel-not-ready"
        } else {
            "connected"
        }.into(),
        items,
        ..Default::default()
    };
    *cache = Some((revision, calibration, result.clone()));
    Ok(result)
}

fn read_qq_notifications(listener: &UserNotificationListener) -> windows::core::Result<Vec<Item>> {
    let list = listener
        .GetNotificationsAsync(NotificationKinds::Toast)?
        .get()?;
    Ok(list
        .into_iter()
        .filter_map(|notification| read_qq(&notification).ok().flatten())
        .collect())
}

// Source comparison: Fly Island 3.2.7 and 3.5.0, src-tauri/src/wechat_reminders/conversations.rs (unread_count).
// Copyright (C) 2026 flyl1u and contributors; GPL-3.0. Similar parsing, historical incorporation unverified.
fn unread(line: &str) -> Option<u32> {
    let number = if let Some(bracket) = line.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
        bracket.trim().strip_suffix('条')?
    } else {
        [
            "条未读消息",
            "条未读",
            "条新消息",
            " unread messages",
            " unread message",
            " unread",
            " new messages",
        ]
        .iter()
        .find_map(|suffix| line.strip_suffix(suffix))?
    };
    number.trim().trim_end_matches('+').parse().ok()
}

fn is_session_time(line: &str) -> bool {
    let tail = line.split_whitespace().last().unwrap_or("");
    let clock = tail.split_once(':').is_some_and(|(h, m)| {
        h.parse::<u8>().is_ok_and(|n| n < 24)
            && m.len() == 2
            && m.parse::<u8>().is_ok_and(|n| n < 60)
    });
    clock
        || matches!(line, "今天" | "昨天" | "前天" | "Today" | "Yesterday")
        || line.starts_with("星期")
        || line.starts_with("周") && line.chars().count() == 2
        || (line.bytes().any(|b| b.is_ascii_digit())
            && line
                .chars()
                .all(|c| c.is_ascii_digit() || matches!(c, '/' | '-' | '.' | '年' | '月' | '日')))
}

fn wechat(target: Option<(&str, u32)>) -> Snapshot {
    struct Search {
        pids: Vec<u32>,
        windows: Vec<HWND>,
    }
    unsafe extern "system" fn window(hwnd: HWND, data: LPARAM) -> windows::core::BOOL {
        let search = &mut *(data.0 as *mut Search);
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if search.pids.contains(&pid) && IsWindowVisible(hwnd).as_bool() {
            search.windows.push(hwnd);
        }
        windows::core::BOOL(1)
    }
    unsafe {
        let Ok(handle) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return Snapshot::status("unavailable");
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut search = Search {
            pids: Vec::new(),
            windows: Vec::new(),
        };
        let mut more = Process32FirstW(handle, &mut entry).is_ok();
        while more {
            let end = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
            if (name.eq_ignore_ascii_case("Weixin.exe") || name.eq_ignore_ascii_case("WeChat.exe"))
                && target.is_none_or(|(_, pid)| pid == entry.th32ProcessID)
            {
                search.pids.push(entry.th32ProcessID);
            }
            more = Process32NextW(handle, &mut entry).is_ok();
        }
        let _ = CloseHandle(handle);
        if search.pids.is_empty() {
            return Snapshot::status("not-running");
        }
        let _ = EnumWindows(Some(window), LPARAM((&mut search as *mut Search) as isize));
        let Ok(uia): windows::core::Result<IUIAutomation> =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
        else {
            return Snapshot::status("unavailable");
        };
        let Ok(condition) = uia.CreateTrueCondition() else {
            return Snapshot::status("unavailable");
        };
        let mut matches = Vec::new();
        for hwnd in search.windows {
            let Ok(rows) = uia
                .ElementFromHandle(hwnd)
                .and_then(|root| root.FindAll(TreeScope_Descendants, &condition))
            else {
                continue;
            };
            let mut items = Vec::new();
            for index in 0..rows.Length().unwrap_or(0).min(1500) {
                let Ok(row) = rows.GetElement(index) else {
                    continue;
                };
                let Ok(id) = row.CurrentAutomationId() else {
                    continue;
                };
                let id = id.to_string();
                if !id.starts_with("session_item_") {
                    continue;
                }
                if let Some((target, _)) = target {
                    if id == target {
                        matches.push(row);
                    }
                    continue;
                }
                let Ok(name) = row.CurrentName() else {
                    continue;
                };
                let name = name.to_string();
                let mut lines = name.lines().map(str::trim).filter(|s| !s.is_empty());
                let Some(title) = lines.next() else {
                    continue;
                };
                let details: Vec<_> = lines.collect();
                let count = details.iter().find_map(|line| unread(line)).unwrap_or(0);
                let muted = details.iter().any(|line| {
                    matches!(
                        *line,
                        "消息免打扰" | "免打扰" | "静音" | "Muted" | "Do Not Disturb"
                    )
                });
                let mentions_me = details.iter().any(|line| {
                    matches!(*line, "有人@我" | "@我" | "Mentioned you" | "@You")
                        || ["[有人@我]", "[@我]", "[Mentioned you]", "[@You]"]
                            .iter()
                            .any(|mark| line.starts_with(mark))
                });
                let mentioned = mentions_me
                    || details.iter().any(|line| {
                        matches!(*line, "@所有人" | "@All")
                            || line.starts_with("[@所有人]")
                            || line.starts_with("[@All]")
                    });
                let selected = row
                    .GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(
                        UIA_SelectionItemPatternId,
                    )
                    .ok()
                    .and_then(|pattern| pattern.CurrentIsSelected().ok())
                    .is_some_and(|selected| selected.as_bool());
                let body = details
                    .into_iter()
                    .find(|line| {
                        unread(line).is_none()
                            && !matches!(
                                *line,
                                "置顶"
                                    | "已置顶"
                                    | "置顶聊天"
                                    | "免打扰"
                                    | "消息免打扰"
                                    | "静音"
                                    | "有新消息"
                                    | "有人@我"
                                    | "@我"
                                    | "@所有人"
                                    | "Pinned"
                                    | "Muted"
                                    | "Do Not Disturb"
                                    | "New messages"
                            )
                            && !is_session_time(line)
                    })
                    .unwrap_or("")
                    .chars()
                    .take(500)
                    .collect();
                items.push(Item {
                    id,
                    title: title.chars().take(120).collect(),
                    body,
                    time: 0,
                    unread: count,
                    muted,
                    mentioned,
                    mentions_me,
                    selected,
                });
            }
            if !items.is_empty() {
                return Snapshot {
                    status: "connected".into(),
                    items,
                    ..Default::default()
                };
            }
        }
        if matches.len() == 1 {
            let row = &matches[0];
            if let Ok(pattern) = row.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(
                UIA_SelectionItemPatternId,
            ) {
                if pattern.Select().is_ok() {
                    return Snapshot::status("conversation");
                }
            }
        }
        Snapshot::status("unavailable")
    }
}

#[tauri::command]
pub async fn message_snapshot(
    window: tauri::WebviewWindow,
    id: String,
    source: String,
    preview: Option<bool>,
) -> Result<Snapshot, String> {
    if !(window.label() == "main" || window.label() == "settings" && source == "qq")
        || !window
            .try_state::<crate::plugins::PluginStore>()
            .is_some_and(|store| store.messages_enabled(&id))
    {
        return Err("消息插件未启用".into());
    }
    if source == "wechat" && preview == Some(false) {
        let (flash, activated, foreground) = crate::wechat_signals::signals();
        return Ok(Snapshot {
            flash,
            activated,
            foreground,
            ..Snapshot::status("preview-off")
        });
    }
    tauri::async_runtime::spawn_blocking(move || {
        if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
            return Snapshot::status("unavailable");
        }
        let _apartment = Apartment;
        match source.as_str() {
            "qq" => qq().unwrap_or_else(|_| Snapshot::status("unavailable")),
            "wechat" => {
                let mut result = summary_worker::read();
                (result.flash, result.activated, result.foreground) =
                    crate::wechat_signals::signals();
                result
            }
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
    conversation: Option<String>,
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
            let existing = find_message_window(true).ok_or("请从托盘打开并登录微信，再试一次。")?;
            use windows::{
                core::{w, PCWSTR},
                Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
            };
            let opened = unsafe {
                ShellExecuteW(
                    None,
                    w!("open"),
                    w!("weixin://"),
                    PCWSTR::null(),
                    PCWSTR::null(),
                    SW_SHOWNORMAL,
                )
            };
            if opened.0 as isize <= 32 {
                return Err("微信协议未就绪，请从系统托盘打开微信。".into());
            }
            if let Some(target) =
                conversation.filter(|text| text.len() <= 400 && text.starts_with("session_item_"))
            {
                let until = Instant::now() + Duration::from_secs(2);
                if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok() {
                    let _apartment = Apartment;
                    while Instant::now() < until {
                        if find_message_window(true).is_some_and(|(hwnd, pid)| {
                            pid == existing.1 && unsafe { IsWindowVisible(hwnd).as_bool() }
                        }) && wechat(Some((&target, existing.1))).status == "conversation"
                        {
                            return Ok("conversation");
                        }
                        std::thread::sleep(
                            Duration::from_millis(100)
                                .min(until.saturating_duration_since(Instant::now())),
                        );
                    }
                }
            }
            Ok("window")
        }
        "qq" => {
            use windows::Win32::UI::WindowsAndMessaging::{
                IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
            };
            let (hwnd, _) =
                find_message_window(false).ok_or("找不到当前 QQ 主窗口，请从托盘打开 QQ。")?;
            unsafe {
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
                if SetForegroundWindow(hwnd).as_bool() {
                    return Ok("window");
                }
            }
            Err("Windows 未能切换到 QQ，请从任务栏或托盘打开。".into())
        }
        _ => Err("未知消息来源".into()),
    })
    .await
    .map_err(|_| "无法打开消息来源".to_owned())?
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
