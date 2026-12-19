import assert from "node:assert/strict";
import { test } from "node:test";
import { contains, containsReturnBand, pointerStage } from "./src/pointer.ts";
import { outline } from "./src/outline.ts";

test("panel return band is centered at 183 by 28 CSS px and clipped to the contour", () => {
  for (const scale of [.85,1,1.2]) {
    for (const roundness of [0,22,50]) {
      const width=560*scale, height=113*scale;
      const contour=outline({width,height,capsule:0,roundness},1.4,0,22);
      const hit = (x,y) => containsReturnBand({x,y},17,width,contour);
      for (const x of [width/2-91.5,width/2,width/2+91.5]) {
        assert.equal(hit(x,17),true);
        assert.equal(hit(x,2.9),false);
        assert.equal(hit(x,31.1),false);
      }
      assert.equal(hit(width/2-91.6,17),false);
      assert.equal(hit(width/2+91.6,17),false);
      assert.equal(hit(width/2,3),true);
      assert.equal(hit(width/2,31),true);
    }
  }
  const narrowContour=outline({width:160,height:113,capsule:0,roundness:50},1.4,0,22);
  assert.equal(containsReturnBand({x:1,y:3},17,160,narrowContour),false);
});

const line = { width: 72, height: 5, y: 0, radius: 2.5, glass: 0 };
for (const offset of [0, 12, 80]) {
  test(`hover and click bounds at ${offset}px offset`, () => {
    const capsule = { width: 79, height: 37, y: offset, radius: 18.5, glass: 0 };
    const panel = { width: 560, height: 274, y: offset, radius: 60, glass: 1 };
    const origin = { x: 0, y: 2 };
    assert.equal(pointerStage(origin, "line", line, line, line, true, false), "capsule");
    assert.equal(pointerStage(origin, "capsule", capsule, line, capsule, true, false), "capsule");
    if (offset > 5) {
      const gap = { x: 0, y: (offset + 5) / 2 };
      assert.equal(contains(gap, capsule), false);
      assert.equal(pointerStage(gap, "capsule", capsule, line, capsule, true, false), "capsule");
    }
    assert.equal(pointerStage({ x: 90, y: 3 }, "capsule", capsule, line, capsule, true, false), "line");
    assert.equal(pointerStage({ x: 0, y: offset + 170 }, "panel", capsule, line, panel, true, true), "panel");
    assert.equal(pointerStage({ x: 300, y: offset + 150 }, "panel", panel, line, panel, true, false), "line");
    assert.equal(pointerStage(origin, "line", line, line, line, false, false), "line");
  });
}

import { stageOffsets } from "./src/position.ts";

test("overall offset moves all three stages and preserves extra panel offset", () => {
  for (const line of [0, 20, 80]) {
    assert.deepEqual(stageOffsets(line, 12, 160), {line, panel:line + 12});
  }
  assert.deepEqual(stageOffsets(80, 0, 160), {line:80, panel:80});
});

test("short work areas limit overall offset before extra offset", () => {
  assert.deepEqual(stageOffsets(80, 12, 50), {line:38, panel:50});
  assert.deepEqual(stageOffsets(80, 12, 6), {line:0, panel:6});
  assert.deepEqual(stageOffsets(80, 12, -1), {line:0, panel:0});
});

test("hover corridor follows the shifted line and capsule", () => {
  const offsets = stageOffsets(20, 12, 160);
  const line = {width:72,height:5,y:offsets.line,radius:2.5,glass:0,capsule:1};
  const capsule = {width:79,height:37,y:offsets.panel,radius:18.5,glass:0,capsule:1};
  assert.equal(pointerStage({x:0,y:2},"line",line,line,line,true,false),"line");
  assert.equal(pointerStage({x:0,y:22},"line",line,line,line,true,false),"capsule");
  assert.equal(pointerStage({x:0,y:29},"capsule",capsule,line,capsule,true,false),"capsule");
});

for (const offset of [0, 3, 20, 80]) {
  test(`line wake follows the painted frame at ${offset}px`, () => {
    const visible = {...line, y:offset};
    const target = {...line, y:offset + 25};
    const point = {x:0,y:offset - 3};
    assert.equal(contains(point, visible), false);
    assert.equal(pointerStage(point, "line", visible, target, target, true, true), "capsule");
    assert.equal(pointerStage(point, "line", visible, target, target, false, true), "line");
    assert.equal(pointerStage({x:37,y:offset}, "line", visible, target, target, true, true), "line");
    const capsule = {width:79,height:37,y:offset + 12,radius:18.5,glass:0};
    assert.equal(pointerStage(point, "capsule", capsule, visible, capsule, true, true), "capsule");
    assert.equal(pointerStage(point, "line", capsule, visible, visible, true, true), "line");
  });
}

test("top bands follow each visible frame and keep the sides outside", async () => {
  const {containsBand,interactionBand}=await import("./src/pointer.ts");
  const capsule={...line,y:24,width:120,height:37};
  const panel={...line,y:24,width:500,height:260};
  assert.equal(containsBand({x:0,y:7},interactionBand("line",line,line)),true);
  assert.equal(containsBand({x:0,y:8},interactionBand("line",line,line)),false);
  assert.equal(containsBand({x:59,y:2},interactionBand("capsule",capsule,line)),true);
  assert.equal(containsBand({x:61,y:2},interactionBand("capsule",capsule,line)),false);
  assert.equal(pointerStage({x:249,y:1},"panel",panel,line,panel,true,false),"panel");
  assert.equal(pointerStage({x:251,y:1},"panel",panel,line,panel,true,false),"line");
});
