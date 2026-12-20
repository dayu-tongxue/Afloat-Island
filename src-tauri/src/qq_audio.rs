use windows::{core::{Interface, PCWSTR, PWSTR, w}, Win32::{
    Media::Audio::{*, Endpoints::IAudioMeterInformation},
    System::{Com::{CoCreateInstance, CLSCTX_ALL}, Threading::*},
    Foundation::CloseHandle, Storage::FileSystem::*}};
use std::time::{Duration, Instant};

fn peak(pids: &[u32]) -> windows::core::Result<Option<f32>> {
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        let mut max_peak: Option<f32> = None;
        for i in 0..devices.GetCount()? {
            let Ok(device) = devices.Item(i) else { continue };
            let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let Ok(sessions) = manager.GetSessionEnumerator() else { continue };
            for j in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(session) = sessions.GetSession(j) else { continue };
                let Ok(control) = session.cast::<IAudioSessionControl2>() else { continue };
                if !control.GetProcessId().is_ok_and(|pid| pids.contains(&pid)) { continue; }
                let Ok(meter) = session.cast::<IAudioMeterInformation>() else { continue };
                if let Ok(level) = meter.GetPeakValue() {
                    max_peak = Some(max_peak.unwrap_or_default().max(level));
                }
            }
        }
        Ok(max_peak)
    }
}

fn version(pid: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = vec![0u16; 32768];
        let mut len = path.len() as u32 - 1;
        let result = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        result.ok()?;
        let file = PCWSTR(path.as_ptr());
        let size = GetFileVersionInfoSizeW(file, None);
        if size == 0 || size > 4194304 { return None; }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(file, None, size, data.as_mut_ptr().cast()).ok()?;
        let mut ptr = std::ptr::null_mut();
        if !VerQueryValueW(data.as_ptr().cast(), w!("\\"), &mut ptr, &mut len).as_bool()
            || ptr.is_null() || (len as usize) < std::mem::size_of::<VS_FIXEDFILEINFO>() { return None; }
        let v = ptr.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        Some(format!("{}.{}.{}.{}", v.dwFileVersionMS >> 16, v.dwFileVersionMS & 65535,
                     v.dwFileVersionLS >> 16, v.dwFileVersionLS & 65535))
    }
}

#[derive(Default)]
struct Detector {
    pids: Vec<u32>,
    version: Option<String>,
    last_sound: Option<Instant>,
    active: bool,
}
impl Detector {
    fn update(&mut self, sound: bool, now: Instant) -> bool {
        let age = self.last_sound.map(|last| now.duration_since(last));
        if sound {
            self.active = age.is_some_and(|d| d < Duration::from_secs(3)) &&
                (self.active || age.is_some_and(|d| d >= Duration::from_millis(200)));
            if self.active || age.is_none_or(|d| d >= Duration::from_secs(3)) { self.last_sound = Some(now); }
        } else if age.is_none_or(|d| d >= Duration::from_secs(3)) {
            self.active = false;
            self.last_sound = None;
        } else if !self.active { self.last_sound = None; }
        self.active
    }
}

#[derive(serde::Serialize, Debug, Default)]
pub(super) struct Probe {
    pub version: Option<String>,
    pub output: Option<bool>,
    pub active: bool,
}

pub(super) fn probe(processes: &[(u32, &'static str)]) -> Probe {
    thread_local! { static STATE: std::cell::RefCell<Detector> = Default::default(); }
    STATE.with_borrow_mut(|state| {
        let mut pids: Vec<_> = processes.iter().filter(|(_,kind)| *kind=="qq").map(|x| x.0).collect();
        pids.sort_unstable();
        if state.pids != pids {
            *state = Detector { version: pids.iter().find_map(|pid| version(*pid)), pids, ..Default::default() };
        }
        if state.pids.is_empty() { return Probe::default(); }
        let output = peak(&state.pids).ok().flatten().map(|v| v > 0.0001);
        Probe {version:state.version.clone(), output, active:state.update(output==Some(true), Instant::now())}
    })
}

#[test]
fn silence_grace() {
    let mut state=Detector::default();
    let t=Instant::now();
    assert!(!state.update(true,t));
    assert!(state.update(true,t+Duration::from_secs(1)));
    assert!(state.update(false,t+Duration::from_secs(2)));
    assert!(!state.update(false,t+Duration::from_secs(4)));
}

#[test]
#[ignore = "Requires QQ Music playback"]
fn live_qq_meter() {
    unsafe {windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED)}.unwrap();
    let manager = super::Manager::RequestAsync().and_then(|op|op.get()).unwrap();
    let mut detected = false;
    for _ in 0..5 {
        let processes = super::player_processes("qq");
        let reading = probe(&processes);
        let smtc = manager.GetSessions().unwrap().into_iter().any(|s|s.SourceAppUserModelId().ok().is_some_and(|id|super::provider(&id.to_string())==Some("qq")));
        println!("{reading:?} smtc={smtc}");
        detected |= reading.active;
        std::thread::sleep(Duration::from_millis(500));
    }
    assert!(detected);
}
