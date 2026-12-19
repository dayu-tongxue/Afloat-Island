import "./src/style.css";
import {attachScrollFade} from "./src/scrollFade.js";
const report=s=>fetch("/result?"+encodeURIComponent(s));
const wait=()=>new Promise(r=>setTimeout(r,80));
const root=document.getElementById("app");
const classes=["todoContent","page","translationContent","codexSessionList","shelfScroll","shelfCards","noteEditor","pomoConfig","messagePluginList","mailReader","phoneTransferContent","settingsNav","settingsContent","pluginInstalledScroll"];
async function run(){
 for(const theme of ["island","light","dark"])for(const zoom of [1,1.5]){
   root.className=theme==="island"?"":"settingsWindow";
   root.dataset.settingsTheme=theme;
   root.style.zoom=zoom;
   root.innerHTML=classes.map(c=>'<div class="'+c+'" style="height:80px;width:230px;overflow:auto;display:block;flex:none"><div style="height:400px">start</div><button>last</button></div>').join("");
   const stop=attachScrollFade(root,classes.map(c=>"."+c).join(","));
   await wait();
   const nodes=[...root.children],expected=theme==="light"?"rgba(0, 0, 0, 0.3)":"rgba(255, 255, 255, 0.3)";
   for(const n of nodes){
    const style=getComputedStyle(n);
    if(!style.scrollbarColor.includes(expected.slice(0,-1))||style.scrollbarWidth!=="auto"||!n.hasAttribute("data-fade-bottom"))throw Error(theme+" "+zoom+" "+n.className+" "+style.scrollbarColor);
   }
   nodes.forEach(n=>{n.scrollTop=n.scrollHeight;n.dispatchEvent(new Event("scroll"));});await wait();
   if(nodes.some(n=>n.hasAttribute("data-fade-bottom")||n.scrollHeight-n.clientHeight-n.scrollTop>1))throw Error("end not visible "+theme+" "+zoom+" "+JSON.stringify(nodes.filter(n=>n.hasAttribute("data-fade-bottom")||n.scrollHeight-n.clientHeight-n.scrollTop>1).map(n=>({name:n.className,remaining:n.scrollHeight-n.clientHeight-n.scrollTop,fade:n.hasAttribute("data-fade-bottom")}))));
   stop();
 }
 root.innerHTML="";
 const frame=document.createElement("iframe");
 frame.sandbox="allow-scripts";frame.src="/frame";
 const done=new Promise(resolve=>window.addEventListener("message",e=>{if(e.source===frame.contentWindow&&typeof e.data?.scrollbarTest==="boolean")resolve(e.data.scrollbarTest);}));
 root.append(frame);
 if(!await done)throw Error("isolated frame");
 report("OK: 84 scroll-region combinations, both themes, native width, end fade and 3 sandboxed iframe regions");
}
run().catch(e=>report(String(e)));


