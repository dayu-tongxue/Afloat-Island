use std::{fs, io::{self, Write}, path::Path};

pub fn directory(folder: &Path) -> std::path::PathBuf {
    folder.join(".pending-receipts")
}

pub fn write(path: &Path) -> Result<(), String> {
    let folder = path.parent().ok_or("缺少接收目录。")?;
    let name = path.file_name().and_then(|name|name.to_str()).ok_or("无法记录收件名称。")?;
    let id = crate::phone_random::random()?;
    let directory = directory(folder);
    fs::create_dir_all(&directory).map_err(|error|error.to_string())?;
    let temporary = directory.join(format!("{id}.tmp"));
    let result = (|| -> io::Result<()> {
        let mut file = fs::OpenOptions::new().create_new(true).write(true).open(&temporary)?;
        file.write_all(name.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary,directory.join(format!("{id}.receipt")))
    })();
    if result.is_err() { let _ = fs::remove_file(temporary); }
    result.map_err(|error|error.to_string())
}
