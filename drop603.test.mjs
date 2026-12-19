import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {settle} from "./src/dropQueue.ts";
const pkg=JSON.parse(fs.readFileSync("release-resources/Afloat-Link-Collector-1.0.17.island-plugin"));
const ctx={module:{},URL};
vm.runInNewContext(pkg.entryHtml.split("<script>")[1].split("</script>")[0],ctx);
const {prepareBatch,parseDrop}=ctx.module.exports;
test("comma-separated URLs stay separate in both inputs",()=>{
 const raw="https://a.example/x,https://b.example/y";
 assert.equal(parseDrop({getData:t=>t==="text/plain"?raw:""}),null);
 assert.equal(prepareBatch([],raw).additions.length,2);
});
test("query and balanced brackets survive plain input",()=>{
 const raw="https://example.com/Island_(novel)?q=a%20b#end!";
 assert.equal(prepareBatch([],raw).additions[0].url,raw);
});
test("retry or reroute sees only remaining text",()=>{
 const job={id:"one",attempt:0,target:"links",text:"first second"};
 assert.equal(settle([job],job,"partial","second")[0].text,"second");
});
