use std::{io::{BufRead,BufReader,Write},process::{Command,Stdio}};
use serde_json::{json,Value};

#[test]
fn worker_reports_identity_and_rejects_wrong_protocol(){
    let mut child=Command::new(env!("CARGO_BIN_EXE_island-phone-transfer"))
        .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let mut input=child.stdin.take().unwrap();
    let mut output=BufReader::new(child.stdout.take().unwrap());
    let mut request=|api,id,action|{
        writeln!(input,"{}",json!({"api":api,"id":id,"action":action})).unwrap();
        input.flush().unwrap();
        let mut line=String::new();
        output.read_line(&mut line).unwrap();
        serde_json::from_str::<Value>(&line).unwrap()
    };
    assert_eq!(request(1,1,"probe")["value"]["plugin"],"island.phone-transfer");
    assert!(request(2,2,"probe")["error"].is_string());
    assert!(request(1,3,"status")["value"].is_null());
    drop(input);
    assert!(child.wait().unwrap().success());
}
