use std::{fs, path::{Path, PathBuf}, sync::{Mutex, MutexGuard}};
use serde::Serialize;
use tauri::{Emitter, Manager, WebviewWindow};
use crate::{library, phone_package, plugins::PluginStore, translation_plugin};

static CHANGE: Mutex<()> = Mutex::new(());
pub(crate) fn lock() -> Result<MutexGuard<'static, ()>, String> {
    CHANGE.lock().map_err(|_| "随附插件状态不可用。".into())
}

pub(crate) fn newer(candidate: &str, installed: &str) -> bool {
    fn parts(value: &str) -> Option<[u32; 3]> {
        let numbers: Vec<u32> = value.split('.').map(str::parse).collect::<Result<_, _>>().ok()?;
        numbers.try_into().ok()
    }
    matches!((parts(candidate), parts(installed)), (Some(a), Some(b)) if a > b)
}

pub(crate) type Upgrade = Option<(String, String)>;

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
pub(crate) fn mark_installed(root: &Path, id: &str) -> Result<(), String> {
    if BUNDLES.iter().any(|bundle| bundle.id == id) { record(root, id, "installed")?; }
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
    let previous = read(root, bundle.id)?;
    record(root, bundle.id, "pending")?;
    let result = (|| -> Result<Upgrade, String> {
        let resources = resources.join("bundled-plugins");
        let native_upgrade = match bundle.id {
            PHONE => phone_package::seed_bundled(root, &resources.join("phone.island-plugin"), library.clone())?,
            TRANSLATION => translation_plugin::seed_bundled(root, &resources.join("translation.island-plugin"))?,
            _ => None,
        };
        let manifest_upgrade = if let Some(source) = bundle.manifest {
            let changed = store.upgrade_stock_page(source)?;
            if !ready(root, store, bundle.id).unwrap_or(false) || bundle.id == PHONE && !store.has_bundled(PHONE)? {
                store.add_bundled(source)?;
            }
            changed
        } else { None };
        Ok(native_upgrade.or(manifest_upgrade))
    })();
    match result {
        Ok(Some((from, to))) => record(root, bundle.id, &format!("updated:{from} → {to}")),
        Ok(None) => record(root, bundle.id, if previous.starts_with("updated:") { &previous } else { "installed" }),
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
    Ok(status_entries(&root, &store))
}
fn status_entries(root: &Path, store: &PluginStore) -> Vec<Issue> {
    let mut issues = Vec::new();
    for bundle in &BUNDLES {
        let state = match read(root, bundle.id) {
            Ok(state) => state,
            Err(error) => { issues.push(Issue { id: bundle.id, name: bundle.name, state: "failed", error: Some(error) }); continue; }
        };
        if state == "removed" { continue; }
        if let Some(error) = state.strip_prefix("failed:") {
            issues.push(Issue { id: bundle.id, name: bundle.name, state: "failed", error: Some(error.to_owned()) });
            continue;
        }
        match ready(root, store, bundle.id) {
            Ok(true) => {
                if let Some(versions) = state.strip_prefix("updated:") {
                    issues.push(Issue { id: bundle.id, name: bundle.name, state: "updated", error: Some(versions.to_owned()) });
                }
            }
            Ok(false) => issues.push(Issue { id: bundle.id, name: bundle.name, state: "missing", error: None }),
            Err(error) => issues.push(Issue { id: bundle.id, name: bundle.name, state: "failed", error: Some(error) }),
        }
    }
    issues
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
        let result = restore(&root, &resources, &store, &*handle.try_state::<library::Shared>().ok_or("文件中转数据不可用。")?, bundle);
        if let Some(mail)=handle.try_state::<crate::mail::MailStore>(){mail.set_enabled(store.mail_enabled());}
        let _ = handle.emit("island-plugins", ());
        let _ = handle.emit("island-translation-plugin", ());
        let _ = handle.emit("island-phone-package", ());
        let _ = handle.emit("island-bundles-changed", ());
        result
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_order_is_numeric_and_strict() {
        assert!(newer("1.0.10","1.0.9"));
        assert!(!newer("1.0.5","1.0.5"));
        assert!(!newer("1.0.4","1.0.5"));
        assert!(!newer("1.0","1.0.5"));
    }

    #[test]
    fn bundled_native_upgrade_keeps_old_on_failure_and_preserves_preferences() {
        let (Some(old_phone), Some(new_phone), Some(old_translation), Some(new_translation)) = (
            std::env::var_os("ISLAND_OLD_PHONE_TEST_PACKAGE"), std::env::var_os("ISLAND_PHONE_TEST_PACKAGE"),
            std::env::var_os("ISLAND_OLD_TRANSLATION_TEST_PACKAGE"), std::env::var_os("ISLAND_TRANSLATION_TEST_PACKAGE")
        ) else { return; };
        let base=std::env::temp_dir().join(format!("afloat-upgrade-{}",crate::phone_random::random().unwrap()));
        let resources=base.join("resources");
        let bundles=resources.join("bundled-plugins");
        fs::create_dir_all(&bundles).unwrap();
        let phone_file=bundles.join("phone.island-plugin");
        let translation_file=bundles.join("translation.island-plugin");
        fs::copy(&old_phone,&phone_file).unwrap();
        fs::copy(&old_translation,&translation_file).unwrap();
        let data=base.join("data");
        let library=library::initialize(data.join("library")).unwrap();
        let store=PluginStore::open(data.join("plugins.json")).unwrap();
        initialize(&data,&resources,&store,&library).unwrap();
        let phone_version=||phone_package::installed(&data).unwrap().unwrap().version;
        let translation_version=||translation_plugin::package(&data).unwrap().unwrap().version;
        assert_eq!(phone_version(),"1.0.4");
        assert_eq!(translation_version(),"1.0.1");
        fs::write(data.join("translation-plugin.disabled"),b"1").unwrap();
        fs::write(data.join("translation-consent.revoked"),b"1").unwrap();
        let plugin_path=data.join("plugins.json");
        let mut rows:serde_json::Value=serde_json::from_slice(&fs::read(&plugin_path).unwrap()).unwrap();
        let phone_row=rows.as_array_mut().unwrap().iter_mut().find(|row|row["manifest"]["id"]==PHONE).unwrap();
        phone_row["enabled"]=serde_json::json!(false);
        phone_row["heightTier"]=serde_json::json!(5);
        phone_row["widthTier"]=serde_json::json!(3);
        fs::write(&plugin_path,serde_json::to_vec(&rows).unwrap()).unwrap();
        let store=PluginStore::open(plugin_path.clone()).unwrap();
        let before=fs::read(&plugin_path).unwrap();
        let old_active=fs::read(data.join("phone-plugin-v1/active.island-plugin")).unwrap();
        let old_exe=phone_package::session_worker(&data,&phone_package::installed(&data).unwrap().unwrap()).unwrap();
        let old_exe_bytes=fs::read(&old_exe).unwrap();
        fs::copy(&new_phone,&phone_file).unwrap();
        fs::copy(&new_translation,&translation_file).unwrap();
        {
            let _busy=crate::phone_worker_host::start_busy_test_worker(&old_exe,data.join("phone-received"),library.clone()).unwrap();
            assert!(initialize(&data,&resources,&store,&library).is_err());
            assert!(read(&data,PHONE).unwrap().starts_with("failed:"));
            assert_eq!(phone_version(),"1.0.4");
            assert_eq!(translation_version(),"1.0.3");
            assert!(status_entries(&data,&store).iter().any(|i|i.id==PHONE&&i.state=="failed"));
        }
        let mut tampered:serde_json::Value=serde_json::from_slice(&fs::read(&new_phone).unwrap()).unwrap();
        tampered["signature"]=serde_json::json!("AAAAAAAA");
        fs::write(&phone_file,serde_json::to_vec(&tampered).unwrap()).unwrap();
        assert!(initialize(&data,&resources,&store,&library).is_err());
        assert_eq!(fs::read(data.join("phone-plugin-v1/active.island-plugin")).unwrap(),old_active);
        assert_eq!(fs::read(&old_exe).unwrap(),old_exe_bytes);
        assert!(read(&data,PHONE).unwrap().starts_with("failed:"));
        fs::copy(&new_phone,&phone_file).unwrap();
        {
            use std::os::windows::fs::OpenOptionsExt;
            // Allow reads while preventing replacement of the active package on Windows.
            let locked=fs::OpenOptions::new().read(true).share_mode(3).open(data.join("phone-plugin-v1/active.island-plugin")).unwrap();
            assert!(initialize(&data,&resources,&store,&library).is_err());
            assert_eq!(phone_version(),"1.0.4");
            assert!(status_entries(&data,&store).iter().any(|i|i.id==PHONE&&i.state=="failed"));
            drop(locked);
        }
        initialize(&data,&resources,&store,&library).unwrap();
        assert_eq!(phone_version(),"1.0.5");
        assert_eq!(translation_version(),"1.0.3");
        assert_eq!(read(&data,PHONE).unwrap(),"updated:1.0.4 → 1.0.5");
        assert!(status_entries(&data,&store).iter().any(|i|i.id==PHONE&&i.state=="updated"));
        assert!(data.join("translation-plugin.disabled").is_file());
        assert!(data.join("translation-consent.revoked").is_file());
        assert_eq!(fs::read(&plugin_path).unwrap(),before);
        assert_eq!(fs::read(&old_exe).unwrap(),old_exe_bytes);
        let installed=phone_package::installed(&data).unwrap().unwrap();
        assert_eq!(phone_package::session_worker(&data,&installed).unwrap(),old_exe);
        assert_eq!(fs::read(&old_exe).unwrap(),installed.worker);
        let active=data.join("phone-plugin-v1/active.island-plugin");
        let timestamp=fs::metadata(&active).unwrap().modified().unwrap();
        initialize(&data,&resources,&store,&library).unwrap();
        assert_eq!(fs::metadata(&active).unwrap().modified().unwrap(),timestamp);
        fs::copy(&old_phone,&phone_file).unwrap();
        fs::copy(&old_translation,&translation_file).unwrap();
        initialize(&data,&resources,&store,&library).unwrap();
        assert_eq!(phone_version(),"1.0.5");
        assert_eq!(translation_version(),"1.0.3");
        assert_eq!(fs::metadata(&active).unwrap().modified().unwrap(),timestamp);
        drop(library);
        fs::remove_dir_all(base).unwrap();
    }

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
