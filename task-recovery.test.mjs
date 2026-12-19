import test from "node:test";
import assert from "node:assert/strict";
import {loadTaskData,parseTaskBackup,TASK_DATA_KEY} from "./src/taskPreferences.ts";

test("failed reads retain exact text and valid legacy data can be restored",()=>{
  let raw="{broken",writes=0;
  const previous=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem(key){assert.equal(key,TASK_DATA_KEY);return raw;},
    setItem(){writes++;},
  }});
  try{
    assert.equal(loadTaskData().fault.raw,"{broken");
    raw=JSON.stringify({version:2,tasks:null});
    assert.equal(loadTaskData().fault.raw,raw);
    raw=null;
    assert.equal(loadTaskData().missing,true);
    raw=JSON.stringify({tasks:[{id:"old",title:"可恢复",done:false}]});
    assert.equal(loadTaskData().data.tasks[0].id,"old");
    assert.equal(loadTaskData().fault,null);
    assert.equal(writes,0);
    assert.throws(()=>parseTaskBackup('{"version":3,"tasks":[]}'));
  }finally{
    if(previous)Object.defineProperty(globalThis,"localStorage",previous);
    else delete globalThis.localStorage;
  }
});
