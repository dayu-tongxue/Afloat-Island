use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    env, fs,
    io::{BufRead, BufReader, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};
use windows::{
    core::{w, BOOL, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM},
        System::{
            Registry::{RegGetValueW, HKEY_CLASSES_ROOT, RRF_RT_REG_SZ},
            Threading::{
                OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION,
            },
        },
        UI::{
            Shell::ShellExecuteW,
            WindowsAndMessaging::{
                EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
                SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOWNORMAL,
            },
        },
    },
};

const RECENT: u64 = 7_200_000;
const START_GRACE: u64 = 30_000;
const STALE: u64 = 600_000;
const HEAD: u64 = 32 * 1024;
const TAIL: u64 = 256 * 1024;

fn now() -> u64 {
    millis(SystemTime::now())
}
fn millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn root() -> Option<PathBuf> {
    env::var_os("WORKBUDDY_CONFIG_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join(".workbuddy")))
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn brief(s: &str) -> String {
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(120)
        .collect()
}
fn folder(s: &str) -> Option<String> {
    Path::new(s).file_name().and_then(|p| p.to_str()).map(brief)
}

#[derive(Clone, Default)]
struct Parsed {
    id: Option<String>,
    title: Option<String>,
    first_prompt: Option<String>,
    project: Option<String>,
    pending: HashSet<String>,
    round: Option<String>,
    phase: Option<&'static str>,
    last_record: Option<String>,
}
impl Parsed {
    fn accept(&mut self, row: Value, position: u64, history_only: bool) {
        if self.id.is_none() {
            self.id = row["sessionId"]
                .as_str()
                .filter(|id| valid_id(id))
                .map(str::to_owned);
        }
        if let Some(project) = row["cwd"].as_str().and_then(folder) {
            self.project = Some(project);
        }
        if row["type"] == "ai-title" {
            if let Some(title) = row["aiTitle"].as_str().map(brief).filter(|s| !s.is_empty()) {
                self.title = Some(title);
            }
        }
        let user = row["type"] == "message" && row["role"] == "user";
        if user {
            let prompt = row["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|part| part["type"] == "input_text")
                .filter_map(|part| part["text"].as_str())
                .map(str::trim)
                .find(|s| {
                    !s.is_empty()
                        && ![
                            "<local-command",
                            "<command-name",
                            "<command-message",
                            "<command-args",
                        ]
                        .iter()
                        .any(|prefix| s.starts_with(prefix))
                });
            let Some(prompt) = prompt else {
                return;
            };
            if self.first_prompt.is_none() {
                self.first_prompt = Some(brief(prompt));
            }
            if !history_only {
                self.pending.clear();
                self.round = Some(format!(
                    "{}:{position}",
                    row["timestamp"].as_i64().unwrap_or_default()
                ));
                self.phase = Some("running");
            }
        } else if !history_only {
            match row["type"].as_str() {
                Some("function_call") => {
                    if let Some(id) = row["callId"].as_str() {
                        self.pending.insert(id.to_owned());
                    }
                    self.phase = Some("running");
                }
                Some("function_call_result") => {
                    if let Some(id) = row["callId"].as_str() {
                        self.pending.remove(id);
                    }
                    self.phase = Some("running");
                }
                Some("reasoning") => self.phase = Some("running"),
                Some("message") if row["role"] == "assistant" => {
                    self.phase = Some(if row["status"] == "completed" && self.pending.is_empty() {
                        if self.round.is_some() {
                            "completed"
                        } else {
                            "unknown"
                        }
                    } else {
                        "running"
                    });
                }
                _ => return,
            }
        }
        if !history_only {
            self.last_record = Some(position.to_string());
        }
    }
}
fn range(
    file: &mut fs::File,
    start: u64,
    length: u64,
    skip_first: bool,
    parsed: &mut Parsed,
    history_only: bool,
) -> std::io::Result<()> {
    file.seek(SeekFrom::Start(start))?;
    let mut reader = BufReader::new(file.take(length));
    let mut row = Vec::new();
    let mut position = start;
    if skip_first {
        position += reader.read_until(b'\n', &mut row)? as u64;
    }
    loop {
        row.clear();
        let n = reader.read_until(b'\n', &mut row)?;
        if n == 0 || row.last() != Some(&b'\n') {
            break;
        }
        if let Ok(value) = serde_json::from_slice(&row) {
            parsed.accept(value, position, history_only);
        }
        position += n as u64;
    }
    Ok(())
}
fn parse(path: &Path, len: u64) -> Option<Parsed> {
    let mut file = fs::File::open(path).ok()?;
    let mut parsed = Parsed::default();
    if len > HEAD + TAIL {
        range(&mut file, 0, HEAD, false, &mut parsed, true).ok()?;
        range(&mut file, len - TAIL, TAIL, true, &mut parsed, false).ok()?;
    } else {
        range(&mut file, 0, len, false, &mut parsed, false).ok()?;
    }
    Some(parsed)
}
fn process_image(pid: u32) -> Option<PathBuf> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut image = [0u16; 1024];
    let mut length = image.len() as u32;
    let result = unsafe {
        QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(image.as_mut_ptr()),
            &mut length,
        )
    };
    let _ = unsafe { CloseHandle(process) };
    result.ok()?;
    Some(PathBuf::from(String::from_utf16_lossy(
        &image[..length as usize],
    )))
}
fn is_workbuddy(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("WorkBuddy.exe"))
}
fn registry(root: &Path) -> Option<HashSet<String>> {
    let dir = fs::read_dir(root.join("sessions")).ok()?;
    let mut open = HashSet::new();
    let installation = handler().and_then(|exe| exe.parent().map(Path::to_owned));
    for entry in dir.take(2048) {
        let entry = entry.ok()?;
        if entry.path().extension().is_none_or(|ext| ext != "json") {
            continue;
        }
        let mut bytes = Vec::new();
        let file = match fs::File::open(entry.path()) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return None,
        };
        file.take(128 * 1024).read_to_end(&mut bytes).ok()?;
        let value: Value = serde_json::from_slice(&bytes).ok()?;
        if value["kind"] != "interactive" {
            continue;
        }
        if let (Some(id), Some(pid)) = (
            value["sessionId"].as_str(),
            value["pid"].as_u64().and_then(|p| u32::try_from(p).ok()),
        ) {
            if valid_id(id)
                && process_image(pid).as_ref().is_some_and(|image| {
                    is_workbuddy(image)
                        || installation
                            .as_ref()
                            .is_some_and(|dir| image.starts_with(dir))
                })
            {
                open.insert(id.to_owned());
            }
        }
    }
    Some(open)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Session {
    session_id: String,
    title: String,
    project: String,
    time: u64,
    phase: &'static str,
    round: Option<String>,
    record: Option<String>,
    fresh: bool,
    #[serde(skip)]
    log_phase: Option<&'static str>,
}
#[derive(Serialize)]
pub struct Snapshot {
    status: &'static str,
    sessions: Vec<Session>,
}
#[derive(Clone)]
struct CachedSession {
    stamp: (u64, u64),
    row: Session,
}
type Cache = HashMap<PathBuf, CachedSession>;
static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
fn snapshot(root: &Path, clock: u64) -> Snapshot {
    let Ok(mut cache) = CACHE.get_or_init(Default::default).lock() else {
        return Snapshot {
            status: "unreadable",
            sessions: Vec::new(),
        };
    };
    let unavailable = |status| Snapshot {
        status,
        sessions: cache
            .iter()
            .filter(|(path, _)| path.starts_with(root))
            .map(|(_, entry)| Session {
                fresh: false,
                ..entry.row.clone()
            })
            .collect(),
    };
    let projects = root.join("projects");
    let projects = match fs::read_dir(&projects) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return unavailable("missing"),
        Err(_) => return unavailable("unreadable"),
        Ok(entries) => entries,
    };
    let mut files = Vec::new();
    let mut unreadable = false;
    let mut expired = HashSet::new();
    for (index, project) in projects.enumerate() {
        if index >= 1024 {
            unreadable = true;
            break;
        }
        let Ok(project) = project else {
            unreadable = true;
            continue;
        };
        let Ok(kind) = project.file_type() else {
            unreadable = true;
            continue;
        };
        if !kind.is_dir() {
            continue;
        }
        let Ok(logs) = fs::read_dir(project.path()) else {
            unreadable = true;
            continue;
        };
        for (index, entry) in logs.enumerate() {
            if index >= 8192 {
                unreadable = true;
                break;
            }
            let Ok(entry) = entry else {
                unreadable = true;
                continue;
            };
            let path = entry.path();
            if path.extension().is_none_or(|ext| ext != "jsonl") {
                continue;
            }
            let Some(metadata) = fs::metadata(&path).ok().filter(|m| m.is_file()) else {
                unreadable = true;
                continue;
            };
            let Some(time) = metadata.modified().ok().map(millis) else {
                unreadable = true;
                continue;
            };
            if clock.saturating_sub(time) <= RECENT {
                files.push((time, metadata.len(), path));
            } else {
                expired.insert(path);
            }
        }
    }
    files.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.2.cmp(&b.2)));
    let open = registry(root);
    let mut next = HashMap::new();
    let mut seen = HashSet::new();
    let mut sessions = Vec::new();
    for (time, length, path) in files.into_iter().take(128) {
        let stamp = (length, time);
        let prior = cache.get(&path);
        if let Some(entry) = prior.filter(|entry| entry.stamp == stamp) {
            let mut row = entry.row.clone();
            row.phase = visible_phase(
                row.log_phase,
                &row.session_id,
                open.as_ref(),
                clock.saturating_sub(time),
            );
            if seen.insert(row.session_id.clone()) {
                sessions.push(row.clone());
            }
            next.insert(path, CachedSession { stamp, row });
            continue;
        }
        let Some(mut parsed) = parse(&path, length) else {
            unreadable = true;
            continue;
        };
        if prior.is_some_and(|entry| length <= entry.stamp.0) {
            parsed.phase = None;
            parsed.round = None;
            parsed.last_record = None;
        }
        let id = parsed.id.clone().or_else(|| {
            path.file_stem()?
                .to_str()
                .filter(|id| valid_id(id))
                .map(str::to_owned)
        });
        let Some(session_id) = id else {
            continue;
        };
        let age = clock.saturating_sub(time);
        let phase = visible_phase(parsed.phase, &session_id, open.as_ref(), age);
        let project = parsed
            .project
            .or_else(|| {
                path.parent()
                    .and_then(|parent| folder(&parent.to_string_lossy()))
            })
            .unwrap_or_default();
        let title = parsed
            .title
            .or(parsed.first_prompt)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| project.clone());
        let row = Session {
            session_id,
            title,
            project,
            time,
            phase,
            round: parsed.round,
            record: parsed.last_record,
            fresh: true,
            log_phase: parsed.phase,
        };
        if seen.insert(row.session_id.clone()) {
            sessions.push(row.clone());
        }
        next.insert(path, CachedSession { stamp, row });
    }
    if unreadable {
        for (path, entry) in cache.iter() {
            if !path.starts_with(root) || expired.contains(path) || next.contains_key(path) {
                continue;
            }
            if seen.insert(entry.row.session_id.clone()) {
                sessions.push(Session {
                    fresh: false,
                    ..entry.row.clone()
                });
            }
            next.insert(path.clone(), entry.clone());
        }
    }
    cache.retain(|path, _| !path.starts_with(root));
    cache.extend(next);
    sessions.sort_by(|a, b| {
        b.time
            .cmp(&a.time)
            .then_with(|| a.session_id.cmp(&b.session_id))
    });
    let status = if unreadable {
        "partial"
    } else if sessions.is_empty() {
        "empty"
    } else {
        "ready"
    };
    Snapshot { status, sessions }
}

fn visible_phase(
    phase: Option<&'static str>,
    id: &str,
    open: Option<&HashSet<String>>,
    age: u64,
) -> &'static str {
    match (phase, open.map(|ids| ids.contains(id))) {
        (None | Some("unknown"), _) => "unknown",
        (_, Some(false)) if age > START_GRACE => "closed",
        (Some("running"), Some(true)) if age >= STALE => "stale",
        (Some("running"), _) if age >= STALE => "unknown",
        (Some(phase), _) => phase,
    }
}

#[tauri::command]
pub async fn workbuddy_snapshot(window: tauri::WebviewWindow) -> Result<Snapshot, String> {
    if !matches!(window.label(), "main" | "settings") {
        return Err("Unexpected window".into());
    }
    tauri::async_runtime::spawn_blocking(|| {
        root().map_or(
            Snapshot {
                status: "missing",
                sessions: vec![],
            },
            |root| snapshot(&root, now()),
        )
    })
    .await
    .map_err(|error| error.to_string())
}
fn handler() -> Option<PathBuf> {
    let mut value = [0u16; 2048];
    let mut len = (value.len() * 2) as u32;
    let result = unsafe {
        RegGetValueW(
            HKEY_CLASSES_ROOT,
            w!(r"workbuddy\shell\open\command"),
            PCWSTR::null(),
            RRF_RT_REG_SZ,
            None,
            Some(value.as_mut_ptr().cast()),
            Some(&mut len),
        )
    };
    result.ok().ok()?;
    let command = String::from_utf16_lossy(&value[..(len as usize / 2).saturating_sub(1)]);
    let (path, args) = if let Some(command) = command.trim().strip_prefix('"') {
        command.split_once('"')?
    } else {
        command.trim().split_once(char::is_whitespace)?
    };
    let path = PathBuf::from(path);
    (path.is_absolute()
        && is_workbuddy(&path)
        && path.is_file()
        && matches!(args.trim(), "%1" | "\"%1\""))
    .then_some(path)
}
fn shell_open(url: &str) -> bool {
    let address = HSTRING::from(url);
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &address,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    result.0 as isize > 32
}
fn focus() -> bool {
    unsafe extern "system" fn find(window: HWND, data: LPARAM) -> BOOL {
        if !unsafe { IsWindowVisible(window) }.as_bool() {
            return true.into();
        }
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(window, Some(&mut pid));
        }
        if process_image(pid).as_deref().is_some_and(is_workbuddy) {
            unsafe {
                *(data.0 as *mut HWND) = window;
            }
            return false.into();
        }
        true.into()
    }
    let mut window = HWND::default();
    let _ = unsafe { EnumWindows(Some(find), LPARAM((&mut window as *mut HWND) as isize)) };
    if window.0.is_null() {
        return false;
    }
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        SetForegroundWindow(window).as_bool()
    }
}
#[tauri::command]
pub async fn workbuddy_open_session(
    window: tauri::WebviewWindow,
    session_id: String,
) -> Result<&'static str, String> {
    if window.label() != "main" || !valid_id(&session_id) {
        return Err("无效的 WorkBuddy 会话".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !root().is_some_and(|path| {
            snapshot(&path, now())
                .sessions
                .iter()
                .any(|row| row.session_id == session_id)
        }) {
            return Err("找不到近期 WorkBuddy 会话".into());
        }
        if handler().is_some() && shell_open(&format!("workbuddy://chat/{session_id}")) {
            let _ = focus();
            return Ok("conversation");
        }
        if focus() {
            return Ok("window");
        }
        Err("无法打开 WorkBuddy 会话或主窗口".into())
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub fn workbuddy_open_usage(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "settings" {
        return Err("Unexpected window".into());
    }
    shell_open("https://www.workbuddy.cn/profile/plans-usage")
        .then_some(())
        .ok_or_else(|| "无法打开 WorkBuddy 官网用量页".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn tracks_tool_returns_and_terminal_reply() {
        let mut parsed = Parsed::default();
        let user = json!({"type":"message","role":"user","content":[{"type":"input_text","text":"hello"}]});
        parsed.accept(user, 1, false);
        parsed.accept(json!({"type":"function_call","callId":"one"}), 2, false);
        let reply = json!({"type":"message","role":"assistant","status":"completed"});
        parsed.accept(reply.clone(), 3, false);
        assert_eq!(parsed.phase, Some("running"));
        parsed.accept(
            json!({"type":"function_call_result","callId":"one"}),
            4,
            false,
        );
        assert_eq!(parsed.phase, Some("running"));
        parsed.accept(reply, 5, false);
        assert_eq!(parsed.phase, Some("completed"));
        assert_eq!(parsed.first_prompt.as_deref(), Some("hello"));
    }
    #[test]
    fn uncertain_tail_and_invalid_links_are_rejected() {
        let mut parsed = Parsed::default();
        parsed.accept(
            json!({"type":"message","role":"assistant","status":"completed"}),
            2,
            false,
        );
        assert_eq!(parsed.phase, Some("unknown"));
        assert!(!valid_id("real?next=elsewhere"));
    }

    #[test]
    fn partial_append_and_registry_grace_preserve_distinct_sessions() {
        use std::io::Write;
        let root = env::temp_dir().join(format!("afloat-wb-{}-{}", std::process::id(), now()));
        let projects = root.join("projects/project");
        fs::create_dir_all(&projects).unwrap();
        fs::create_dir(root.join("sessions")).unwrap();
        let a = projects.join("a.jsonl");
        let b = projects.join("b.jsonl");
        let prompt =
            r#"{"type":"message","role":"user","content":[{"type":"input_text","text":"test"}]}"#;
        let reply = r#"{"type":"message","role":"assistant","status":"completed"}"#;
        fs::write(&a, format!("{prompt}\n{reply}")).unwrap();
        fs::write(&b, format!("{prompt}\n")).unwrap();
        let initial = snapshot(&root, now());
        assert_eq!(initial.sessions.len(), 2);
        assert!(initial.sessions.iter().all(|s| s.phase == "running"));
        fs::OpenOptions::new()
            .append(true)
            .open(&a)
            .unwrap()
            .write_all(b"\n")
            .unwrap();
        let updated = snapshot(&root, now());
        assert_eq!(
            updated
                .sessions
                .iter()
                .find(|s| s.session_id == "a")
                .unwrap()
                .phase,
            "completed"
        );
        assert_eq!(
            updated
                .sessions
                .iter()
                .find(|s| s.session_id == "b")
                .unwrap()
                .phase,
            "running"
        );
        assert!(snapshot(&root, now() + START_GRACE + 1000)
            .sessions
            .iter()
            .all(|s| s.phase == "closed"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[ignore = "Reads installed WorkBuddy session metadata without changing it"]
    fn installed_workbuddy_records() {
        let root = root().expect("WorkBuddy root");
        let result = snapshot(&root, now());
        assert_ne!(result.status, "missing");
        assert_ne!(result.status, "unreadable");
        assert!(handler().is_some());
        println!("Recent WorkBuddy records: {}", result.sessions.len());
        assert!(!result.sessions.is_empty(), "No recent record to validate");
    }

    #[test]
    fn partial_scan_and_directory_loss_keep_last_good_rows() {
        let root = env::temp_dir().join(format!(
            "afloat-wb-partial-{}-{}",
            std::process::id(),
            now()
        ));
        let projects = root.join("projects");
        let project = projects.join("test");
        fs::create_dir_all(&project).unwrap();
        let a = project.join("a.jsonl");
        let b = project.join("b.jsonl");
        let prompt=b"{\"type\":\"message\",\"role\":\"user\",\"content\":[{\"type\":\"input_text\",\"text\":\"test\"}]}\n";
        fs::write(&a, prompt).unwrap();
        fs::write(&b, prompt).unwrap();
        assert_eq!(snapshot(&root, now()).sessions.len(), 2);
        fs::remove_file(&a).unwrap();
        fs::create_dir(&a).unwrap();
        let partial = snapshot(&root, now());
        assert_eq!(partial.status, "partial");
        assert!(
            !partial
                .sessions
                .iter()
                .find(|row| row.session_id == "a")
                .unwrap()
                .fresh
        );
        assert!(
            partial
                .sessions
                .iter()
                .find(|row| row.session_id == "b")
                .unwrap()
                .fresh
        );
        fs::rename(&projects, root.join("moved")).unwrap();
        let unavailable = snapshot(&root, now());
        assert_eq!(unavailable.status, "missing");
        assert_eq!(unavailable.sessions.len(), 2);
        assert!(unavailable.sessions.iter().all(|row| !row.fresh));
        fs::rename(root.join("moved"), &projects).unwrap();
        fs::remove_dir(&a).unwrap();
        fs::write(&a, b"").unwrap();
        let recovered = snapshot(&root, now());
        assert_eq!(recovered.status, "ready");
        let row = recovered
            .sessions
            .iter()
            .find(|row| row.session_id == "a")
            .unwrap();
        assert!(row.fresh);
        assert_eq!(row.phase, "unknown");
        assert!(snapshot(&root, now() + RECENT + 1000).sessions.is_empty());
        fs::remove_dir_all(root).unwrap();
    }
}
