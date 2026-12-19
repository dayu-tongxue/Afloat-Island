import { useEffect,useState, type KeyboardEvent } from "react";
import { invoke,isTauri } from "@tauri-apps/api/core";

const targets = [["translation","翻译"],["clipboard","剪贴板历史"]] as const;
type Target=typeof targets[number][0];
type Binding={modifiers:number;key:number};
type Status={binding:Binding|null;error:string|null};
function format(b:Binding) {
  return [[2,"Ctrl"],[1,"Alt"],[4,"Shift"],[8,"Win"]].filter(([mask])=>b.modifiers & Number(mask)).map(([,s])=>s)
    .concat(b.key>=112?"F"+(b.key-111):String.fromCharCode(b.key)).join(" + ");
}
const manage=(target:Target,save=false,binding:Binding|null=null)=>invoke<Status>("shortcut_manage",{target,save,binding});

export function ShortcutSettings() {
  return <>{targets.map(([target,label])=><ShortcutRow key={target} target={target} label={label}/>)}</>;
}
function ShortcutRow({target,label}:{target:Target;label:string}) {
  const [status,setStatus]=useState<Status>(),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const enabled=isTauri();
  useEffect(()=>{
    if(enabled) void manage(target).then(setStatus).catch(e=>setError(String(e)));
  },[target,enabled]);
  async function save(binding:Binding|null) {
    if(busy)return;
    setBusy(true);setError("");
    try {setStatus(await manage(target,true,binding));} catch(e){setError(String(e));}
    finally {setBusy(false);}
  }
  function record(e:KeyboardEvent<HTMLInputElement>) {
    if(e.key==="Tab" || e.key==="Escape")return;
    e.preventDefault();
    if(e.repeat || e.nativeEvent.isComposing || busy)return;
    if(["Control","Alt","Shift","Meta"].includes(e.key))return;
    const modifiers=(e.altKey?1:0)|(e.ctrlKey?2:0)|(e.shiftKey?4:0)|(e.metaKey?8:0);
    const k=e.code;
    const key=/^Key[A-Z]$|^Digit[0-9]$/.test(k)?k.charCodeAt(k.length-1):/^F([1-9]|10|11)$/.test(k)?111+Number(k.slice(1)):0;
    if(modifiers && key)void save({modifiers,key});
    else setError("请按修饰键加字母、数字或 F1–F11");
  }
  return <div className="settingsRow"><div><label htmlFor={"shortcut-"+target}>{label}</label>
    {(error||status?.error) && <small role="alert" style={{display:"block"}}>{error||status?.error}</small>}</div>
    <div className="toolActions">
      <input id={"shortcut-"+target} type="text" readOnly disabled={!enabled} value={status?.binding?format(status.binding):"未设置"}
        title="聚焦后按下快捷键" onKeyDown={record} aria-busy={busy}/>
      <button disabled={busy||!status?.binding} onClick={()=>void save(null)}>清空</button>
      <button disabled={busy||!status?.binding} onClick={()=>void save(null)}>恢复默认</button>
    </div>
  </div>;
}
