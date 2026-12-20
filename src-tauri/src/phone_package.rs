use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use sha2::{Digest,Sha256};
use std::{ffi::c_void,ptr};

const MAX_PACKAGE:usize=64*1024*1024;
const MAX_ASSET:usize=1024*1024;
const PREFIX:&[u8]=b"Island Rebuild phone plugin v1\0";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope { manifest:String, signature:String, worker:String, desktop:String, safari:String }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    id:String, version:String, arch:String, api:u32,
    kind:Option<String>, capabilities:Option<Vec<String>>,
    worker_sha256:String, desktop_sha256:String, safari_sha256:String,
}

pub(crate) struct VerifiedPackage {
    pub id:String,
    pub version:String,
    pub worker:Vec<u8>,
    pub desktop:String,
    pub safari:String,
}

pub(crate) fn verify(input:&[u8])->Result<VerifiedPackage,String>{
    verify_for(input,"island.phone-transfer")
}
pub(crate) fn verify_for(input:&[u8],id:&str)->Result<VerifiedPackage,String>{
    verify_release(input,Some(id))
}
fn verify_release(input:&[u8],id:Option<&str>)->Result<VerifiedPackage,String>{
    let keys = [include_str!("phone-release-614-public.txt"), include_str!("phone-release-public.txt")];
    if let Some(key) = option_env!("ISLAND_PHONE_RELEASE_PUBLIC_KEY") {
        let key=STANDARD.decode(key.trim()).map_err(|_|"插件发布公钥无效。")?;
        return verify_identity(input,&key,id);
    }
    let mut result=Err("插件发布公钥无效。".into());
    for key in keys {
        let key=STANDARD.decode(key.trim()).map_err(|_|"插件发布公钥无效。")?;
        result=verify_identity(input,&key,id);
        if result.is_ok(){break;}
    }
    result
}

#[cfg(test)]
fn verify_with_key(input:&[u8],key:&[u8])->Result<VerifiedPackage,String>{verify_identity(input,key,Some("island.phone-transfer"))}
fn verify_identity(input:&[u8],key:&[u8],id:Option<&str>)->Result<VerifiedPackage,String>{
    if input.len()>MAX_PACKAGE{return Err("互传更新包过大。".into());}
    let Envelope{manifest,signature,worker,desktop,safari}=serde_json::from_slice(input).map_err(|_|"无效的互传更新包。")?;
    if manifest.len()>8192 || signature.len()>128{return Err("更新清单或签名无效。".into());}
    let manifest=STANDARD.decode(manifest).map_err(|_|"更新清单无效。")?;
    let signature=STANDARD.decode(signature).map_err(|_|"更新签名无效。")?;
    let mut digest=Sha256::new();digest.update(PREFIX);digest.update(&manifest);
    if !check_signature(key,&digest.finalize(),&signature){return Err("互传更新包签名无效。".into());}
    let m:Manifest=serde_json::from_slice(&manifest).map_err(|_|"更新清单无效。")?;
    let version_parts:Vec<_>=m.version.split('.').collect();
    let capability=match m.id.as_str(){
        "island.phone-transfer"=>"phone-transfer.lan",
        "island.translation"=>"translation.online",
        _=>return Err("不支持此原生插件。".into()),
    };
    if !matches!((&m.kind,&m.capabilities),(None,None)) &&
        (m.kind.as_deref()!=Some("native") || m.capabilities.as_deref().is_none_or(|caps| caps.len()!=1||caps[0]!=capability)){
        return Err("原生插件声明的能力不受支持。".into());
    }
    if id.is_some_and(|id|m.id!=id) || m.arch!="x86_64" || m.api!=1
        || version_parts.len()!=3 || version_parts.iter().any(|s|s.is_empty()||!s.bytes().all(|b|b.is_ascii_digit())||s.parse::<u32>().is_err()) {
        return Err("互传更新包与此主程序不兼容。".into());
    }
    fn asset(value:String, expected:&str, max:usize)->Result<Vec<u8>,String>{
        if value.len()>4*max.div_ceil(3){return Err("互传组件文件过大。".into());}
        let bytes=STANDARD.decode(value).map_err(|_|"无法读取互传组件文件。")?;
        if bytes.is_empty() || bytes.len()>max || format!("{:x}",Sha256::digest(&bytes))!=expected{
            return Err("互传组件文件校验失败。".into());
        }
        Ok(bytes)
    }
    let worker=asset(worker,&m.worker_sha256,45*1024*1024)?;
    let desktop=String::from_utf8(asset(desktop,&m.desktop_sha256,MAX_ASSET)?).map_err(|_|"电脑端页面不是 UTF-8。")?;
    let safari=String::from_utf8(asset(safari,&m.safari_sha256,MAX_ASSET)?).map_err(|_|"手机端页面不是 UTF-8。")?;
    Ok(VerifiedPackage{id:m.id,version:m.version,worker,desktop,safari})
}

// CNG P-256 public blob and a fixed-width ECDSA r||s signature.
fn check_signature(key:&[u8],hash:&[u8],signature:&[u8])->bool{
    if key.len()!=72 || &key[..8]!=b"ECS1\x20\0\0\0" || hash.len()!=32 || signature.len()!=64{return false;}
    type Handle=*mut c_void;
    #[link(name="bcrypt")]
    extern "system" {
        fn BCryptOpenAlgorithmProvider(out:*mut Handle,id:*const u16,implementation:*const u16,flags:u32)->i32;
        fn BCryptImportKeyPair(algorithm:Handle,import:Handle,kind:*const u16,out:*mut Handle,bytes:*const u8,len:u32,flags:u32)->i32;
        fn BCryptVerifySignature(key:Handle,padding:*const c_void,digest:*const u8,digest_len:u32,signature:*const u8,sig_len:u32,flags:u32)->i32;
        fn BCryptDestroyKey(key:Handle)->i32;
        fn BCryptCloseAlgorithmProvider(algorithm:Handle,flags:u32)->i32;
    }
    let wide=|s:&str|s.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
    unsafe{
        let mut alg=ptr::null_mut();
        if BCryptOpenAlgorithmProvider(&mut alg,wide("ECDSA_P256").as_ptr(),ptr::null(),0)!=0{return false;}
        let mut imported=ptr::null_mut();
        let valid=if BCryptImportKeyPair(alg,ptr::null_mut(),wide("ECCPUBLICBLOB").as_ptr(),&mut imported,key.as_ptr(),72,0)==0 {
            let result=BCryptVerifySignature(imported,ptr::null(),hash.as_ptr(),32,signature.as_ptr(),64,0)==0;
            BCryptDestroyKey(imported);result
        }else{false};
        BCryptCloseAlgorithmProvider(alg,0);
        valid
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn accepts_signed_fixture_and_rejects_changed_asset(){
        let fixture:serde_json::Value=serde_json::from_str(include_str!("../tests/fixtures/phone-package.json")).unwrap();
        let key=STANDARD.decode(fixture["key"].as_str().unwrap()).unwrap();
        let mut envelope=fixture["package"].clone();
        let package=verify_with_key(envelope.to_string().as_bytes(),&key).unwrap();
        assert_eq!(package.version,"1.0.1");
        assert_eq!(package.worker,b"test worker, not executable");
        assert_eq!(package.desktop,"<html>desktop</html>");
        assert_eq!(package.safari,"<html>safari</html>");
        envelope["safari"]="AAAA".into();
        assert_eq!(verify_with_key(envelope.to_string().as_bytes(),&key).err().unwrap(),"互传组件文件校验失败。");
    }

    #[test]
    fn verifies_release_artifact_when_provided(){
        let Some(path)=std::env::var_os("ISLAND_PHONE_TEST_PACKAGE") else{return;};
        let package=verify(&std::fs::read(&path).unwrap()).ok().unwrap();
        assert!(matches!(package.version.as_str(),"1.0.0"|"1.0.1"|"1.0.2"|"1.0.3"|"1.0.4"|"1.0.5"));
        assert!(package.worker.starts_with(b"MZ"));
        assert!(package.desktop.contains("island-phone-v1"));
        assert!(package.safari.contains("Safari"));
        let root = std::env::temp_dir().join(format!("island-phone-test-{}", crate::phone_random::random().unwrap()));
        let library = crate::library::initialize(root.join("library")).unwrap();
        seed_bundled(&root, Path::new(&path), library).unwrap();
        let installed = installed(&root).unwrap().unwrap();
        let exe = session_worker(&root, &installed).unwrap();
        assert_eq!(exe.file_name().unwrap(), "Island-Phone-Transfer.exe");
        assert_eq!(session_worker(&root, &installed).unwrap(), exe);
        let mut damaged = installed.worker.clone();
        damaged[0] ^= 1;
        fs::write(&exe, damaged).unwrap();
        assert_eq!(session_worker(&root, &installed).unwrap(), exe);
        assert_eq!(fs::read(exe).unwrap(), installed.worker);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_fake_signature(){
        let envelope=br#"{"manifest":"e30=","signature":"AAAA","worker":"","desktop":"","safari":""}"#;
        assert_eq!(verify_with_key(envelope,&[0;72]).err().unwrap(),"互传更新包签名无效。");
        assert!(verify(envelope).is_err());
    }
}

#[tauri::command]
pub fn phone_update_inspect(window:tauri::WebviewWindow,source:String)->Result<String,String>{
    if window.label()!="settings"{return Err("此操作仅在设置窗口可用。".into());}
    verify(source.as_bytes()).map(|package|package.version)
}

use std::{fs,path::{Path,PathBuf},sync::Mutex};
use tauri::{Emitter,Manager,WebviewWindow};
pub(crate) static CHANGE:Mutex<()>=Mutex::new(());

pub(crate) fn root(window:&WebviewWindow)->Result<PathBuf,String>{
    if let Some(path)=crate::data_dir::installed_root(){return Ok(path);}
    window.app_handle().path().app_local_data_dir().map_err(|e|e.to_string())
}
fn package_path(root:&Path)->PathBuf{root.join("phone-plugin-v1").join("active.island-plugin")}
pub(crate) fn installed(root:&Path)->Result<Option<VerifiedPackage>,String>{
    read_package_bytes(&package_path(root))?.map(|bytes|verify(&bytes)).transpose()
}

// I/O failure is distinct from an invalid signature. Never overwrite an unreadable version.
pub(crate) fn read_package_bytes(path:&Path)->Result<Option<Vec<u8>>,String>{
    let file=match fs::File::open(path){
        Ok(file)=>file,
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),
        Err(e)=>return Err(e.to_string())
    };
    use std::io::Read;
    let mut bytes=Vec::new();
    file.take((MAX_PACKAGE+1) as u64).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    Ok(Some(bytes))
}
pub(crate) fn stage(root:&Path,package:&VerifiedPackage)->Result<PathBuf,String>{
    use std::io::Write;
    let dir=root.join("phone-plugin-v1");fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
    let path=dir.join(format!("worker-{}.exe",crate::phone_random::random()?));
    let result=||->std::io::Result<()>{
        let mut file=fs::OpenOptions::new().create_new(true).write(true).open(&path)?;
        file.write_all(&package.worker)?;file.sync_all()
    };
    result().map_err(|e|{let _=fs::remove_file(&path);e.to_string()})?;
    Ok(path)
}
fn worker_path(root: &Path) -> PathBuf {
    root.join("phone-plugin-v1").join("Island-Phone-Transfer.exe")
}

pub(crate) fn session_worker(root: &Path, package: &VerifiedPackage) -> Result<PathBuf, String> {
    let path = worker_path(root);
    let expected = Sha256::digest(&package.worker);
    if fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_file()
        && meta.len() == package.worker.len() as u64)
        && fs::read(&path).is_ok_and(|bytes| Sha256::digest(bytes) == expected)
    {
        return Ok(path);
    }
    let pending = stage(root, package)?;
    let result = publish(&pending, &path);
    let _ = fs::remove_file(pending);
    result.map_err(|err| format!("无法替换手机互传程序：{err}"))?;
    Ok(path)
}

pub(crate) fn publish(from:&Path,to:&Path)->Result<(),String>{
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR,Win32::Storage::FileSystem::{MoveFileExW,MOVEFILE_REPLACE_EXISTING,MOVEFILE_WRITE_THROUGH}};
    let wide=|p:&Path|p.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<_>>();
    unsafe{MoveFileExW(PCWSTR(wide(from).as_ptr()),PCWSTR(wide(to).as_ptr()),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)}.map_err(|e|e.to_string())
}

#[tauri::command]
pub async fn phone_package_install(window:WebviewWindow,source:String,reload:Option<bool>)->Result<String,String>{
    if window.label()!="settings"{return Err("此操作仅在设置窗口可用。".into());}
    let root=root(&window)?;
    let library=window.try_state::<crate::library::Shared>().ok_or("文件中转数据不可用。")?.inner().clone();
    let reload=reload.unwrap_or(false);
    let version=tauri::async_runtime::spawn_blocking(move||->Result<String,String>{
        let package=verify(source.as_bytes())?;
        let _bundle=crate::bundled_plugins::lock()?;
        let _guard=CHANGE.lock().map_err(|_|"互传状态不可用。")?;
        if crate::phone_worker_host::running(){return Err("请先结束手机互传会话。".into());}
        if !reload && fs::read(package_path(&root)).is_ok_and(|current|current==source.as_bytes()){crate::bundled_plugins::mark_installed(&root,"island.phone-transfer")?;return Ok(package.version);}
        let version=|v:&str|v.split('.').map(|part|part.parse::<u32>().unwrap_or(0)).collect::<Vec<_>>();
        if installed(&root)?.is_some_and(|old|{
            let order=version(&old.version).cmp(&version(&package.version));
            order.is_gt() || (!reload && order.is_eq())
        }){
            return Err("只能导入较新版本的手机互传包。".into());
        }
        if !package.desktop.contains("<html")||!package.safari.contains("<html"){return Err("互传包缺少有效页面。".into());}
        let exe=stage(&root,&package)?;
        let probe=crate::phone_worker_host::probe(&exe,root.join("phone-received"),library);
        let _=fs::remove_file(exe);
        probe?;
        use std::io::Write;
        let active=package_path(&root);
        let pending=active.with_extension(format!("{}.tmp",crate::phone_random::random()?));
        let result=(||{
            let mut file=fs::OpenOptions::new().create_new(true).write(true).open(&pending).map_err(|e|e.to_string())?;
            file.write_all(source.as_bytes()).and_then(|_|file.sync_all()).map_err(|e|e.to_string())?;
            drop(file);
            publish(&pending,&active)
        })();
        let _=fs::remove_file(pending);
        result?;
        crate::bundled_plugins::mark_installed(&root,"island.phone-transfer")?;
        Ok(package.version)
    }).await.map_err(|e|e.to_string())??;
    let _=window.emit_to("main","island-phone-package",());
    let _=window.emit("island-bundles-changed",());
    Ok(version)
}

#[tauri::command]
pub async fn phone_package_metadata(window:WebviewWindow)->Result<Option<serde_json::Value>,String>{
    let main=window.label()=="main";
    if !main&&window.label()!="settings"{return Err("窗口不支持此操作。".into());}
    let root=root(&window)?;
    tauri::async_runtime::spawn_blocking(move||installed(&root).map(|package|package.map(|p|
        serde_json::json!({"version":p.version})
    ))).await.map_err(|e|e.to_string())?
}

pub(crate) fn remove(window:&WebviewWindow)->Result<(),String>{
    let _guard=CHANGE.lock().map_err(|_|"互传状态不可用。")?;
    crate::phone_worker_host::stop();
    let root = root(window)?;
    match fs::remove_file(worker_path(&root)) {
        Ok(()) => (),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => (),
        Err(err) => return Err(format!("无法清理手机互传程序：{err}")),
    }
    match fs::remove_file(package_path(&root)){
        Ok(())=>Ok(()),
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),
        Err(e)=>Err(e.to_string())
    }
}

pub(crate) fn desktop_response(ctx:tauri::UriSchemeContext<'_,tauri::Wry>,request:tauri::http::Request<Vec<u8>>)->tauri::http::Response<Vec<u8>>{
    use tauri::http::{Response,StatusCode};
    let load=||->Result<String,String>{
        if ctx.webview_label()!="main"||request.uri().path()!="/desktop"||request.method()!=tauri::http::Method::GET{
            return Err("此页面不可用。".into());
        }
        let window=ctx.app_handle().get_webview_window("main").ok_or("主窗口不可用。")?;
        if !window.try_state::<crate::plugins::PluginStore>().is_some_and(|store|store.transfer_enabled()){return Err("手机互传插件未启用。".into());}
        installed(&root(&window)?)?.map(|package|package.desktop).ok_or("请先导入手机互传插件。".into())
    };
    let (status,body)=match load(){Ok(html)=>(StatusCode::OK,crate::page_plugins::desktop_scrollbars(html)),Err(error)=>(StatusCode::NOT_FOUND,error)};
    Response::builder().status(status)
      .header("Content-Type",if status==StatusCode::OK{"text/html; charset=utf-8"}else{"text/plain; charset=utf-8"})
      .header("Cache-Control","no-store")
      .header("Content-Security-Policy","sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'")
      .body(body.into_bytes()).unwrap()
}

pub(crate) fn seed_bundled(root:&Path,source:&Path,library:crate::library::Shared)->Result<crate::bundled_plugins::Upgrade,String>{
    let _guard=CHANGE.lock().map_err(|_|"互传状态不可用。")?;
    use std::io::{Read,Write};
    let mut bytes=Vec::new();
    fs::File::open(source).map_err(|e|e.to_string())?.take((MAX_PACKAGE+1) as u64)
      .read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    let candidate=verify(&bytes)?;
    let previous=read_package_bytes(&package_path(root))?.and_then(|old|verify(&old).ok()).map(|p|p.version);
    if previous.as_ref().is_some_and(|old|!crate::bundled_plugins::newer(&candidate.version,old)){return Ok(None);}
    if crate::phone_worker_host::running(){return Err("手机互传会话进行中，结束会话后重试升级。".into());}
    if !candidate.desktop.contains("<html")||!candidate.safari.contains("<html"){return Err("随附互传包缺少页面。".into());}
    let exe=stage(root,&candidate)?;
    let result=crate::phone_worker_host::probe(&exe,root.join("phone-received"),library);
    let _=fs::remove_file(exe);
    result?;
    let active=package_path(root);
    let temp=active.with_extension(format!("{}.pending",crate::phone_random::random()?));
    let result=(||->Result<(),String>{
        let mut file=fs::OpenOptions::new().create_new(true).write(true).open(&temp).map_err(|e|e.to_string())?;
        file.write_all(&bytes).and_then(|_|file.sync_all()).map_err(|e|e.to_string())?;
        drop(file);
        publish(&temp,&active)
    })();
    let _=fs::remove_file(temp);
    result?;
    Ok(previous.map(|old|(old,candidate.version)))
}

#[tauri::command]
pub async fn native_plugin_inspect(window:WebviewWindow,source:String)->Result<Option<serde_json::Value>,String>{
    if window.label()!="settings"{return Err("此操作仅在设置窗口可用。".into());}
    tauri::async_runtime::spawn_blocking(move||{
        if source.len()>MAX_PACKAGE{return Err("插件包过大。".into());}
        let shape:serde_json::Value=serde_json::from_str(&source).map_err(|_|"插件包不是有效的 JSON。")?;
        if shape.get("manifest").is_none() && shape.get("signature").is_none(){return Ok(None);}
        drop(shape);
        let pack=verify_release(source.as_bytes(),None)?;
        let (name,capability,notice)=if pack.id=="island.translation"{
            ("DeepSeek 翻译","translation.online","仅在点击翻译时发送原文至 DeepSeek，使用你账号的额度。")
        }else{("手机互传","phone-transfer.lan","连接手机时在局域网监听；请使用可信网络。")};
        Ok(Some(serde_json::json!({"id":pack.id,"version":pack.version,"name":name,"author":"Island Rebuild","capability":capability,"notice":notice})))
    }).await.map_err(|e|e.to_string())?
}
