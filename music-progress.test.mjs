import test from "node:test";
import assert from "node:assert/strict";
import {positionAtPointer,steadyAnchor} from "./src/musicPositionAnchor.ts";
import {playbackPosition} from "./src/musicProgressState.ts";

const state={positionMs:10000,durationMs:200000,updatedAt:1000,playbackStatus:"playing",title:"Song",artist:"Artist",sourceApp:"cloudmusic.exe",activeSessionId:"cloudmusic.exe"};
test("pointer seeks clamp at the track boundaries",()=>{
  assert.equal(positionAtPointer(50,100,400,200000),0);
  assert.equal(positionAtPointer(300,100,400,200000),100000);
  assert.equal(positionAtPointer(600,100,400,200000),200000);
  assert.equal(positionAtPointer(300,100,0,200000),0);
});
test("nearby readings retain the original clock while seeks and track changes reanchor",()=>{
  assert.deepEqual(steadyAnchor(state,{...state,positionMs:11200,updatedAt:2000}),{positionMs:10000,updatedAt:1000});
  assert.deepEqual(steadyAnchor(state,{...state,positionMs:50000,updatedAt:2000}),{positionMs:50000,updatedAt:2000});
  assert.deepEqual(steadyAnchor(state,{...state,title:"New",positionMs:0,updatedAt:2000}),{positionMs:0,updatedAt:2000});
  assert.equal(playbackPosition({...state,playbackStatus:"paused"},5000),10000);
});
