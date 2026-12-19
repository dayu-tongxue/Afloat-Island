import test from "node:test";
import assert from "node:assert/strict";
import {sanitize} from "./src/settings.ts";
import {summarize} from "./src/codexEvents.ts";
import {freshNotices,noticeIsFresh,noticeLength,noticeEnabled,validNotice,readyNotice} from "./src/codexNotices.ts";

const event=(sessionId,turnId,kind,time)=>({sessionId,turnId,kind,time,project:sessionId});
const start=event("a","one","UserPromptSubmit",1200);
test("recovery preserves history but only queues unseen events within their actual deadline",()=>{
  const now=100000;
  const old=event("old","one","Stop",now-60000);
  const recent=event("recent","two","Stop",now-59999);
  const expiredStart=event("start","three","UserPromptSubmit",now-15000);
  const state=summarize([old,recent,expiredStart]);
  const incoming=freshNotices(state,new Set(),0,now);
  assert.equal(state.sessions.length,3);
  assert.deepEqual(incoming.filter(item=>noticeIsFresh(item.event,item.arrived)).map(item=>item.event),[recent]);
  assert.equal(noticeIsFresh(recent,now+1),false);
  assert.deepEqual(freshNotices(state,new Set(incoming.map(item=>item.key)),0,now),[]);
});
test("a fast turn yields start followed by completion, with a minimum start display",()=>{
  const stop=event("a","one","Stop",1210);
  const batch=freshNotices(summarize([start,stop]),new Set(),1000,1500);
  assert.deepEqual(batch.map(item=>item.event),[start,stop]);
  assert.equal(noticeLength(batch[0],batch.slice(1)),2200);
  assert.equal(noticeLength(batch[0],[]),2200);
  assert.equal(noticeLength(batch[1],[]),6500);
});
test("completion settles for six seconds and is canceled by a new turn",()=>{
  const stop=event("a","one","Stop",2000);
  const state=summarize([start,stop]);
  const notice=freshNotices(state,new Set(),1000,2500).find(item=>item.event.kind==="Stop");
  assert.equal(validNotice(notice,state.sessions),true);
  assert.equal(readyNotice(notice,new Map(),7999),false);
  assert.equal(readyNotice(notice,new Map(),8000),true);
  assert.equal(validNotice(notice,summarize([start,stop,event("a","two","UserPromptSubmit",3000)]).sessions),false);
});
test("automatic approval cancels a pending wait and repeated waits stay quiet",()=>{
  const wait=event("a","one","PermissionRequest",2000);
  const state=summarize([start,wait]);
  const notice=freshNotices(state,new Set(),1000,2500).find(item=>item.event.kind==="PermissionRequest");
  assert.equal(readyNotice(notice,new Map(),4999),false);
  assert.equal(readyNotice(notice,new Map(),5000),true);
  assert.equal(validNotice(notice,summarize([start,wait,event("a","one","PostToolUse",2600)]).sessions),false);
  const repeated={...notice,key:"next-wait",arrived:6000};
  const announced=new Map([["a",{key:notice.key,time:5500}]]);
  assert.equal(readyNotice(notice,announced,7000),true);
  assert.equal(readyNotice(repeated,announced,10000),false);
  assert.equal(readyNotice(repeated,announced,125500),true);
  assert.equal(readyNotice({...repeated,event:{...wait,sessionId:"b"}},announced,10000),true);
});
test("late completion and approval notices are ready immediately until the event expires",()=>{
  const time=100000;
  const arrived=time+55000;
  for(const kind of ["Stop","PermissionRequest"]){
    const state=summarize([event("a","one",kind,time)]);
    const [notice]=freshNotices(state,new Set(),0,arrived);
    const displayable=now=>noticeIsFresh(notice.event,now) && readyNotice(notice,new Map(),now);
    assert.equal(displayable(arrived),true);
    assert.equal(displayable(time+59999),true);
    assert.equal(displayable(time+60000),false);
  }
});
test("a continued tool run cancels a tentative finish and settles its final result only once",()=>{
  const first=event("a","one","Stop",2000);
  const initial=summarize([start,first]);
  const notice=freshNotices(initial,new Set(),1000,2500).find(item=>item.event.kind==="Stop");
  const resumed=[start,first,event("a","one","PostToolUse",4000)];
  assert.equal(validNotice(notice,summarize(resumed).sessions),false);
  const final=summarize([...resumed,event("a","one","Stop",5000)]);
  const finalNotice=freshNotices(final,new Set(initial.alerts.keys()),1000,5500).find(item=>item.event.kind==="Stop");
  assert.ok(finalNotice);
  assert.equal(readyNotice(finalNotice,new Map(),11500),true);
  const announced=new Map([[notice.round,notice.key]]);
  assert.equal(readyNotice(finalNotice,new Map(),11500,announced),false);
  assert.equal(readyNotice(notice,new Map(),11500,announced),true);
});
test("legacy auto-open is removed on migration",()=>{
  const settings=sanitize({codexAutoOpen:1,codexStarted:1,codexWaiting:1});
  assert.equal("codexAutoOpen" in settings,false);
  assert.equal(settings.codexStarted,1);
  assert.equal(settings.codexWaiting,1);
});
test("restart skips old notices and parallel rounds have separate starts",()=>{
  const existing=event("b","two","UserPromptSubmit",1100);
  const future=event("b","three","UserPromptSubmit",2300);
  const state=summarize([existing,start,{...start,time:1400},future]);
  assert.equal(state.starts.size,3);
  assert.deepEqual(freshNotices(state,null,2000).map(item=>item.event),[future]);
  assert.deepEqual(freshNotices(state,new Set(state.starts.keys()),2000),[]);
});
test("start, waiting and completion switches can be controlled independently",()=>{
  const settings=sanitize({codexStarted:0,codexWaiting:1,codexReminders:0});
  assert.equal(noticeEnabled(settings,start),false);
  assert.equal(noticeEnabled(settings,event("a","one","PermissionRequest",1300)),true);
  assert.equal(noticeEnabled(settings,event("a","one","Stop",1400)),false);
  assert.equal(sanitize(null).codexStarted,1);
});
