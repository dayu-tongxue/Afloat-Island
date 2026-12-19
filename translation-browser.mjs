import {createServer} from "vite";
import {spawn} from "node:child_process";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
let done;
const result=new Promise(r=>done=r);
const server=await createServer({server:{host:"127.0.0.1",port:0,hmr:false,watch:null},plugins:[{
 name:"translation-test",configureServer(v){v.middlewares.use((req,res,next)=>{
 if(req.url.startsWith("/result?")){done(decodeURIComponent(req.url.slice(8)));res.end("ok");return;}
 if(req.url==="/test"){res.setHeader("Content-Type","text/html");res.end('<div id="app"></div><script type="module" src="/translation-browser.jsx"></script>');return;}next();
 });}
}]});
await server.listen();
const profile=mkdtempSync(join(tmpdir(),"afloat-611-browser-"));
const chrome=spawn(process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",
 ["--headless","--disable-background-networking","--no-first-run","--disable-extensions","--window-size=1800,1200","--user-data-dir="+profile,server.resolvedUrls.local[0]+"test"],{stdio:"ignore",windowsHide:true});
const timeout=setTimeout(()=>done("timeout"),30000);
const status=await result;clearTimeout(timeout);console.log(status);
chrome.kill();await server.close();if(!status.startsWith("OK"))process.exitCode=1;
