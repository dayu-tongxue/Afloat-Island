import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playbackPaths,timerPaths} from './src/playbackGeometry.ts';
import {sanitize} from './src/settings.ts';
test('roundness migrates, survives serialization, clamps and resets',()=>{
 assert.equal(sanitize({}).musicControlRoundness,169);
 assert.equal(sanitize(JSON.parse(JSON.stringify({...sanitize(null),musicControlRoundness:75}))).musicControlRoundness,75);
 assert.equal(sanitize({musicControlRoundness:-1}).musicControlRoundness,0);
 assert.equal(sanitize({musicControlRoundness:101}).musicControlRoundness,101);
 assert.equal(sanitize(null).musicControlRoundness,169);
});
test('all glyphs stay finite across range and skip shapes mirror the same path',()=>{
 for(const value of [0,25,50,75,100]){
  for(const kind of ['play','pause','previous','next']){
   for(const path of playbackPaths(kind,value)){
    assert.ok(!/NaN|Infinity/.test(path));
    const n=path.match(/-?\d+(?:\.\d+)?/g).map(Number);
    assert.ok(n.every(x=>x>=0&&x<=28));
   }
  }
  assert.deepEqual(playbackPaths('previous',value),playbackPaths('next',value));
 }
 assert.notDeepEqual(playbackPaths('play',0),playbackPaths('play',100));
 assert.deepEqual(playbackPaths('pause',NaN),playbackPaths('pause',50));
});

test('timer and music save independent decimal and above-slider values',()=>{
 const settings=sanitize(JSON.parse(JSON.stringify({timerControlRoundness:250.5,musicControlRoundness:123.25})));
 assert.equal(settings.timerControlRoundness,250.5);
 assert.equal(settings.musicControlRoundness,123.25);
 assert.equal(sanitize(null).timerControlRoundness,169);
 assert.notDeepEqual(playbackPaths('play',100),playbackPaths('play',250));
 for(const kind of ['play','pause','stop']){
  assert.notDeepEqual(timerPaths(kind,0),timerPaths(kind,50));
  for(const value of [0,50,100,250.5,Number.MAX_VALUE])assert.ok(timerPaths(kind,value).every(path=>!/NaN|Infinity/.test(path)));
 }
});
