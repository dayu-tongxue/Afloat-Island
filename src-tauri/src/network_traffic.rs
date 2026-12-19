use chrono::{Days, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io::Write, path::{Path, PathBuf}, sync::Mutex, time::{Duration, Instant, SystemTime}};
use tauri::{Manager, WebviewWindow};

pub const ID: &str = "afloat-tools.network-traffic";
#[derive(Clone, Copy, Default, Serialize, Deserialize, Debug, PartialEq, Eq)]
struct Bytes { down: u64, up: u64 }
impl Bytes {
    fn add(&mut self, other: Self) {
        self.down = self.down.saturating_add(other.down);
        self.up = self.up.saturating_add(other.up);
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Preferences { capsule: bool }
impl Default for Preferences {
    fn default() -> Self { Self { capsule: true } }
}
#[derive(Deserialize)]
struct LegacyDay { on: Bytes, off: Bytes, unknown: Bytes }
#[derive(Deserialize)]
#[serde(untagged)]
enum StoredDay { Total(Bytes), Legacy(LegacyDay) }
fn load_days<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<BTreeMap<NaiveDate, Bytes>, D::Error> {
    let days = BTreeMap::<NaiveDate, StoredDay>::deserialize(deserializer)?;
    Ok(days.into_iter().map(|(date, day)| (date, match day {
        StoredDay::Total(bytes) => bytes,
        StoredDay::Legacy(old) => {
            let mut total = old.on;
            total.add(old.off);
            total.add(old.unknown);
            total
        }
    })).collect())
}
#[derive(Default, Serialize, Deserialize)]
struct Saved {
    preferences: Preferences,
    #[serde(deserialize_with = "load_days")]
    days: BTreeMap<NaiveDate, Bytes>,
}
struct Sample { interfaces: BTreeMap<String, Bytes> }
#[derive(Default)]
struct State {
    saved: Saved,
    previous: Option<(Instant, SystemTime, Sample)>,
    speed: Option<Bytes>,
    error: Option<String>,
    dirty: bool,
    read_only: bool,
}
struct Traffic { path: PathBuf, state: Mutex<State> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    speed: Option<Bytes>, capsule: bool, preferences: Option<Preferences>,
    today: Option<NaiveDate>, days: Option<BTreeMap<NaiveDate, Bytes>>, error: Option<String>,
}

fn delta(before: &Sample, after: &Sample, monotonic: Duration, wall: Duration) -> Option<Bytes> {
    if monotonic < Duration::from_millis(250) || monotonic > Duration::from_millis(2500)
        || wall.abs_diff(monotonic) > Duration::from_millis(500)
        || before.interfaces.is_empty() || !before.interfaces.keys().eq(after.interfaces.keys()) { return None; }
    let mut bytes = Bytes::default();
    for (id, old) in &before.interfaces {
        let new = after.interfaces.get(id)?;
        bytes.add(Bytes { down: new.down.checked_sub(old.down)?, up: new.up.checked_sub(old.up)? });
    }
    Some(bytes)
}
fn save(path: &Path, saved: &Saved) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR, Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH}};
    let temp = path.with_extension("tmp");
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<_>>();
    let content = serde_json::to_vec(saved).map_err(|e| e.to_string())?;
    let mut file = fs::File::create(&temp).map_err(|e| e.to_string())?;
    file.write_all(&content).and_then(|_| file.sync_all()).map_err(|e| e.to_string())?;
    drop(file);
    unsafe { MoveFileExW(PCWSTR(wide(&temp).as_ptr()), PCWSTR(wide(path).as_ptr()), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) }.map_err(|e| e.to_string())
}
fn read_sample() -> Result<Sample, String> {
    use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_ROW2, MIB_IF_TABLE2};
    let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
    let result = unsafe { GetIfTable2(&mut table) };
    if result.0 != 0 || table.is_null() { return Err(format!("无法读取 Windows 网卡计数（{}）。", result.0)); }
    struct Table(*mut MIB_IF_TABLE2);
    impl Drop for Table { fn drop(&mut self) { unsafe { FreeMibTable(self.0.cast()); } } }
    let _table = Table(table);
    let rows = unsafe { std::slice::from_raw_parts(std::ptr::addr_of!((*table).Table).cast::<MIB_IF_ROW2>(), (*table).NumEntries as usize) };
    let mut interfaces = BTreeMap::new();
    for row in rows {
        let hardware = row.InterfaceAndOperStatusFlags._bitfield & 1 != 0;
        let active = row.OperStatus.0 == 1;
        let id = format!("{:?}", row.InterfaceGuid);
        if hardware && active && matches!(row.Type, 6 | 71 | 243 | 244) && row.TunnelType.0 == 0 {
            interfaces.insert(id, Bytes { down: row.InOctets, up: row.OutOctets });
        }
    }
    Ok(Sample { interfaces })
}

fn allowed(app: &tauri::AppHandle) -> bool {
    app.try_state::<crate::plugins::PluginStore>().is_some_and(|plugins| plugins.external_enabled(ID))
}
pub fn initialize(app: &tauri::AppHandle, root: &Path) {
    let path = root.join("network-traffic.json");
    let (saved, error) = match fs::read(&path) {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(saved) => (saved,None), Err(_) => (Saved::default(),Some("流量历史无法读取，请备份并修复 network-traffic.json 后重启。".into())),
        },
        Err(e) if e.kind()==std::io::ErrorKind::NotFound => (Saved::default(),None),
        Err(e) => (Saved::default(),Some(format!("无法读取流量历史：{e}"))),
    };
    app.manage(Traffic { path, state: Mutex::new(State { saved, read_only: error.is_some(), error, ..State::default() }) });
    let app = app.clone();
    std::thread::spawn(move || {

        loop {
            let traffic = app.state::<Traffic>();
            {
                if let Ok(mut state) = traffic.state.lock() {

                    if state.read_only { /* Preserve unreadable history on disk. */ }
                    else if !allowed(&app) { state.previous = None; state.speed = None; }
                    else {
                        let now = Instant::now();
                        let wall = SystemTime::now();
                        state.speed = None;
                        match read_sample() {
                            Ok(sample) => {
                                state.error = None;
                                let date = Local::now().date_naive();
                                let earliest = date.checked_sub_days(Days::new(29)).unwrap_or(date);
                                let count = state.saved.days.len();
                                state.saved.days.retain(|day,_| *day >= earliest);
                                state.dirty |= count != state.saved.days.len();
                                if let Some((then, old_wall, old)) = state.previous.take() {
                                    let elapsed = now.duration_since(then);
                                    if let Some(bytes) = wall.duration_since(old_wall).ok().and_then(|span| delta(&old, &sample, elapsed, span)) {
                                        let rate = |n: u64| (n as f64 / elapsed.as_secs_f64()).round() as u64;
                                        state.speed = Some(Bytes { down: rate(bytes.down), up: rate(bytes.up) });
                                        if bytes != Bytes::default() {
                                            state.saved.days.entry(date).or_default().add(bytes);
                                            state.dirty = true;
                                        }
                                    }
                                }
                                state.previous = Some((now, wall, sample));
                            }
                            Err(error) => { state.previous = None; state.error = Some(error); }
                        }
                        if state.dirty {
                            match save(&traffic.path, &state.saved) {
                                Ok(()) => state.dirty = false,
                                Err(e) => state.error = Some(format!("流量记录尚未保存：{e}")),
                            }
                        }
                    }
                }
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
}

pub(crate) fn pause(window: &WebviewWindow) {
    if let Some(traffic) = window.try_state::<Traffic>() {
        if let Ok(mut state) = traffic.state.lock() {
            state.previous = None;
            state.speed = None;
        }
    }
}

#[tauri::command]
pub fn traffic_snapshot(window: WebviewWindow, details: bool) -> Result<Snapshot, String> {
    if window.label() != "main" || !allowed(window.app_handle()) { return Err("网络流量插件未启用。".into()); }
    let traffic = window.state::<Traffic>();
    let state = traffic.state.lock().map_err(|e| e.to_string())?;
    let date = Local::now().date_naive();
    Ok(Snapshot { speed: state.speed, capsule: state.saved.preferences.capsule,
        preferences: details.then(|| state.saved.preferences.clone()), today: details.then_some(date),
        days: details.then(|| state.saved.days.range(date.checked_sub_days(Days::new(29)).unwrap_or(date)..=date).map(|(d,v)| (*d,v.clone())).collect()),
        error: details.then(|| state.error.clone()).flatten() })
}
#[tauri::command]
pub fn traffic_preferences(window: WebviewWindow, preferences: Preferences) -> Result<(), String> {
    if window.label() != "main" || !allowed(window.app_handle()) { return Err("网络流量插件未启用。".into()); }
    let traffic = window.state::<Traffic>();
    let mut state = traffic.state.lock().map_err(|e| e.to_string())?;
    if state.read_only { return Err(state.error.clone().unwrap_or_default()); }
    let old = std::mem::replace(&mut state.saved.preferences, preferences);
    if let Err(error) = save(&traffic.path, &state.saved) { state.saved.preferences = old; return Err(error); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn first_install_enables_capsule_and_preserves_explicit_choice() {
        assert!(Saved::default().preferences.capsule);
        let saved: Saved = serde_json::from_str(r#"{"preferences":{"capsule":false},"days":{}}"#).unwrap();
        assert!(!saved.preferences.capsule);
        let restored: Saved = serde_json::from_slice(&serde_json::to_vec(&saved).unwrap()).unwrap();
        assert!(!restored.preferences.capsule);
    }
    #[test]
    fn windows_can_read_the_interface_table() {
        read_sample().expect("Windows interface counters must be readable");
    }
    #[test]
    fn legacy_totals_merge_once_and_capsule_setting_survives() {
        let raw = br#"{"preferences":{"capsule":true,"adapter":"old"},"days":{"2026-12-04":{"on":{"down":10,"up":1},"off":{"down":20,"up":2},"unknown":{"down":30,"up":3}},"2026-12-05":{"down":4,"up":7}}}"#;
        let saved: Saved = serde_json::from_slice(raw).unwrap();
        assert!(saved.preferences.capsule);
        assert_eq!(saved.days[&NaiveDate::from_ymd_opt(2026,12,4).unwrap()], Bytes {down:60,up:6});
        assert_eq!(saved.days[&NaiveDate::from_ymd_opt(2026,12,5).unwrap()], Bytes {down:4,up:7});
        let encoded = serde_json::to_vec(&saved).unwrap();
        let reopened: Saved = serde_json::from_slice(&encoded).unwrap();
        assert_eq!(saved.days, reopened.days);
        assert!(serde_json::from_slice::<Saved>(br#"{"preferences":{"capsule":false},"days":{"2026-12-05":{"up":4}}}"#).is_err());
    }
    #[test]
    fn drops_reset_switch_and_sleep_intervals() {
        let one = Duration::from_secs(1);
        let sample = |id: &str, down, up| Sample { interfaces: [(id.into(), Bytes { down, up })].into() };
        let start = sample("wifi",100,200);
        let next = sample("wifi",200,301);
        assert!(delta(&start,&sample("wifi",80,300),one,one).is_none());
        assert!(delta(&start,&sample("ethernet",200,300),one,one).is_none());
        assert!(delta(&start,&next,one,Duration::from_secs(900)).is_none());
        assert!(delta(&start,&next,Duration::from_secs(3),Duration::from_secs(3)).is_none());
        assert_eq!(delta(&start,&next,one,one).unwrap(), Bytes {down:100,up:101});
    }
}

