import test from "node:test";
import assert from "node:assert/strict";
import {qqNoticeBaseline,parseMessageOptions,noticeRecord} from "./src/wechatRules.ts";

test("legacy preview preferences cannot reenable message content",()=>{
  assert.deepEqual(parseMessageOptions(JSON.stringify({wechat:true,qq:false,systemWechatPreview:true,qqPreview:true})),{wechat:true,qq:false});
  assert.deepEqual(parseMessageOptions(null),{wechat:false,qq:false});
  assert.deepEqual(parseMessageOptions("null"),{wechat:false,qq:false});
});

test("records keep only notification identity and time even with an older payload",()=>{
  assert.deepEqual(noticeRecord({id:"7:100",time:123,title:"contact",body:"private",unread:3},999),{id:"7:100",time:123});
  assert.deepEqual(noticeRecord({id:"7:101",time:0},999),{id:"7:101",time:999});
});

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
