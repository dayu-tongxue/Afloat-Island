import { useEffect, useId, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { quotaDisplay, type QuotaWindow, type Usage } from "./quotaDisplay";

const refreshMs=30_000;
const latestUsage:Partial<Record<"codex"|"claude",Usage>>={};

export function CodexQuota({active,provider,selected,onSelect}:{active:boolean;provider:"codex"|"claude";selected:boolean;onSelect:()=>void}) {
  const name=provider==="codex"?"Codex":"Claude Code";
  const [usage,setUsage]=useState(()=>latestUsage[provider]??null);
  const [now,setNow]=useState(Date.now);
  const [hover,setHover]=useState(false), [focused,setFocused]=useState(false);
  const [dismissed,setDismissed]=useState(false);
  const detailId=useId();

  useEffect(()=>{
    if(!active) {
      setHover(false);setFocused(false);setDismissed(false);
      return;
    }
    setNow(Date.now());
    if(!isTauri()) return;
    let stopped=false,timer=0;
    async function refresh() {
      try {
        const result=await invoke<Usage|null>(provider+"_usage");
        if(!stopped) {
          if(result) latestUsage[provider]=result;
          else if(provider==="claude") delete latestUsage[provider];
          setUsage(result??latestUsage[provider]??null);
        }
      } catch { /* A previous quota remains useful while a log is temporarily unavailable. */ }
      finally {
        if(!stopped) {
          setNow(Date.now());
          timer=window.setTimeout(refresh,refreshMs);
        }
      }
    }
    void refresh();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[active,provider]);

  useEffect(()=>{
    if(!active) return;
    const elapsed=Date.now();
    const boundaries=[usage?.fiveHour?.resetsAt,usage?.sevenDay?.resetsAt]
      .filter((time):time is number=>typeof time==="number")
      .map(time=>time*1000-elapsed).filter(delay=>delay>0);
    if(!boundaries.length) return;
    const timer=window.setTimeout(()=>setNow(Date.now()),Math.min(...boundaries,2_147_000_000));
    return ()=>clearTimeout(timer);
  },[usage,active,now]);

  const open=active && !dismissed && (hover || focused);
  const short=usage?.fiveHour, long=usage?.sevenDay;

  function percentage(window:QuotaWindow|null|undefined) {
    if(!window) return "—";
    return quotaDisplay(window,now).remaining+"%";
  }
  function line(title:string, window:QuotaWindow|null|undefined) {
    if(!window) return <div><strong>{title}</strong><small>暂无数据</small></div>;
    const state=quotaDisplay(window,now);
    const reset=window.resetsAt===null ? "重置时间未知" : state.expired ? "待更新"
      : "预计 "+new Date(window.resetsAt*1000).toLocaleString()+" 重置";
    return <div><strong>{title}</strong><span>剩余 {state.remaining}% · 已用 {state.used}%</span><small>{reset}</small></div>;
  }
  function ring(radius:number, window:QuotaWindow|null|undefined, className:string) {
    return <>
      <circle className="quotaTrack" cx={13} cy={13} r={radius}/>
      {window && <circle className={className+(quotaDisplay(window,now).expired?" quotaExpired":"")}
        cx={13} cy={13} r={radius} pathLength="100"
        strokeDasharray={Math.max(0,100-window.usedPercent)+" 100"}/>}
    </>;
  }
  if(!short && !long) return null;
  return <div className={"codexQuota quotaProvider-"+provider} onPointerEnter={event=>{if(event.pointerType==="mouse"){setHover(true);setDismissed(false);}}}
    onPointerLeave={()=>{setHover(false);if(!focused)setDismissed(false);}}>
    <button className="codexQuotaTrigger" type="button" aria-pressed={selected}
      aria-label={name+" 会话，5 小时剩余 "+percentage(short)+"，7 天剩余 "+percentage(long)}
      aria-describedby={open?detailId:undefined}
      onFocus={()=>{setFocused(true);setDismissed(false);}} onBlur={()=>{setFocused(false);if(!hover)setDismissed(false);}}
      onKeyDown={event=>{
        if(event.key==="Escape" && open){event.stopPropagation();setDismissed(true);}
      }} onClick={()=>{setDismissed(true);onSelect();}}>
      <svg viewBox="0 0 26 26" aria-hidden="true">
        <g transform="rotate(-90 13 13)">{ring(10.5,short,"quotaShort")}{ring(6.5,long,"quotaLong")}</g>
      </svg>
    </button>
    {open && <div id={detailId} className="codexQuotaDetail" role="tooltip">
      <strong>{name} 用量</strong>
      {line("5 小时",short)}
      {line("7 天",long)}
      {usage && <small>{usage.source??"Codex 本地会话记录"} · 更新于 {new Date(usage.updatedAt).toLocaleString()}</small>}
    </div>}
  </div>;
}

