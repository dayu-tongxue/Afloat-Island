import { sanitize } from "./settings";
import {useState} from "react";

const releaseDefaults = sanitize(null);
export function RoundnessControl({label,value,change}:{label:string;value:number;change:(value:number)=>void}) {
  const [draft,setDraft]=useState<string|null>(null);
  function commit(){
    if(draft===null)return;
    const number=Number(draft);
    setDraft(null);
    if(draft.trim() && Number.isFinite(number) && number>=0 && number!==value)change(number);
  }
  return <>
    <div className="settingsRow controlRoundness">
      <span>{label}</span>
      <input aria-label={label+"滑块"} type="range" min={0} max={100} step={1} value={Math.min(100,value)}
        onChange={event=>{setDraft(null);change(event.currentTarget.valueAsNumber);}}/>
      <label><input aria-label={label+"百分比"} type="number" min={0} step="any" value={draft??String(value)}
        onChange={event=>setDraft(event.currentTarget.value)} onBlur={commit}
        onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur();}}}/> %</label>
    </div>
    <button type="button" onClick={()=>{setDraft(null);change(label==="计时按钮圆角"?releaseDefaults.timerControlRoundness:releaseDefaults.musicControlRoundness);}}>恢复默认圆角</button>
  </>;
}
