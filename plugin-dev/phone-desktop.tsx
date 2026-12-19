import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import {PhoneTransfer} from "../src/PhoneTransfer";
const channel="island-phone-v1";
let sequence=0;
const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(reason:unknown)=>void;timer:number}>();
const request=<T,>(method:string,args?:Record<string,unknown>):Promise<T>=>new Promise((resolve,reject)=>{
  const id=++sequence;
  const timer=window.setTimeout(()=>{pending.delete(id);reject("主程序没有响应。");},method==="phone_pick_files"?300000:12000);
  pending.set(id,{resolve:value=>resolve(value as T),reject,timer});
  parent.postMessage({channel,id,method,args},"*");
});
window.addEventListener("message",event=>{
  if(event.source!==parent||event.data?.channel!==channel)return;
  const entry=pending.get(event.data.id);
  if(!entry)return;
  pending.delete(event.data.id);clearTimeout(entry.timer);
  if(event.data.error)entry.reject(event.data.error);else entry.resolve(event.data.result);
});
function App(){
  const [config,setConfig]=useState<{active:boolean;initialIds:number[]}|null>(null);
  React.useEffect(()=>{
    const update=(event:MessageEvent)=>{
      if(event.source===parent&&event.data?.channel===channel&&event.data.method==="configure")
        setConfig({active:event.data.active===true,initialIds:event.data.initialIds??[]});
    };
    window.addEventListener("message",update);
    parent.postMessage({channel,method:"ready"},"*");
    return ()=>window.removeEventListener("message",update);
  },[]);
  return config&&<PhoneTransfer {...config} picking={{current:false}} request={request}/>;
}
createRoot(document.getElementById("root")!).render(<App/>);
