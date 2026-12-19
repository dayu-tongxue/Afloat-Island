import test from "node:test";
import assert from "node:assert/strict";
import {wechatRules} from "./src/wechatRules.ts";
const row={id:"a",title:"示例",body:"你好",unread:0,selected:true};
const run=(before,after,signal={},previousFlash=0,activation=0,pending=0)=>wechatRules(before,after,signal,previousFlash,activation,pending,10000);
test("WeChat only records unread or eligible attention changes",()=>{
  const fresh={...row,body:"新消息",unread:1};
  assert.equal(run(null,[fresh]).items.length,0);
  assert.equal(run([row],[fresh]).items.length,1);
  assert.equal(run([row],[{...fresh,muted:true,mentioned:true}],{flash:9900}).pending,0);
  assert.equal(run([row],[{...fresh,muted:true,mentioned:true,mentions_me:true}],{flash:9900}).items.length,1);
  const selected={...fresh,unread:0};
  assert.equal(run([row],[selected]).items.length,0);
  assert.equal(run([row],[selected],{flash:9900}).items.length,1);
  assert.equal(run([row],[selected],{flash:9900,activated:8500},0,8500).items.length,0);
});
test("generic flashes coalesce and foreground acknowledges without generating records",()=>{
  const first=run(null,[],{flash:9800});
  assert.equal(first.pending,10000);
  assert.equal(run(null,[],{flash:9900},9800,0,9500).pending,9500);
  assert.equal(run(null,[],{flash:9900,foreground:true},9800,0,9500).pending,0);
});
