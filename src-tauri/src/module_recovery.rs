use crate::{bundled_plugins, library, mail::MailStore, plugins::PluginStore};
use serde::Serialize;
use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

pub struct ModuleRecovery {
    pub root: PathBuf,
    pub installed: bool,
    gate: Mutex<()>,
    issues: Mutex<Vec<Issue>>,
}
#[derive(Clone, Serialize)]
struct Issue {
    module: &'static str,
    message: String,
}
#[derive(Serialize)]
pub struct Health {
    issues: Vec<Issue>,
    pending_credentials: usize,
}

impl ModuleRecovery {
    pub fn new(root: PathBuf, installed: bool) -> Self {
        Self {
            root,
            installed,
            gate: Mutex::new(()),
            issues: Mutex::new(Vec::new()),
        }
    }
}

pub fn initialize(app: &AppHandle) -> Result<(), String> {
    let recovery = app.state::<ModuleRecovery>();
    let _guard = recovery.gate.lock().map_err(|_| "数据恢复状态不可用。")?;
    let mut issues = Vec::new();
    let data = &recovery.root;
    if app.try_state::<library::Shared>().is_none() {
        match library::initialize(data.join("library")) {
            Ok(value) => {
                library::recover_phone_receipts(&value);
                app.manage(value);
            }
            Err(message) if message == library::INSTANCE_IN_USE => return Err(message),
            Err(message) => issues.push(Issue {
                module: "文件中转与剪贴板",
                message,
            }),
        }
    }
    if app.try_state::<PluginStore>().is_none() {
        match PluginStore::open(data.join("plugins.json")) {
            Ok(value) => {
                app.manage(value);
            }
            Err(message) => issues.push(Issue {
                module: "插件",
                message,
            }),
        }
    }
    if app.try_state::<MailStore>().is_none() {
        match MailStore::open(data.join("mail-accounts.json")) {
            Ok(value) => {
                app.manage(value);
            }
            Err(message) => issues.push(Issue {
                module: "邮箱",
                message,
            }),
        }
    }
    if let Some(plugins) = app.try_state::<PluginStore>() {
        if recovery.installed {
            if let Some(library) = app.try_state::<library::Shared>() {
                let seed = plugins.retire_bundled_countdown().and_then(|_| {
                    let resources = app.path().resource_dir().map_err(|e| e.to_string())?;
                    bundled_plugins::initialize(data, &resources, &plugins, &library)
                });
                if let Err(message) = seed {
                    issues.push(Issue {
                        module: "随附插件",
                        message,
                    });
                } else if let Some(parent) = data.parent() {
                    let _ = std::fs::remove_file(parent.join("seed-bundled-plugins"));
                }
            }
        }
        if let Some(mail) = app.try_state::<MailStore>() {
            mail.set_enabled(plugins.mail_enabled());
        }
    }
    *recovery.issues.lock().map_err(|_| "数据恢复状态不可用。")? = issues;
    Ok(())
}

fn health(app: &AppHandle) -> Result<Health, String> {
    let recovery = app.state::<ModuleRecovery>();
    let issues = recovery
        .issues
        .lock()
        .map_err(|_| "数据恢复状态不可用。")?
        .clone();
    let pending_credentials = app
        .try_state::<MailStore>()
        .map_or(0, |mail| mail.pending_cleanup());
    Ok(Health {
        issues,
        pending_credentials,
    })
}
#[tauri::command]
pub async fn module_recovery(window: WebviewWindow, action: String) -> Result<Health, String> {
    if window.label() != "settings" {
        return Err("此操作仅在设置窗口可用。".into());
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        match action.as_str() {
            "status" => {}
            "retry" => {
                initialize(&app)?;
                if let Some(mail) = app.try_state::<MailStore>() {
                    mail.retry_cleanup()?;
                }
                for event in [
                    "island-plugins",
                    "island-translation-plugin",
                    "island-bundles-changed",
                    "island-modules-recovered",
                ] {
                    let _ = app.emit(event, ());
                }
            }
            "open" => {
                let recovery = app.state::<ModuleRecovery>();
                let folder = recovery.root.to_str().ok_or("数据目录不可用。")?;
                use windows::{
                    core::{w, HSTRING, PCWSTR},
                    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
                };
                let path = HSTRING::from(folder);
                let result = unsafe {
                    ShellExecuteW(
                        None,
                        w!("open"),
                        &path,
                        PCWSTR::null(),
                        PCWSTR::null(),
                        SW_SHOWNORMAL,
                    )
                };
                if result.0 as isize <= 32 {
                    return Err("无法打开数据目录。".into());
                }
            }
            _ => return Err("未知数据恢复操作。".into()),
        }
        health(&app)
    })
    .await
    .map_err(|e| e.to_string())?
}
