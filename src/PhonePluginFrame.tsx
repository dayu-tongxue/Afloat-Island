import {useEffect,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {listen} from "@tauri-apps/api/event";
import {PhoneTransfer} from "./PhoneTransfer";

type Props={picking:{current:boolean};initialIds:number[];active:boolean};
type State={kind:"loading"|"missing"|"ready"}|{kind:"error";message:string};

export function PhonePluginFrame(props:Props){
  const [state,setState]=useState<State>({kind:"loading"});
  useEffect(()=>{
    let live=true,revision=0;
    async function load(){
      const current=++revision;
      try{
        const result=await invoke<{version:string}|null>("phone_package_metadata");
        if(live&&current===revision)setState({kind:result?"ready":"missing"});
      }catch(error){
        if(live&&current===revision)setState({kind:"error",message:String(error)});
      }
    }
    const listener=listen("island-phone-package",()=>void load());
    void listener.then(load,load);
    return ()=>{live=false;void listener.then(off=>off(),()=>{});};
  },[]);
  if(state.kind==="ready")return <PhoneTransfer {...props}/>;
  return <section className="page"><p role={state.kind==="error"?"alert":"status"}>
    {state.kind==="error"?state.message:state.kind==="missing"?"请在「设置 → 插件」导入手机互传功能包。":"正在读取手机互传插件…"}
  </p></section>;
}
