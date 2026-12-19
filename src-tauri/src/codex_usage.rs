use serde::Serialize;
use serde_json::Value;
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::SystemTime,
};

const TAIL_BYTES: u64 = 256 * 1024;
const MAX_DAY_FOLDERS: usize = 14;
const MAX_FILES: usize = 16;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Window {
    used_percent: f64,
    resets_at: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    updated_at: String,
    five_hour: Option<Window>,
    seven_day: Option<Window>,
}

fn window(value: &Value) -> Option<Window> {
    Some(Window {
        used_percent: value["used_percent"].as_f64()?.clamp(0., 100.),
        resets_at: value["resets_at"].as_u64().filter(|seconds| *seconds > 0 && *seconds < 10_000_000_000),
    })
}

fn parse(line: &[u8]) -> Option<Usage> {
    if !line.windows(b"\"token_count\"".len()).any(|part| part == b"\"token_count\"") { return None; }
    let event: Value = serde_json::from_slice(line).ok()?;
    let payload = &event["payload"];
    if event["type"] != "event_msg" || payload["type"] != "token_count" { return None; }
    let limits = &payload["rate_limits"];
    if matches!(limits["limit_id"].as_str(), Some(id) if !id.eq_ignore_ascii_case("codex")) { return None; }
    let updated_at = event["timestamp"].as_str()?;
    // Codex writes UTC timestamps. Require that format to keep chronological comparison stable.
    if updated_at.len() < 20 || !updated_at.ends_with('Z') || !updated_at.is_ascii() { return None; }
    let mut result = Usage {updated_at:updated_at.to_owned(),five_hour:None,seven_day:None};
    for candidate in [&limits["primary"], &limits["secondary"]] {
        match candidate["window_minutes"].as_u64() {
            Some(300) => result.five_hour = window(candidate),
            Some(10_080) => result.seven_day = window(candidate),
            _ => {}
        }
    }
    (result.five_hour.is_some() || result.seven_day.is_some()).then_some(result)
}

fn timestamp(usage: &Usage) -> &str {
    usage.updated_at.trim_end_matches('Z')
}

fn read_tail(path: &Path, size: u64) -> std::io::Result<Option<Usage>> {
    let mut file = File::open(path)?;
    let start = size.saturating_sub(TAIL_BYTES);
    file.seek(SeekFrom::Start(start))?;
    let mut tail = Vec::new();
    file.take(TAIL_BYTES).read_to_end(&mut tail)?;
    let mut lines = tail.split(|byte| *byte == b'\n');
    if start != 0 { lines.next(); }
    Ok(lines.rev().find_map(parse))
}

fn date_folders(root: &Path, digits: usize) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(root) else { return Vec::new(); };
    let mut folders: Vec<_> = entries.flatten().filter(|entry| {
        entry.file_type().is_ok_and(|kind| kind.is_dir()) &&
            entry.file_name().to_str().is_some_and(|name| name.len()==digits && name.bytes().all(|byte| byte.is_ascii_digit()))
    }).map(|entry| entry.path()).collect();
    folders.sort_unstable_by(|a,b| b.cmp(a));
    folders
}

fn recent_files(root: &Path) -> Vec<(PathBuf, SystemTime, u64)> {
    let folders = date_folders(root,4).into_iter().flat_map(|year| date_folders(&year,2))
        .flat_map(|month| date_folders(&month,2)).take(MAX_DAY_FOLDERS);
    let mut files = Vec::new();
    for day in folders {
        let Ok(entries) = fs::read_dir(day) else { continue; };
        files.extend(entries.flatten().filter_map(|entry| {
            if !entry.file_type().ok()?.is_file() { return None; }
            let path = entry.path();
            let name = path.file_name()?.to_str()?;
            if !name.starts_with("rollout-") || !name.ends_with(".jsonl") { return None; }
            let meta = entry.metadata().ok()?;
            Some((path, meta.modified().ok()?, meta.len()))
        }));
    }
    files.sort_unstable_by(|a,b| b.1.cmp(&a.1));
    files.truncate(MAX_FILES);
    files
}

#[derive(Default)]
struct Cache {
    files: HashMap<PathBuf, (SystemTime, u64)>,
    latest: Option<Usage>,
}
static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();

fn read_usage(root: &Path, cache: &mut Cache) -> Option<Usage> {
    let mut checked = HashMap::new();
    for (path, modified, size) in recent_files(root) {
        if cache.files.get(&path)==Some(&(modified,size)) {
            checked.insert(path, (modified,size));
            continue;
        }
        let Ok(found) = read_tail(&path, size) else { continue; };
        if let Some(candidate) = found {
            if cache.latest.as_ref().is_none_or(|last| timestamp(&candidate)>=timestamp(last)) {
                cache.latest = Some(candidate);
            }
        }
        checked.insert(path, (modified,size));
    }
    cache.files = checked;
    cache.latest.clone()
}

#[tauri::command]
pub async fn codex_usage(window: tauri::WebviewWindow) -> Result<Option<Usage>, String> {
    if window.label() != "main" { return Err("Unexpected window".into()); }
    tauri::async_runtime::spawn_blocking(|| {
        let root = crate::codex_link::config_path()?.with_file_name("sessions");
        let mut cache = CACHE.get_or_init(Default::default).lock().map_err(|error| error.to_string())?;
        Ok(read_usage(&root, &mut cache))
    }).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fixture(primary: Value, secondary: Value, id: &str) -> Vec<u8> {
        serde_json::to_vec(&json!({"type":"event_msg","timestamp":"2026-11-20T03:13:44.500Z",
            "payload":{"type":"token_count","rate_limits":{"limit_id":id,"primary":primary,"secondary":secondary}}})).unwrap()
    }

    #[test]
    fn codex_quota_matches_duration_and_keeps_missing_windows() {
        let short = json!({"window_minutes":300,"used_percent":65,"resets_at":1_800_000_000u64});
        let long = json!({"window_minutes":10080,"used_percent":80});
        let record = parse(&fixture(long.clone(), short.clone(), "codex")).unwrap();
        assert_eq!(record.five_hour.as_ref().unwrap().used_percent,65.);
        assert_eq!(record.seven_day.as_ref().unwrap().used_percent,80.);
        assert_eq!(record.five_hour.unwrap().resets_at,Some(1_800_000_000));
        assert!(parse(&fixture(Value::Null,long.clone(),"codex")).unwrap().five_hour.is_none());
        assert!(parse(&fixture(short,long,"codex_other")).is_none());
        assert!(parse(b"malformed").is_none());
    }

    #[test]
    fn codex_quota_tail_survives_partial_writes_and_reuses_quota() {
        let root = std::env::temp_dir().join(format!("island-quota-{}",std::process::id()));
        let day = root.join("2026").join("11").join("20");
        fs::create_dir_all(&day).unwrap();
        let path = day.join("rollout-example.jsonl");
        let mut file = vec![b'x'; TAIL_BYTES as usize];
        file.push(b'\n');
        file.extend(fixture(json!({"window_minutes":300,"used_percent":65}), Value::Null, "codex"));
        file.extend(b"\n{\"payload\":\"token_count\"");
        fs::write(&path,&file).unwrap();
        let mut cache = Cache::default();
        let first = read_usage(&root,&mut cache).unwrap();
        assert_eq!(first.five_hour.as_ref().unwrap().used_percent,65.);
        assert_eq!(read_usage(&root,&mut cache),Some(first.clone()));
        fs::write(&path,b"partially written").unwrap();
        assert_eq!(read_usage(&root,&mut cache),Some(first));
        fs::remove_file(path).unwrap();
        fs::remove_dir(day).unwrap();
        fs::remove_dir(root.join("2026").join("11")).unwrap();
        fs::remove_dir(root.join("2026")).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
