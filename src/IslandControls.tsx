import { popupEnter, popupExit, watchPanelCollapse } from "./popupMotion";
import { Children, isValidElement, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { adjacentDay, localDay } from "./taskData";

type PopupProps={label:string; children:(close:()=>void)=>ReactNode; disabled?:boolean; calendar?:boolean; accessibleLabel?:string};
function Popup({label,children,disabled,calendar,accessibleLabel}:PopupProps){
  const [open,setOpen]=useState(false);
  const [inline,setInline]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDivElement>(null);
  const id=useId();
  function close(){
    trigger.current?.focus({preventScroll:true});
    popupExit(panel.current,()=>setOpen(false));
  }
  useLayoutEffect(()=>{
    const node=panel.current, button=trigger.current;
    if(!open||!node||!button)return;
    const anchor=button.getBoundingClientRect();
    const bounds=button.closest(".panelBody,.settingsLayout")?.getBoundingClientRect();
    const low=Math.max(4,bounds?.top??0), high=Math.min(innerHeight-4,bounds?.bottom??innerHeight);
    const down=high-anchor.bottom-5, up=anchor.top-low-5;
    let above=false;
    if(!inline){
      node.showPopover();
      const height=node.offsetHeight;
      const below=height<=down || (height>up && down>=up);
      above=!below;
      const limit=Math.max(34,below?down:up);
      const left=Math.max(4,bounds?.left??0), right=Math.min(innerWidth-4,bounds?.right??innerWidth);
      node.style.maxWidth=Math.max(0,right-left-8)+"px";
      node.style.left=Math.max(left+4,Math.min(anchor.left,right-node.offsetWidth-4))+"px";
      node.style.maxHeight=limit+"px";
      node.style.top=(below?anchor.bottom+5:anchor.top-5-node.offsetHeight)+"px";
    }
    (node.querySelector<HTMLButtonElement>('[aria-selected=true]:not(:disabled), [aria-pressed=true]:not(:disabled)') ??
      node.querySelector<HTMLButtonElement>(calendar?"[data-date]:not(:disabled)":"button:not(:disabled)") ?? node)?.focus({preventScroll:!inline});
    popupEnter(node,above);
    const stopWatching=watchPanelCollapse(button,()=>setOpen(false));
    function toggle(){if(node && !node.matches(":popover-open"))setOpen(false);}
    function scroll(event:Event){if(event.target instanceof Node && node?.contains(event.target))return;setOpen(false);}
    function outside(event:PointerEvent){if(event.target instanceof Node && !node?.contains(event.target) && !button?.contains(event.target))setOpen(false);}
    if(inline)document.addEventListener("pointerdown",outside,true);
    if(!inline){node.addEventListener("toggle",toggle);window.addEventListener("resize",scroll);window.addEventListener("scroll",scroll,true);}
    return ()=>{stopWatching();node.getAnimations().forEach(animation=>animation.cancel());document.removeEventListener("pointerdown",outside,true);node.removeEventListener("toggle",toggle);window.removeEventListener("resize",scroll);window.removeEventListener("scroll",scroll,true);};
  },[open,inline]);
  return <span className="islandPicker">
    <button ref={trigger} type="button" className="islandPickerTrigger" aria-label={accessibleLabel?accessibleLabel+"："+label:undefined}
      aria-expanded={open} aria-controls={open?id:undefined} aria-haspopup={calendar?"dialog":"listbox"} disabled={disabled}
      onClick={()=>{
        if(open){close();return;}
        const a=trigger.current?.getBoundingClientRect(), b=trigger.current?.closest(".panelBody,.settingsLayout")?.getBoundingClientRect();
        setInline(Boolean(calendar && a && b && Math.max(a.top-b.top,b.bottom-a.bottom)<280));
        setOpen(true);
      }}><span>{label}</span><span aria-hidden="true">{calendar?"▦":"⌄"}</span></button>
    {open && <div ref={panel} id={id} popover={inline?undefined:"auto"} className={"islandPopup"+(inline?" islandPopupInline":"")}
      tabIndex={-1} role={calendar?"dialog":"listbox"} aria-label={accessibleLabel||label}
      onKeyDown={event=>{
        if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close();return;}
        if(calendar || !["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
        const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
        if(!buttons.length)return;
        const i=buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next=event.key==="Home"?0:event.key==="End"?buttons.length-1:(i+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length;
        event.preventDefault();buttons[next]?.focus();
      }}>{children(close)}</div>}
  </span>;
}

type OptionProps={value?:string|number;disabled?:boolean;label?:string;children?:ReactNode};
export function IslandSelect({value,onValue,children,disabled,"aria-label":name}:{value:string|number;onValue:(value:string)=>void;children:ReactNode;disabled?:boolean;"aria-label"?:string}){
  let selected="";
  function options(nodes:ReactNode,close?:()=>void):ReactNode {
    return Children.map(nodes,node=>{
      if(!isValidElement<OptionProps>(node))return null;
      const {value:key,disabled,label,children}=node.props;
      if(node.type==="optgroup")return <div role="group" aria-label={label}><small className="islandOptionGroup">{label}</small>{options(children,close)}</div>;
      if(node.type!=="option")return null;
      const text=Children.toArray(children).join("");
      const option=String(key??text), active=option===String(value);
      if(active)selected=text;
      return close && <button type="button" role="option" aria-selected={active} disabled={disabled} onClick={()=>{onValue(option);close();}}>{text}</button>;
    });
  }
  options(children);
  return <Popup label={selected||"请选择"} accessibleLabel={name} disabled={disabled}>{close=>options(children,close)}</Popup>;
}

export function CalendarGrid({value,onValue,min,max,marked}:{value:string;onValue:(date:string)=>void;min?:string;max?:string;marked?:(date:string)=>boolean}){
  const today=localDay();
  const [month,setMonth]=useState((value||today).slice(0,7));
  const first=new Date(month+"-01T12:00:00");
  const count=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  function relativeMonth(offset:number){return localDay(new Date(first.getFullYear(),first.getMonth()+offset,1,12)).slice(0,7);}
  const pending=useRef<string|null>(null), grid=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if(pending.current){grid.current?.querySelector<HTMLButtonElement>('[data-date="'+pending.current+'"]')?.focus();pending.current=null;}},[month]);
  return <div className="islandCalendar" ref={grid}>
    <div className="islandCalendarHeader">
      <button type="button" aria-label="上个月" disabled={Boolean(min && month<=min.slice(0,7))} onClick={()=>setMonth(relativeMonth(-1))}>‹</button>
      <strong aria-live="polite">{first.getFullYear()} 年 {first.getMonth()+1} 月</strong>
      <button type="button" aria-label="下个月" disabled={Boolean(max && month>=max.slice(0,7))} onClick={()=>setMonth(relativeMonth(1))}>›</button>
    </div>
    <div className="todoCalendar">
      {["日","一","二","三","四","五","六"].map(day=><small key={day}>{day}</small>)}
      {Array.from({length:first.getDay()},(_,i)=><span key={"blank"+i}/>)}
      {Array.from({length:count},(_,i)=>{
        const key=month+"-"+String(i+1).padStart(2,"0"), dot=marked?.(key);
        return <button key={key} type="button" data-date={key} aria-current={key===today?"date":undefined}
          aria-label={key+(dot?"，有记录":"")} aria-pressed={key===value}
          disabled={Boolean((min&&key<min)||(max&&key>max))} onClick={()=>onValue(key)}
          onKeyDown={event=>{
            const offset:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
            if(!(event.key in offset))return;
            event.preventDefault();
            const next=adjacentDay(key,offset[event.key]);
            if((min&&next<min)||(max&&next>max))return;
            if(next.slice(0,7)!==month){pending.current=next;setMonth(next.slice(0,7));}
            else grid.current?.querySelector<HTMLButtonElement>('[data-date="'+next+'"]')?.focus();
          }}>{i+1}{dot&&<small aria-hidden="true">•</small>}</button>;
      })}
    </div>
  </div>;
}

export function IslandDate({value,onValue,min,max,disabled,displayLabel,"aria-label":name}:{value:string;onValue:(value:string)=>void;min?:string;max?:string;disabled?:boolean;displayLabel?:string;"aria-label"?:string}){
  return <Popup label={displayLabel||(value||"选择日期")} accessibleLabel={name} disabled={disabled} calendar>
    {close=><CalendarGrid value={value} min={min} max={max} onValue={date=>{onValue(date);close();}}/>}
  </Popup>;
}
