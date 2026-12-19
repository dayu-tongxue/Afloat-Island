import {useState,type ReactNode} from "react";
import {moveNavigation,orderNavigation} from "./navigationOrder";
import {releaseNavigationOrder} from "./settings";

export type NavigationRow={
  id:string;label:string;icon:ReactNode;visible:boolean;locked?:boolean;
  toggle:()=>void;
};

export function NavigationSettings({rows,order,save,restoreVisibility}:{rows:NavigationRow[];order:string[];save:(ids:string[])=>void;restoreVisibility:()=>void}){
  const [undo,setUndo]=useState<string[]|null>(null);
  const [announcement,setAnnouncement]=useState("");
  const [drag,setDrag]=useState<string|null>(null);
  const [marker,setMarker]=useState<{id:string;after:boolean}|null>(null);
  const ordered=orderNavigation(rows,order);
  const ids=ordered.map(row=>row.id);
  const clear=()=>{setDrag(null);setMarker(null);};
  const move=(id:string,target:string,after:boolean)=>{
    const next=moveNavigation(ids,id,target,after);
    if(next.some((value,index)=>value!==ids[index])){setUndo(ids);save(next);setAnnouncement((rows.find(row=>row.id===id)?.label??id)+"已移至第 "+(next.indexOf(id)+1)+" 位");}
  };
  return <>
    <p id="navigation-sort-help" className="settingsHint">拖动手柄排序；键盘聚焦手柄后按 Alt + ↑／↓。右侧开关只控制显示。</p>
    <div className="navigationFeedback"><span role="status">{announcement}</span>{undo&&<button type="button" onClick={()=>{save(orderNavigation(rows,undo).map(row=>row.id));setUndo(null);setAnnouncement("已撤销排序");}}>撤销排序</button>}</div>
    <ul className="navigationSettings" aria-label="分类顺序" onKeyDown={event=>{if(event.key==="Escape")clear();}}>
      {ordered.map((row,index)=><li key={row.id} className="settingsRow navigationSetting"
        data-dragging={drag===row.id||undefined}
        data-insert={drag&&marker?.id===row.id?(marker.after?"after":"before"):undefined}
        onDragOver={event=>{
          if(!drag)return;
          event.preventDefault();
          event.dataTransfer.dropEffect="move";
          const rect=event.currentTarget.getBoundingClientRect();
          setMarker(drag===row.id?null:{id:row.id,after:event.clientY>=rect.top+rect.height/2});
        }}
        onDrop={event=>{
          if(!drag)return;
          event.preventDefault();
          const rect=event.currentTarget.getBoundingClientRect();
          move(drag,row.id,event.clientY>=rect.top+rect.height/2);
          clear();
        }}>
        <div className="navigationSettingLabel">
          <button type="button" className="navigationGrip" draggable title="拖动排序" aria-label={"排序 "+row.label} aria-describedby="navigation-sort-help" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onKeyDown={event=>{if(!event.altKey || !["ArrowUp","ArrowDown"].includes(event.key))return;event.preventDefault();const down=event.key==="ArrowDown";const target=ids[index+(down?1:-1)];if(target)move(row.id,target,down);}}
            onDragStart={event=>{event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",row.id);setDrag(row.id);}}
            onDragEnd={clear}>⠿</button>
          {row.icon}<span>{row.label}</span>{!row.visible&&<small>已隐藏</small>}
        </div>
        <div className="navigationSettingActions">
          {row.locked&&<small>至少保留一个入口</small>}
          <input type="checkbox" className="settingsSwitch" aria-label={"显示 "+row.label} checked={row.visible} disabled={row.locked} onChange={row.toggle}/>
        </div>
      </li>)}
    </ul>
    <div className="settingsRow"><div className="toolActions">
      <button type="button" onClick={()=>{const next=orderNavigation(rows,releaseNavigationOrder).map(row=>row.id);if(next.some((id,i)=>id!==ids[i])){setUndo(ids);save(next);setAnnouncement("已恢复默认顺序");}}}>恢复默认顺序</button>
      <button type="button" onClick={restoreVisibility}>恢复全部入口</button>
    </div></div>
  </>;
}
