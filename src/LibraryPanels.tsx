import {diagnostic} from "./diagnostics";
import {ShelfName} from "./ShelfName";
import {SHELF_TILE_LIMIT,shelfSize,shelfWindow} from "./shelfPresentation";
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

type Preferences={record:boolean;images:boolean;limit:number};
type Clip={id:number;preview:string|null;note:string;pinned:boolean;width:number;height:number};
type Shelf={id:number;name:string;path:string;pinned:boolean;is_dir:boolean|null;size_bytes:number|null;status:"ready"|"missing"|"offline"|"checking"};
type ClipList={recording:boolean;rows:Clip[]};
const fallback:Preferences={record:false,images:true,limit:200};
const readPreferences=()=>invoke<Preferences>("library_preferences");
const writePreferences=(preferences:Preferences)=>invoke("library_set_preferences",{preferences});

function usePolling<T>(initial:T, command:string, query?:string, onData?:(data:T)=>void) {
  const [data,setData]=useState(initial);
  const [error,setError]=useState("");
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    if(!isTauri()) return;
    let active=true, timer=0;
    async function load() {
      try {
        const result=await invoke<T>(command,query===undefined?{}:{query});
        if(active){setData(result);setError("");onData?.(result);}
      } catch(error){if(active)setError(String(error));}
      finally {if(active)timer=window.setTimeout(load,1000);}
    }
    timer=window.setTimeout(load,query ? 120 : 0);
    return ()=>{active=false;clearTimeout(timer);};
  },[command,query,revision,onData]);
  return {data,error,refresh:()=>refresh(value=>value+1)};
}

function VirtualRows<T extends {id:number}>({rows,height,reset,render}:{
  rows:T[];height:number;reset:string;render:(row:T)=>ReactNode;
}) {
  const scroll=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState({top:0,height:180});
  useEffect(()=>{
    const node=scroll.current;
    if(!node)return;
    const resize=new ResizeObserver(()=>setPosition({top:node.scrollTop,height:node.clientHeight}));
    resize.observe(node);
    return ()=>resize.disconnect();
  },[]);
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0;},[reset]);
  const first=Math.min(Math.max(0,rows.length-1),Math.max(0,Math.floor(position.top/height)-3));
  const end=Math.min(rows.length,Math.ceil((position.top+position.height)/height)+3);
  return <div className="libraryScroll islandListScrollbar" ref={scroll} onScroll={event=>setPosition({top:event.currentTarget.scrollTop,height:event.currentTarget.clientHeight})} onFocusCapture={event=>{
    if(!(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible"))return;
    const node=event.currentTarget, row=event.target.closest(".libraryVirtualRow");
    if(!row || node.scrollHeight-node.scrollTop-node.clientHeight<=1)return;
    const bounds=node.getBoundingClientRect(), rowBounds=row.getBoundingClientRect();
    const scale=node.offsetHeight ? bounds.height/node.offsetHeight : 1;
    if(scale<=0)return;
    const bottom=bounds.top+(node.clientTop+node.clientHeight)*scale;
    const push=(rowBounds.bottom-bottom)/scale+18;
    if(push>0)node.scrollTop+=Math.ceil(push);
  }}>
    <div className="libraryRows" style={{
      height:rows.length*height,
      maskImage:rows.length*height-position.top-position.height>1 && position.height>0
        ? "linear-gradient(to bottom, #000 "+Math.max(position.top,position.top+position.height-16)+"px, transparent "+(position.top+position.height)+"px)"
        : undefined,
    }}>
      {rows.slice(first,end).map((row,index)=><div key={row.id} className="libraryVirtualRow"
        style={{height,transform:"translateY("+((first+index)*height)+"px)"}}>{render(row)}</div>)}
    </div>
  </div>;
}

function ShelfActionIcon({kind,size=14}:{size?:number;kind:"copy"|"pin"|"reveal"|"remove"}) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind==="copy"?<><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M12 7V3H3v9h4"/></>:kind==="pin"?<path d="m7 3 6 0-1 5 3 3H5l3-3-1-5Zm3 8v6"/>:kind==="reveal"?<path d="M2 6V4h6l2 2h8v10H2V6Zm0 3h16"/>:<path d="m5 5 10 10M15 5 5 15"/>}
  </svg>;
}
function ShelfVirtualRows({rows,reset,render}:{rows:Shelf[];reset:string;render:(row:Shelf)=>ReactNode}) {
  const scroll=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState({top:0,height:180});
  useEffect(()=>{const node=scroll.current;if(!node)return;const resize=new ResizeObserver(()=>setPosition({top:node.scrollTop,height:node.clientHeight}));resize.observe(node);return ()=>resize.disconnect();},[]);
  useEffect(()=>{if(scroll.current){scroll.current.scrollTop=0;setPosition({top:0,height:scroll.current.clientHeight});}},[reset]);
  const {first,end,total}=shelfWindow(rows.length,position.top,position.height);
  return <div className="libraryScroll islandListScrollbar shelfScroll" ref={scroll} role="listbox" aria-label="中转文件" aria-multiselectable="true"
    onScroll={event=>setPosition({top:event.currentTarget.scrollTop,height:event.currentTarget.clientHeight})}>
    <div className="libraryRows" style={{height:total*54}}>
      {Array.from({length:end-first},(_,index)=>{const rowIndex=first+index;return <div className="shelfVirtualPair" key={rowIndex} style={{transform:"translateY("+rowIndex*54+"px)"}}>
        {rows.slice(rowIndex*2,rowIndex*2+2).map(render)}
      </div>;})}
    </div>
  </div>;
}

function ClipIcon({kind}:{kind:"text"|"image"|"rename"|"star"|"delete"}) {
  const paths={text:"M5 2h7l4 4v12H5z M12 2v5h4 M8 10h5 M8 14h5",image:"M3 4h14v12H3z M3 13l4-4 4 4 2-2 4 4 M13 7h.1",rename:"m4 13 9-9 3 3-9 9-4 1z M11 6l3 3",star:"m10 2 2.4 5 5.6.8-4 4 .9 5.6-4.9-2.7-4.9 2.7.9-5.6-4-4 5.6-.8z",delete:"M3 5h14 M7 5V3h6v2 M5 5l1 12h8l1-12 M8 8v5 M12 8v5"};
  return <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]}/></svg>;
}

function Thumbnail({id}:{id:number}) {
  const [src,setSrc]=useState("");
  useEffect(()=>{
    let active=true,url="";
    void invoke<ArrayBuffer>("library_thumb",{id}).then(bytes=>{
      if(active){url=URL.createObjectURL(new Blob([bytes],{type:"image/png"}));setSrc(url);}
    }).catch(()=>{});
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[id]);
  return src?<img src={src} alt="" onError={()=>setSrc("")}/>:<ClipIcon kind="image"/>;
}

export function ClipboardPanel() {
  const [query,setQuery]=useState("");
  const [feedback,setFeedback]=useState("");
  const [note,setNote]=useState<{id:number;value:string}|null>(null);
  const [busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const view=usePolling<ClipList>({recording:false,rows:[]},"library_clips",query);
  const action=async(id:number,action:string,value?:string)=>{
    try{
      await invoke("library_clip_action",{id,action,note:value??null});
      setFeedback(action==="copy"?"已复制":"");
      if(action==="note")setNote(null);
      view.refresh();
    }catch(error){setFeedback(String(error));}
  };
  async function enable() {
    setBusy(true);
    try{await writePreferences({...await readPreferences(),record:true});view.refresh();}
    catch(error){setFeedback(String(error));}
    finally{setBusy(false);}
  }
  return <>
    <div className="toolbar libraryToolbar clipToolbar"><strong>剪贴板历史</strong>
      <input type="search" aria-label="搜索剪贴板" placeholder="搜索内容或名称" value={query} onChange={event=>setQuery(event.target.value)}/>
    </div>
    {!view.data.recording && <div className="row muted">剪贴板记录已关闭
      <button disabled={busy || !isTauri()} onClick={()=>void enable()}>开启记录</button>
    </div>}
    {note && <form className="toolbar libraryToolbar clipRename" onSubmit={async event=>{
      event.preventDefault();
      if(saving)return;
      setSaving(true);
      try { await action(note.id,"note",note.value.trim()); }
      finally { setSaving(false); }
    }} onKeyDown={event=>{if(event.key==="Escape" && !event.nativeEvent.isComposing && !saving){event.preventDefault();event.stopPropagation();setNote(null);}}}>
      <input key={note.id} aria-label="条目名称" placeholder="输入名称" maxLength={180} value={note.value} readOnly={saving}
        autoFocus onChange={event=>setNote({...note,value:event.target.value})}/>
      <div className="secondaryActions"><button type="button" disabled={saving} onClick={()=>setNote(null)}>取消</button><button type="submit" className="secondaryPrimary" disabled={saving}>保存</button></div>
    </form>}
    {view.data.rows.length ? <VirtualRows rows={view.data.rows} height={56} reset={query} render={row=>{
      const title=row.note || row.preview || "图片";
      const subtitle=row.preview===null?(row.width && row.height?row.width+" × "+row.height:""):row.note?row.preview:"";
      const star=row.pinned?"取消收藏":"收藏";
      return <div className="clipRow">
        <div className="libraryThumb">{row.preview===null?<Thumbnail id={row.id}/>:<ClipIcon kind="text"/>}</div>
        <div className="libraryLabels">
          <strong title={title}>{title}</strong>
          {subtitle && <small title={subtitle}>{subtitle}</small>}
        </div>
        <div className="clipActions">
          <button type="button" title="复制" aria-label="复制" onClick={()=>void action(row.id,"copy")}><ShelfActionIcon kind="copy" size={16}/></button>
          <button type="button" title={star} aria-label={star} aria-pressed={row.pinned} onClick={()=>void action(row.id,"pin")}><ClipIcon kind="star"/></button>
          <button type="button" title="重命名" aria-label="重命名" disabled={saving} onClick={()=>setNote({id:row.id,value:row.note??""})}><ClipIcon kind="rename"/></button>
          <button type="button" title="删除条目" aria-label="删除条目" onClick={()=>void action(row.id,"remove")}><ClipIcon kind="delete"/></button>
        </div>
      </div>;
    }}/> : <small className="muted">{query?"没有匹配的记录":"暂无记录"}</small>}
    {(feedback || view.error) && <small role="status">{feedback || view.error}</small>}
  </>;
}

const key=(value:string)=>value.replaceAll("/","\\").toLowerCase();
const statusText={ready:"",checking:"检查中",missing:"已失效",offline:"无法访问"};

function ShelfArtwork({row}: {row:Shelf}) {
  const edge=useId();
  const [preview,setPreview]=useState("");
  useEffect(()=>{
    setPreview("");
    if(!isTauri() || row.is_dir===true || row.status!=="ready")return;
    let active=true,url="";
    async function load() {
      let bytes:ArrayBuffer|undefined;
      if(/\.(png|jpe?g)$/i.test(row.name))try{bytes=await invoke<ArrayBuffer>("library_shelf_preview",{id:row.id});}catch{}
      if(!bytes?.byteLength)try{bytes=await invoke<ArrayBuffer>("library_shelf_icon",{id:row.id});}catch{}
      if(active && bytes?.byteLength){url=URL.createObjectURL(new Blob([bytes],{type:"image/png"}));setPreview(url);}
    }
    void load();
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[row.id,row.name,row.is_dir,row.status]);
  if(preview && row.status==="ready")return <img className="shelfArtwork" src={preview} alt="" draggable={false} onError={()=>setPreview("")}/>;
  if(row.is_dir)return <svg className="shelfArtwork" viewBox="0 0 44 44" aria-hidden="true">
    <defs><linearGradient id={edge} x2="0" y2="1">
      <stop stopColor="#fff" stopOpacity=".98"/><stop offset=".5" stopColor="#b5e6ff" stopOpacity=".38"/>
      <stop offset="1" stopColor="#e6f7ff" stopOpacity=".84"/>
    </linearGradient></defs>
    <path d="M5 12a5 5 0 0 1 5-5h7l5 4h12a5 5 0 0 1 5 5v17a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5Z"
      fill="#aadfff" fillOpacity=".09" stroke={"url(#"+edge+")"} strokeWidth="2.7"/>
    <rect x="7.1" y="14.3" width="29.8" height="21.5" rx="3.3" fill="none" stroke="#e1f5ff" strokeOpacity=".45"/>
    <path d="M10 9h6.5l5.3 4.1H33M10 36.3h14" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth=".8" strokeLinecap="round"/>
  </svg>;
  const extension=row.name.split(".").pop()?.toLowerCase()??"";
  const detail=/^(mp4|mkv|mov|avi|webm)$/.test(extension)?"M18 21v10l9-5Z":/^(mp3|wav|flac|m4a|ogg)$/.test(extension)?"M24 19v10m0-10 6-2v10m-6-7 6-2M24 29c0 4-6 4-6 1 0-3 6-4 6-1Zm6-2c0 4-6 4-6 1 0-3 6-4 6-1Z":/^(zip|rar|7z|gz)$/.test(extension)?"M21 17h4m-4 4h4m-4 4h4m-4 4h4m-4 4h4":/^(exe|lnk|msi)$/.test(extension)?"M15 20h14v12H15Zm0 3h14":/^(png|jpe?g|gif|webp|bmp)$/.test(extension)?"M15 20h14v12H15Zm0 10 5-5 4 4 2-3 3 4":/^(js|ts|tsx|rs|py|json|html|css)$/.test(extension)?"m19 21-4 5 4 5m7-10 4 5-4 5m-3-11-2 12":"M16 23h11m-11 5h8";
  return <svg className="shelfArtwork" viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="#edf6ff" strokeWidth="1.5" strokeLinejoin="round">
    <path d="M12 6h14l7 7v24a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" fill="#eef7ff" fillOpacity=".06"/>
    <path d="M25 6v8h8"/><path d={detail} strokeLinecap="round"/>
  </svg>;
}

export function ShelfPanel({dropping,revision,onItems,holdList}:{dropping:boolean;revision:number;onItems:(count:number)=>void;holdList:boolean}) {
  const [query,setQuery]=useState("");
  const [selection,setSelection]=useState<number[]>([]);
  const [feedback,setFeedback]=useState("");
  const anchor=useRef<number|null>(null);
  const pointer=useRef<{x:number;y:number;ids:number[]}|null>(null);
  const reportItems=useCallback((items:Shelf[])=>onItems(items.length),[onItems]);
  const view=usePolling<Shelf[]>([],"library_shelf",undefined,reportItems);
  useEffect(()=>{view.refresh();},[revision]);
  const rows=view.data.filter(row=>key(row.path).includes(key(query.trim())));
  const selected=selection.filter(id=>rows.some(row=>row.id===id));
  const available=(row:Shelf)=>row.status==="ready" || row.status==="checking";
  const usable=(ids:number[])=>ids.filter(id=>rows.some(row=>row.id===id && available(row)));
  async function action(ids:number[],action:string) {
    if(!ids.length)return;
    try{
      const message=await invoke<string|null>("library_shelf_action",{ids,action});
      diagnostic("shelf_ok");
      setFeedback(action==="copy"?"已复制文件":message ?? "");
      if(action==="remove")setSelection(value=>value.filter(id=>!ids.includes(id)));
      if(action==="remove" || action==="pin")view.refresh();
    }catch(error){diagnostic("shelf_error");setFeedback(String(error));}
  }
  function down(event:PointerEvent<HTMLDivElement>,row:Shelf) {
    if(event.button!==0 || (event.target as Element).closest("button"))return;
    const start=rows.findIndex(item=>item.id===anchor.current),end=rows.findIndex(item=>item.id===row.id);
    let next=[row.id];
    if(event.shiftKey && start>=0)next=rows.slice(Math.min(start,end),Math.max(start,end)+1).map(item=>item.id);
    else if(event.ctrlKey || event.metaKey)next=selected.includes(row.id)?selected.filter(id=>id!==row.id):[...selected,row.id];
    else if(selected.includes(row.id))next=selected;
    if(!event.shiftKey)anchor.current=row.id;
    setSelection(next);
    if(next.includes(row.id)){
      pointer.current={x:event.clientX,y:event.clientY,ids:next};
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }
  function move(event:PointerEvent<HTMLDivElement>) {
    const start=pointer.current;
    if(!start || !(event.buttons&1) || Math.hypot(event.clientX-start.x,event.clientY-start.y)<5)return;
    pointer.current=null;
    void action(start.ids,"drag");
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  }
  const cards = !holdList && !query.trim() && view.data.length <= SHELF_TILE_LIMIT;
  function renderShelfItem(row: Shelf, card: boolean) {
    return (
      <div key={row.id} className={(card?"shelfCard ":"shelfCompact ")+"shelfRow"+(selected.includes(row.id)?" selected":"")} onPointerDown={event=>down(event,row)}
        onPointerMove={move} onPointerUp={()=>{pointer.current=null;}} onPointerCancel={()=>{pointer.current=null;}}
        tabIndex={0} role="option" aria-selected={selected.includes(row.id)} aria-label={row.name+"，"+row.path}
        onKeyDown={event=>{if(event.target!==event.currentTarget)return;if(event.key==="Enter" && available(row)){event.preventDefault();void action([row.id],"open");}if(event.key===" "){event.preventDefault();setSelection(current=>event.ctrlKey?(current.includes(row.id)?current.filter(id=>id!==row.id):[...current,row.id]):[row.id]);anchor.current=row.id;}}}
        onDoubleClick={event=>{if(!(event.target as Element).closest("button")&&available(row))void action([row.id],"open");}}>
        <ShelfArtwork row={row}/>
        <div className="libraryLabels"><ShelfName name={row.name} isDir={row.is_dir===true} path={row.path}/><small>{statusText[row.status] || (row.is_dir?"文件夹":shelfSize(row.size_bytes))}</small></div>
        <span className="shelfPathTooltip" role="tooltip">{row.path}</span>
        <div className="toolActions">
          <button disabled={!available(row)} title="复制" aria-label="复制文件" onClick={()=>void action([row.id],"copy")}><ShelfActionIcon kind="copy"/></button>
          <button disabled={!available(row)} title="在文件夹中显示" aria-label="在文件夹中显示" onClick={()=>void action([row.id],"reveal")}><ShelfActionIcon kind="reveal"/></button>
          <button title={row.pinned?"取消置顶":"置顶"} aria-label={row.pinned?"取消置顶":"置顶"} aria-pressed={row.pinned} onClick={()=>void action([row.id],"pin")}><ShelfActionIcon kind="pin"/></button>
          <button title="移除条目" aria-label="移除条目" onClick={()=>void action([row.id],"remove")}><ShelfActionIcon kind="remove"/></button>
        </div>
      </div>
    );
  }
  return <>
    <div className="toolbar libraryToolbar shelfToolbar"><strong>文件中转</strong>
      <input type="search" aria-label="搜索文件" placeholder="搜索文件名或路径" value={query} onChange={event=>setQuery(event.target.value)}/>
    </div>
    {dropping && <div className="row shelfDrop" role="status">松手加入中转站</div>}
    {selected.length>1 && <div className="toolbar libraryToolbar">
      <small>已选 {selected.length} 项</small>
      <button disabled={!usable(selected).length} onClick={()=>void action(usable(selected),"copy")}>批量复制</button>
      <button onClick={()=>void action(selected,"remove")}>移除所选</button>
    </div>}
    {rows.length ? cards ? <div className="shelfCards" role="listbox" aria-label="中转文件" aria-multiselectable="true">
      {rows.map(row => renderShelfItem(row, true))}
      {rows.length < SHELF_TILE_LIMIT && <div className="shelfAddSlot" aria-label="拖入更多文件" title="拖入更多文件">＋</div>}
    </div> : <ShelfVirtualRows rows={rows} reset={query} render={row=>renderShelfItem(row,false)}/>
      : <small className="muted">{query?"没有匹配的文件":"把文件或文件夹拖到岛上"}</small>}
    {(feedback || view.error) && <small role="status">{feedback||view.error}</small>}
  </>;
}

export function LibrarySettings() {
  const [preferences,setPreferences]=useState(fallback);
  const [limit,setLimit]=useState("200");
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!isTauri())return;
    void readPreferences().then(value=>{setPreferences(value);setLimit(String(value.limit));})
      .catch(error=>setError(String(error))).finally(()=>setBusy(false));
  },[]);
  async function change(next:Preferences) {
    setBusy(true);
    try{await writePreferences(next);setPreferences(next);setLimit(String(next.limit));setError("");}
    catch(error){setError(String(error));}
    finally{setBusy(false);}
  }
  return <><section className="settingsGroup">
    <h2>剪贴板历史</h2>
    <div className="settingsCard">
      <label className="settingsRow">记录剪贴板<input className="settingsSwitch" type="checkbox" checked={preferences.record}
        disabled={busy} onChange={event=>void change({...preferences,record:event.target.checked})}/></label>
      <label className="settingsRow">记录图片<input className="settingsSwitch" type="checkbox" checked={preferences.images}
        disabled={busy} onChange={event=>void change({...preferences,images:event.target.checked})}/></label>
      <form className="settingsRow" onSubmit={event=>{
        event.preventDefault();
        if(limit.trim() && Number.isFinite(Number(limit))) void change({...preferences,limit:Math.min(500,Math.max(10,Math.round(Number(limit))))});
      }}>
        <label htmlFor="history-size">普通历史上限</label>
        <div className="toolActions"><input id="history-size" type="number" min={10} max={500} value={limit}
          disabled={busy} onChange={event=>setLimit(event.target.value)}/><button disabled={busy || limit===String(preferences.limit)}>保存</button></div>
      </form>
      {error && <p className="settingsRow" role="alert">{error}</p>}
    </div>
  </section><section className="settingsGroup">
    <h2>文件中转</h2>
    <div className="settingsCard"><div className="settingsRow settingsRowCopy">
      <span>中转文件</span><small>将文件拖到小岛后，可在文件中转页打开所在位置。移除中转条目会保留原文件。</small>
    </div></div>
  </section></>;
}
