import {useEffect,useState} from "react";

const prefix="island-plugin-health:";
type Entry={status:string;at:number};
export function reportPluginHealth(key:string,status:string){
  try{localStorage.setItem(prefix+key,JSON.stringify({status,at:Date.now()}));}catch{/* diagnostics must not interrupt the operation */}
}
export function usePluginHealth(key:string,maxAge:number){
  const [status,setStatus]=useState("");
  useEffect(()=>{
    function refresh(){
      try{
        const entry=JSON.parse(localStorage.getItem(prefix+key)||"null") as Entry|null;
        setStatus(entry && Date.now()-entry.at<maxAge?entry.status:"");
      }catch{setStatus("");}
    }
    refresh();
    const timer=window.setInterval(refresh,1000);
    window.addEventListener("storage",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("storage",refresh);};
  },[key,maxAge]);
  return status;
}
