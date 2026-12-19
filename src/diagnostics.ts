import {invoke,isTauri} from "@tauri-apps/api/core";
const recent=new Map<string,number>();
export function diagnostic(code:string){
  if(!isTauri())return;
  const now=performance.now();
  if(now-(recent.get(code)??-Infinity)<250)return;
  recent.set(code,now);
  void invoke("diagnostic_event",{code}).catch(()=>{});
}
export function installDiagnostics(){
  window.addEventListener("error",()=>diagnostic("exception"));
  window.addEventListener("unhandledrejection",()=>diagnostic("promise"));
}
