use crate::codex_link::write_atomic;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap},
    env, fs,
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};

pub const ARG: &str = "--afloat-claude-hook-v1";
const EVENTS: &[(&str, &str)] = &[
    ("UserPromptSubmit", "UserPromptSubmit"),
    ("PermissionRequest", "PermissionRequest"),
    ("PreToolUse", "PreToolUse"),
    ("PostToolUse", "PostToolUse"),
    ("PostToolUseFailure", "PostToolUse"),
    ("Stop", "Stop"),
    ("StopFailure", "Stop"),
    ("SessionEnd", "Interrupt"),
];
const HOUR: u64 = 3_600_000;

fn millis(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}
fn now() -> u64 {
    millis(SystemTime::now())
}
fn io_error(error: impl std::fmt::Display) -> String {
    error.to_string()
}
fn home() -> PathBuf {
    env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_default()
}
fn root() -> PathBuf {
    env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home().join(".claude"))
}
fn data() -> Result<PathBuf, String> {
    env::var_os("LOCALAPPDATA")
        .map(|p| PathBuf::from(p).join("IslandRebuild").join("claude-events"))
        .ok_or_else(|| "找不到 Windows 本地数据目录".into())
}
fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
fn json_file(path: &Path, limit: u64) -> Option<Value> {
    let file = fs::File::open(path).ok()?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > limit {
        return None;
    }
    serde_json::from_slice(strip_bom(&bytes)).ok()
}
fn strip_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)
}
fn read_config(path: &Path) -> Result<(Option<Vec<u8>>, Value), String> {
    match fs::read(path) {
        Ok(bytes) => {
            let value = serde_json::from_slice(strip_bom(&bytes))
                .map_err(|_| "Claude 设置 JSON 无法解析")?;
            Ok((Some(bytes), value))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok((None, json!({}))),
        Err(e) => Err(io_error(e)),
    }
}
fn managed(hook: &Value) -> bool {
    hook["statusMessage"] == "Afloat Island Claude Code" && hook["args"] == json!([ARG])
}
fn executable() -> Result<String, String> {
    env::current_exe()
        .map_err(io_error)?
        .into_os_string()
        .into_string()
        .map_err(|_| "小岛安装路径不是有效的 Unicode".into())
}
fn update_config(value: &mut Value, command: Option<&str>) -> Result<(), String> {
    let root = value.as_object_mut().ok_or("Claude 设置必须为对象")?;
    if command.is_none() && !root.contains_key("hooks") {
        return Ok(());
    }
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or("Claude hooks 必须为对象")?;
    for &(name, _) in EVENTS {
        if command.is_none() && !hooks.contains_key(name) {
            continue;
        }
        let groups = hooks
            .entry(name)
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .ok_or("Claude 钩子组必须为数组")?;
        groups.retain_mut(|group| {
            if let Some(entries) = group["hooks"].as_array_mut() {
                let before = entries.len();
                entries.retain(|hook| !managed(hook));
                return !entries.is_empty() || before == 0;
            }
            true
        });
        if let Some(command) = command {
            groups.push(
                json!({"hooks":[{"type":"command","command":command,"args":[ARG],
                "statusMessage":"Afloat Island Claude Code","timeout":5,"onFailure":"continue"}]}),
            );
        } else if groups.is_empty() {
            hooks.remove(name);
        }
    }
    if hooks.is_empty() {
        root.remove("hooks");
    }
    Ok(())
}
fn configured(value: &Value, command: &str) -> &'static str {
    let commands: Vec<_> = EVENTS
        .iter()
        .map(|(name, _)| {
            value["hooks"][*name]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|group| group["hooks"].as_array().into_iter().flatten())
                .filter(|hook| managed(hook))
                .collect::<Vec<_>>()
        })
        .collect();
    if commands.iter().all(Vec::is_empty) {
        "disconnected"
    } else if commands
        .iter()
        .flatten()
        .any(|hook| hook["command"].as_str().is_some_and(|path| path != command))
    {
        "stalePath"
    } else if commands
        .iter()
        .all(|entries| entries.len() == 1 && entries[0]["command"] == command)
    {
        "pending"
    } else {
        "repair"
    }
}

#[tauri::command]
pub fn claude_configure(window: tauri::WebviewWindow, enabled: bool, clear_cache: Option<bool>) -> Result<(), String> {
    if window.label() != "settings" {
        return Err("Unexpected window".into());
    }
    let dir = data()?;
    let _guard = crate::agent_cache::lock(&dir)?;
    configure_inner(enabled && clear_cache != Some(true))?;
    if clear_cache == Some(true) { crate::agent_cache::clear_locked(&dir)?; }
    Ok(())
}
fn configure_inner(enabled: bool) -> Result<(), String> {
    let path = root().join("settings.json");
    let (original, mut value) = read_config(&path)?;
    let before = value.clone();
    let command = enabled.then(executable).transpose()?;
    update_config(&mut value, command.as_deref())?;
    if before == value {
        return Ok(());
    }
    fs::create_dir_all(path.parent().ok_or("找不到 Claude 设置目录")?).map_err(io_error)?;
    let bytes = serde_json::to_vec_pretty(&value).map_err(io_error)?;
    write_atomic(&path, &bytes, || {
        let current = match fs::read(&path) {
            Ok(bytes) => Some(bytes),
            Err(e) if e.kind() == io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        if current != original {
            return Err(io::Error::other("Claude 设置已修改，请重试"));
        }
        Ok(())
    })
    .map_err(io_error)
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    session_id: String,
    kind: String,
    time: u64,
    project: String,
    #[serde(default, skip_serializing_if = "is_false")]
    failed: bool,
}
fn is_false(value: &bool) -> bool {
    !*value
}
fn label(text: &str) -> String {
    text.trim().chars().take(160).collect()
}

pub fn hook() {
    let Ok(dir) = data() else { return; };
    let Ok(_guard) = crate::agent_cache::lock(&dir) else { return; };
    let Ok((_, config)) = read_config(&root().join("settings.json")) else { return; };
    let Ok(command) = executable() else { return; };
    if !matches!(configured(&config,&command), "pending") { return; }
    if save_hook().is_err() {
        if let Ok(dir) = data() {
            let _ = fs::create_dir_all(&dir);
            let _ = write_atomic(&dir.join("error"), now().to_string().as_bytes(), || Ok(()));
        }
        eprintln!("Afloat Island: Claude hook event could not be saved");
    }
}
fn save_hook() -> Result<(), String> {
    let mut bytes = Vec::new();
    io::stdin()
        .take(1_048_577)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.len() > 1_048_576 {
        return Err("Claude hook input is too large".into());
    }
    let value: Value = serde_json::from_slice(&bytes).map_err(io_error)?;
    let input = value["hook_event_name"].as_str().unwrap_or_default();
    let Some((_, kind)) = EVENTS.iter().find(|(name, _)| *name == input) else {
        return Ok(());
    };
    let Some(id) = value["session_id"].as_str().filter(|id| valid_id(id)) else {
        return Ok(());
    };
    if input == "Stop" && value["stop_hook_active"] == true {
        return Ok(());
    }
    let project = value["cwd"]
        .as_str()
        .and_then(|cwd| Path::new(cwd).file_name())
        .and_then(|name| name.to_str())
        .map(label)
        .unwrap_or_default();
    let clock = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let event = Event {
        session_id: id.into(),
        kind: (*kind).into(),
        time: clock.as_millis() as u64,
        project,
        failed: input == "StopFailure",
    };
    let dir = data()?;
    fs::create_dir_all(&dir).map_err(io_error)?;
    write_atomic(
        &dir.join(format!(
            "{:020}-{}.json",
            clock.as_micros(),
            std::process::id()
        )),
        &serde_json::to_vec(&event).map_err(io_error)?,
        || Ok(()),
    )
    .map_err(io_error)
}

fn children(path: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(path)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
}
fn modified(path: &Path) -> Option<u64> {
    fs::metadata(path).ok()?.modified().ok().map(millis)
}
fn desktop_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(roaming) = env::var_os("APPDATA") {
        roots.push(PathBuf::from(roaming).join("Claude"));
    }
    if let Some(local) = env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        roots.extend(children(&local.join("Claude-Data")).take(24));
        roots.extend(
            children(&local.join("Packages"))
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with("Claude_"))
                })
                .take(24)
                .map(|p| p.join("LocalCache/Roaming/Claude")),
        );
    }
    roots
}
fn desktop_sessions(roots: &[PathBuf]) -> impl Iterator<Item = PathBuf> + '_ {
    roots
        .iter()
        .flat_map(|root| children(&root.join("claude-code-sessions")).take(32))
        .flat_map(|account| children(&account).take(32))
        .flat_map(|org| {
            children(&org).filter(|path| {
                path.file_stem()
                    .and_then(|name| name.to_str())
                    .is_some_and(valid_desktop_id)
                    && path.extension().is_some_and(|ext| ext == "json")
            })
        })
        .take(2048)
}
fn valid_desktop_id(id: &str) -> bool {
    id.strip_prefix("local_").is_some_and(|suffix| {
        (1..=64).contains(&suffix.len())
            && suffix
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    })
}
fn desktop_id(record: &Value) -> Option<&str> {
    if record["archived"] == true || record["isArchived"] == true {
        return None;
    }
    record["sessionId"]
        .as_str()
        .filter(|id| valid_desktop_id(id))
}
fn desktop_aliases(record: &Value) -> impl Iterator<Item = &str> {
    ["cliSessionId", "lastAssistantCliSessionId"]
        .into_iter()
        .filter_map(|key| record[key].as_str().filter(|id| valid_id(id)))
}

#[derive(Clone)]
struct History {
    event: Event,
    title: String,
    desktop_aliases: Vec<String>,
}
type HistoryCache = HashMap<PathBuf, (u64, Option<History>)>;
static HISTORY: OnceLock<Mutex<HistoryCache>> = OnceLock::new();
fn transcript(path: &Path, time: u64) -> Option<History> {
    let id = path.file_stem()?.to_str()?;
    if !valid_id(id) {
        return None;
    }
    let mut file = fs::File::open(path).ok()?;
    let offset = file.metadata().ok()?.len().saturating_sub(256 * 1024);
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut bytes = Vec::new();
    file.take(256 * 1024).read_to_end(&mut bytes).ok()?;
    let mut rows = bytes.split(|b| *b == b'\n');
    if offset > 0 {
        rows.next();
    }
    let mut project = String::new();
    let mut title = String::new();
    let mut status = "Unknown";
    for row in rows.filter_map(|row| serde_json::from_slice::<Value>(strip_bom(row)).ok()) {
        if let Some(cwd) = row["cwd"]
            .as_str()
            .and_then(|cwd| Path::new(cwd).file_name())
            .and_then(|n| n.to_str())
        {
            project = label(cwd);
        }
        if let Some(name) = row["customTitle"]
            .as_str()
            .or_else(|| row["aiTitle"].as_str())
        {
            let name = label(name);
            if !name.is_empty() {
                title = name;
            }
        }
        if row["type"] == "user"
            && row["isMeta"] != true
            && !row["message"]["content"]
                .as_array()
                .is_some_and(|items| items.iter().any(|part| part["type"] == "tool_result"))
        {
            status = "Unknown";
        }
        if row["type"] == "assistant"
            && ["end_turn", "stop_sequence"]
                .iter()
                .any(|reason| row["message"]["stop_reason"] == *reason)
        {
            status = "Stop";
        }
    }
    Some(History {
        event: Event {
            session_id: id.into(),
            kind: status.into(),
            time,
            project,
            failed: false,
        },
        title,
        desktop_aliases: Vec::new(),
    })
}
fn desktop_record(path: &Path, time: u64) -> Option<History> {
    let record = json_file(path, 1024 * 1024)?;
    desktop_id(&record)?;
    let desktop_aliases = desktop_aliases(&record)
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let id = desktop_aliases.first()?.clone();
    let title = record["title"].as_str().map(label).unwrap_or_default();
    let project = record["cwd"]
        .as_str()
        .and_then(|cwd| Path::new(cwd).file_name())
        .and_then(|n| n.to_str())
        .map(label)
        .unwrap_or_default();
    Some(History {
        event: Event {
            session_id: id,
            kind: "Unknown".into(),
            time,
            project,
            failed: false,
        },
        title,
        desktop_aliases,
    })
}
fn history(config_root: &Path, roots: &[PathBuf], start: u64) -> Result<Vec<History>, String> {
    let cli = children(&config_root.join("projects"))
        .take(512)
        .flat_map(|dir| children(&dir).filter(|p| p.extension().is_some_and(|e| e == "jsonl")))
        .take(8192);
    let mut files: Vec<_> = cli
        .map(|p| (false, p))
        .chain(desktop_sessions(roots).map(|p| (true, p)))
        .filter_map(|(desktop, path)| Some((modified(&path)?, desktop, path)))
        .filter(|(time, _, _)| *time >= start)
        .collect();
    files.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.2.cmp(&b.2)));
    files.truncate(128);
    let mut cache = HISTORY
        .get_or_init(Default::default)
        .lock()
        .map_err(io_error)?;
    let mut next = HashMap::new();
    let mut rows = Vec::new();
    for (time, desktop, path) in files {
        let record = match cache.remove(&path) {
            Some((cached_time, result)) if time == cached_time => result,
            _ => {
                if desktop {
                    desktop_record(&path, time)
                } else {
                    transcript(&path, time)
                }
            }
        };
        if let Some(record) = &record {
            rows.push(record.clone());
        }
        next.insert(path, (time, record));
    }
    *cache = next;
    Ok(rows)
}
fn stored_events(dir: &Path) -> io::Result<Vec<Event>> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, Event>>> = OnceLock::new();
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut files: Vec<_> = entries
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<io::Result<Vec<_>>>()?
        .into_iter()
        .filter(|path| {
            path.extension().is_some_and(|ext| ext == "json")
                && path
                    .file_stem()
                    .and_then(|n| n.to_str())
                    .and_then(|name| name.split_once('-'))
                    .is_some_and(|(time, pid)| {
                        time.len() == 20
                            && time.bytes().all(|b| b.is_ascii_digit())
                            && pid.parse::<u32>().is_ok()
                    })
        })
        .collect();
    files.sort_unstable();
    let excess = files.len().saturating_sub(800);
    for path in &files[..excess] {
        let _ = fs::remove_file(path);
    }
    let mut cache = CACHE
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| io::Error::other("Claude event cache unavailable"))?;
    let mut next = HashMap::new();
    let mut events = Vec::new();
    for file in &files[excess..] {
        let event = cache
            .remove(file)
            .or_else(|| serde_json::from_value::<Event>(json_file(file, 16384)?).ok());
        if let Some(event) = event.filter(|event| valid_id(&event.session_id)) {
            events.push(event.clone());
            next.insert(file.clone(), event);
        }
    }
    *cache = next;
    Ok(events)
}

#[derive(Serialize)]
pub struct Snapshot {
    connected: bool,
    connection: &'static str,
    events: Vec<Event>,
    titles: BTreeMap<String, String>,
    sources: BTreeMap<String, &'static str>,
    history: Vec<Event>,
    diagnostic: Option<&'static str>,
}
fn hook_state(
    settings: &Path,
    data_dir: Result<PathBuf, String>,
    command: Result<String, String>,
) -> (&'static str, Vec<Event>, Option<&'static str>) {
    let config = read_config(settings).map(|(_, config)| config);
    let mut connection = match (config, command) {
        (Ok(config), Ok(command))
            if config.is_object() && config.get("hooks").is_none_or(Value::is_object) =>
        {
            configured(&config, &command)
        }
        _ => "configError",
    };
    let events = data_dir
        .as_ref()
        .map_err(|_| ())
        .and_then(|dir| stored_events(dir).map_err(|_| ()));
    let unreadable_events = events.is_err();
    let events = events.unwrap_or_default();
    let config_time = modified(settings).unwrap_or(u64::MAX);
    if connection == "pending" && events.last().is_some_and(|event| event.time >= config_time) {
        connection = "ready";
    }
    let write_failed = data_dir
        .ok()
        .and_then(|dir| fs::read_to_string(dir.join("error")).ok())
        .and_then(|text| text.parse::<u64>().ok())
        .filter(|time| *time >= config_time && events.last().is_none_or(|event| *time > event.time))
        .is_some();
    let diagnostic = if connection == "configError" {
        Some("Claude 设置无法读取或解析。请先修正 settings.json，再测试连接。")
    } else if connection == "stalePath" {
        Some("Claude 钩子指向旧安装路径。请点「修复连接」。")
    } else if unreadable_events {
        connection = "eventError";
        Some("无法读取 Claude 钩子事件目录。请检查目录及访问权限。")
    } else if write_failed && matches!(connection, "pending" | "ready") {
        connection = "eventError";
        Some("Claude 钩子写入失败，请检查本地数据目录。")
    } else {
        None
    };
    (connection, events, diagnostic)
}

fn snapshot_from(
    config_root: &Path,
    desktop: &[PathBuf],
    data_dir: Result<PathBuf, String>,
    command: Result<String, String>,
    include_history: bool,
) -> Snapshot {
    let (connection, events, diagnostic) =
        hook_state(&config_root.join("settings.json"), data_dir, command);
    let mut result = Snapshot {
        connected: connection == "ready",
        connection,
        events,
        titles: BTreeMap::new(),
        sources: BTreeMap::new(),
        history: Vec::new(),
        diagnostic,
    };
    if !include_history {
        return result;
    }
    let rows = match history(config_root, desktop, now().saturating_sub(2 * HOUR)) {
        Ok(rows) => rows,
        Err(_) => {
            if result.diagnostic.is_none() {
                result.diagnostic = Some("暂时无法读取 Claude 本地会话。");
            }
            return result;
        }
    };
    let mut seen = std::collections::HashSet::new();
    for row in rows {
        let id = row.event.session_id.clone();
        if row.desktop_aliases.is_empty() {
            result.sources.entry(id.clone()).or_insert("cli");
        }
        for alias in row.desktop_aliases {
            result.sources.insert(alias.clone(), "desktop");
            if !row.title.is_empty() {
                result
                    .titles
                    .entry(alias)
                    .or_insert_with(|| row.title.clone());
            }
        }
        if !row.title.is_empty() {
            result.titles.entry(id.clone()).or_insert(row.title);
        }
        if seen.insert(id) {
            result.history.push(row.event);
        }
    }
    result
}
#[tauri::command]
pub async fn claude_snapshot(window: tauri::WebviewWindow) -> Result<Snapshot, String> {
    let history = match window.label() {
        "main" => true,
        "settings" => false,
        _ => return Err("Unexpected window".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let desktop = if history { desktop_roots() } else { Vec::new() };
        snapshot_from(&root(), &desktop, data(), executable(), history)
    })
    .await
    .map_err(io_error)
}

#[tauri::command]
pub async fn claude_open_session(
    window: tauri::WebviewWindow,
    session_id: String,
) -> Result<(), String> {
    if window.label() != "main" || !valid_id(&session_id) {
        return Err("无效的 Claude 会话".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let roots = desktop_roots();
        let mut matches = desktop_sessions(&roots)
            .filter_map(|path| {
                let record = json_file(&path, 1024 * 1024)?;
                if desktop_aliases(&record).any(|id| id == session_id) {
                    return desktop_id(&record).map(str::to_owned);
                }
                None
            })
            .collect::<Vec<_>>();
        matches.sort_unstable();
        matches.dedup();
        if matches.len() != 1 {
            return Err("无法确认对应的 Claude 桌面会话".into());
        }
        use windows::{
            core::{w, PCWSTR},
            Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        };
        let uri: Vec<u16> = format!("claude://code/continue?session={}", matches[0])
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let result = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                PCWSTR(uri.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if result.0 as isize <= 32 {
            return Err("Windows 无法打开 Claude 会话".into());
        }
        Ok(())
    })
    .await
    .map_err(io_error)?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Quota {
    used_percent: f64,
    resets_at: Option<u64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    updated_at: u64,
    source: &'static str,
    five_hour: Option<Quota>,
    seven_day: Option<Quota>,
}
fn quota(value: &Value, reset: Option<u64>, time: u64, clock: u64, length: u64) -> Option<Quota> {
    if clock.saturating_sub(time) > length
        || time > clock
        || reset.is_some_and(|reset| reset <= clock / 1000)
    {
        return None;
    }
    Some(Quota {
        used_percent: value.as_f64().filter(|x| x.is_finite())?.clamp(0.0, 100.0),
        resets_at: reset,
    })
}
fn desktop_usage(value: &Value, clock: u64) -> Option<Usage> {
    let sample = value["samples"]
        .as_array()?
        .iter()
        .filter_map(|row| Some((row["t"].as_u64()?, row)))
        .filter(|(time, _)| *time <= clock)
        .max_by_key(|(time, _)| *time)?;
    let (time, row) = sample;
    let figures = if row["u"].is_object() { &row["u"] } else { row };
    let five_hour = quota(&figures["fh"], None, time, clock, 5 * HOUR);
    let seven_day = quota(&figures["sd"], None, time, clock, 168 * HOUR);
    (five_hour.is_some() || seven_day.is_some()).then_some(Usage {
        updated_at: time,
        source: "Claude 桌面版缓存",
        five_hour,
        seven_day,
    })
}
fn timestamp(value: &Value) -> Option<u64> {
    let text = value.as_str()?;
    // Convert the timestamp and its UTC offset to Unix seconds.
    let (date, rest) = text.split_once('T')?;
    let (clock, zone) = rest.split_at(rest.find(['Z', '+', '-'])?);
    let mut date = date.split('-').map(str::parse::<u64>);
    let mut clock = clock.split('.').next()?.split(':').map(str::parse::<u64>);
    let [year, month, day] = [date.next()?.ok()?, date.next()?.ok()?, date.next()?.ok()?];
    let [hour, min, sec] = [
        clock.next()?.ok()?,
        clock.next()?.ok()?,
        clock.next()?.ok()?,
    ];
    if year < 1970
        || year > 9999
        || month == 0
        || month > 12
        || day == 0
        || day > 31
        || hour > 23
        || min > 59
        || sec > 59
    {
        return None;
    }
    let leap = |y: u64| y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let months = [
        31,
        28 + u64::from(leap(year)),
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if day > months[month as usize - 1] {
        return None;
    }
    let days = (1970..year).map(|y| 365 + u64::from(leap(y))).sum::<u64>()
        + months[..month as usize - 1].iter().sum::<u64>()
        + day
        - 1;
    let seconds = days * 86400 + hour * 3600 + min * 60 + sec;
    if zone == "Z" {
        return Some(seconds);
    }
    let (h, m) = zone.get(1..)?.split_once(':')?;
    let (h, m) = (h.parse::<u64>().ok()?, m.parse::<u64>().ok()?);
    if h > 23 || m > 59 {
        return None;
    }
    let offset = h * 3600 + m * 60;
    if zone.starts_with('+') {
        seconds.checked_sub(offset)
    } else {
        seconds.checked_add(offset)
    }
}
fn hud_path(raw: &str) -> Option<PathBuf> {
    let mut raw = raw.trim();
    let mut expanded = String::new();
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        expanded.push_str(&home().to_string_lossy());
        expanded.push(std::path::MAIN_SEPARATOR);
        raw = rest;
    }
    while let Some((prefix, variable)) = raw.split_once("${") {
        let (name, rest) = variable.split_once('}')?;
        expanded.push_str(prefix);
        expanded.push_str(&env::var(name).ok()?);
        raw = rest;
    }
    expanded.push_str(raw);
    let path = PathBuf::from(expanded);
    let text = path.to_str()?;
    // Do not read network shares or Windows device paths as local usage files.
    (path.is_absolute() && !text.starts_with(['\\', '/'])).then_some(path)
}
fn hud_usage(value: &Value, clock: u64) -> Option<Usage> {
    let time = timestamp(&value["updated_at"])? * 1000;
    let window = |key: &str, hours: u64| {
        quota(
            &value[key]["used_percentage"],
            timestamp(&value[key]["resets_at"]),
            time,
            clock,
            hours * HOUR,
        )
    };
    let five_hour = window("five_hour", 5);
    let seven_day = window("seven_day", 168);
    (five_hour.is_some() || seven_day.is_some()).then_some(Usage {
        updated_at: time,
        source: "Claude HUD 本地快照",
        five_hour,
        seven_day,
    })
}
fn usage() -> Option<Usage> {
    let clock = now();
    desktop_roots()
        .iter()
        .flat_map(|root| {
            [
                root.join("plan-usage-history.json"),
                root.join("appdata/plan-usage-history.json"),
            ]
        })
        .filter_map(|file| desktop_usage(&json_file(&file, 4 * 1024 * 1024)?, clock))
        .max_by_key(|usage| usage.updated_at)
        .or_else(|| {
            let hud = json_file(&root().join("plugins/claude-hud/config.json"), 131072)?;
            ["externalUsagePath", "externalUsageWritePath"]
                .into_iter()
                .find_map(|key| {
                    let path = hud_path(hud["display"][key].as_str()?)?;
                    hud_usage(&json_file(&path, 131072)?, clock)
                })
        })
}
#[tauri::command]
pub async fn claude_usage(window: tauri::WebviewWindow) -> Result<Option<Usage>, String> {
    if !matches!(window.label(), "main" | "settings") {
        return Err("Unexpected window".into());
    }
    tauri::async_runtime::spawn_blocking(usage)
        .await
        .map_err(io_error)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_other_hooks_and_repairs_only_our_entries() {
        let mut value = json!({"hooks":{"Stop":[{"hooks":[{"type":"command","command":"other"}]}]},"other":true});
        let original = value.clone();
        update_config(&mut value, Some("old")).unwrap();
        assert_eq!(configured(&value, "new"), "stalePath");
        update_config(&mut value, Some("new")).unwrap();
        assert_eq!(configured(&value, "new"), "pending");
        update_config(&mut value, None).unwrap();
        assert_eq!(value, original);
    }
    #[test]
    fn reads_only_valid_quota_windows_and_explicit_resets() {
        let usage = desktop_usage(
            &json!({"samples":[{"t":HOUR,"u":{"fh":65,"sd":80}}]}),
            7 * HOUR,
        )
        .unwrap();
        assert!(usage.five_hour.is_none());
        let long = usage.seven_day.unwrap();
        assert_eq!(long.used_percent, 80.0);
        assert_eq!(long.resets_at, None);
        assert!(desktop_usage(&json!({"samples":[{"t":HOUR,"fh":"bad"}]}), HOUR).is_none());
        assert_eq!(
            timestamp(&json!("2026-12-02T08:30:00.123+08:00")),
            timestamp(&json!("2026-12-02T00:30:00Z"))
        );
        let stamp = timestamp(&json!("2026-12-02T00:30:00Z")).unwrap();
        let hud = json!({"updated_at":"2026-12-02T00:30:00Z","five_hour":{"used_percentage":65,"resets_at":"2026-12-02T01:30:00Z"}});
        assert_eq!(
            hud_usage(&hud, stamp * 1000)
                .unwrap()
                .five_hour
                .unwrap()
                .used_percent,
            65.0
        );
        assert!(hud_usage(&hud, stamp * 1000 + HOUR).is_none());
    }
    #[test]
    fn transcript_can_supply_a_title_without_hook_events() {
        let id = "00112233-4455-6677-8899-aabbccddeeff";
        let parent = env::temp_dir().join(format!(
            "afloat-claude-test-{}-{}",
            std::process::id(),
            now()
        ));
        fs::create_dir_all(&parent).unwrap();
        let path = parent.join(format!("{id}.jsonl"));
        fs::write(&path,b"{\"type\":\"ai-title\",\"aiTitle\":\"Local title\"}\n{\"type\":\"assistant\",\"message\":{\"stop_reason\":\"end_turn\"}}\n").unwrap();
        let row = transcript(&path, 12).unwrap();
        fs::remove_file(&path).unwrap();
        fs::remove_dir(parent).unwrap();
        assert_eq!(row.title, "Local title");
        assert_eq!(row.event.kind, "Stop");
        assert_eq!(row.event.session_id, id);
    }

    #[test]
    fn desktop_links_accept_concrete_ids_and_both_cli_aliases() {
        let primary = "00112233-4455-6677-8899-aabbccddeeff";
        let resumed = "00112233-4455-6677-8899-aabbccddee00";
        let mut value = json!({"sessionId":"local_aBc89-f", "cliSessionId":primary,"lastAssistantCliSessionId":resumed});
        assert_eq!(desktop_id(&value), Some("local_aBc89-f"));
        assert_eq!(
            desktop_aliases(&value).collect::<Vec<_>>(),
            vec![primary, resumed]
        );
        value["isArchived"] = true.into();
        assert_eq!(desktop_id(&value), None);
        assert!(!valid_desktop_id("local_id&next=other"));
    }

    #[test]
    fn recent_history_survives_hook_configuration_and_event_directory_failures() {
        let parent = env::temp_dir().join(format!(
            "afloat-claude-health-{}-{}",
            std::process::id(),
            now()
        ));
        let projects = parent.join("projects/sample");
        let config = parent.join("settings.json");
        let events = parent.join("events");
        fs::create_dir_all(&projects).unwrap();
        fs::write(
            projects.join("00112233-4455-6677-8899-aabbccddeeff.jsonl"),
            b"{\"type\":\"ai-title\",\"aiTitle\":\"Still readable\"}\n",
        )
        .unwrap();
        let read = |expected: &str| {
            let state = snapshot_from(
                &parent,
                &[],
                Ok(events.clone()),
                Ok("current.exe".into()),
                true,
            );
            assert_eq!(state.connection, expected);
            assert_eq!(state.connected, expected == "ready");
            assert_eq!(state.history.len(), 1);
            assert_eq!(state.history[0].kind, "Unknown");
            assert_eq!(state.titles.values().next().unwrap(), "Still readable");
            assert_eq!(
                state.diagnostic.is_some(),
                matches!(expected, "configError" | "stalePath" | "eventError")
            );
        };
        read("disconnected");
        fs::write(&config, b"{broken").unwrap();
        read("configError");
        assert_eq!(fs::read(&config).unwrap(), b"{broken");
        let mut value = json!({});
        update_config(&mut value, Some("old.exe")).unwrap();
        fs::write(&config, serde_json::to_vec(&value).unwrap()).unwrap();
        read("stalePath");
        update_config(&mut value, Some("current.exe")).unwrap();
        fs::write(&config, serde_json::to_vec(&value).unwrap()).unwrap();
        read("pending");
        fs::write(&events, b"not a directory").unwrap();
        read("eventError");
        fs::remove_file(&events).unwrap();
        fs::create_dir(&events).unwrap();
        read("pending");
        let event = Event {
            session_id: "00112233-4455-6677-8899-aabbccddeeff".into(),
            kind: "UserPromptSubmit".into(),
            time: now().max(modified(&config).unwrap()),
            project: "sample".into(),
            failed: false,
        };
        fs::write(
            events.join("00000000000000000001-1.json"),
            serde_json::to_vec(&event).unwrap(),
        )
        .unwrap();
        read("ready");
        fs::remove_dir_all(parent).unwrap();
    }
}
