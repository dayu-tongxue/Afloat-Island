use keyring_core::Entry;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap, fs, net::{Shutdown, TcpStream, ToSocketAddrs}, path::PathBuf,
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc, Mutex},
    thread, time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, WebviewWindow};
pub mod reader;

const TIMEOUT: Duration = Duration::from_secs(8);
const REFRESH: Duration = Duration::from_secs(60);
const POLL: Duration = Duration::from_secs(5);
pub const PLUGIN_ID: &str = "island.mail";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    email: String,
    host: String,
    port: u16,
    web: Option<String>,
    #[serde(default)]
    paused: bool,
}
// DNS labels follow ASCII LDH syntax, with a 63-byte label and 253-byte name limit.
fn valid_mail_domain(value: &str) -> bool {
    if value.len() > 253 || !value.contains('.') {
        return false;
    }
    for label in value.split('.') {
        let bytes = label.as_bytes();
        if !(1..=63).contains(&bytes.len()) {
            return false;
        }
        if !bytes[0].is_ascii_alphanumeric() || !bytes[bytes.len() - 1].is_ascii_alphanumeric() {
            return false;
        }
        if bytes.iter().any(|byte| !byte.is_ascii_alphanumeric() && *byte != b'-') {
            return false;
        }
    }
    true
}

impl Account {
    fn validate(mut self) -> Result<Self, String> {
        self.email = self.email.trim().to_owned();
        self.host = self.host.trim().to_ascii_lowercase();
        let domain = valid_mail_domain;
        if !self.email.split_once('@').is_some_and(|(local, host)| !local.is_empty() &&
            local.len() <= 64 && local.bytes().all(|b| b.is_ascii_alphanumeric() || b"._+-".contains(&b)) &&
            domain(host)) {
            return Err("请输入有效的邮箱地址。".into());
        }
        if !domain(&self.host) || self.port == 0 {
            return Err("请输入有效的 IMAP 域名和端口。".into());
        }
        self.web = self.web.take().map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
        if let Some(web) = &self.web {
            let url = url::Url::parse(web).map_err(|_| "网页邮箱地址无效。")?;
            if url.scheme() != "https" || url.host().is_none() || !url.username().is_empty() || url.password().is_some() {
                return Err("网页邮箱地址须为 HTTPS，且不能包含登录凭据。".into());
            }
        }
        self.paused = false;
        Ok(self)
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Mail {
    uid: u32,
    validity: u32,
    sender: String,
    subject: String,
    time: i64,
    unread: bool,
}
#[derive(Clone, Default, Serialize)]
pub struct Inbox {
    status: String,
    items: Vec<Mail>,
    notice: u64,
    unread: Option<u32>,
    #[serde(skip)]
    cursor: Option<(u32, u32)>,
}
#[derive(Serialize)]
pub struct AccountView {
    account: Account,
    inbox: Inbox,
}

struct Worker {
    stop: Arc<AtomicBool>,
    socket: Arc<Mutex<Option<TcpStream>>>,
    refresh: mpsc::SyncSender<()>,
    inbox: Arc<Mutex<Inbox>>,
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Ok(socket) = self.socket.lock() {
            if let Some(socket) = socket.as_ref() { let _ = socket.shutdown(Shutdown::Both); }
        }
        let _ = self.refresh.try_send(());
    }
}

struct State {
    enabled: bool,
    accounts: Vec<Account>,
    workers: HashMap<String, Worker>,
    cleanup: Vec<String>,
}
pub struct MailStore {
    path: PathBuf,
    state: Mutex<State>,
}
impl MailStore {
    pub fn open(path: PathBuf) -> Result<Self, String> {
        let accounts = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "邮箱配置无法读取。")?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(_) => return Err("邮箱配置无法读取。".into()),
        };
        let cleanup=match fs::read(path.with_extension("credential-cleanup.json")) {
            Ok(bytes)=>serde_json::from_slice(&bytes).map_err(|_|"邮箱凭据清理记录无法读取。")?,
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Vec::new(),
            Err(_)=>return Err("邮箱凭据清理记录无法读取。".into()),
        };
        let store=Self { path, state: Mutex::new(State { enabled: false, accounts, workers: HashMap::new(),cleanup }) };
        store.retry_cleanup()?;
        Ok(store)
    }
    fn save(&self, accounts: &[Account]) -> Result<(), String> {
        let bytes = serde_json::to_vec(accounts).map_err(|_| "无法转换邮箱设置。")?;
        crate::codex_link::write_atomic(&self.path,&bytes,||Ok(())).map_err(|_| "无法保存邮箱设置。".into())
    }
    fn save_cleanup(&self, accounts:&[String])->Result<(),String>{
        let bytes=serde_json::to_vec(accounts).map_err(|_|"无法转换邮箱凭据清理记录。")?;
        crate::codex_link::write_atomic(&self.path.with_extension("credential-cleanup.json"),&bytes,||Ok(()))
            .map_err(|_|"无法保存邮箱凭据清理记录。".into())
    }
    fn process_cleanup(&self,state:&mut State,delete:impl Fn(&str)->Result<(),String>){
        let remaining:Vec<_>=state.cleanup.iter().filter(|email|{
            !state.accounts.iter().any(|account|account.email.eq_ignore_ascii_case(email)) && delete(email).is_err()
        }).cloned().collect();
        if remaining!=state.cleanup && self.save_cleanup(&remaining).is_ok(){state.cleanup=remaining;}
    }
    fn remove_accounts(&self,state:&mut State,next:Vec<Account>,delete:impl Fn(&str)->Result<(),String>)->Result<(),String>{
        let mut cleanup=state.cleanup.clone();
        for old in &state.accounts{
            if !next.iter().any(|account|account.email.eq_ignore_ascii_case(&old.email)) &&
                !cleanup.iter().any(|email|email.eq_ignore_ascii_case(&old.email)){cleanup.push(old.email.clone());}
        }
        if cleanup!=state.cleanup{
            self.save_cleanup(&cleanup)?;
            state.cleanup=cleanup;
        }
        self.save(&next)?;
        state.accounts=next;
        state.reconcile();
        self.process_cleanup(state,delete);
        Ok(())
    }
    pub fn retry_cleanup(&self)->Result<usize,String>{
        let mut state=self.state.lock().map_err(|_|"邮箱设置暂不可用。")?;
        self.process_cleanup(&mut state,delete_secret);
        Ok(state.cleanup.iter().filter(|email|!state.accounts.iter().any(|a|a.email.eq_ignore_ascii_case(email))).count())
    }
    pub fn pending_cleanup(&self)->usize{
        self.state.lock().map(|state|state.cleanup.iter().filter(|email|
            !state.accounts.iter().any(|a|a.email.eq_ignore_ascii_case(email))).count()).unwrap_or(0)
    }
    pub fn set_enabled(&self, enabled: bool) {
        if let Ok(mut state) = self.state.lock() {
            state.enabled = enabled;
            state.reconcile();
        }
    }
    pub fn clear(&self) -> Result<(), String> {
        let mut state = self.state.lock().map_err(|_| "邮箱设置暂不可用。")?;
        self.remove_accounts(&mut state,Vec::new(),delete_secret)
    }
}
impl State {
    fn reconcile(&mut self) {
        if !self.enabled {
            self.workers.clear();
            return;
        }
        self.workers.retain(|email, _| self.accounts.iter().any(|a| &a.email == email && !a.paused));
        for account in self.accounts.iter().filter(|a| !a.paused) {
            self.workers.entry(account.email.clone()).or_insert_with(|| start_worker(account.clone()));
        }
    }
    fn snapshot(&self) -> Vec<AccountView> {
        self.accounts.iter().map(|account| {
            let inbox = self.workers.get(&account.email).and_then(|w| w.inbox.lock().ok().map(|s| s.clone()))
                .unwrap_or_else(|| Inbox { status: "已暂停".into(), ..Inbox::default() });
            AccountView { account: account.clone(), inbox }
        }).collect()
    }
}
fn credential(email: &str) -> Result<Entry, String> {
    static STORE: std::sync::LazyLock<Result<(), keyring_core::Error>> = std::sync::LazyLock::new(|| {
        keyring_core::set_default_store(windows_native_keyring_store::Store::new()?);
        Ok(())
    });
    STORE.as_ref().map_err(|_| "无法访问 Windows 凭据管理器。")?;
    Entry::new("Island Rebuild IMAP", email).map_err(|_| "无法访问 Windows 凭据管理器。".into())
}
fn delete_secret(email: &str) -> Result<(), String> {
    let entry = credential(email)?;
    if let Err(error) = entry.delete_credential() {
        if !matches!(error, keyring_core::Error::NoEntry) {
            return Err("无法删除 Windows 邮箱凭据。".into());
        }
    }
    Ok(())
}
fn connect(account: &Account, secret: &str, register: impl FnOnce(&TcpStream) -> Result<(), String>)
    -> Result<imap::Session<native_tls::TlsStream<TcpStream>>, String> {
    let addresses = (account.host.as_str(), account.port).to_socket_addrs().map_err(|_| "无法解析 IMAP 服务器地址。")?;
    let tcp = addresses.take(3).find_map(|addr| TcpStream::connect_timeout(&addr, TIMEOUT).ok()).ok_or("连接 IMAP 服务器失败或超时。")?;
    tcp.set_read_timeout(Some(TIMEOUT)).and_then(|_| tcp.set_write_timeout(Some(TIMEOUT)))
        .map_err(|_| "无法设置 IMAP 连接超时。")?;
    register(&tcp)?;
    let tls = native_tls::TlsConnector::new().map_err(|_| "无法初始化 TLS。")?
        .connect(&account.host, tcp).map_err(|_| "TLS 握手失败，请检查服务器证书、端口和网络。")?;
    let mut client = imap::Client::new(tls);
    client.read_greeting().map_err(|_| "IMAP 服务器未响应。")?;
    client.login(&account.email, secret).map_err(|(error, _)| match error {
        imap::Error::Io(_) => "IMAP 登录连接中断或超时。".into(),
        _ => "邮箱授权失败，请检查 IMAP 是否开启及授权码是否有效。".into(),
    })
}

fn sync<T: std::io::Read + std::io::Write>(session: &mut imap::Session<T>, inbox: &mut Inbox) -> Result<(), String> {
    let mailbox = session.examine("INBOX").map_err(|_| "无法读取收件箱。")?;
    let validity = mailbox.uid_validity.ok_or("服务器未提供邮件标识。")?;
    let mut items = Vec::new();
    if mailbox.exists > 0 {
        let range = format!("{}:{}", mailbox.exists.saturating_sub(19).max(1), mailbox.exists);
        let records = session.fetch(range, "(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])")
            .map_err(|_| "无法读取邮件头。")?;
        for message in records.iter() {
            let Some(uid) = message.uid else { continue };
            let headers = message.header().and_then(|bytes| mailparse::parse_headers(bytes).ok()).map(|r| r.0);
            let get = |key, fallback: &str| {
                use mailparse::MailHeaderMap;
                let value = headers.as_ref().and_then(|h| h.get_first_value(key)).unwrap_or_default();
                let clean: String = value.chars().map(|c| if c.is_control() { ' ' } else { c }).take(400).collect();
                if clean.trim().is_empty() { fallback.to_owned() } else { clean }
            };
            items.push(Mail {
                uid, validity, sender: get("From", "未知发件人"), subject: get("Subject", "无主题"),
                time: message.internal_date().map(|d| d.timestamp_millis()).unwrap_or(0),
                unread: !message.flags().contains(&imap::types::Flag::Seen),
            });
        }
    }
    items.sort_by_key(|m| std::cmp::Reverse(m.uid));
    let highest = items.first().map_or(0, |m| m.uid);
    let previous = inbox.cursor.filter(|(old, _)| *old == validity);
    if let Some((_, uid)) = previous.filter(|(_,uid)|highest>*uid) {
        // Search the whole new range, including messages outside the latest 20.
        let unseen=session.uid_search(format!("UNSEEN UID {}:{highest}",uid+1))
            .map_err(|_|"无法确认新邮件的未读状态，正在重试。")?;
        if unseen.into_iter().any(|id|id>uid && id<=highest) {
            inbox.notice = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
        }
    }
    if previous.is_none() { inbox.notice = 0; }
    inbox.cursor = Some((validity, highest.max(previous.map_or(0, |(_, uid)| uid))));
    inbox.items = items;
    inbox.status = "已连接".into();
    Ok(())
}

fn start_worker(account: Account) -> Worker {
    let stop = Arc::new(AtomicBool::new(false));
    let socket = Arc::new(Mutex::new(None::<TcpStream>));
    let inbox = Arc::new(Mutex::new(Inbox { status: "正在连接…".into(), ..Inbox::default() }));
    let (refresh, requests) = mpsc::sync_channel(1);
    let worker = Worker { stop: stop.clone(), socket: socket.clone(), inbox: inbox.clone(), refresh };
    thread::spawn(move || {
        let mut view = Inbox::default();
        let mut retry=0usize;
        while !stop.load(Ordering::Acquire) {
            let result = (|| -> Result<(), String> {
                let secret = credential(&account.email)?.get_password().map_err(|_| "邮箱授权失败，请重新授权。")?;
                let mut session = connect(&account, &secret, |tcp| {
                    let mut slot = socket.lock().map_err(|_| "连接已取消。")?;
                    if stop.load(Ordering::Acquire) { return Err("连接已取消。".into()); }
                    *slot = Some(tcp.try_clone().map_err(|_| "无法初始化 IMAP 连接。")?);
                    Ok(())
                })?;
                drop(secret);
                let mut idle = session.capabilities().map(|c|c.has_str("IDLE")).unwrap_or(false);
                while !stop.load(Ordering::Acquire) {
                    sync(&mut session, &mut view)?;
                    view.unread=session.status("INBOX","(UNSEEN)").ok().and_then(|status|status.unseen);
                    *inbox.lock().unwrap() = view.clone();
                    retry=0;
                    if idle {
                        let calibration=std::time::Instant::now()+REFRESH;
                        loop {
                            let outcome = {
                                let mut handle = session.idle();
                                let result = handle.timeout(Duration::from_secs(10)).keepalive(false).wait_while(|_| false);
                                if let Some(tcp) = socket.lock().unwrap().as_ref() { let _ = tcp.set_read_timeout(Some(TIMEOUT)); }
                                result
                            };
                            let outcome=match outcome {
                                Ok(outcome)=>outcome,
                                Err(imap::Error::No(_) | imap::Error::Bad(_))=>{idle=false;break;},
                                Err(_)=>return Err("实时监听中断，正在重连。".into()),
                            };
                            if stop.load(Ordering::Acquire) || requests.try_recv().is_ok() ||
                                std::time::Instant::now()>=calibration ||
                                !matches!(outcome, imap::extensions::idle::WaitOutcome::TimedOut) { break; }
                        }
                    } else { let _ = requests.recv_timeout(POLL); }
                }
                Ok(())
            })();
            *socket.lock().unwrap() = None;
            if stop.load(Ordering::Acquire) { break; }
            if let Err(error) = result {
                let auth=error.starts_with("邮箱授权失败");
                view.status = error;
                *inbox.lock().unwrap() = view.clone();
                if auth {break;}
                let delays=[5,15,30,60,120,300];
                let _ = requests.recv_timeout(Duration::from_secs(delays[retry]));
                retry=(retry+1).min(delays.len()-1);
            }
        }
    });
    worker
}

#[tauri::command]
pub async fn mail_manage(window: WebviewWindow, action: String, account: Option<Account>, email: Option<String>, secret: Option<String>) -> Result<Vec<AccountView>, String> {
    let settings = window.label() == "settings";
    if !settings && (window.label() != "main" || !matches!(action.as_str(), "snapshot" | "refresh" | "open")) {
        return Err("邮箱操作不适用于此窗口。".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let plugins = window.try_state::<crate::plugins::PluginStore>().ok_or("插件配置不可用，请在设置中重试。")?;
        if !plugins.mail_enabled() { return Err("邮箱插件未启用。".into()); }
        let store = window.try_state::<MailStore>().ok_or("邮箱配置不可用，请在设置中重试。")?;
        let email = email.as_deref().unwrap_or_default();
        let mut state = store.state.lock().map_err(|_| "邮箱设置暂不可用。")?;
        match action.as_str() {
            "snapshot" => {}
            "refresh" => { for worker in state.workers.values() { let _ = worker.refresh.try_send(()); } }
            "open" => {
                let address = state.accounts.iter().find(|a| a.email == email).and_then(|a| a.web.as_deref()).ok_or("未设置网页邮箱地址。")?;
                let url = url::Url::parse(address).map_err(|_| "网页邮箱地址无效。")?;
                if url.scheme() != "https" { return Err("网页邮箱须使用 HTTPS。".into()); }
                use windows::{core::{w, HSTRING, PCWSTR}, Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}};
                let result = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(url.as_str()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
                if result.0 as isize <= 32 { return Err("无法打开网页邮箱。".into()); }
            }
            "test" | "add" | "reauthorize" => {
                let account = account.ok_or("请填写邮箱配置。")?.validate()?;
                let secret = secret.filter(|s| !s.is_empty() && s.len() <= 512 && !s.chars().any(char::is_control)).ok_or("请输入有效的邮箱授权码。")?;
                drop(state);
                let mut session = connect(&account, &secret, |_| Ok(()))?;
                session.examine("INBOX").map_err(|_| "无法读取收件箱。")?;
                let _ = session.logout();
                if action == "test" { return Ok(Vec::new()); }
                state = store.state.lock().map_err(|_| "邮箱设置暂不可用。")?;
                if !state.enabled { return Err("邮箱插件未启用。".into()); }
                if action=="reauthorize" {
                    let index=state.accounts.iter().position(|a|a.email==account.email).ok_or("邮箱账号不存在。")?;
                    if state.accounts[index].host!=account.host || state.accounts[index].port!=account.port {
                        return Err("邮箱服务器配置已变化，请重新打开设置。".into());
                    }
                    credential(&account.email)?.set_password(&secret).map_err(|_|"无法保存 Windows 邮箱凭据。")?;
                    state.workers.remove(&account.email);
                    state.reconcile();
                    return Ok(state.snapshot());
                }
                if state.accounts.len() >= 10 || state.accounts.iter().any(|a| a.email.eq_ignore_ascii_case(&account.email)) {
                    return Err("账号已存在，或已达到 10 个账号上限。".into());
                }
                credential(&account.email)?.set_password(&secret).map_err(|_| "无法保存 Windows 邮箱凭据。")?;
                let mut next = state.accounts.clone();
                next.push(account.clone());
                if let Err(error) = store.save(&next) { let _ = delete_secret(&account.email); return Err(error); }
                state.accounts = next;
                state.reconcile();
            }
            "pause" | "resume" | "remove" => {
                let mut next = state.accounts.clone();
                let index = next.iter().position(|a| a.email == email).ok_or("邮箱账号不存在。")?;
                if action == "remove" {
                    next.remove(index);
                    store.remove_accounts(&mut state,next,delete_secret)?;
                    return Ok(state.snapshot());
                } else {
                    next[index].paused = action == "pause";
                }
                store.save(&next)?;
                state.accounts = next;
                state.reconcile();
            }
            _ => return Err("未知邮箱操作。".into()),
        }
        Ok(state.snapshot())
    }).await.map_err(|_| "邮箱操作未完成。")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read, Write};
    #[test]
    fn account_commit_precedes_credential_cleanup_and_readd_cancels_old_cleanup(){
        let root=std::env::temp_dir().join(format!("afloat-mail-removal-{}-{}",std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&root).unwrap();
        let path=root.join("accounts.json");
        let store=MailStore::open(path.clone()).unwrap();
        let account=Account{email:"user@example.com".into(),host:"imap.example.com".into(),port:993,web:None,paused:true};
        let mut state=store.state.lock().unwrap();
        state.accounts.push(account.clone());
        fs::create_dir(&path).unwrap();
        assert!(store.remove_accounts(&mut state,vec![],|_|panic!("credential deleted before account commit")).is_err());
        assert_eq!(state.accounts.len(),1);
        fs::remove_dir(&path).unwrap();
        store.remove_accounts(&mut state,vec![],|_|Err("simulated unavailable credential store".into())).unwrap();
        assert!(state.accounts.is_empty());
        assert_eq!(state.cleanup,vec!["user@example.com"]);
        assert_eq!(fs::read_to_string(path.with_extension("credential-cleanup.json")).unwrap(),"[\"user@example.com\"]");
        state.accounts.push(account);
        store.save(&state.accounts).unwrap();
        store.process_cleanup(&mut state,|_|panic!("cleanup deleted the re-added credential"));
        assert!(state.cleanup.is_empty());
        fs::remove_dir_all(&root).unwrap();
    }

    struct Transcript {
        replies: Cursor<Vec<u8>>,
        commands: Arc<Mutex<Vec<u8>>>,
    }
    impl Read for Transcript {
        fn read(&mut self, bytes: &mut [u8]) -> std::io::Result<usize> { self.replies.read(bytes) }
    }
    impl Write for Transcript {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> { self.commands.lock().unwrap().write(bytes) }
        fn flush(&mut self) -> std::io::Result<()> { Ok(()) }
    }

    fn read_mail(inbox: &mut Inbox, validity: u32, uid: u32, unseen: Option<u32>) {
        let header = "From: Example <test@example.com>\r\nSubject: =?UTF-8?B?5rWL6K+V?=\r\n\r\n";
        let mut responses = format!(concat!(
            "* OK test server\r\na1 OK login\r\n",
            "* 1 EXISTS\r\n* OK [UIDVALIDITY {}] stable\r\na2 OK [READ-ONLY] mailbox open\r\n",
            "* 1 FETCH (UID {} INTERNALDATE \"25-Nov-2026 10:00:00 +0000\" BODY[HEADER] {{{}}}\r\n{})\r\na3 OK fetch\r\n"
        ), validity, uid, header.len(), header);
        if let Some((_,old))=inbox.cursor.filter(|(epoch,old)| *epoch==validity && uid>*old){
            assert!(uid>old);
            let result=unseen.map_or(String::new(),|id|format!(" {id}"));
            responses.push_str(&format!("* SEARCH{result}\r\na4 OK search\r\n"));
        }
        let commands = Arc::new(Mutex::new(Vec::new()));
        let mut client = imap::Client::new(Transcript { replies: Cursor::new(responses.into_bytes()), commands: commands.clone() });
        client.read_greeting().unwrap();
        let mut session = client.login("test@example.com", "test").map_err(|(error, _)| error).unwrap();
        sync(&mut session, inbox).unwrap();
        let wire = String::from_utf8(commands.lock().unwrap().clone()).unwrap();
        assert!(wire.contains("EXAMINE") && wire.contains("BODY.PEEK[HEADER]"));
        assert_eq!(inbox.items[0].subject, "测试");
        assert_eq!(inbox.items[0].sender, "Example <test@example.com>");
        assert!(inbox.items[0].time > 0);
    }

    #[test]
    fn header_sync_is_read_only_and_deduplicates_after_reconnect() {
        let mut inbox = Inbox::default();
        read_mail(&mut inbox, 7, 33,None);
        assert_eq!(inbox.notice, 0);
        read_mail(&mut inbox, 7, 34,None);
        assert_eq!(inbox.notice,0);
        read_mail(&mut inbox,7,90,Some(35));
        assert_ne!(inbox.notice, 0);
        inbox.notice = 42;
        read_mail(&mut inbox, 7, 90,None);
        assert_eq!(inbox.notice, 42);
        read_mail(&mut inbox, 8, 99,None);
        assert_eq!(inbox.notice, 0);
    }

    #[test]
    fn domain_validation_preserves_ascii_label_rules() {
        assert!(valid_mail_domain("imap.qq.com"));
        assert!(valid_mail_domain("1-mail.example.com"));
        for invalid in ["localhost", ".example.com", "example..com", "-a.example.com",
                        "a-.example.com", "a_.example.com", "a.例子.com"] {
            assert!(!valid_mail_domain(invalid), "{invalid}");
        }
        assert!(!valid_mail_domain(&format!("{}.example.com", "a".repeat(64))));
    }

    #[test]
    fn rejects_non_https_and_credential_bearing_browser_targets() {
        let mut account = Account { email: "test@example.com".into(), host: "imap.example.com".into(),
            port: 993, web: Some("https://mail.example.com".into()), paused: false };
        assert!(account.clone().validate().is_ok());
        for url in ["http://mail.example.com", "https://user:secret@mail.example.com", "file:///C:/email"] {
            account.web = Some(url.into());
            assert!(account.clone().validate().is_err());
        }
    }
}

#[tauri::command]
pub async fn mail_cleanup(window: WebviewWindow, retry: bool) -> Result<usize,String> {
    if window.label() != "settings" { return Err("仅设置窗口可清理凭据。".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let store = window.try_state::<MailStore>().ok_or("邮箱数据不可用。")?;
        if retry { store.retry_cleanup() } else { Ok(store.pending_cleanup()) }
    }).await.map_err(|e| e.to_string())?
}
