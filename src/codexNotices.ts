import type { CodexEvent, summarize } from "./codexEvents";
import type { Settings } from "./settings";

export type Notice = {key:string;event:CodexEvent;arrived:number;round:string};
export function noticeIsFresh(event:CodexEvent, now:number) {
  const age=now-event.time;
  return age>=0 && age<(event.kind==="UserPromptSubmit"?15000:60000);
}
export function freshNotices(state:ReturnType<typeof summarize>, seen:Set<string>|null, listeningSince:number, now=Date.now()):Notice[] {
  return [...state.starts,...state.alerts]
    .filter(([key,event])=>(seen ? !seen.has(key) : event.time>=listeningSince) &&
      (event.kind==="UserPromptSubmit" || state.sessions.some(session=>
        session.sessionId===event.sessionId && session.kind===event.kind && session.time===event.time)))
    .sort((a,b)=>a[1].time-b[1].time)
    .map(([key,event])=>({key,event,arrived:now,round:event.sessionId+":"+(event.turnId ??
      state.sessions.find(session=>session.sessionId===event.sessionId)?.startedAt ?? event.time)}));
}
export function noticeEnabled(settings:Settings, event:CodexEvent) {
  return Boolean(event.kind==="UserPromptSubmit" ? settings.codexStarted :
    event.kind==="PermissionRequest" ? settings.codexWaiting : settings.codexReminders);
}
export function noticeLength(front:Notice, queued:Notice[]) {
  return front.event.kind==="UserPromptSubmit" ? 2200 : 6500;
}
export type WaitingAlert = {key:string;time:number};
export function validNotice(notice:Notice, sessions:ReturnType<typeof summarize>["sessions"]) {
  const current=sessions.find(session=>session.sessionId===notice.event.sessionId);
  if(!current) return false;
  if(notice.event.turnId && current.turnId && notice.event.turnId!==current.turnId) return false;
  if(notice.event.kind==="UserPromptSubmit") return current.startedAt===notice.event.time;
  return current.kind===notice.event.kind && current.time===notice.event.time;
}
export function readyNotice(notice:Notice, waits:Map<string,WaitingAlert>, now:number, completions:Map<string,string>=new Map()) {
  if(notice.event.kind==="Stop") {
    const prior=completions.get(notice.round);
    if(prior && prior!==notice.key) return false;
  }
  if(notice.event.kind==="PermissionRequest") {
    const prior=waits.get(notice.event.sessionId);
    if(prior && prior.key!==notice.key && now-prior.time<120000) return false;
  }
  const delay=notice.event.kind==="Stop" ? 6000 : notice.event.kind==="PermissionRequest" ? 3000 : 0;
  return now-notice.event.time>=delay;
}
