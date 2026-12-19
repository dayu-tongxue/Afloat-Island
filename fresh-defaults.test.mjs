import test from "node:test";
import assert from "node:assert/strict";
import {sanitize} from "./src/settings.ts";
import {defaultCapsuleSource} from "./src/capsule.ts";
test("fresh defaults use macOS and preserve explicit icon choice",()=>{
 assert.equal(sanitize(null).navigationIconStyle,"mac");
 assert.equal(sanitize({}).navigationIconStyle,"mac");
 assert.equal(sanitize({navigationIconStyle:"classic"}).navigationIconStyle,"classic");
 assert.equal(sanitize({navigationIconStyle:"mac"}).navigationIconStyle,"mac");
});
test("traffic is available when idle and timer/music retain priority",()=>{
 const traffic="plugin-capsule:afloat-tools.network-traffic";
 assert.equal(defaultCapsuleSource([traffic],undefined,false),traffic);
 assert.equal(defaultCapsuleSource(["timer",traffic],undefined,false),"timer");
 assert.equal(defaultCapsuleSource(["music",traffic],undefined,false),"music");
});

