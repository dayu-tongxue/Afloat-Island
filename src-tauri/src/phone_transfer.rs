use serde::Serialize;
use std::{collections::{HashMap,HashSet},fs,path::PathBuf,sync::Mutex};
use tauri::{Manager,WebviewWindow};
use crate::phone_random::random;
use serde_json::{json,Value};
pub fn stop(){
    let _guard=crate::phone_package::CHANGE.lock().unwrap_or_else(|err|err.into_inner());
    crate::phone_worker_host::stop();
}
static PICKS: std::sync::LazyLock<Mutex<HashMap<String,PathBuf>>> =
    std::sync::LazyLock::new(||Mutex::new(HashMap::new()));
#[derive(Serialize)]
pub struct PickedFile { id:String, name:String, path:String, size:u64 }

fn choose_files(owner:isize)->windows::core::Result<Vec<PathBuf>>{
    use windows::{core::HRESULT,Win32::{Foundation::HWND,System::Com::*,
        UI::Shell::{IFileOpenDialog,FileOpenDialog,FOS_FORCEFILESYSTEM,FOS_ALLOWMULTISELECT,FOS_FILEMUSTEXIST,SIGDN_FILESYSPATH}}};
    unsafe {
        CoInitializeEx(None,COINIT_APARTMENTTHREADED).ok()?;
        let result=(||{
            let dialog:IFileOpenDialog=CoCreateInstance(&FileOpenDialog,None,CLSCTX_INPROC_SERVER)?;
            dialog.SetOptions(dialog.GetOptions()?|FOS_FORCEFILESYSTEM|FOS_ALLOWMULTISELECT|FOS_FILEMUSTEXIST)?;
            if let Err(error)=dialog.Show(Some(HWND(owner as _))){
                return if error.code()==HRESULT(0x800704C7u32 as i32){Ok(vec![])}else{Err(error)};
            }
            let items=dialog.GetResults()?;
            let mut files=Vec::new();
            for i in 0..items.GetCount()?.min(101){
                let path=items.GetItemAt(i)?.GetDisplayName(SIGDN_FILESYSPATH)?;
                let text=path.to_string();
                CoTaskMemFree(Some(path.0.cast()));
                files.push(PathBuf::from(text?));
            }
            Ok(files)
        })();
        CoUninitialize();
        result
    }
}

#[tauri::command]
pub async fn phone_pick_files(window:WebviewWindow,keep:Vec<String>)->Result<Vec<PickedFile>,String>{
    if window.label()!="main" || !window.try_state::<crate::plugins::PluginStore>().is_some_and(|store|store.transfer_enabled()){
        return Err("手机互传插件未启用。".into());
    }
    let owner=window.hwnd().map_err(|e|e.to_string())?.0 as isize;
    let paths=tauri::async_runtime::spawn_blocking(move||choose_files(owner)).await
        .map_err(|e|e.to_string())?.map_err(|e|e.to_string())?;
    if paths.is_empty(){return Ok(vec![]);}
    if !window.try_state::<crate::plugins::PluginStore>().is_some_and(|store|store.transfer_enabled()){return Err("手机互传插件已停用。".into());}
    let mut references=PICKS.lock().unwrap();
    references.retain(|id,_|keep.contains(id));
    let mut rows=Vec::new();
    let mut seen=HashSet::new();
    for path in paths{
        let path=fs::canonicalize(path).map_err(|_|"所选文件已失效。")?;
        if !seen.insert(path.clone()){continue;}
        let meta=path.metadata().map_err(|_|"无法读取所选文件。")?;
        if !meta.is_file(){continue;}
        let id=references.iter().find(|(_,value)| **value==path).map(|(id,_)|id.clone())
            .or_else(||rows.iter().find(|row:&&PickedFile|row.path==path.to_string_lossy()).map(|row|row.id.clone()))
            .map(Ok).unwrap_or_else(random)?;
        rows.push(PickedFile{id,name:path.file_name().unwrap_or_default().to_string_lossy().into(),
            path:path.to_string_lossy().into(),size:meta.len()});
    }
    if references.len()+rows.iter().filter(|row|!references.contains_key(&row.id)).count()>100{
        return Err("最多选择 100 个文件。".into());
    }
    for row in &rows{references.insert(row.id.clone(),PathBuf::from(&row.path));}
    Ok(rows)
}

#[tauri::command]
pub fn phone_transfer(window:WebviewWindow, action:String, ids:Option<Vec<u64>>, picked_ids:Option<Vec<String>>, address:Option<String>) -> Result<serde_json::Value,String> {
    if window.label()!="main" { return Err("Unexpected window".into()); }
    let _guard=crate::phone_package::CHANGE.lock().map_err(|_|"互传状态不可用。")?;
    if action=="stop" {crate::phone_worker_host::stop();return Ok(Value::Null);}
    if !window.try_state::<crate::plugins::PluginStore>().is_some_and(|store|store.transfer_enabled()){return Err("手机互传插件未启用。".into());}
    let library=window.try_state::<crate::library::Shared>().ok_or("文件中转数据不可用。")?.inner().clone();
    let root=crate::phone_package::root(&window)?;
    let folder=root.join("phone-received");
    let call=|request|crate::phone_worker_host::call(request);
    if action=="offer" {
        let ids=ids.unwrap_or_default();
        let picked=picked_ids.unwrap_or_default();
        if ids.len()+picked.len()>100 || ids.is_empty() && picked.is_empty(){return Err("请选择 1–100 个文件。".into());}
        let mut paths=if ids.is_empty(){vec![]}else{crate::library::transfer_paths(&library,&ids)?};
        let references=PICKS.lock().unwrap();
        for id in picked{paths.push(references.get(&id).cloned().ok_or("请重新选择电脑中的文件。")?);}
        drop(references);
        return call(json!({"action":"offer","paths":paths}));
    }
    match action.as_str(){
        "connect"=>{
            if crate::phone_worker_host::running(){return Err("请先结束当前会话。".into());}
            let package=crate::phone_package::installed(&root)?.ok_or("请先在设置中导入手机互传插件包。")?;
            let exe=crate::phone_package::session_worker(&root,&package)?;
            crate::phone_worker_host::connect(exe,folder,library.clone(),package.safari)
        },
        "switch_address"=>{
            let address=address.and_then(|value|value.parse().ok()).ok_or("无效的局域网地址。")?;
            let package=crate::phone_package::installed(&root)?.ok_or("请先在设置中导入手机互传插件包。")?;
            crate::phone_worker_host::switch_address(address,package.safari)
        },
        "status"|"approve"=>{
            let mut value=call(json!({"action":action}))?;
            let pending=crate::library::recover_phone_receipts(&library);
            if let Some(status)=value.as_object_mut(){status.insert("pending_receipts".into(),json!(pending));}
            else if pending>0 {return Ok(json!({"state":"pending_receipts","pending_receipts":pending}));}
            Ok(value)
        },
        _=>Err("会话操作不可用。".into()),
    }
}
