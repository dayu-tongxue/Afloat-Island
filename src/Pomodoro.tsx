import {useEffect,useId,useRef,useState} from "react";
import {invoke} from "@tauri-apps/api/core";

type Clock={focus:number;rest:number;phase:number;end:number|null;left:number};
type Report={clock:Clock;notice:string|null};

export function usePomodoro(id:string|undefined){
  const [clock,setClock]=useState<Clock>();
  const [notice,setNotice]=useState<{text:string}|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [now,setNow]=useState(Date.now);
  const pending=useRef(false);
  const loaded=useRef(false);
  const generation=useRef(0);
  async function run(action:string,focus?:number,rest?:number){
    if(!id)return false;
    const requested=generation.current;
    if(action==="read" && pending.current)return false;
    while(pending.current){
      await new Promise(resolve=>window.setTimeout(resolve,30));
      if(requested!==generation.current)return false;
    }
    pending.current=true;
    const token=generation.current;
    if(action!=="read")setBusy(true);
    try {
      const result=await invoke<Report>("pomodoro",{id,action,focus,rest});
      if(token!==generation.current)return false;
      setClock(result.clock);
      setNow(Date.now());
      if(result.notice && (loaded.current || action!=="read"))setNotice({text:result.notice});
      loaded.current=true;
      setError("");
      return true;
    }catch(e){if(token===generation.current)setError(String(e));return false;}
    finally{if(token===generation.current){pending.current=false;setBusy(false);}}
  }
  useEffect(()=>{
    generation.current++;
    pending.current=false;
    loaded.current=false;
    setClock(undefined);setNotice(null);setBusy(false);setError("");
    if(!id)return;
    void run("read");
    const timer=window.setInterval(()=>void run("read"),500);
    return()=>{generation.current++;clearInterval(timer);};
  },[id]);
  const ms=clock?.end ? Math.max(0,clock.end-now) : clock?.left??0;
  const seconds=Math.ceil(ms/1000);
  const time=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
  return {clock,notice,error,busy,time,ms,run};
}

export function PomodoroArt({rest,fill,paused=false,muted=false}:{rest:boolean;fill:number;paused?:boolean;muted?:boolean}){
  const clip=useId();
  const level=(rest?52:58)-(rest?28:41)*Math.max(0,Math.min(1,fill));
  const shape=rest?"M8 25 H48 L44 44 Q42 51 35 51 H21 Q13 51 11 44 Z":"M29 20 C10 11 2 26 8 43 C14 62 44 62 51 42 C57 27 48 13 29 20 Z";
  return <svg aria-hidden="true" viewBox="0 0 64 64" className={"pomoArt"+(paused?" paused":"")} style={{color:muted?(rest?"#d9b58b":"#df9994"):(rest?"#f5c175":"#ff7771")}}>
    {rest?<path d="M48 28 H52 C64 28 58 43 45 43 M10 55 H48" fill="none" stroke="currentColor" strokeWidth="2.5"/>:<path d="M30 20 Q29 13 35 8 M29 18 Q24 11 17 13" fill="none" stroke="#9dd2a0" strokeWidth="3" strokeLinecap="round"/>}
    <path d={shape} fill="currentColor" fillOpacity=".18"/>
    <defs><clipPath id={clip}><path d={shape}/></clipPath></defs>
    <g clipPath={`url(#${clip})`}><path className={fill>0 && fill<1?"pomoRipple":undefined}
      d={`M0 ${level} Q16 ${level-2} 32 ${level} T64 ${level} V64 H0 Z`} fill="currentColor"/></g>
    <path d={shape} fill="none" stroke="currentColor" strokeWidth="2"/>
  </svg>;
}

function ControlIcon({kind}:{kind:"play"|"pause"|"stop"}){
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
    {kind==="play"?<path d="M8 4.8c0-1.2 1-1.7 2-1.1l11 7.1c.9.6.9 1.8 0 2.4l-11 7.1c-1 .6-2 .1-2-1.1Z"/>:
      kind==="pause"?<><rect x="5" y="4" width="5" height="16" rx="1.6"/><rect x="14" y="4" width="5" height="16" rx="1.6"/></>:
      <path d="m7 7 10 10m0-10L7 17" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"/>}
  </svg>;
}

export function PomodoroPanel({value}:{value:ReturnType<typeof usePomodoro>}){
  const {clock,ms,time,busy,error,run}=value;
  const [editing,setEditing]=useState(false);
  const [saving,setSaving]=useState(false);
  const summary=useRef<HTMLButtonElement>(null);
  const editorId=useId();
  if(!clock)return <div className="pomoPanel" role="status">{error || "正在读取番茄钟…"}</div>;
  const idle=clock.phase===0;
  const rest=clock.phase===2;
  const total=rest?clock.rest:clock.focus;
  const status=idle?"准备专注":(rest?"休息":"专注")+(clock.end?"中":"已暂停");
  const action=idle?"开始专注":clock.end?"暂停":"继续";
  function closeEditor(){
    setEditing(false);
    requestAnimationFrame(()=>summary.current?.focus());
  }
  return <section className="pomoPanel" aria-label="番茄钟">
    <div className="pomoRow">
      <PomodoroArt rest={rest} fill={idle?1:ms/(total*60000)} paused={!clock.end} muted/>
      <div className="pomoReading">
        <strong>{idle?`${String(clock.focus).padStart(2,"0")}:00`:time}</strong>
        <small>{status}</small>
      </div>
        <div className="pomoActions">
          <button type="button" title={action} aria-label={action} disabled={busy||editing} onClick={()=>void run("toggle")}><ControlIcon kind={clock.end?"pause":"play"}/></button>
          <button type="button" className={idle?"pomoHidden":undefined} title="结束" aria-label="结束番茄钟" disabled={idle||busy} onClick={()=>void run("stop")}><ControlIcon kind="stop"/></button>
        </div>
    </div>
    <div className="pomoSummarySlot">{idle && <button ref={summary} type="button" className="pomoSummary" aria-expanded={editing} aria-controls={editing?editorId:undefined} disabled={saving} onClick={()=>setEditing(!editing)}>专注 {clock.focus} 分钟 · 休息 {clock.rest} 分钟 <span aria-hidden="true">⌄</span></button>}</div>
    {idle && editing && <form id={editorId} className="pomoConfig" onKeyDown={e=>{if(e.key==="Escape"&&!saving){e.preventDefault();closeEditor();}}} onSubmit={async e=>{
      e.preventDefault();
      if(saving)return;
      const values=new FormData(e.currentTarget);
      setSaving(true);
      const saved=await run("configure",Number(values.get("focus")),Number(values.get("rest")));
      setSaving(false);
      if(saved)closeEditor();
    }}>
      <label>专注 <input autoFocus name="focus" aria-label="专注分钟" type="number" min={1} max={180} required defaultValue={clock.focus}/> 分钟</label>
      <label>休息 <input name="rest" aria-label="休息分钟" type="number" min={1} max={60} required defaultValue={clock.rest}/> 分钟</label>
      <button type="button" disabled={saving} onClick={closeEditor}>取消</button>
      <button type="submit" disabled={saving}>{saving?"保存中…":"完成"}</button>
      {error && <small role="alert">{error}</small>}
    </form>}
    {error && !editing && <small role="alert">{error}</small>}
  </section>;
}
