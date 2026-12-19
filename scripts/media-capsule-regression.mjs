import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createServer} from "vite";
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label){for(let i=0;i<100;i++){const x=await fn();if(x)return x;await delay(40)}throw Error("Timeout: "+label)}
const site=await createServer({
 server:{host:"127.0.0.1",port:14601,strictPort:true,watch:null},
 plugins:[{name:"fixture-media",enforce:"pre",transform(code,id){if(!id.replaceAll("\\","/").endsWith("/src/media.ts"))return;
 return code.replace('  const [revision, refresh]', `  useEffect(() => {
 const fixture = event => setMedia(event.detail);
 window.addEventListener("fixture-media", fixture);
 return () => window.removeEventListener("fixture-media", fixture);
 }, []);
 const [revision, refresh]`);
 }}]
});
await site.listen();
let child,ws;
try{
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"afloat-stop-"));
child=spawn("C:/Program Files/Google/Chrome/Application/chrome.exe",["--headless","--no-first-run","--remote-debugging-port=0","--window-size=1000,800","--user-data-dir="+profile,"about:blank"],{stdio:"ignore",windowsHide:true});
const portFile=path.join(profile,"DevToolsActivePort");
await wait(()=>fs.existsSync(portFile),"Chrome");
const port=fs.readFileSync(portFile,"utf8").split(/\r?\n/)[0];
const [page]=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
ws=new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
let serial=0;
const call=(method,params={})=>new Promise((r,j)=>{
 const id=++serial, fn=({data})=>{const p=JSON.parse(data);if(p.id!==id)return;ws.removeEventListener("message",fn);p.error?j(p.error):r(p.result)};
 ws.addEventListener("message",fn);ws.send(JSON.stringify({id,method,params}));
});
const js=async expression=>{
 const result=await call("Runtime.evaluate",{expression,returnByValue:true});
 if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description);
 return result.result.value;
};
if(process.argv.includes("--reduced")) await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
await call("Page.navigate",{url:"http://127.0.0.1:14601"});
await wait(()=>js('Boolean(document.querySelector(".shell"))'),"app");
await js(`window.shellTest=document.querySelector(".shell");
window.mediaTest=(playing, title="Fixture video")=>dispatchEvent(new CustomEvent("fixture-media",{detail:playing===null?null:{playing,title,source:"chrome",artist:"",album:"",trackId:null,position:0,duration:30,playbackKnown:true,canSeek:false,canToggle:true,canPrevious:false,canNext:false}}));
window.pointTest=(x,y)=>dispatchEvent(new PointerEvent("pointermove",{clientX:x,clientY:y}));
window.mediaFrames=[];let tick=()=>{mediaFrames.push([shellTest.className,parseFloat(shellTest.style.width),shellTest.querySelector(".capsuleBar button span")?.textContent,Number(shellTest.style.getPropertyValue("--capsule-opacity"))]);requestAnimationFrame(tick)};requestAnimationFrame(tick);true`);
await js('mediaTest(true);true');
await wait(()=>js('shellTest.classList.contains("capsule")'),"wake");
await delay(1000);
await js('mediaFrames.length=0;mediaTest(false);true');
await wait(()=>js('shellTest.classList.contains("line")'),"pause closes");
await delay(420);
const frames=await js('mediaFrames');
if(!frames.some(([stage,width,title,alpha])=>stage.includes("line")&&width>85&&title==="Fixture video"&&alpha>0))throw Error("No outgoing title");
if(frames.some(([stage,width])=>stage.includes("capsule")&&width<=80))throw Error("Snapped to idle width");
await js('mediaTest(true,"Second video");true');
await wait(()=>js('shellTest.classList.contains("capsule")'),"wake again");
await delay(185);
await js('mediaTest(null);true');
await wait(()=>js('shellTest.classList.contains("line")'),"session disappears during wake");
await js('mediaTest(true,"Resumed video");true');
await wait(()=>js('shellTest.classList.contains("capsule")'),"reverse");
await delay(690);
await js('pointTest(innerWidth/2,30);mediaTest(false,"Resumed video");true');
await delay(200);
if(!await js('shellTest.classList.contains("capsule")&&shellTest.textContent.includes("Resumed video")'))throw Error("Hover did not hold outgoing capsule");
await js('pointTest(50,500);true');
await wait(()=>js('shellTest.classList.contains("line")'),"hover exit");
await js('mediaTest(true,"Manual open");true');
await wait(()=>js('shellTest.classList.contains("capsule")'),"wake before opening");
await js('shellTest.querySelector(".capsuleBar button").click();true');
await wait(()=>js('shellTest.classList.contains("panel")'),"manual open");
await js('mediaTest(false,"Manual open");true');
await delay(500);
if(!await js('shellTest.classList.contains("panel")'))throw Error("Stop closed manual panel");
console.log("Media fixture passed: pause, session loss mid-wake, reversal, hover hold and exit, and manually opened panel");
}finally{ws?.close();child?.kill();await site.close();}
