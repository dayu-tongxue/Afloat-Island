import type {Job,Receipt} from "./dropQueue";
import {useEffect,useRef,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import type {Manifest} from "./Plugins";

import {saveCapsuleSummary} from "./pluginCapsule";

const channel="island-page-v1";
export function ExternalPluginPage({manifest,width,height,visible,drop,consumeDrop}:{manifest:Manifest;width:number;height:number;visible:boolean;drop?:Job|null;consumeDrop?:Receipt}){
  const frame=useRef<HTMLIFrameElement>(null);
  const [attempt,setAttempt]=useState(0);
  const [phase,setPhase]=useState<"loading"|"ready"|"error">("loading");
  const config=useRef({width,height,visible});
  config.current={width,height,visible};
  const context=()=>({theme:"dark",...config.current});
  const key="island-page-settings:"+manifest.id;
  useEffect(()=>{
    const receive=async(event:MessageEvent)=>{
      const current=frame.current?.contentWindow;
      const data=event.data;
      if(!current||event.source!==current||event.origin!=="null"||!data||data.channel!==channel)return;
      if(data.method==="ready"){setPhase(previous=>previous==="error"?"error":"ready");return;}
      if(data.method==="error"){setPhase("error");return;}
      if(!Number.isSafeInteger(data.id))return;
      let result:unknown,error:string|undefined;
      try{
        switch(data.method){
          case "context":result=context();break;
          case "publishCapsule":
            if(!manifest.capsule||!config.current.visible)throw Error("插件没有此权限。");
            saveCapsuleSummary(manifest.id,data.value);result=true;break;
          case "trafficSnapshot":
          case "trafficPreferences":{
            if(manifest.id!=="afloat-tools.network-traffic"||!config.current.visible)throw Error("插件没有此权限。");
            result=data.method==="trafficSnapshot"
              ? await invoke("traffic_snapshot",{details:true})
              : await invoke("traffic_preferences",{preferences:data.value});
            break;
          }
          case "openExternal":{
            if(manifest.id!=="afloat-tools.link-collector"||typeof data.value!=="string")
              throw Error("插件没有此权限。");
            await invoke("open_collected_link",{address:data.value});
            result=true;break;
          }
          case "loadSettings":result=JSON.parse(localStorage.getItem(key)??"null");break;
          case "saveSettings":{
            const value=JSON.stringify(data.value);
            if(value===undefined||new TextEncoder().encode(value).length>16384)throw Error("设置不能超过 16 KiB。");
            localStorage.setItem(key,value);result=true;break;
          }
          default:throw Error("插件没有此权限。");
        }
      }catch(e){error=String(e);}
      if(frame.current?.contentWindow===current)current.postMessage({channel,id:data.id,result,error},"*");
    };
    window.addEventListener("message",receive);
    return ()=>window.removeEventListener("message",receive);
  },[key,manifest.id,manifest.capsule]);
  useEffect(()=>{
    if(phase!=="loading")return;
    const timer=window.setTimeout(()=>setPhase("error"),3500);
    return ()=>clearTimeout(timer);
  },[phase,attempt]);
  useEffect(()=>{
    if(phase==="ready")frame.current?.contentWindow?.postMessage({channel,method:"context",result:context()},"*");
  },[width,height,visible,phase]);
  const [capability,setCapability]=useState<"pending"|"supported"|"unsupported">("pending");
  useEffect(()=>{
    setCapability("pending");
    if(phase!=="ready"||manifest.id!=="afloat-tools.link-collector")return;
    const target=frame.current?.contentWindow;
    const timer=window.setTimeout(()=>setCapability("unsupported"),2500);
    const receive=(event:MessageEvent)=>{
      if(event.source===target&&event.origin==="null"&&event.data?.channel===channel&&event.data.method==="dropCapability"&&event.data.protocol==="links.ack.v1"){clearTimeout(timer);setCapability("supported");}
    };
    window.addEventListener("message",receive);target?.postMessage({channel,method:"queryDrop"},"*");
    return ()=>{clearTimeout(timer);window.removeEventListener("message",receive);};
  },[phase,attempt,manifest.id]);
  const sent=useRef<{frame:Window;job:Job}|null>(null);
  useEffect(()=>{
    if(!drop||!consumeDrop){sent.current=null;return;}
    if(phase==="error"){consumeDrop(drop,"链接插件启动失败，请重载插件");return;}
    const target=frame.current?.contentWindow;
    if(phase!=="ready"||!target)return;
    const token=drop.id+":"+drop.attempt;
    if(capability==="unsupported"){consumeDrop(drop,"请升级链接收集至 1.0.16 或兼容版本");return;}
    if(capability!=="supported")return;
    function receive(event:MessageEvent){
      const d=event.data;
      if(event.source!==target||event.origin!=="null"||d?.channel!==channel)return;
      if(d.method==="dropCapability"&&d.protocol==="links.ack.v1"){

        if(sent.current?.frame===target&&sent.current?.job===drop)return;
        sent.current={frame:target!,job:drop!};
        target!.postMessage({channel,method:"collectDroppedText",token,result:drop!.text},"*");
      }else if(d.method==="dropResult"&&d.token===token&&sent.current?.job===drop){
        consumeDrop!(drop!,d.ok===true?undefined:String(d.message||"收藏失败").slice(0,90),typeof d.remaining==="string"?d.remaining:undefined);
      }
    }
    window.addEventListener("message",receive);
    sent.current={frame:target,job:drop};
    target.postMessage({channel,method:"collectDroppedText",token,result:drop.text},"*");
    return ()=>{
      window.removeEventListener("message",receive);
      if(sent.current?.job===drop){
        target.postMessage({channel,method:"cancelDrop",token},"*");
        sent.current=null;
      }
    };
  },[phase,attempt,drop,consumeDrop,capability]);
  return <section className="page phonePluginHost externalPluginPage" aria-busy={phase==="loading"} inert={!visible} style={visible?undefined:{display:"none"}}>
    {phase!=="ready"&&<div className="phonePluginFeedback">
      <p role={phase==="error"?"alert":"status"}>{phase==="error"?"插件页面未能启动。":"正在加载 "+manifest.name+"…"}</p>
      {phase==="error"&&<button type="button" onClick={()=>{setPhase("loading");setAttempt(n=>n+1);}}>重试</button>}
    </div>}
    {phase!=="error"&&<iframe key={attempt} ref={frame} sandbox="allow-scripts" title={manifest.name}
      className="phonePluginFrame" tabIndex={phase==="ready"?0:-1} style={{visibility:phase==="ready"?"visible":"hidden"}}
      src={"http://island-page.localhost/page/"+encodeURIComponent(manifest.id)+"?v="+encodeURIComponent(manifest.version)+"&attempt="+attempt}/>}
  </section>;
}
