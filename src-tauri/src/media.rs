use serde::Serialize;
use std::sync::{mpsc, OnceLock};
use tauri::{ipc::Response, Emitter, Manager as _, WebviewWindow};
use windows::{
    Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    },
    Foundation::TypedEventHandler,
    Storage::Streams::DataReader,
    Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    source: String,
    title: String,
    artist: String,
    album: String,
    track_id: Option<String>,
    playing: bool,
    playback_known: bool,
    position: Option<f64>,
    duration: Option<f64>,
    can_seek: bool,
    can_toggle: bool,
    can_previous: bool,
    can_next: bool,
}


type Job = Box<dyn FnOnce(Option<&Manager>) + Send>;
static WORKER: OnceLock<mpsc::Sender<Job>> = OnceLock::new();

async fn worker<T: Send + 'static>(
    window: WebviewWindow,
    allow_settings: bool,
    operation: impl FnOnce(&Manager) -> windows::core::Result<T> + Send + 'static,
) -> Result<T, String> {
    if window.label() != "main" && !(allow_settings && window.label()=="settings") { return Err("Unexpected window".into()); }
    let (send, receive) = mpsc::channel();
    let job: Job = Box::new(move |manager| {
        let result = manager.ok_or_else(|| "Windows 媒体服务不可用".to_string())
            .and_then(|manager| operation(manager).map_err(|e| e.to_string()));
        let _ = send.send(result);
    });
    WORKER.get_or_init(|| {
        let app = window.app_handle().clone();
        let (send, receive) = mpsc::channel::<Job>();
        std::thread::spawn(move || {
            let initialized = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok();
            let mut manager = None;
            use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
            let dirty = Arc::new(AtomicBool::new(true));
            let mut subscriptions = Vec::new();
            for job in receive {
                if initialized && manager.is_none() {
                    manager = Manager::RequestAsync().and_then(|op| op.get()).ok();
                    if let Some(manager) = &manager {
                        let notify = app.clone();
                        let changed = dirty.clone();
                        let _ = manager.SessionsChanged(&TypedEventHandler::new(move |_, _| {
                            changed.store(true, Ordering::Release);
                            let _ = notify.emit("island-media-change", ());
                            Ok(())
                        }));
                        let notify = app.clone();
                        let _ = manager.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
                            let _ = notify.emit("island-media-change", ());
                            Ok(())
                        }));
                    }
                }
                if let Some(manager) = &manager {
                    if dirty.swap(false, Ordering::AcqRel) && !subscribe_sessions(manager, &app, &mut subscriptions) {
                        dirty.store(true, Ordering::Release);
                    }
                }
                job(manager.as_ref());
            }
            drop(subscriptions);
            drop(manager);
            if initialized { unsafe { RoUninitialize() }; }
        });
        send
    }).send(job).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv().map_err(|e| e.to_string())?)
        .await.map_err(|e| e.to_string())?
}


struct SessionSubscription {
    session: Session,
    properties: Option<i64>,
    playback: Option<i64>,
    timeline: Option<i64>,
}

impl Drop for SessionSubscription {
    fn drop(&mut self) {
        if let Some(token) = self.properties { let _ = self.session.RemoveMediaPropertiesChanged(token); }
        if let Some(token) = self.playback { let _ = self.session.RemovePlaybackInfoChanged(token); }
        if let Some(token) = self.timeline { let _ = self.session.RemoveTimelinePropertiesChanged(token); }
    }
}

fn subscribe_sessions(manager: &Manager, app: &tauri::AppHandle, subscriptions: &mut Vec<SessionSubscription>) -> bool {
    let Ok(sessions) = manager.GetSessions() else { return false; };
    subscriptions.clear();
    for session in sessions {
        let notify_properties = app.clone();
        let notify_playback = app.clone();
        let notify_timeline = app.clone();
        let properties = session.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
            let _ = notify_properties.emit("island-media-change", ());
            Ok(())
        })).ok();
        let playback = session.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
            let _ = notify_playback.emit("island-media-change", ());
            Ok(())
        })).ok();
        let timeline = session.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
            let _ = notify_timeline.emit("island-media-change", ());
            Ok(())
        })).ok();
        subscriptions.push(SessionSubscription { session, properties, playback, timeline });
    }
    true
}

fn find_session(manager: &Manager, source: &str) -> windows::core::Result<Option<Session>> {
    for session in manager.GetSessions()? {
        if session.SourceAppUserModelId()?.to_string() == source { return Ok(Some(session)); }
    }
    Ok(None)
}

fn provider(source: &str) -> Option<&'static str> {
    let source = source.to_ascii_lowercase();
    if source.contains("cloudmusic") || source.contains("netease") { Some("netease") }
    else if source.contains("qqmusic") { Some("qq") }
    else { None }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaReply { media: Option<MediaState>, status: &'static str, sessions: Vec<String> }

fn player_processes(preference: &str) -> Vec<(u32, &'static str)> {
    use windows::Win32::System::Diagnostics::ToolHelp::*;
    use windows::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return Vec::new() };
        if snapshot == INVALID_HANDLE_VALUE { return Vec::new(); }
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        let mut found = Vec::new();
        while more {
            let end = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            if let Some(p) = provider(&String::from_utf16_lossy(&entry.szExeFile[..end])) {
                if preference == "auto" || preference == p { found.push((entry.th32ProcessID, p)); }
            }
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
        found
    }
}


#[cfg(test)]
fn netease_track_window(processes: &[(u32, &'static str)]) -> Option<(windows::Win32::Foundation::HWND, String, String)> {
    track_window(processes, "netease")
}

fn track_window(processes: &[(u32, &'static str)], kind: &'static str) -> Option<(windows::Win32::Foundation::HWND, String, String)> {
    use windows::{core::BOOL, Win32::Foundation::{HWND, LPARAM}};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextW, GetWindowThreadProcessId};

    struct Search<'a> {
        processes: &'a [(u32, &'static str)],
        kind: &'static str,
        rank: u8,
        track: Option<(HWND, String, String)>,
    }

    unsafe extern "system" fn inspect(window: HWND, data: LPARAM) -> BOOL {
        let search = unsafe { &mut *(data.0 as *mut Search<'_>) };
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(window, Some(&mut pid)); }
        if !search.processes.contains(&(pid, search.kind)) { return BOOL(1); }
        let mut buffer = [0u16; 1024];
        let length = unsafe { GetWindowTextW(window, &mut buffer) };
        if length > 0 {
            let caption = String::from_utf16_lossy(&buffer[..length as usize]);
            if let Some((title, artist)) = parse_track_caption(&caption) {
                let visible = unsafe { windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(window) }.as_bool();
                let minimized = unsafe { windows::Win32::UI::WindowsAndMessaging::IsIconic(window) }.as_bool();
                let rank = if visible && !minimized { 2 } else if visible { 1 } else { 0 };
                if rank > search.rank || search.track.is_none() {
                    search.track = Some((window, title.to_owned(), artist.to_owned()));
                    search.rank = rank;
                }
                if rank == 2 { return BOOL(0); }
            }
        }
        BOOL(1)
    }

    let mut search = Search { processes, kind, rank: 0, track: None };
    // EnumWindows calls the callback synchronously while search is still alive.
    let _ = unsafe { EnumWindows(Some(inspect), LPARAM((&mut search as *mut Search<'_>) as isize)) };
    search.track
}

fn fallback_media(processes: &[(u32, &'static str)]) -> Option<MediaState> {
    let netease = fallback_for(processes, "netease");
    let qq = fallback_for(processes, "qq");
    if qq.as_ref().is_some_and(|media| media.playing) && !netease.as_ref().is_some_and(|media| media.playing) {
        qq
    } else { netease.or(qq) }
}

fn fallback_for(processes: &[(u32, &'static str)], kind: &'static str) -> Option<MediaState> {
    let (window, title, artist) = track_window(processes, kind)?;
    let controls = if kind == "qq" { qq_controls(window) } else { netease_controls(window) }.unwrap_or_default();
    Some(MediaState {
        source: format!("{kind}-window"), title, artist, album: String::new(), track_id: None,
        playing: controls.playing.unwrap_or(false), playback_known: controls.playing.is_some(),
        position: controls.position, duration: controls.duration,
        can_seek: false, can_toggle: kind != "qq" && controls.toggle.is_some(),
        can_previous: kind != "qq" && controls.previous.is_some(), can_next: kind != "qq" && controls.next.is_some(),
    })
}

use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern, IUIAutomationLegacyIAccessiblePattern, TreeScope_Children,
    TreeScope_Descendants, UIA_ButtonControlTypeId as BUTTON, UIA_InvokePatternId, UIA_LegacyIAccessiblePatternId, UIA_TextControlTypeId as TEXT,
};

struct AccessibleAction {
    invoke: Option<IUIAutomationInvokePattern>,
    legacy: Option<IUIAutomationLegacyIAccessiblePattern>,
}
impl AccessibleAction {
    unsafe fn from_element(element: &IUIAutomationElement) -> Option<Self> {
        let invoke = element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId).ok();
        let legacy = element.GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(UIA_LegacyIAccessiblePatternId).ok();
        (invoke.is_some() || legacy.is_some()).then_some(Self {invoke,legacy})
    }
    unsafe fn run(&self) -> windows::core::Result<()> {
        if let Some(invoke) = &self.invoke {
            if invoke.Invoke().is_ok() { return Ok(()); }
        }
        if let Some(legacy) = &self.legacy {
            if legacy.DoDefaultAction().is_ok() { return Ok(()); }
        }
        Err(windows::core::Error::from_hresult(windows::core::HRESULT(0x80004001u32 as i32)))
    }
}

#[derive(Default)]
struct NeteaseControls {
    playing: Option<bool>,
    position: Option<f64>,
    duration: Option<f64>,
    toggle: Option<AccessibleAction>,
    previous: Option<AccessibleAction>,
    next: Option<AccessibleAction>,
}

fn clock_seconds(label: &str) -> Option<f64> {
    let (minutes, seconds) = label.split_once(':')?;
    if minutes.is_empty() || minutes.len() > 3 || seconds.len() != 2 { return None; }
    let minutes = minutes.parse::<u32>().ok()?;
    let seconds = seconds.parse::<u32>().ok()?;
    (seconds < 60).then_some((minutes * 60 + seconds) as f64)
}

fn netease_controls(window: windows::Win32::Foundation::HWND) -> Option<NeteaseControls> {
    use windows::Win32::{System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER}, UI::WindowsAndMessaging::{IsIconic, IsWindowVisible}};
    unsafe {
        if IsIconic(window).as_bool() || !IsWindowVisible(window).as_bool() { return None; }
        let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
        let root = automation.ElementFromHandle(window).ok()?;
        let condition = automation.CreateTrueCondition().ok()?;
        let descendants = root.FindAll(TreeScope_Descendants, &condition).ok()?;
        let mut anchor = None;
        for index in 0..descendants.Length().ok()? {
            let Ok(element) = descendants.GetElement(index) else { continue; };
            if element.CurrentAutomationId().ok().is_some_and(|id| id.to_string() == "btn_pc_minibar_play")
                && element.CurrentControlType().ok() == Some(BUTTON) {
                if anchor.is_some() { return None; }
                anchor = Some(element);
            }
        }
        let anchor = anchor?;
        if anchor.CurrentIsOffscreen().ok()?.as_bool() { return None; }
        let playing = match anchor.CurrentName().ok()?.to_string().as_str() {
            "pause" => true, "play" => false, _ => return None,
        };
        let parent = automation.ControlViewWalker().ok()?.GetParentElement(&anchor).ok()?;
        let children = parent.FindAll(TreeScope_Children, &condition).ok()?;
        let mut controls = NeteaseControls { playing: Some(playing), ..Default::default() };
        if anchor.CurrentIsEnabled().ok()?.as_bool() {
            controls.toggle = AccessibleAction::from_element(&anchor);
        }
        let mut times = Vec::new();
        for index in 0..children.Length().ok()? {
            let Ok(element) = children.GetElement(index) else { continue; };
            let Ok(name) = element.CurrentName() else { continue; };
            let name = name.to_string();
            match element.CurrentControlType().ok() {
                Some(TEXT) => {
                    if let Some(time) = clock_seconds(&name) { times.push(time); }
                }
                Some(BUTTON) if element.CurrentIsEnabled().ok().is_some_and(|v| v.as_bool())
                    && element.CurrentIsOffscreen().ok().is_some_and(|v| !v.as_bool()) => {
                    let invoke = AccessibleAction::from_element(&element);
                    match name.as_str() {
                        "pre" => controls.previous = invoke,
                        "next" => controls.next = invoke,
                        _ => {}
                    }
                }
                _ => {}
            }
        }
        if let [position, duration] = times.as_slice() {
            if *duration > 0.0 && position <= duration {
                controls.position = Some(*position);
                controls.duration = Some(*duration);
            }
        }
        Some(controls)
    }
}

fn qq_controls(window: windows::Win32::Foundation::HWND) -> Option<NeteaseControls> {
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    unsafe {
        let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
        let root = automation.ElementFromHandle(window).ok()?;
        let condition = automation.CreateTrueCondition().ok()?;
        let descendants = root.FindAll(TreeScope_Descendants, &condition).ok()?;
        let mut toggles = Vec::new();
        let mut previous = Vec::new();
        let mut next = Vec::new();
        let mut times = Vec::new();
        for index in 0..descendants.Length().ok()? {
            let Ok(element) = descendants.GetElement(index) else { continue };
            if !element.CurrentIsOffscreen().ok().is_some_and(|value| !value.as_bool()) { continue; }
            let Ok(name) = element.CurrentName() else { continue };
            let name = name.to_string();
            let Ok(control_type) = element.CurrentControlType() else { continue };
            match control_type {
                BUTTON if element.CurrentIsEnabled().ok().is_some_and(|value| value.as_bool()) => {
                    let pattern = AccessibleAction::from_element(&element);
                    match name.as_str() {
                        "播放" | "暂停" => toggles.push((name == "暂停", pattern)),
                        "上一曲" => previous.push(pattern),
                        "下一曲" => next.push(pattern),
                        _ => {}
                    }
                }
                TEXT => { if let Some(time) = clock_seconds(name.trim()) { times.push(time); } }
                _ => {}
            }
        }
        // Ambiguous controls never become playback commands.
        let mut controls = NeteaseControls::default();
        if toggles.len() == 1 {
            let (playing, pattern) = toggles.pop()?;
            controls.playing = Some(playing);
            controls.toggle = pattern;
        }
        if previous.len() == 1 { controls.previous = previous.pop()?; }
        if next.len() == 1 { controls.next = next.pop()?; }
        if let [position, duration] = times.as_slice() {
            if *duration > 0.0 && position <= duration {
                controls.position = Some(*position);
                controls.duration = Some(*duration);
            }
        }
        Some(controls)
    }
}

fn parse_track_caption(caption: &str) -> Option<(&str, &str)> {
    let (title, artist) = caption.rsplit_once(" - ")?;
    let (title, artist) = (title.trim(), artist.trim());
    if title.is_empty() || artist.is_empty() || [title, artist].iter().any(|text| {
        matches!(*text, "网易云音乐" | "CloudMusic" | "NetEase Cloud Music" | "QQ音乐" | "QQ 音乐")
    }) { return None; }
    Some((title, artist))
}

#[tauri::command]
pub async fn media_state(window: WebviewWindow, preference: String, previous: Option<String>) -> Result<MediaReply, String> {
    if !matches!(preference.as_str(), "auto" | "netease" | "qq") && !preference.starts_with("session:") { return Err("Unknown player".into()); }
    worker(window, true, move |manager| {
        let current = manager.GetCurrentSession().ok().and_then(|s| s.SourceAppUserModelId().ok()).map(|s| s.to_string());
        let mut candidates = Vec::new();
        let mut sessions = Vec::new();
        for session in manager.GetSessions()? {
            let Ok(id) = session.SourceAppUserModelId() else { continue };
            let source = id.to_string();
            if !sessions.contains(&source) { sessions.push(source.clone()); }
            let p = provider(&source).unwrap_or("other");
            if preference != "auto" && preference != p && preference.strip_prefix("session:") != Some(source.as_str()) { continue; }
            let Ok(playback) = session.GetPlaybackInfo() else { continue };
            let Ok(status) = playback.PlaybackStatus() else { continue };
            if session.TryGetMediaPropertiesAsync().and_then(|op| op.get()).is_err() { continue; }
            let playing = status == Status::Playing;
            let score = selection_score(playing, previous.as_deref() == Some(source.as_str()), current.as_deref() == Some(source.as_str()), p);
            candidates.push((score, source, session));
        }
        candidates.sort_by(|a,b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        if preference == "auto" && !candidates.first().is_some_and(|candidate| candidate.0 >= 100) {
            if let Some(media) = fallback_media(&player_processes("auto")).filter(|media| media.playing) {
                return Ok(MediaReply {media:Some(media),status:"window_metadata",sessions});
            }
        }
        let Some((_, _, session)) = candidates.into_iter().next() else {
            let processes = player_processes(&preference);
            let media = if preference.starts_with("session:") { None }
                else if previous.as_deref() == Some("qq-window") { fallback_for(&processes, "qq").or_else(|| fallback_for(&processes, "netease")) }
                else { fallback_media(&processes) };
            let status = if media.is_some() { "window_metadata" }
                else if preference.starts_with("session:") { "source_offline" }
                else if processes.is_empty() && preference != "auto" { "not_running" } else { "no_session" };
            return Ok(MediaReply { media, status, sessions });
        };
        let props = session.TryGetMediaPropertiesAsync()?.get()?;
        let playback = session.GetPlaybackInfo()?;
        let controls = playback.Controls()?;
        let playback_status = playback.PlaybackStatus()?;
        let playing = playback_status == Status::Playing;
        let source = session.SourceAppUserModelId()?.to_string();
        let title = props.Title()?.to_string();
        let artist = props.Artist()?.to_string();
        let album = props.AlbumTitle()?.to_string();
        let key = track_key(&source,&title,&artist,&album);
        let now = media_now_ms();
        let rate = playback.PlaybackRate().ok().and_then(|value|value.Value().ok()).unwrap_or(1.0);
        let (position,duration,can_seek) = timeline_sample(&session).filter(|sample|sample.has_timeline(now)).map(|sample| {
            let (position,duration)=crate::media_timeline::observe(&key,sample,playing,rate,now);
            (Some(position as f64/1000.0), (duration>0).then_some(duration as f64/1000.0),
                controls.IsPlaybackPositionEnabled().unwrap_or(false))
        }).unwrap_or((None,None,false));
        Ok(MediaReply { status: "connected", sessions, media: Some(MediaState {
            source, title, artist, album,
            track_id: props.Genres().ok().and_then(|genres| genres.into_iter()
                .map(|genre| genre.to_string())
                .find(|value| value.strip_prefix("NCM-").or_else(|| value.strip_prefix("QQ-"))
                    .is_some_and(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric())))),
            playing, playback_known: matches!(playback_status, Status::Playing | Status::Paused), position, duration, can_seek,
            can_toggle: playback_command(&controls, playback_status).is_some(),
            can_previous: controls.IsPreviousEnabled().unwrap_or(false),
            can_next: controls.IsNextEnabled().unwrap_or(false),
        }) })
    }).await
}

#[tauri::command]
pub async fn media_cover(window: WebviewWindow, source: String, title: String, artist: String, album: String) -> Result<Response, String> {
    worker(window, false, move |manager| {
        let Some(session) = find_session(manager, &source)? else { return Ok(Vec::new()) };
        if session.SourceAppUserModelId()?.to_string() != source { return Ok(Vec::new()); }
        let props = session.TryGetMediaPropertiesAsync()?.get()?;
        if props.Title()?.to_string() != title || props.Artist()?.to_string() != artist || props.AlbumTitle()?.to_string() != album { return Ok(Vec::new()); }
        let Some(cover) = props.Thumbnail().ok() else { return Ok(Vec::new()) };
        let stream = cover.OpenReadAsync()?.get()?;
        let size = stream.Size()?;
        if size == 0 || size > 4_000_000 { return Ok(Vec::new()); }
        let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
        let length = reader.LoadAsync(size as u32)?.get()? as usize;
        let mut bytes = vec![0; length];
        reader.ReadBytes(&mut bytes)?;
        Ok(bytes)
    }).await.map(Response::new)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaAction { Toggle, Previous, Next, Seek }

#[derive(Debug, PartialEq, Eq)]
enum PlaybackCommand { Play, Pause, Toggle }

fn select_playback_command(status: Status, play: bool, pause: bool, toggle: bool) -> Option<PlaybackCommand> {
    match status {
        Status::Playing if pause => Some(PlaybackCommand::Pause),
        Status::Paused | Status::Stopped if play => Some(PlaybackCommand::Play),
        _ if toggle => Some(PlaybackCommand::Toggle),
        _ => None,
    }
}

fn playback_command(controls: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackControls, status: Status) -> Option<PlaybackCommand> {
    select_playback_command(status, controls.IsPlayEnabled().unwrap_or(false),
        controls.IsPauseEnabled().unwrap_or(false), controls.IsPlayPauseToggleEnabled().unwrap_or(false))
}

#[test]
fn playback_command_prefers_explicit_actions_and_handles_unknown_status() {
    assert_eq!(select_playback_command(Status::Playing, true, true, true), Some(PlaybackCommand::Pause));
    assert_eq!(select_playback_command(Status::Paused, true, true, true), Some(PlaybackCommand::Play));
    assert_eq!(select_playback_command(Status::Changing, true, true, true), Some(PlaybackCommand::Toggle));
    assert_eq!(select_playback_command(Status::Changing, true, true, false), None);
}

#[tauri::command]
pub async fn media_control(window: WebviewWindow, source: String, action: MediaAction, seconds: Option<f64>, expected_track: Option<String>) -> Result<bool, String> {
    worker(window, false, move |manager| {
        if source == "qq-window" { return Ok(false); }
        if source == "netease-window" {
            let kind = if source == "qq-window" { "qq" } else { "netease" };
            if manager.GetSessions()?.into_iter().any(|session| {
                session.SourceAppUserModelId().ok().is_some_and(|id| provider(&id.to_string()) == Some(kind))
            }) { return Ok(false); }
            let Some((window, _, _)) = track_window(&player_processes(kind), kind) else { return Ok(false); };
            let Some(controls) = (if kind == "qq" { qq_controls(window) } else { netease_controls(window) }) else { return Ok(false); };
            let target = match action {
                MediaAction::Toggle => controls.toggle,
                MediaAction::Previous => controls.previous,
                MediaAction::Next => controls.next,
                MediaAction::Seek => None,
            };
            return Ok(target.is_some_and(|button| unsafe { button.run() }.is_ok()));
        }
        let Some(session) = find_session(manager, &source)? else { return Ok(false) };
        if session.SourceAppUserModelId()?.to_string() != source { return Ok(false); }
        match action {
            MediaAction::Toggle => {
                let info = session.GetPlaybackInfo()?;
                match playback_command(&info.Controls()?, info.PlaybackStatus()?) {
                    Some(PlaybackCommand::Play) => session.TryPlayAsync()?.get(),
                    Some(PlaybackCommand::Pause) => session.TryPauseAsync()?.get(),
                    Some(PlaybackCommand::Toggle) => session.TryTogglePlayPauseAsync()?.get(),
                    None => Ok(false),
                }
            }
            MediaAction::Previous => session.TrySkipPreviousAsync()?.get(),
            MediaAction::Next => session.TrySkipNextAsync()?.get(),
            MediaAction::Seek => {
                seek_session(&session,&source,seconds,expected_track.as_deref())
            }
        }
    }).await
}


fn seek_session(session:&Session,source:&str,seconds:Option<f64>,expected_track:Option<&str>) -> windows::core::Result<bool> {
                let playback = session.GetPlaybackInfo()?;
                if !playback.Controls()?.IsPlaybackPositionEnabled()? { return Ok(false); }
                let props=session.TryGetMediaPropertiesAsync()?.get()?;
                let key=track_key(&source,&props.Title()?.to_string(),&props.Artist()?.to_string(),&props.AlbumTitle()?.to_string());
                if expected_track.is_some_and(|expected|expected!=key.as_str()) {return Ok(false);}
                let Some(seconds) = seconds.filter(|s| s.is_finite() && *s >= 0.0) else { return Ok(false) };
                let Some(sample)=timeline_sample(&session) else {return Ok(false)};
                let requested=(seconds*1000.0).round() as i64;
                let duration=sample.end_ms.saturating_sub(sample.start_ms);
                let elapsed=if duration>0 {requested.clamp(0,duration)} else {requested.max(0)};
                let ticks=sample.start_ms.saturating_add(elapsed).saturating_mul(10_000);
                let playing=playback.PlaybackStatus()?==Status::Playing;
                let rate=playback.PlaybackRate().ok().and_then(|value|value.Value().ok()).unwrap_or(1.0);
                crate::media_timeline::observe(&key,sample,playing,rate,media_now_ms());
                let accepted=session.TryChangePlaybackPositionAsync(ticks)?.get()?;
                if accepted {crate::media_timeline::seeked(&key,elapsed,media_now_ms());}
                Ok(accepted)
}

fn media_now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as i64
}
fn track_key(source:&str,title:&str,artist:&str,album:&str) -> String {
    serde_json::json!([source,title,artist,album]).to_string()
}
fn timeline_sample(session:&Session) -> Option<crate::media_timeline::TimelineSample> {
    let timeline=session.GetTimelineProperties().ok()?;
    Some(crate::media_timeline::TimelineSample {
        start_ms:timeline.StartTime().ok()?.Duration/10_000,
        end_ms:timeline.EndTime().ok()?.Duration/10_000,
        position_ms:timeline.Position().ok()?.Duration/10_000,
        updated_ms:timeline.LastUpdatedTime().ok().map(|time|(time.UniversalTime-116_444_736_000_000_000)/10_000),
    })
}

fn selection_score(playing: bool, previous: bool, current: bool, provider: &str) -> u32 {
    playing as u32 * 100 + previous as u32 * 20 + current as u32 * 10 + (provider == "netease") as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Reads actual Windows media seek capabilities"]
    fn live_seek_capabilities() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("WinRT");
        {
            let manager=Manager::RequestAsync().and_then(|operation|operation.get()).expect("manager");
            for session in manager.GetSessions().expect("sessions") {
                let source=session.SourceAppUserModelId().expect("source").to_string();
                let props=session.TryGetMediaPropertiesAsync().and_then(|operation|operation.get()).expect("metadata");
                let info=session.GetPlaybackInfo().expect("playback");
                println!("source={source}; title={:?}; status={:?}; seek={:?}; timeline={:?}",
                    props.Title(),info.PlaybackStatus(),info.Controls().and_then(|controls|controls.IsPlaybackPositionEnabled()),timeline_sample(&session));
            }
        }
        unsafe {RoUninitialize()};
    }
    #[test]
    #[ignore = "Seeks the live NetEase session and restores its previous position"]
    fn live_netease_seek() {
        unsafe {RoInitialize(RO_INIT_MULTITHREADED)}.expect("WinRT");
        {
            let manager=Manager::RequestAsync().and_then(|operation|operation.get()).expect("manager");
            let session=manager.GetSessions().expect("sessions").into_iter().find(|session|
                session.SourceAppUserModelId().ok().is_some_and(|source|provider(&source.to_string())==Some("netease"))).expect("NetEase session");
            let source=session.SourceAppUserModelId().expect("source").to_string();
            let props=session.TryGetMediaPropertiesAsync().and_then(|operation|operation.get()).expect("metadata");
            let key=track_key(&source,&props.Title().expect("title").to_string(),&props.Artist().expect("artist").to_string(),&props.AlbumTitle().expect("album").to_string());
            let before=timeline_sample(&session).expect("timeline");
            let original=(before.position_ms-before.start_ms).max(0) as f64/1000.0;
            let duration=(before.end_ms-before.start_ms).max(0) as f64/1000.0;
            let target=if original+15.0<duration {original+15.0} else {(original-15.0).max(0.0)};
            let accepted=seek_session(&session,&source,Some(target),Some(&key)).expect("seek request");
            std::thread::sleep(std::time::Duration::from_millis(750));
            println!("seek accepted={accepted}; requested={target}; before={before:?}; raw after={:?}",timeline_sample(&session));
            let restored=seek_session(&session,&source,Some(original),Some(&key)).expect("restore position");
            println!("restore accepted={restored}");
            assert!(accepted && restored);
        }
        unsafe {RoUninitialize()};
    }
    #[test]
    fn captions_reject_app_titles_and_keep_track_names() {
        assert_eq!(parse_track_caption("Song - Artist"), Some(("Song", "Artist")));
        assert_eq!(parse_track_caption("QQ音乐 - QQ音乐"), None);
        assert_eq!(clock_seconds("03:36"), Some(216.0));
        assert_eq!(clock_seconds("03:99"), None);
    }
    #[test]
    #[ignore = "Reads a running QQ Music window"]
    fn live_qq_diagnostic() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        {
            let (window, title, artist) = track_window(&player_processes("qq"), "qq").expect("QQ track window");
            println!("QQ window={:?}; visible={}; minimized={}", window,
                unsafe { windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(window) }.as_bool(),
                unsafe { windows::Win32::UI::WindowsAndMessaging::IsIconic(window) }.as_bool());
            let controls = qq_controls(window).expect("QQ accessible controls");
            println!("QQ: {title} — {artist}; playing={:?}; position={:?}/{:?}; toggle={}; previous={}; next={}",
                controls.playing, controls.position, controls.duration, controls.toggle.is_some(), controls.previous.is_some(), controls.next.is_some());
            assert!(controls.playing.is_some());
            assert!(controls.toggle.is_some());
        }
        unsafe { RoUninitialize() };
    }
    #[test]
    #[ignore = "Toggles QQ playback and restores the previous state"]
    fn live_qq_toggle() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        {
            let (window, _, _) = track_window(&player_processes("qq"), "qq").expect("QQ window");
            let before = qq_controls(window).expect("QQ controls");
            let playing = before.playing.expect("QQ play state");
            unsafe { before.toggle.expect("QQ toggle").run() }.expect("invoke QQ");
            std::thread::sleep(std::time::Duration::from_millis(600));
            let changed = qq_controls(window).expect("QQ controls after toggle");
            // Restore even when the first action was not reflected yet.
            if changed.playing == Some(!playing) {
                unsafe { changed.toggle.expect("restore QQ toggle").run() }.expect("restore QQ");
                std::thread::sleep(std::time::Duration::from_millis(600));
                assert_eq!(qq_controls(window).and_then(|c| c.playing), Some(playing));
            } else { panic!("QQ did not confirm the requested play state"); }
        }
        unsafe { RoUninitialize() };
    }
    #[test]
    fn recognizes_clients_without_taking_browser_sessions() {
        assert_eq!(provider("Netease.CloudMusic"), Some("netease"));
        assert_eq!(provider("QQMusic.exe"), Some("qq"));
        assert_eq!(provider("Chrome"), None);
    }
    #[test]
    fn playing_then_previous_then_current_then_netease() {
        assert!(selection_score(true,false,false,"other") > selection_score(false,true,true,"netease"));
        assert!(selection_score(true,true,false,"other") > selection_score(true,false,true,"qq"));
        assert!(selection_score(true,false,true,"other") > selection_score(true,false,false,"netease"));
        assert!(selection_score(true,false,false,"qq") > selection_score(false,true,true,"netease"));
        assert!(selection_score(true,true,false,"qq") > selection_score(true,false,true,"netease"));
        assert!(selection_score(true,false,true,"qq") > selection_score(true,false,false,"netease"));
        assert!(selection_score(true,false,false,"netease") > selection_score(true,false,false,"qq"));
    }
    #[test]
    #[ignore = "Exercises the NetEase plugin session and restores paused playback"]
    fn live_netease_session_controls() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        {
            let manager = Manager::RequestAsync().and_then(|op| op.get()).expect("manager");
            let session = manager.GetSessions().expect("sessions").into_iter()
                .find(|s| s.SourceAppUserModelId().ok().is_some_and(|id| provider(&id.to_string())==Some("netease"))).expect("NetEase session");
            let before = session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus()).expect("status");
            println!("NetEase initial status: {:?}",before);
            let accepted = session.TryPlayAsync().and_then(|op| op.get()).expect("play request");
            std::thread::sleep(std::time::Duration::from_millis(900));
            let after = session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus());
            println!("NetEase play accepted={accepted}; status={after:?}");
            if before != Status::Playing && accepted {
                println!("NetEase restore pause={:?}",session.TryPauseAsync().and_then(|op| op.get()));
            }
            assert!(accepted);
            assert_eq!(after.ok(),Some(Status::Playing));
        }
        unsafe { RoUninitialize() };
    }
    #[test]
    #[ignore = "Requires a live Windows music client"]
    fn live_session_diagnostic() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        let manager = Manager::RequestAsync().and_then(|op| op.get()).expect("media manager");
        for session in manager.GetSessions().expect("sessions") {
            println!("source={} status={:?}", session.SourceAppUserModelId().expect("source"),
                session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus()));
            if let Ok(properties) = session.TryGetMediaPropertiesAsync().and_then(|op| op.get()) {
                println!("track={:?}; artist={:?}", properties.Title(), properties.Artist());
            }
            if let Ok(timeline) = session.GetTimelineProperties() {
                println!("position={:?}; duration={:?}", timeline.Position(), timeline.EndTime());
            }
        }
        if let Some(track) = fallback_media(&player_processes("netease")) {
            println!("NetEase window: {} — {}; known={}, playing={}, progress={:?}/{:?}, toggle={}, previous={}, next={}", track.title, track.artist, track.playback_known, track.playing, track.position, track.duration, track.can_toggle, track.can_previous, track.can_next);
        }
        unsafe { RoUninitialize() };
    }
    #[test]
    #[ignore = "Exercises the live NetEase player and restores its play state"]
    fn live_netease_toggle() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        {
            let (window, _, _) = netease_track_window(&player_processes("netease")).expect("NetEase track window");
            let before = netease_controls(window).expect("playback controls");
            let playing = before.playing.expect("initial play state");
            unsafe { before.toggle.expect("toggle pattern").run() }.expect("toggle playback");
            let wait_for = |expected| {
                for _ in 0..20 {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    if let Some(controls) = netease_controls(window) {
                        if controls.playing == Some(expected) { return controls; }
                    }
                }
                panic!("play state did not become {expected}");
            };
            let changed = wait_for(!playing);
            unsafe { changed.toggle.expect("toggle pattern").run() }.expect("restore playback");
            wait_for(playing);
        }
        unsafe { RoUninitialize() };
    }

    #[test]
    #[ignore = "Exercises the live NetEase track controls"]
    fn live_netease_track_switch() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        {
            let processes = player_processes("netease");
            let (window, original, _) = netease_track_window(&processes).expect("track window");
            let wait_for = |expected: &str, same: bool| -> String {
                for _ in 0..30 {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    if let Some((_, title, _)) = netease_track_window(&processes) {
                        if (title == expected) == same { return title; }
                    }
                }
                panic!("track change not reflected in window title");
            };
            let next = netease_controls(window).and_then(|c| c.next).expect("next button");
            unsafe { next.run() }.expect("next track");
            let new_title = wait_for(&original, false);
            let previous = netease_controls(window).and_then(|c| c.previous).expect("previous button");
            unsafe { previous.run() }.expect("previous track");
            println!("NetEase next: {new_title}; previous: {}", wait_for(&original, true));
        }
        unsafe { RoUninitialize() };
    }

}
