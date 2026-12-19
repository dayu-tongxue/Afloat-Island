import type {CodexEvent} from "./codexEvents";
import {noticeIsFresh} from "./codexNotices.ts";
import type {WorkBuddyRow,WorkBuddySnapshot} from "./WorkBuddy";

export function trackWorkBuddy(listeningSince:number) {
  const observed=new Map<string,WorkBuddyRow>();
  const sent=new Map<string,number>();
  let initialized=false;
  return (snapshot:WorkBuddySnapshot,now:number):CodexEvent[]=>{
    if(snapshot.status==="missing" || snapshot.status==="unreadable")return [];
    const events:CodexEvent[]=[];
    for(const [key,time] of sent)if(now-time>2*60*60*1000)sent.delete(key);
    for(const row of snapshot.sessions) {
      if(!row.fresh)continue;
      const previous=observed.get(row.sessionId);
      if(!row.round || !row.record ||
        (row.phase!=="running" && row.phase!=="completed"))continue;
      observed.set(row.sessionId,row);
      if(!initialized || row.time<listeningSince ||
        (previous?.round===row.round && previous?.record===row.record))continue;
      const kind=row.phase==="running" && previous?.round!==row.round ? "UserPromptSubmit"
        : row.phase==="completed" && (previous?.round!==row.round || previous?.phase==="running") ? "Stop" : undefined;
      if(!kind)continue;
      const key=JSON.stringify([row.sessionId,row.round,kind]);
      if(sent.has(key))continue;
      sent.set(key,now);
      const event:CodexEvent={sessionId:row.sessionId,turnId:row.round,project:row.project,time:row.time,kind};
      if(noticeIsFresh(event,now))events.push(event);
    }
    if(snapshot.status!=="partial"){
      const visible=new Set(snapshot.sessions.map(row=>row.sessionId));
      for(const id of observed.keys())if(!visible.has(id))observed.delete(id);
    }
    initialized=true;
    return events;
  };
}

