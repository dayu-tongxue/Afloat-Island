import { test } from "node:test";
import assert from "node:assert/strict";
import { atTime, capsuleSwitch, CAPSULE_SWITCH_NECK_MS, category, route } from "./src/motion.ts";
import { defaultCapsuleSource } from "./src/capsule.ts";
import { inside, outline } from "./src/outline.ts";
test("passive AI activity leaves the current capsule visible before a formal notice", () => {
  const active = ["ai", "music", "todo"];
  assert.equal(defaultCapsuleSource(["music", "todo"], undefined, false), "music");
  for (const frame of [16, 32, 48]) {
    assert.equal(defaultCapsuleSource(active, "music", false), "music", `frame ${frame}`);
  }
  assert.equal(defaultCapsuleSource(active, "todo", false), "todo");
  assert.equal(defaultCapsuleSource(["ai"], "music", false), "ai");
  assert.equal(defaultCapsuleSource(active, "music", true), "ai");
  const start = {width:180,height:36,y:12,radius:18,glass:0,capsule:1};
  const frames = capsuleSwitch(start, 146, 79);
  assert.ok(atTime(frames, CAPSULE_SWITCH_NECK_MS-1).width > 79);
  assert.equal(atTime(frames, CAPSULE_SWITCH_NECK_MS).width, 79);
  assert.ok(atTime(frames, CAPSULE_SWITCH_NECK_MS+16).width > 79);
});
test("settled capsule end caps lie on circles", () => {
  for (const width of [79, 240, 20]) {
    const height = 37;
    const radius = Math.min(width, height) / 2;
    const points = outline({ width, height, capsule: 1 }, 1.4, 12, 22);
    for (const [x,y] of points) {
      const [along, across, length] = width >= height ? [x, y, width] : [y, x, height];
      if (along > length-radius) assert.ok(Math.abs(Math.hypot(along-(length-radius),across-radius)-radius)<1e-7);
      if (along < radius) assert.ok(Math.abs(Math.hypot(along-radius,across-radius)-radius)<1e-7);
    }
    assert.equal(inside(points,width-1,1),false);
    assert.equal(inside(points,width-1,radius),true);
  }
});
import { CAPSULE_WIDTH_PRESETS, capsuleWidth, compactCapsuleLabel, todoCapsuleLabel } from "./src/capsule.ts";

const line = { width:72, height:5, y:0, radius:2.5, glass:0, capsule:1 };
const capsule = { width:240, height:37, y:12, radius:18.5, glass:0, capsule:1 };
const panel = { width:560, height:312, y:12, radius:68.64, glass:1, capsule:0 };
test("stage paths reach the agreed dimensions and duration", () => {
  for (const [from,to,start,end,ms] of [
    ["line","capsule",line,capsule,560], ["capsule","panel",capsule,panel,431],
    ["panel","capsule",panel,capsule,807], ["panel","line",panel,line,560],
    ["capsule","line",capsule,line,380], ["panel","capsule",panel,{...capsule,width:79},380],
  ]) {
    const points = route(from,to,start,end,79,false);
    assert.deepEqual(atTime(points,0),start);
    assert.equal(points.at(-1).at,ms);
    assert.deepEqual(atTime(points,ms+1),end);
  }
});
test("height, width and window position have independent timings", () => {
  const close = route("panel","line",panel,line,79,false);
  for(const reduced of [false,true]) {
    const frames=route("panel","line",panel,line,79,reduced);
    for(const time of [1,60,120]) assert.equal(atTime(frames,time,560).width,560);
    assert.ok(atTime(frames,121,560).width<560);
  }
  assert.equal(atTime(close,287,560).height,5);
  assert.equal(atTime(close,354,560).width,72-(560-72)*.02);
  assert.equal(atTime(close,280,560).y,1.5);
  const grow = route("capsule","panel",capsule,panel,79,false);
  assert.equal(atTime(grow,274).width,566.4);
  const tab = category(panel,capsule,{...panel,height:436});
  assert.equal(tab.contraction.at(-1).at,150);
  assert.ok(Math.abs(tab.expansion[1].at-273.6)<1e-9);
  assert.equal(tab.expansion.at(-1).at,380);
});
test("empty, manual, automatic and stopwatch capsule widths", () => {
  const width = (activity,manual,auto,textWidth=50,scale=1) => capsuleWidth(activity,manual,auto,scale,textWidth);
  for (const preset of CAPSULE_WIDTH_PRESETS) {
    assert.equal(width("todo",preset,false), preset);
    assert.equal(width("empty",preset,false), 79);
    assert.equal(width("music",preset,false), preset);
    assert.ok(width("timer",preset,false) >= preset);
  }
  for(const auto of [false,true]) assert.equal(width("empty",240,auto),79);
  assert.equal(width("timer",240,false),240);
  assert.equal(width("todo",240,true),120);
  assert.equal(width("todo",240,true,150),180);
  assert.equal(width("music",240,true,500),240);
  assert.equal(width("music",1,false,500),56);
  assert.equal(width("message",240,true),120);
  assert.equal(width("timer",240,true,37),120);
  assert.ok(width("timer",79,false,74,.75) >= 119);
  assert.equal(width("timer",120,true,180),239);
});

test("music and messages use short forms at narrow target widths", () => {
  const measure = text => [...text].length * 13;
  assert.equal(compactCapsuleLabel("music",79,measure), "夜间漫步");
  assert.equal(compactCapsuleLabel("music",56,measure), "♫");
  assert.equal(compactCapsuleLabel("message",79,measure), "消息预览");
  assert.equal(compactCapsuleLabel("message",55,measure), "消息");
  assert.equal(compactCapsuleLabel("message",32,measure), "✉");
});
test("capsule and panel contours exclude their transparent corners", () => {
  for(const shape of [line,capsule,panel]) {
    const points = outline(shape,1.4,0,22);
    assert.equal(inside(points,0,0),false);
    assert.equal(inside(points,shape.width/2,shape.height/2),true);
  }
});
test("reversing starts at the currently visible geometry", () => {
  const opening = route("capsule","panel",capsule,panel,79,false);
  const current = atTime(opening,140);
  const closing = route("panel","capsule",current,capsule,79,false);
  assert.deepEqual(atTime(closing,0),current);
  assert.equal(atTime(closing,247).width,79);
});

import { resting, visualAt } from "./src/visual.ts";
import { waves } from "./src/waves.ts";

test("wide capsule reveals its text only on the outward rebound", () => {
  const appearance = time => visualAt(resting("panel"), "panel", "capsule", time, 807, 247, false, false);
  for (const time of [0, 120, 247]) {
    assert.equal(appearance(time).capsule, 0);
    assert.equal(appearance(time).capsuleBlur, 4);
  }
  const opening = appearance(400);
  assert.ok(opening.capsule > 0 && opening.capsule < 1);
  assert.ok(opening.capsuleBlur > 0 && opening.capsuleBlur < 4);
  assert.equal(appearance(651).capsule, 1);
  assert.equal(appearance(651).capsuleBlur, 0);
  assert.ok(appearance(120).glass > 0 && appearance(120).panel === 0);
});

test("narrow and reduced-motion capsules skip the rebound reveal", () => {
  for (const reduced of [false, true]) {
    const appearance = visualAt(resting("panel"), "panel", "capsule", 60, 380, null, reduced, true);
    assert.ok(appearance.capsule > 0);
    assert.equal(appearance.capsuleBlur, 0);
    assert.equal(appearance.panelBlur, 0);
    assert.equal(appearance.glass === 0, reduced);
  }
});

test("glass fades through the full opening and reverses from its visible value", () => {
  const opening = visualAt(resting("capsule"), "capsule", "panel", 274, 431, null, false, true);
  assert.ok(opening.glass > 0 && opening.glass < 1);
  assert.equal(opening.panelBlur, 0);
  const closing = visualAt(opening, "panel", "line", 0, 560, null, false, true);
  assert.equal(closing.glass, opening.glass);
  assert.equal(closing.panel, opening.panel);
  assert.deepEqual(visualAt(closing, "panel", "line", 560, 560, null, false, true), resting("line"));
});

test("waves start at zero, travel left and overlap without resetting", () => {
  assert.equal(waves(0, 0, false)[0].amplitude, 0);
  assert.ok(waves(1000, 0, false)[0].x > waves(2000, 0, false)[0].x);
  assert.equal(waves(2700, 0, false).length, 2);
  assert.ok(waves(1000, 1, false)[0].amplitude > waves(1000, 0, false)[0].amplitude);
  assert.equal(waves(2700, 0, true).length, 1);
});

import { PANEL_WIDTH, PANEL_HEIGHTS, panelHeightForTier, fitPanelHeight, planPanelHeight } from "./src/panelSize.ts";

test("panel height tiers preserve the first five reference proportions at 560px", () => {
  assert.equal(PANEL_WIDTH, 560);
  assert.deepEqual(PANEL_HEIGHTS, [225,419,613,807,1001].map(height => Math.round(height * PANEL_WIDTH / 1116)));
  for (const [index, height] of PANEL_HEIGHTS.entries()) {
    assert.equal(panelHeightForTier(index + 1), height);
    assert.equal(fitPanelHeight(height, 1, 800, 12, 93), height);
  }
});

test("short work areas limit only effective panel height and reserve lower effects", () => {
  const selected = panelHeightForTier(5);
  assert.ok(Math.abs(fitPanelHeight(selected, 1.2, 600, 12, 100) * 1.2 - 488) < .001);
  assert.equal(fitPanelHeight(selected, 1.2, 800, 12, 100), selected);
});


test("line wake leaves time for shell motion before bringing in capsule contents", () => {
  const wake = time => visualAt(resting("line"), "line", "capsule", time, 560, null, false, false);
  assert.equal(wake(125).capsuleBlur, 0);
  assert.equal(wake(140).capsule, 0);
  assert.ok(wake(150).capsule > 0 && wake(150).capsuleBlur > 0);
  assert.equal(wake(202).capsuleBlur, 4);
  assert.equal(wake(202).capsuleLayerBlur, true);
  assert.ok(Math.abs(wake(200).capsule - .8024) < .001);
  assert.ok(Math.abs(wake(273.5).capsuleBlur - 1.2614) < .001);
  assert.equal(wake(260).capsule, 1);
  assert.ok(wake(260).capsuleBlur > 0 && wake(260).capsuleBlur < 4);
  assert.equal(wake(345).capsuleBlur, 0);
});

test("interrupted wake resumes from painted opacity and blur; reduced motion skips the delay", () => {
  const visible = visualAt(resting("line"), "line", "capsule", 202, 560, null, false, false);
  const close = time => visualAt(visible, "capsule", "line", time, 380, null, false, false);
  assert.equal(close(0).capsule, visible.capsule);
  assert.equal(close(0).capsuleBlur, visible.capsuleBlur);
  assert.equal(close(0).capsuleLayerBlur, true);
  const partial = close(40);
  const reopen = time => visualAt(partial, "line", "capsule", time, 560, null, false, false);
  assert.equal(reopen(0).capsule, partial.capsule);
  assert.equal(reopen(0).capsuleBlur, partial.capsuleBlur);
  assert.ok(reopen(40).capsule > partial.capsule && reopen(40).capsuleBlur < partial.capsuleBlur);
  const reduced = visualAt(resting("line"), "line", "capsule", 60, 560, null, true, false);
  assert.equal(reduced.capsule, .5);
  assert.equal(reduced.capsuleBlur, 0);
});


test("todo preserves the count and adapts to its target width", () => {
  const measure = text => [...text].reduce((sum, char) => sum + (/\d/.test(char) ? 7 : char === " " ? 4 : 13), 0);
  for (const width of [120,183,240]) assert.deepEqual(todoCapsuleLabel(width, measure), {text:"剩余1个待办",icon:false});
  assert.deepEqual(todoCapsuleLabel(79, measure), {text:"1 个待办",icon:false});
  assert.deepEqual(todoCapsuleLabel(55, measure), {text:"1",icon:true});
});

import { sanitize, SETTINGS_KEY } from "./src/settings.ts";
import { effectiveLiquidRange } from "./src/liquidRange.ts";

test("liquid bend keeps the saved value and uses half the short edge as its visual limit",()=>{
  assert.equal(sanitize({classicMode:2}).liquidBendRange,45);
  for(const value of [0,36,80,160,240]){
    const settings=sanitize({liquidBendRange:value});
    assert.equal(sanitize(JSON.parse(JSON.stringify(settings))).liquidBendRange,value);
    assert.equal(effectiveLiquidRange(value,560,113),Math.min(value,56.5));
    assert.equal(effectiveLiquidRange(value,560,502),value);
  }
  assert.equal(sanitize({liquidBendRange:300}).liquidBendRange,240);
});

test("liquid refraction strength defaults independently and preserves its saved range",()=>{
  assert.equal(sanitize({classicMode:2,liquidBendRange:80}).liquidRefractionStrength,60);
  for(const strength of [0,4,12,20,30,60]){
    const saved=sanitize({liquidBendRange:80,liquidRefractionStrength:strength});
    const restored=sanitize(JSON.parse(JSON.stringify(saved)));
    assert.equal(restored.liquidRefractionStrength,strength);
    assert.equal(restored.liquidBendRange,80);
  }
  assert.equal(sanitize({liquidRefractionStrength:99}).liquidRefractionStrength,60);
});

test("independent settings window keeps the existing saved settings schema", () => {
  assert.equal(SETTINGS_KEY, "island-rebuild-visual");
  const settings = sanitize({collapsedWidth:183, collapsedAutoWidth:true, timerHeightTier:5, overallOffsetY:3});
  assert.equal(settings.collapsedWidth, 183);
  assert.equal(settings.collapsedAutoWidth, 1);
  assert.equal(settings.timerHeightTier, 5);
  assert.equal(settings.overallOffsetY, 3);
  assert.equal(settings.translationHeightTier, 4);
  assert.deepEqual(sanitize(JSON.parse(JSON.stringify(settings))), settings);
});

test("per-page roundness migrates inherited values and preserves saved zero", () => {
  const saved = sanitize({panelRoundness:30,todoRoundness:0,musicRoundness:12,translationRoundness:60});
  assert.deepEqual([saved.todoRoundness,saved.musicRoundness,saved.timerRoundness,saved.translationRoundness], [0,12,30,50]);
  assert.deepEqual(sanitize(JSON.parse(JSON.stringify(saved))),saved);
  assert.equal(sanitize(null).todoRoundness,26);
});

test("page roundness changes all four corners and interpolates without changing capsule ends", () => {
  const corners = [[1,1],[559,1],[1,311],[559,311]];
  for (const roundness of [0,12,30,50]) {
    const points = outline({...panel,roundness},1.4,0,22);
    for (const [x,y] of corners) assert.equal(inside(points,x,y), roundness===0);
  }
  const from = {...panel,roundness:12};
  const to = {...panel,roundness:50};
  const {expansion}=category(from,{...capsule,roundness:22},to);
  assert.equal(atTime(expansion,0).roundness,12);
  assert.ok(atTime(expansion,190).roundness > 12 && atTime(expansion,190).roundness < 50);
  assert.equal(atTime(expansion,380).roundness,50);
  assert.deepEqual(outline({...capsule,roundness:0},1.4,0,22),outline({...capsule,roundness:50},1.4,0,22));
});

import { summarize } from "./src/codexEvents.ts";
test("Codex sessions stay independent and only completed turns notify once", () => {
  const event = (sessionId,turnId,kind,time) => ({sessionId,turnId,kind,time,project:"project"});
  const events = [
    event("a","one","UserPromptSubmit",1),
    event("b","two","UserPromptSubmit",2),
    event("b","two","Interrupt",3),
    event("a","one","Stop",4),
    event("a","one","Stop",5),
    event("a","three","UserPromptSubmit",6),
    event("a","one","Stop",7)
  ];
  const result = summarize(events);
  assert.deepEqual(result.sessions.map(({sessionId,kind})=>[sessionId,kind]), [["a","UserPromptSubmit"],["b","Interrupt"]]);
  assert.deepEqual([...result.completions],["a:one"]);
});

test("Codex waiting rounds preserve the start time and produce separate alerts", () => {
  const make = (kind,time,turnId="one") => ({sessionId:"desktop",turnId,project:"APP",kind,time});
  const events=[make("UserPromptSubmit",1000),make("PermissionRequest",2000),make("PermissionRequest",2100)];
  let result=summarize(events);
  assert.equal(result.sessions[0].kind,"PermissionRequest");
  assert.equal(result.sessions[0].startedAt,1000);
  assert.equal(result.alerts.size,1);
  events.push(make("PostToolUse",2500,"another"));
  assert.equal(summarize(events).sessions[0].kind,"PermissionRequest");
  events.push(make("PostToolUse",3000));
  assert.equal(summarize(events).sessions[0].kind,"PostToolUse");
  events.push(make("PermissionRequest",4000),make("Stop",5500));
  result=summarize(events);
  assert.equal(result.sessions[0].startedAt,1000);
  assert.equal(result.sessions[0].time,5500);
  assert.equal(result.alerts.size,3);
});

test("liquid edge dispersion is opt-in and saved independently of strength",()=>{
  assert.equal(sanitize({classicMode:2}).liquidEdgeDispersion,2);
  for(const dispersion of [0,10,30,50]){
    const saved=sanitize({liquidEdgeDispersion:dispersion,liquidRefractionStrength:42});
    const restored=sanitize(JSON.parse(JSON.stringify(saved)));
    assert.equal(restored.liquidEdgeDispersion,dispersion);
    assert.equal(restored.liquidRefractionStrength,42);
  }
  assert.equal(sanitize({liquidEdgeDispersion:60}).liquidEdgeDispersion,50);
});

test("liquid background blur defaults off and preserves its independent saved setting",()=>{
  assert.equal(sanitize({classicMode:2,liquidEdgeBlur:24}).liquidBackgroundBlur,0);
  for(const blur of [0,6,12,24]){
    const restored=sanitize(JSON.parse(JSON.stringify(sanitize({liquidBackgroundBlur:blur,liquidEdgeDispersion:30}))));
    assert.equal(restored.liquidBackgroundBlur,blur);
    assert.equal(restored.liquidEdgeDispersion,30);
  }
  assert.equal(sanitize({liquidBackgroundBlur:25}).liquidBackgroundBlur,24);
});


test("plan chooses the smallest fitting height and respects the saved floor",()=>{
  assert.deepEqual([null,308,309,405,406,900,100].map(required=>planPanelHeight(308,required)),
    [308,308,405,405,502,502,308]);
  assert.equal(planPanelHeight(113,190),210);
  assert.equal(planPanelHeight(405,308),405);
  assert.equal(fitPanelHeight(planPanelHeight(308,900),1,440,15,93),332);
});

test("capsule activation slides only the panel content and settles at its normal position", () => {
  const sample = (t, slide, reduced = false) => visualAt(resting("capsule"), "capsule", "panel", t, 560, null, reduced, false, slide ? "down" : null);
  assert.equal(sample(120, true).panelOffset, -12);
  const mid = sample(240, true);
  assert.ok(Math.abs(mid.panelOffset - (-12 * (60 / 135) ** 2)) < 1e-9);
  const samples = [165, 198.75, 232.5, 266.25, 300].map(t => sample(t, true).panelOffset);
  const steps = samples.slice(1).map((value, index) => value - samples[index]);
  assert.ok(steps.every((step, index) => step > 0 && (index === 0 || step < steps[index - 1])));
  assert.deepEqual({...mid, panelOffset: 0}, sample(240, false));
  assert.equal(sample(165, true).panelOffset, -12);
  assert.ok(sample(299, true).panelOffset < 0);
  assert.equal(sample(300, true).panelOffset, 0);
  assert.ok(sample(300, true).panel < 1);
  assert.equal(sample(360, true).panel, 1);
  assert.equal(sample(240, true, true).panelOffset, 0);
  assert.deepEqual(sample(560, true), resting("panel"));
});
test("interrupted panel entry and immediate reopening keep the current content position", () => {
  const opening = visualAt(resting("capsule"), "capsule", "panel", 200, 560, null, false, false, "down");
  const closing = t => visualAt(opening, "panel", "capsule", t, 380, null, false, false);
  assert.equal(closing(0).panelOffset, opening.panelOffset);
  assert.equal(visualAt(closing(35), "capsule", "panel", 0, 560, null, false, false, "down").panelOffset, closing(35).panelOffset);
  const reopen = t => visualAt(closing(35), "capsule", "panel", t, 431, null, false, false, "down");
  assert.ok(reopen(1).panelOffset > reopen(0).panelOffset);
  assert.equal(reopen(135).panelOffset, 0);
  assert.equal(closing(120).panelOffset, 0);
  assert.equal(visualAt(resting("panel"), "panel", "line", 30, 560, null, false, false).panelOffset, 0);
});

test("split entrance keeps opacity and blur and settles before full visibility", () => {
  const at = (time, mode = "split", reduced = false) => visualAt(resting("capsule"), "capsule", "panel", time, 560, null, reduced, false, mode);
  assert.equal(at(165).panelSideOffset, 12);
  assert.ok(at(240).panelSideOffset > 0 && at(240).panelSideOffset < 2.4);
  assert.deepEqual({...at(240), panelSideOffset: 0}, at(240, null));
  assert.equal(at(240).panelOffset, 0);
  assert.equal(at(300).panelSideOffset, 0);
  assert.ok(at(300).panel < 1);
  assert.equal(at(180, "split", true).panelSideOffset, 0);
  assert.equal(visualAt(resting("line"), "line", "panel", 180, 560, null, false, false, "split").panelSideOffset, 0);
  const opening = at(210);
  const close = time => visualAt(opening, "panel", "capsule", time, 380, null, false, false);
  assert.equal(close(0).panelSideOffset, opening.panelSideOffset);
  const partial = close(24);
  assert.equal(visualAt(partial, "capsule", "panel", 0, 560, null, false, false, "split").panelSideOffset, partial.panelSideOffset);
  assert.equal(visualAt(partial, "capsule", "panel", 135, 560, null, false, false, "split").panelSideOffset, 0);
 });

test("content entrance defaults to split and preserves all saved modes", () => {
  assert.equal(sanitize({}).contentEntrance, 1);
  for (const mode of [0, 1, 2]) assert.equal(sanitize(JSON.parse(JSON.stringify({contentEntrance:mode}))).contentEntrance, mode);
 });
