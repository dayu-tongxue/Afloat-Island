import {useEffect,useId,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import type {Settings} from "./settings";

export type WorkBuddyRow={
  sessionId:string;title:string;project:string;time:number;
  phase:"running"|"completed"|"closed"|"stale"|"unknown";
  round:string|null;record:string|null;fresh:boolean;
};
export type WorkBuddySnapshot={status:"missing"|"unreadable"|"partial"|"empty"|"ready";sessions:WorkBuddyRow[]};
export const workbuddySnapshot=()=>invoke<WorkBuddySnapshot>("workbuddy_snapshot");

export function WorkBuddyQuota({settings,selected,onSelect}:{settings:Settings;selected:boolean;onSelect:()=>void}) {
  const [hover,setHover]=useState(false),[focus,setFocus]=useState(false),[dismissed,setDismissed]=useState(false);
  const id=useId();
  const {workbuddyRemaining:remaining,workbuddyTotal:total,workbuddyUpdatedAt:updated}=settings;
  const open=!dismissed && (hover||focus);
  return <div className="codexQuota workbuddyQuota" onPointerEnter={event=>{
    if(event.pointerType==="mouse"){setHover(true);setDismissed(false);}
  }} onPointerLeave={()=>setHover(false)}>
    <button type="button" className="codexQuotaTrigger" aria-label="筛选 WorkBuddy 会话" aria-pressed={selected}
      aria-describedby={open?id:undefined} onFocus={()=>{setFocus(true);setDismissed(false);}} onBlur={()=>setFocus(false)}
      onKeyDown={event=>{if(event.key==="Escape" && open){event.stopPropagation();setDismissed(true);}}}
      onClick={()=>{setDismissed(true);onSelect();}}>
      {remaining<0?<span className="workbuddyFilterMark" aria-hidden="true">WB</span>:
        <svg viewBox="0 0 26 26" aria-hidden="true">
          <circle className="quotaTrack" cx="13" cy="13" r="10.5"/>
          {total>0 && remaining>0 && <circle className="workbuddyCredits" cx="13" cy="13" r="10.5"
            transform="rotate(-90 13 13)" pathLength="100" strokeDasharray={String(Math.min(100,remaining*100/total))+" 100"}/>}
          <text x="13" y="15.5" textAnchor="middle">WB</text>
        </svg>}
    </button>
    {open && <div id={id} className="codexQuotaDetail" role="tooltip">
      <strong>WorkBuddy 积分</strong>
      {remaining>=0?<><span>剩余 {remaining.toLocaleString()} 积分{total>0?" · 总计 "+total.toLocaleString():""}</span>
        <small>手动更新{updated>0?" · "+new Date(updated).toLocaleString():""}</small></>:<small>暂无手动积分记录</small>}
    </div>}
  </div>;
}

export function WorkBuddySettings({settings,onEnable,saveCredits}:{settings:Settings;onEnable:(enabled:boolean)=>void;saveCredits:(remaining:number,total:number)=>void}) {
  const [remaining,setRemaining]=useState(settings.workbuddyRemaining<0?"":String(settings.workbuddyRemaining));
  const [total,setTotal]=useState(settings.workbuddyTotal<0?"":String(settings.workbuddyTotal));
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{
    setRemaining(settings.workbuddyRemaining<0?"":String(settings.workbuddyRemaining));
    setTotal(settings.workbuddyTotal<0?"":String(settings.workbuddyTotal));
  },[settings.workbuddyRemaining,settings.workbuddyTotal]);
  async function test(){
    setBusy(true);
    try {
      const result=await workbuddySnapshot();
      setMessage(result.status==="missing"?"找不到 WorkBuddy 会话目录。":result.status==="empty"?"暂无近期会话。":
        result.status==="unreadable"?"无法读取会话目录，请检查访问权限。":
        result.status==="partial"?"部分会话暂未更新，其余会话可正常读取。":"已读到 "+result.sessions.length+" 条近期会话。");
    }catch{setMessage("无法读取 WorkBuddy 会话。");}
    finally{setBusy(false);}
  }
  function save(){
    const left=Number(remaining), limit=total.trim()?Number(total):-1;
    if(!remaining.trim() || !Number.isFinite(left) || left<0 || left>1e12 ||
      (total.trim() && (!Number.isFinite(limit) || limit<0 || limit>1e12 || left>limit))){
      setMessage("请输入有效积分，总积分不得小于剩余积分。");return;
    }
    saveCredits(left,limit);setMessage("已保存积分。");
  }
  return <section className="settingsGroup"><h2>WorkBuddy</h2><div className="settingsCard">
    <label className="settingsRow">启用 WorkBuddy<input className="settingsSwitch" type="checkbox"
      checked={Boolean(settings.workbuddyEnabled)} onChange={event=>onEnable(event.currentTarget.checked)}/></label>
    <div className="settingsRow toolActions">
      <button type="button" disabled={busy||!isTauri()} onClick={()=>void test()}>测试读取</button>
      <button type="button" disabled={!isTauri()} onClick={()=>void invoke("workbuddy_open_usage")
        .catch(()=>setMessage("无法打开 WorkBuddy 官网用量页。"))}>打开官网用量</button>
    </div>
    <label className="settingsRow">剩余积分<input type="number" min="0" step="any" value={remaining}
      onChange={event=>setRemaining(event.currentTarget.value)}/></label>
    <label className="settingsRow">总积分（选填）<input type="number" min="0" step="any" value={total}
      onChange={event=>setTotal(event.currentTarget.value)}/></label>
    <div className="settingsRow toolActions">
      <button type="button" onClick={save}>更新积分</button>
      <button type="button" onClick={()=>{saveCredits(-1,-1);setRemaining("");setTotal("");setMessage("已清除积分记录。");}}>清除记录</button>
    </div>
    <p className="settingsRow" role="status">{message||"会话在本机读取，积分请按官网用量手动更新。"}</p>
  </div></section>;
}

