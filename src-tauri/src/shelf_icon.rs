// Historical source: Fly Island (flyl1u and contributors, GPL-3.0), see THIRD_PARTY_NOTICES.
// 6.1.8 implementation: render an owned Shell icon onto two opaque GDI canvases.
use std::{ffi::c_void, mem::size_of};
use windows::{core::PCWSTR, Win32::{
    Graphics::Gdi::{CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush,
        SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ},
    Storage::FileSystem::FILE_ATTRIBUTE_NORMAL,
    UI::{Controls::{IImageList, ILD_TRANSPARENT},
        Shell::{SHGetFileInfoW, SHGetImageList, SHFILEINFOW, SHGFI_SYSICONINDEX,
            SHGFI_USEFILEATTRIBUTES, SHIL_EXTRALARGE},
        WindowsAndMessaging::{DestroyIcon, DrawIconEx, HICON, DI_NORMAL}},
    System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED},
}};

pub(crate) struct IconPixels {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) rgba: Vec<u8>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ShellIconSource { Item, FileType }

struct Apartment(bool);
impl Drop for Apartment {
    fn drop(&mut self) { if self.0 { unsafe { CoUninitialize() } } }
}
struct OwnedIcon(HICON);
impl Drop for OwnedIcon {
    fn drop(&mut self) { let _ = unsafe { DestroyIcon(self.0) }; }
}

pub(crate) fn shell_icon(path: &str, source: ShellIconSource) -> Option<IconPixels> {
    if path.contains('\0') { return None; }
    let _apartment = Apartment(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok());
    let name: Vec<_> = path.encode_utf16().chain([0]).collect();
    let mut flags = SHGFI_SYSICONINDEX;
    if source == ShellIconSource::FileType { flags |= SHGFI_USEFILEATTRIBUTES; }
    let mut info = SHFILEINFOW::default();
    if unsafe { SHGetFileInfoW(PCWSTR(name.as_ptr()), FILE_ATTRIBUTE_NORMAL, Some(&mut info),
        size_of::<SHFILEINFOW>() as u32, flags) } == 0 { return None; }
    let list: IImageList = unsafe { SHGetImageList(SHIL_EXTRALARGE as i32) }.ok()?;
    let mut width = 0;
    let mut height = 0;
    unsafe { list.GetIconSize(&mut width, &mut height) }.ok()?;
    if !(1..=256).contains(&width) || !(1..=256).contains(&height) { return None; }
    let raw = unsafe { list.GetIcon(info.iIcon, ILD_TRANSPARENT.0) }.ok()?;
    if raw.is_invalid() { return None; }
    let icon = OwnedIcon(raw);
    let dark = render(&icon, width, height, 0)?;
    let light = render(&icon, width, height, 255)?;
    Some(IconPixels { width: width as u32, height: height as u32, rgba: recover_rgba(&dark, &light) })
}

// DrawIconEx applies either alpha blending or the legacy AND/XOR mask.
// The difference between the two backgrounds recovers coverage for both ordinary formats.
fn render(icon: &OwnedIcon, width: i32, height: i32, background: u8) -> Option<Vec<u8>> {
    let dc = unsafe { CreateCompatibleDC(None) };
    if dc.is_invalid() { return None; }
    let result = (|| {
        let header = BITMAPINFO { bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height,
            biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default()
        }, ..Default::default() };
        let mut address: *mut c_void = std::ptr::null_mut();
        let bitmap = unsafe { CreateDIBSection(Some(dc), &header, DIB_RGB_COLORS, &mut address, None, 0) }.ok()?;
        let object = HGDIOBJ(bitmap.0);
        let previous = unsafe { SelectObject(dc, object) };
        let rendered = if previous.is_invalid() || address.is_null() { None } else {
            let length = width as usize * height as usize * 4;
            let pixels = unsafe { std::slice::from_raw_parts_mut(address.cast::<u8>(), length) };
            pixels.fill(background);
            let drawn = unsafe { DrawIconEx(dc, 0, 0, icon.0, width, height, 0, None, DI_NORMAL) }.is_ok();
            let flushed = unsafe { GdiFlush() }.as_bool();
            let copy = (drawn && flushed).then(|| pixels.to_vec());
            copy
        };
        if !previous.is_invalid() { unsafe { SelectObject(dc, previous); } }
        let _ = unsafe { DeleteObject(object) };
        rendered
    })();
    let _ = unsafe { DeleteDC(dc) };
    result
}

fn recover_rgba(black: &[u8], white: &[u8]) -> Vec<u8> {
    let mut result = Vec::with_capacity(black.len());
    for (dark, light) in black.chunks_exact(4).zip(white.chunks_exact(4)) {
        let difference = (0..3).map(|i| i32::from(light[i]) - i32::from(dark[i])).sum::<i32>();
        let alpha = (255 - ((difference + 1) / 3)).clamp(0, 255);
        for index in [2, 1, 0] {
            result.push(if alpha == 0 { 0 } else { ((i32::from(dark[index]) * 255 + alpha / 2) / alpha).min(255) as u8 });
        }
        result.push(alpha as u8);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovers_coverage_and_straight_color() {
        assert_eq!(recover_rgba(&[0,0,0,0, 0,0,128,0, 40,50,60,0], &[255,255,255,0, 127,127,255,0, 40,50,60,0]),
            [0,0,0,0, 255,0,0,128, 60,50,40,255]);
    }
    #[test]
    fn repeated_shell_render_releases_gdi_resources() {
        use windows::Win32::System::Threading::{GetCurrentProcess, GetGuiResources, GR_GDIOBJECTS};
        let load=|| shell_icon("file.txt",ShellIconSource::FileType).expect("Generic file type icon");
        let icon = load();
        assert_eq!(icon.rgba.len(), (icon.width * icon.height * 4) as usize);
        assert!(icon.rgba.chunks_exact(4).any(|p| p[3] > 0));
        drop(icon);
        let count=|| unsafe { GetGuiResources(GetCurrentProcess(),GR_GDIOBJECTS) };
        let before=count();
        for _ in 0..60 { drop(load()); }
        let after=count();
        assert!(after<=before+4,"GDI objects grew from {before} to {after}");
    }
    fn assert_icon(path: &str, kind: ShellIconSource) {
        let icon = shell_icon(path, kind).unwrap_or_else(|| panic!("Shell icon unavailable for {path}"));
        assert_eq!(icon.rgba.len(), (icon.width * icon.height * 4) as usize);
        assert!(icon.rgba.chunks_exact(4).any(|p| p[3] > 0), "Empty icon for {path}");
    }
    #[test]
    #[ignore = "Requires an interactive Windows desktop with Explorer and registered PNG/LNK icon providers"]
    fn shell_type_and_explorer_icons() {
        let explorer = std::env::var("WINDIR").unwrap() + r"\explorer.exe";
        for (path, kind) in [(r"C:\missing\测试.txt", ShellIconSource::FileType),
            (&explorer, ShellIconSource::Item), (r"C:\missing\测试.png", ShellIconSource::FileType),
            (r"C:\missing\测试.lnk", ShellIconSource::FileType)] {
            assert_icon(path, kind);
        }
    }
}
