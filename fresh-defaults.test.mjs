import test from "node:test";
import assert from "node:assert/strict";
import {sanitize} from "./src/settings.ts";
import {defaultCapsuleSource} from "./src/capsule.ts";
test("fresh and legacy configurations share one icon style",()=>{
 for(const value of [null,{}, {navigationIconStyle:"classic"}, {navigationIconStyle:"mac"}]) assert.equal("navigationIconStyle" in sanitize(value),false);
});
test("traffic is available when idle and timer/music retain priority",()=>{
 const traffic="plugin-capsule:afloat-tools.network-traffic";
 assert.equal(defaultCapsuleSource([traffic],undefined,false),traffic);
 assert.equal(defaultCapsuleSource(["timer",traffic],undefined,false),"timer");
 assert.equal(defaultCapsuleSource(["music",traffic],undefined,false),"music");
});

