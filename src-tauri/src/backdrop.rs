use tauri::{ipc::Response, WebviewWindow};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
    GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, CAPTUREBLT, DIB_RGB_COLORS, SRCCOPY,
};

#[tauri::command]
pub async fn sample_backdrop(window: WebviewWindow, top: f64, width: f64, height: f64) -> Result<Response, String> {
    if window.label() != "main" || !top.is_finite() || !(0.0..250.0).contains(&top)
        || !(1.0..=900.0).contains(&width) || !(1.0..=700.0).contains(&height)
    {
        return Err("Invalid backdrop area".into());
    }
    let origin = window.inner_position().map_err(|error| error.to_string())?;
    let bounds = window.inner_size().map_err(|error| error.to_string())?;
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let w = (width * scale).round().min(bounds.width as f64) as i32;
    let top = (top * scale).round() as i32;
    let h = (height * scale).round().min(bounds.height as f64 - top as f64) as i32;
    if w <= 0 || h <= 0 || i64::from(w) * i64::from(h) > 4_000_000 {
        return Err("Backdrop exceeds the window".into());
    }
    let x = origin.x + (bounds.width as i32 - w) / 2;
    tauri::async_runtime::spawn_blocking(move || capture(x, origin.y + top, w, h))
        .await.map_err(|error| error.to_string())?.map(Response::new)
}

fn capture(x: i32, y: i32, w: i32, h: i32) -> Result<Vec<u8>, String> {
    let count = w as usize * h as usize * 4;
    let mut bytes = vec![0; 54 + count];
    bytes[0..2].copy_from_slice(b"BM");
    bytes[2..6].copy_from_slice(&((54 + count) as u32).to_le_bytes());
    bytes[10..14].copy_from_slice(&54u32.to_le_bytes());
    bytes[14..18].copy_from_slice(&40u32.to_le_bytes());
    bytes[18..22].copy_from_slice(&w.to_le_bytes());
    bytes[22..26].copy_from_slice(&(-h).to_le_bytes());
    bytes[26..28].copy_from_slice(&1u16.to_le_bytes());
    bytes[28..30].copy_from_slice(&32u16.to_le_bytes());
    let mut format = BITMAPINFO::default();
    format.bmiHeader.biSize = 40;
    format.bmiHeader.biWidth = w;
    format.bmiHeader.biHeight = -h;
    format.bmiHeader.biPlanes = 1;
    format.bmiHeader.biBitCount = 32;
    // SAFETY: Pixel storage is sized for the specified 32-bit DIB. All GDI
    // objects are released on this thread and the former bitmap is reselected.
    let rows = unsafe {
        let screen = GetDC(None);
        if screen.is_invalid() { return Err("Desktop pixels unavailable".into()); }
        let buffer = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let mut rows = 0;
        if !buffer.is_invalid() && !bitmap.is_invalid() {
            let old = SelectObject(buffer, bitmap.into());
            if !old.is_invalid() {
                let copied = BitBlt(buffer, 0, 0, w, h, Some(screen), x, y, SRCCOPY | CAPTUREBLT);
                SelectObject(buffer, old);
                if copied.is_ok() {
                    rows = GetDIBits(screen, bitmap, 0, h as u32,
                        Some(bytes[54..].as_mut_ptr().cast()), &mut format, DIB_RGB_COLORS);
                }
            }
        }
        if !bitmap.is_invalid() { let _ = DeleteObject(bitmap.into()); }
        if !buffer.is_invalid() { let _ = DeleteDC(buffer); }
        ReleaseDC(None, screen);
        rows
    };
    if rows == h { Ok(bytes) } else { Err("Could not sample the desktop".into()) }
}
