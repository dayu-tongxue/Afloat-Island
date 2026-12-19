use serde::{Deserialize, Serialize};
use std::{fs,io::Write,path::PathBuf,sync::{Mutex,OnceLock,atomic::{AtomicBool,AtomicU64,Ordering},mpsc},time::{SystemTime,UNIX_EPOCH}};
use tauri::WebviewWindow;

const LIMIT:u64=1024*1024;
static DISK:Mutex<()>=Mutex::new(());
static ENABLED:AtomicBool=AtomicBool::new(false);
static EPOCH:AtomicU64=AtomicU64::new(0);
static QUEUE:OnceLock<mpsc::SyncSender<(Entry,u64)>>=OnceLock::new();

#[derive(Clone,Serialize,Deserialize)]
pub struct Entry { time:u64, version:String, window:String, level:String, module:String, summary:String, count:u32 }

fn directory()->Result<PathBuf,String>{
    let path=match crate::data_dir::installed_root() {
        Some(root) if root.is_dir() => root,
        Some(_) => return Err("安装目录尚未初始化".into()),
        None => crate::data_dir::legacy_root("LOCALAPPDATA").map_err(|error| error.to_string())?,
    }.join("logs");
    fs::create_dir_all(&path).map_err(|e|e.to_string())?;
    Ok(path)
}
fn append(entry:&Entry, epoch:u64)->Result<(),String>{
    let _lock=DISK.lock().map_err(|e|e.to_string())?;
    if epoch!=EPOCH.load(Ordering::Relaxed){return Ok(());}
    let dir=directory()?;
    let stem=if entry.level=="error" {"errors"}else{"runtime"};
    let file=|i|dir.join(format!("{stem}.{i}.jsonl"));
    let line=serde_json::to_string(entry).map_err(|e|e.to_string())?;
    if fs::metadata(file(0)).map(|m|m.len()).unwrap_or(0)+line.len() as u64+2>LIMIT {
        match fs::remove_file(file(4)){Ok(())=>{},Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},Err(e)=>return Err(e.to_string())};
        for i in (0..4).rev(){if file(i).exists(){fs::rename(file(i),file(i+1)).map_err(|e|e.to_string())?;}}
    }
    writeln!(fs::OpenOptions::new().create(true).append(true).open(file(0)).map_err(|e|e.to_string())?,"{line}").map_err(|e|e.to_string())
}
fn entry(window:&str,level:&str,module:&str,summary:&str)->Entry{
    Entry{time:SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64,
        version:env!("CARGO_PKG_VERSION").into(),window:window.into(),level:level.into(),module:module.into(),summary:summary.into(),count:1}
}
pub fn critical(module:&str,summary:&str){let _=append(&entry("native","error",module,summary),EPOCH.load(Ordering::Relaxed));}
pub fn initialize(){
    ENABLED.store(directory().map(|p|p.join("detailed").is_file()).unwrap_or(false),Ordering::Relaxed);
    let (tx,rx)=mpsc::sync_channel::<(Entry,u64)>(128);
    if QUEUE.set(tx).is_ok(){std::thread::spawn(move||{while let Ok((event,epoch))=rx.recv(){let _=append(&event,epoch);}});}
    let previous=std::panic::take_hook();
    std::panic::set_hook(Box::new(move|info|{
        let summary=info.location().map(|location|format!("Rust panic · {}:{}",location.file().rsplit(['/', '\\']).next().unwrap_or("Rust"),location.line())).unwrap_or_else(||"Rust panic".into());
        if let Ok(_guard)=DISK.try_lock(){drop(_guard);critical("panic",&summary);}
        previous(info);
    }));
}

fn settings(window:&WebviewWindow)->Result<(),String>{if window.label()=="settings"{Ok(())}else{Err("Unexpected window".into())}}
#[tauri::command]
pub fn diagnostic_event(window:WebviewWindow, code:String){
    let label=window.label();
    if !matches!(label,"main"|"settings"){return;}
    let (level,module,summary)=match code.as_str(){
        "exception"=>("error","web","前端未捕获异常"),"promise"=>("error","web","未处理的 Promise 拒绝"),
        "render"=>("error","web","React 渲染错误"),"media_error"=>("error","media","媒体操作失败"),
        "shelf_error"=>("error","shelf","文件中转操作失败"),"timer_error"=>("error","timer","计时记录保存失败"),
        "line"=>("info","island","切换至细线"),"capsule"=>("info","island","切换至胶囊"),"panel"=>("info","island","切换至完整面板"),
        "timer_peek"=>("info","timer","计时胶囊提示开始"),"timer_settled"=>("info","timer","计时胶囊提示开始计时"),
        "timer_close"=>("info","timer","计时胶囊提示收起"),"media_ok"=>("info","media","媒体操作成功"),
        "media_connection"=>("info","media","媒体连接状态变化"),"shelf_ok"=>("info","shelf","文件中转操作成功"),_=>return};
    if level=="info"&&!ENABLED.load(Ordering::Relaxed){return;}
    if let Some(q)=QUEUE.get(){let _=q.try_send((entry(label,level,module,summary),EPOCH.load(Ordering::Relaxed)));}
}

#[derive(Serialize)]
pub struct Status { enabled:bool, bytes:u64, errors:Vec<Entry> }
#[tauri::command]
pub async fn diagnostic_manage(window:WebviewWindow, action:String, enabled:Option<bool>)->Result<Status,String>{
    settings(&window)?;
    tauri::async_runtime::spawn_blocking(move||{
        let _lock=DISK.lock().map_err(|e|e.to_string())?;
        let dir=directory()?;
        let marker=dir.join("detailed");
        let paths=|| ["errors","runtime"].into_iter().flat_map(|name|(0..5).map(move|i|format!("{name}.{i}.jsonl")));
        let remove=|path:PathBuf|match fs::remove_file(path){Ok(())=>Ok(()),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),Err(e)=>Err(e.to_string())};
        match action.as_str(){
            "read"=>{},
            "toggle"=>{let value=enabled.ok_or("缺少开关状态")?;if value{fs::write(marker,b"1").map_err(|e|e.to_string())?;}else{remove(marker)?;}ENABLED.store(value,Ordering::Relaxed);},
            "clear"=>{EPOCH.fetch_add(1,Ordering::Relaxed);for name in paths(){remove(dir.join(name))?;}},
            "open"=>{std::process::Command::new("explorer.exe").arg(&dir).spawn().map_err(|e|e.to_string())?;},
            _=>return Err("未知操作".into()),
        }
        let bytes=paths().filter_map(|name|fs::metadata(dir.join(name)).ok()).map(|m|m.len()).sum();
        let mut errors:Vec<Entry>=Vec::new();
        for i in 0..5{
            if let Ok(content)=fs::read_to_string(dir.join(format!("errors.{i}.jsonl"))){
                for event in content.lines().rev().filter_map(|line|serde_json::from_str::<Entry>(line).ok()){
                    if let Some(existing)=errors.iter_mut().find(|old|old.module==event.module&&old.summary==event.summary&&old.window==event.window&&old.version==event.version){existing.count+=1;}
                    else if errors.len()<100{errors.push(event);}
                }
            }
        }
        Ok(Status{enabled:ENABLED.load(Ordering::Relaxed),bytes,errors})
    }).await.map_err(|e|e.to_string())?
}
