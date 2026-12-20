use serde_json::{json, Value};
use std::{
    fs, io::{BufRead,BufReader,Write}, os::windows::process::CommandExt,
    path::{Path,PathBuf}, process::{Child,ChildStdin,Command,Stdio},
    sync::{mpsc,Mutex}, thread, time::Duration,
};

static WORKER:Mutex<Option<Worker>>=Mutex::new(None);

struct Worker {
    process:Child,
    input:ChildStdin,
    replies:mpsc::Receiver<String>,
    id:u64,
    folder:PathBuf,
    library:crate::library::Shared,
}

impl Drop for Worker {
    fn drop(&mut self){
        let _=self.process.kill();
        let _=self.process.wait();
    }
}

impl Worker {
    fn start(exe:&Path,folder:PathBuf,library:crate::library::Shared)->Result<Self,String>{
        let mut process=Command::new(exe).creation_flags(0x08000000)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
            .spawn().map_err(|error|format!("无法启动手机互传组件：{error}"))?;
        let input=process.stdin.take().expect("piped stdin");
        let output=process.stdout.take().expect("piped stdout");
        let (tx,replies)=mpsc::sync_channel(1);
        thread::spawn(move||{
            for line in BufReader::new(output).lines().map_while(Result::ok){
                if tx.send(line).is_err(){break;}
            }
        });
        let mut worker=Self{process,input,replies,id:0,folder,library};
        let reply=worker.exchange(json!({"action":"probe"}))?;
        if reply["value"]["plugin"]!="island.phone-transfer" || reply["value"]["architecture"]!="x86_64" {
            return Err("手机互传组件标识或架构不符。".into());
        }
        Ok(worker)
    }

    fn exchange(&mut self,mut request:Value)->Result<Value,String>{
        self.id+=1;
        request["api"]=json!(1);
        request["id"]=json!(self.id);
        writeln!(self.input,"{request}").and_then(|_|self.input.flush()).map_err(|_|"手机互传组件连接中断。".to_string())?;
        let line=self.replies.recv_timeout(Duration::from_secs(5)).map_err(|_|"手机互传组件没有响应。".to_string())?;
        let reply:Value=serde_json::from_str(&line).map_err(|_|"手机互传组件返回了无效数据。".to_string())?;
        if reply["api"]!=1 || reply["id"]!=self.id {
            return Err("手机互传组件接口不匹配。".into());
        }
        Ok(reply)
    }

    fn register(&self,reply:&Value)->Result<(),String>{
        let Some(files)=reply["received"].as_array().filter(|files|!files.is_empty()) else {return Ok(());};
        let root=fs::canonicalize(&self.folder).map_err(|e|e.to_string())?;
        for entry in files {
            let path=entry.as_str().ok_or("无效的收件路径。")?;
            let path=fs::canonicalize(path).map_err(|e|e.to_string())?;
            if path.parent()!=Some(root.as_path()) || !path.is_file(){
                return Err("收件不在手机互传接收目录。".into());
            }
            crate::library::insert_transfer(&self.library,path)?;
        }
        Ok(())
    }
}

pub fn call(request:Value)->Result<Value,String>{
    let mut running=WORKER.lock().map_err(|_|"手机互传组件状态不可用。")?;
    if running.is_none(){
        if request["action"]=="status"{return Ok(Value::Null);}
        if request["action"]!="connect"{return Err("请先连接手机。".into());}
        return Err("请先连接手机。".into());
    }
    let worker=running.as_mut().unwrap();
    let reply=match worker.exchange(request){
        Ok(reply)=>reply,
        Err(error)=>{running.take();return Err(error);}
    };
    worker.register(&reply)?;
    if let Some(error)=reply["error"].as_str(){return Err(error.into());}
    let value=reply["value"].clone();
    if value.is_null() || value["state"]=="expired"{running.take();}
    Ok(value)
}

pub fn stop(){
    if let Ok(mut running)=WORKER.lock(){
        if let Some(mut worker)=running.take(){
            if let Ok(reply)=worker.exchange(json!({"action":"stop"})){
                let _=worker.register(&reply);
            }
        }
    }
}

pub(crate) fn probe(exe:&Path,folder:PathBuf,library:crate::library::Shared)->Result<(),String>{
    Worker::start(exe,folder,library).map(drop)
}
pub(crate) fn running()->bool{
    WORKER.lock().map_or(true,|worker|worker.is_some())
}
pub(crate) fn connect(exe:PathBuf,folder:PathBuf,library:crate::library::Shared,page:String)->Result<Value,String>{
    let mut running=WORKER.lock().map_err(|_|"互传状态不可用。")?;
    if running.is_some(){return Err("请先结束当前会话。".into());}
    let mut worker=Worker::start(&exe,folder.clone(),library)?;
    let reply=worker.exchange(json!({"action":"connect","folder":folder,"page":page,"durable_receipts":true}))?;
    if let Some(error)=reply["error"].as_str(){return Err(error.into());}
    let status=reply["value"].clone();
    *running=Some(worker);
    Ok(status)
}

pub(crate) fn switch_address(address:std::net::Ipv4Addr,page:String)->Result<Value,String>{
    let mut running=WORKER.lock().map_err(|_|"互传状态不可用。")?;
    let worker=running.as_mut().ok_or("请先连接手机。")?;
    let folder=worker.folder.clone();
    let reply=match worker.exchange(json!({"action":"connect","folder":folder,"page":page,"address":address,"durable_receipts":true})){
        Ok(reply)=>reply,
        Err(error)=>{running.take();return Err(error);}
    };
    worker.register(&reply)?;
    if let Some(error)=reply["error"].as_str(){return Err(error.into());}
    Ok(reply["value"].clone())
}

#[cfg(test)]
pub(crate) struct BusyTestWorker;
#[cfg(test)]
impl Drop for BusyTestWorker {
    fn drop(&mut self) { stop(); }
}
#[cfg(test)]
pub(crate) fn start_busy_test_worker(exe:&Path,folder:PathBuf,library:crate::library::Shared)->Result<BusyTestWorker,String>{
    let mut slot=WORKER.lock().map_err(|_|"worker lock")?;
    if slot.is_some(){return Err("worker already running".into());}
    *slot=Some(Worker::start(exe,folder,library)?);
    Ok(BusyTestWorker)
}
