use serde::Serialize;
use std::{
    cell::Cell,
    ffi::OsString,
    os::windows::ffi::OsStringExt,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tauri::{Emitter, EventTarget, Manager, WebviewWindow};
use windows::{
    core::{implement, Ref, BOOL},
    Win32::{
        Foundation::{HWND, LPARAM, POINT, POINTL},
        Graphics::Gdi::ScreenToClient,
        System::{
            Com::{IDataObject, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, TYMED_HGLOBAL},
            Memory::{GlobalLock, GlobalSize, GlobalUnlock},
            Ole::{
                IDropTarget, IDropTarget_Impl, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop,
                CF_HDROP, CF_UNICODETEXT, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE,
            },
            SystemServices::MODIFIERKEYS_FLAGS,
        },
        UI::{
            Shell::{DragQueryFileW, HDROP},
            WindowsAndMessaging::EnumChildWindows,
        },
    },
};

#[derive(Clone, Default)]
pub struct TextDrop(Arc<AtomicBool>);
#[tauri::command]
pub fn plugin_text_drop(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Unexpected window".into());
    }
    window
        .state::<TextDrop>()
        .0
        .store(enabled, Ordering::Relaxed);
    Ok(())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    None,
    Files,
    Text,
}

#[derive(Clone, Serialize)]
struct Position {
    x: i32,
    y: i32,
}
#[derive(Clone, Serialize)]
struct FileDrop {
    paths: Vec<PathBuf>,
    position: Position,
}
#[derive(Clone, Serialize)]
struct NoteDrop {
    text: String,
    position: Position,
}

struct Medium(STGMEDIUM);
impl Drop for Medium {
    fn drop(&mut self) {
        unsafe { ReleaseStgMedium(&mut self.0) }
    }
}
fn format(kind: Kind) -> FORMATETC {
    FORMATETC {
        cfFormat: if kind == Kind::Text {
            CF_UNICODETEXT.0
        } else {
            CF_HDROP.0
        },
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
        ..Default::default()
    }
}

pub(crate) fn read_files(data: &IDataObject) -> Vec<PathBuf> {
    let Ok(medium) = (unsafe { data.GetData(&format(Kind::Files)) }) else {
        return Vec::new();
    };
    let medium = Medium(medium);
    if medium.0.tymed != TYMED_HGLOBAL.0 as u32 {
        return Vec::new();
    }
    let drop = HDROP(unsafe { medium.0.u.hGlobal }.0);
    let count = unsafe { DragQueryFileW(drop, u32::MAX, None) }.min(100);
    (0..count)
        .filter_map(|i| {
            let size = unsafe { DragQueryFileW(drop, i, None) };
            if size == 0 || size > 32_767 {
                return None;
            }
            let mut buffer = vec![0; size as usize + 1];
            let length = unsafe { DragQueryFileW(drop, i, Some(&mut buffer)) };
            (length != 0).then(|| PathBuf::from(OsString::from_wide(&buffer[..length as usize])))
        })
        .collect()
}

pub(crate) fn read_text(data: &IDataObject) -> Option<String> {
    let medium = Medium(unsafe { data.GetData(&format(Kind::Text)) }.ok()?);
    if medium.0.tymed != TYMED_HGLOBAL.0 as u32 {
        return None;
    }
    let handle = unsafe { medium.0.u.hGlobal };
    let len = unsafe { GlobalSize(handle) } / 2;
    if len == 0 || len > 1_000_000 {
        return None;
    }
    let ptr = unsafe { GlobalLock(handle) }.cast::<u16>();
    if ptr.is_null() {
        return None;
    }
    let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
    let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
    let text = String::from_utf16_lossy(&slice[..end]).replace("\r\n", "\n");
    let _ = unsafe { GlobalUnlock(handle) };
    (!text.is_empty()).then_some(text)
}

#[implement(IDropTarget)]
struct DropReceiver {
    window: WebviewWindow,
    root: HWND,
    enabled: TextDrop,
    kind: Cell<Kind>,
}
impl DropReceiver {
    fn point(&self, point: &POINTL) -> Position {
        let mut result = POINT {
            x: point.x,
            y: point.y,
        };
        let _ = unsafe { ScreenToClient(self.root, &mut result) };
        Position {
            x: result.x,
            y: result.y,
        }
    }
    fn emit(&self, event: &str, value: impl Serialize + Clone) {
        let _ = self
            .window
            .emit_to(EventTarget::webview("main"), event, value);
    }
}
#[allow(non_snake_case)]
impl IDropTarget_Impl for DropReceiver_Impl {
    fn DragEnter(
        &self,
        data: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        point: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let mut kind = Kind::None;
        if let Some(data) = data.as_ref() {
            if unsafe { data.QueryGetData(&format(Kind::Files)) }.is_ok() {
                let paths = read_files(data);
                if !paths.is_empty() {
                    kind = Kind::Files;
                    self.emit(
                        "tauri://drag-enter",
                        FileDrop {
                            paths,
                            position: self.point(point),
                        },
                    );
                }
            } else if self.enabled.0.load(Ordering::Relaxed)
                && unsafe { data.QueryGetData(&format(Kind::Text)) }.is_ok()
            {
                kind = Kind::Text;
                self.emit("island-text-hover", self.point(point));
            }
        }
        self.kind.set(kind);
        unsafe {
            *effect = if kind == Kind::None {
                DROPEFFECT_NONE
            } else {
                DROPEFFECT_COPY
            }
        };
        Ok(())
    }
    fn DragOver(
        &self,
        _keys: MODIFIERKEYS_FLAGS,
        point: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        if self.kind.get() == Kind::Text { self.emit("island-text-hover", self.point(point)); }
        unsafe {
            *effect = if self.kind.get() == Kind::None {
                DROPEFFECT_NONE
            } else {
                DROPEFFECT_COPY
            }
        };
        Ok(())
    }
    fn DragLeave(&self) -> windows::core::Result<()> {
        match self.kind.replace(Kind::None) {
            Kind::Files => self.emit("tauri://drag-leave", ()),
            Kind::Text => self.emit("island-text-leave", ()),
            _ => (),
        }
        Ok(())
    }
    fn Drop(
        &self,
        data: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        point: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        unsafe { *effect = DROPEFFECT_NONE };
        let kind = self.kind.replace(Kind::None);
        if let Some(data) = data.as_ref() {
            match kind {
                Kind::Files => {
                    let paths = read_files(data);
                    if paths.is_empty() {
                        self.emit("tauri://drag-leave", ());
                    } else {
                        self.emit(
                            "tauri://drag-drop",
                            FileDrop {
                                paths,
                                position: self.point(point),
                            },
                        );
                        unsafe { *effect = DROPEFFECT_COPY };
                    }
                }
                Kind::Text if self.enabled.0.load(Ordering::Relaxed) => {
                    if let Some(text) = read_text(data) {
                        self.emit(
                            "island-note-drop",
                            NoteDrop {
                                text,
                                position: self.point(point),
                            },
                        );
                        unsafe { *effect = DROPEFFECT_COPY };
                    }
                }
                _ => {}
            }
        }
        if kind == Kind::Text { self.emit("island-text-leave", ()); }
        Ok(())
    }
}
struct Registration {
    window: WebviewWindow,
    root: HWND,
    enabled: TextDrop,
}
unsafe extern "system" fn register_child(hwnd: HWND, context: LPARAM) -> BOOL {
    let ctx = unsafe { &*(context.0 as *const Registration) };
    let target: IDropTarget = DropReceiver {
        window: ctx.window.clone(),
        root: ctx.root,
        enabled: ctx.enabled.clone(),
        kind: Cell::new(Kind::None),
    }
    .into();
    let _ = unsafe { RevokeDragDrop(hwnd) };
    let _ = unsafe { RegisterDragDrop(hwnd, &target) };
    true.into()
}
pub fn install(window: &WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let native = hwnd.0 as isize;
    let app = window.clone();
    let enabled = window.state::<TextDrop>().inner().clone();
    let _ = window.with_webview(move |_| {
        let root = HWND(native as _);
        let ctx = Registration {
            window: app,
            root,
            enabled,
        };
        let pointer = LPARAM((&ctx as *const Registration) as isize);
        unsafe {
            let _ = register_child(root, pointer);
            let _ = EnumChildWindows(Some(root), Some(register_child), pointer);
        }
    });
}
