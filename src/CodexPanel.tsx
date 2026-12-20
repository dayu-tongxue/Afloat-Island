import { IslandSelect } from "./IslandControls";
import { AgentProviderIcon, agentProviders } from "./AgentProviderIcon";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { WorkBuddyQuota, WorkBuddySettings, workbuddySnapshot } from "./WorkBuddy";
import { trackWorkBuddy } from "./workbuddyTracking";
import { CodexQuota } from "./CodexQuota";
import type { Settings } from "./settings";
import { freshNotices, noticeLength, noticeEnabled, noticeIsFresh, validNotice, readyNotice, type WaitingAlert, type Notice } from "./codexNotices";
import { CODEX_ACTIVITY_MS, displayCodexSessions, liveCodexSessions, orderCodexSessions, summarize, type CodexDisplaySession, type CodexEvent, type CodexSession } from "./codexEvents";
import type { Usage } from "./quotaDisplay";

type Connection = "disconnected" | "pending" | "ready" | "repair" | "stalePath" | "configError" | "eventError";
type Source = "desktop" | "cli" | "unknown";
type Snapshot = {
  connected:boolean;connection?:Connection;foreground?:boolean;events:CodexEvent[];
  titles:Record<string,string>;sources?:Record<string,Source>;
  history?:CodexDisplaySession[];diagnostic?:string|null;
};
export type Provider = "codex" | "claude" | "workbuddy";
export type Selection = {provider:Provider;id?:string};
type AgentToggle = "workbuddyEnabled"| "claudeEnabled"|"codexEnabled"|"codexShowTitle"|"codexWaiting"|"codexReminders"|"codexSound"|"codexStarted";
const read=(provider:Provider="codex")=>invoke<Snapshot>(provider+"_snapshot");
const states={PreToolUse:"运行中",UserPromptSubmit:"运行中",Stop:"本轮结束",Interrupt:"已中断",PermissionRequest:"等待确认",PostToolUse:"运行中",Unknown:"状态未知",Stale:"可能中断",Closed:"已退出",StaleRead:"暂未更新"};
const connectionLabels={disconnected:"未连接",pending:"待审核",ready:"已连接",repair:"需修复",
  stalePath:"钩子指向旧安装路径",configError:"配置文件无法读取",eventError:"钩子事件不可用"};
const getConnection=(data:Snapshot):Connection=>data.connection ?? (data.connected ? "pending" : "disconnected");

export function useCodex(settings:Settings, deferred:boolean, quiet:boolean, provider:Provider="codex") {
  const [data,setData]=useState<Snapshot>({connected:false,events:[],titles:{}});
  const [sessions,setSessions]=useState<CodexSession[]>([]);
  const [unread,setUnread]=useState<Record<string,CodexEvent>>({});
  const [opening,setOpening]=useState("");
  const [openError,setOpenError]=useState("");
  const [openFeedback,setOpenFeedback]=useState("");
  const openingRequest=useRef(false);
  const [notices,setNotices]=useState<Notice[]>([]);
  const [clock,setClock]=useState(Date.now);
  const [listeningSince,setListeningSince]=useState(Date.now);
  const [activityClock,setActivityClock]=useState(Date.now);
  const waitingAlerts=useRef(new Map<string,WaitingAlert>());
  const completedAlerts=useRef(new Map<string,string>());
  const lastSound=useRef<string|undefined>(undefined);
  const shown=useRef<{key:string;start:number}|undefined>(undefined);
  const latest=useRef({settings,quiet});
  latest.current={settings,quiet};
  const enabled=Boolean(provider==="codex"?settings.codexEnabled:provider==="claude"?settings.claudeEnabled:settings.workbuddyEnabled);
  useEffect(()=>{
    if(!enabled || !isTauri()) {
      setData({connected:false,events:[],titles:{}});setSessions([]);setUnread({});setNotices([]);
      waitingAlerts.current.clear();completedAlerts.current.clear();shown.current=undefined;lastSound.current=undefined;
      return;
    }
    let alive=true, timeout=0, failures=0, known:Set<string>|null=null;
    let workbuddyEvents:CodexEvent[]=[];
    const listeningSince=Date.now();
    const track=trackWorkBuddy(listeningSince);
    setListeningSince(listeningSince);
    async function poll() {
      try {
        const next:Snapshot=provider==="workbuddy" ? await workbuddySnapshot().then(snapshot=>{
          const rows=snapshot.sessions;
          const current=new Set(rows.map(row=>row.sessionId));
          const reliable=snapshot.status!=="missing" && snapshot.status!=="unreadable";
          workbuddyEvents=[...workbuddyEvents,...track(snapshot,Date.now())].filter(event=>current.has(event.sessionId)).slice(-400);
          return {
            connected:reliable,events:workbuddyEvents,
            titles:Object.fromEntries(rows.map(row=>[row.sessionId,row.title])),
            sources:Object.fromEntries(rows.map(row=>[row.sessionId,"desktop" as const])),
            history:rows.map(row=>({...row,turnId:row.round,kind:!row.fresh?"StaleRead" as const:
              row.phase==="closed"?"Closed" as const:row.phase==="stale"?"Stale" as const:row.phase==="completed"?"Stop" as const:
              row.phase==="running"?"UserPromptSubmit" as const:"Unknown" as const})),
          };
        }) : await read(provider);
        if(!alive) return;
        failures=0;
        const state=summarize(next.events);
        setData(next);
        setSessions(state.sessions);
        setActivityClock(Date.now());
        const previous=known;
        known=new Set([...state.alerts.keys(),...state.starts.keys()]);
        if(!next.connected || latest.current.quiet) setNotices([]);
        else setNotices(current=>current.filter(notice=>validNotice(notice,state.sessions) &&
          noticeEnabled(latest.current.settings,notice.event) && noticeIsFresh(notice.event,Date.now())));
        if(next.connected) {
          const incoming=freshNotices(state,previous,listeningSince);
          const updates=incoming.filter(item=>item.event.kind!=="UserPromptSubmit");
          if(updates.length) setUnread(current=>({...current,...Object.fromEntries(updates.map(({event})=>[event.sessionId,event]))}));
          const config=latest.current.settings;
          const alerts=incoming.filter(({event,arrived})=>noticeEnabled(config,event) && noticeIsFresh(event,arrived));
          if(alerts.length && !latest.current.quiet)
            setNotices(current=>[...current,...alerts]);
        }
      } catch {
        // Allow one transient read failure without interrupting a live round.
        if(alive && ++failures>=2){
          setData(current=>({...current,connected:false,connection:"disconnected"}));
          setNotices([]);
        }
      }
      finally {if(alive) timeout=window.setTimeout(poll,1500);}
    }
    void poll();
    return ()=>{alive=false;clearTimeout(timeout);};
  },[enabled,provider]);
  useEffect(()=>{
    if(!notices.length) return;
    const timer=window.setInterval(()=>setClock(Date.now()),100);
    return ()=>clearInterval(timer);
  },[notices.length]);
  const live=enabled && data.connected ? liveCodexSessions(sessions,listeningSince,activityClock)
    .filter(session=>provider!=="workbuddy" || data.history?.some(row=>row.sessionId===session.sessionId &&
      row.turnId===session.turnId && row.kind==="UserPromptSubmit")) : [];
  const expiry=Math.min(...live.map(session=>(session.activityAt ?? session.time)+CODEX_ACTIVITY_MS));
  useEffect(()=>{
    if(!enabled || !Number.isFinite(expiry))return;
    const timer=window.setTimeout(()=>setActivityClock(Date.now()),Math.max(0,expiry-Date.now()));
    return ()=>clearTimeout(timer);
  },[enabled,expiry]);
  const displayable=notices.filter(notice=>{
    if(provider==="workbuddy" && data.history?.find(row=>row.sessionId===notice.event.sessionId)?.kind==="StaleRead")return false;
    const now=Math.max(clock,activityClock,notice.arrived);
    return noticeEnabled(settings,notice.event) && noticeIsFresh(notice.event,now) &&
      validNotice(notice,notice.event.kind==="Stop"?sessions:live) &&
      readyNotice(notice,waitingAlerts.current,now,completedAlerts.current);
  });
  const front=enabled && data.connected && !quiet && !deferred ? displayable[0] : undefined;
  const deadline=front ? noticeLength(front,displayable.slice(1)) : 0;
  const clearNotice=()=>{if(front) setNotices(items=>items.filter(item=>item.key!==front.key));};
  useEffect(()=>{
    if(quiet) setNotices([]);
  },[quiet]);
  useEffect(()=>{
    if(!front) {shown.current=undefined;return;}
    if (!noticeIsFresh(front.event,Date.now())) {clearNotice();return;}
    const now=performance.now();
    if(shown.current?.key!==front.key) shown.current={key:front.key,start:now};
    if(front.event.kind==="PermissionRequest" && waitingAlerts.current.get(front.event.sessionId)?.key!==front.key)
      waitingAlerts.current.set(front.event.sessionId,{key:front.key,time:Date.now()});
    if(front.event.kind==="Stop") completedAlerts.current.set(front.round,front.key);
    if(latest.current.settings.codexSound && lastSound.current!==front.key) {
      lastSound.current=front.key;
      void invoke("codex_beep",{waiting:front.event.kind==="PermissionRequest"}).catch(()=>{});
    }
    const timeout=window.setTimeout(clearNotice,Math.max(0,deadline-(now-shown.current.start)));
    return ()=>clearTimeout(timeout);
  },[front,deadline]);
  const markRead=(id:string)=>setUnread(current=>{
    const next={...current};
    delete next[id];
    return next;
  });
  const openSession=(id:string,onSuccess:()=>void)=>{
    if(openingRequest.current) return;
    openingRequest.current=true;
    setOpening(id);
    setOpenError("");
    setOpenFeedback("");
    // Codex's native jump waits for the island to release focus.
    if(provider==="codex")onSuccess();
    void invoke<string|undefined>(provider+"_open_session",{sessionId:id})
      .then(result=>{
        if(provider==="workbuddy"){
          setOpenFeedback(result==="window"?"已打开 WorkBuddy 主窗口，可在其中选择会话。":"已请求打开 WorkBuddy 会话，请核对目标标题。");
          return;
        }
        markRead(id);if(provider!=="codex")onSuccess();
      })
      .catch(()=>setOpenError("无法打开会话，请稍后重试"))
      .finally(()=>{openingRequest.current=false;setOpening("");});
  };
  const running=enabled && settings.codexShowTitle && data.connected
    ? live.find(session=>session.kind==="UserPromptSubmit" || session.kind==="PostToolUse") : undefined;
  const current=enabled && data.connected
    ? live.find(session=>session.kind==="PermissionRequest") ?? running : undefined;
  const visible=displayCodexSessions(sessions,live).filter(session=>provider==="codex" ||
    (session.activityAt??session.time)>=activityClock-2*60*60*1000);
  const byId=new Map(visible.map(session=>[session.sessionId,session]));
  for(const row of data.history??[]) {
    if(provider==="workbuddy" || !byId.has(row.sessionId))byId.set(row.sessionId,row);
  }
  return {...data,provider,enabled,sessions:enabled?Array.from(byId.values()):[],unread,markRead,
    notice:front?.event??null,noticeKey:front?provider+":"+front.key:undefined,running,current,clearNotice,opening,openError,openFeedback,openSession};
}

type Agent = ReturnType<typeof useCodex>;
export function CodexPanel({codex,claude,workbuddy,settings,sort,selected,onSelect,onOpen,quotaActive}:{
  codex:Agent;claude:Agent;workbuddy:Agent;settings:Settings;sort:number;selected?:Selection;onSelect:(selection?:Selection)=>void;
  onOpen:(provider:Provider,id:string)=>void;quotaActive:boolean;
}) {
  const enabledAgents=[codex,claude,workbuddy].filter(agent=>agent.enabled);
  const filter=enabledAgents.find(agent=>agent.provider===selected?.provider)?.provider;
  const agents=enabledAgents.filter(agent=>!filter || agent.provider===filter);
  const sessions=agents.flatMap(agent=>agent.sessions.map(session=>({...session,
    sessionId:agent.provider+":"+session.sessionId, originalId:session.sessionId, agent})));
  const ordered=orderCodexSessions(sessions,sort);
  const selectedKey=filter && selected?.id ? filter+":"+selected.id : undefined;
  const [now,setNow]=useState(Date.now), [feedback,setFeedback]=useState("");
  const [focusedTitle,setFocusedTitle]=useState("");
  const row=useRef<HTMLElement>(null);
  const list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    setNow(Date.now());
    if (!sessions.length) return;
    const timer=window.setInterval(()=>setNow(Date.now()),15000);
    return ()=>clearInterval(timer);
  },[sessions.length]);
  const selectedIndex=ordered.findIndex(session=>session.sessionId===selectedKey);
  useEffect(()=>{
    if(list.current)list.current.scrollTop=0;
  },[filter]);
  useEffect(()=>{
    if(!selectedKey || !row.current || !list.current) return;
    const item=row.current.getBoundingClientRect(), viewport=list.current.getBoundingClientRect();
    if(item.top<viewport.top) list.current.scrollTop+=item.top-viewport.top;
    else if(item.bottom>viewport.bottom) list.current.scrollTop+=item.bottom-viewport.bottom;
  },[selectedKey,selectedIndex,sessions.length]);
  async function copy(value:string) {
    try {await navigator.clipboard.writeText(value);setFeedback("已复制");}
    catch {setFeedback("复制失败");}
  }
  return <>
    <div className="toolbar codexPanelToolbar">
      <div className="agentHeading">
        <h2>AI 会话</h2>
      </div>
      <div className="agentQuotaList">{enabledAgents.map(agent=>agent.provider==="workbuddy" ? <WorkBuddyQuota key={agent.provider} settings={settings}
        selected={filter==="workbuddy"} onSelect={()=>onSelect(filter==="workbuddy"?undefined:{provider:"workbuddy"})}/> : <CodexQuota key={agent.provider}
        provider={agent.provider} active={quotaActive} selected={filter===agent.provider}
        onSelect={()=>onSelect(filter===agent.provider?undefined:{provider:agent.provider})}/>)}</div>
      {focusedTitle && <div className="codexTitlePreview" aria-hidden="true">{focusedTitle}</div>}
    </div>
    {!sessions.length && <div className="row muted">{!enabledAgents.length?"请在设置中启用 AI 会话来源。":agents.some(agent=>agent.connected)?"等待会话活动。":"暂无会话，可在小岛设置中测试连接。"}</div>}
    {sessions.length > 0 && <div ref={list} className="codexSessionList islandListScrollbar" aria-label="会话列表">
    {ordered.map(session=>{
      const {agent,originalId:id}=session;
      const title=agent.titles[id] || session.project || (agent.provider==="codex"?"Codex 会话":"Claude Code 会话");
      const source=agent.sources?.[id] ?? "unknown";
      const rowClass="codexSession";
      const minutes=Math.max(0,Math.floor((now-session.time)/60000));
      const age=minutes===0?"刚刚":minutes<60?minutes+" 分钟前":minutes<1440?Math.floor(minutes/60)+" 小时前":Math.floor(minutes/1440)+" 天前";
      const status=(session.failed?"本轮失败":states[session.kind])+(agent.unread[id]?" · 未查看":"");
      const details=<>
        <span className="codexSessionInfo">
          <strong title={title} tabIndex={source==="desktop"?undefined:0}
            onFocus={source==="desktop"?undefined:event=>{if(event.currentTarget.matches(":focus-visible"))setFocusedTitle(title);}}
            onBlur={source==="desktop"?undefined:()=>setFocusedTitle("")}>{title}</strong>
        </span>
        <small className="codexSessionAge">{session.failed?`本轮失败 · ${age}`:["Unknown","Stale","Closed","StaleRead"].includes(session.kind)?`${states[session.kind]} · ${age}`:age}</small>
        <AgentProviderIcon provider={agent.provider==="workbuddy"?"workbuddy":agent.provider==="codex"?"codex":"claudeCode"}/>
      </>;
      const active=["UserPromptSubmit","PostToolUse","PermissionRequest","PreToolUse"].includes(session.kind);
      const waiting=session.kind==="PermissionRequest";
      const activity=active && (session.prompt || session.activeTool || waiting) && <span className="codexActivity">
        {!waiting && session.prompt && <span className="codexActivityPrompt" title={session.prompt}>你：{session.prompt}</span>}
        {(session.activeTool || waiting) && <span className="codexActivityTool">{[waiting?"等待确认":null,session.activeTool].filter(Boolean).join(" · ")}</span>}
      </span>;
      return <section key={session.sessionId} ref={selectedKey===session.sessionId?row:undefined}>
        {source==="desktop"
          ? <button type="button" className={rowClass+" codexSessionOpen"+(activity?" codexSessionExpanded":"")} disabled={Boolean(agent.opening)}
              onFocus={event=>{if(event.currentTarget.matches(":focus-visible"))setFocusedTitle(title);}}
              onBlur={()=>setFocusedTitle("")}
              aria-label={[title,status,active && session.prompt,active && session.activeTool].filter(Boolean).join(" · ")} aria-busy={agent.opening===id} onClick={()=>onOpen(agent.provider,id)}>{details}{activity}</button>
          : <div className={rowClass+(activity?" codexSessionExpanded":"")} role="group" aria-label={status}>{details}
              {source==="cli" && <button type="button" aria-label="复制 CLI 命令" title="复制 CLI 命令" onClick={()=>void copy((agent.provider==="codex"?"codex resume ":"claude --resume ")+id)}>⧉</button>}
              {activity}
            </div>}
      </section>;
    })}
    </div>}
    {feedback && <small role="status">{feedback}</small>}
    {agents.map(agent=>agent.openError && <small key={agent.provider} role="alert">{agent.openError}</small>)}
    {agents.map(agent=>agent.openFeedback && <small key={agent.provider} role="status">{agent.openFeedback}</small>)}
  </>;
}

export function CodexSettings({settings,change,saveCredits}:{settings:Settings;change:(key:AgentToggle|"agentSort",value:boolean|number)=>void;saveCredits:(remaining:number,total:number)=>void}) {
  const [connection,setConnection]=useState<Connection>("disconnected"), [busy,setBusy]=useState(false), [message,setMessage]=useState("");
  useEffect(()=>{
    if(!isTauri()) return;
    let disposed=false;
    void read().then(status=>{if(!disposed)setConnection(getConnection(status));})
      .catch(error=>{if(!disposed)setMessage(String(error));});
    return ()=>{disposed=true;};
  },[]);
  async function action(mode:"connect"|"disconnect"|"test"|"clear") {
    setBusy(true);
    try {
      if(mode!=="test") await invoke("codex_configure",{enabled:mode==="connect",clearCache:mode==="clear"});
      if(mode==="clear")change("codexEnabled",false);
      const status=await read();
      const state=getConnection(status);
      setConnection(state);
      const last=status.events.at(-1);
      setMessage(mode==="clear"?"已断开并清除 Afloat Island 事件缓存。":mode==="disconnect"?"已断开连接":state==="ready"&&last
        ?"最近一次收到事件："+new Date(last.time).toLocaleString()
        :state==="pending"?"请在 Codex 审核并信任钩子，发送一条消息，再测试连接。"
        :state==="repair"?"钩子配置与当前程序不一致，请修复连接。":"尚未连接 Codex。");
    } catch(error) {setMessage(String(error));}
    finally {setBusy(false);}
  }
  function toggle(key:AgentToggle,label:string) {
    return <label className="settingsRow">{label}<input className="settingsSwitch" type="checkbox"
      checked={Boolean(settings[key])} onChange={event=>change(key,event.currentTarget.checked)}/></label>;
  }
  return <>
    <p>WorkBuddy 读取本机会话状态及额度，关闭入口可停止轮询和清除内存事件。</p>
    <WorkBuddySettings settings={settings} onEnable={enabled=>change("workbuddyEnabled",enabled)} saveCredits={saveCredits}/>
    <ClaudeSettings enabled={Boolean(settings.claudeEnabled)} onEnable={enabled=>change("claudeEnabled",enabled)}/>
    <section className="settingsGroup">
      <h2>接入 Codex</h2>
      <p>读取本机 Codex 会话标题、最近提示、工具状态及额度。清理只删除小岛生成的事件缓存。</p><button type="button" disabled={busy||!isTauri()} onClick={()=>{if(window.confirm("断开 Codex 钩子并清除小岛事件缓存？"))void action("clear");}}>断开并清除缓存</button>
      <div className="settingsCard">
        <div className="settingsRow connectionSummary"><span>{connectionLabels[connection]}</span><div className="toolActions">
          {connection!=="disconnected"?<>
            <button disabled={busy} onClick={()=>void action("connect")}>修复连接</button>
            <button disabled={busy} onClick={()=>void action("disconnect")}>断开</button>
          </>:<button disabled={busy || !isTauri()} onClick={()=>void action("connect")}>连接 Codex</button>}
          <button disabled={busy || !isTauri()} onClick={()=>void action("test")}>测试连接</button>
        </div></div>
        <p className="settingsRow" role="status">{message || "会话状态保存在本机。连接后请在 Codex 中审核钩子。"}</p>
      </div>
    </section>
    <details className="settingsAdvanced"><summary>AI 来源图标预览</summary><div className="settingsCard">
      {(Object.keys(agentProviders) as (keyof typeof agentProviders)[]).map(provider=><div className="settingsRow" key={provider}>
        <span>{agentProviders[provider].name}{provider!=="codex" && provider!=="claudeCode" && "（仅预览）"}</span><AgentProviderIcon provider={provider}/>
      </div>)}
    </div></details>
    <section className="settingsGroup"><h2>列表排序</h2><div className="settingsCard">
      <label className="settingsRow">排序方式<IslandSelect value={settings.agentSort} onValue={value=>change("agentSort",Number(value))}>
        <option value={0}>最近更新</option><option value={1}>待处理优先</option>
      </IslandSelect></label>
    </div></section>
    <section className="settingsGroup"><h2>小岛显示</h2><div className="settingsCard">
      {toggle("codexEnabled","启用 Codex")}
      {toggle("codexShowTitle","运行时显示 AI 思考中")}
    </div></section>
    <section className="settingsGroup"><h2>提醒</h2><div className="settingsCard">
      {toggle("codexStarted","任务开始时提醒")}
      {toggle("codexWaiting","等待确认")}
      {toggle("codexReminders","本轮结束")}
      {toggle("codexSound","提示音")}
    </div></section>
  </>;
}

function ClaudeSettings({enabled,onEnable}:{enabled:boolean;onEnable:(value:boolean)=>void}) {
  const [connection,setConnection]=useState<Connection>("disconnected");
  const [message,setMessage]=useState("");
  const [diagnostic,setDiagnostic]=useState("");
  const [quota,setQuota]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!isTauri())return;
    let alive=true;
    void read("claude").then(state=>{
      if(alive){setConnection(getConnection(state));setDiagnostic(state.diagnostic??"");}
    }).catch(error=>{if(alive)setMessage(String(error));});
    if(enabled) void invoke<Usage|null>("claude_usage").then(value=>{
      if(alive)setQuota(value?"额度来自 "+value.source:"暂无有效额度。等待 Claude 桌面版或 Claude HUD 更新本地用量。");
    }).catch(()=>{if(alive)setQuota("读取本地额度失败。");});
    return ()=>{alive=false;};
  },[enabled]);
  async function action(mode:"connect"|"disconnect"|"test"|"clear") {
    setBusy(true);
    try {
      if(mode!=="test")await invoke("claude_configure",{enabled:mode==="connect",clearCache:mode==="clear"});
      if(mode==="clear")onEnable(false);
      const state=await read("claude");
      const result=getConnection(state);
      setConnection(result);
      setDiagnostic(state.diagnostic??"");
      setMessage(mode==="clear"?"已断开并清除 Afloat Island 事件缓存。":result==="ready"?"已收到 Claude Code 事件。":result==="pending"
        ?"钩子已配置。请在 Claude Code 查看钩子，然后发送一条消息并测试连接。"
        :result==="repair"?"请修复连接后重试。":"Claude Code 钩子未连接。");
      if(mode==="connect")onEnable(true);
    } catch(error) {setMessage(String(error));}
    finally {setBusy(false);}
  }
  return <section className="settingsGroup">
    <h2>Claude Code</h2>
    <p>读取本机 Claude 会话、钩子事件与用量。清理不影响原始会话。</p><button type="button" disabled={busy||!isTauri()} onClick={()=>{if(window.confirm("断开 Claude 钩子并清除小岛事件缓存？"))void action("clear");}}>断开并清除缓存</button>
    <div className="settingsCard">
      <label className="settingsRow">启用 Claude Code<input className="settingsSwitch" type="checkbox"
        checked={enabled} onChange={event=>onEnable(event.currentTarget.checked)}/></label>
      <div className="settingsRow connectionSummary"><span>{connection==="pending"?"已配置 · 等待首个事件":
        connection==="ready"?"已收到事件":connectionLabels[connection]}</span>
        <div className="toolActions">
          <button type="button" disabled={busy||!isTauri()} onClick={()=>void action("connect")}>{connection==="disconnected"?"连接":"修复连接"}</button>
          <button type="button" disabled={busy||!isTauri()} onClick={()=>void action("test")}>测试连接</button>
          {connection!=="disconnected" && <button type="button" disabled={busy} onClick={()=>void action("disconnect")}>断开</button>}
        </div>
      </div>
      <p className="settingsRow" role="status">{diagnostic || message || "会话与额度在本机读取。钩子用于实时提醒。"}</p>
      {enabled && quota && <p className="settingsRow">{quota}</p>}
    </div>
  </section>;
}
