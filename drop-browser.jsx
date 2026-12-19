import React from 'react';
import {createRoot} from "react-dom/client";
import {useState,useEffect,useCallback} from "react";
import {QuickNotes} from "./src/QuickNotes";
import {ExternalPluginPage} from "./src/ExternalPluginPage";
import {settle} from "./src/dropQueue";
const report=s=>fetch("/result?"+encodeURIComponent(s));
window.onerror=m=>report("error "+m);
window.onunhandledrejection=e=>report(String(e.reason));
const id="afloat-tools.link-collector";
const tasks=Array.from({length:20},(_,i)=>({id:String(i),attempt:0,target:i%2?"links":"notes",text:"https://example.org/"+i}));
const open=indexedDB.open.bind(indexedDB);
let delayed=true;
indexedDB.open=(...args)=>{
 const req=open(...args);
 if(!delayed)return req;
 delayed=false;
 const fake={get result(){return req.result}};
 req.onupgradeneeded=e=>fake.onupgradeneeded(e);
 req.onsuccess=e=>setTimeout(()=>fake.onsuccess(e),350);
 return fake;
};
function App(){
 const [q,set]=useState(tasks),[active,show]=useState(true);
 const consume=useCallback((job,error)=>{if(error)return report(error);set(current=>settle(current,job))},[]);
 useEffect(()=>{setTimeout(()=>show(false),90);setTimeout(()=>show(true),570)},[]);
 useEffect(()=>{
  if(q.length)return;
  const req=open("island-plugin-data",1);
  req.onsuccess=()=>{
   const rows=req.result.transaction("notes").objectStore("notes").getAll();
   rows.onsuccess=()=>{
    const links=JSON.parse(localStorage.getItem("island-page-settings:"+id)).links;
    const ok=rows.result.length===10&&links.length===10&&tasks.every(j=>j.target==="notes"?rows.result.some(r=>r.blocks[0].text===j.text):links.some(l=>l.url===j.text));
    report((ok?"OK":"failed")+" notes="+rows.result.length+" links="+links.length);
   };
  };
 },[q]);
 return <><QuickNotes active={active} plugin="notes" name="Notes" queueText={()=>{}} drop={q[0]?.target==="notes"?q[0]:null} consumeDrop={consume}/>
 <ExternalPluginPage manifest={{id,version:"1.0.15"}} visible={active} width={560} height={304} drop={q[0]?.target==="links"?q[0]:null} consumeDrop={consume}/></>
}
createRoot(document.querySelector("#app")).render(<App/>);

