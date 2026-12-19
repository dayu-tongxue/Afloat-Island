export type CodexEvent = {
  sessionId:string; turnId:string|null; project:string; time:number;
  prompt?:string; toolName?:string; toolUseId?:string; failed?:boolean;
  kind:"PreToolUse"|"UserPromptSubmit"|"Stop"|"Interrupt"|"PermissionRequest"|"PostToolUse";
};
export type CodexSession = CodexEvent & { startedAt?:number; activeTool?:string; activityAt?:number };
export type CodexDisplaySession = Omit<CodexSession,"kind"> & {kind:CodexEvent["kind"]|"Unknown"|"Stale"|"Closed"|"StaleRead"};

export function displayCodexSessions(sessions:CodexSession[], live:CodexSession[]):CodexDisplaySession[] {
  const active=new Set(live.map(session=>session.sessionId));
  return sessions.map(session=>active.has(session.sessionId) || session.kind==="Stop" || session.kind==="Interrupt"
    ? session
    : {...session,kind:"Unknown",prompt:undefined,activeTool:undefined});
}

export const CODEX_ACTIVITY_MS = 15 * 60 * 1000;
export function liveCodexSessions(sessions:CodexSession[], listeningSince:number, now:number) {
  return sessions.filter(session=>{
    const activity=session.activityAt ?? session.time;
    return session.kind!=="Stop" && session.kind!=="Interrupt" &&
      activity>=listeningSince && activity+CODEX_ACTIVITY_MS>now;
  });
}

export function summarize(events:CodexEvent[]) {
  const sessions=new Map<string,CodexSession>();
  const activities=new Map<string,{prompt?:string;waitingTool?:string;waitingId?:string;tools:{id?:string;name:string}[]}>();
  const completions=new Set<string>(), ended=new Set<string>();
  const alerts=new Map<string,CodexEvent>();
  const starts=new Map<string,CodexEvent>();
  for (const event of events) {
    const prior=sessions.get(event.sessionId);
    const active=prior && prior.kind!=="Stop" && prior.kind!=="Interrupt";
    const sameTurn=!event.turnId || !prior?.turnId || event.turnId===prior.turnId;
    const turn=event.turnId ?? prior?.turnId ?? null;
    const key=event.sessionId+":"+(turn ?? (active ? prior.startedAt ?? "unknown" : "unknown"));
    const next={...event,turnId:turn,project:event.project || prior?.project || ""};

    const activity=activities.get(event.sessionId);
    if (event.kind==="PreToolUse") {
      if (active && sameTurn) prior.activityAt=Math.max(prior.activityAt ?? prior.time,event.time);
      if (active && sameTurn && activity && event.toolName && !activity.tools.some(tool=>event.toolUseId && tool.id===event.toolUseId))
        activity.tools.push({id:event.toolUseId,name:event.toolName});
      continue;
    }
    if (event.kind==="UserPromptSubmit") {
      if ((!event.turnId || !ended.has(key)) && !(active && event.turnId && event.turnId===prior.turnId)) {
        const startKey=event.sessionId+":"+(event.turnId ?? event.time)+":start";
        if (starts.has(startKey)) continue;
        starts.set(startKey,event);
        activities.set(event.sessionId,{prompt:event.prompt,tools:[]});
        sessions.set(event.sessionId,{...next,turnId:event.turnId,startedAt:event.time});
      }
    } else if (event.kind==="PermissionRequest") {
      if (ended.has(key) || (prior && !sameTurn) || prior?.kind==="PermissionRequest") continue;
      sessions.set(event.sessionId,{...next,startedAt:active ? prior.startedAt : undefined});
      const waitingActivity=activity ?? {tools:[]};
      waitingActivity.waitingTool=event.toolName;
      waitingActivity.waitingId=event.toolUseId;
      activities.set(event.sessionId,waitingActivity);
      alerts.set(key+":waiting:"+event.time,event);
    } else if (event.kind==="PostToolUse") {
      const endsWait=(!activity?.waitingId || !event.toolUseId || activity.waitingId===event.toolUseId) && (!activity?.waitingTool || !event.toolName || activity.waitingTool===event.toolName);
      if (active && sameTurn && activity) {
        const index=activity.tools.findIndex(tool=>event.toolUseId && tool.id
          ?tool.id===event.toolUseId:tool.name===event.toolName);
        if(index>=0)activity.tools.splice(index,1);
        if(endsWait){activity.waitingTool=undefined;activity.waitingId=undefined;}
      }
      if (active && sameTurn) prior.activityAt=Math.max(prior.activityAt ?? prior.time,event.time);
      if (((prior?.kind==="PermissionRequest" && endsWait) || (prior?.kind==="Stop" && !event.toolName && !event.toolUseId)) && sameTurn) {
        ended.delete(event.sessionId+":"+(turn ?? prior.startedAt ?? "unknown"));
        sessions.set(event.sessionId,{...next,startedAt:prior.startedAt});
      }
    } else {
      if (ended.has(key) || (!event.turnId && prior && !active)) continue;
      ended.add(key);
      if (sameTurn || !active) {
        sessions.set(event.sessionId,{...next,startedAt:sameTurn && active ? prior.startedAt : undefined});
      }
      if (event.kind==="Stop") {
        completions.add(key);
        alerts.set(key+":done:"+event.time,event);
      }
    }
  }
  return {sessions:[...sessions.values()].map(session=>{
    const activity=activities.get(session.sessionId);
    if(session.kind==="Stop" || session.kind==="Interrupt")return session;
    return {...session,prompt:activity?.prompt,activeTool:activity?.waitingTool ?? activity?.tools.at(-1)?.name};
  }).sort((a,b)=>b.time-a.time),completions,alerts,starts};
}

export function orderCodexSessions<T extends CodexDisplaySession>(sessions: T[], mode:number) {
  const rank=(s:T)=>s.kind==="PermissionRequest"?0:s.kind==="UserPromptSubmit"||s.kind==="PostToolUse"?1:2;
  return [...sessions].sort((a,b)=>(mode===1?rank(a)-rank(b):0)||b.time-a.time);
}
