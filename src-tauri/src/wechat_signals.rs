use std::sync::atomic::{AtomicU64,Ordering::Relaxed};
use windows::{core::{w,PWSTR},Win32::{Foundation::{HWND, LPARAM, WPARAM,LRESULT,CloseHandle},System::Threading::{OpenProcess,QueryFullProcessImageNameW,PROCESS_NAME_WIN32,PROCESS_QUERY_LIMITED_INFORMATION},UI::{Shell::{SetWindowSubclass,RemoveWindowSubclass,DefSubclassProc},WindowsAndMessaging::*}}};

static FLASH:AtomicU64=AtomicU64::new(0);
static ACTIVATED:AtomicU64=AtomicU64::new(0);
const ID:usize=0x57454348;
fn now()->u64{std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64}

fn is_wechat(hwnd:HWND)->bool{
    if hwnd.0.is_null(){return false;}
    unsafe{
        let mut pid=0;
        GetWindowThreadProcessId(hwnd,Some(&mut pid));
        let Ok(process)=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,false,pid) else{return false;};
        let mut buffer=[0u16;1024];let mut len=buffer.len() as u32;
        let result=QueryFullProcessImageNameW(process,PROCESS_NAME_WIN32,PWSTR(buffer.as_mut_ptr()),&mut len);
        let _=CloseHandle(process);
        if result.is_err(){return false;}
        let path=String::from_utf16_lossy(&buffer[..len as usize]);
        path.rsplit('\\').next().is_some_and(|name|name.eq_ignore_ascii_case("Weixin.exe")||name.eq_ignore_ascii_case("WeChat.exe"))
    }
}
pub fn signals()->(u64,u64,bool){(FLASH.load(Relaxed),ACTIVATED.load(Relaxed),is_wechat(unsafe{GetForegroundWindow()}))}
unsafe extern "system" fn callback(hwnd:HWND,msg:u32,wp:WPARAM,lp:LPARAM,_id:usize,hook:usize)->LRESULT{
    if msg as usize==hook && matches!(wp.0,0x8006|4|0x8004) && is_wechat(HWND(lp.0 as *mut _)){
        let stamp=now();
        if wp.0==0x8006{FLASH.store(stamp,Relaxed);}else{ACTIVATED.store(stamp,Relaxed);}
    }
    DefSubclassProc(hwnd,msg,wp,lp)
}
#[tauri::command]
pub fn wechat_signals(window:tauri::WebviewWindow,enabled:bool)->Result<(),String>{
    if window.label()!="main"{return Err("窗口无权监听微信".into());}
    let owner=window.clone();
    window.run_on_main_thread(move ||{
        let Ok(hwnd)=owner.hwnd() else{return;};
        let hwnd=HWND(hwnd.0);
        unsafe{
            FLASH.store(0,Relaxed);
            ACTIVATED.store(0,Relaxed);
            if !enabled {
                let _=DeregisterShellHookWindow(hwnd);
                let _=RemoveWindowSubclass(hwnd,Some(callback),ID);
            }else{
                let message=RegisterWindowMessageW(w!("SHELLHOOK"));
                if message!=0 && SetWindowSubclass(hwnd,Some(callback),ID,message as usize).as_bool(){
                    if !RegisterShellHookWindow(hwnd).as_bool(){let _=RemoveWindowSubclass(hwnd,Some(callback),ID);}
                }
            }
        }
    }).map_err(|error|error.to_string())
}
