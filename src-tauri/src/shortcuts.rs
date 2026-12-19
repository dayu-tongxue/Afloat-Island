use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::mpsc, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use windows::Win32::UI::{
    Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS},
    WindowsAndMessaging::{PeekMessageW, MSG, PM_REMOVE, WM_HOTKEY},
};

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
pub struct Binding { modifiers: u32, key: u32 }

#[derive(Clone, Default, Serialize)]
pub struct Status { binding: Option<Binding>, error: Option<String> }
type Reply = mpsc::Sender<Result<Status, String>>;
type Request = (usize, Option<Option<Binding>>, Reply);
pub struct Shortcuts(mpsc::Sender<Request>);

impl Shortcuts {
    pub fn start(app: AppHandle, path: PathBuf) -> Self {
        let (send, receive) = mpsc::channel::<Request>();
        std::thread::spawn(move || {
            let mut slots = [Status::default(), Status::default()];
            let mut ids = [1, 3];
            let register = |id,b: Binding| unsafe { RegisterHotKey(None,id,HOT_KEY_MODIFIERS(b.modifiers | 0x4000),b.key) };
            let unregister = |id| unsafe { let _ = UnregisterHotKey(None,id); };
            let valid = |b: Binding| b.modifiers & !15 == 0 && b.modifiers & 15 != 0 && (matches!(b.key, 48..=57 | 65..=90 | 112..=122));
            let conflict = "注册失败：组合键已被占用或系统保留";
            let saved: [Option<Binding>;2] = fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            for (i,binding) in saved.into_iter().enumerate() {
                slots[i].binding = binding.filter(|b| valid(*b));
                if let Some(b) = slots[i].binding {
                    if register(ids[i],b).is_err() { slots[i].error = Some(conflict.into()); }
                }
            }
            loop {
                match receive.recv_timeout(Duration::from_millis(40)) {
                    Ok((i, next, reply)) => {
                        let result = (|| {
                            let Some(next) = next else {return Ok(slots[i].clone());};
                            if next.is_some_and(|b| !valid(b)) { return Err("不支持此组合键".into()); }
                            if next == slots[i].binding && slots[i].error.is_none() { return Ok(slots[i].clone()); }
                            let staged = if ids[i] == (i as i32)*2+1 { ids[i]+1 } else { ids[i]-1 };
                            if let Some(b) = next { register(staged,b).map_err(|_| conflict.to_string())?; }
                            let mut data = [slots[0].binding, slots[1].binding];
                            data[i] = next;
                            let temp = path.with_extension("tmp");
                            let saved = serde_json::to_vec(&data).map_err(|e| e.to_string()).and_then(|bytes|
                                fs::create_dir_all(path.parent().expect("app data directory")).and_then(|_| fs::write(&temp,bytes)).and_then(|_| fs::rename(&temp,&path)).map_err(|e| format!("无法保存快捷键：{e}")));
                            if let Err(error) = saved {
                                if next.is_some() { unregister(staged); }
                                return Err(error);
                            }
                            if slots[i].binding.is_some() && slots[i].error.is_none() { unregister(ids[i]); }
                            ids[i]=staged;
                            slots[i]=Status{binding:next,error:None};
                            Ok(slots[i].clone())
                        })();
                        let _ = reply.send(result);
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                }
                let mut message=MSG::default();
                while unsafe { PeekMessageW(&mut message,None,WM_HOTKEY,WM_HOTKEY,PM_REMOVE).as_bool() } {
                    for i in 0..2 {
                        if slots[i].binding.is_some() && slots[i].error.is_none() && message.wParam.0 == ids[i] as usize {
                            if let Some(window)=app.get_webview_window("main") {
                                let _=window.show();
                                let _=window.emit("island-shortcut",if i==0 {"translation"} else {"clipboard"});
                            }
                        }
                    }
                }
            }
        });
        Self(send)
    }
}

#[tauri::command]
pub async fn shortcut_manage(window: WebviewWindow, state: State<'_,Shortcuts>, target: String, save: bool, binding: Option<Binding>) -> Result<Status,String> {
    if window.label() != "settings" { return Err("此操作仅限设置窗口".into()); }
    let i=match target.as_str() {"translation"=>0,"clipboard"=>1,_=>return Err("未知快捷键".into())};
    let (send,recv)=mpsc::channel();
    state.0.send((i,save.then_some(binding),send)).map_err(|e|e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || recv.recv().map_err(|e|e.to_string())?).await.map_err(|e|e.to_string())?
}
