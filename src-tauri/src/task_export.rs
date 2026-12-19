use std::{
    fs::{self, OpenOptions},
    io::Write,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use windows::{
    core::{HRESULT, PCWSTR},
    Win32::{
        Foundation::HWND,
        Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH},
    },
};

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn settings_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "settings" { Ok(()) } else { Err("Unexpected window".into()) }
}

fn choose_directory(owner: isize) -> windows::core::Result<Option<String>> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let result = (|| {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            dialog.SetOptions(dialog.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
            if let Err(error) = dialog.Show(Some(HWND(owner as _))) {
                return if error.code() == HRESULT(0x800704C7u32 as i32) { Ok(None) } else { Err(error) };
            }
            let path = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let result = path.to_string();
            CoTaskMemFree(Some(path.0.cast()));
            Ok(Some(result?))
        })();
        CoUninitialize();
        result
    }
}

#[tauri::command]
pub async fn task_export_folder(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    settings_window(&window)?;
    let owner = window.hwnd().map_err(|error| error.to_string())?.0 as isize;
    tauri::async_runtime::spawn_blocking(move || choose_directory(owner).map_err(|error| error.to_string()))
        .await.map_err(|error| error.to_string())?
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(Some(0)).collect()
}

fn move_file(from: &Path, to: &Path, overwrite: bool) -> windows::core::Result<()> {
    let flags = if overwrite { MOVEFILE_REPLACE_EXISTING } else { MOVE_FILE_FLAGS(0) };
    let from = wide(from);
    let to = wide(to);
    unsafe { MoveFileExW(PCWSTR(from.as_ptr()), PCWSTR(to.as_ptr()), flags | MOVEFILE_WRITE_THROUGH) }
}

fn write_markdown(directory: PathBuf, date: String, content: String, mode: &str) -> Result<Option<String>, String> {
    let valid_date = date.len() == 10 && date.bytes().enumerate().all(|(i, byte)| {
        if i == 4 || i == 7 { byte == b'-' } else { byte.is_ascii_digit() }
    });
    if !valid_date || !directory.is_absolute() || !directory.is_dir()
        || !matches!(mode, "check" | "overwrite" | "rename") {
        return Err("日期、目录或保存方式无效".into());
    }
    let original = directory.join(format!("{date}.md"));
    if mode == "check" && original.exists() { return Ok(None); }
    let temp = directory.join(format!(".island-todo-{}-{}.tmp", std::process::id(), TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed)));
    let mut file = OpenOptions::new().create_new(true).write(true).open(&temp).map_err(|error| error.to_string())?;
    let result = file.write_all(content.as_bytes()).and_then(|_| file.sync_all());
    drop(file);
    let result = result.map_err(|error| error.to_string()).and_then(|()| {
        for index in 0..10000 {
            let target = if index == 0 && mode != "rename" { original.clone() }
                else if index == 0 { continue } else { directory.join(format!("{date} ({index}).md")) };
            let error = match move_file(&temp, &target, mode == "overwrite") {
                Ok(()) => return Ok(Some(target.to_string_lossy().into_owned())),
                Err(error) => error,
            };
            if !matches!(error.code().0 as u32, 0x80070050 | 0x800700B7) {
                return Err(error.to_string());
            }
            if mode == "check" { return Ok(None); }
            if mode == "overwrite" { return Err(error.to_string()); }
        }
        Err("无法找到未使用的文件名".into())
    });
    if !matches!(result, Ok(Some(_))) { let _ = fs::remove_file(&temp); }
    result
}

#[tauri::command]
pub async fn task_export_write(window: tauri::WebviewWindow, directory: String, date: String, content: String, mode: String) -> Result<Option<String>, String> {
    settings_window(&window)?;
    if content.len() > 16 * 1024 * 1024 { return Err("导出的记录超过 16 MB".into()); }
    tauri::async_runtime::spawn_blocking(move || write_markdown(directory.into(), date, content, &mode))
        .await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn task_export_reveal(window: tauri::WebviewWindow, directory: String) -> Result<(), String> {
    settings_window(&window)?;
    let path = Path::new(&directory);
    if directory.contains('\0') || !path.is_absolute() || !path.is_dir() { return Err("保存目录不可用".into()); }
    let path = wide(path);
    let result = unsafe { windows::Win32::UI::Shell::ShellExecuteW(
        None, windows::core::w!("explore"), PCWSTR(path.as_ptr()), PCWSTR::null(), PCWSTR::null(),
        windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL,
    ) };
    if result.0 as isize <= 32 { Err("无法打开保存目录".into()) } else { Ok(()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_export_handles_conflicts_and_errors() {
        let directory = std::env::temp_dir().join(format!(
            "island-todo-test-{}-{}",
            std::process::id(),
            TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&directory).unwrap();
        let write = |date: &str, text: &str, mode: &str| {
            write_markdown(directory.clone(), date.into(), text.into(), mode)
        };
        let date = "2026-11-20";
        let first = write(date, "笔记", "check").unwrap().unwrap();
        assert_eq!(write(date, "其他", "check").unwrap(), None);
        assert_eq!(fs::read_to_string(&first).unwrap(), "笔记");
        let second = write(date, "副本", "rename").unwrap().unwrap();
        assert!(second.ends_with("2026-11-20 (1).md"));
        assert_eq!(fs::read_to_string(&second).unwrap(), "副本");
        assert_eq!(write(date, "新版", "overwrite").unwrap().unwrap(), first);
        assert_eq!(fs::read_to_string(&first).unwrap(), "新版");
        assert!(write("../invalid", "", "check").is_err());
        assert!(write_markdown(directory.join("missing"), date.into(), "".into(), "check").is_err());
        fs::remove_file(first).unwrap();
        fs::remove_file(second).unwrap();
        fs::remove_dir(directory).unwrap();
    }
}
