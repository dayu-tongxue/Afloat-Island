import { popupEnter, popupExit, watchPanelCollapse } from "./popupMotion";
import { IslandDate, CalendarGrid } from "./IslandControls";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { adjacentDay, completedRecordGroups, AI_TASK_TEMPLATE, formatTime, parseTasks, validTaskDate, type Task, type TaskInput } from "./taskData";
import type { useTasks } from "./tasks";

type Store = ReturnType<typeof useTasks>;
type Props = {
  leaveAdd: React.MutableRefObject<(() => boolean)|null>;
  store:Store; start:(id:string,minutes?:number)=>void;
  dropped:{text:string}|null; consumeDrop:()=>void;
};
type PreviewRow = TaskInput & {selected:boolean};
const preview = (text:string) => parseTasks(text).map(item=>({...item,selected:true}));
const dayDate = (value:string) => new Date(value+"T12:00:00");

export const TodoPanel = memo(function TodoPanel({leaveAdd,store,start,dropped,consumeDrop}:Props) {
  const content=useRef<HTMLDivElement>(null);
  const menu=useRef<HTMLDivElement>(null);
  const [actions,setActions]=useState<{task:Task;anchor:HTMLButtonElement}|null>(null);
  function dismissMenu(){
    actions?.anchor.focus({preventScroll:true});
    popupExit(menu.current,()=>setActions(null));
  }
  useLayoutEffect(()=>{
    const popup=menu.current;
    if(!actions || !popup)return;
    popup.showPopover();
    const anchor=actions.anchor.getBoundingClientRect(), bounds=content.current?.getBoundingClientRect();
    const bottom=bounds?.bottom ?? innerHeight;
    popup.style.left=Math.max(bounds?.left ?? 0,anchor.right-popup.offsetWidth)+"px";
    const above=anchor.bottom+popup.offsetHeight+4>bottom;
    popup.style.top=Math.max(bounds?.top ?? 0,above?anchor.top-popup.offsetHeight-4:anchor.bottom+4)+"px";
    popupEnter(popup,above);
    const stopWatching=watchPanelCollapse(actions.anchor,()=>setActions(null));
    popup.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const scroll=content.current;
    const close=()=>{setActions(null);actions.anchor.focus({preventScroll:true});};
    const toggle=()=>{if(!popup.matches(":popover-open") && popup.isConnected)close();};
    popup.addEventListener("toggle",toggle);
    scroll?.addEventListener("scroll",close);
    window.addEventListener("resize",close);
    return ()=>{stopWatching();popup.getAnimations().forEach(animation=>animation.cancel());popup.removeEventListener("toggle",toggle);scroll?.removeEventListener("scroll",close);window.removeEventListener("resize",close);popup.hidePopover();};
  },[actions]);
  const workspace=useRef<HTMLElement>(null);
  const {day}=store;
  const [view,setView]=useState<"plan"|"records"|"journal">("plan");
  const tabs=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const group=tabs.current;
    const selected=group?.querySelector<HTMLButtonElement>("button[aria-pressed=true]");
    if(!group||!selected)return;
    const update=()=>{
      group.style.setProperty("--tab-x",selected.offsetLeft+"px");
      group.style.setProperty("--tab-width",selected.offsetWidth+"px");
    };
    update();
    const observer=new ResizeObserver(update);
    observer.observe(group);
    return ()=>observer.disconnect();
  },[view]);
  const [adding,setAdding]=useState(false);
  const addButton=useRef<HTMLButtonElement>(null);
  const addInput=useRef<HTMLInputElement>(null);
  const form=useRef<HTMLFormElement>(null);
  const addOpen=useRef(false);
  const [addError,setAddError]=useState("");
  function openAdd(){addOpen.current=true;setAddError("");setAdding(true);}
  function closeAdd(restoreFocus=true, animate=true){
    if(dropped)consumeDrop();
    addOpen.current=false;
    const clear=()=>{setAdding(false);setBatch(false);setAddError("");setDraft("");setDate("");};
    if(restoreFocus)addButton.current?.focus({preventScroll:true});
    if(animate && form.current && !form.current.hidden)popupExit(form.current,clear);else clear();
  }
  const [draft,setDraft]=useState("");
  const [date,setDate]=useState("");
  const [editing,setEditing]=useState<Task|null>(null);
  const editForm=useRef<HTMLFormElement>(null);
  function closeEdit(){
    const node=editForm.current;
    if(node?.inert)return;
    if(editing)workspace.current?.querySelector<HTMLButtonElement>("[data-task-edit='"+CSS.escape(editing.id)+"']")?.focus({preventScroll:true});
    popupExit(node,()=>setEditing(null));
  }
  const [drag,setDrag]=useState("");
  const [batch,setBatch]=useState(false);
  const [batchText,setBatchText]=useState("");
  const [rows,setRows]=useState<PreviewRow[]|null>(null);
  const [calendarOpen,setCalendarOpen]=useState(false);
  const [selected,setSelected]=useState("");
  const [focus,setFocus]=useState<{id:string;minutes:string}|null>(null);
  const [feedback,setFeedback]=useState("");

  useEffect(()=>{
    if (!dropped) return;
    setView("plan"); setDate(store.day); openAdd(); setBatch(true); setBatchText(dropped.text);
    setRows(preview(dropped.text));
  },[dropped]);

  function finishAdd(restoreFocus=false){
    if(!addOpen.current || batch)return true;
    const title=draft.trim();
    const chosen=date||(view==="plan"?adjacentDay(day,1):day);
    if(title){
      if(!validTaskDate(chosen)){
        setAddError("请选择有效日期");
        return false;
      }
      // Claim this draft before writing, so a second exit cannot submit it again.
      addOpen.current=false;
      if(!store.add([{title,done:false}],chosen)){addOpen.current=true;return false;}
    }
    closeAdd(restoreFocus);
    return true;
  }
  useLayoutEffect(()=>{
    leaveAdd.current=finishAdd;
    const outside=(event:PointerEvent)=>{
      if(event.button===2 || !addOpen.current || batch || !(event.target instanceof Node) ||
        form.current?.contains(event.target) || addButton.current?.contains(event.target))return;
      if(!finishAdd()){event.preventDefault();event.stopPropagation();}
    };
    document.addEventListener("pointerdown",outside,true);
    return ()=>{leaveAdd.current=null;document.removeEventListener("pointerdown",outside,true);};
  });
  useLayoutEffect(()=>{if(adding && !batch)addInput.current?.focus();},[adding]);



  const archiveDay=selected||day;
  const dateLabel=(key:string)=>{const d=dayDate(key);return (key===day?"今天 · ":key===adjacentDay(day,1)?"明天 · ":"")+(key.slice(0,4)===day.slice(0,4)?"":d.getFullYear()+" 年 ")+(d.getMonth()+1)+" 月 "+d.getDate()+" 日";};
  const tasks=store.tasks;
  const records=view==="records"?completedRecordGroups(store.tasks,store.history):[];
  const dates=[...new Set(tasks.map(task=>task.date))].sort((a,b)=>{
    if(a>=day && b>=day)return a.localeCompare(b);
    if(a<day && b<day)return b.localeCompare(a);
    return a>=day?-1:1;
  });
  const journalNote=(key:string)=>store.noteDrafts[key]??store.notes[key]??store.history[key]?.note??"";
  function chooseDay(key:string){setSelected(key===day?"":key);setCalendarOpen(false);}

  async function copyTemplate() {
    try { await navigator.clipboard.writeText(AI_TASK_TEMPLATE); setFeedback("已复制 AI 模板"); }
    catch { setFeedback("无法复制模板，请重试"); }
  }
  function renderTask(task:Task,index:number,group:Task[]) {
    return <div className="taskRow todoListRow" key={task.id}
      onDragOver={event=>{if(drag && group.some(item=>item.id===drag)){event.preventDefault();event.dataTransfer.dropEffect="move";}}}
      onDrop={event=>{if(!drag)return;event.preventDefault();event.stopPropagation();store.reorder(drag,task.id);setDrag("");}}>
      <input type="checkbox" aria-label={task.title} checked={task.done} onChange={()=>store.toggle(task.id)}/>
      <button className="taskTitle" data-task-edit={task.id} title={task.title} onClick={()=>setEditing({...task})}>{task.title}</button>
      <button type="button" className="todoMore" aria-label={"操作："+task.title} aria-expanded={actions?.task.id===task.id} onClick={event=>setActions({task,anchor:event.currentTarget})} draggable title="任务操作；拖动或按上／下方向键排序"
        onDragStart={event=>{setDrag(task.id);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("application/x-island-task",task.id);}}
        onDragEnd={()=>setDrag("")}
        onKeyDown={event=>{if(event.key!=="ArrowUp"&&event.key!=="ArrowDown")return;event.preventDefault();
          const target=group[index+(event.key==="ArrowUp"?-1:1)];if(target)store.reorder(task.id,target.id);}}>⋯</button>
    </div>;
  }
  if(store.fault)return <section className="todoWorkspace">
    <p role="alert">待办记录无法读取。原始记录仍在，请重试或导入有效备份。</p>
    <div className="toolActions">
      <button type="button" onClick={store.retryRead}>重试读取</button>
      {store.fault.raw!==null&&<button type="button" onClick={()=>{
        const url=URL.createObjectURL(new Blob([store.fault!.raw!],{type:"application/json"}));
        const link=document.createElement("a");link.href=url;link.download="Afloat-Island-待办原始记录.json";link.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      }}>导出原始记录</button>}
      <label>导入备份<input type="file" accept=".json,application/json" onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value="";
        if(file)void file.text().then(store.importBackup,()=>store.importBackup(""));
      }}/></label>
    </div>
    {store.error&&<small role="alert">{store.error}</small>}
  </section>;
  return <section ref={workspace} className={view==="journal"?"todoWorkspace todoJournal":"todoWorkspace"} onKeyDown={event=>{if(adding && event.key==="Escape"){event.preventDefault();event.stopPropagation();closeAdd();}}}>
    <div className="toolbar todoTabs"><div ref={tabs} className="todoTools todoTabStrip" aria-label="待办视图">
      {([["plan","计划"],["records","记录"],["journal","日记"]] as const).map(([key,label])=><button key={key}
        aria-pressed={view===key} onClick={()=>{if(key===view || !finishAdd())return;setActions(null);setView(key);closeAdd(false,false);setCalendarOpen(false);setEditing(null);setFocus(null);}}>{label}</button>)}
    </div><div className="todoTools">{view==="plan" && <button ref={addButton} type="button" aria-label="添加待办" title="添加待办" aria-expanded={adding} onClick={()=>adding?closeAdd():openAdd()}>＋</button>}</div></div>
    <div ref={content} className="todoContent"><div className="todoContentFlow">
    {view==="plan" && <>
      {adding && <form hidden={batch} ref={form} className="toolForm todoAddForm islandMotionIn" onSubmit={event=>{event.preventDefault();if(!batch)finishAdd(true);}}>
        {addError && <small role="alert">{addError}</small>}
        <input ref={addInput} aria-label="新待办" placeholder="添加待办" value={draft} onChange={event=>setDraft(event.target.value)}/>
        <div className="todoAddControls"><div className="todoTools">
          <IslandDate aria-label="计划日期" value={date||(view==="plan"?adjacentDay(day,1):day)} onValue={value=>setDate(value)}/>
          <button type="button" aria-pressed={date===day} onClick={()=>setDate(day)}>今天</button>
          <button type="button" aria-pressed={!date || date===adjacentDay(day,1)} onClick={()=>setDate(adjacentDay(day,1))}>明天</button>
          </div><div className="todoTools todoAddActions">
          <button type="button" aria-expanded={batch} onClick={()=>setBatch(!batch)}>批量添加</button>
          <button className="todoAddSubmit" disabled={batch || !draft.trim() || Boolean(date&&!validTaskDate(date))}>添加</button></div>
        </div>
      </form>}
      {adding && batch && <div className="todoEditor secondaryForm batchForm">
        {!rows && <><div className="secondaryControls"><span>每行一项</span><button onClick={()=>void copyTemplate()}>复制 AI 模板</button></div>
        <textarea aria-label="批量待办" placeholder="- [ ] 每行一项" value={batchText}
          onChange={event=>{setBatchText(event.target.value);setRows(null);}}/>
        <div className="secondaryActions"><button onClick={()=>dropped?closeAdd():setBatch(false)}>取消</button>
          <button className="secondaryPrimary" disabled={!batchText.trim()} onClick={()=>setRows(preview(batchText))}>预览</button></div></>}
        {rows && <><small>已选 {rows.filter(row=>row.selected&&row.title.trim()).length} 项</small><div className="todoBatchRows">{rows.map((item,index)=><label className="todoTools" key={index}>
          <input type="checkbox" aria-label={"导入第 "+(index+1)+" 项"} checked={item.selected}
            onChange={event=>setRows(rows.map((row,i)=>i===index?{...row,selected:event.target.checked}:row))}/>
          <input aria-label={"编辑第 "+(index+1)+" 项"} value={item.title}
            onChange={event=>setRows(rows.map((row,i)=>i===index?{...row,title:event.target.value}:row))}/>
          {item.done&&<small>已完成</small>}
        </label>)}</div><div className="secondaryControls">
          <label>整批日期 <IslandDate value={date||(view==="plan"?adjacentDay(day,1):day)} onValue={value=>setDate(value)}/></label>
          <div className="secondaryActions"><button onClick={()=>setRows(null)}>返回编辑</button><button className="secondaryPrimary" disabled={Boolean(date&&!validTaskDate(date))||!rows.some(row=>row.selected&&row.title.trim())} onClick={()=>{
            const items=rows.filter(row=>row.selected&&row.title.trim()).map(({title,done})=>({title:title.trim(),done}));
            if(store.add(items,date||(view==="plan"?adjacentDay(day,1):day))){setRows(null);setBatchText("");closeAdd();}
          }}>确认添加</button></div></div></>}
      </div>}
      {editing && <form ref={editForm} key={editing.id} className="todoEditor secondaryForm islandMotionIn" onKeyDown={event=>{if(event.key==="Escape"&&!event.nativeEvent.isComposing){event.stopPropagation();closeEdit();}}} onSubmit={event=>{
        event.preventDefault();if(editing.title.trim()&&validTaskDate(editing.date)&&store.edit(editing.id,editing.title.trim(),editing.date))closeEdit();
      }}><input autoFocus aria-label="编辑任务" value={editing.title} onChange={event=>setEditing({...editing,title:event.target.value})}/>
        <div className="secondaryControls"><IslandDate aria-label="改期" value={editing.date} onValue={value=>setEditing({...editing,date:value})}/>
        <div className="secondaryActions"><button type="button" onClick={()=>closeEdit()}>取消</button><button className="secondaryPrimary" disabled={!editing.title.trim() || !validTaskDate(editing.date)}>保存</button></div></div>
      </form>}
      {focus && <form className="todoEditor secondaryForm" onSubmit={event=>{
        event.preventDefault();const value=Number(focus.minutes);
        if(Number.isInteger(value)&&value>=1&&value<=180){start(focus.id,value);setFocus(null);}
      }}>
        <div className="todoTools focusPresets">{[15,25,45].map(value=><button type="button" key={value} aria-pressed={Number(focus.minutes)===value} onClick={()=>setFocus({...focus,minutes:String(value)})}>{value} 分钟</button>)}
        <label>自定义 <input type="number" aria-label="专注分钟" required min={1} max={180} value={focus.minutes} onChange={event=>setFocus({...focus,minutes:event.target.value})}/></label>
        </div>
        {(!Number.isInteger(Number(focus.minutes)) || Number(focus.minutes)<1 || Number(focus.minutes)>180) && <small role="status">请输入 1–180 的整数分钟。</small>}
        <div className="secondaryActions"><button type="button" onClick={()=>setFocus(null)}>取消</button><button className="secondaryPrimary" disabled={!Number.isInteger(Number(focus.minutes)) || Number(focus.minutes)<1 || Number(focus.minutes)>180}>开始专注</button></div>
      </form>}
      {!dates.length && <p className="todoEmpty todoPlanEmpty">暂无计划</p>}
      {dates.map(key=>{
        const group=tasks.filter(task=>task.date===key);
        return <section className="todoDateGroup" key={key}><div className="todoGroupHeader"><strong>{dateLabel(key)}</strong><span>{group.filter(task=>task.done).length}/{group.length}</span></div>{group.map(renderTask)}</section>;
      })}
    </>}
    {view==="records" && <>
      {records.length===0 && <p className="todoEmpty todoRecordEmpty">暂无已完成的待办</p>}
      {records.map(([date,entries])=><section className="todoDateGroup" key={date} aria-label={date}>
        <div className="todoGroupHeader"><strong>{dateLabel(date)}</strong><span>完成 {entries.length} 项</span></div>
        {entries.map(task=><div className="taskRow todoListRow todoRecordRow" key={task.id}>
          <span className="todoRecordCheck" aria-hidden="true">✓</span><span className="taskTitle" tabIndex={0} title={task.title}>{task.title}</span>
          {task.duration!==undefined && <small title="用时">{formatTime(task.duration)}</small>}
        </div>)}
      </section>)}
    </>}
    {view==="journal" && <>
      <div className="toolbar todoJournalDate">
        <button aria-label="前一天" title="前一天" onClick={()=>chooseDay(adjacentDay(archiveDay,-1))}>‹</button>
        <button aria-expanded={calendarOpen} onClick={()=>{setCalendarOpen(!calendarOpen);}}>{dateLabel(archiveDay)} ▾</button>
        <button aria-label="后一天" title="后一天" disabled={archiveDay>=day} onClick={()=>chooseDay(adjacentDay(archiveDay,1))}>›</button>
      </div>
      {calendarOpen && <CalendarGrid key={archiveDay} value={archiveDay} max={day} marked={key=>Boolean(journalNote(key).trim())} onValue={chooseDay}/>}
      {archiveDay<day && <button className="todoBackToday" onClick={()=>chooseDay(day)}>回到今天</button>}
      <div className="todoEditor journalEditor">
        <textarea aria-label={archiveDay+" 日记"} placeholder="写日记…" value={journalNote(archiveDay)} onChange={event=>store.note(archiveDay,event.target.value)}/>
      </div>
    </>}
    {view==="journal" && Object.entries(store.noteDrafts).map(([key,text])=><button key={key} onClick={()=>store.note(key,text)}>重试保存 {key} 笔记</button>)}
    {feedback&&<small role="status">{feedback}</small>}
    {store.error&&<small role="alert">{store.error}</small>}
    </div></div>
    {actions && <div ref={menu} popover="auto" className="todoActionMenu" aria-label="待办操作" onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();dismissMenu();}}}>
      <button onClick={()=>{setEditing({...actions.task});setActions(null);}}>编辑／改期</button>
      {!actions.task.done && <><button disabled={store.timer?.taskId===actions.task.id} onClick={()=>{start(actions.task.id);dismissMenu();}}>开始计时</button>
      <button onClick={()=>{setFocus({id:actions.task.id,minutes:String(actions.task.focusMinutes??25)});setActions(null);}}>开始专注</button></>}
      <button onClick={()=>{
        const buttons=[...workspace.current!.querySelectorAll<HTMLButtonElement>(".todoMore")];
        const index=buttons.indexOf(actions.anchor);
        (buttons[index+1]??buttons[index-1]??addButton.current)?.focus();
        store.remove(actions.task.id);setActions(null);
      }}>删除</button>
    </div>}
  </section>;
});
