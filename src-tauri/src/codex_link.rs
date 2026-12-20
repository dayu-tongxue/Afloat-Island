
use crate::codex_desktop::{self, Source};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const EVENTS: [&str; 6] = ["UserPromptSubmit", "Stop", "Interrupt", "PermissionRequest", "PostToolUse", "PreToolUse"];
const MARKER: &str = "Island Rebuild · Codex";
const PREFIX: &str = "powershell.exe -NoProfile -NonInteractive -EncodedCommand ";
pub const HOOK_ARG: &str = "--island-codex-hook-v1";

fn event_dir() -> Result<PathBuf, String> {
    let local = std::env::var_os("LOCALAPPDATA").ok_or("找不到 Windows 本地数据目录")?;
    Ok(PathBuf::from(local).join("IslandRebuild").join("codex-events"))
}

pub(crate) fn config_path() -> Result<PathBuf, String> {
    let folder = std::env::var_os("CODEX_HOME").map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(|path| PathBuf::from(path).join(".codex")))
        .ok_or("找不到 Codex 用户配置目录")?;
    Ok(folder.join("hooks.json"))
}

fn command() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let quoted = exe.to_str().ok_or("程序路径不是有效的 Unicode")?.replace('\'', "''");
    let script = format!(
        "$ErrorActionPreference='Stop'; \
         $start=[Diagnostics.ProcessStartInfo]::new('{quoted}','{HOOK_ARG}'); \
         $start.UseShellExecute=$false; $start.RedirectStandardInput=$true; \
         $child=[Diagnostics.Process]::Start($start); \
         $pipe=$child.StandardInput.BaseStream; \
         try {{ [Console]::OpenStandardInput().CopyTo($pipe) }} finally {{ $pipe.Close() }}; \
         $child.WaitForExit(); exit $child.ExitCode"
    );
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    Ok(format!("{PREFIX}{}", STANDARD.encode(bytes)))
}

fn ours(entry: &Value) -> bool {
    entry.get("statusMessage").and_then(Value::as_str) == Some(MARKER)
        && entry.get("command").and_then(Value::as_str).is_some_and(|cmd| cmd.starts_with(PREFIX))
}

fn configured(document: &Value) -> bool {
    EVENTS[..3].iter().all(|event| document["hooks"][event].as_array().is_some_and(|groups|
        groups.iter().any(|group| group["hooks"].as_array().is_some_and(|hooks| hooks.iter().any(ours)))))
}

fn read_config(path: &Path) -> Result<(Option<Vec<u8>>, Value), String> {
    match fs::read(path) {
        Ok(bytes) => {
            let source = bytes.strip_prefix(&[0xef,0xbb,0xbf]).unwrap_or(&bytes);
            let document: Value = serde_json::from_slice(source).map_err(|e| format!("现有 hooks.json 无法读取，配置未修改：{e}"))?;
            Ok((Some(bytes), document))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok((None, json!({"hooks":{}}))),
        Err(e) => Err(e.to_string()),
    }
}

fn edit(document: &mut Value, install: Option<&str>) -> Result<(), String> {
    let root = document.as_object_mut().ok_or("hooks.json 的根必须是对象")?;
    if !root.contains_key("hooks") && install.is_none() { return Ok(()); }
    let hooks = root.entry("hooks").or_insert_with(|| json!({})).as_object_mut().ok_or("hooks 必须是对象")?;
    for event in EVENTS {
        if !hooks.contains_key(event) && install.is_none() { continue; }
        let groups = hooks.entry(event).or_insert_with(|| json!([])).as_array_mut().ok_or("现有事件配置必须是列表")?;
        let original_count = groups.len();
        groups.retain_mut(|group| {
            if let Some(entries) = group.get_mut("hooks").and_then(Value::as_array_mut) {
                let before = entries.len();
                entries.retain(|entry| !ours(entry));
                before == entries.len() || !entries.is_empty()
            } else { true }
        });
        if let Some(cmd) = install {
            groups.push(json!({"hooks":[{"type":"command","command":cmd,"statusMessage":MARKER,"timeout":5}]}));
        }
        if groups.is_empty() && original_count != 0 { hooks.remove(event); }
    }
    Ok(())
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8], verify: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    let temporary = path.with_extension(format!("{}.{}.tmp", std::process::id(), clock()));
    let mut file = OpenOptions::new().write(true).create_new(true).open(&temporary)?;
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| verify()).and_then(|_| fs::rename(&temporary,path));
    if result.is_err() { let _ = fs::remove_file(temporary); }
    result
}

fn clock() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_micros()
}

#[tauri::command]
pub fn codex_configure(window: tauri::WebviewWindow, enabled: bool, clear_cache: Option<bool>) -> Result<(), String> {
    if window.label() != "settings" { return Err("Unexpected window".into()); }
    let dir = event_dir()?;
    let _guard = crate::agent_cache::lock(&dir)?;
    configure_inner(enabled && clear_cache != Some(true))?;
    if clear_cache == Some(true) { crate::agent_cache::clear_locked(&dir)?; }
    Ok(())
}

fn configure_inner(enabled: bool) -> Result<(), String> {
    let path = config_path()?;
    let (original, mut document) = read_config(&path)?;
    let command = enabled.then(command).transpose()?;
    let old = document.clone();
    edit(&mut document, command.as_deref())?;
    if document != old {
        fs::create_dir_all(path.parent().ok_or("找不到钩子配置文件夹")?).map_err(|e| e.to_string())?;
        let bytes = serde_json::to_vec_pretty(&document).map_err(|e| e.to_string())?;
        write_atomic(&path, &bytes, || {
            if fs::read(&path).ok() != original {
                return Err(io::Error::other("配置已被其他程序修改，请重试"));
            }
            Ok(())
        }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Deserialize)]
struct HookInput {
    session_id: String,
    turn_id: Option<String>,
    cwd: Option<String>,
    hook_event_name: String,
    prompt: Option<String>,
    tool_name: Option<String>,
    #[serde(alias = "call_id")]
    tool_use_id: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    session_id: String,
    turn_id: Option<String>,
    project: String,
    kind: String,
    time: u64,
    #[serde(default, skip_serializing)]
    writer: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    prompt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tool_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tool_use_id: Option<String>,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn activity_text(value: Option<String>, max: usize) -> Option<String> {
    let text: String = value?.split_whitespace().collect::<Vec<_>>().join(" ")
        .chars().filter(|c| !c.is_control()).take(max).collect();
    (!text.trim().is_empty()).then_some(text)
}

pub fn hook() -> Result<(), String> {
    let _guard = crate::agent_cache::lock(&event_dir()?)?;
    let path = config_path()?;
    let (_, config) = read_config(&path)?;
    if !configured(&config) { return Ok(()); }
    let mut bytes = Vec::new();
    io::stdin().take(1_048_576).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    let input: HookInput = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    if !EVENTS.contains(&input.hook_event_name.as_str()) || !valid_id(&input.session_id) { return Ok(()); }
    let project = input.cwd.as_deref().and_then(|cwd| Path::new(cwd).file_name())
        .map(|name| name.to_string_lossy().chars().take(100).collect()).unwrap_or_default();
    let time = clock();
    let event = Event {
        session_id:input.session_id,
        turn_id:input.turn_id.filter(|id| valid_id(id)),
        project,
        prompt: if input.hook_event_name == "UserPromptSubmit" { activity_text(input.prompt,160) } else { None },
        tool_name: if matches!(input.hook_event_name.as_str(),"PreToolUse" | "PostToolUse" | "PermissionRequest") { activity_text(input.tool_name,48) } else { None },
        tool_use_id: if matches!(input.hook_event_name.as_str(),"PreToolUse" | "PostToolUse" | "PermissionRequest") { input.tool_use_id.filter(|id| valid_id(id)) } else { None },
        kind:input.hook_event_name,
        time:(time / 1000) as u64,
        writer:Some(command_fingerprint(&command()?)),
    };
    let dir = event_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let waiting = dir.join(format!("waiting-{}.state", event.session_id));
    match event.kind.as_str() {
        "PermissionRequest" => {
            write_atomic(&waiting, event.turn_id.as_deref().unwrap_or("").as_bytes(), || Ok(())).map_err(|e| e.to_string())?;
        }
        "PostToolUse" => {
            if let Ok(turn) = fs::read_to_string(&waiting) {
                if (turn.is_empty() || event.turn_id.as_deref().is_none_or(|id| id == turn)) && fs::remove_file(&waiting).is_ok() {
                    // This completion also ends the approval wait.
                } else if event.tool_name.is_none() && event.tool_use_id.is_none() { return Ok(()); }
            } else if event.tool_name.is_none() && event.tool_use_id.is_none() { return Ok(()); }
        }
        "PreToolUse" => {}
        _ => { let _ = fs::remove_file(&waiting); }
    }
    let mut record = serde_json::to_value(&event).map_err(|e| e.to_string())?;
    record["writer"] = json!(event.writer);
    let data = serde_json::to_vec(&record).map_err(|e| e.to_string())?;
    write_atomic(&dir.join(format!("{time:020}-{}.json", std::process::id())), &data, || Ok(())).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Connection { Disconnected, Pending, Ready, Repair }

#[derive(Serialize)]
pub struct Snapshot {
    connected: bool,
    connection: Connection,
    foreground: bool,
    events: Vec<Event>,
    titles: std::collections::BTreeMap<String, String>,
    sources: std::collections::BTreeMap<String, Source>,
}

fn managed_commands<'a>(config: &'a Value, event: &str) -> impl Iterator<Item = &'a str> + use<'a> {
    config["hooks"][event].as_array().into_iter().flatten()
        .flat_map(|group| group["hooks"].as_array().into_iter().flatten())
        .filter(|entry| ours(entry))
        .filter_map(|entry| entry["command"].as_str())
}

fn command_fingerprint(command: &str) -> String {
    let mut hash = DefaultHasher::new();
    command.hash(&mut hash);
    format!("{:016x}", hash.finish())
}

fn connection(config: &Value, expected: &str, modified: u64, events: &[Event]) -> Connection {
    let writer = command_fingerprint(expected);
    if !EVENTS.iter().any(|event| managed_commands(config, event).next().is_some()) {
        Connection::Disconnected
    } else if !EVENTS.iter().all(|event| managed_commands(config, event).eq(std::iter::once(expected))) {
        Connection::Repair
    } else if events.iter().rev().any(|event| event.time >= modified && event.writer.as_deref() == Some(writer.as_str())) {
        Connection::Ready
    } else {
        Connection::Pending
    }
}

fn snapshot() -> Result<Snapshot, String> {
    let config_path = config_path()?;
    let (_, config) = read_config(&config_path)?;
    let connected = configured(&config);
    let mut paths = match fs::read_dir(event_dir()?) {
        Ok(dir) => dir.filter_map(Result::ok).map(|item| item.path())
            .filter(|path| {
                path.extension().is_some_and(|ext| ext == "json")
                    && path.file_stem().and_then(|name| name.to_str())
                        .and_then(|name| name.split_once('-'))
                        .is_some_and(|(stamp, pid)| stamp.len() == 20
                            && stamp.bytes().all(|c| c.is_ascii_digit())
                            && pid.parse::<u32>().is_ok())
            }).collect::<Vec<_>>(),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(e.to_string()),
    };
    paths.sort_unstable();
    let excess = paths.len().saturating_sub(800);
    // A bounded history also bounds polling and keeps private metadata local.
    for path in &paths[..excess] { let _ = fs::remove_file(path); }
    let events: Vec<Event> = paths[excess..].iter().filter_map(|path| {
        let event: Event = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
        (valid_id(&event.session_id) && EVENTS.contains(&event.kind.as_str())).then_some(event)
    }).collect();
    let titles = config_path.with_file_name("session_index.jsonl");
    let wanted: std::collections::HashSet<&str> = events.iter().map(|event| event.session_id.as_str()).collect();
    let mut names = std::collections::BTreeMap::new();
    if let Ok(index) = fs::File::open(titles) {
        use std::io::BufRead;
        #[derive(Deserialize)]
        struct Title { id: String, thread_name: String }
        for line in io::BufReader::new(index).lines().map_while(Result::ok) {
            if let Ok(row) = serde_json::from_str::<Title>(&line) {
                if wanted.contains(row.id.as_str()) {
                    names.insert(row.id, row.thread_name.trim().chars().take(160).collect());
                }
            }
        }
    }
    let modified = fs::metadata(&config_path).and_then(|meta| meta.modified()).ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok()).map_or(u64::MAX, |age| age.as_millis() as u64);
    let status = connection(&config, &command()?, modified, &events);
    let sources = codex_desktop::sources(config_path.parent().ok_or("找不到 Codex 配置目录")?, &wanted);
    Ok(Snapshot {connected, connection:status, foreground:codex_desktop::foreground(), events, titles:names, sources})
}

#[tauri::command]
pub async fn codex_snapshot(window: tauri::WebviewWindow) -> Result<Snapshot, String> {
    if !matches!(window.label(), "main" | "settings") { return Err("Unexpected window".into()); }
    tauri::async_runtime::spawn_blocking(snapshot).await.map_err(|e| e.to_string())?
}


#[tauri::command]
pub async fn codex_open_session(window: tauri::WebviewWindow, session_id: String) -> Result<(), String> {
    if window.label() != "main" || !valid_id(&session_id) { return Err("无效的会话请求".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let state = snapshot()?;
        if state.sources.get(&session_id) != Some(&Source::Desktop) {
            return Err("此记录未确认为 Codex 桌面会话".into());
        }
        use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
        let initialized = unsafe { CoInitializeEx(None,COINIT_APARTMENTTHREADED) }.is_ok();
        let result = codex_desktop::open(&window, &session_id);
        if initialized { unsafe { CoUninitialize() }; }
        result
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn codex_beep(window: tauri::WebviewWindow, waiting: bool) -> Result<(), String> {
    use windows::Win32::{System::Diagnostics::Debug::MessageBeep, UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_ICONWARNING}};
    if window.label() != "main" { return Err("Unexpected window".into()); }
    unsafe { MessageBeep(if waiting { MB_ICONWARNING } else { MB_ICONINFORMATION }) }.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_repair_and_remove_preserve_unrelated_rules() {
        let original = json!({"hooks":{
            "UserPromptSubmit":[{"matcher":"existing","hooks":[{"type":"command","command":"echo existing"}]}],
            "Stop":[],
            "SessionStart":[]
        }});
        let mut config = original.clone();
        let cmd = command().unwrap();
        edit(&mut config, Some(&cmd)).unwrap();
        assert!(configured(&config));
        assert_eq!(config["hooks"]["UserPromptSubmit"][0], original["hooks"]["UserPromptSubmit"][0]);
        edit(&mut config, Some(&cmd)).unwrap();
        assert_eq!(config["hooks"]["UserPromptSubmit"].as_array().unwrap().len(), 2);
        edit(&mut config, None).unwrap();
        assert!(!configured(&config));
        assert_eq!(config["hooks"]["UserPromptSubmit"], original["hooks"]["UserPromptSubmit"]);
        assert_eq!(config["hooks"]["SessionStart"], original["hooks"]["SessionStart"]);
    }

    #[test]
    fn current_hook_must_emit_after_configuration() {
        let mut config = json!({"hooks":{}});
        edit(&mut config, Some("powershell.exe -NoProfile -NonInteractive -EncodedCommand current")).unwrap();
        let cmd = "powershell.exe -NoProfile -NonInteractive -EncodedCommand current";
        let mut event = Event {
            session_id:"session-a".into(), turn_id:None, project:String::new(),
            kind:"Stop".into(), time:20, writer:None, prompt:None, tool_name:None, tool_use_id:None,
        };
        assert!(matches!(connection(&config, cmd, 10, std::slice::from_ref(&event)), Connection::Pending));
        event.writer = Some(command_fingerprint(cmd));
        assert!(matches!(connection(&config, cmd, 30, std::slice::from_ref(&event)), Connection::Pending));
        assert!(matches!(connection(&config, cmd, 10, std::slice::from_ref(&event)), Connection::Ready));
        assert!(matches!(connection(&config, "moved", 10, &[event]), Connection::Repair));
    }

    #[test]
    fn hook_commands_point_to_the_current_executable() {
        let payload = command().unwrap();
        let bytes = STANDARD.decode(payload.strip_prefix(PREFIX).unwrap()).unwrap();
        let words = bytes.chunks_exact(2).map(|part| u16::from_le_bytes([part[0],part[1]])).collect::<Vec<_>>();
        let body = String::from_utf16(&words).unwrap();
        assert!(body.contains(HOOK_ARG));
        assert!(body.contains("OpenStandardInput().CopyTo"));
        assert!(!valid_id("-x;test"));
    }
}
