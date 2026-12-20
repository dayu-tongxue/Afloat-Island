import test from "node:test";
import assert from "node:assert/strict";
import {createMusicWake,musicOverThinking} from "./src/musicWake.ts";

test("music can wake over thinking but respects higher priority sources",()=>{
  assert.equal(musicOverThinking(["ai","music","todo"],false,true),true);
  assert.equal(musicOverThinking(["ai","music"],true,true),false);
  assert.equal(musicOverThinking(["ai","messages","music"],false,true),false);
  assert.equal(musicOverThinking(["timer","ai","music"],false,true),false);
  assert.equal(musicOverThinking(["ai","music"],false,false),false);
});
test("start survives temporary block, expires after five seconds and does not repeat",()=>{
  const wake=createMusicWake();
  assert.equal(wake.update(true,100,false),true);
  assert.equal(wake.update(true,5099,false),true);
  assert.equal(wake.update(true,5100,false),false);
  assert.equal(wake.update(true,5101,false),false);
  wake.update(false,5200,false);
  assert.equal(wake.update(true,5300,false),true);
  wake.cancel();
  assert.equal(wake.update(true,5400,false),false);
});
test("manual close, pause, preview, fullscreen and transient read errors",()=>{
  const wake=createMusicWake();
  wake.update(true,0,true);
  assert.equal(wake.update(true,100,false),false);
  wake.update(false,200,false);
  wake.update(true,300,false);
  assert.equal(wake.update(undefined,400,false),false);
  assert.equal(wake.update(true,500,false),true);
  wake.update(false,600,false);
  assert.equal(wake.update(false,700,false),false);
  wake.update(true,800,false);
  wake.cancel();
  assert.equal(wake.update(true,900,false),false);
});
