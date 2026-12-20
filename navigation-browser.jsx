import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {NavigationSettings} from "./src/NavigationSettings";
import "./src/style.css";
function App(){
 const [order,save]=useState(["todo","music","plugin:notes","timer","clipboard","agent","translation","shelf"]);
 const [hidden,setHidden]=useState([]);
 const rows=order.map(id=>({id,label:id,icon:null,visible:!hidden.includes(id),toggle:()=>setHidden(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id])}));
 return <main className="settingsWindow" data-settings-theme="dark"><div className="settingsContent" style={{height:230,width:420,overflowY:"auto"}}><NavigationSettings rows={rows} order={order} save={save} restoreVisibility={()=>setHidden([])}/></div></main>;
}
createRoot(document.getElementById("root")).render(<App/>);
