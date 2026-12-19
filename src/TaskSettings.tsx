import { IslandDate } from "./IslandControls";
import {useEffect,useRef,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {localDay,markdown} from "./taskData";
import {readTaskData,readCarry,CARRY_KEY} from "./taskPreferences";

const DIRECTORY_KEY="island-task-export-directory";
type ExportJob={date:string;directory:string;content:string};

export function TaskSettings(){
  const today=localDay();
  const [date,setDate]=useState(today);
  const [carry,setCarry]=useState(readCarry);
  const [directory,setDirectory]=useState(()=>localStorage.getItem(DIRECTORY_KEY) ?? readTaskData().directory);
  const [pending,setPending]=useState<ExportJob|null>(null);
  const [busy,setBusy]=useState(false);
  const [carryError,setCarryError]=useState("");
  const [message,setMessage]=useState("");
  const [exported,setExported]=useState("");
  const [selecting,setSelecting]=useState(false);
  const lock=useRef(false), cancel=useRef<HTMLButtonElement>(null), primary=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(pending&&!busy)cancel.current?.focus();},[pending,busy]);
  async function chooseFolder(){
    const selected=await invoke<string|null>("task_export_folder");
    if(selected){localStorage.setItem(DIRECTORY_KEY,selected);setDirectory(selected);}
    return selected;
  }
  async function changeFolder(){
    if(lock.current||!isTauri())return;
    lock.current=true;setSelecting(true);
    try{if(await chooseFolder()){setMessage("");setExported("");}}
    catch(error){setMessage("无法更换目录："+String(error));}
    finally{lock.current=false;setSelecting(false);}
  }
  async function run(mode:"check"|"overwrite"|"rename"){
    if(lock.current||!isTauri())return;
    lock.current=true;setBusy(true);setMessage("");setExported("");
    try{
      let job=pending;
      if(mode==="check"){
        const folder=directory || await chooseFolder();
        if(!folder)return;
        const data=readTaskData(), archive=data.history[date];
        const entries=new Map((archive?.tasks??[]).map(task=>[task.id,task]));
        for(const task of data.tasks)if(task.date===date)entries.set(task.id,task);
        job={date,directory:folder,content:markdown(date,{tasks:[...entries.values()],note:data.notes[date]??archive?.note??""})};
      }
      if(!job)return;
      const path=await invoke<string|null>("task_export_write",{...job,mode});
      setPending(path===null?job:null);
      if(path!==null)setExported(path);
    }catch(error){setMessage("导出失败："+String(error));}
    finally{lock.current=false;setBusy(false);}
  }
  const filename=(path:string)=>path.split(/[\\/]/).filter(Boolean).at(-1)??path;
  const [year,month,day]=date.split("-");
  return <>
    <section className="settingsGroup" aria-labelledby="settings-carry-heading">
      <h2 id="settings-carry-heading">跨天规则</h2>
      <div className="settingsCard">
        <label className="settingsRow">
          <span className="settingsRowCopy"><span>跨天延续未完成事项</span><small id="settings-carry-help">下次跨天时生效：将新近逾期的未完成待办移到今天。</small></span>
          <input type="checkbox" className="settingsSwitch" checked={carry} aria-label="跨天延续未完成事项" aria-describedby="settings-carry-help" onChange={event=>{
            const checked=event.currentTarget.checked;
            try{localStorage.setItem(CARRY_KEY,String(checked));setCarry(checked);setCarryError("");}
            catch{setCarryError("无法保存跨天延续设置");}
          }}/>
        </label>
        {carryError && <p className="settingsError" role="alert">{carryError}</p>}
      </div>
    </section>
    <section className="settingsGroup" aria-labelledby="settings-export-heading">
      <h2 id="settings-export-heading">导出</h2>
      <div className="settingsCard">
        <label className="settingsRow">导出日期 <IslandDate value={date} max={today} disabled={busy||selecting||!!pending} displayLabel={date===today?"今天 · "+Number(month)+" 月 "+Number(day)+" 日":year+" 年 "+Number(month)+" 月 "+Number(day)+" 日"} onValue={value=>{setDate(value);setMessage("");setExported("");}}/></label>
        <div className="settingsRow taskExportFolder"><span>保存位置</span><span title={directory}>{directory?filename(directory):"导出时选择"}</span>
          <button disabled={busy||selecting||!!pending||!isTauri()} onClick={()=>void changeFolder()}>{selecting?"正在选择…":directory?"更换目录":"选择目录"}</button></div>
        <div className="settingsRow taskExportActions">
          <button ref={primary} className="taskExportPrimary" aria-busy={busy} disabled={busy||selecting||!!pending||!date||date>today||!isTauri()} onClick={()=>void run("check")}>{busy?"正在导出…":"导出 Markdown"}</button>
        </div>
        {pending && <div className="settingsRow taskExportActions"><span>同名文件已存在</span>
          <button ref={cancel} disabled={busy} onClick={()=>{setPending(null);requestAnimationFrame(()=>primary.current?.focus());}}>取消</button>
          <button disabled={busy} onClick={()=>void run("rename")}>另存编号</button>
          <button className="islandDanger" disabled={busy} onClick={()=>void run("overwrite")}>覆盖</button>
        </div>}
        {exported && <div className="settingsRow taskExportResult"><span role="status" title={exported}>已导出：{filename(exported)}</span><button onClick={()=>void invoke("task_export_reveal",{directory}).catch(error=>setMessage("无法打开文件夹："+String(error)))}>打开所在文件夹</button></div>}
        {message && <p className="settingsExportFeedback" role="alert">{message}</p>}
      </div>
    </section>
  </>;
}
