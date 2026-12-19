import assert from "node:assert/strict";
import test from "node:test";
import {CODEX_ACTIVITY_MS,displayCodexSessions,liveCodexSessions,orderCodexSessions,summarize} from "./src/codexEvents.ts";

test("stale waits lose their tool details and priority while terminal history is retained",()=>{
  const events=[
    {sessionId:"wait",kind:"PermissionRequest",time:100,turnId:"one",project:"",toolName:"exec"},
    {sessionId:"done",kind:"Stop",time:200,turnId:"two",project:""},
  ];
  const {sessions}=summarize(events);
  const live=liveCodexSessions(sessions,0,200);
  assert.equal(orderCodexSessions(displayCodexSessions(sessions,live),1)[0].sessionId,"wait");
  for(const inactive of [[],liveCodexSessions(sessions,0,100+CODEX_ACTIVITY_MS)]){
    const displayed=orderCodexSessions(displayCodexSessions(sessions,inactive),1);
    assert.deepEqual(displayed.map(row=>row.kind),["Stop","Unknown"]);
    assert.equal(displayed[1].activeTool,undefined);
    assert.equal(displayed[1].time,100);
  }
});

test("historical rounds stay silent and live rounds expire independently",()=>{
  const event=(kind,time,sessionId="a",turnId="round")=>({kind,time,sessionId,turnId,project:""});
  const events=[event("UserPromptSubmit",100),event("UserPromptSubmit",200,"b")];
  const live=(now)=>liveCodexSessions(summarize(events).sessions,150,now).map(session=>session.sessionId);
  assert.deepEqual(live(200),["b"]);
  events.push(event("PreToolUse",300),event("PostToolUse",400));
  assert.deepEqual(live(400),["b","a"]);
  assert.deepEqual(live(200+CODEX_ACTIVITY_MS),["a"]);
  assert.deepEqual(live(400+CODEX_ACTIVITY_MS),[]);
  events.push(event("PreToolUse",500+CODEX_ACTIVITY_MS),event("Interrupt",501+CODEX_ACTIVITY_MS));
  assert.deepEqual(live(501+CODEX_ACTIVITY_MS),[]);
  events.push(event("UserPromptSubmit",502+CODEX_ACTIVITY_MS,"a","next"));
  events.push(event("Stop",503+CODEX_ACTIVITY_MS,"a","next"));
  assert.deepEqual(live(503+CODEX_ACTIVITY_MS),[]);
});
test("tracks parallel tools and clears activity after completion or interruption",()=>{
  const event=(kind,time,extra={})=>({kind,time,sessionId:"a",turnId:"round",project:"",...extra});
  const events=[event("UserPromptSubmit",1,{prompt:"检查文件"}),event("PreToolUse",2,{toolName:"first",toolUseId:"1"}),event("PreToolUse",3,{toolName:"second",toolUseId:"2"})];
  const read=()=>summarize(events).sessions[0];
  assert.equal(read().activeTool,"second");
  events.push(event("PermissionRequest",4,{toolName:"second",toolUseId:"2"}),event("PostToolUse",5,{toolName:"first",toolUseId:"1"}));
  assert.equal(read().kind,"PermissionRequest");
  events.push(event("PostToolUse",6,{toolName:"second",toolUseId:"2"}));
  assert.equal(read().activeTool,undefined);
  assert.equal(read().prompt,"检查文件");
  events.push(event("Stop",7),event("PostToolUse",8,{toolName:"second",toolUseId:"2"}));
  assert.equal(read().kind,"Stop");
  assert.equal(read().prompt,undefined);
  events.push(event("UserPromptSubmit",9,{turnId:"new",prompt:"新请求"}),event("PreToolUse",10,{toolName:"stale"}));
  assert.equal(read().activeTool,undefined);
  events.push(event("Interrupt",11,{turnId:"new"}));
  assert.equal(read().prompt,undefined);
});
