use std::{fs, path::{Path, PathBuf}, sync::{Mutex, MutexGuard}};
use serde::Serialize;
use tauri::{Emitter, Manager, WebviewWindow};
use crate::{library, phone_package, plugins::PluginStore, translation_plugin};

static CHANGE: Mutex<()> = Mutex::new(());
pub(crate) fn lock() -> Result<MutexGuard<'static, ()>, String> {
    CHANGE.lock().map_err(|_| "随附插件状态不可用。".into())
}

struct Bundle { id: &'static str, name: &'static str, manifest: Option<&'static str> }
const PHONE: &str = "island.phone-transfer";
const TRANSLATION: &str = "island.translation";
const NOTES:&str="island.quick-notes";
const TRAFFIC: &str = "afloat-tools.network-traffic";
const BUNDLES: [Bundle; 8] = [
    Bundle { id: "island.pomodoro", name: "番茄钟", manifest: Some(include_str!("../../Island-Rebuild-Pomodoro.island-plugin.json")) },
    Bundle { id: "island.messages", name: "消息", manifest: Some(include_str!("../../Island-Rebuild-Messages.island-plugin.json")) },
    Bundle { id: "island.mail", name: "邮箱", manifest: Some(include_str!("../../Island-Rebuild-Mail.island-plugin.json")) },
    Bundle { id: PHONE, name: "手机互传", manifest: Some(include_str!("../../Island-Rebuild-Phone-Transfer.island-plugin.json")) },
    Bundle { id: TRANSLATION, name: "DeepSeek 翻译", manifest: None },
    Bundle { id: NOTES, name: "速记", manifest: Some(r#"{"schemaVersion":1,"id":"island.quick-notes","name":"速记","version":"1.0.0","page":"quick-notes","author":"Afloat Island","description":"随手记下文字和图片。"}"#) },
    Bundle { id: TRAFFIC, name: "网络流量", manifest: Some(include_str!("../../release-resources/afloat-tools.network-traffic-1.1.1.island-plugin")) },
    Bundle { id: "afloat-tools.link-collector", name: "链接收集", manifest: Some(include_str!("../../release-resources/Afloat-Link-Collector-1.0.17.island-plugin")) },
];
fn folder(root: &Path) -> PathBuf { root.join("bundled-plugin-state") }
fn record(root: &Path, id: &str, state: &str) -> Result<(), String> {
    let dir = folder(root);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let temp = dir.join(format!("{id}.pending"));
    fs::write(&temp, state).map_err(|e| e.to_string())?;
    phone_package::publish(&temp, &dir.join(id))
}
fn read(root: &Path, id: &str) -> Result<String, String> {
    match fs::read_to_string(folder(root).join(id)) {
        Ok(state) => Ok(state),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(e.to_string()),
    }
}
pub(crate) fn mark_removed(root: &Path, id: &str) -> Result<(), String> {
    if BUNDLES.iter().any(|bundle| bundle.id == id) { record(root, id, "removed")?; }
    Ok(())
}
fn ready(root: &Path, store: &PluginStore, id: &str) -> Result<bool, String> {
    match id {
        NOTES => store.has_quick_notes(),
        TRANSLATION => Ok(translation_plugin::package(root)?.is_some()),
        PHONE => Ok(store.has_bundled(id)? && phone_package::installed(root)?.is_some()),
        _ => store.has_bundled(id),
    }
}
fn restore(root: &Path, resources: &Path, store: &PluginStore, library: &library::Shared, bundle: &Bundle) -> Result<(), String> {
    record(root, bundle.id, "pending")?;
    let result = (|| -> Result<(), String> {
        let resources = resources.join("bundled-plugins");
        match bundle.id {
            PHONE => phone_package::seed_bundled(root, &resources.join("phone.island-plugin"), library.clone())?,
            TRANSLATION => translation_plugin::seed_bundled(root, &resources.join("translation.island-plugin"))?,
            _ => (),
        }
        if let Some(source) = bundle.manifest { store.add_bundled(source)?; }
        Ok(())
    })();
    match result {
        Ok(()) => record(root, bundle.id, "installed"),
        Err(error) => {
            record(root, bundle.id, &format!("failed:{error}"))
                .map_err(|state_error| format!("{error}（记录失败：{state_error}）"))?;
            Err(error)
        }
    }
}
pub(crate) fn initialize(root: &Path, resources: &Path, store: &PluginStore, library: &library::Shared) -> Result<(), String> {
    let _guard = lock()?;
    let mut errors = Vec::new();
    for bundle in &BUNDLES {
        let result = (|| {
            if read(root, bundle.id)? == "removed" { return Ok(()); }
            if matches!(bundle.id, "afloat-tools.link-collector" | TRAFFIC) { store.upgrade_stock_page(bundle.manifest.ok_or("缺少随附页面插件")?)?; }
            if ready(root, store, bundle.id).unwrap_or(false) {
                return Ok(());
            }
            restore(root, resources, store, library, bundle)
        })();
        if let Err(error) = result {
            errors.push(format!("{}：{error}", bundle.name));
        }
    }
    if errors.is_empty() { Ok(()) } else { Err(errors.join("\n")) }
}
#[derive(Serialize)]
pub(crate) struct Issue { id: &'static str, name: &'static str, state: &'static str, error: Option<String> }
#[tauri::command]
pub(crate) fn bundled_status(window: WebviewWindow) -> Result<Vec<Issue>, String> {
    if window.label() != "settings" { return Err("此操作仅在设置窗口可用。".into()); }
    if crate::data_dir::installed_root().is_none() { return Ok(Vec::new()); }
    let root = phone_package::root(&window)?;
    let store = window.try_state::<PluginStore>().ok_or("插件配置不可用，请在设置中重试。")?;
    let _guard = lock()?;
    let mut issues = Vec::new();
    for bundle in &BUNDLES {
        let state = read(&root, bundle.id)?;
        let error = match ready(&root, &store, bundle.id) {
            Ok(true) => continue,
            Err(e) => Some(state.strip_prefix("failed:").map(str::to_owned).unwrap_or(e)),
            _ => state.strip_prefix("failed:").map(str::to_owned),
        };
        let state = if state == "removed" { "removed" } else if error.is_some() { "failed" } else { "missing" };
        issues.push(Issue { id: bundle.id, name: bundle.name, state, error });
    }
    Ok(issues)
}
#[tauri::command]
pub(crate) async fn bundled_restore(window: WebviewWindow, id: String) -> Result<(), String> {
    if window.label() != "settings" { return Err("此操作仅在设置窗口可用。".into()); }
    let root = crate::data_dir::installed_root().ok_or("仅完整安装版支持补装。")?;
    let resources = window.path().resource_dir().map_err(|e| e.to_string())?;
    let bundle = BUNDLES.iter().find(|bundle| bundle.id == id).ok_or("不是随附插件。")?;
    let handle = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock()?;
        let store = handle.try_state::<PluginStore>().ok_or("插件配置不可用，请在设置中重试。")?;
        if !ready(&root, &store, bundle.id).unwrap_or(false) { restore(&root, &resources, &store, &*handle.try_state::<library::Shared>().ok_or("文件中转数据不可用。")?, bundle)?; }
        if let Some(mail)=handle.try_state::<crate::mail::MailStore>(){mail.set_enabled(store.mail_enabled());}
        let _ = handle.emit("island-plugins", ());
        let _ = handle.emit("island-translation-plugin", ());
        let _ = handle.emit("island-bundles-changed", ());
        Ok::<_, String>(())
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_upgrade_and_retry_with_release_packages() {
        let (Some(phone), Some(translation)) = (std::env::var_os("ISLAND_PHONE_TEST_PACKAGE"), std::env::var_os("ISLAND_TRANSLATION_TEST_PACKAGE")) else { return; };
        let base = std::env::temp_dir().join(format!("afloat-bundles-{}", crate::phone_random::random().unwrap()));
        let resources = base.join("resources");
        let bundles = resources.join("bundled-plugins");
        fs::create_dir_all(&bundles).unwrap();
        fs::write(bundles.join("phone.island-plugin"), b"bad package").unwrap();
        fs::copy(translation, bundles.join("translation.island-plugin")).unwrap();
        let data = base.join("data");
        let library = library::initialize(data.join("library")).unwrap();
        let store = PluginStore::open(data.join("plugins.json")).unwrap();
        assert!(initialize(&data, &resources, &store, &library).is_err());
        assert!(read(&data, PHONE).unwrap().starts_with("failed:"));
        for id in ["island.pomodoro", "island.messages", "island.mail", TRANSLATION, NOTES, TRAFFIC, "afloat-tools.link-collector"] {
            assert!(ready(&data, &store, id).unwrap());
        }
        fs::copy(phone, bundles.join("phone.island-plugin")).unwrap();
        initialize(&data, &resources, &store, &library).unwrap();
        assert!(ready(&data, &store, PHONE).unwrap());
        let legacy = base.join("legacy");
        let legacy_lib = crate::library::initialize(legacy.join("library")).unwrap();
        let legacy_store = PluginStore::open(legacy.join("plugins.json")).unwrap();
        legacy_store.add_bundled(BUNDLES[3].manifest.unwrap()).unwrap();
        mark_removed(&legacy, TRAFFIC).unwrap();
        mark_removed(&legacy, TRANSLATION).unwrap();
        initialize(&legacy, &resources, &legacy_store, &legacy_lib).unwrap();
        assert!(ready(&legacy, &legacy_store, PHONE).unwrap());
        assert!(!ready(&legacy, &legacy_store, TRAFFIC).unwrap());
        assert!(!ready(&legacy, &legacy_store, TRANSLATION).unwrap());
        assert!(ready(&legacy, &legacy_store, "island.mail").unwrap());
        restore(&legacy, &resources, &legacy_store, &legacy_lib, &BUNDLES[4]).unwrap();
        assert!(ready(&legacy, &legacy_store, TRANSLATION).unwrap());
        drop((library, legacy_lib));
        fs::remove_dir_all(base).unwrap();
    }
}
