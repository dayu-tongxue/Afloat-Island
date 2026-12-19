import test from "node:test";
import assert from "node:assert/strict";
import {qqNoticeBaseline} from "./src/wechatRules.ts";

test("QQ channel recovery delivers its first notification and suppresses replays",()=>{
  const update=qqNoticeBaseline();
  assert.deepEqual(update("channel-not-ready",[]),[]);
  assert.deepEqual(update("unavailable",[]),[]);
  assert.deepEqual(update("connected",[{id:"7:100"}]),[{id:"7:100"}]);
  assert.deepEqual(update("connected",[{id:"7:100"},{id:"7:100"}]),[]);
  assert.deepEqual(update("connected",[{id:"7:101"}]),[{id:"7:101"}]);
});

test("QQ reauthorization establishes a silent baseline",()=>{
  const update=qqNoticeBaseline();
  assert.deepEqual(update("connected",[{id:"1:100"}]),[]);
  assert.deepEqual(update("denied",[]),[]);
  assert.deepEqual(update("connected",[{id:"2:101"}]),[]);
  assert.deepEqual(update("connected",[{id:"3:102"}]),[{id:"3:102"}]);
});
