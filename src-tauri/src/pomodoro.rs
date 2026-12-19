use serde::{Deserialize,Serialize};
use std::time::{SystemTime,UNIX_EPOCH};
use tauri::{Manager,WebviewWindow};

#[derive(Serialize,Deserialize,Clone)]
#[serde(rename_all="camelCase")]
pub struct Clock {
    focus:u32, rest:u32, phase:u8, end:Option<u64>, left:u64,
}

impl Default for Clock {
    fn default()->Self { Self{focus:25,rest:5,phase:0,end:None,left:0} }
}

impl Clock {
    fn advance(&mut self, now:u64)->Option<&'static str> {
        let end=self.end?;
        if end>now {return None;}
        if self.phase==1 {
            let rest_end=end+u64::from(self.rest)*60_000;
            if rest_end>now {
                self.phase=2;
                self.end=Some(rest_end);
                return (now-end<3000).then_some("休息时间");
            }
        }
        let finished=if self.phase==1 {end+u64::from(self.rest)*60_000} else {end};
        self.reset();
        (now-finished<3000).then_some("休息结束")
    }
    pub(crate) fn reset(&mut self){self.phase=0;self.end=None;self.left=0;}
}

#[derive(Serialize)]
pub struct Report {clock:Clock, notice:Option<&'static str>}

#[tauri::command]
pub fn pomodoro(window:WebviewWindow, id:String, action:String, focus:Option<u32>, rest:Option<u32>)->Result<Report,String>{
    if window.label()!="main" {return Err("无权操作番茄钟".into());}
    let store=window.try_state::<crate::plugins::PluginStore>().ok_or("插件尚未初始化")?;
    store.clock(&id, |clock| {
        let now=SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
        let mut notice=clock.advance(now);
        match action.as_str() {
            "read"=>{},
            "configure" if clock.phase==0=>{
                clock.focus=focus.unwrap_or(clock.focus).clamp(1,180);
                clock.rest=rest.unwrap_or(clock.rest).clamp(1,60);
            },
            "toggle" if clock.phase==0=>{
                clock.phase=1;
                clock.end=Some(now+u64::from(clock.focus)*60_000);
                notice=Some("开始专注");
            },
            "toggle"=>if let Some(end)=clock.end.take(){clock.left=end.saturating_sub(now);}else{
                clock.end=Some(now+clock.left);
            },
            "stop"=>{clock.reset();notice=None;},
            _=>return Err("当前无法执行该操作".into()),
        }
        Ok(Report{clock:clock.clone(),notice})
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn elapsed_phases_follow_original_deadline(){
        let mut c=Clock{phase:1,end:Some(1000),..Clock::default()};
        assert_eq!(c.advance(1100),Some("休息时间"));
        assert_eq!(c.end,Some(301000));
        assert_eq!(c.advance(500000),None);
        assert_eq!(c.phase,0);
    }
    #[test]
    fn paused_clock_never_advances(){
        let mut c=Clock{phase:1,left:42,..Clock::default()};
        assert_eq!(c.advance(999999),None);
        assert_eq!(c.left,42);
    }
}
