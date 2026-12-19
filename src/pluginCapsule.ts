import {useEffect,useState} from "react";
export type CapsuleGroup={text?:string;unit?:string;binding?:"summary"|"trafficDown"|"trafficUp";icon?:"down"|"up"|"plugin";align?:"start"|"center"|"end";tone?:"primary"|"muted"};
export type CapsuleLayout={groups:CapsuleGroup[];gap?:"tight"|"normal"};
export type CapsuleDescription={version:1;wide:CapsuleLayout;compact?:CapsuleLayout};
const prefix="island-plugin-capsule:";
const change="island-plugin-capsule-change";
export function capsuleEnabled(id:string){return localStorage.getItem(prefix+id+":enabled")==="1";}
export function setCapsuleEnabled(id:string,value:boolean){
  localStorage.setItem(prefix+id+":enabled",value?"1":"0");window.dispatchEvent(new Event(change));
}
export function saveCapsuleSummary(id:string,value:unknown){
  if(typeof value!=="string"||Array.from(value).length>24||/[\p{Cc}\p{Cf}]/u.test(value))throw Error("摘要必须为最多 24 字的单行文字。");
  const key=prefix+id+":summary";
  if(localStorage.getItem(key)===value)return;
  localStorage.setItem(key,value);window.dispatchEvent(new Event(change));
}
export function capsuleSummary(id:string){return localStorage.getItem(prefix+id+":summary")??"";}
export function usePluginCapsuleRevision(){
  const [,update]=useState(0);
  useEffect(()=>{
    const refresh=()=>update(n=>n+1);
    const storage=(event:StorageEvent)=>{if(event.key===null||event.key.startsWith(prefix))refresh();};
    window.addEventListener("storage",storage);window.addEventListener(change,refresh);
    return ()=>{window.removeEventListener("storage",storage);window.removeEventListener(change,refresh);};
  },[]);
}
export function capsuleGroupParts(group:CapsuleGroup, summary:string, speeds:{down:number;up:number}|null|undefined, rate:(n:number|undefined)=>string){
  const icon=group.icon==="down"?"↓":group.icon==="up"?"↑":"";
  const value=group.binding==="summary"?summary:group.binding==="trafficDown"?rate(speeds?.down):group.binding==="trafficUp"?rate(speeds?.up):"";
  return {icon,text:[group.text,value,group.unit].filter(Boolean).join(" ")||"—"};
}
