import test from "node:test";
import assert from "node:assert/strict";
import {acceptMediaReading,sliderTarget,keyboardTarget} from "./src/musicPositionAnchor.ts";
import {captureClock,currentMedia} from "./src/musicProgressState.ts";
import {formatTrackTime} from "./src/musicTrackTime.ts";
const media={source:"cloudmusic.exe",title:"Song",artist:"Artist",album:"Album",position:10,duration:200,playing:true,playbackKnown:true,trackId:null,canSeek:true};
test("range and keyboard limits",()=>{
  assert.equal(sliderTarget(-10,200000),0);
  assert.equal(sliderTarget(100000,200000),100000);
  assert.equal(sliderTarget(300000,200000),200000);
  assert.equal(sliderTarget(100,0),0);
  assert.equal(keyboardTarget("ArrowRight",198000,200000),200000);
});
test("jitter, seek, song changes and pause",()=>{
  const first=captureClock(media,1000);
  assert.equal(acceptMediaReading(first,{...media,position:11.2},2000,2000).media.position,11);
  assert.equal(acceptMediaReading(first,{...media,position:50},2000,2000).media.position,50);
  assert.equal(acceptMediaReading(first,{...media,title:"New",position:0},2000,2000).media.position,0);
  assert.equal(currentMedia(captureClock({...media,playing:false},1000),5000,5000).position,10);
});
test("unknown time disables seek and formatting handles long tracks",()=>{
  const clock=acceptMediaReading(null,{...media,position:null},1000,1000);
  assert.equal(clock.media.canSeek,false);
  assert.equal(clock.media.estimated,true);
  assert.equal(formatTrackTime(3661000),"1:01:01");
});
