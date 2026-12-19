import {readCarry,loadTaskData,parseTaskBackup,TASK_DATA_KEY,CARRY_KEY} from "./taskPreferences";
import {diagnostic} from "./diagnostics";
import { useEffect, useMemo, useRef, useState } from "react";
import { elapsed, finish, localDay, rollDay, syncPastTasks, type Data, type TaskInput } from "./taskData";
export { formatTime, readTimer } from "./taskData";
export type { Task } from "./taskData";

export function useTasks() {
  const [initial]=useState(loadTaskData);
  const [data,setData] = useState(()=>({...initial.data,carry:readCarry()}));
  const [fault,setFault]=useState(initial.fault);
  const blocked=useRef(fault);
  const current = useRef(data);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [noteDrafts,setNoteDrafts] = useState<Record<string,string>>({});
  function persist(next:Data) {
    if(blocked.current)return false;
    try {
      localStorage.setItem(TASK_DATA_KEY,JSON.stringify(next));
      current.current = next;
      setData(next);
      setError("");
      return true;
    } catch {
      diagnostic("timer_error");
      setError("无法保存待办与计时数据，已保留原记录");
      return false;
    }
  }
  function update(change:(base:Data)=>Data) {
    if(blocked.current)return false;
    const base=rollDay(current.current,localDay());
    return persist(syncPastTasks(base,change(base)));
  }

  useEffect(()=>{
    const tick = () => {
      if(blocked.current)return;
      const base = current.current;
      const day = rollDay(base,localDay());
      const now = Date.now();
      const timer = day.timer;
      if (timer?.limit !== undefined && elapsed(timer,now)>=timer.limit) {
        if (persist(finish(day,now))) setNotice("专注时间到");
      } else if (day !== base) persist(day);
    };
    const syncCarry=(event:StorageEvent)=>{if(event.key===CARRY_KEY)persist({...current.current,carry:readCarry()});};
    window.addEventListener("storage",syncCarry);
    persist(current.current);
    tick();
    const interval = window.setInterval(tick,1000);
    window.addEventListener("focus",tick);
    document.addEventListener("visibilitychange",tick);
    return ()=>{
      window.removeEventListener("storage",syncCarry);
      clearInterval(interval);
      window.removeEventListener("focus",tick);
      document.removeEventListener("visibilitychange",tick);
    };
  },[]);

  return useMemo(()=>({
    ...data,error,notice,noteDrafts,fault,clearNotice:()=>setNotice(""),
    retryRead:()=>{
      const next=loadTaskData();
      if(next.fault || (next.missing && fault?.raw!==null)){
        setError("仍无法读取待办，请导入有效备份。");return;
      }
      blocked.current=null;setFault(null);
      current.current={...next.data,carry:readCarry()};setData(current.current);setError("");
    },
    importBackup:(raw:string)=>{
      if(!blocked.current)return false;
      try{
        const next={...parseTaskBackup(raw),carry:readCarry()};
        localStorage.setItem(TASK_DATA_KEY,JSON.stringify(next));
        current.current=next;setData(next);blocked.current=null;setFault(null);setError("");return true;
      }catch{setError("备份无效或无法写入，原始记录仍保留。");return false;}
    },
    add:(items:TaskInput[], date?:string)=>update(base=>({...base,tasks:[
      ...base.tasks,...items.map(item=>({...item,id:crypto.randomUUID(),date:date ?? base.day})),
    ]})),
    edit:(id:string,title:string,date:string)=>update(base=>({...base,tasks:base.tasks.map(task=>task.id===id ? {...task,title,date} : task)})),
    moveToday:(id:string)=>update(base=>({...base,tasks:base.tasks.flatMap(task=>task.id===id ? [{...task,date:base.day}] : [task])})),
    reorder:(id:string,target:string)=>update(base=>{
      const from = base.tasks.findIndex(task=>task.id===id), to = base.tasks.findIndex(task=>task.id===target);
      if (from<0 || to<0 || base.tasks[from].date!==base.tasks[to].date) return base;
      const tasks=[...base.tasks];
      const [task]=tasks.splice(from,1);
      tasks.splice(to,0,task);
      return {...base,tasks};
    }),
    note:(date:string,value:string)=>{
      const saved=update(base=>({...base,notes:{...base.notes,[date]:value},
        history:base.history[date] ? {...base.history,[date]:{...base.history[date],note:value}} : base.history}));
      setNoteDrafts(drafts=>{
        const next={...drafts};
        if(saved) delete next[date]; else next[date]=value;
        return next;
      });
      return saved;
    },
    setCarry:(carry:boolean)=>update(base=>({...base,carry})),
    setDirectory:(directory:string)=>update(base=>({...base,directory})),
    remove:(id:string)=>update(data=>{
      const base=data.timer?.taskId===id ? finish(data,Date.now()) : data;
      return {...base,tasks:base.tasks.filter(task=>task.id!==id)};
    }),
    toggle:(id:string)=>update(data=>{
      const base=data.timer?.taskId===id ? finish(data,Date.now()) : data;
      return {...base,tasks:base.tasks.map(task=>task.id===id ? {...task,done:!task.done} : task)};
    }),
    start:(taskId:string|null, minutes?:number)=>update(data=>{
      const now=Date.now(), base=finish(data,now);
      return {...base,timer:{taskId,elapsed:0,since:now,limit:minutes===undefined ? undefined : minutes*60000},
        tasks:minutes===undefined ? base.tasks : base.tasks.map(task=>task.id===taskId ? {...task,focusMinutes:minutes} : task)};
    }),
    stop:()=>update(base=>finish(base,Date.now())),
    pause:()=>update(base=>{
      if (!base.timer) return base;
      const now=Date.now();
      return {...base,timer:{...base.timer,elapsed:elapsed(base.timer,now),since:base.timer.since===null ? now : null}};
    }),
  }),[data,error,notice,noteDrafts,fault]);
}
