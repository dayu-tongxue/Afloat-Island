import assert from "node:assert/strict";
import test from "node:test";
import {adjacentDay,finish,markdown,parseTasks,readTimer,restore,rollDay} from "./src/taskData.ts";

const day="2026-11-20", next="2026-11-21";
const work={id:"a",title:"剪辑素材",done:false,duration:123000};
const done={id:"b",title:"整理文件",done:true};
test("upgrade retains task order, duration and a paused stopwatch",()=>{
  const timer={taskId:"a",elapsed:30000,since:null};
  const state=restore({tasks:[work,done],timer,last:1000},day);
  assert.deepEqual(state.tasks,[{...work,date:day},{...done,date:day}]);
  assert.equal(state.timer,timer);
  assert.equal(state.last,1000);
  assert.equal(restore(state,next),state);
});
test("rollover archives a day, retains notes and carries tasks by ID exactly once",()=>{
  const timer={taskId:"a",elapsed:31000,since:0};
  const state={...restore({tasks:[work,done],timer},day),notes:{[day]:"记录"},carry:true};
  const rolled=rollDay(state,"2026-11-24");
  assert.deepEqual(Object.keys(rolled.history),[day]);
  assert.equal(rolled.history[day].note,"记录");
  assert.deepEqual(rolled.history[day].tasks,state.tasks);
  assert.deepEqual(rolled.tasks,[{...done,date:day},{...work,date:"2026-11-24"}]);
  assert.equal(rolled.timer,timer);
  assert.equal(rollDay(rolled,rolled.day),rolled);
  assert.equal(rollDay({...state,carry:false},next).tasks[0].date,day);
});
test("planned tasks retain their original identity and dates on day change",()=>{
  const base=restore(null,day);
  const planned={...work,date:next};
  const state=rollDay({...base,tasks:[planned]},next);
  assert.equal(state.tasks[0],planned);
  assert.equal(state.day,next);
  assert.equal(adjacentDay("2026-12-31",1),"2027-01-01");
});
test("countdown handles pause, expiry and settlement across dates",()=>{
  const timer={taskId:"a",elapsed:20000,since:null,limit:60000};
  const state=rollDay(restore({tasks:[work],timer},day),next);
  assert.equal(readTimer(timer,500000),40000);
  const running={...timer,since:500000};
  assert.equal(readTimer(running,540000),0);
  const settled=finish({...state,timer:running},750000);
  assert.equal(settled.timer,null);
  assert.equal(settled.tasks[0].duration,60000);
  assert.equal(settled.history[day].tasks[0].duration,60000);
  assert.equal(finish(settled,750001),settled);
});
test("batch parser and export preserve order and completed state",()=>{
  assert.deepEqual(parseTasks(" 甲\r\n- [x] 乙\n\n- [ ] 丙\r- [X] 丁\n- [ ]"),[
    {title:"甲",done:false},{title:"乙",done:true},{title:"丙",done:false},{title:"丁",done:true},
  ]);
  const output=markdown(day,{tasks:[{...work,date:day},{...done,date:day}],note:"第一行\n第二行"});
  assert.match(output,/- \[ \] 剪辑素材（用时 02:03）\n- \[x\] 整理文件/);
  assert.match(output,/## 每日笔记\n\n第一行\n第二行/);
});
