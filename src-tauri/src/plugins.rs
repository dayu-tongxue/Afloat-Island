use base64::{engine::general_purpose::STANDARD, Engine};
use image::ImageDecoder;
use serde::{Deserialize, Serialize};
use std::{borrow::Cow, fs, io::Cursor, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager, WebviewWindow};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    schema_version: u32,
    id: String,
    name: String,
    version: String,
    page: Page,
    icon_png: Option<String>,
    width_tier: Option<u8>,
    api_version: Option<u32>,
    kind: Option<String>,
    capabilities: Option<Vec<String>>,
    entry_html: Option<String>,
    author: Option<String>,
    description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    capsule: Option<Capsule>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Capsule { version: u8, wide: CapsuleLayout, compact: Option<CapsuleLayout> }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CapsuleLayout { groups: Vec<CapsuleGroup>, gap: Option<CapsuleGap> }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CapsuleGroup {
    text: Option<String>, unit: Option<String>, binding: Option<CapsuleBinding>,
    icon: Option<CapsuleIcon>, align: Option<CapsuleAlign>, tone: Option<CapsuleTone>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum CapsuleGap { Tight, Normal }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum CapsuleIcon { Down, Up, Plugin }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum CapsuleAlign { Start, Center, End }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum CapsuleTone { Primary, Muted }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum CapsuleBinding { Summary, TrafficDown, TrafficUp }

impl Capsule {
    fn valid(&self, id: &str) -> bool {
        let valid_text = |text: Option<&str>, limit| text.is_none_or(|text| {
            !text.is_empty() && text.chars().count() <= limit && !text.chars().any(|c| {
                c.is_control() || matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
            })
        });
        self.version == 1 && std::iter::once(&self.wide).chain(self.compact.as_ref()).all(|layout| {
            (1..=2).contains(&layout.groups.len()) && layout.groups.iter().all(|group| {
                let live = matches!(group.binding, Some(CapsuleBinding::TrafficDown | CapsuleBinding::TrafficUp));
                (group.text.is_some() || group.binding.is_some()) && valid_text(group.text.as_deref(), 24)
                    && valid_text(group.unit.as_deref(), 8)
                    && (!live || (id == crate::network_traffic::ID && group.unit.is_none()))
            })
        })
    }
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Page {
    QuickNotes,
    Pomodoro,
    Messages,
    Mail,
    PhoneTransfer,
    ExternalPage,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    manifest: Manifest,
    enabled: bool,
    height_tier: u8,
    #[serde(default)]
    width_tier: Option<u8>,
    roundness: u8,
    #[serde(default)]
    custom_roundness: Option<bool>,
    #[serde(default)]
    clock: Option<crate::pomodoro::Clock>,
}

pub struct PluginStore {
    path: PathBuf,
    items: Mutex<Vec<Installed>>,
}
impl PluginStore {
    pub(crate) fn external_enabled(&self,id:&str)->bool{
        self.items.lock().is_ok_and(|items| items.iter().any(|p| p.enabled && p.manifest.id==id && matches!(p.manifest.page,Page::ExternalPage)))
    }
    pub(crate) fn external_page(&self,id:&str)->Option<String>{
        self.items.lock().ok()?.iter().find(|p|p.enabled && p.manifest.id==id && matches!(p.manifest.page,Page::ExternalPage))?.manifest.entry_html.clone()
    }
    pub(crate) fn transfer_enabled(&self) -> bool {
        self.items.lock().is_ok_and(|items| items.iter().any(|p| p.enabled && matches!(p.manifest.page, Page::PhoneTransfer)))
    }
    pub(crate) fn mail_enabled(&self) -> bool {
        self.items.lock().is_ok_and(|items| items.iter().any(|p| p.enabled && matches!(p.manifest.page, Page::Mail)))
    }
    pub(crate) fn messages_enabled(&self,id:&str)->bool {
        self.items.lock().is_ok_and(|items|items.iter().any(|p|p.enabled && p.manifest.id==id && matches!(p.manifest.page,Page::Messages)))
    }
    pub(crate) fn has_quick_notes(&self)->Result<bool,String>{
        Ok(self.items.lock().map_err(err)?.iter().any(|row|row.manifest.page==Page::QuickNotes))
    }
    pub(crate) fn has_bundled(&self,id:&str)->Result<bool,String>{
        Ok(self.items.lock().map_err(err)?.iter().any(|row| row.manifest.id==id))
    }
    pub(crate) fn retire_bundled_countdown(&self) -> Result<(), String> {
        const ID: &str = "example.countdown";
        if self.has_bundled(ID)? {
            self.change(|rows| {
                rows.retain(|row| row.manifest.id != ID);
                Ok(())
            })?;
        }
        Ok(())
    }
    pub(crate) fn upgrade_stock_page(&self, source: &str) -> Result<crate::bundled_plugins::Upgrade, String> {
        use sha2::{Digest, Sha256};
        let target = parse(source)?;
        // Frozen manifests retain the provenance of versions actually shipped by this host.
        const STOCK: &[&str] = &[
            include_str!("../../stock-manifests/Afloat-Link-Collector-1.0.14.island-plugin"),
            include_str!("../../stock-manifests/Afloat-Link-Collector-1.0.15.island-plugin"),
            include_str!("../../stock-manifests/Afloat-Link-Collector-1.0.17.island-plugin"),
            include_str!("../../stock-manifests/Island-Rebuild-Mail.island-plugin.json"),
            include_str!("../../stock-manifests/Island-Rebuild-Messages.island-plugin.json"),
            include_str!("../../stock-manifests/Island-Rebuild-Phone-Transfer.island-plugin.json"),
            include_str!("../../stock-manifests/Island-Rebuild-Pomodoro.island-plugin.json"),
            include_str!("../../stock-manifests/afloat-tools.network-traffic-1.1.0.island-plugin"),
            include_str!("../../stock-manifests/afloat-tools.network-traffic-1.1.1.island-plugin"),
            include_str!("../../stock-manifests/quick-notes.json"),
        ];
        let known: Vec<serde_json::Value> = STOCK.iter().map(|source| parse(source).and_then(|m|serde_json::to_value(m).map_err(err))).collect::<Result<_,_>>()?;
        let stock = |row: &Installed| {
            let m = &row.manifest;
            if m.id != target.id || m.page != target.page || !crate::bundled_plugins::newer(&target.version,&m.version) { return false; }
            if serde_json::to_value(m).is_ok_and(|value|known.contains(&value)) { return true; }
            // Archived 1.0.16 has recorded HTML/icon digests, and the other metadata
            // must match the official 1.0.17 snapshot. Preserve custom manifests.
            if m.id == "afloat-tools.link-collector" && m.version == "1.0.16" {
                let hash=|value: Option<&str>|value.map(|v|format!("{:x}",Sha256::digest(v.as_bytes())));
                if hash(m.entry_html.as_deref()).as_deref()!=Some("ef163c7d59c9fb5a9d5f2f7d649ca5873af38833ac1ea193beee0731ad644cd7")
                    || hash(m.icon_png.as_deref()).as_deref()!=Some("5396456359860354865362287f91d8cf93fedeef18212fb82e5707152be442d4") { return false; }
                if let Ok(mut official)=parse(include_str!("../../stock-manifests/Afloat-Link-Collector-1.0.17.island-plugin")) {
                    official.version=m.version.clone();
                    official.entry_html=m.entry_html.clone();
                    official.icon_png=m.icon_png.clone();
                    return serde_json::to_value(&official).ok()==serde_json::to_value(m).ok();
                }
            }
            false
        };
        if !self.items.lock().map_err(err)?.iter().any(stock) { return Ok(None); }
        let mut upgraded = None;
        self.change(|rows| {
            if let Some(row) = rows.iter_mut().find(|row| stock(row)) {
                let from=row.manifest.version.clone();
                replace_manifest(row, target.clone(), false)?;
                upgraded=Some((from,target.version.clone()));
            }
            Ok(())
        })?;
        Ok(upgraded)
    }
    pub(crate) fn add_bundled(&self,source:&str)->Result<(),String>{
        let manifest=parse(source)?;
        self.change(|rows|{
            if rows.iter().any(|row|row.manifest.id==manifest.id){return Ok(());}
            if rows.len()>=64{return Err("最多安装 64 个插件".into());}
            if matches!(manifest.page,Page::Messages|Page::Pomodoro) && rows.iter().any(|row|row.manifest.page==manifest.page){
                return Err("已有同类型插件，请先卸载该插件。".into());
            }
            let tomato=manifest.page==Page::Pomodoro;
            rows.push(Installed{manifest,enabled:true,height_tier:if tomato{2}else{3},width_tier:None,roundness:if tomato{26}else{22},custom_roundness:Some(tomato),clock:None});
            Ok(())
        }).map(|_|())
    }
    pub fn open(path: PathBuf) -> Result<Self, String> {
        let mut items: Vec<Installed> = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(err)?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(err(error)),
        };
        for item in &mut items {
            item.custom_roundness.get_or_insert(item.roundness != 22);
        }
        Ok(Self {
            path,
            items: Mutex::new(items),
        })
    }
    pub(crate) fn clock<T>(&self,id:&str, run:impl FnOnce(&mut crate::pomodoro::Clock)->Result<T,String>)->Result<T,String>{
        let mut current=self.items.lock().map_err(err)?;
        let index=current.iter().position(|item|item.enabled && item.manifest.id==id && matches!(item.manifest.page, Page::Pomodoro)).ok_or("番茄钟未启用")?;
        let mut clock=current[index].clock.clone().unwrap_or_default();
        let before=serde_json::to_vec(&clock).map_err(err)?;
        let report=run(&mut clock)?;
        if before!=serde_json::to_vec(&clock).map_err(err)? {
            let mut next=current.clone();
            next[index].clock=Some(clock);
            let bytes=serde_json::to_vec(&next).map_err(err)?;
            let temporary=self.path.with_extension("pending");
            fs::write(&temporary,bytes).map_err(err)?;
            fs::rename(temporary,&self.path).map_err(err)?;
            *current=next;
        }
        Ok(report)
    }
    fn change(
        &self,
        apply: impl FnOnce(&mut Vec<Installed>) -> Result<(), String>,
    ) -> Result<Vec<Installed>, String> {
        let mut current = self.items.lock().map_err(err)?;
        let mut next = current.clone();
        apply(&mut next)?;
        let bytes = serde_json::to_vec(&next).map_err(err)?;
        let temporary = self.path.with_extension("pending");
        fs::write(&temporary, bytes).map_err(err)?;
        fs::rename(temporary, &self.path).map_err(err)?;
        *current = next.clone();
        Ok(next)
    }
}
fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}
fn settings(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "settings" {
        Ok(())
    } else {
        Err("Unexpected window".into())
    }
}
fn parse(source: &str) -> Result<Manifest, String> {
    if source.len() > 1_200_000 {
        return Err("插件包过大".into());
    }
    let mut manifest: Manifest = serde_json::from_str(source.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("插件格式无效：{e}"))?;
    if manifest.schema_version != 1 {
        return Err("此版本小岛不支持该插件格式".into());
    }
    if !(3..=64).contains(&manifest.id.len())
        || !manifest.id.starts_with(|c: char| c.is_ascii_lowercase())
        || !manifest
            .id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'.' | b'-'))
    {
        return Err("插件 ID 只能包含小写字母、数字、点和横线，并须以小写字母开头".into());
    }
    if matches!(manifest.page, Page::PhoneTransfer) != (manifest.id == "island.phone-transfer") {
        return Err("手机互传插件须使用 island.phone-transfer 标识。".into());
    }
    if matches!(manifest.page, Page::Mail) != (manifest.id == crate::mail::PLUGIN_ID) {
        return Err("邮箱插件须使用 island.mail 标识。".into());
    }
    let declared=manifest.kind.is_some()||manifest.capabilities.is_some();
    if declared && (!matches!(manifest.page,Page::ExternalPage)||manifest.kind.as_deref()!=Some("page")||manifest.capabilities.as_deref().is_none_or(|list|list!=["settings.local"])){return Err("只允许页面插件声明本插件设置能力。".into());}
    if matches!(manifest.page,Page::ExternalPage){
        if manifest.id.starts_with("island.") || !manifest.id.contains('.') || manifest.id.contains("..") || manifest.id.ends_with(['.','-']) {return Err("第三方插件需要独立的命名空间，例如 example.timer。".into());}
        if manifest.api_version!=Some(1) || manifest.entry_html.as_ref().is_none_or(|html|html.trim().is_empty()||html.len()>1024*1024) || manifest.icon_png.is_none(){return Err("页面插件需要 v1 接口、HTML 和 PNG 图标。".into());}
    }else if manifest.entry_html.is_some()||manifest.api_version.is_some(){return Err("内置页面清单不能提供脚本。".into());}
    if manifest.width_tier.is_some_and(|tier|!(1..=3).contains(&tier)){return Err("面板宽度须为 1–3 档".into());}
    if manifest.capsule.as_ref().is_some_and(|capsule| !matches!(manifest.page, Page::ExternalPage) || !capsule.valid(&manifest.id)) {
        return Err("胶囊描述无效，或插件没有该实时数据权限。".into());
    }
    manifest.name = manifest.name.trim().to_owned();
    if manifest.name.is_empty()
        || manifest.name.chars().count() > 24
        || manifest.name.chars().any(char::is_control)
    {
        return Err("插件名称须为 1–24 个字符".into());
    }
    if manifest.version.len() > 20
        || manifest.version.split('.').count() != 3
        || manifest
            .version
            .split('.')
            .any(|part| part.parse::<u32>().is_err() || !part.bytes().all(|c| c.is_ascii_digit()))
    {
        return Err("版本号须为数字形式，例如 1.0.0".into());
    }
    for (field, limit) in [(&mut manifest.author, 64), (&mut manifest.description, 600)] {
        if let Some(value) = field {
            let trimmed = value.trim();
            if trimmed.chars().count() > limit || trimmed.chars().any(|ch| ch.is_control() && !matches!(ch, '\n' | '\r' | '\t')) {
                return Err("插件作者或介绍格式无效".into());
            }
            *field = (!trimmed.is_empty()).then(|| trimmed.to_owned());
        }
    }
    if let Some(icon) = &manifest.icon_png {
        let bytes = STANDARD.decode(icon).map_err(|_| "图标编码无效")?;
        if bytes.len() > 65_536 {
            return Err("PNG 图标不能超过 64 KiB".into());
        }
        let image = decode_png(&bytes, 128, 128 * 128)?;
        // Validate all image data before rendering the icon in the host.
        if image.width() == 0 || image.height() == 0 {
            return Err("PNG 图标无效".into());
        }
    }
    Ok(manifest)
}
fn decode_png(bytes: &[u8], side: u32, pixels: u64) -> Result<image::RgbaImage, String> {
    let decoder =
        image::codecs::png::PngDecoder::new(Cursor::new(bytes)).map_err(|_| "PNG 图片无效")?;
    let (width, height) = decoder.dimensions();
    if width > side || height > side || u64::from(width) * u64::from(height) > pixels {
        return Err("PNG 图片尺寸超出限制".into());
    }
    image::DynamicImage::from_decoder(decoder)
        .map(|image| image.into_rgba8())
        .map_err(|_| "PNG 图片无效".into())
}

#[tauri::command]
pub fn plugin_inspect(window: WebviewWindow, source: String) -> Result<Manifest, String> {
    settings(&window)?;
    parse(&source)
}
#[tauri::command]
pub fn plugins_list(window: WebviewWindow) -> Result<Vec<Installed>, String> {
    let store = window.try_state::<PluginStore>().ok_or("插件正在初始化，请稍后重试")?;
    let result = store.items.lock().map_err(err)?.clone();
    Ok(result)
}
fn replace_manifest(existing:&mut Installed, manifest:Manifest, reload:bool) -> Result<(),String> {
    let external=|page:&Page| matches!(page,Page::ExternalPage);
    if (reload && existing.manifest.page!=manifest.page) || external(&existing.manifest.page)!=external(&manifest.page) {
        return Err("不能更改已安装插件的类型。".into());
    }
    let parts=|value:&str|value.split('.').map(|n|n.parse::<u32>().unwrap_or(0)).collect::<Vec<_>>();
    let order=parts(&manifest.version).cmp(&parts(&existing.manifest.version));
    if reload && order.is_lt(){return Err("不能重新加载较旧版本。".into());}
    if !reload && external(&manifest.page) && !order.is_gt(){return Err("页面插件只能升级到更高版本。".into());}
    if !reload && existing.manifest.version==manifest.version{return Err("这个版本已安装".into());}
    if existing.manifest.page!=Page::Pomodoro || manifest.page!=Page::Pomodoro {existing.clock=None;}
    existing.manifest=manifest;
    Ok(())
}

#[tauri::command]
pub fn plugin_install(window: WebviewWindow, source: String, replace_id: Option<String>) -> Result<Vec<Installed>, String> {
    settings(&window)?;
    let manifest = parse(&source)?;
    let _bundle=crate::bundled_plugins::lock()?;
    let id=manifest.id.clone();
    if replace_id.as_ref().is_some_and(|id|id!=&manifest.id){return Err("所选文件与当前插件不匹配。".into());}
    let items = window.try_state::<PluginStore>().ok_or("插件正在初始化，请稍后重试")?.change(|rows| {
        if matches!(manifest.page, Page::Messages) && rows.iter().any(|item| matches!(item.manifest.page, Page::Messages) && item.manifest.id != manifest.id) {return Err("只能安装一个消息插件".into());}
        if matches!(manifest.page, Page::Pomodoro) && rows.iter().any(|item| matches!(item.manifest.page, Page::Pomodoro) && item.manifest.id != manifest.id) {return Err("只能安装一个番茄钟插件".into());}
        if let Some(existing) = rows.iter_mut().find(|item| item.manifest.id == manifest.id) {
            replace_manifest(existing,manifest,replace_id.is_some())?;
        } else {
            if replace_id.is_some(){return Err("原插件已卸载。".into());}
            if rows.len() >= 64 {
                return Err("最多安装 64 个插件".into());
            }
            rows.push(Installed {
                manifest,
                enabled: true,
                height_tier: 3,
                width_tier: None,
                roundness: 22,
                custom_roundness: Some(false),
                clock: None,
            });
        }
        Ok(())
    })?;
    if let Some(mail) = window.try_state::<crate::mail::MailStore>() {
        mail.set_enabled(items.iter().any(|item| item.enabled && matches!(item.manifest.page, Page::Mail)));
    }
    if !items.iter().any(|item| item.enabled && matches!(item.manifest.page, Page::PhoneTransfer)) { crate::phone_transfer::stop(); }
    let _ = window.emit_to("main", "island-plugins", ());
    if let Some(root)=crate::data_dir::installed_root(){crate::bundled_plugins::mark_installed(&root,&id)?;}
    let _=window.emit("island-bundles-changed",());
    if let Some(id)=replace_id{let _=window.emit_to("main","island-plugin-reloaded",id);}
    Ok(items)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginChange {
    enabled: Option<bool>,
    direction: Option<i8>,
    height_tier: Option<u8>,
    width_tier: Option<u8>,
    reset_width_tier: Option<bool>,
    roundness: Option<u8>,
    reset_roundness: Option<bool>,
}
#[tauri::command]
pub fn plugin_change(
    window: WebviewWindow,
    id: String,
    change: PluginChange,
) -> Result<Vec<Installed>, String> {
    settings(&window)?;
    let items = window.try_state::<PluginStore>().ok_or("插件正在初始化，请稍后重试")?.change(|rows| {
        let index = rows
            .iter()
            .position(|item| item.manifest.id == id)
            .ok_or("插件不存在")?;
        let item = &mut rows[index];
        if let Some(value) = change.enabled {
            item.enabled = value;
            if !value {if let Some(clock)=&mut item.clock {clock.reset();}}
        }
        if let Some(value) = change.height_tier {
            item.height_tier = value.clamp(1, 5);
        }
        if change.reset_width_tier==Some(true){item.width_tier=None;}
        else if let Some(tier)=change.width_tier{
            if !(1..=3).contains(&tier){return Err("面板宽度须为 1–3 档".into());}
            item.width_tier=Some(tier);
        }
        if change.reset_roundness == Some(true) {
            item.custom_roundness = Some(false);
        } else if let Some(value) = change.roundness {
            item.roundness = value.min(50);
            item.custom_roundness = Some(true);
        }
        if let Some(direction) = change.direction {
            let next = index as isize + isize::from(direction.signum());
            if (0..rows.len() as isize).contains(&next) {
                rows.swap(index, next as usize);
            }
        }
        Ok(())
    })?;
    if let Some(mail) = window.try_state::<crate::mail::MailStore>() {
        mail.set_enabled(items.iter().any(|item| item.enabled && matches!(item.manifest.page, Page::Mail)));
    }
    if !items.iter().any(|item| item.enabled && matches!(item.manifest.page, Page::PhoneTransfer)) { crate::phone_transfer::stop(); }
    if id == crate::network_traffic::ID && !items.iter().any(|item| item.enabled && item.manifest.id == id) { crate::network_traffic::pause(&window); }
    let _ = window.emit_to("main", "island-plugins", ());
    Ok(items)
}

#[tauri::command]
pub async fn plugin_copy_image(window: WebviewWindow, png: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Unexpected window".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        if png.len() > 24_000_000 {
            return Err("图片太大，无法复制".into());
        }
        let decoded = STANDARD.decode(png).map_err(err)?;
        let image = decode_png(&decoded, 8192, 24_000_000)?;
        arboard::Clipboard::new()
            .map_err(err)?
            .set_image(arboard::ImageData {
                width: image.width() as usize,
                height: image.height() as usize,
                bytes: Cow::Owned(image.into_raw()),
            })
            .map_err(err)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reload_same_version_preserves_plugin_settings_and_rejects_downgrades() {
        let mut installed:Installed=serde_json::from_value(serde_json::json!({
            "manifest":{"schemaVersion":1,"id":"test.notes","name":"Notes","version":"1.2.0","page":"quick-notes"},
            "enabled":false,"heightTier":5,"widthTier":3,"roundness":14,"customRoundness":true
        })).unwrap();
        let mut replacement=installed.manifest.clone();
        replacement.name="New notes".into();
        assert!(replace_manifest(&mut installed,replacement.clone(),false).is_err());
        replace_manifest(&mut installed,replacement.clone(),true).unwrap();
        replacement.version="1.1.9".into();
        assert!(replace_manifest(&mut installed,replacement.clone(),true).is_err());
        assert_eq!(installed.manifest.name,"New notes");
        assert_eq!(installed.manifest.version,"1.2.0");
        assert!(!installed.enabled);
        assert_eq!((installed.height_tier,installed.width_tier,installed.roundness,installed.custom_roundness),(5,Some(3),14,Some(true)));
        replacement.version="1.2.1".into();
        replace_manifest(&mut installed,replacement,true).unwrap();
        assert_eq!(installed.manifest.version,"1.2.1");
    }
    #[test]
    fn accepts_data_only_packages_and_rejects_untrusted_extensions() {
        let source = r#"{"schemaVersion":1,"id":"notes.test","name":"速记","version":"1.0.0","page":"quick-notes"}"#;
        assert_eq!(parse(source).unwrap().id, "notes.test");
        assert!(parse(&source.replace("notes.test", "../notes")).is_err());
        assert!(parse(&source.replace(
            r#""page":"quick-notes""#,
            r#""page":"quick-notes","script":"run.js""#
        ))
        .is_err());
        assert!(parse(&source.replace(
            r#""page":"quick-notes""#,
            r#""page":"quick-notes","iconPng":"ZHVtbXk=""#
        ))
        .is_err());
    }
    #[test]
    fn accepts_transparent_png_and_limits_icon_dimensions() {
        use image::ImageEncoder;
        for width in [64, 129] {
            let mut png = Vec::new();
            image::codecs::png::PngEncoder::new(&mut png)
                .write_image(
                    &vec![0; width as usize * 4],
                    width,
                    1,
                    image::ExtendedColorType::Rgba8,
                )
                .unwrap();
            let source = serde_json::json!({"schemaVersion":1,"id":"notes.test","name":"速记",
                "version":"1.0.0","page":"quick-notes","iconPng":STANDARD.encode(png)})
            .to_string();
            assert_eq!(parse(&source).is_ok(), width == 64);
        }
    }
}

#[tauri::command]
pub fn plugin_remove(window:WebviewWindow,id:String)->Result<Vec<Installed>,String>{
    settings(&window)?;
    let _bundle=crate::bundled_plugins::lock()?;
    let root=crate::phone_package::root(&window)?;
    let items=window.try_state::<PluginStore>().ok_or("插件尚未初始化")?.change(|rows|{
        let index=rows.iter().position(|item|item.manifest.id==id).ok_or("插件未安装")?;
        if matches!(rows[index].manifest.page, Page::Mail) {
            window.try_state::<crate::mail::MailStore>().ok_or("邮箱配置不可用，请在设置中重试。")?.clear()?;
        }
        if matches!(rows[index].manifest.page,Page::PhoneTransfer){crate::phone_package::remove(&window)?;}
        crate::bundled_plugins::mark_removed(&root,&id)?;
        rows.remove(index);
        Ok(())
    })?;
    if !items.iter().any(|item| item.enabled && matches!(item.manifest.page, Page::PhoneTransfer)) { crate::phone_transfer::stop(); }
    if let Some(mail)=window.try_state::<crate::mail::MailStore>() {mail.set_enabled(items.iter().any(|row|row.enabled && row.manifest.page==Page::Mail));}
    if id == crate::network_traffic::ID && !items.iter().any(|item| item.enabled && item.manifest.id == id) { crate::network_traffic::pause(&window); }
    let _=window.emit("island-bundles-changed",());
    let _=window.emit_to("main","island-plugins",());
    Ok(items)
}


#[cfg(test)]
mod page_manifest_tests{
    use super::*;
    #[test]
    fn capsule_rejects_excess_groups_unknown_fields_and_unauthorized_live_bindings() {
        let describe = |json: serde_json::Value| serde_json::from_value::<Capsule>(json).unwrap();
        let make = |groups| serde_json::json!({"version":1,"wide":{"groups":groups}});
        let text = serde_json::json!({"text":"Notes","icon":"plugin"});
        assert!(describe(make(vec![text.clone()])).valid("example.notes"));
        assert!(!describe(make(vec![text.clone(),text.clone(),text])).valid("example.notes"));
        let traffic = describe(make(vec![serde_json::json!({"binding":"trafficDown","icon":"down"})]));
        assert!(!traffic.valid("example.notes"));
        assert!(traffic.valid(crate::network_traffic::ID));
        assert!(serde_json::from_value::<Capsule>(make(vec![serde_json::json!({"text":"x","css":"display:none"})])).is_err());
    }
    #[test]
    fn page_manifest_enforces_interface_and_namespace(){
        let source=include_str!("../../plugin-dev/page-template/manifest.json");
        let mut m:serde_json::Value=serde_json::from_str(source).unwrap();
        let object=m.as_object_mut().unwrap();
        object.remove("entry");object.remove("icon");
        m["schemaVersion"]=1.into();m["page"]="external-page".into();
        m["entryHtml"]=include_str!("../../plugin-dev/page-template/index.html").into();
        m["iconPng"]=STANDARD.encode(include_bytes!("../../plugin-dev/page-template/icon.png")).into();
        assert!(parse(&m.to_string()).is_ok());
        m["apiVersion"]=2.into();assert!(parse(&m.to_string()).is_err());
        m["apiVersion"]=1.into();m["id"]="island.example".into();assert!(parse(&m.to_string()).is_err());
        m["id"]="example.countdown".into();m["widthTier"]=4.into();assert!(parse(&m.to_string()).is_err());
    }
}

#[cfg(test)]
mod bundled_tests{
    use super::*;
    #[test]
    fn upgrade_614_original_page_packages_when_supplied() {
        let Some(previous) = std::env::var_os("ISLAND_PREVIOUS_RELEASE_RESOURCES") else { return; };
        let previous = PathBuf::from(previous);
        let root = std::env::temp_dir().join(format!("island-icons-{}", crate::phone_random::random().unwrap()));
        fs::create_dir(&root).unwrap();
        let path = root.join("plugins.json");
        let store = PluginStore::open(path.clone()).unwrap();
        for file in ["Afloat-Link-Collector-1.0.16.island-plugin", "afloat-tools.network-traffic-1.1.0.island-plugin"] {
            store.add_bundled(&fs::read_to_string(previous.join(file)).unwrap()).unwrap();
        }
        store.change(|rows| { rows[0].enabled = false; rows[0].height_tier = 5; rows[1].roundness = 31; Ok(()) }).unwrap();
        for _ in 0..2 {
            store.upgrade_stock_page(include_str!("../../release-resources/Afloat-Link-Collector-1.0.17.island-plugin")).unwrap();
            store.upgrade_stock_page(include_str!("../../release-resources/afloat-tools.network-traffic-1.1.1.island-plugin")).unwrap();
        }
        let saved = PluginStore::open(path).unwrap();
        let rows = saved.items.lock().unwrap();
        assert_eq!(rows[0].manifest.version, "1.0.17");
        assert_eq!(rows[1].manifest.version, "1.1.1");
        assert!(!rows[0].enabled);
        assert_eq!(rows[0].height_tier, 5);
        assert_eq!(rows[1].roundness, 31);
        drop(rows);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn upgrade_links_preserves_disabled_state_and_order(){
        let root=std::env::temp_dir().join(format!("island-links-{}",crate::phone_random::random().unwrap()));
        fs::create_dir(&root).unwrap();
        let path=root.join("plugins.json");
        let store=PluginStore::open(path.clone()).unwrap();
        store.add_bundled(include_str!("../../release-resources/Afloat-Link-Collector-1.0.14.island-plugin")).unwrap();
        store.change(|rows|{rows[0].enabled=false;rows[0].height_tier=5;Ok(())}).unwrap();
        for _ in 0..2 {store.upgrade_stock_page(include_str!("../../release-resources/Afloat-Link-Collector-1.0.17.island-plugin")).unwrap();}
        let saved=PluginStore::open(path).unwrap();
        let rows=saved.items.lock().unwrap();
        assert_eq!(rows.len(),1);
        assert_eq!(rows[0].manifest.version,"1.0.17");
        assert!(!rows[0].enabled);
        assert_eq!(rows[0].height_tier,5);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn frozen_traffic_and_builtin_upgrade_preserve_row_settings(){
        let root=std::env::temp_dir().join(format!("island-stock-{}",crate::phone_random::random().unwrap()));
        fs::create_dir(&root).unwrap();
        let store=PluginStore::open(root.join("plugins.json")).unwrap();
        store.add_bundled(include_str!("../../stock-manifests/afloat-tools.network-traffic-1.1.0.island-plugin")).unwrap();
        store.add_bundled(include_str!("../../stock-manifests/Island-Rebuild-Pomodoro.island-plugin.json")).unwrap();
        store.change(|rows|{rows[0].enabled=false;rows[0].height_tier=5;rows[0].width_tier=Some(3);rows[1].roundness=31;Ok(())}).unwrap();
        assert_eq!(store.upgrade_stock_page(include_str!("../../release-resources/afloat-tools.network-traffic-1.1.1.island-plugin")).unwrap(),Some(("1.1.0".into(),"1.1.1".into())));
        let target=include_str!("../../stock-manifests/Island-Rebuild-Pomodoro.island-plugin.json").replace("1.0.0","1.0.1");
        assert_eq!(store.upgrade_stock_page(&target).unwrap(),Some(("1.0.0".into(),"1.0.1".into())));
        let rows=store.items.lock().unwrap();
        assert!(!rows[0].enabled);
        assert_eq!(rows[0].height_tier,5);
        assert_eq!(rows[0].width_tier,Some(3));
        assert_eq!(rows[1].roundness,31);
        drop(rows);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn stock_upgrade_preserves_custom_metadata_and_newer_manifests(){
        let root=std::env::temp_dir().join(format!("island-stock-{}",crate::phone_random::random().unwrap()));
        fs::create_dir(&root).unwrap();
        let store=PluginStore::open(root.join("plugins.json")).unwrap();
        let source=include_str!("../../stock-manifests/Afloat-Link-Collector-1.0.14.island-plugin");
        let target=include_str!("../../release-resources/Afloat-Link-Collector-1.0.17.island-plugin");
        store.add_bundled(source).unwrap();
        store.change(|rows|{rows[0].manifest.description=Some("自定义说明".into());Ok(())}).unwrap();
        assert_eq!(store.upgrade_stock_page(target).unwrap(),None);
        assert_eq!(store.items.lock().unwrap()[0].manifest.version,"1.0.14");
        store.change(|rows|{rows[0].manifest=parse(target)?;Ok(())}).unwrap();
        assert_eq!(store.upgrade_stock_page(source).unwrap(),None);
        assert_eq!(store.items.lock().unwrap()[0].manifest.version,"1.0.17");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn bundled_entry_does_not_replace_existing_preferences(){
        let root=std::env::temp_dir().join(format!("island-bundle-{}",crate::phone_random::random().unwrap()));
        fs::create_dir(&root).unwrap();
        let path=root.join("plugins.json");
        let store=PluginStore::open(path.clone()).unwrap();
        let source=include_str!("../../Island-Rebuild-Pomodoro.island-plugin.json");
        store.add_bundled(source).unwrap();
        store.change(|rows|{rows[0].enabled=false;rows[0].height_tier=5;Ok(())}).unwrap();
        store.add_bundled(source).unwrap();
        let reloaded=PluginStore::open(path).unwrap();
        let rows=reloaded.items.lock().unwrap();
        assert_eq!(rows.len(),1);
        assert!(!rows[0].enabled);
        assert_eq!(rows[0].height_tier,5);
        fs::remove_dir_all(root).unwrap();
    }
}


