#[path = "../phone_engine.rs"]
mod phone_engine;
#[path = "../phone_random.rs"]
mod phone_random;
#[path = "../phone_network.rs"]
mod phone_network;
#[path = "../phone_receipts.rs"]
mod phone_receipts;

use serde::Deserialize;
use serde_json::{json, Value};
use std::{io::{self, BufRead, Write}, path::PathBuf, sync::{Arc, Mutex}};

const API: u32 = 1;

#[derive(Deserialize)]
#[serde(tag="action",rename_all="snake_case")]
enum Operation {
    Probe,
    Connect { folder: PathBuf, page: Option<String>, address: Option<std::net::Ipv4Addr>, #[serde(default)] durable_receipts: bool },
    Offer { paths: Vec<PathBuf> },
    Approve,
    Status,
    Stop,
}
#[derive(Deserialize)]
struct Request { api: u32, id: u64, #[serde(flatten)] operation: Operation }

fn main() -> io::Result<()> {
    let received = Arc::new(Mutex::new(Vec::<PathBuf>::new()));
    let mut output = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let response = match serde_json::from_str::<Request>(&line?) {
            Ok(request) if request.api == API => {
                let id = request.id;
                let result = match request.operation {
                    Operation::Probe => Ok(json!({"plugin":"island.phone-transfer","architecture":std::env::consts::ARCH})),
                    Operation::Connect { folder, page, address, durable_receipts } => {
                        let received = received.clone();
                        status(phone_engine::connect(folder, Arc::new(move |path| {
                            if durable_receipts { return phone_receipts::write(&path); }
                            received.lock().unwrap().push(path);
                            Ok(())
                        }), page.map(Arc::from), address))
                    }
                    Operation::Offer { paths } => status(phone_engine::offer(paths)),
                    Operation::Approve => status(phone_engine::command("approve")),
                    Operation::Status => status(phone_engine::command("status")),
                    Operation::Stop => { phone_engine::stop(); Ok(Value::Null) }
                };
                match result {
                    Ok(value) => json!({"api":API,"id":id,"value":value,"received":std::mem::take(&mut *received.lock().unwrap())}),
                    Err(error) => json!({"api":API,"id":id,"error":error}),
                }
            }
            Ok(request) => json!({"api":API,"id":request.id,"error":"接口版本不兼容"}),
            Err(_) => json!({"api":API,"error":"无效的互传请求"}),
        };
        writeln!(output, "{response}")?;
        output.flush()?;
    }
    phone_engine::stop();
    Ok(())
}

fn status(result: Result<Option<phone_engine::Status>,String>) -> Result<Value,String> {
    serde_json::to_value(result?).map_err(|e|e.to_string())
}
