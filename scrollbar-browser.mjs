import {createServer} from "vite";
import {spawn} from "node:child_process";
import {mkdtempSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const css=readFileSync("src/scrollbar.css","utf8");
const script=readFileSync("src/scrollFade.js","utf8").replace("export function attachScrollFade","function attachScrollFade");
let done;
const result=new Promise(r=>done=r);
const server=await createServer({server:{host:"127.0.0.1",port:0,hmr:false,watch:null},plugins:[{
 name:"scrollbar-test",configureServer(v){v.middlewares.use((req,res,next)=>{
 if(req.url.startsWith("/result?")){done(decodeURIComponent(req.url.slice(8)));res.end("ok");return;}
 if(req.url==="/test"){res.setHeader("Content-Type","text/html");res.end('<div id="app"></div><script type="module" src="/scrollbar-browser.js"></script>');return;}
 if(req.url==="/frame"){res.setHeader("Content-Type","text/html");res.end(`<style>.historyScroll,.link-content,.phoneTransferContent{height:100px;width:200px;overflow:auto;scrollbar-width:thin} .historyScroll[data-more]{mask-image:linear-gradient(#000,transparent)} .content{height:600px}</style><style>${css}</style><body><div class="historyScroll"><div class="content"></div></div><div class="link-content"><div class="content"></div></div><div class="phoneTransferContent"><div class="content"></div></div><script>${script}
 attachScrollFade(document.body,".historyScroll,.link-content,.phoneTransferContent");
 setTimeout(()=>{const nodes=[...document.querySelectorAll(".historyScroll,.link-content,.phoneTransferContent")];const first=nodes.every(n=>getComputedStyle(n).scrollbarWidth==="auto"&&getComputedStyle(n).scrollbarColor.includes("255, 255, 255")&&n.hasAttribute("data-fade-bottom"));nodes.forEach(n=>{n.scrollTop=n.scrollHeight;n.dispatchEvent(new Event("scroll"));});setTimeout(()=>parent.postMessage({scrollbarTest:first&&nodes.every(n=>!n.hasAttribute("data-fade-bottom"))},"*"),80);},80);
 </script>`);return;}
 next();
 });}
}]});
await server.listen();
const profile=mkdtempSync(join(tmpdir(),"afloat-613-browser-"));
const chrome=spawn(process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",
 ["--headless","--disable-background-networking","--no-first-run","--disable-extensions","--window-size=1800,1200","--user-data-dir="+profile,server.resolvedUrls.local[0]+"test"],{stdio:"ignore",windowsHide:true});
const timeout=setTimeout(()=>done("timeout"),30000);
const status=await result;clearTimeout(timeout);console.log(status);
chrome.kill();await server.close();if(!status.startsWith("OK"))process.exitCode=1;

