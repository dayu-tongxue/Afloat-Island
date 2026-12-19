import { moveNavigation, orderNavigation, pluginNavigationId } from "./src/navigationOrder.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { sanitize, visiblePages } from "./src/settings.ts";
import { orderCodexSessions } from "./src/codexEvents.ts";
import { categoryPaging } from "./src/categoryPaging.ts";

test("category groups reserve fixed arrows and fit the widest selected capsule",()=>{
  assert.deepEqual(categoryPaging(438,12,120),{limit:12,selectedBudget:108});
  assert.deepEqual(categoryPaging(437,12,120),{limit:9,selectedBudget:108});
  assert.deepEqual(categoryPaging(400,12,120),{limit:8,selectedBudget:108});
  assert.deepEqual(categoryPaging(150,12,120),{limit:1,selectedBudget:90});
  assert.deepEqual(categoryPaging(85,12,120),{limit:1,selectedBudget:25});
  assert.deepEqual(categoryPaging(40,1,120),{limit:1,selectedBudget:40});
});

test("old settings show all modules, hidden modules survive serialization in original order",()=>{
  const old=sanitize({overallOffsetY:10});
  assert.equal(visiblePages(old).length,7);
  const saved=sanitize(JSON.parse(JSON.stringify({...old,navigationMask:0b1010100})));
  assert.deepEqual(visiblePages(saved).map(([id])=>id),["timer","agent","clipboard"]);
  assert.equal(saved.overallOffsetY,10);
  assert.ok(visiblePages(sanitize({navigationMask:16,codexEnabled:0})).length>0);
});

test("pending approvals and running sessions sort ahead of completed sessions without altering source order",()=>{
  const sessions=[
    {sessionId:"a",time:90,kind:"Stop"},
    {sessionId:"b",time:70,kind:"PostToolUse"},
    {sessionId:"c",time:20,kind:"PermissionRequest"},
    {sessionId:"d",time:80,kind:"UserPromptSubmit"},
  ];
  assert.deepEqual(orderCodexSessions(sessions,0).map(x=>x.sessionId),["a","d","b","c"]);
  assert.deepEqual(orderCodexSessions(sessions,1).map(x=>x.sessionId),["c","d","b","a"]);
  assert.deepEqual(sessions.map(x=>x.sessionId),["a","b","c","d"]);
});

test("saved navigation order mixes built-ins and plugins and repairs stale IDs",()=>{
  const ids=["todo","music","messages","plugin:notes","plugin:pomo"];
  const entries=ids.map(id=>({id}));
  const initial=["music","messages","removed","todo","plugin:notes","music"];
  const settings=sanitize(JSON.parse(JSON.stringify({navigationOrder:initial,hiddenPluginNavigation:["messages"]})));
  assert.deepEqual(orderNavigation(entries,settings.navigationOrder).map(({id})=>id),
    ["music","messages","todo","plugin:notes","plugin:pomo"]);
  assert.deepEqual(visiblePages(settings).slice(0,2).map(([id])=>id),["music","todo"]);
  assert.deepEqual(settings.hiddenPluginNavigation,["messages"]);
  const moved=moveNavigation(ids,"plugin:pomo","music",false);
  assert.deepEqual(moved,["todo","plugin:pomo","music","messages","plugin:notes"]);
  assert.deepEqual(moveNavigation(moved,"todo","messages",true),["plugin:pomo","music","messages","todo","plugin:notes"]);
  assert.deepEqual(moveNavigation(moved,"not-installed","todo",true),moved);
  assert.equal(pluginNavigationId({id:"island.mail",page:"mail"}),pluginNavigationId({id:"island.messages",page:"messages"}));
});

test("panel tiers set defaults while saved overrides survive tier changes and resets",async()=>{
  const {pageRoundness,tierRoundness}=await import("./src/settings.ts");
  assert.deepEqual([1,2,3,4,5].map(tier=>tierRoundness(tier,19)),[19,30,26,22,19]);
  const legacy=sanitize({shelfRoundness:22,agentRoundness:37,timerRoundness:30});
  assert.equal(pageRoundness(legacy,"shelf",4),26);
  assert.equal(pageRoundness(legacy,"shelf",5),22);
  assert.equal(pageRoundness(legacy,"timer"),30);
  assert.equal(pageRoundness(legacy,"agent"),37);
  const saved=sanitize(JSON.parse(JSON.stringify({...legacy,agentRoundness:22,agentHeightTier:2})));
  assert.equal(pageRoundness(saved,"agent"),22);
  assert.equal(pageRoundness(sanitize({...saved,customPanelRoundness:[]}),"agent"),30);
});
