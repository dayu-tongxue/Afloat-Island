import test from "node:test";
import assert from "node:assert/strict";
import { captureClock } from "./src/captureClock.ts";

test("fast capture leaves the animation clock continuous", () => {
  const time = captureClock(100);
  assert.equal(time(116, at => at <= 25), 16);
  assert.equal(time(132), 32);
});

test("slow capture holds below the snapshot then releases without skipping a frame", () => {
  const time = captureClock(100);
  const safe = at => at <= 25;
  assert.equal(time(116, safe), 16);
  const held = time(132, safe);
  assert.ok(held <= 25 && held > 24.97);
  assert.equal(time(164, safe), held);
  assert.ok(Math.abs(time(184) - held) < .001);
  assert.ok(Math.abs(time(200) - held - 16) < .001);
});

test("an immediately unsafe morph holds at its original frame", () => {
  const time = captureClock(100);
  assert.equal(time(116, at => at === 0), 0);
  assert.equal(time(184), 0);
});
