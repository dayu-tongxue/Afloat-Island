import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {retry,settle} from "./src/dropQueue.ts";
const pkg=JSON.parse(fs.readFileSync("release-resources/Afloat-Link-Collector-1.0.17.island-plugin"));
const code=pkg.entryHtml.split("<script>")[1].split("</script>")[0];
const tick=()=>new Promise(r=>setImmediate(r));
function plugin(){
  let accept,receive,rows=[],fail=false;
  const messages=[];
  const parent={postMessage:m=>messages.push(m)};
  const window={parent,addEventListener:(type,listener)=>{if(type==="message")receive=listener},
    island:{loadSettings:()=>new Promise(r=>accept=r),saveSettings:async value=>{
      if(fail||Buffer.byteLength(JSON.stringify(value))>16384)throw Error("quota");
      rows=value.links;
    }}};
  function el(){return {classList:{remove(){},add(){}},style:{},dataset:{},elements:{url:{},title:{}},
    focus(){},querySelector:el,querySelectorAll:()=>[],addEventListener(){},replaceChildren(){},append(){},setAttribute(){}}}
  const document={querySelector:el,createElement:el,addEventListener(){}};
  vm.runInNewContext(code,{TextEncoder,URL,window,document,ResizeObserver:class{observe(){}},setTimeout(){},clearTimeout(){},console});
  const send=(method,token,result)=>receive({source:parent,data:{channel:"island-page-v1",method,token,result}});
  send("queryDrop");
  assert.equal(messages.pop()?.protocol,"links.ack.v1");
  return {cancel:id=>send("cancelDrop",id),load:(links=[])=>accept({links}),send:(id,text)=>send("collectDroppedText",id,text),
    rows:()=>rows,messages,fail:value=>fail=value};
}
test("100 queued before plugin storage loads, no loss, overflow reported",async()=>{
 const p=plugin();
 for(let n=0;n<100;n++)p.send(String(n),"https://example.com/"+n);
 assert.equal(p.messages.length,0);
 p.load();await tick();
 assert.equal(p.rows().length,100);
 assert.equal(p.messages.length,100);
 assert.ok(p.messages.every((m,n)=>m.ok&&m.token===String(n)));
 p.send("101","https://example.com/100");await tick();
 assert.equal(p.messages.at(-1).ok,false);
});
test("mixed duplicates, punctuation, query, anchor and invalid credentials",async()=>{
 const p=plugin();p.load();
 p.send("a","文档 https://example.com/Island_(novel)。https://example.com/Island_(novel) 和 https://me:pw@example.com/");
 p.send("b","https://example.com/?q=hello!#end!");
 await tick();
 assert.match(p.messages[0].message,/成功 1 · 重复 1 · 失败 1/);
 assert.equal(p.rows()[0].url,"https://example.com/?q=hello!#end!");
 assert.equal(p.rows()[1].url,"https://example.com/Island_(novel)");
});
test("write failure, replay, duplicate and pin preservation",async()=>{
 const p=plugin();p.load([{url:"https://before.example/",title:"原名",pinned:true}]);p.fail(true);
 const url="https://example.org/item";
 p.send("a",url);await tick();assert.equal(p.messages[0].ok,false);
 p.fail(false);p.send("b",url);p.send("c",url);await tick();
 assert.equal(p.rows().length,2);
 assert.equal(p.rows()[1].pinned,true);
 assert.equal(p.rows()[1].title,"原名");
 assert.match(p.messages[2].message,/重复 1/);
});
test("stale acknowledgments never consume next job or retry",()=>{
 const a={id:"1",attempt:0,target:"links",text:"url"},b={...a,id:"2"};
 let q=settle([a,b],a,"timeout");
 q=retry(q,q[0],"notes");
 assert.equal(q[0].id,a.id);assert.equal(q[0].attempt,1);
 assert.equal(settle(q,a),q);
 q=settle(q,q[0]);assert.deepEqual(q,[b]);assert.equal(settle(q,a),q);
});

test("cancel before storage becomes ready discards only the targeted delivery",async()=>{
 const p=plugin();
 p.send("first","https://a.example/");p.send("next","https://b.example/");
 p.cancel("first");p.load();await tick();
 assert.equal(p.rows().length,1);assert.equal(p.rows()[0].url,"https://b.example/");
});
test("oversized URL and empty input do not erase previously saved rows",async()=>{
 const p=plugin();p.load();
 p.send("1","https://test.example/path?foo=a%20b&z=1#here");
 p.send("2","https://example.com/"+"a".repeat(2049));
 p.send("3","普通文字");await tick();
 assert.equal(p.rows()[0].url,"https://test.example/path?foo=a%20b&z=1#here");
 assert.deepEqual(p.messages.map(m=>m.ok),[true,false,false]);
});
