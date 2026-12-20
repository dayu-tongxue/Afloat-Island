import test from "node:test";
import assert from "node:assert/strict";
import {attentionState} from "./src/wechatRules.ts";
test("window attention coalesces fresh flashes and acknowledges activation",()=>{
  const start={flash:0,activation:0,lastRecord:0};
  const first=attentionState(start,{flash:9800},10000);
  assert.equal(first.record,true);
  assert.equal(attentionState(first.state,{flash:9900},10000).record,false);
  assert.equal(attentionState(first.state,{flash:9800},10000).record,false);
  const opened=attentionState(first.state,{flash:9990,activated:9995,foreground:true},10000);
  assert.equal(opened.acknowledged,true);
  assert.equal(opened.record,false);
  assert.equal(attentionState(start,{flash:100},10000).record,false);
});
