use serde::Serialize;
use std::{
    collections::{HashSet}, fs::{self, File, OpenOptions}, io::{self, BufRead, BufReader, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    path::{Path, PathBuf}, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::Relaxed}},
    thread, time::{Duration, Instant},
};
const MAX_UPLOAD: u64 = 8 * 1024 * 1024 * 1024;
const PAIRING_SECONDS: u64 = 180;
const CONNECTED_SECONDS: u64 = 3600;
const PAGE: &str = include_str!("phone_transfer.html");
#[derive(Clone, Serialize)]
struct Offer { name: String, size: u64 }
struct FileOffer { info: Offer, file: File, path: PathBuf, state: AtomicUsize, duration_ms:AtomicU64 }
#[derive(Serialize)]
struct OfferedFile { id:usize, name:String, size:u64, state:&'static str, duration_ms:u64 }
#[derive(Clone,Default)]
struct TransferMeter { sequence:u64, name:String, start:Option<Instant>, finished_ms:Option<u64>, offer_id:Option<usize> }

pub type ReceiveHook = Arc<dyn Fn(PathBuf)->Result<(),String> + Send + Sync>;
struct Peer { ip: IpAddr, key: String, approved: bool }
struct Session {
    token: String, url: String, host: String, started: Instant, cancelled: AtomicBool,
    adapters: Vec<crate::phone_network::Adapter>, adapter_name: String,
    peer: Mutex<Option<Peer>>, connections: AtomicUsize,
    incoming: Direction, outgoing: Direction,
    files: Mutex<Vec<Arc<FileOffer>>>, folder: PathBuf, on_receive: ReceiveHook, page: Arc<str>,
}

#[derive(Default)]
struct Direction {
    busy: AtomicBool, sent: AtomicU64, total: AtomicU64, completed: AtomicU64,
    info: Mutex<String>, meter: Mutex<TransferMeter>, socket: Mutex<Option<TcpStream>>,
}
#[derive(Serialize)]
struct Progress {
    sent:u64,total:u64,completed:u64,info:String,busy:bool,
    sequence:u64,filename:String,elapsed_ms:u64,finished_ms:Option<u64>,offer_id:Option<usize>,
}
#[derive(Serialize)]
pub struct Status {
    url:String,state:&'static str,peer:Option<String>,
    adapters: Vec<crate::phone_network::Adapter>, adapter_name: String, pairing_seconds: u64, session_seconds: u64,
    incoming:Progress,outgoing:Progress,offers:Vec<OfferedFile>,
}

static SESSION: Mutex<Option<Arc<Session>>> = Mutex::new(None);
pub fn stop() {
    let session=SESSION.lock().unwrap().take();
    if let Some(session)=session {
        session.cancel();
        let deadline=Instant::now()+Duration::from_secs(2);
        while (session.incoming.busy.load(Relaxed)||session.outgoing.busy.load(Relaxed)) && Instant::now()<deadline {
            thread::sleep(Duration::from_millis(10));
        }
    }
}
use crate::phone_random::random;
impl Session {
    fn cancel(&self) {
        self.cancelled.store(true,Relaxed);
        for direction in [&self.incoming,&self.outgoing] {
            if let Some(socket)=direction.socket.lock().unwrap().as_ref(){let _=socket.shutdown(std::net::Shutdown::Both);}
        }
    }
    fn active(&self) -> bool {
        !self.cancelled.load(Relaxed) && self.started.elapsed() < Duration::from_secs(
            if self.peer.lock().unwrap().as_ref().is_some_and(|peer| peer.approved) { CONNECTED_SECONDS } else { PAIRING_SECONDS })
    }
}
impl Direction {
    fn begin_file(&self,name:String,size:u64,offer_id:Option<usize>){
        let mut meter=self.meter.lock().unwrap();
        self.sent.store(0,Relaxed);
        self.total.store(size,Relaxed);
        *meter=TransferMeter{sequence:meter.sequence+1,name,start:Some(Instant::now()),finished_ms:None,offer_id};
        self.info.lock().unwrap().clear();
    }
    fn finish_file(&self){
        let mut meter=self.meter.lock().unwrap();
        meter.finished_ms=meter.start.map(|start|(start.elapsed().as_millis() as u64).max(1));
    }
    fn progress(&self) -> Progress {
        let meter=self.meter.lock().unwrap();
        Progress{sent:self.sent.load(Relaxed),total:self.total.load(Relaxed),
        completed:self.completed.load(Relaxed),info:self.info.lock().unwrap().clone(),
        busy:self.busy.load(Relaxed),sequence:meter.sequence,filename:meter.name.clone(),
        elapsed_ms:meter.start.map_or(0,|start|start.elapsed().as_millis() as u64),finished_ms:meter.finished_ms,offer_id:meter.offer_id}
    }
}
impl Session {
    fn offers(&self)->Vec<OfferedFile>{
        self.files.lock().unwrap().iter().enumerate().map(|(id,file)|OfferedFile{id,name:file.info.name.clone(),size:file.info.size,duration_ms:file.duration_ms.load(Relaxed),state:match file.state.load(Relaxed){1=>"downloading",2=>"sent",3=>"failed",_=>"waiting"}}).collect()
    }
    fn status(&self) -> Status {
        let active=self.active();
        let peer=self.peer.lock().unwrap();
        Status {url:self.url.clone(),state:if !active {"expired"} else {match peer.as_ref(){
            None=>"waiting",Some(peer) if !peer.approved=>"confirm",_=>"connected",
        }},peer:peer.as_ref().map(|p|p.ip.to_string()),
        adapters:self.adapters.clone(),adapter_name:self.adapter_name.clone(),
        pairing_seconds:PAIRING_SECONDS.saturating_sub(self.started.elapsed().as_secs()),session_seconds:CONNECTED_SECONDS.saturating_sub(self.started.elapsed().as_secs()),incoming:self.incoming.progress(),
        outgoing:self.outgoing.progress(),offers:self.offers()}
    }
}

fn check_page(address: SocketAddr) -> io::Result<()> {
    let timeout = Duration::from_secs(2);
    let mut connection = TcpStream::connect_timeout(&address, timeout)?;
    connection.set_read_timeout(Some(timeout))?;
    connection.set_write_timeout(Some(timeout))?;
    write!(connection, "GET / HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n")?;
    let mut response = [0; 12];
    connection.read_exact(&mut response)?;
    if &response != b"HTTP/1.1 200" {
        return Err(io::Error::other("Phone page did not return HTTP 200"));
    }
    Ok(())
}

pub fn offer(paths:Vec<PathBuf>)->Result<Option<Status>,String>{
        let session=SESSION.lock().unwrap().clone().ok_or("请先连接手机。")?;
        if !session.active() || !session.peer.lock().unwrap().as_ref().is_some_and(|p|p.approved){
            return Err("请先确认手机连接。".into());
        }
        if paths.is_empty() || paths.len()>100 {return Err("请选择 1–100 个文件。".into());}
        let mut files=Vec::new();
            let mut seen=HashSet::new();
            for path in paths {
                let path=fs::canonicalize(path).map_err(|_|"所选文件已失效。")?;
                if !seen.insert(path.clone()){continue;}
                let file=File::open(&path).map_err(|_| "无法打开所选文件。")?;
                let meta=file.metadata().map_err(|e|e.to_string())?;
                if !meta.is_file() {return Err("请选择普通文件。文件夹可先压缩成 ZIP。".into());}
                files.push(Arc::new(FileOffer {state:AtomicUsize::new(0),duration_ms:AtomicU64::new(0),path:path.clone(),info:Offer{name:path.file_name().unwrap_or_default().to_string_lossy().into(),size:meta.len()},file}));
            }
        {
            let mut current=session.files.lock().unwrap();
            files.retain(|file|!current.iter().any(|entry|entry.path==file.path));
            if current.len()+files.len()>100{return Err("一次连接最多发送 100 个文件。".into());}
            current.extend(files);
        }
        Ok(Some(session.status()))
    }
pub fn connect(folder:PathBuf,on_receive:ReceiveHook,page:Option<Arc<str>>,address:Option<Ipv4Addr>)->Result<Option<Status>,String>{
    if SESSION.lock().unwrap().as_ref().is_some_and(|session| session.status().state=="connected") {
        return Err("请先结束已连接的会话。".into());
    }
    let page=page.unwrap_or_else(||Arc::from(PAGE));
        fs::create_dir_all(&folder).map_err(|e|e.to_string())?;
        let adapters=crate::phone_network::adapters()?;
        let selected=adapters.iter().find(|entry|address.is_none_or(|ip|entry.ip==ip))
            .ok_or("找不到可用于互传的局域网 IPv4 地址，请检查 Wi-Fi 或网线。")?;
        let listener=TcpListener::bind((selected.ip,0)).map_err(|_|"无法开启局域网监听，请重新连接。")?;
        listener.set_nonblocking(true).map_err(|e|e.to_string())?;
        let token=random()?;
        let address=listener.local_addr().map_err(|e|e.to_string())?;
        let host=address.to_string();
        let url=format!("http://{host}/#{token}");
        let session=Arc::new(Session {token,url,host,started:Instant::now(),cancelled:AtomicBool::new(false),
            adapter_name:selected.name.clone(),adapters,
            peer:Mutex::new(None),connections:AtomicUsize::new(0), incoming:Direction::default(),outgoing:Direction::default(),files:Mutex::new(vec![]),folder,on_receive,page});
        let serving=session.clone();
        thread::spawn(move || listen(listener,serving));
        if check_page(address).is_err() {
            session.cancel();
            return Err("互传网页自检失败，请重新开启会话。".into());
        }
        let mut current=SESSION.lock().unwrap();
        if let Some(old)=current.replace(session.clone()){old.cancel();}
        Ok(Some(session.status()))
    }
pub fn command(action:&str)->Result<Option<Status>,String>{
    let current=SESSION.lock().unwrap();
    let Some(session)=current.as_ref() else {return Ok(None);};
    match action{
        "status"=>{},
        "approve" if session.active()=>{
            let mut peer=session.peer.lock().unwrap();
            peer.as_mut().ok_or("请先用手机扫码。")?.approved=true;
        },
        _=>return Err("会话操作不可用。".into()),
    }
    Ok(Some(session.status()))
}

fn listen(listener:TcpListener, session:Arc<Session>){
    while session.active(){
        match listener.accept(){
            Ok((socket,peer))=>{
                if session.connections.load(Relaxed)>=8 {continue;}
                session.connections.fetch_add(1,Relaxed);
                let session=session.clone();
                thread::spawn(move ||{
                    let _=serve(socket,peer,&session);
                    session.connections.fetch_sub(1,Relaxed);
                });
            }
            Err(e) if e.kind()==io::ErrorKind::WouldBlock=>thread::sleep(Duration::from_millis(80)),
            Err(_)=>break,
        }
    }
    session.cancel();
    let mut current=SESSION.lock().unwrap();
    if current.as_ref().is_some_and(|value|Arc::ptr_eq(value,&session)){current.take();}
}

fn reply(w:&mut TcpStream, status:&str, mime:&str, body:&[u8])->io::Result<()> {
    write!(w,"HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\r\n",body.len())?;
    w.write_all(body)
}
fn json(w:&mut TcpStream,value:serde_json::Value)->io::Result<()> {
    reply(w,"200 OK","application/json",value.to_string().as_bytes())
}
fn serve(mut socket:TcpStream,peer:SocketAddr,session:&Session)->io::Result<()>{
    // The listener is nonblocking; reset each accepted Windows socket before streaming.
    socket.set_nonblocking(false)?;
    socket.set_read_timeout(Some(Duration::from_secs(4)))?;
    socket.set_write_timeout(Some(Duration::from_secs(4)))?;
    let mut reader=BufReader::new(socket.try_clone()?);
    let header_start=Instant::now();
    let mut head=Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        if head.len()>=8192 || header_start.elapsed()>Duration::from_secs(8) || !session.active(){return Ok(());}
        if (&mut reader).take((8192-head.len()) as u64).read_until(b'\n',&mut head)?==0{return Ok(());}
    }
    let mut headers=[httparse::EMPTY_HEADER;32];
    let mut request=httparse::Request::new(&mut headers);
    if !request.parse(&head).is_ok_and(|p|p.is_complete()){return reply(&mut socket,"400 Bad Request","text/plain",b"Invalid request");}
    let (Some(method),Some(path))=(request.method,request.path) else {return Ok(());};
    let header=|name:&str|request.headers.iter().find(|h|h.name.eq_ignore_ascii_case(name)).and_then(|h|std::str::from_utf8(h.value).ok());
    if header("Host")!=Some(session.host.as_str()) || header("Transfer-Encoding").is_some() || request.headers.iter().filter(|h|h.name.eq_ignore_ascii_case("Content-Length")).count()>1 {
        return reply(&mut socket,"400 Bad Request","text/plain",b"Invalid framing");
    }
    if !session.active(){return reply(&mut socket,"403 Forbidden","text/plain",b"Session expired");}
    if method=="GET" && path=="/" {return reply(&mut socket,"200 OK","text/html; charset=utf-8",session.page.as_bytes());}
    if method=="POST" && path=="/pair" && header("X-Pair")==Some(session.token.as_str()) {
        let mut claim=session.peer.lock().unwrap();
        if claim.is_none() && session.started.elapsed()<Duration::from_secs(PAIRING_SECONDS) {
            if let Ok(key)=random(){
                *claim=Some(Peer{ip:peer.ip(),key:key.clone(),approved:false});
                return json(&mut socket,serde_json::json!({"key":key}));
            }
        }
        return reply(&mut socket,"409 Conflict","text/plain",b"Start a new session on Windows");
    }
    let (route,query)=path.split_once('?').unwrap_or((path,""));
    let key=header("X-Session").or_else(|| query.strip_prefix("key="));
    let authorized=session.peer.lock().unwrap().as_ref().and_then(|p|
        (p.ip==peer.ip() && key==Some(p.key.as_str())).then_some(p.approved));
    if method=="GET" && route=="/state" && authorized.is_some(){
        return json(&mut socket,serde_json::json!({"approved":authorized==Some(true),"sessionSeconds":CONNECTED_SECONDS.saturating_sub(session.started.elapsed().as_secs()),"uploadBusy":session.incoming.busy.load(Relaxed),"downloadBusy":session.outgoing.busy.load(Relaxed),
            "files":if authorized==Some(true) {session.offers()} else {vec![]},
            "download":if authorized==Some(true){Some(session.outgoing.progress())}else{None}}));
    }
    if authorized!=Some(true) || !session.active(){return reply(&mut socket,"403 Forbidden","text/plain",b"Pairing required");}
    let download=route.strip_prefix("/file/").and_then(|id|id.parse::<usize>().ok()).and_then(|id|session.files.lock().unwrap().get(id).cloned().map(|file|(id,file)));
    let upload=method=="POST" && route=="/upload";
    if !upload && !(method=="GET" && download.is_some()){
        return reply(&mut socket,"404 Not Found","text/plain",b"Unknown transfer");
    }
    let direction=if upload {&session.incoming} else {&session.outgoing};
    if direction.busy.swap(true,Relaxed){return reply(&mut socket,"409 Conflict","text/plain",b"One file at a time");}
    *direction.socket.lock().unwrap()=socket.try_clone().ok();
    let result=if !session.active(){Err(io::Error::other("cancelled"))} else if upload {
        let name=header("X-Filename").and_then(|encoded| {
            use base64::{Engine,engine::general_purpose::STANDARD};
            String::from_utf8(STANDARD.decode(encoded).ok()?).ok()
        });
        let size=header("Content-Length").and_then(|s|s.parse::<u64>().ok());
        match (name,size){
            (Some(name),Some(size)) if size<=MAX_UPLOAD=>{
                direction.begin_file(safe_name(&name),size,None);
                let timeout=socket.set_read_timeout(Some(Duration::from_secs(30)));
                timeout.and_then(|_|receive(&mut reader,&mut socket,session,&name,size))
            }
            _=>upload_error(&mut socket,session,"metadata","400 Bad Request","无法读取文件信息，或文件超过 8 GiB。",None),
        }
    } else {
        let (id,offer)=download.unwrap();
        direction.begin_file(offer.info.name.clone(),offer.info.size,Some(id));
        offer.state.store(1,Relaxed);
        let result=send(&mut socket,session,&offer);
        let duration=if result.is_ok(){direction.progress().finished_ms.unwrap_or(0)}else{0};
        offer.duration_ms.store(duration,Relaxed);
        offer.state.store(if duration>0{2}else{3},Relaxed);
        result
    };
    if result.is_err() && !upload {*direction.info.lock().unwrap()="传输中断，请重试。".into();}
    direction.socket.lock().unwrap().take();
    direction.busy.store(false,Relaxed);
    result
}

fn transfer(reader:&mut impl Read, writer:&mut impl Write, session:&Session, size:u64)->io::Result<()> {
    session.outgoing.sent.store(0,Relaxed);
    session.outgoing.total.store(size,Relaxed);
    let mut buffer=[0;65536];
    while session.outgoing.sent.load(Relaxed)<size {
        if !session.active(){return Err(io::Error::other("cancelled"));}
        let count=(size-session.outgoing.sent.load(Relaxed)).min(buffer.len() as u64) as usize;
        let n=reader.read(&mut buffer[..count])?;
        if n==0{return Err(io::Error::from(io::ErrorKind::UnexpectedEof));}
        writer.write_all(&buffer[..n])?;
        session.outgoing.sent.fetch_add(n as u64,Relaxed);
    }
    Ok(())
}

fn upload_error(socket:&mut TcpStream,session:&Session,stage:&str,status:&str,message:&str,error:Option<&io::Error>)->io::Result<()> {
    *session.incoming.info.lock().unwrap()=message.into();
    #[cfg(test)]
    let _=(stage,error);
    #[cfg(not(test))]
    let (kind,code)=(error.map(io::Error::kind),error.and_then(io::Error::raw_os_error));
    #[cfg(not(test))]
    eprintln!("phone_transfer stage={stage} kind={kind:?} code={code:?}");
    reply(socket,status,"text/plain; charset=utf-8",message.as_bytes())
}

fn safe_name(name:&str)->String {
    let name=name.rsplit(['\\','/']).next().unwrap_or_default();
    let clean:String=name.chars().filter(|c|!c.is_control() && !r#"<>:"|?*"#.contains(*c)).take(110).collect();
    let clean=clean.trim_matches([' ','.']);
    format!("收件-{}",if clean.is_empty() {"文件"} else {clean})
}
fn receive(reader:&mut impl Read,socket:&mut TcpStream,session:&Session,name:&str,size:u64)->io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR,Win32::Storage::FileSystem::GetDiskFreeSpaceExW};
    session.incoming.sent.store(0,Relaxed);
    session.incoming.total.store(size,Relaxed);
    let path:Vec<u16>=session.folder.as_os_str().encode_wide().chain([0]).collect();
    let mut free=0;
    if let Err(error)=unsafe {GetDiskFreeSpaceExW(PCWSTR(path.as_ptr()),Some(&mut free),None,None)} {
        let error=io::Error::from_raw_os_error(error.code().0 & 0xffff);
        return upload_error(socket,session,"space-check","500 Internal Server Error","无法访问接收目录。",Some(&error));
    }
    if free<size {
        return upload_error(socket,session,"disk-space","507 Insufficient Storage","接收目录磁盘空间不足。",None);
    }
    let tmp=session.folder.join(format!(".{}.partial",random().map_err(io::Error::other)?));
    let mut stage="create";
    let result=(||{
        let mut file=OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        let mut buffer=[0;65536];
        while session.incoming.sent.load(Relaxed)<size {
            stage="cancelled";
            if !session.active(){return Err(io::Error::new(io::ErrorKind::Interrupted,"cancelled"));}
            let limit=(size-session.incoming.sent.load(Relaxed)).min(buffer.len() as u64) as usize;
            stage="read";
            let n=reader.read(&mut buffer[..limit])?;
            if n==0{return Err(io::Error::from(io::ErrorKind::UnexpectedEof));}
            session.incoming.sent.fetch_add(n as u64,Relaxed);
            stage="write";
            file.write_all(&buffer[..n])?;
        }
        stage="flush";
        file.sync_all()?;
        drop(file);
        stage="cancelled";
        if !session.active(){return Err(io::Error::new(io::ErrorKind::Interrupted,"cancelled"));}
        stage="publish";
        let name=safe_name(name);
        let path=Path::new(&name);
        let stem=path.file_stem().unwrap_or_default().to_string_lossy();
        let extension=path.extension().map(|ext|format!(".{}",ext.to_string_lossy())).unwrap_or_default();
        for index in 0..10000 {
            let dest=session.folder.join(if index==0 {name.clone()} else {format!("{stem} ({index}){extension}")});
            if dest.exists(){continue;}
            match publish(&tmp,&dest) {
                Ok(())=>{
                    if let Err(error)=(session.on_receive)(dest.clone()){
                        stage="shelf";
                        let _=fs::remove_file(dest);
                        return Err(io::Error::other(error));
                    }
                    session.incoming.finish_file();
                    session.incoming.completed.fetch_add(1,Relaxed);
                    *session.incoming.info.lock().unwrap()=format!("已接收 {}",dest.file_name().unwrap_or_default().to_string_lossy());
                    return Ok(());
                }
                Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,
                Err(e)=>return Err(e),
            }
        }
        Err(io::Error::other("没有可用的文件名"))
    })();
    let _=fs::remove_file(&tmp);
    match result {
        Ok(())=>json(socket,serde_json::json!({"ok":true})),
        Err(error)=>{
            let (status,message)=match stage {
                "read" if matches!(error.kind(),io::ErrorKind::TimedOut|io::ErrorKind::WouldBlock) =>
                    ("408 Request Timeout","等待手机上传超时，请保持 Safari 在前台后重试。"),
                "read"=>("500 Internal Server Error","上传连接中断，请重新选择该文件。"),
                "cancelled"=>("409 Conflict","传输已取消或会话已过期。"),
                "create"=>("500 Internal Server Error","接收目录不可写，请检查权限。"),
                "write" | "flush"=>("500 Internal Server Error","无法写入接收磁盘，请检查空间和权限。"),
                "publish"=>("500 Internal Server Error","无法保存接收文件，请检查目录权限。"),
                _=>("500 Internal Server Error","文件已接收，但无法加入文件中转，请重试。"),
            };
            upload_error(socket,session,stage,status,message,Some(&error))
        }
    }
}

fn publish(source:&Path,destination:&Path)->io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR,Win32::Storage::FileSystem::MoveFileW};
    let source:Vec<u16>=source.as_os_str().encode_wide().chain([0]).collect();
    let destination:Vec<u16>=destination.as_os_str().encode_wide().chain([0]).collect();
    unsafe {MoveFileW(PCWSTR(source.as_ptr()),PCWSTR(destination.as_ptr()))}
        .map_err(|error| io::Error::from_raw_os_error((error.code().0 & 0xffff) as i32))
}
fn send(socket:&mut TcpStream,session:&Session,offer:&FileOffer)->io::Result<()> {
    use std::io::{Seek,SeekFrom};
    let mut file=offer.file.try_clone()?;
    file.seek(SeekFrom::Start(0))?;
    if file.metadata()?.len()!=offer.info.size{*session.outgoing.info.lock().unwrap()="文件大小已变化，请重新连接并添加。".into();return reply(socket,"409 Conflict","text/plain",b"File size changed");}
    let filename:String=url::form_urlencoded::byte_serialize(offer.info.name.as_bytes()).collect::<String>().replace('+',"%20");
    write!(socket,"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename*=UTF-8''{filename}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n\r\n",offer.info.size)?;
    transfer(&mut file,socket,session,offer.info.size)?;
    session.outgoing.finish_file();
    session.outgoing.completed.fetch_add(1,Relaxed);
    *session.outgoing.info.lock().unwrap()=format!("已发送 {}",offer.info.name);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upload_names_are_one_safe_windows_path_component() {
        assert_eq!(safe_name(r"..\another\猫.jpg"), "收件-猫.jpg");
        assert_eq!(safe_name("CON"), "收件-CON");
        assert_eq!(safe_name("C:payload.txt"), "收件-Cpayload.txt");
        assert_eq!(safe_name("../..."), "收件-文件");
    }

    #[test]
    fn page_check_requires_a_successful_http_response() {
        for (code, expected) in [("200 OK", true), ("404 Not Found", false)] {
            let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let address = listener.local_addr().unwrap();
            let server = thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
                let mut input = BufReader::new(socket.try_clone().unwrap());
                let mut first = String::new();
                input.read_line(&mut first).unwrap();
                assert_eq!(first, "GET / HTTP/1.1\r\n");
                loop {
                    let mut header = String::new();
                    if input.read_line(&mut header).unwrap() == 0 || header == "\r\n" { break; }
                }
                let response = format!("HTTP/1.1 {code}\r\nContent-Length: 0\r\n\r\n");
                socket.write_all(response.as_bytes()).unwrap();
            });
            assert_eq!(check_page(address).is_ok(), expected);
            server.join().unwrap();
        }
    }

    #[test]
    fn phone_roundtrip_requires_confirmation_and_publishes_without_overwriting() {
        let root=std::env::temp_dir().join(format!("island-phone-{}",random().unwrap()));
        let folder=root.join("received");
        fs::create_dir_all(&folder).unwrap();
        let listener=TcpListener::bind(("127.0.0.1",0)).unwrap();
        let host=listener.local_addr().unwrap();
        let mut session=Session {
            token:"test-token".into(),url:String::new(),host:host.to_string(),started:Instant::now(),
            adapters:vec![], adapter_name:String::new(),
            cancelled:AtomicBool::new(false),peer:Mutex::new(None),connections:AtomicUsize::new(0),incoming:Direction::default(),outgoing:Direction::default(),files:Mutex::new(vec![]),
            folder:folder.clone(),on_receive:Arc::new(|_|Ok(())),page:Arc::from(PAGE),
        };
        fn request(listener:&TcpListener,session:&Session,head:&str,body:&[u8])->Vec<u8>{
            let mut phone=TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            phone.write_all(format!("{head}\r\nHost: {}\r\n\r\n",session.host).as_bytes()).unwrap();
            phone.write_all(body).unwrap();
            phone.shutdown(std::net::Shutdown::Write).unwrap();
            let (desktop,peer)=listener.accept().unwrap();
            serve(desktop,peer,session).unwrap();
            let mut response=Vec::new();
            phone.read_to_end(&mut response).unwrap();
            response
        }
        let pair=request(&listener,&session,"POST /pair HTTP/1.1\r\nX-Pair: test-token",b"");
        assert!(pair.starts_with(b"HTTP/1.1 200"));
        let repeat=request(&listener,&session,"POST /pair HTTP/1.1\r\nX-Pair: test-token",b"");
        assert!(repeat.starts_with(b"HTTP/1.1 409"));
        let key=session.peer.lock().unwrap().as_ref().unwrap().key.clone();
        let upload=format!("POST /upload HTTP/1.1\r\nX-Session: {key}\r\nX-Filename: ZmlsZS50eHQ=\r\nContent-Length: 5");
        assert!(request(&listener,&session,&upload,b"hello").starts_with(b"HTTP/1.1 403"));
        session.peer.lock().unwrap().as_mut().unwrap().approved=true;
        assert!(request(&listener,&session,&upload,b"hello").starts_with(b"HTTP/1.1 200"));
        assert!(request(&listener,&session,&upload,b"again").starts_with(b"HTTP/1.1 200"));
        let interrupted=request(&listener,&session,&upload,b"x");
        assert!(interrupted.starts_with(b"HTTP/1.1 500"));
        assert!(String::from_utf8_lossy(&interrupted).contains("上传连接中断"));
        let missing=folder.join("missing");
        session.folder=missing;
        let unavailable=request(&listener,&session,&upload,b"hello");
        assert!(String::from_utf8_lossy(&unavailable).contains("无法访问接收目录"));
        session.folder=folder.clone();
        let mut phone=TcpStream::connect(host).unwrap();
        phone.write_all(format!("{upload}\r\nHost: {host}\r\n\r\nre").as_bytes()).unwrap();
        let (desktop,peer)=listener.accept().unwrap();
        desktop.set_nonblocking(true).unwrap();
        let retry=thread::scope(|scope|{
            let sender=scope.spawn(move || {
                thread::sleep(Duration::from_millis(100));
                phone.write_all(b"try").unwrap();
                let mut response=Vec::new();
                phone.read_to_end(&mut response).unwrap();
                response
            });
            serve(desktop,peer,&session).unwrap();
            sender.join().unwrap()
        });
        assert!(retry.starts_with(b"HTTP/1.1 200"));
        assert_eq!(fs::read(folder.join("收件-file (2).txt")).unwrap(),b"retry");
        assert_eq!(fs::read(folder.join("收件-file.txt")).unwrap(),b"hello");
        assert_eq!(fs::read(folder.join("收件-file (1).txt")).unwrap(),b"again");
        assert_eq!(fs::read_dir(&folder).unwrap().count(),3);
        assert_eq!(session.incoming.completed.load(Relaxed),3);
        session.files.lock().unwrap().push(Arc::new(FileOffer {state:AtomicUsize::new(0),duration_ms:AtomicU64::new(0),path:folder.join("收件-file.txt"),info:Offer{name:"收件-file.txt".into(),size:5},file:File::open(folder.join("收件-file.txt")).unwrap()}));
        let response=request(&listener,&session,&format!("GET /file/0?key={key} HTTP/1.1"),b"");
        assert!(response.starts_with(b"HTTP/1.1 200") && response.ends_with(b"hello"));
        thread::scope(|scope|{
            let mut phone=TcpStream::connect(host).unwrap();
            phone.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            phone.write_all(format!("{upload}\r\nHost: {host}\r\n\r\nh").as_bytes()).unwrap();
            let (desktop,peer)=listener.accept().unwrap();
            let session=&session;
            let worker=scope.spawn(move||serve(desktop,peer,session));
            let deadline=Instant::now()+Duration::from_secs(3);
            while session.incoming.sent.load(Relaxed)!=1 && Instant::now()<deadline {thread::sleep(Duration::from_millis(5));}
            assert_eq!(session.incoming.sent.load(Relaxed),1);
            assert!(request(&listener,session,&upload,b"").starts_with(b"HTTP/1.1 409"));
            assert!(request(&listener,session,&format!("GET /file/0?key={key} HTTP/1.1"),b"").ends_with(b"hello"));
            let progress=session.status();
            assert!(progress.incoming.busy);
            assert_eq!(progress.incoming.sent,1);
            assert_eq!(progress.outgoing.completed,2);
            let response=request(&listener,session,&format!("GET /state HTTP/1.1\r\nX-Session: {key}"),b"");
            let body=response.windows(4).position(|bytes|bytes==b"\r\n\r\n").unwrap()+4;
            let state:serde_json::Value=serde_json::from_slice(&response[body..]).unwrap();
            assert!(state["sessionSeconds"].as_u64().unwrap() <= CONNECTED_SECONDS);
            assert_eq!(state["download"]["offer_id"],0);
            assert_eq!(state["download"]["sent"],5);
            assert_eq!(state["files"][0]["state"],"sent");
            assert!(state["files"][0]["duration_ms"].as_u64().unwrap()>0);
            session.cancel();
            let _=worker.join().unwrap();
        });
        assert_eq!(fs::read_dir(&folder).unwrap().count(),3);
        session.cancelled.store(false,Relaxed);
        session.started=Instant::now()-Duration::from_secs(CONNECTED_SECONDS);
        assert!(!session.active());
        assert_eq!(session.status().session_seconds,0);
        assert_eq!(session.status().state,"expired");
        drop(session);
        let _=fs::remove_dir_all(root);
    }
}
