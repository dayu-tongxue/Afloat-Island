import test from "node:test";
import assert from "node:assert/strict";
import {countPendingPlan,idleCapsule} from "./src/idleCapsule.ts";

test("idle capsule shows battery on AC or battery power, and nothing if unavailable",()=>{
  for (const onBattery of [true,false]){
    for(const percent of [0,9,78,100]){
      assert.deepEqual(idleCapsule({percent,onBattery}),{kind:"battery",detail:percent+"%"});
    }
  }
  assert.deepEqual(idleCapsule(null),{kind:"battery",detail:null});
  assert.equal(idleCapsule({percent:255,onBattery:true}).detail,null);
});


test("today's unfinished tasks take precedence; completion restores battery",()=>{
  const battery={percent:35,onBattery:true};
  assert.deepEqual(idleCapsule(battery,3),{kind:"todo",detail:"3 项待办"});
  assert.deepEqual(idleCapsule(null,1),{kind:"todo",detail:"1 项待办"});
  assert.deepEqual(idleCapsule(battery,0),{kind:"battery",detail:"35%"});
});


test("tomorrow alone and mixed future plans take priority until completed",()=>{
  const today="2026-11-25";
  const tomorrow={date:"2026-11-26",done:false};
  const battery={percent:65,onBattery:false};
  assert.equal(idleCapsule(battery,countPendingPlan([tomorrow],today)).detail,"1 项待办");
  const rows=[tomorrow,{date:today,done:false},{date:"2026-11-30",done:false},{date:"2026-11-24",done:false},{date:today,done:true}];
  assert.equal(idleCapsule(battery,countPendingPlan(rows,today)).detail,"3 项待办");
  assert.equal(idleCapsule(battery,countPendingPlan(rows.map(task=>({...task,done:true})),today)).detail,"65%");
});
