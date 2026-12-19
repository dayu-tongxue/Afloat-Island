use std::{
    fs::{self, File, OpenOptions},
    io,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const ID: &str = "local.island.rebuild";

pub fn installed_root() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let directory = executable.parent()?;
    directory.join("installed-mode").is_file().then(|| directory.join("data"))
}

pub fn legacy_root(variable: &str) -> io::Result<PathBuf> {
    std::env::var_os(variable).map(|path| PathBuf::from(path).join(ID))
        .ok_or_else(|| io::Error::other(format!("找不到 {variable} 用户数据目录")))
}

fn copy_entry(source: &Path, destination: &Path) -> io::Result<()> {
    let metadata = match fs::symlink_metadata(source) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    let name = source.file_name().and_then(|name| name.to_str()).unwrap_or_default();
    if metadata.file_attributes() & 0x400 != 0 ||
        matches!(name.to_ascii_lowercase().as_str(), "instance.lock" | "lock" | "lockfile" | "singletonlock") ||
        name.ends_with(".pending") || name.ends_with(".tmp") {
        return Ok(());
    }
    if metadata.is_dir() {
        fs::create_dir_all(destination)?;
        for item in fs::read_dir(source)? {
            let item = item?;
            copy_entry(&item.path(), &destination.join(item.file_name()))?;
        }
    } else if metadata.is_file() {
        if let Some(parent) = destination.parent() { fs::create_dir_all(parent)?; }
        fs::copy(source, destination)?;
        if fs::metadata(destination)?.len() != metadata.len() {
            return Err(io::Error::other("数据复制校验失败"));
        }
    }
    Ok(())
}

fn legacy_lease(local: &Path) -> io::Result<Option<File>> {
    let library = local.join("library");
    if !library.is_dir() { return Ok(None); }
    let file = OpenOptions::new().read(true).write(true).create(true).truncate(false)
        .open(library.join("instance.lock"))?;
    file.try_lock().map_err(|_| io::Error::other("另一个 Island Rebuild 版本正在使用本机数据，请从托盘退出后重试"))?;
    Ok(Some(file))
}

pub fn prepare(root: &Path, local: &Path, roaming: &Path) -> io::Result<()> {
    let needs_migration = match fs::symlink_metadata(root) {
        Ok(meta) if meta.is_dir() && meta.file_attributes() & 0x400 == 0 => false,
        Ok(_) => return Err(io::Error::other("data 路径已被文件或链接占用")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => true,
        Err(error) => return Err(error),
    };
    if needs_migration {
        let _lease = legacy_lease(local)?;
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let staging = root.with_file_name(format!(".data-migration-{}-{nonce}", std::process::id()));
        fs::create_dir(&staging)?;
        let result = (|| {
            for name in ["library", "logs", "plugins.json", "shortcuts.json", "mail-accounts.json", "startup.log"] {
                copy_entry(&local.join(name), &staging.join(name))?;
            }
            copy_entry(&roaming.join("music-adapter"), &staging.join("music-adapter"))?;
            let profile = local.join("EBWebView");
            let next = staging.join("WebView2").join("EBWebView");
            for name in ["Local State", "Default/Preferences", "Default/Secure Preferences",
                "Default/Local Storage", "Default/IndexedDB", "Default/Session Storage",
                "Default/Storage", "Default/WebStorage"] {
                copy_entry(&profile.join(name), &next.join(name))?;
            }
            fs::rename(&staging, root)
        })();
        if result.is_err() {
            let _ = fs::remove_dir_all(&staging);
            result?;
        }
    }
    let probe = root.join(format!(".write-check-{}", std::process::id()));
    let file = OpenOptions::new().write(true).create_new(true).open(&probe)?;
    drop(file);
    fs::remove_file(probe)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_saved_data_once_and_retries_after_failed_publish() {
        let base = std::env::temp_dir().join(format!("Island Rebuild 测试 {}", std::process::id()));
        let local = base.join("local");
        let roaming = base.join("roaming");
        let data = base.join("安装 目录").join("data");
        let storage = local.join("EBWebView/Default/Local Storage/leveldb");
        fs::create_dir_all(&storage).unwrap();
        fs::create_dir_all(local.join("library")).unwrap();
        fs::create_dir_all(roaming.join("music-adapter")).unwrap();
        fs::create_dir_all(data.parent().unwrap()).unwrap();
        fs::write(storage.join("000001.log"), b"fixture settings and journal").unwrap();
        fs::write(storage.join("LOCK"), b"").unwrap();
        fs::write(local.join("library/library.json"), b"fixture clipboard").unwrap();
        fs::write(local.join("plugins.json"), b"[]").unwrap();
        fs::write(roaming.join("music-adapter/fixture"), b"adapter").unwrap();

        fs::write(&data, b"occupied").unwrap();
        assert!(prepare(&data, &local, &roaming).is_err());
        assert_eq!(fs::read_dir(data.parent().unwrap()).unwrap().count(), 1);
        fs::remove_file(&data).unwrap();
        prepare(&data, &local, &roaming).unwrap();
        let copied = data.join("WebView2/EBWebView/Default/Local Storage/leveldb");
        assert_eq!(fs::read(copied.join("000001.log")).unwrap(), b"fixture settings and journal");
        assert!(!copied.join("LOCK").exists());
        assert!(!data.join("library/instance.lock").exists());
        assert_eq!(fs::read(data.join("library/library.json")).unwrap(), b"fixture clipboard");
        assert_eq!(fs::read(data.join("plugins.json")).unwrap(), b"[]");
        assert_eq!(fs::read(data.join("music-adapter/fixture")).unwrap(), b"adapter");

        fs::write(data.join("plugins.json"), b"changed").unwrap();
        prepare(&data, &local, &roaming).unwrap();
        assert_eq!(fs::read(data.join("plugins.json")).unwrap(), b"changed");
        assert_eq!(fs::read(local.join("plugins.json")).unwrap(), b"[]");
        let empty = base.join("fresh");
        prepare(&empty, &base.join("missing-local"), &base.join("missing-roaming")).unwrap();
        assert!(empty.is_dir());
        fs::remove_dir_all(base).unwrap();
    }
}
