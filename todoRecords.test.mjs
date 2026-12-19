import {test} from "node:test";
import assert from "node:assert/strict";
import {completedRecordGroups} from "./src/taskData.ts";
test("completed records prefer live state and deduplicate only within the same date",()=>{
 const old={id:"shared",date:"2026-11-23",done:true,title:"旧记录"};
 const today={...old,date:"2026-11-24",title:"更新标题",duration:60000};
 const future={...today,id:"future",date:"2026-11-25"};
 const groups=completedRecordGroups([today,{...old,id:"reopened",done:false},future],{
  "2026-11-23":{tasks:[old,{...old,id:"reopened"}],note:""},
  "2026-11-24":{tasks:[{...today,title:"快照"}],note:""}
 });
 assert.deepEqual(groups,[["2026-11-25",[future]],["2026-11-24",[today]],["2026-11-23",[old]]]);
});
