import React from "react";
import {createRoot} from "react-dom/client";
import {TranslationPluginPage,useTranslationConsent} from "./src/TranslationPlugin";
import "./src/style.css";
const root=createRoot(document.getElementById("app"));
const delay=()=>new Promise(r=>setTimeout(r,50));
const report=s=>fetch("/result?"+encodeURIComponent(s));
function SettingsMock(){const {update}=useTranslationConsent();return <button id="revoke" onClick={()=>update(false)}>撤销</button>}
function App({height,zoom,serial}){return <><div className="panel" style={{zoom,width:560,height,position:"relative",overflow:"hidden"}}>
<article className="panelBody fixedText" style={{height,"--panel-width":"560px","--panel-opacity":1,"--content-scale":1,"--panel-blur":"0px"}}>
<header style={{height:34}}>翻译</header>
<div className="page translation"><TranslationPluginPage key={serial}/></div>
</article></div><SettingsMock/></>}
async function main(){
 localStorage.removeItem("island-translation-consent");
 for(const zoom of [1,1.25,1.5,2])for(const height of [210,308,405,502]){
  root.render(<App height={height} zoom={zoom} serial={height+":"+zoom}/>);
  await delay();
  const button=document.querySelector(".translationConsent button"),page=document.querySelector(".page.translation");
  if(!button)throw Error("missing");
  const b=button.getBoundingClientRect(),p=page.getBoundingClientRect();
  if(b.bottom>p.bottom+.5||b.top<p.top-.5||b.right>p.right+.5||!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest(".translationConsent button"))throw Error("clipped "+height+" "+zoom+" "+JSON.stringify({b,p}));
 }
 document.querySelector(".translationConsent button").click();await delay();
 if(localStorage.getItem("island-translation-consent")!=="yes"||!document.querySelector(".translationContent"))throw Error("consent not applied");
 root.render(<App height={308} zoom={1} serial="remount"/>);await delay();
 if(document.querySelector(".translationConsent"))throw Error("consent not restored");
 document.querySelector("#revoke").click();await delay();
 if(localStorage.getItem("island-translation-consent")!==null||!document.querySelector(".translationConsent button"))throw Error("revocation failed");
 report("OK: 16 height/zoom combinations, persistence, remount, revocation");
}
main().catch(e=>report(String(e)));
