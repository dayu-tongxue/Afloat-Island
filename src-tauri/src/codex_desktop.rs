use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{BufRead, BufReader, Read},
    path::Path,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
        Foundation::{CloseHandle, HWND},
        System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION},
        UI::{
            Shell::ShellExecuteW,
            WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, SW_SHOWNORMAL},
        },
    },
};

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source { Desktop, Cli, Unknown }
type OriginCache = HashMap<String, (Source, Instant)>;
static ORIGINS: OnceLock<Mutex<OriginCache>> = OnceLock::new();

fn read_header(path: &Path, id: &str) -> Option<Source> {
    let mut header = String::new();
    BufReader::new(File::open(path).ok()?.take(64 * 1024)).read_line(&mut header).ok()?;
    let value: Value = serde_json::from_str(&header).ok()?;
    let meta = &value["payload"];
    if value["type"] != "session_meta" || meta["id"].as_str() != Some(id) { return None; }
    Some(match meta["originator"].as_str() {
        Some("Codex Desktop") if !meta["source"].is_object() => Source::Desktop,
        Some("codex_cli_rs") if meta["source"].as_str() == Some("cli") => Source::Cli,
        _ => Source::Unknown,
    })
}

fn scan(directory: &Path, remaining: &mut HashSet<&str>, found: &mut BTreeMap<String, Source>, depth: u8) {
    if remaining.is_empty() { return; }
    let Ok(children) = fs::read_dir(directory) else { return; };
    let mut children = children.flatten().collect::<Vec<_>>();
    children.sort_unstable_by_key(|entry| std::cmp::Reverse(entry.file_name()));
    for entry in children {
        if remaining.is_empty() { break; }
        let Ok(kind) = entry.file_type() else { continue; };
        if kind.is_dir() && depth > 0 {
            scan(&entry.path(), remaining, found, depth - 1);
        } else if kind.is_file() {
            let name = entry.file_name();
            let Some(stem) = name.to_str().and_then(|name| name.strip_suffix(".jsonl")) else { continue; };
            let Some(id) = remaining.iter().copied().find(|id| stem.strip_suffix(*id).is_some_and(|prefix| prefix.ends_with('-'))) else { continue; };
            if let Some(source) = read_header(&entry.path(), id) {
                found.insert(id.to_owned(), source);
                remaining.remove(id);
            }
        }
    }
}

pub fn sources(home: &Path, ids: &HashSet<&str>) -> BTreeMap<String, Source> {
    let Ok(mut cache) = ORIGINS.get_or_init(|| Mutex::new(HashMap::new())).lock() else { return BTreeMap::new(); };
    cache.retain(|id, (source, checked)| ids.contains(id.as_str())
        && (*source != Source::Unknown || checked.elapsed() < Duration::from_secs(30)));
    let mut missing = ids.iter().copied().filter(|id| !cache.contains_key(*id)).collect();
    let mut found = BTreeMap::new();
    scan(&home.join("sessions"), &mut missing, &mut found, 3);
    scan(&home.join("archived_sessions"), &mut missing, &mut found, 0);
    for id in ids {
        cache.entry((*id).to_owned()).or_insert_with(|| (found.get(*id).copied().unwrap_or(Source::Unknown), Instant::now()));
    }
    cache.iter().map(|(id, (source, _))| (id.clone(), *source)).collect()
}

pub fn foreground() -> bool {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid));
        if pid == 0 { return false; }
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return false; };
        let mut buffer = [0u16; 1024];
        let mut len = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, windows::core::PWSTR(buffer.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        if result.is_err() { return false; }
        let path = String::from_utf16_lossy(&buffer[..len as usize]);
        let name = Path::new(&path).file_name().and_then(|item| item.to_str()).unwrap_or_default();
        name.eq_ignore_ascii_case("codex.exe") || name.eq_ignore_ascii_case("chatgpt.exe")
    }
}

pub fn open(window: &tauri::WebviewWindow, id: &str) -> Result<(), String> {
    let url = HSTRING::from(format!("codex://threads/{id}"));
    let owner = window.hwnd().map_err(|error| error.to_string())?;
    let result = unsafe { ShellExecuteW(Some(HWND(owner.0)), w!("open"), &url, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    if result.0 as isize > 32 { Ok(()) } else { Err("Windows 无法打开 Codex 会话链接".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn source_requires_matching_session_metadata() {
        let path = std::env::temp_dir().join(format!("island-codex-header-{}.jsonl", std::process::id()));
        fs::write(&path, b"{\"type\":\"session_meta\",\"payload\":{\"id\":\"desktop-a\",\"originator\":\"Codex Desktop\"}}\nnot a session header").unwrap();
        assert!(matches!(read_header(&path, "desktop-a"), Some(Source::Desktop)));
        assert!(read_header(&path, "desktop-b").is_none());
        fs::write(&path, b"{\"type\":\"session_meta\",\"payload\":{\"id\":\"cli-a\",\"originator\":\"codex_cli_rs\",\"source\":\"cli\"}}\n").unwrap();
        assert!(matches!(read_header(&path, "cli-a"), Some(Source::Cli)));
        fs::remove_file(path).unwrap();
    }
}

