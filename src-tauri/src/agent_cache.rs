use std::{fs::{self, File, OpenOptions}, io, os::windows::fs::{OpenOptionsExt, MetadataExt}, path::Path, time::{Duration, Instant}};
const REPARSE_POINT: u32 = 0x400;

// Serialize hook writers, disconnect and cache deletion across processes.
pub fn lock(dir: &Path) -> Result<File, String> {
    fs::create_dir_all(dir).map_err(|_| "无法创建事件缓存目录。")?;
    for path in [dir, dir.parent().ok_or("缓存目录无效。")?] {
        let meta = fs::symlink_metadata(path).map_err(|_| "无法检查缓存目录。")?;
        if meta.file_attributes() & REPARSE_POINT != 0 { return Err("缓存目录是重解析点，已停止操作。".into()); }
    }
    let path = dir.join(".afloat-event.lock");
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        if let Ok(meta) = fs::symlink_metadata(&path) {
            if !meta.is_file() || meta.file_attributes() & REPARSE_POINT != 0 {
                return Err("缓存锁路径无效。".into());
            }
        }
        match OpenOptions::new().read(true).write(true).create(true).share_mode(0).open(&path) {
            Ok(file) => return Ok(file),
            Err(error) if matches!(error.raw_os_error(), Some(32 | 33)) && Instant::now() < deadline =>
                std::thread::sleep(Duration::from_millis(25)),
            Err(_) => return Err("事件缓存正在使用或无法访问，请重试。".into()),
        }
    }
}

fn owned_name(name: &str) -> bool {
    if name == "error" { return true; }
    if let Some(id) = name.strip_prefix("waiting-").and_then(|s| s.strip_suffix(".state")) {
        return !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    }
    name.strip_suffix(".json").and_then(|s| s.split_once('-')).is_some_and(|(stamp, pid)|
        stamp.len() == 20 && stamp.bytes().all(|b| b.is_ascii_digit()) && !pid.is_empty() && pid.bytes().all(|b| b.is_ascii_digit()))
}

pub fn clear_locked(dir: &Path) -> Result<usize, String> {
    let entries = fs::read_dir(dir).map_err(|_| "无法读取事件缓存。")?;
    let mut removed = 0;
    for entry in entries {
        let entry = entry.map_err(|_| "无法读取缓存条目。")?;
        if !owned_name(&entry.file_name().to_string_lossy()) { continue; }
        let meta = fs::symlink_metadata(entry.path()).map_err(|_| "无法核对缓存条目。")?;
        if !meta.is_file() || meta.file_attributes() & REPARSE_POINT != 0 { continue; }
        match fs::remove_file(entry.path()) {
            Ok(()) => removed += 1,
            Err(e) if e.kind() == io::ErrorKind::NotFound => {},
            Err(_) => return Err("部分事件缓存无法清除，请重试。".into()),
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clear_leaves_non_event_files() {
        let dir=std::env::temp_dir().join(format!("afloat-agent-cache-{}",crate::phone_random::random().unwrap()));
        let guard=lock(&dir).unwrap();
        fs::write(dir.join("00000000000000000001-12.json"),b"event").unwrap();
        fs::write(dir.join("waiting-session.state"),b"pending").unwrap();
        fs::write(dir.join("conversation.jsonl"),b"original").unwrap();
        assert_eq!(clear_locked(&dir).unwrap(),2);
        assert_eq!(fs::read(dir.join("conversation.jsonl")).unwrap(),b"original");
        drop(guard);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn only_our_cache_names_are_selected() {
        assert!(owned_name("00000000000000000001-12.json"));
        assert!(owned_name("waiting-session_1.state"));
        assert!(!owned_name("settings.json"));
        assert!(!owned_name(".afloat-event.lock"));
        assert!(!owned_name("conversation.jsonl"));
    }
}
