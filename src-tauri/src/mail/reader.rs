use super::{connect, credential, MailStore};
use imap_proto::{BodyParams, BodyStructure, MessageSection, SectionPath};
use serde::Serialize;
use std::{
    fs::OpenOptions,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::{Manager, WebviewWindow};

#[tauri::command]
pub fn mail_open_link(window: WebviewWindow, address: String) -> Result<(), String> {
    if window.label() != "main" || !window.try_state::<crate::plugins::PluginStore>().is_some_and(|store|store.mail_enabled()) {
        return Err("邮箱插件未启用。".into());
    }
    crate::open_in_default_browser(&crate::collected_address(&address)?)
}

const ATTACHMENT_LIMIT: usize = 25 * 1024 * 1024;
const TEXT_LIMIT: usize = 1024 * 1024;

#[derive(Clone, Serialize)]
struct Attachment {
    section: String,
    name: String,
    size: u32,
}
#[derive(Serialize)]
pub struct Reader {
    body: String,
    html: bool,
    attachments: Vec<Attachment>,
}
struct TextPart {
    path: Vec<u32>,
    html: bool,
}
fn parameter<'a>(params: &'a BodyParams<'_>, name: &str) -> Option<&'a str> {
    params
        .as_ref()?
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_ref())
}
fn parts(
    node: &BodyStructure<'_>,
    path: &mut Vec<u32>,
    text: &mut Vec<TextPart>,
    files: &mut Vec<Attachment>,
) {
    if path.len() > 24 || files.len() + text.len() >= 100 {
        return;
    }
    let (common, size) = match node {
        BodyStructure::Multipart { bodies, .. } => {
            for (index, child) in bodies.iter().enumerate() {
                path.push(index as u32 + 1);
                parts(child, path, text, files);
                path.pop();
            }
            return;
        }
        BodyStructure::Basic { common, other, .. }
        | BodyStructure::Text { common, other, .. }
        | BodyStructure::Message { common, other, .. } => (common, other.octets),
    };
    let name = common
        .disposition
        .as_ref()
        .and_then(|d| parameter(&d.params, "filename"))
        .or_else(|| parameter(&common.ty.params, "name"));
    let attachment = name.is_some()
        || common
            .disposition
            .as_ref()
            .is_some_and(|d| d.ty.eq_ignore_ascii_case("attachment"));
    let index = if path.is_empty() {
        vec![1]
    } else {
        path.clone()
    };
    if attachment && files.len() < 50 {
        files.push(Attachment {
            section: index
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join("."),
            name: name.unwrap_or("附件").chars().take(180).collect(),
            size,
        });
    } else if !attachment
        && common.ty.ty.eq_ignore_ascii_case("text")
        && ["plain", "html"]
            .iter()
            .any(|ty| common.ty.subtype.eq_ignore_ascii_case(ty))
    {
        text.push(TextPart {
            path: path.clone(),
            html: common.ty.subtype.eq_ignore_ascii_case("html"),
        });
    }
}
fn section<T: Read + Write>(
    session: &mut imap::Session<T>,
    uid: u32,
    path: &[u32],
    header: bool,
    limit: usize,
) -> Result<Vec<u8>, String> {
    let number = path
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(".");
    let (wire, key) = if path.is_empty() {
        if header {
            ("HEADER".into(), SectionPath::Full(MessageSection::Header))
        } else {
            ("TEXT".into(), SectionPath::Full(MessageSection::Text))
        }
    } else if header {
        (
            format!("{number}.MIME"),
            SectionPath::Part(path.to_vec(), Some(MessageSection::Mime)),
        )
    } else {
        (number, SectionPath::Part(path.to_vec(), None))
    };
    let response = session
        .uid_fetch(
            uid.to_string(),
            format!("(UID BODY.PEEK[{wire}]<0.{}>)", limit + 1),
        )
        .map_err(|_| "无法读取邮件内容，请重试。")?;
    let bytes = response
        .iter()
        .find(|entry| entry.uid == Some(uid))
        .and_then(|entry| entry.section(&key))
        .ok_or("邮件内容已不可用，请刷新列表。")?;
    if bytes.len() > limit {
        return Err("邮件内容超过岛内读取上限，请在网页版查看。".into());
    }
    Ok(bytes.to_vec())
}
fn decode<T: Read + Write>(
    session: &mut imap::Session<T>,
    uid: u32,
    path: &[u32],
    limit: usize,
    as_text: bool,
) -> Result<Vec<u8>, String> {
    let mut raw = section(session, uid, path, true, 64 * 1024)?;
    if !raw.ends_with(b"\r\n\r\n") && !raw.ends_with(b"\n\n") {
        if !raw.ends_with(b"\n") {
            raw.extend_from_slice(b"\r\n");
        }
        raw.extend_from_slice(b"\r\n");
    }
    raw.extend(section(session, uid, path, false, limit)?);
    let mime = mailparse::parse_mail(&raw).map_err(|_| "邮件内容格式无效。")?;
    if as_text {
        mime.get_body()
            .map(String::into_bytes)
            .map_err(|_| "无法解码邮件正文。".into())
    } else {
        mime.get_body_raw().map_err(|_| "无法解码附件。".into())
    }
}
fn require_validity<T: Read + Write>(
    session: &mut imap::Session<T>,
    validity: u32,
) -> Result<(), String> {
    let mailbox = session
        .examine("INBOX")
        .map_err(|_| "无法打开只读收件箱。")?;
    if mailbox.uid_validity != Some(validity) {
        return Err("收件箱标识已变更，请刷新后重试。".into());
    }
    Ok(())
}
fn structure<T: Read + Write>(
    session: &mut imap::Session<T>,
    uid: u32,
) -> Result<(Vec<TextPart>, Vec<Attachment>), String> {
    let response = session
        .uid_fetch(uid.to_string(), "(UID BODYSTRUCTURE)")
        .map_err(|_| "无法读取邮件结构。")?;
    let node = response
        .iter()
        .find(|entry| entry.uid == Some(uid))
        .and_then(|entry| entry.bodystructure())
        .ok_or("邮件已不可用，请刷新列表。")?;
    let mut text = Vec::new();
    let mut files = Vec::new();
    parts(node, &mut Vec::new(), &mut text, &mut files);
    Ok((text, files))
}
fn account(window: &WebviewWindow, email: &str) -> Result<super::Account, String> {
    if window.label() != "main" || !window.try_state::<crate::plugins::PluginStore>().is_some_and(|store|store.mail_enabled()) {
        return Err("邮箱插件未启用。".into());
    }
    let store = window.try_state::<MailStore>().ok_or("邮箱配置不可用，请在设置中重试。")?;
    let state = store.state.lock().map_err(|_| "邮箱设置暂不可用。")?;
    state
        .accounts
        .iter()
        .find(|account| account.email == email)
        .cloned()
        .ok_or_else(|| "邮箱账号不存在。".into())
}
#[tauri::command]
pub async fn mail_read(
    window: WebviewWindow,
    email: String,
    uid: u32,
    validity: u32,
) -> Result<Reader, String> {
    if uid == 0 || validity == 0 {
        return Err("无效邮件标识。".into());
    }
    let account = account(&window, &email)?;
    tauri::async_runtime::spawn_blocking(move || {
        let secret = credential(&account.email)?
            .get_password()
            .map_err(|_| "请重新授权邮箱。")?;
        let mut session = connect(&account, &secret, |_| Ok(()))?;
        require_validity(&mut session, validity)?;
        let (text, attachments) = structure(&mut session, uid)?;
        let chosen = text.iter().find(|part| !part.html).or_else(|| text.first());
        let (body, html) = match chosen {
            Some(part) => (
                String::from_utf8(decode(&mut session, uid, &part.path, TEXT_LIMIT, true)?)
                    .map_err(|_| "正文编码无效。")?,
                part.html,
            ),
            None => (String::new(), false),
        };
        Ok(Reader {
            body,
            html,
            attachments,
        })
    })
    .await
    .map_err(|_| "邮件读取未完成。")?
}
fn safe_name(name: &str) -> String {
    let name: String = name
        .chars()
        .filter(|c| !c.is_control())
        .map(|c| if "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .take(160)
        .collect();
    let name = name.trim_matches([' ', '.']);
    let head = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    if name.is_empty()
        || matches!(
            head.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || ["COM", "LPT"].iter().any(|prefix| {
            head.strip_prefix(prefix).is_some_and(|suffix| {
                matches!(
                    suffix,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
        })
    {
        format!("附件_{name}")
    } else {
        name.into()
    }
}
fn save_unique(dir: &Path, name: &str, bytes: &[u8]) -> std::io::Result<PathBuf> {
    let name = safe_name(name);
    let path = Path::new(&name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("附件");
    let suffix = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| format!(".{s}"))
        .unwrap_or_default();
    for index in 1..=1000 {
        let candidate = dir.join(if index == 1 {
            name.clone()
        } else {
            format!("{stem} ({index}){suffix}")
        });
        let mut file = match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        };
        let result = file.write_all(bytes).and_then(|_| file.sync_all());
        drop(file);
        if let Err(error) = result {
            let _ = std::fs::remove_file(&candidate);
            return Err(error);
        }
        return Ok(candidate);
    }
    Err(std::io::Error::other("too many attachment name conflicts"))
}
#[tauri::command]
pub async fn mail_save_attachment(
    window: WebviewWindow,
    email: String,
    uid: u32,
    validity: u32,
    part: String,
) -> Result<String, String> {
    if uid == 0 || validity == 0 || part.len() > 150 {
        return Err("无效附件标识。".into());
    }
    let account = account(&window, &email)?;
    let downloads = window
        .path()
        .download_dir()
        .map_err(|_| "找不到 Windows 下载目录。")?;
    tauri::async_runtime::spawn_blocking(move || {
        let secret = credential(&account.email)?
            .get_password()
            .map_err(|_| "请重新授权邮箱。")?;
        let mut session = connect(&account, &secret, |_| Ok(()))?;
        require_validity(&mut session, validity)?;
        let (_, files) = structure(&mut session, uid)?;
        let file = files
            .iter()
            .find(|file| file.section == part)
            .ok_or("附件已变化，请重新打开邮件。")?;
        // Base64 and quoted-printable may be larger on the wire than the decoded file.
        let wire_limit = ATTACHMENT_LIMIT * 3 + 1024 * 1024;
        if file.size as usize > wire_limit {
            return Err("附件超过 25 MB，请从网页版保存。".into());
        }
        let indices = part
            .split('.')
            .map(str::parse::<u32>)
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| "附件编号无效。")?;
        let bytes = decode(&mut session, uid, &indices, wire_limit, false)?;
        if bytes.len() > ATTACHMENT_LIMIT {
            return Err("附件超过 25 MB，请从网页版保存。".into());
        }
        let saved = save_unique(&downloads, &file.name, &bytes)
            .map_err(|_| "无法保存附件，请检查下载目录。")?;
        Ok(saved.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "附件保存未完成。")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::RefCell, io::Cursor, rc::Rc};

    struct Wire {
        input: Cursor<Vec<u8>>,
        commands: Rc<RefCell<Vec<u8>>>,
    }
    impl Read for Wire {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            self.input.read(out)
        }
    }
    impl Write for Wire {
        fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
            self.commands.borrow_mut().write(data)
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    #[test]
    fn reads_only_selected_mime_parts_after_checking_uidvalidity() {
        let header =
            "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n";
        let body = "5rWL6K+V";
        let wire=format!(
            "* OK test\r\na1 OK login\r\n* 1 EXISTS\r\n* OK [UIDVALIDITY 7] stable\r\na2 OK [READ-ONLY] selected\r\n* 1 FETCH (UID 13 BODYSTRUCTURE ((\"TEXT\" \"PLAIN\" (\"CHARSET\" \"UTF-8\") NIL NIL \"BASE64\" 8 1)(\"APPLICATION\" \"OCTET-STREAM\" (\"NAME\" \"file.bin\") NIL NIL \"BASE64\" 4) \"MIXED\"))\r\na3 OK structure\r\n* 1 FETCH (UID 13 BODY[1.MIME]<0> {{{}}}\r\n{})\r\na4 OK header\r\n* 1 FETCH (UID 13 BODY[1]<0> {{{}}}\r\n{})\r\na5 OK selected part\r\n* 1 EXISTS\r\n* OK [UIDVALIDITY 8] changed\r\na6 OK [READ-ONLY] selected\r\n",
            header.len(),header,body.len(),body
        );
        let commands = Rc::new(RefCell::new(Vec::new()));
        let mut client = imap::Client::new(Wire {
            input: Cursor::new(wire.into_bytes()),
            commands: commands.clone(),
        });
        client.read_greeting().unwrap();
        let mut session = client
            .login("fixture", "fixture")
            .map_err(|(e, _)| e)
            .unwrap();
        require_validity(&mut session, 7).unwrap();
        let (text, files) = structure(&mut session, 13).unwrap();
        assert_eq!(text[0].path, [1]);
        assert_eq!(files[0].section, "2");
        assert_eq!(
            String::from_utf8(decode(&mut session, 13, &text[0].path, 1024, true).unwrap())
                .unwrap(),
            "测试"
        );
        assert!(require_validity(&mut session, 7).is_err());
        let commands = String::from_utf8(commands.borrow().clone()).unwrap();
        assert!(
            commands.contains("BODY.PEEK[1]")
                && !commands.contains("BODY.PEEK[2]")
                && !commands.contains("STORE")
        );
    }
    #[test]
    fn protects_attachment_names_and_keeps_existing_files() {
        assert_eq!(safe_name("CON.txt"), "附件_CON.txt");
        assert!(!safe_name("../../file.txt").contains('/'));
        let dir = std::env::temp_dir().join(format!("afloat-mail-fixture-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = save_unique(&dir, "file.txt", b"first").unwrap();
        let other = save_unique(&dir, "file.txt", b"second").unwrap();
        assert_ne!(file, other);
        assert_eq!(std::fs::read(file).unwrap(), b"first");
        assert_eq!(std::fs::read(other).unwrap(), b"second");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
