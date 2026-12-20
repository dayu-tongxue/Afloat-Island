import { moveNavigation, orderNavigation, pluginNavigationId, resolveNavigationPage } from "./src/navigationOrder.ts";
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

test("panel memory follows navigation order only on first open or invalidation",()=>{
  const entries=[{id:"plugin:traffic",page:"plugin:traffic"},{id:"music",page:"music"},{id:"todo",page:"todo"}];
  assert.equal(resolveNavigationPage(entries,null,"todo"),"plugin:traffic");
  assert.equal(resolveNavigationPage(entries,"music","todo"),"music");
  assert.equal(resolveNavigationPage(entries.slice(0,1),"music","todo"),"plugin:traffic");
  assert.equal(resolveNavigationPage(orderNavigation(entries,["todo","music"]),null,"todo"),"todo");
  assert.equal(resolveNavigationPage([],"music","todo"),"todo");
});


test("legacy icon preference is ignored without changing navigation",()=>{
  const order=["plugin:island.quick-notes","music","todo"];
  const hidden=["plugin:island.phone-transfer"];
  const saved=sanitize({navigationIconStyle:"classic",navigationOrder:order,hiddenPluginNavigation:hidden,navigationMask:3});
  assert.deepEqual(saved.navigationOrder,order);
  assert.deepEqual(saved.hiddenPluginNavigation,hidden);
  assert.equal(saved.navigationMask,3);
  assert.equal("navigationIconStyle" in saved,false);
});

test("pointer sorting uses row halves and rejects outside or clipped rows",async()=>{
  const {navigationDropTarget}=await import("./src/navigationOrder.ts");
  const bounds={left:10,right:300,top:40,bottom:140};
  const rows=[{id:"todo",top:0,bottom:50},{id:"music",top:50,bottom:100},{id:"plugin:notes",top:100,bottom:150}];
  assert.deepEqual(navigationDropTarget("todo",20,60,bounds,rows),{id:"music",after:false});
  assert.deepEqual(navigationDropTarget("todo",20,130,bounds,rows),{id:"plugin:notes",after:true});
  assert.equal(navigationDropTarget("todo",20,45,bounds,rows),null);
  assert.equal(navigationDropTarget("todo",305,70,bounds,rows),null);
  assert.equal(navigationDropTarget("todo",20,145,bounds,rows),null);
  assert.equal(navigationDropTarget("todo",20,20,bounds,rows),null);
});

test("AI navigation remains visible without enabled providers, unless manually hidden",()=>{
  const disabled={codexEnabled:0,claudeEnabled:0,workbuddyEnabled:0};
  const visible=sanitize({...disabled,navigationOrder:["agent","todo"]});
  assert.equal(visiblePages(visible)[0][0],"agent");
  assert.ok(visiblePages(sanitize(JSON.parse(JSON.stringify(visible)))).some(([id])=>id==="agent"));
  assert.deepEqual(visiblePages(sanitize({...disabled,navigationMask:16})).map(([id])=>id),["agent"]);
  assert.ok(visiblePages(sanitize({...disabled,claudeEnabled:1})).some(([id])=>id==="agent"));
  const hidden=sanitize({...disabled,navigationMask:111});
  assert.ok(!visiblePages(hidden).some(([id])=>id==="agent"));
  assert.ok(!visiblePages(sanitize({...hidden,workbuddyEnabled:1})).some(([id])=>id==="agent"));
});
