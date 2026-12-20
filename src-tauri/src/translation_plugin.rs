use std::{fs,io::{BufRead,BufReader,Read,Write},os::windows::process::CommandExt,path::{Path,PathBuf},process::{Command,Stdio},sync::{Mutex,mpsc,atomic::{AtomicU64,Ordering}},time::Duration};
use serde_json::{Value,json};
use tauri::{Emitter,WebviewWindow};
const ID:&str="island.translation";
static CHANGE:Mutex<()>=Mutex::new(());
static BUSY:Mutex<()>=Mutex::new(());
static PRIVACY_REVISION:AtomicU64=AtomicU64::new(0);

fn active(root:&Path)->PathBuf{root.join("translation-plugin.island-plugin")}
pub(crate) fn package(root:&Path)->Result<Option<crate::phone_package::VerifiedPackage>,String>{
    let file=match fs::File::open(active(root)){Ok(v)=>v,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(e)=>return Err(e.to_string())};
    let mut bytes=Vec::new();file.take(64*1024*1024+1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    crate::phone_package::verify_for(&bytes,ID).map(Some)
}
fn credential()->Result<keyring_core::Entry,String>{
    static INIT:std::sync::LazyLock<Result<(),keyring_core::Error>>=std::sync::LazyLock::new(||{
        keyring_core::set_default_store(windows_native_keyring_store::Store::new()?);Ok(())
    });
    INIT.as_ref().map_err(|_|"无法访问 Windows 凭据管理器。")?;
    keyring_core::Entry::new("Island Rebuild Translation","deepseek").map_err(|_|"无法访问 Windows 凭据管理器。".into())
}
fn verify_key_removed()->Result<(),String>{
    let entry=credential()?;
    match entry.delete_credential(){
        Ok(())|Err(keyring_core::Error::NoEntry)=>{},
        Err(_)=>return Err("无法清除 API Key。".into()),
    }
    match entry.get_password(){
        Err(keyring_core::Error::NoEntry)=>Ok(()),
        _=>Err("无法确认密钥已清除，请重试。".into()),
    }
}
fn enabled(root:&Path)->bool{active(root).is_file()&&!root.join("translation-plugin.disabled").exists()}
fn call(root:&Path,pack:&crate::phone_package::VerifiedPackage,request:Value,timeout:u64)->Result<Value,String>{
    let path=crate::phone_package::stage(root,pack)?;
    let result=(||->Result<Value,String>{
        let mut child=Command::new(&path).creation_flags(0x08000000).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
            .spawn().map_err(|_|"无法启动翻译插件。")?;
        let result=(||{
            let mut input=child.stdin.take().ok_or("翻译插件输入不可用。")?;
            let output=child.stdout.take().ok_or("翻译插件输出不可用。")?;
            let (tx,rx)=mpsc::sync_channel(1);
            std::thread::spawn(move||{
                let mut line=String::new();
                let read=BufReader::new(output).take(2*1024*1024).read_line(&mut line);
                let _=tx.send(read.map(|_|line));
            });
            writeln!(input,"{request}").map_err(|_|"翻译插件连接中断。")?;
            drop(input);
            let line=rx.recv_timeout(Duration::from_secs(timeout)).map_err(|_|"请求超时或翻译插件已退出。")?.map_err(|_|"无法读取翻译结果。")?;
            let reply:Value=serde_json::from_str(&line).map_err(|_|"翻译插件返回无效结果。")?;
            if reply["api"]!=1{return Err("翻译插件接口不兼容。".into());}
            if let Some(error)=reply["error"].as_str(){return Err(error.to_owned());}
            Ok(reply["value"].clone())
        })();
        let _=child.kill();let _=child.wait();
        result
    })();
    let _=fs::remove_file(path);
    result
}
fn remove_if_exists(path:PathBuf)->Result<(),String>{
    match fs::remove_file(path){Ok(())=>Ok(()),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),Err(e)=>Err(e.to_string())}
}

fn install_verified(root: &Path, source: &[u8], candidate: &crate::phone_package::VerifiedPackage) -> Result<(), String> {
    let ui: Value = serde_json::from_str(&candidate.desktop).map_err(|_| "翻译插件界面配置无效。")?;
    if ui["schemaVersion"] != 1 { return Err("翻译插件界面接口不兼容。".into()); }
    let _busy = BUSY.try_lock().map_err(|_| "请等当前翻译结束。")?;
    let reply = call(root, candidate, json!({"api":1,"action":"probe"}), 5)?;
    if reply["plugin"] != ID || reply["architecture"] != "x86_64" {
        return Err("翻译插件身份不符。".into());
    }
    let temporary = root.join(format!("translation-{}.pending", crate::phone_random::random()?));
    let result = fs::write(&temporary, source).map_err(|e| e.to_string())
        .and_then(|_| crate::phone_package::publish(&temporary, &active(root)));
    let _ = fs::remove_file(temporary);
    result
}

pub(crate) fn seed_bundled(root: &Path, source: &Path) -> Result<crate::bundled_plugins::Upgrade, String> {
    let _change = CHANGE.lock().map_err(|_| "翻译插件状态不可用。")?;
    let mut bytes = Vec::new();
    fs::File::open(source).map_err(|e| e.to_string())?.take(64*1024*1024+1)
        .read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    let candidate = crate::phone_package::verify_for(&bytes, ID)?;
    let previous=crate::phone_package::read_package_bytes(&active(root))?.and_then(|old|crate::phone_package::verify_for(&old,ID).ok()).map(|p|p.version);
    if previous.as_ref().is_some_and(|old|!crate::bundled_plugins::newer(&candidate.version,old)){return Ok(None);}
    install_verified(root, &bytes, &candidate)?;
    Ok(previous.map(|old|(old,candidate.version)))
}
#[tauri::command]
pub async fn translation_plugin(window:WebviewWindow,action:String,source:Option<String>,value:Option<String>,direction:Option<String>,model:Option<String>)->Result<Value,String>{
    let settings=window.label()=="settings";
    if !settings&&(window.label()!="main"||!matches!(action.as_str(),"status"|"translate"|"consent-grant"|"consent-revoke")){return Err("此窗口不支持该操作。".into());}
    let root=crate::phone_package::root(&window)?;
    let notify_settings=matches!(action.as_str(),"install"|"reload");
    let notify_main=notify_settings || matches!(action.as_str(),"enable"|"disable"|"uninstall"|"consent-revoke"|"key-clear");
    let result=tauri::async_runtime::spawn_blocking(move||->Result<Value,String>{
        if action=="translate"{
            let _busy=BUSY.try_lock().map_err(|_|"已有翻译正在进行。")?;
            let revision=PRIVACY_REVISION.load(Ordering::SeqCst);
            if root.join("translation-consent.revoked").exists(){return Err("请先授权联网翻译。".into());}
            let pack=package(&root)?.filter(|_|enabled(&root)).ok_or("请先启用翻译插件。")?;
            let key=credential()?.get_password().map_err(|_|"请先到插件设置填写 DeepSeek API Key。")?;
            let text=value.unwrap_or_default();
            let model=model.unwrap_or_default();
            if text.chars().count()>5000||text.trim().is_empty()||model.len()>128{return Err("原文或模型名称超出限制。".into());}
            if revision!=PRIVACY_REVISION.load(Ordering::SeqCst){return Err("翻译授权已变更。".into());}
            let result=call(&root,&pack,json!({"api":1,"action":"translate","text":text,"direction":direction,"key":key,"model":model.trim()}),30);
            if revision!=PRIVACY_REVISION.load(Ordering::SeqCst){return Err("翻译授权已变更。".into());}
            return result;
        }
        if action=="status"{
            let installed=package(&root)?;
            let presentation=installed.as_ref().and_then(|pack|serde_json::from_str::<Value>(&pack.desktop).ok());
            return Ok(json!({"installed":installed.is_some(),"version":installed.map(|pack|pack.version),"enabled":enabled(&root),"presentation":presentation}));
        }
        if action=="key-status"{
            return match credential()?.get_password(){
                Ok(_)=>Ok(json!(true)),
                Err(keyring_core::Error::NoEntry)=>Ok(json!(false)),
                Err(_)=>Err("无法读取 Windows 凭据状态。".into()),
            };
        }
        let _bundle=if matches!(action.as_str(),"uninstall"|"install"|"reload"){Some(crate::bundled_plugins::lock()?)}else{None};
        let _change=CHANGE.lock().map_err(|_|"翻译插件状态不可用。")?;
        match action.as_str(){
            "inspect"|"install"|"reload"=>{
                let source=source.ok_or("请选择翻译插件包。")?;
                let candidate=crate::phone_package::verify_for(source.as_bytes(),ID)?;
                if action!="inspect"{
                    let version=|value:&str|value.split('.').map(|n|n.parse::<u32>().unwrap_or(0)).collect::<Vec<_>>();
                    let existing=package(&root)?;
                    if action=="reload" && existing.is_none(){return Err("原插件已卸载。".into());}
                    if existing.is_some_and(|old|{
                        let order=version(&old.version).cmp(&version(&candidate.version));
                        order.is_gt() || (action=="install" && order.is_eq())
                    }){return Err("请选择兼容的翻译插件版本。".into());}
                    install_verified(&root, source.as_bytes(), &candidate)?;
                    crate::bundled_plugins::mark_installed(&root,ID)?;
                }
                Ok(json!(candidate.version))
            },
            "enable"=>{if package(&root)?.is_none(){return Err("请先安装翻译插件。".into());}remove_if_exists(root.join("translation-plugin.disabled"))?;Ok(Value::Null)},
            "disable"=>{PRIVACY_REVISION.fetch_add(1,Ordering::SeqCst);fs::write(root.join("translation-plugin.disabled"),b"1").map_err(|e|e.to_string())?;Ok(Value::Null)},
            "uninstall"=>{
                if value.as_deref()==Some("clear-key"){verify_key_removed()?;}
                PRIVACY_REVISION.fetch_add(1,Ordering::SeqCst);
                fs::write(root.join("translation-consent.revoked"),b"1").map_err(|e|e.to_string())?;
                crate::bundled_plugins::mark_removed(&root,ID)?;remove_if_exists(active(&root))?;Ok(Value::Null)
            },
            "consent-grant"=>{remove_if_exists(root.join("translation-consent.revoked"))?;Ok(Value::Null)},
            "consent-revoke"=>{fs::write(root.join("translation-consent.revoked"),b"1").map_err(|e|e.to_string())?;PRIVACY_REVISION.fetch_add(1,Ordering::SeqCst);Ok(Value::Null)},
            "key-save"=>{
                let key=value.unwrap_or_default();let key=key.trim();
                if key.len()>256||key.is_empty()||!key.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'-'|b'_')){return Err("API Key 格式不正确。".into());}
                credential()?.set_password(key).map_err(|_|"无法保存 API Key。")?;Ok(Value::Null)
            },
            "key-clear"=>{PRIVACY_REVISION.fetch_add(1,Ordering::SeqCst);verify_key_removed()?;Ok(Value::Null)},
            _=>Err("未知翻译插件操作。".into())
        }
    }).await.map_err(|_|"翻译插件调用失败。")??;
    if notify_main{let _=window.emit_to("main","island-translation-plugin",());}
    if notify_main{let _=window.emit_to("settings","island-bundles-changed",());}
    if notify_settings{let _=window.emit_to("settings","island-translation-plugin",());}
    Ok(result)
}

#[cfg(test)]
mod tests{
    #[test]
    fn release_package_is_translation_only(){
        let Some(path)=std::env::var_os("ISLAND_TRANSLATION_TEST_PACKAGE")else{return;};
        let bytes=std::fs::read(&path).unwrap();
        let package=crate::phone_package::verify_for(&bytes,super::ID).ok().unwrap();
        assert!(matches!(package.version.as_str(),"1.0.0"|"1.0.1"|"1.0.2"|"1.0.3"));
        assert!(package.worker.starts_with(b"MZ"));
        assert!(package.desktop.contains("deepseek-flash"));
        assert!(crate::phone_package::verify(&bytes).is_err());
        let root = std::env::temp_dir().join(format!("island-translation-test-{}", crate::phone_random::random().unwrap()));
        std::fs::create_dir(&root).unwrap();
        super::seed_bundled(&root, std::path::Path::new(&path)).unwrap();
        assert!(super::enabled(&root));
        std::fs::write(root.join("translation-plugin.disabled"), b"1").unwrap();
        super::seed_bundled(&root, std::path::Path::new(&path)).unwrap();
        assert!(!super::enabled(&root));
        std::fs::remove_dir_all(root).unwrap();
    }
}
