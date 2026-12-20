import {useEffect,useRef,useState,type PointerEvent,type ReactNode} from "react";
import {moveNavigation,navigationDropTarget,orderNavigation} from "./navigationOrder";
import {releaseNavigationOrder} from "./settings";

export type NavigationRow={
  id:string;label:string;icon:ReactNode;visible:boolean;locked?:boolean;
  toggle:()=>void;
};

type Marker={id:string;after:boolean};
type Gesture={id:string;pointerId:number;handle:HTMLButtonElement;x:number;y:number;startY:number;active:boolean};

export function NavigationSettings({rows,order,save,restoreVisibility}:{rows:NavigationRow[];order:string[];save:(ids:string[])=>void;restoreVisibility:()=>void}){
  const [undo,setUndo]=useState<string[]|null>(null);
  const [announcement,setAnnouncement]=useState("");
  const [drag,setDrag]=useState<string|null>(null);
  const [marker,setMarker]=useState<Marker|null>(null);
  const list=useRef<HTMLUListElement>(null);
  const gesture=useRef<Gesture|null>(null);
  const frame=useRef(0);
  const ordered=orderNavigation(rows,order);
  const ids=ordered.map(row=>row.id);

  function clear(){
    const current=gesture.current;
    gesture.current=null;
    cancelAnimationFrame(frame.current);
    if(current?.handle.hasPointerCapture(current.pointerId))current.handle.releasePointerCapture(current.pointerId);
    setDrag(null);
    setMarker(null);
  }
  useEffect(()=>{
    function cancel(event:KeyboardEvent){if(event.key==="Escape"&&gesture.current){event.preventDefault();clear();}}
    window.addEventListener("keydown",cancel);
    window.addEventListener("blur",clear);
    return ()=>{
      window.removeEventListener("keydown",cancel);
      window.removeEventListener("blur",clear);
      cancelAnimationFrame(frame.current);
      const current=gesture.current;
      gesture.current=null;
      if(current?.handle.hasPointerCapture(current.pointerId))current.handle.releasePointerCapture(current.pointerId);
    };
  },[]);

  const move=(id:string,target:string,after:boolean)=>{
    const next=moveNavigation(ids,id,target,after);
    if(next.some((value,index)=>value!==ids[index])){setUndo(ids);save(next);setAnnouncement((rows.find(row=>row.id===id)?.label??id)+"已移至第 "+(next.indexOf(id)+1)+" 位");}
  };

  function geometry(){
    const element=list.current;
    if(!element)return null;
    const scroll=element.closest<HTMLElement>(".settingsContent");
    const outer=element.getBoundingClientRect();
    const viewport=scroll?.getBoundingClientRect()??outer;
    const bounds={left:Math.max(outer.left,viewport.left,0),right:Math.min(outer.right,viewport.right,innerWidth),
      top:Math.max(outer.top,viewport.top,0),bottom:Math.min(outer.bottom,viewport.bottom,innerHeight)};
    const items=Array.from(element.querySelectorAll<HTMLElement>("[data-navigation-id]"),item=>{
      const rect=item.getBoundingClientRect();
      return {id:item.dataset.navigationId!,top:rect.top,bottom:rect.bottom};
    });
    return {scroll,bounds,items};
  }
  function target(current:Gesture){
    const area=geometry();
    return area?navigationDropTarget(current.id,current.x,current.y,area.bounds,area.items):null;
  }
  function updateMarker(current:Gesture){
    const next=target(current);
    setMarker(previous=>previous?.id===next?.id&&previous?.after===next?.after?previous:next);
  }
  function tick(){
    const current=gesture.current;
    if(!current?.active)return;
    const area=geometry();
    if(area?.scroll){
      const {bounds,scroll}=area;
      if(current.x>=bounds.left&&current.x<=bounds.right&&current.y>=bounds.top&&current.y<=bounds.bottom){
        const edge=Math.min(36,(bounds.bottom-bounds.top)/3);
        if(edge>0){
          const speed=current.y<bounds.top+edge?-10*(1-(current.y-bounds.top)/edge):
            current.y>bounds.bottom-edge?10*(1-(bounds.bottom-current.y)/edge):0;
          if(speed)scroll.scrollTop+=speed;
        }
      }
    }
    updateMarker(current);
    frame.current=requestAnimationFrame(tick);
  }
  function start(event:PointerEvent<HTMLButtonElement>,id:string){
    if(event.button!==0||!event.isPrimary||gesture.current)return;
    event.preventDefault();
    event.currentTarget.focus({preventScroll:true});
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current={id,pointerId:event.pointerId,handle:event.currentTarget,x:event.clientX,y:event.clientY,startY:event.clientY,active:false};
  }
  function pointerMove(event:PointerEvent<HTMLButtonElement>){
    const current=gesture.current;
    if(!current||current.pointerId!==event.pointerId)return;
    current.x=event.clientX;
    current.y=event.clientY;
    if(!current.active&&Math.abs(current.y-current.startY)>=4){
      current.active=true;
      setDrag(current.id);
      frame.current=requestAnimationFrame(tick);
    }
    if(current.active)updateMarker(current);
  }
  function finish(event:PointerEvent<HTMLButtonElement>){
    const current=gesture.current;
    if(!current||current.pointerId!==event.pointerId)return;
    current.x=event.clientX;
    current.y=event.clientY;
    const destination=current.active?target(current):null;
    clear();
    if(destination)move(current.id,destination.id,destination.after);
  }
  function cancelPointer(event:PointerEvent<HTMLButtonElement>){
    if(gesture.current?.pointerId===event.pointerId)clear();
  }

  return <>
    <p id="navigation-sort-help" className="settingsHint">拖动手柄排序；键盘聚焦手柄后按 Alt + ↑／↓。右侧开关只控制显示。</p>
    <div className="navigationFeedback"><span role="status">{announcement}</span>{undo&&<button type="button" onClick={()=>{save(orderNavigation(rows,undo).map(row=>row.id));setUndo(null);setAnnouncement("已撤销排序");}}>撤销排序</button>}</div>
    <ul ref={list} className="navigationSettings" aria-label="分类顺序" data-sorting={drag!==null||undefined}>
      {ordered.map((row,index)=><li key={row.id} data-navigation-id={row.id} className="settingsRow navigationSetting"
        data-dragging={drag===row.id||undefined}
        data-insert={drag&&marker?.id===row.id?(marker.after?"after":"before"):undefined}>
        <div className="navigationSettingLabel">
          <button type="button" className="navigationGrip" title="拖动排序" aria-label={"排序 "+row.label} aria-describedby="navigation-sort-help" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onKeyDown={event=>{if(gesture.current||!event.altKey||!["ArrowUp","ArrowDown"].includes(event.key))return;event.preventDefault();const down=event.key==="ArrowDown";const destination=ids[index+(down?1:-1)];if(destination)move(row.id,destination,down);}}
            onPointerDown={event=>start(event,row.id)} onPointerMove={pointerMove}
            onPointerUp={finish} onPointerCancel={cancelPointer} onLostPointerCapture={cancelPointer}>⠿</button>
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
