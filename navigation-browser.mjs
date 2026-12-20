import {createServer} from "vite";
import {spawn} from "node:child_process";
import {mkdtempSync,readFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
const server=await createServer({optimizeDeps:{force:true,include:["react","react-dom/client"]},server:{host:"127.0.0.1",port:0,hmr:false,watch:null},plugins:[{name:"navigation-test",configureServer(v){v.middlewares.use(async(req,res,next)=>{
 if(req.url!=="/navigation-test")return next();
 res.setHeader("Content-Type","text/html");res.end(await v.transformIndexHtml(req.url,'<html><body><div id="root"></div><script type="module" src="/navigation-browser.jsx"></script></body></html>'));
})}}]});
await server.listen();
const profile=mkdtempSync(join(process.cwd(),"../af6124-browser-"));
const browser=spawn(process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",["--headless","--no-first-run","--disable-background-networking","--disable-extensions","--remote-debugging-port=0","--user-data-dir="+profile,"--window-size=900,700",server.resolvedUrls.local[0]+"navigation-test"],{stdio:"ignore",windowsHide:true});
let socket;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){const value=await fn();if(value)return value;await delay(100)}throw Error("timed out")}
try{
 const port=await until(()=>existsSync(join(profile,"DevToolsActivePort"))&&readFileSync(join(profile,"DevToolsActivePort"),"utf8").split(/\r?\n/)[0]);
 const page=await until(async()=>{const tabs=await fetch("http://127.0.0.1:"+port+"/json/list").then(x=>x.json());return tabs.find(t=>t.url.includes("navigation-test"))});
 socket=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((res,rej)=>{socket.onopen=res;socket.onerror=rej});
 let seq=0;const pending=new Map();
 socket.onmessage=e=>{const r=JSON.parse(e.data);if(r.id&&pending.has(r.id)){const {resolve,reject}=pending.get(r.id);pending.delete(r.id);r.error?reject(Error(r.error.message)):resolve(r.result)}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
 const evaluate=async expression=>(await call("Runtime.evaluate",{expression,returnByValue:true})).result.value;
 await call("Runtime.enable");
 const order=()=>evaluate('Array.from(document.querySelectorAll("[data-navigation-id]"),e=>e.dataset.navigationId)');
 try{await until(async()=> (await order())?.length===8)}catch{await call("Page.reload",{ignoreCache:true});await until(async()=> (await order())?.length===8)}
 const center=selector=>evaluate('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
 const mouse=(type,p,buttons)=>call("Input.dispatchMouseEvent",{type,...p,button:type==="mouseMoved"?"none":"left",buttons,clickCount:1});
 const from=await center('[data-navigation-id="todo"] button');
 const to=await center('[data-navigation-id="music"] button');
 await mouse("mousePressed",from,1);await mouse("mouseMoved",{x:to.x,y:to.y+5},1);await delay(100);
 assert.equal(await evaluate('document.querySelector("[data-insert]")?.dataset.insert'),"after");
 await mouse("mouseReleased",{x:to.x,y:to.y+5},0);
 await until(async()=>(await order())[1]==="todo");
 const start=await center('[data-navigation-id="music"] button');
 await mouse("mousePressed",start,1);await mouse("mouseMoved",{x:start.x,y:start.y+50},1);
 await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 await mouse("mouseReleased",{x:start.x,y:start.y+50},0);
 assert.equal((await order())[0],"music");
 await mouse("mousePressed",start,1);await mouse("mouseMoved",{x:800,y:250},1);await mouse("mouseReleased",{x:800,y:250},0);
 assert.equal((await order())[0],"music");
 await mouse("mousePressed",start,1);
 const edge=await evaluate('(()=>{const r=document.querySelector(".settingsContent").getBoundingClientRect();return {x:r.left+40,y:r.bottom-5}})()');
 await mouse("mouseMoved",edge,1);await delay(800);
 assert.ok(await evaluate('document.querySelector(".settingsContent").scrollTop>0'));
 await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 await mouse("mouseReleased",edge,0);
 assert.equal((await order())[0],"music");
 await evaluate('document.querySelector(".settingsContent").scrollTop=0');
 await delay(100);
 const plugin=await center('[data-navigation-id="plugin:notes"] button');
 const first=await center('[data-navigation-id="music"] button');
 await mouse("mousePressed",plugin,1);await mouse("mouseMoved",{x:first.x,y:first.y-5},1);await mouse("mouseReleased",{x:first.x,y:first.y-5},0);
 await until(async()=>(await order())[0]==="plugin:notes");
 await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="撤销排序").click()');
 await until(async()=>(await order())[0]==="music");
 await evaluate('document.querySelector("[data-navigation-id=music] button").focus()');
 await call("Input.dispatchKeyEvent",{type:"keyDown",key:"ArrowDown",code:"ArrowDown",windowsVirtualKeyCode:40,modifiers:1});
 await call("Input.dispatchKeyEvent",{type:"keyUp",key:"ArrowDown",code:"ArrowDown",windowsVirtualKeyCode:40,modifiers:1});
 await until(async()=>(await order())[1]==="music");
 const previous=await order();
 await evaluate('document.querySelector("[data-navigation-id=music] input").click()');
 assert.deepEqual(await order(),previous);
 assert.equal(await evaluate('document.querySelector("[data-navigation-id=music] input").checked'),false);
 console.log("PASS: actual pointer drag, marker, save, Escape, outside drop, edge scroll, plugin mixing, undo, keyboard and visibility");
}finally{socket?.close();browser.kill();await server.close()}


