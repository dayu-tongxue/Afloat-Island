import test from "node:test";
import assert from "node:assert/strict";
import {trackWorkBuddy} from "./src/workbuddyTracking.ts";

const row=(sessionId,phase,time,round="one",record=String(time),fresh=true)=>({
  sessionId,phase,time,round,record,fresh,project:"sample",title:"sample",
});
const scan=(status,...sessions)=>({status,sessions});

test("a partial scan isolates unreadable sessions and completion is emitted once after recovery",()=>{
  const track=trackWorkBuddy(1000);
  assert.deepEqual(track(scan("ready",row("a","running",1000),row("b","running",1000)),1001),[]);
  const missing=row("a","running",1000,"one","1000",false);
  assert.deepEqual(track(scan("partial",missing,row("b","completed",2000)),2001).map(e=>e.sessionId),["b"]);
  assert.deepEqual(track(scan("unreadable",missing),2100),[]);
  assert.deepEqual(track(scan("ready",row("a","completed",2200),row("b","completed",2000)),2201).map(e=>e.sessionId),["a"]);
  assert.deepEqual(track(scan("ready",row("a","running",2300),row("b","completed",2000)),2301),[]);
  assert.deepEqual(track(scan("ready",row("a","completed",2400),row("b","completed",2000)),2401),[]);
});

test("recovery respects event timestamps and first scan establishes a silent baseline",()=>{
  const track=trackWorkBuddy(1000);
  assert.deepEqual(track(scan("missing"),1001),[]);
  assert.deepEqual(track(scan("ready",row("a","completed",1500)),1501),[]);
  assert.deepEqual(track(scan("ready",row("a","unknown",2000,null,null)),2001),[]);
  assert.deepEqual(track(scan("ready",row("a","completed",2500,"two")),63000),[]);
  const result=track(scan("ready",row("b","completed",64000)),64001);
  assert.equal(result[0].kind,"Stop");
  assert.equal(result[0].time,64000);
});
