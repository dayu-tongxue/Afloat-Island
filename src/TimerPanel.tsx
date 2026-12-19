import {useId,useLayoutEffect,useRef,useState} from "react";
import {TimerIcon} from "./TimerIcon";
import {formatTime,type useTasks} from "./tasks";
import {timerFontSize} from "./timerLayout";

export function TimerPanel({store,value,start,onToggle,onStop,roundness=50}:{store:ReturnType<typeof useTasks>;value:number;start:()=>void;onToggle?:()=>void;onStop?:()=>void;roundness?:number}) {
  const active=Boolean(store.timer),paused=store.timer?.since===null;
  const label=active ? paused?"继续":"暂停" : "开始计时";
  const time=formatTime(active?value:0,store.timer?.limit!==undefined);
  const slot=useRef<HTMLDivElement>(null),digits=useRef<HTMLSpanElement>(null);
  const [fontSize,setFontSize]=useState(56);
  const errorId=useId();
  useLayoutEffect(()=>{
    const node=slot.current,text=digits.current;if(!node || !text)return;
    let live=true;
    const measure=()=>{
      if(!live)return;
      // Measure the actual tabular glyphs at the preferred size, independent of parent scale.
      const saved=text.style.fontSize;text.style.fontSize="56px";
      const width=text.offsetWidth;text.style.fontSize=saved;
      setFontSize(timerFontSize(node.clientWidth,node.clientHeight,width));
    };
    const resize=new ResizeObserver(measure);resize.observe(node);measure();
    void document.fonts.ready.then(measure);window.addEventListener("resize",measure);
    return ()=>{live=false;resize.disconnect();window.removeEventListener("resize",measure);};
  },[time]);
  const hint=(action:string)=>store.error?`${action} · ${store.error}`:action;
  return <section className="timerLayout" aria-label="计时器">
    <div className="timerReadout" ref={slot} role="timer" aria-live="off" aria-label={time} title={store.notice||undefined}>
      <span className="timerDigits" ref={digits} style={{fontSize}}>{time}</span>
    </div>
    <div className="timerControls" role="group" aria-label="计时操作">
      <button type="button" aria-label={label} title={hint(label)} aria-describedby={store.error?errorId:undefined}
        onClick={active?(onToggle??store.pause):start}><TimerIcon kind={active&&!paused?"pause":"play"} roundness={roundness}/></button>
      <button type="button" aria-label="停止计时" title={hint(active?"停止计时并保存记录":"当前没有正在计时的任务")}
        aria-describedby={store.error?errorId:undefined} disabled={!active} onClick={onStop??store.stop}>
        <TimerIcon kind="stop" roundness={roundness}/>
      </button>
    </div>
    <span className="timerLiveError" role="status">{store.notice}</span>
    <span id={errorId} className="timerLiveError" role="alert">{store.error}</span>
  </section>;
}
