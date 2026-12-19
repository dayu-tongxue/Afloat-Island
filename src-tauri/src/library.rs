use serde::{Deserialize, Serialize};
use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{ipc::Response, Manager, WebviewWindow};
use windows::{
    core::{implement, BOOL, HRESULT, HSTRING, PCWSTR},
    Win32::{
        Foundation::{HWND, S_OK, DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS},
        System::{
            Com::{CoTaskMemFree, IBindCtx, IDataObject},
            SystemServices::{MODIFIERKEYS_FLAGS,MK_LBUTTON},
            DataExchange::GetClipboardSequenceNumber,
            Ole::{
                DoDragDrop, IDropSource, IDropSource_Impl, DROPEFFECT, OleFlushClipboard, OleInitialize, OleSetClipboard, OleUninitialize,
                DROPEFFECT_COPY,
            },
        },
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON},
            Shell::{
                BHID_DataObject, Common::ITEMIDLIST, SHCreateShellItemArrayFromIDLists,
                SHOpenFolderAndSelectItems, SHParseDisplayName, ShellExecuteW,
            },
            WindowsAndMessaging::SW_SHOWNORMAL,
        },
    },
};

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Preferences {
    record: bool,
    images: bool,
    limit: usize,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            record: false,
            images: true,
            limit: 200,
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct ShelfItem {
    id: u64,
    path: PathBuf,
    pinned: bool,
}
#[derive(Clone, Serialize, Deserialize)]
struct ClipItem {
    id: u64,
    text: Option<String>,
    note: String,
    pinned: bool,
    width: u32,
    height: u32,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Database {
    preferences: Preferences,
    next: u64,
    shelf: Vec<ShelfItem>,
    clips: Vec<ClipItem>,
    phone_receipts: HashSet<String>,
}

pub struct Library {
    root: PathBuf,
    _lease: fs::File,
    inner: Mutex<Database>,
    sequence: Mutex<u32>,
    availability: Mutex<HashMap<u64, (&'static str, std::time::Instant, Option<bool>, Option<u64>)>>,
}
pub type Shared = Arc<Library>;
fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn save(root: &Path, db: &Database) -> Result<(), String> {
    use std::io::Write;
    let next = root.join("library.pending");
    let mut file=fs::File::create(&next).map_err(error)?;
    file.write_all(&serde_json::to_vec(db).map_err(error)?).map_err(error)?;
    file.sync_all().map_err(error)?;
    drop(file);
    fs::rename(next, root.join("library.json")).map_err(error)
}
fn image_file(root: &Path, id: u64) -> PathBuf {
    root.join(format!("{id}.png"))
}
fn thumb_file(root: &Path, id: u64) -> PathBuf {
    root.join(format!("{id}-thumb.png"))
}
fn remove_images(root: &Path, id: u64) {
    let _ = fs::remove_file(image_file(root, id));
    let _ = fs::remove_file(thumb_file(root, id));
}
fn bounded<T>(rows: &mut Vec<T>, limit: usize, pinned: impl Fn(&T) -> bool) {
    let mut count = 0;
    rows.retain(|row| {
        pinned(row) || {
            count += 1;
            count <= limit
        }
    });
}
fn update(
    state: &Library,
    edit: impl FnOnce(&mut Database) -> Result<(), String>,
) -> Result<(), String> {
    let mut db = state.inner.lock().map_err(error)?;
    let mut next = db.clone();
    edit(&mut next)?;
    bounded(&mut next.shelf, 100, |row| row.pinned);
    let limit = next.preferences.limit;
    bounded(&mut next.clips, limit, |row| row.pinned);
    save(&state.root, &next)?;
    let survivors: HashSet<u64> = next.clips.iter().map(|row| row.id).collect();
    for row in &db.clips {
        if row.text.is_none() && !survivors.contains(&row.id) {
            remove_images(&state.root, row.id);
        }
    }
    *db = next;
    Ok(())
}

pub(crate) const INSTANCE_IN_USE:&str="另一个 Island Rebuild 版本正在使用中转和剪贴板数据";

fn open_library(root: PathBuf) -> Result<Shared, String> {
    fs::create_dir_all(&root).map_err(error)?;
    let lease = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.join("instance.lock"))
        .map_err(error)?;
    lease
        .try_lock()
        .map_err(|failure| match failure {
            fs::TryLockError::WouldBlock => INSTANCE_IN_USE.to_owned(),
            fs::TryLockError::Error(cause) => error(cause),
        })?;
    let database = match fs::read(root.join("library.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(error)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Database::default(),
        Err(e) => return Err(error(e)),
    };
    Ok(Arc::new(Library {
        root,
        _lease: lease,
        inner: Mutex::new(database),
        sequence: Mutex::new(unsafe { GetClipboardSequenceNumber() }),
        availability: Mutex::new(HashMap::new()),
    }))
}

pub fn initialize(root: PathBuf) -> Result<Shared, String> {
    let shared=open_library(root)?;
    let state = shared.clone();
    std::thread::spawn(move || loop {
        let _ = capture(&state);
        std::thread::sleep(Duration::from_millis(280));
    });
    // Availability work runs independently from the UI and clipboard.
    for worker in 0..2 {
        let state = shared.clone();
        std::thread::spawn(move || loop {
            let items = state
                .inner
                .lock()
                .map(|db| {
                    db.shelf
                        .iter()
                        .filter(|item| item.id % 2 == worker)
                        .cloned()
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            if let Ok(mut cache) = state.availability.lock() {
                cache.retain(|id, _| id % 2 != worker || items.iter().any(|item| item.id == *id));
            }
            for item in items {
                let fresh = state
                    .availability
                    .lock()
                    .ok()
                    .and_then(|cache| cache.get(&item.id).copied())
                    .is_some_and(|(_, last, _, _)| last.elapsed() < Duration::from_secs(4));
                if fresh {
                    continue;
                }
                if let Ok(mut cache) = state.availability.lock() {
                    let kind = cache.get(&item.id).and_then(|entry| entry.2);
                    cache.insert(item.id, ("checking", std::time::Instant::now(), kind, None));
                }
                let (status, kind, size) = inspect_path(&item.path);
                if let Ok(mut cache) = state.availability.lock() {
                    let kind = kind.or_else(|| cache.get(&item.id).and_then(|entry| entry.2));
                    cache.insert(item.id, (status, std::time::Instant::now(), kind, size));
                }
            }
            std::thread::sleep(Duration::from_secs(2));
        });
    }
    Ok(shared)
}

#[cfg(test)]
fn availability(path: &Path) -> &'static str { inspect_path(path).0 }

fn inspect_path(path: &Path) -> (&'static str, Option<bool>, Option<u64>) {
    match fs::metadata(path) {
        Ok(metadata) => ("ready", Some(metadata.is_dir()), (!metadata.is_dir()).then_some(metadata.len())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let root = path.ancestors().last();
            let online = root.is_some_and(|root| root.exists());
            if online {
                ("missing", None, None)
            } else {
                ("offline", None, None)
            }
        }
        Err(_) => ("offline", None, None),
    }
}

enum Copied {
    Text(String),
    Image(image::RgbaImage),
}
fn capture(state: &Library) -> Result<(), String> {
    let mut last = state.sequence.lock().map_err(error)?;
    let seq = unsafe { GetClipboardSequenceNumber() };
    if seq == *last {
        return Ok(());
    }
    let prefs = state.inner.lock().map_err(error)?.preferences;
    if !prefs.record {
        *last = seq;
        return Ok(());
    }
    let mut clipboard = arboard::Clipboard::new().map_err(error)?;
    let copied = if prefs.images {
        clipboard.get_image().ok().and_then(|image| {
            let (w, h) = (
                u32::try_from(image.width).ok()?,
                u32::try_from(image.height).ok()?,
            );
            if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 64_000_000 {
                return None;
            }
            image::RgbaImage::from_raw(w, h, image.bytes.into_owned()).map(Copied::Image)
        })
    } else {
        None
    };
    let copied = match copied {
        Some(copied) => Some(copied),
        None => match clipboard.get_text() {
            Ok(text) if !text.is_empty() => Some(Copied::Text(text)),
            Ok(_) | Err(arboard::Error::ContentNotAvailable) => None,
            Err(e) => return Err(error(e)),
        },
    };
    if let Some(copied) = copied {
        if unsafe { GetClipboardSequenceNumber() } != seq {
            return Ok(());
        }
        let mut encoded = Vec::new();
        if let Copied::Image(image) = &copied {
            use image::ImageEncoder;
            image::codecs::png::PngEncoder::new(&mut encoded)
                .write_image(
                    image.as_raw(),
                    image.width(),
                    image.height(),
                    image::ExtendedColorType::Rgba8,
                )
                .map_err(error)?;
        }
        let mut written = None;
        let result = update(state, |db| {
            if !db.preferences.record
                || matches!(copied, Copied::Image(_)) && !db.preferences.images
            {
                return Ok(());
            }
            if let Some(index) = db.clips.iter().position(|item| match &copied {
                Copied::Text(text) => item.text.as_ref() == Some(text),
                Copied::Image(image) => {
                    item.text.is_none()
                        && item.width == image.width()
                        && item.height == image.height()
                        && fs::read(image_file(&state.root, item.id))
                            .is_ok_and(|data| data == encoded)
                }
            }) {
                let row = db.clips.remove(index);
                db.clips.insert(0, row);
                return Ok(());
            }
            db.next += 1;
            let id = db.next;
            let (text, width, height) = match copied {
                Copied::Text(text) => (Some(text), 0, 0),
                Copied::Image(image) => {
                    written = Some(id);
                    fs::write(image_file(&state.root, id), &encoded).map_err(error)?;
                    image::imageops::thumbnail(&image, 96, 96)
                        .save(thumb_file(&state.root, id))
                        .map_err(error)?;
                    (None, image.width(), image.height())
                }
            };
            db.clips.insert(
                0,
                ClipItem {
                    id,
                    text,
                    note: String::new(),
                    pinned: false,
                    width,
                    height,
                },
            );
            Ok(())
        });
        if result.is_err() {
            if let Some(id) = written {
                remove_images(&state.root, id);
            }
        }
        result?;
    }
    *last = seq;
    Ok(())
}

fn main_library(window: &WebviewWindow) -> Result<Shared, String> {
    if window.label() != "main" {
        return Err("Unexpected window".into());
    }
    Ok(window.try_state::<Shared>().ok_or("文件中转与剪贴板数据不可用，请在设置中重试。")?.inner().clone())
}
async fn work<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(error)?
}

#[tauri::command]
pub async fn library_preferences(window: WebviewWindow) -> Result<Preferences, String> {
    let state = window.try_state::<Shared>().ok_or("文件中转与剪贴板数据不可用，请在设置中重试。")?.inner().clone();
    work(move || Ok(state.inner.lock().map_err(error)?.preferences)).await
}

#[tauri::command]
pub async fn library_set_preferences(
    window: WebviewWindow,
    preferences: Preferences,
) -> Result<(), String> {
    if !matches!(window.label(), "main" | "settings") {
        return Err("Unexpected window".into());
    }
    let state = window.try_state::<Shared>().ok_or("文件中转与剪贴板数据不可用，请在设置中重试。")?.inner().clone();
    work(move || {
        let mut seq = state.sequence.lock().map_err(error)?;
        let enabled = state.inner.lock().map_err(error)?.preferences.record;
        update(&state, |db| {
            db.preferences = Preferences {
                limit: preferences.limit.clamp(10, 500),
                ..preferences
            };
            Ok(())
        })?;
        if enabled != preferences.record {
            *seq = unsafe { GetClipboardSequenceNumber() };
        }
        Ok(())
    })
    .await
}

#[derive(Serialize)]
pub struct ClipRow {
    id: u64,
    preview: Option<String>,
    note: String,
    pinned: bool,
    width: u32,
    height: u32,
}
#[derive(Serialize)]
pub struct Clips {
    recording: bool,
    rows: Vec<ClipRow>,
}
fn clip_rows(db: &Database, query: &str) -> Vec<ClipRow> {
    let query = query.trim().to_lowercase();
    let mut rows = db
        .clips
        .iter()
        .filter(|row| {
            query.is_empty()
                || row.note.to_lowercase().contains(&query)
                || row
                    .text
                    .as_ref()
                    .is_some_and(|text| text.to_lowercase().contains(&query))
        })
        .map(|row| ClipRow {
            id: row.id,
            preview: row
                .text
                .as_ref()
                .map(|text| text.chars().take(120).collect()),
            note: row.note.clone(),
            pinned: row.pinned,
            width: row.width,
            height: row.height,
        })
        .collect::<Vec<_>>();
    rows.sort_by_key(|row| !row.pinned);
    rows
}

#[tauri::command]
pub async fn library_clips(window: WebviewWindow, query: String) -> Result<Clips, String> {
    let state = main_library(&window)?;
    work(move || {
        let db = state.inner.lock().map_err(error)?;
        Ok(Clips {
            recording: db.preferences.record,
            rows: clip_rows(&db, &query),
        })
    })
    .await
}

#[tauri::command]
pub async fn library_thumb(window: WebviewWindow, id: u64) -> Result<Response, String> {
    let state = main_library(&window)?;
    work(move || {
        fs::read(thumb_file(&state.root, id))
            .map(Response::new)
            .map_err(error)
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipAction {
    Pin,
    Remove,
    Note,
    Copy,
}
#[tauri::command]
pub async fn library_clip_action(
    window: WebviewWindow,
    id: u64,
    action: ClipAction,
    note: Option<String>,
) -> Result<(), String> {
    let state = main_library(&window)?;
    work(move || {
        if let ClipAction::Copy = action {
            let mut seq = state.sequence.lock().map_err(error)?;
            let row = state
                .inner
                .lock()
                .map_err(error)?
                .clips
                .iter()
                .find(|row| row.id == id)
                .cloned()
                .ok_or("记录已移除")?;
            let mut clipboard = arboard::Clipboard::new().map_err(error)?;
            match row.text {
                Some(text) => clipboard.set_text(text).map_err(error)?,
                None => {
                    let image = image::open(image_file(&state.root, id))
                        .map_err(error)?
                        .into_rgba8();
                    clipboard
                        .set_image(arboard::ImageData {
                            width: image.width() as usize,
                            height: image.height() as usize,
                            bytes: Cow::Owned(image.into_raw()),
                        })
                        .map_err(error)?;
                }
            }
            *seq = unsafe { GetClipboardSequenceNumber() };
            return Ok(());
        }
        update(&state, |db| {
            let index = db
                .clips
                .iter()
                .position(|row| row.id == id)
                .ok_or("记录已移除")?;
            match action {
                ClipAction::Pin => db.clips[index].pinned = !db.clips[index].pinned,
                ClipAction::Remove => {
                    db.clips.remove(index);
                }
                ClipAction::Note => {
                    db.clips[index].note =
                        note.unwrap_or_default().trim().chars().take(180).collect()
                }
                ClipAction::Copy => unreachable!(),
            }
            Ok(())
        })
    })
    .await
}

#[derive(Serialize)]
pub struct ShelfRow {
    id: u64,
    name: String,
    path: String,
    pinned: bool,
    status: &'static str,
    is_dir: Option<bool>,
    size_bytes: Option<u64>,
}
#[tauri::command]
pub fn library_shelf_count(window: WebviewWindow) -> Result<usize, String> {
    if !matches!(window.label(), "main" | "settings") { return Err("Unexpected window".into()); }
    let state = window.try_state::<Shared>().ok_or("文件中转与剪贴板数据不可用，请在设置中重试。")?;
    let count = state.inner.lock().map_err(error)?.shelf.len();
    Ok(count)
}

#[tauri::command]
pub async fn library_shelf(window: WebviewWindow) -> Result<Vec<ShelfRow>, String> {
    let state = main_library(&window)?;
    work(move || {
        recover_phone_receipts(&state);
        let db = state.inner.lock().map_err(error)?;
        let cache = state.availability.lock().map_err(error)?;
        let mut rows = db
            .shelf
            .iter()
            .map(|row| ShelfRow {
                id: row.id,
                path: row.path.to_string_lossy().into_owned(),
                name: row
                    .path
                    .file_name()
                    .unwrap_or(row.path.as_os_str())
                    .to_string_lossy()
                    .into_owned(),
                pinned: row.pinned,
                is_dir: cache.get(&row.id).and_then(|entry| entry.2),
                size_bytes: cache.get(&row.id).and_then(|entry| entry.3),
                status: cache
                    .get(&row.id)
                    .map(|(status, since, _, _)| {
                        if *status == "checking" && since.elapsed() > Duration::from_secs(1) {
                            "offline"
                        } else {
                            *status
                        }
                    })
                    .unwrap_or("checking"),
            })
            .collect::<Vec<_>>();
        rows.sort_by_key(|row| !row.pinned);
        Ok(rows)
    })
    .await
}

#[tauri::command]
pub async fn library_shelf_icon(window: WebviewWindow, id: u64) -> Result<Response, String> {
    let state = main_library(&window)?;
    work(move || {
        use crate::shelf_icon::{shell_icon, ShellIconSource};
        use std::sync::OnceLock;
        static CACHE: OnceLock<Mutex<HashMap<String, Vec<u8>>>> = OnceLock::new();
        let path = state.inner.lock().map_err(error)?.shelf.iter()
            .find(|row| row.id == id).map(|row| row.path.clone()).ok_or("条目已移除")?;
        let (ready, directory) = state.availability.lock().map_err(error)?.get(&id)
            .map(|entry| (entry.0 == "ready", entry.2)).unwrap_or((false, None));
        if directory == Some(true) { return Ok(Response::new(Vec::<u8>::new())); }
        let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("").to_lowercase();
        let own = ["exe", "lnk", "ico", "url", "appref-ms", "msc", "cpl", "scr"].contains(&extension.as_str());
        if own && !ready { return Ok(Response::new(Vec::<u8>::new())); }
        let key = if own { format!("path:{}",path.to_string_lossy().to_lowercase()) } else { format!("type:{extension}") };
        let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Some(bytes) = cache.lock().map_err(error)?.get(&key).cloned() { return Ok(Response::new(bytes)); }
        let target = if own { path.to_string_lossy().into_owned() } else { format!("file.{extension}") };
        let pixels = shell_icon(&target, if own { ShellIconSource::Item } else { ShellIconSource::FileType });
        let mut bytes = std::io::Cursor::new(Vec::new());
        if let Some(pixels) = pixels {
            if let Some(image) = image::RgbaImage::from_raw(pixels.width, pixels.height, pixels.rgba) {
                image::DynamicImage::ImageRgba8(image).write_to(&mut bytes, image::ImageFormat::Png).map_err(error)?;
            }
        }
        let bytes = bytes.into_inner();
        let mut stored = cache.lock().map_err(error)?;
        if stored.len() >= 256 { stored.clear(); }
        stored.insert(key, bytes.clone());
        Ok(Response::new(bytes))
    }).await
}

#[tauri::command]
pub async fn library_shelf_preview(window: WebviewWindow, id: u64) -> Result<Response, String> {
    let state = main_library(&window)?;
    work(move || {
        let path = state.inner.lock().map_err(error)?.shelf.iter()
            .find(|row| row.id == id).map(|row| row.path.clone()).ok_or("条目已移除")?;
        if !state.availability.lock().map_err(error)?.get(&id)
            .is_some_and(|(status, _, directory, _)| *status == "ready" && *directory == Some(false)) {
            return Ok(Response::new(Vec::<u8>::new()));
        }
        let format = match path.extension().and_then(|extension| extension.to_str()).map(str::to_ascii_lowercase).as_deref() {
            Some("png") => image::ImageFormat::Png,
            Some("jpg" | "jpeg") => image::ImageFormat::Jpeg,
            _ => return Ok(Response::new(Vec::<u8>::new())),
        };
        let file = fs::File::open(path).map_err(error)?;
        if file.metadata().map_err(error)?.len() > 16 * 1024 * 1024 {
            return Ok(Response::new(Vec::<u8>::new()));
        }
        let mut reader = image::ImageReader::with_format(std::io::BufReader::new(file), format);
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(4096);
        limits.max_image_height = Some(4096);
        limits.max_alloc = Some(64 * 1024 * 1024);
        reader.limits(limits);
        let image = reader.decode().map_err(error)?.thumbnail(96, 96);
        let mut bytes = std::io::Cursor::new(Vec::new());
        image.write_to(&mut bytes, image::ImageFormat::Png).map_err(error)?;
        Ok(Response::new(bytes.into_inner()))
    }).await
}

fn filesystem_path(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    matches!(path.components().next(),Some(Component::Prefix(prefix))
        if matches!(prefix.kind(),Prefix::Disk(_) | Prefix::VerbatimDisk(_) | Prefix::UNC(_,_) | Prefix::VerbatimUNC(_,_)))
        && path.is_absolute()
        && !path.as_os_str().to_string_lossy().contains('\0')
}
fn path_key(path: &Path) -> String {
    path.to_string_lossy().replace('/', "\\").to_lowercase()
}
pub fn transfer_paths(state: &Shared, ids: &[u64]) -> Result<Vec<PathBuf>, String> {
    if ids.is_empty() || ids.len()>100 { return Err("请选择 1–100 个文件。".into()); }
    let db=state.inner.lock().map_err(error)?;
    ids.iter().map(|id|db.shelf.iter().find(|row|row.id==*id)
        .filter(|row|filesystem_path(&row.path)).map(|row|row.path.clone())
        .ok_or_else(||"所选文件已不在中转站。".into())).collect()
}

pub fn insert_transfer(state: &Shared, path: PathBuf) -> Result<(), String> {
    update(state, |db| {
        if db.shelf.iter().any(|item| path_key(&item.path)==path_key(&path)) { return Ok(()); }
        db.next+=1;
        db.shelf.insert(0,ShelfItem{id:db.next,path,pinned:false});
        Ok(())
    })
}

pub fn recover_phone_receipts(state: &Shared) -> usize {
    static RECONCILING: Mutex<()> = Mutex::new(());
    let _guard=RECONCILING.lock().unwrap_or_else(|error|error.into_inner());
    let Some(root)=state.root.parent() else {return 0;};
    let folder=root.join("phone-received");
    let directory=crate::phone_receipts::directory(&folder);
    let entries=match fs::read_dir(directory) {
        Ok(entries)=>entries,
        Err(error) if error.kind()==std::io::ErrorKind::NotFound=>return 0,
        Err(_)=>return 1,
    };
    let Ok(folder)=fs::canonicalize(folder) else {return 1;};
    let mut pending=0;
    for entry in entries {
        let Ok(entry)=entry else {pending+=1;continue;};
        let marker=entry.path();
        if marker.extension().and_then(|value|value.to_str())!=Some("receipt"){continue;}
        let Some(id)=marker.file_stem().and_then(|value|value.to_str()) else {pending+=1;continue;};
        let result=(|| -> Result<(),String>{
            if state.inner.lock().map_err(error)?.phone_receipts.contains(id){return Ok(());}
            let meta=entry.file_type().map_err(error)?;
            if !meta.is_file() || fs::metadata(&marker).map_err(error)?.len()>1024 {return Err("无效的收件凭据。".into());}
            let name=fs::read_to_string(&marker).map_err(error)?;
            let name=Path::new(&name);
            if !matches!((name.components().next(),name.components().count()),(Some(std::path::Component::Normal(_)),1)) {
                return Err("无效的收件路径。".into());
            }
            let path=fs::canonicalize(folder.join(name)).map_err(error)?;
            if path.parent()!=Some(folder.as_path()) || !path.is_file(){return Err("收件不在接收目录。".into());}
            update(state,|db|{
                if db.phone_receipts.insert(id.to_owned()) && !db.shelf.iter().any(|item|path_key(&item.path)==path_key(&path)){
                    db.next+=1;
                    db.shelf.insert(0,ShelfItem{id:db.next,path,pinned:false});
                }
                Ok(())
            })
        })();
        if result.is_err(){pending+=1;}
        else {let _=fs::remove_file(marker);}
    }
    pending
}

#[tauri::command]
pub async fn library_add_paths(window: WebviewWindow, paths: Vec<PathBuf>) -> Result<(), String> {
    let state = main_library(&window)?;
    work(move || {
        update(&state, |db| {
            for path in paths.into_iter().rev().take(100) {
                if !filesystem_path(&path) {
                    continue;
                }
                let folded = path_key(&path);
                let item = if let Some(index) = db
                    .shelf
                    .iter()
                    .position(|item| path_key(&item.path) == folded)
                {
                    db.shelf.remove(index)
                } else {
                    db.next += 1;
                    ShelfItem {
                        id: db.next,
                        path,
                        pinned: false,
                    }
                };
                db.shelf.insert(0, item);
            }
            Ok(())
        })
    })
    .await
}

struct Apartment;
impl Apartment {
    fn enter() -> Result<Self, String> {
        unsafe { OleInitialize(None) }.map_err(error)?;
        Ok(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { OleUninitialize() }
    }
}
struct Pidl(*mut ITEMIDLIST);
impl Drop for Pidl {
    fn drop(&mut self) {
        unsafe { CoTaskMemFree(Some(self.0.cast())) }
    }
}
// Keep extended paths for filesystem I/O, and pass DOS or UNC names to the Shell.
fn shell_path(path: &Path) -> HSTRING {
    use std::{os::windows::ffi::{OsStrExt, OsStringExt}, path::{Component, Prefix}};

    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return HSTRING::from(path.as_os_str());
    };
    let (skip, leading): (usize, &[u16]) = match prefix.kind() {
        Prefix::VerbatimDisk(_) => (4, &[]),
        Prefix::VerbatimUNC(..) => (8, &[92, 92]),
        _ => return HSTRING::from(path.as_os_str()),
    };
    let normalized: Vec<u16> = leading.iter().copied()
        .chain(path.as_os_str().encode_wide().skip(skip))
        .collect();
    HSTRING::from(std::ffi::OsString::from_wide(&normalized).as_os_str())
}

fn pidl(path: &Path) -> Result<Pidl, String> {
    parse_shell_pidl(&shell_path(path))
}

fn parse_shell_pidl(wide: &HSTRING) -> Result<Pidl, String> {
    let mut item = std::ptr::null_mut();
    unsafe { SHParseDisplayName(wide, None::<&IBindCtx>, &mut item, 0, None) }.map_err(error)?;
    Ok(Pidl(item))
}
fn file_data(items: &[Pidl]) -> Result<IDataObject, String> {
    let pointers = items
        .iter()
        .map(|item| item.0.cast_const())
        .collect::<Vec<_>>();
    let array = unsafe { SHCreateShellItemArrayFromIDLists(&pointers) }.map_err(error)?;
    unsafe { array.BindToHandler(None::<&IBindCtx>, &BHID_DataObject) }.map_err(error)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShelfAction {
    Pin,
    Remove,
    Open,
    Reveal,
    Copy,
    Drag,
}
#[implement(IDropSource)]
struct ShelfDropSource;
impl IDropSource_Impl for ShelfDropSource_Impl {
    fn QueryContinueDrag(&self,escape:BOOL,keys:MODIFIERKEYS_FLAGS)->HRESULT{
        if escape.as_bool(){DRAGDROP_S_CANCEL}
        else if keys.0 & MK_LBUTTON.0==0{DRAGDROP_S_DROP}
        else{S_OK}
    }
    fn GiveFeedback(&self,_effect:DROPEFFECT)->HRESULT{DRAGDROP_S_USEDEFAULTCURSORS}
}

fn shelf_file_pidl(path: &Path) -> Result<Pidl, String> {
    if fs::metadata(path).is_err() {
        return Err(format!("文件已失效或无法访问：{}", path.file_name().unwrap_or_default().to_string_lossy()));
    }
    pidl(path).map_err(|err| format!("无法解析文件位置：{err}"))
}

fn drag_items(paths: &[PathBuf]) -> Result<Vec<Pidl>, String> {
    let items: Vec<_> = paths.iter().filter_map(|path| shelf_file_pidl(path).ok()).collect();
    if items.is_empty() {
        return Err("没有可拖出的文件，请检查文件位置。".into());
    }
    Ok(items)
}

fn drag_feedback(status: HRESULT, effect: DROPEFFECT, copied: usize, skipped: usize) -> Option<String> {
    (status == DRAGDROP_S_DROP && effect.0 & DROPEFFECT_COPY.0 != 0).then(|| {
        if skipped == 0 {
            format!("已复制 {copied} 项")
        } else {
            format!("已复制 {copied} 项，跳过 {skipped} 项")
        }
    })
}

fn transfer(paths: &[PathBuf], action: ShelfAction, hwnd: HWND) -> Result<Option<String>, String> {
    let _apartment = Apartment::enter().map_err(|e|format!("无法初始化 Windows 文件操作：{e}"))?;
    if matches!(action, ShelfAction::Open) {
        let path = shell_path(&paths[0]);
        let status = unsafe {
            ShellExecuteW(
                Some(hwnd),
                windows::core::w!("open"),
                &path,
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        return if status.0 as isize > 32 {
            Ok(None)
        } else {
            Err("无法打开文件".into())
        };
    }
    let items = if matches!(action, ShelfAction::Drag) {
        drag_items(paths)?
    } else {
        paths.iter().map(|path| shelf_file_pidl(path)).collect::<Result<Vec<_>, _>>()?
    };
    if matches!(action, ShelfAction::Reveal) {
        return unsafe { SHOpenFolderAndSelectItems(items[0].0, None, 0) }.map_err(error).map(|_| None);
    }
    let data = file_data(&items).map_err(|e|format!("无法准备文件拖放或复制数据：{e}"))?;
    if matches!(action, ShelfAction::Copy) {
        unsafe { OleSetClipboard(&data).and_then(|_| OleFlushClipboard()) }.map_err(error).map(|_| None)
    } else {
        let source:IDropSource=ShelfDropSource.into();
        let mut effect=DROPEFFECT(0);
        if unsafe { GetAsyncKeyState(i32::from(VK_LBUTTON.0)) } >= 0 {
            return Ok(Some("请按住鼠标拖到目标位置后再松开。".into()));
        }
        let status = unsafe { DoDragDrop(&data, &source, DROPEFFECT_COPY, &mut effect) };
        status.ok().map_err(|err| format!("Windows 文件拖放失败：{err}"))?;
        Ok(drag_feedback(status, effect, items.len(), paths.len() - items.len()))
    }
}

#[tauri::command]
pub async fn library_shelf_action(
    window: WebviewWindow,
    ids: Vec<u64>,
    action: ShelfAction,
) -> Result<Option<String>, String> {
    let state = main_library(&window)?;
    let ids: HashSet<u64> = ids.into_iter().take(100).collect();
    if ids.is_empty() {
        return Ok(None);
    }
    if matches!(action, ShelfAction::Pin | ShelfAction::Remove) {
        return work(move || {
            update(&state, |db| {
                if matches!(action, ShelfAction::Remove) {
                    db.shelf.retain(|item| !ids.contains(&item.id));
                } else {
                    for item in &mut db.shelf {
                        if ids.contains(&item.id) {
                            item.pinned = !item.pinned;
                        }
                    }
                }
                Ok(())
            })
        })
        .await.map(|_| None);
    }
    let paths = state
        .inner
        .lock()
        .map_err(error)?
        .shelf
        .iter()
        .filter(|row| ids.contains(&row.id))
        .map(|row| row.path.clone())
        .collect::<Vec<_>>();
    if paths.is_empty() {
        return Err("条目已移除".into());
    }
    let handle = window.hwnd().map_err(error)?.0 as isize;
    // OLE drag must run on the window's apartment so it can track the held mouse button.
    if matches!(action, ShelfAction::Drag) {
        let (sender, receiver) = std::sync::mpsc::sync_channel(1);
        window
            .run_on_main_thread(move || {
                let _ = sender.send(transfer(&paths, action, HWND(handle as _)));
            })
            .map_err(error)?;
        work(move || receiver.recv().map_err(error)?).await
    } else {
        work(move || transfer(&paths, action, HWND(handle as _))).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::{
        Com::{DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL},
        Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
        Ole::{CF_HDROP, CF_UNICODETEXT},
    };

    #[test]
    fn phone_receipts_retry_independently_and_survive_restart_without_reinsertion() {
        let root=std::env::temp_dir().join(crate::phone_random::random().unwrap());
        let received=root.join("phone-received");
        fs::create_dir_all(&received).unwrap();
        let valid=received.join("照片.jpg");
        fs::write(&valid,b"file").unwrap();
        crate::phone_receipts::write(&valid).unwrap();
        crate::phone_receipts::write(&received.join("missing.txt")).unwrap();
        let pending=crate::phone_receipts::directory(&received);
        let marker=fs::read_dir(&pending).unwrap().map(|entry|entry.unwrap().path())
            .find(|path|fs::read_to_string(path).unwrap()=="照片.jpg").unwrap();
        let library=open_library(root.join("library")).unwrap();
        let blocked=library.root.join("library.pending");
        fs::create_dir(&blocked).unwrap();
        assert_eq!(recover_phone_receipts(&library),2);
        assert!(valid.is_file() && marker.is_file());
        fs::remove_dir(blocked).unwrap();
        assert_eq!(recover_phone_receipts(&library),1);
        assert_eq!(library.inner.lock().unwrap().shelf.len(),1);
        update(&library,|db|{db.shelf.clear();Ok(())}).unwrap();
        fs::write(&marker,"照片.jpg").unwrap();
        drop(library);
        let library=open_library(root.join("library")).unwrap();
        assert_eq!(recover_phone_receipts(&library),1);
        assert!(library.inner.lock().unwrap().shelf.is_empty());
        assert!(!marker.exists());
        drop(library);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn shelf_drag_source_continues_drops_and_cancels(){
        let source:IDropSource=ShelfDropSource.into();
        unsafe{
            assert_eq!(source.QueryContinueDrag(false,MK_LBUTTON),S_OK);
            assert_eq!(source.QueryContinueDrag(false,MODIFIERKEYS_FLAGS(0)),DRAGDROP_S_DROP);
            assert_eq!(source.QueryContinueDrag(true,MK_LBUTTON),DRAGDROP_S_CANCEL);
        }
    }

    #[test]
    fn shelf_drag_skips_missing_files_and_reports_only_accepted_copies() {
        let _apartment = Apartment::enter().unwrap();
        let existing = std::env::current_exe().unwrap();
        let missing = existing.join("missing.jpg");
        assert!(drag_items(std::slice::from_ref(&missing)).is_err());
        let items = drag_items(&[missing, existing.clone()]).unwrap();
        let files = crate::note_drop::read_files(&file_data(&items).unwrap());
        assert_eq!(files, vec![existing]);
        assert_eq!(drag_feedback(DRAGDROP_S_DROP, DROPEFFECT_COPY, 1, 1).as_deref(), Some("已复制 1 项，跳过 1 项"));
        assert_eq!(drag_feedback(DRAGDROP_S_CANCEL, DROPEFFECT_COPY, 1, 1), None);
        assert_eq!(drag_feedback(DRAGDROP_S_DROP, DROPEFFECT(0), 1, 1), None);
    }

    #[test]
    fn unicode_multifile_shell_object_exposes_file_drop_format() {
        let _apartment = Apartment::enter().unwrap();
        let base = std::env::current_dir()
            .unwrap()
            .join("target")
            .join("library-native-test");
        fs::create_dir_all(base.join("子目录")).unwrap();
        let first = base.join("示例一.txt");
        let second = base.join("子目录").join("示例二.txt");
        fs::write(&first, b"a").unwrap();
        fs::write(&second, b"b").unwrap();
        let data = file_data(&[pidl(&first).unwrap(), pidl(&second).unwrap()]).unwrap();
        let jpeg=base.join("收件 照片.jpg");
        image::RgbImage::new(2,2).save(&jpeg).unwrap();
        let canonical = fs::canonicalize(&jpeg).unwrap();
        assert_eq!(shell_path(&canonical), HSTRING::from(jpeg.as_os_str()));
        let raw_result = parse_shell_pidl(&HSTRING::from(canonical.as_os_str()));
        eprintln!("Raw canonical path Shell error: {:?}", raw_result.err());
        let single = file_data(&[pidl(&canonical).unwrap()]).unwrap();
        assert_eq!(crate::note_drop::read_files(&single)[0].file_name(),jpeg.file_name());
        fs::remove_file(jpeg).unwrap();
        let format = FORMATETC {
            cfFormat: CF_HDROP.0,
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
            ..Default::default()
        };
        assert!(unsafe { data.QueryGetData(&format) }.is_ok());
        let dropped = crate::note_drop::read_files(&data);
        assert_eq!(dropped.len(), 2);
        assert!(dropped
            .iter()
            .any(|path| path.file_name() == first.file_name()));
        assert!(dropped
            .iter()
            .any(|path| path.file_name() == second.file_name()));
        let utf16 = "拖入速记\r\n保留换行\0".encode_utf16().collect::<Vec<_>>();
        let handle = unsafe { GlobalAlloc(GMEM_MOVEABLE, utf16.len() * 2) }.unwrap();
        let target = unsafe { GlobalLock(handle) }.cast::<u16>();
        assert!(!target.is_null());
        unsafe { std::ptr::copy_nonoverlapping(utf16.as_ptr(), target, utf16.len()) };
        let _ = unsafe { GlobalUnlock(handle) };
        let text_format = FORMATETC {
            cfFormat: CF_UNICODETEXT.0,
            ..format
        };
        let medium = STGMEDIUM {
            tymed: TYMED_HGLOBAL.0 as u32,
            u: STGMEDIUM_0 { hGlobal: handle },
            ..Default::default()
        };
        unsafe { data.SetData(&text_format, &medium, true) }.unwrap();
        assert_eq!(
            crate::note_drop::read_text(&data).as_deref(),
            Some("拖入速记\n保留换行")
        );
        assert_eq!(availability(&first), "ready");
        assert_eq!(availability(&base.join("不存在.txt")), "missing");
    }

    #[test]
    fn history_searches_full_text_and_keeps_favorites_after_limit_and_reload() {
        let mut db = Database::default();
        db.clips = (0..202)
            .map(|id| ClipItem {
                id,
                pinned: id == 201,
                width: 0,
                height: 0,
                text: Some(format!("{} 已保存-{id}", "前".repeat(180))),
                note: if id == 201 {
                    "特别备注".into()
                } else {
                    String::new()
                },
            })
            .collect();
        bounded(&mut db.clips, 200, |row| row.pinned);
        let bytes = serde_json::to_vec(&db).unwrap();
        let restored = serde_json::from_slice::<Database>(&bytes).unwrap();
        let rows = clip_rows(&restored, "");
        assert_eq!(rows.len(), 201);
        assert_eq!(rows[0].id, 201);
        assert!(rows[0].preview.as_ref().unwrap().chars().count() <= 120);
        assert_eq!(clip_rows(&restored, "已保存-201")[0].id, 201);
        assert_eq!(clip_rows(&restored, "特别备注")[0].id, 201);
        assert!(!restored.preferences.record);
    }

    #[test]
    fn rgba_storage_keeps_alpha() {
        use image::ImageEncoder;
        let original =
            image::RgbaImage::from_raw(2, 1, vec![10, 20, 30, 0, 100, 200, 255, 127]).unwrap();
        let mut bytes = Vec::new();
        image::codecs::png::PngEncoder::new(&mut bytes)
            .write_image(original.as_raw(), 2, 1, image::ExtendedColorType::Rgba8)
            .unwrap();
        let restored = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
            .unwrap()
            .into_rgba8();
        assert_eq!(restored, original);
    }
    #[test]
    fn metadata_size_distinguishes_empty_file_and_folder() {
        let base=std::env::temp_dir().join(format!("island-size-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&base).unwrap();
        let file=base.join("empty.txt");fs::write(&file,b"").unwrap();
        assert_eq!(inspect_path(&file),("ready",Some(false),Some(0)));
        fs::write(&file,b"12345").unwrap();assert_eq!(inspect_path(&file).2,Some(5));
        assert_eq!(inspect_path(&base),("ready",Some(true),None));
        assert_eq!(inspect_path(&base.join("missing.txt")).2,None);
        fs::remove_file(&file).unwrap();fs::remove_dir(&base).unwrap();
    }

}
