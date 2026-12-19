import {createServer} from "vite";
import {spawn} from "node:child_process";
import {mkdtempSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const read=f=>readFileSync(f,"utf8");
const html="<script>"+read("src-tauri/src/page_plugin_bridge.js")+"</script>"+JSON.parse(read("release-resources/Afloat-Link-Collector-1.0.17.island-plugin")).entryHtml;
let done;
const result=new Promise(r=>done=r);
const server=await createServer({server:{host:"127.0.0.1",port:0,hmr:false,watch:null},plugins:[{
  name:"isolated-iframe",enforce:"pre",
  transform(code,id){if(id.endsWith("ExternalPluginPage.tsx"))return code.replace("http://island-page.localhost/page/","/plugin/")},
  configureServer(v){v.middlewares.use((req,res,next)=>{
    if(req.url.startsWith("/result?")){done(decodeURIComponent(req.url.slice(8)));res.end("ok");return}
    if(req.url.startsWith("/plugin/")){res.setHeader("Content-Type","text/html;charset=utf-8");res.end(html);return}
    if(req.url==="/test"){res.setHeader("Content-Type","text/html");res.end('<div id="app"></div><script type="module" src="/drop-browser.jsx"></script>');return}
    next();
  })}
}]});
await server.listen();
const profile=mkdtempSync(join(tmpdir(),"afloat-602-browser-"));
const chrome=spawn(process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",
 ["--headless","--disable-background-networking","--no-first-run","--disable-extensions","--user-data-dir="+profile,server.resolvedUrls.local[0]+"test"],{stdio:"ignore",windowsHide:true});
const timeout=setTimeout(()=>done("timeout"),30000);
const status=await result;clearTimeout(timeout);console.log(status);
chrome.kill();await server.close();if(!status.startsWith("OK"))process.exitCode=1;

