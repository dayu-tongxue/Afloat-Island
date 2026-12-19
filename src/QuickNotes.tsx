import type {Job,Receipt} from "./dropQueue";
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

type Block={text:string}|{image:Blob};
type Note={id:string;plugin:string;updated:number;blocks:Block[]};
type QuickNoteDrop={text:string;x:number;y:number};
let database:Promise<IDBDatabase>|undefined;
function openDatabase() {
  if(database)return database;
  database=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open("island-plugin-data",1);
    request.onupgradeneeded=()=>{
      const store=request.result.createObjectStore("notes",{keyPath:["plugin","id"]});
      store.createIndex("plugin","plugin");
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  }).catch(error=>{database=undefined;throw error;});
  return database;
}
async function loadNotes(plugin:string):Promise<Note[]> {
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const request=db.transaction("notes").objectStore("notes").index("plugin").getAll(plugin);
    request.onsuccess=()=>resolve((request.result as Note[]).sort((a,b)=>b.updated-a.updated));
    request.onerror=()=>reject(request.error);
  });
}
async function saveNotes(plugin:string,changes:Map<string,Note|null>) {
  const db=await openDatabase();
  return new Promise<void>((resolve,reject)=>{
    const transaction=db.transaction("notes","readwrite");
    const store=transaction.objectStore("notes");
    transaction.oncomplete=()=>resolve();
    transaction.onabort=()=>reject(transaction.error);
    for(const [id,note] of changes) {
      if(note)store.put(note);
      else store.delete([plugin,id]);
    }
  });
}

function currentRange(root:HTMLElement) {
  const selection=getSelection();
  if(selection?.rangeCount) {
    const range=selection.getRangeAt(0);
    if(root.contains(range.startContainer) && root.contains(range.endContainer))return range.cloneRange();
  }
  const range=document.createRange();
  range.selectNodeContents(root);range.collapse(false);
  return range;
}
function insert(range:Range,node:Node) {
  const cursor=node.nodeType===Node.DOCUMENT_FRAGMENT_NODE ? node.lastChild : node;
  if(!cursor)return;
  range.deleteContents();range.insertNode(node);range.setStartAfter(cursor);range.collapse(true);
  const selection=getSelection();
  selection?.removeAllRanges();selection?.addRange(range);
}
function title(note:Note) {
  return note.blocks.flatMap(block=>"text" in block?[block.text.trim()]:[]).find(Boolean)?.split("\n")[0]
    || (note.blocks.some(block=>"image" in block)?"图片笔记":"空白笔记");
}

function NoteThumbnail({blob}:{blob?:Blob}) {
  const [url,setUrl]=useState("");
  useEffect(()=>{
    if(!blob)return;
    const next=URL.createObjectURL(blob);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[blob]);
  return <span className="libraryThumb" aria-hidden="true">{blob
    ? url && <img src={url} alt=""/>
    : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6" strokeLinejoin="round" strokeLinecap="round"/></svg>}</span>;
}

export function QuickNotes({plugin,name,active,drop,consumeDrop,queueText}:{plugin:string;name:string;active:boolean;drop?:Job|null;consumeDrop?:Receipt;queueText:(text:string)=>void}) {
  const [notes,setNotes]=useState<Note[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [loaded,setLoaded]=useState(false);
  const [reopen,setReopen]=useState(0);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [preview,setPreview]=useState("");
  const editor=useRef<HTMLDivElement>(null);
  const section=useRef<HTMLElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const rows=useRef<HTMLDivElement>(null);
  const add=useRef<HTMLButtonElement>(null);
  const scrollTop=useRef(0);
  const returnFocus=useRef<string|null>(null);
  const previewTrigger=useRef<HTMLElement|null>(null);

  const images=useRef(new Map<string,{blob:Blob;url:string}>());
  const changes=useRef(new Map<string,Note|null>());
  const timeout=useRef(0);
  const savingDrop=useRef<Job|null>(null);
  const working=useRef(false);
  const requested=useRef(false);
  const latestDrop=useRef<(drop:QuickNoteDrop)=>void>(()=>{});
  const activeNote=notes.find(note=>note.id===selected);
  const activeNoteRef=useRef(activeNote);
  activeNoteRef.current=activeNote;

  async function flush() {
    clearTimeout(timeout.current);
    if(working.current){requested.current=true;return;}
    if(!changes.current.size)return;
    working.current=true;
    const batch=new Map(changes.current);
    try{
      await saveNotes(plugin,batch);
      const job=savingDrop.current;
      if(job&&batch.has(job.id)){savingDrop.current=null;consumeDrop?.(job);}
      for(const [id,note] of batch)if(changes.current.get(id)===note)changes.current.delete(id);
      setError("");
      if(!changes.current.size)setMessage("已保存");
    }catch{
      const job=savingDrop.current;
      if(job&&batch.has(job.id)){
        savingDrop.current=null;
        changes.current.delete(job.id);
        setNotes(rows=>rows.filter(row=>row.id!==job.id));
        setSelected(value=>value===job.id?null:value);
        consumeDrop?.(job,"速记保存失败，请重试投递");
      }
      setError("未保存，内容仍在这里。");
    }
    finally{
      working.current=false;
      if(requested.current){requested.current=false;void flush();}
    }
  }

  function enqueue(id:string,note:Note|null) {
    changes.current.set(id,note);
    setMessage("保存中…");
    clearTimeout(timeout.current);
    timeout.current=window.setTimeout(()=>void flush(),320);
    setNotes(rows=>{
      const current=rows.filter(row=>row.id!==id);
      return note?[note,...current]:current;
    });
  }

  useEffect(()=>{
    if((!active&&!drop) || loaded)return;
    let cancelled=false;
    void loadNotes(plugin).then(rows=>{
      if(cancelled)return;
      setNotes(rows);setLoaded(true);setError("");
    }).catch(()=>{if(!cancelled)setError("无法加载速记，请重试。");});
    return ()=>{cancelled=true;};
  },[active,loaded,plugin,reopen,!!drop]);
  useEffect(()=>{
    if(!active){void flush();setSelected(null);setPreview("");}
    const leave=()=>{if(document.hidden)void flush();};
    document.addEventListener("visibilitychange",leave);
    return ()=>{document.removeEventListener("visibilitychange",leave);void flush();};
  },[active]);

  function makeImage(blob:Blob) {
    const id=crypto.randomUUID();
    const url=URL.createObjectURL(blob);
    images.current.set(id,{blob,url});
    const button=document.createElement("span");
    button.className="noteImage";
    button.contentEditable="false";
    button.dataset.image=id;
    const image=new Image();
    image.src=url;image.alt="笔记图片";
    image.tabIndex=0;
    image.setAttribute("role","button");
    image.setAttribute("aria-label","预览笔记图片");
    button.appendChild(image);
    for(const [action,label] of [["copy","复制图片"],["remove","删除图片"]]) {
      const control=document.createElement("button");
      control.type="button";control.dataset.action=action;control.textContent=label;
      button.appendChild(control);
    }
    return button;
  }
  useLayoutEffect(()=>{
    const root=editor.current;
    if(!root)return;
    root.replaceChildren(...(activeNoteRef.current?.blocks??[]).map(block=>"text" in block
      ? document.createTextNode(block.text) : makeImage(block.image)));
    root.focus({preventScroll:true});
    const caret=currentRange(root);
    const selection=getSelection();
    selection?.removeAllRanges();selection?.addRange(caret);
    return ()=>{
      for(const entry of images.current.values())URL.revokeObjectURL(entry.url);
      images.current.clear();
    };
  },[selected]);

  function updateListEdge() {
    const viewport=list.current, body=rows.current;
    if(!viewport || !body)return;
    const bottom=viewport.scrollTop+viewport.clientHeight;
    body.style.maskImage=viewport.scrollHeight-bottom>1
      ? `linear-gradient(to bottom, #000 ${Math.max(0,bottom-16)}px, transparent ${bottom}px)`
      : "";
  }
  useLayoutEffect(()=>{
    const viewport=list.current,body=rows.current;
    if(!active || selected || !viewport || !body)return;
    viewport.scrollTop=scrollTop.current;
    const id=returnFocus.current;
    if(id){
      returnFocus.current=null;
      const row=Array.from(body.querySelectorAll<HTMLButtonElement>("button")).find(button=>button.dataset.note===id);
      (row??add.current)?.focus({preventScroll:true});
      row?.scrollIntoView({block:"nearest"});
    }
    updateListEdge();
    const observer=new ResizeObserver(updateListEdge);
    observer.observe(viewport);observer.observe(body);
    return ()=>observer.disconnect();
  },[active,selected,loaded]);

  function openNote(id:string) {
    scrollTop.current=list.current?.scrollTop??scrollTop.current;
    setSelected(id);
  }

  function backToList(id:string) {
    returnFocus.current=id;
    setSelected(null);
    void flush();
  }

  function readBlocks(root:HTMLElement) {
    const blocks:Block[]=[];
    function text(value:string) {
      if(!value)return;
      const tail=blocks.at(-1);
      if(tail && "text" in tail)tail.text+=value;
      else blocks.push({text:value});
    }
    function walk(node:Node) {
      if(node.nodeType===Node.TEXT_NODE){text(node.textContent??"");return;}
      if(!(node instanceof HTMLElement))return;
      if(node.dataset.image){
        const blob=images.current.get(node.dataset.image)?.blob;
        if(blob)blocks.push({image:blob});
        return;
      }
      if(node.tagName==="BR"){text("\n");return;}
      if(node.tagName==="DIV" && blocks.length)text("\n");
      node.childNodes.forEach(walk);
    }
    root.childNodes.forEach(walk);
    return blocks;
  }
  function changed() {
    const root=editor.current,note=activeNoteRef.current;
    if(root && note) {
      const next={...note,updated:Date.now(),blocks:readBlocks(root)};
      activeNoteRef.current=next;
      enqueue(note.id,next);
    }
  }
  function create(text="") {
    const id=crypto.randomUUID();
    enqueue(id,{id,plugin,updated:Date.now(),blocks:text?[{text}]:[]});
    openNote(id);
  }
  useEffect(()=>{
    if(!drop){savingDrop.current=null;return;}
    if(!loaded||savingDrop.current===drop)return;
    if(!changes.current.has(drop.id)&&notes.some(row=>row.id===drop.id)){
      consumeDrop?.(drop);return;
    }
    savingDrop.current=drop;
    if(!changes.current.has(drop.id)){
      enqueue(drop.id,{id:drop.id,plugin,updated:Date.now(),blocks:[{text:drop.text}]});
      if(active)openNote(drop.id);
    }
    void flush();
  },[loaded,drop]);
  function dropText(text:string,x:number,y:number) {
    if(!text)return;
    if(!loaded){queueText(text);return;}
    const root=editor.current;
    const hit=document.elementFromPoint(x,y);
    if(root && hit && root.contains(hit)) {
      const at=document.caretRangeFromPoint(x,y);
      root.focus();
      insert(at && root.contains(at.startContainer) ? at : currentRange(root),document.createTextNode(text));
      changed();
    } else queueText(text);
  }
  latestDrop.current=({text,x,y})=>{if(active)dropText(text,x,y);};
  useEffect(()=>{
    const target=section.current;
    if(!active || !target)return;
    const handle=(event:Event)=>latestDrop.current((event as CustomEvent<QuickNoteDrop>).detail);
    target.addEventListener("island-quick-note-drop",handle);
    return ()=>target.removeEventListener("island-quick-note-drop",handle);
  },[active]);
  function dropEvent(event:DragEvent) {
    if(event.dataTransfer.files.length || !event.dataTransfer.types.includes("text/plain"))return;
    event.preventDefault();
    event.stopPropagation();
    dropText(event.dataTransfer.getData("text/plain"),event.clientX,event.clientY);
  }

  async function paste(event:ClipboardEvent<HTMLDivElement>) {
    const candidates=[...event.clipboardData.items].filter(item=>item.kind==="file" && item.type.startsWith("image/"));
    const text=event.clipboardData.getData("text/plain");
    event.preventDefault();
    const root=event.currentTarget;
    const range=currentRange(root);
    if(!candidates.length){insert(range,document.createTextNode(text));changed();return;}
    const id=activeNoteRef.current?.id;
    const files=candidates.map(item=>item.getAsFile()).filter((file):file is File=>!!file);
    const approved:Blob[]=[];
    for(const file of files){
      try{
        if(file.size>16_000_000)throw new Error();
        const bitmap=await createImageBitmap(file);
        const safe=bitmap.width<=8192 && bitmap.height<=8192 && bitmap.width*bitmap.height<=24_000_000;
        bitmap.close();
        if(!safe)throw new Error();
        approved.push(file);
      }catch{setMessage("有图片无法读取或超出大小限制");}
    }
    if(activeNoteRef.current?.id!==id || !root.isConnected || !root.contains(range.startContainer))return;
    if(!approved.length && !text)return;
    const fragment=document.createDocumentFragment();
    if(text)fragment.append(document.createTextNode(text));
    for(const file of approved)fragment.append(makeImage(file),document.createTextNode("\n"));
    insert(range,fragment);changed();
  }

  async function copyImage(id:string) {
    const blob=images.current.get(id)?.blob;
    if(!blob)return;
    try{
      const bitmap=await createImageBitmap(blob);
      const canvas=document.createElement("canvas");
      canvas.width=bitmap.width;canvas.height=bitmap.height;
      canvas.getContext("2d")!.drawImage(bitmap,0,0);bitmap.close();
      const value=canvas.toDataURL("image/png").split(",")[1];
      if(isTauri())await invoke("plugin_copy_image",{png:value});
      else{
        const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
        if(!png)throw Error();
        await navigator.clipboard.write([new ClipboardItem({"image/png":png})]);
      }
      setMessage("图片已复制");
    }catch{setMessage("复制图片失败");}
  }
  function removeNote() {
    if(!activeNote)return;
    enqueue(activeNote.id,null);
    backToList(notes.find(note=>note.id!==activeNote.id)?.id??activeNote.id);
  }
  function showPreview(image:HTMLElement) {
    const id=image.closest<HTMLElement>("[data-image]")?.dataset.image;
    const url=id && images.current.get(id)?.url;
    if(!url)return;
    previewTrigger.current=image;
    setPreview(url);
  }
  function closePreview() {
    setPreview("");
  }
  useLayoutEffect(()=>{
    if(preview || !previewTrigger.current)return;
    previewTrigger.current.focus({preventScroll:true});
    previewTrigger.current=null;
  },[preview]);
  function copyText() {
    if(!activeNote)return;
    const text=activeNote.blocks.flatMap(block=>"text" in block?[block.text]:[]).join("");
    void navigator.clipboard.writeText(text).then(()=>setMessage("文字已复制"),()=>setMessage("复制失败"));
  }

  return <section ref={section} hidden={!active} className="page quickNotes"
    onDragOver={event=>{if(!event.dataTransfer.types.includes("Files") && event.dataTransfer.types.includes("text/plain"))event.preventDefault();}}
    onDrop={dropEvent}>
    <div className="toolbar libraryToolbar quickNotesToolbar" inert={Boolean(preview)}>
      {activeNote && <button type="button" className="quickNotesIcon" title="返回笔记列表" aria-label="返回笔记列表" onClick={()=>backToList(activeNote.id)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"/></svg>
      </button>}
      <strong title={activeNote?title(activeNote):undefined}>{activeNote?title(activeNote):name}</strong>
      <span className="quickNotesStatus" role={error?"alert":"status"} title={error||message}>{error||message}</span>
      {error && <button type="button" onClick={()=>loaded?void flush():setReopen(value=>value+1)}>重试</button>}
      {activeNote ? <>
        <button type="button" className="quickNotesIcon" title="复制文字" aria-label="复制文字" onClick={copyText}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M8 8h12v13H8zM16 5V3H4v14h1"/></svg>
        </button>
        <button type="button" className="quickNotesIcon" title="删除笔记" aria-label="删除笔记" onClick={removeNote}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/></svg>
        </button>
      </> : <button type="button" ref={add} className="quickNotesIcon quickNotesAdd" title="新建笔记" aria-label="新建笔记" disabled={!loaded} onClick={()=>create()}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>
      </button>}
    </div>
    {activeNote ?
      <div ref={editor} className="noteEditor" contentEditable="plaintext-only" suppressContentEditableWarning
        aria-label="编辑笔记" role="textbox" aria-multiline="true" inert={Boolean(preview)}
        onInput={changed} onPaste={event=>void paste(event)}
        onKeyDown={event=>{
          if((event.target as Element).matches("img[role=button]") && (event.key==="Enter" || event.key===" ")){
            event.preventDefault();showPreview(event.target as HTMLElement);return;
          }
          if(event.key==="Enter" && !event.nativeEvent.isComposing && !(event.target as Element).closest("button")){
            event.preventDefault();insert(currentRange(event.currentTarget),document.createTextNode("\n"));changed();
          }
        }}
        onDoubleClick={event=>{
          if((event.target as Element).matches("img[role=button]"))showPreview(event.target as HTMLElement);
        }}
        onClick={event=>{
          const button=(event.target as Element).closest<HTMLElement>("[data-action]");
          const node=button?.closest<HTMLElement>("[data-image]"),id=node?.dataset.image;
          if(!button || !id || !node)return;
          event.preventDefault();
          if(button.dataset.action==="copy")void copyImage(id);
          else{
            if(preview===images.current.get(id)?.url)setPreview("");
            const url=images.current.get(id)?.url;
            if(url)URL.revokeObjectURL(url);
            images.current.delete(id);node.remove();changed();
          }
        }}/> : <div ref={list} className="libraryScroll islandListScrollbar quickNotesList" onScroll={updateListEdge}>
      <div ref={rows} className="quickNotesRows">
        {notes.map(note=><button type="button" key={note.id} data-note={note.id} className="clipRow quickNotesRow"
          onClick={()=>openNote(note.id)}>
          <NoteThumbnail blob={note.blocks.find(block=>"image" in block)?.image}/>
          <span className="libraryLabels"><strong title={title(note)}>{title(note)}</strong>
            <small>{new Date(note.updated).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"})}</small></span>
        </button>)}
        {!notes.length && <div className="quickNotesEmpty">
          {loaded ? <><strong>还没有笔记</strong><small>拖入文字，或点＋新建</small></> : !error && <small role="status">正在加载笔记…</small>}
        </div>}
      </div>
    </div>}
    {preview && <div className="notePreview" role="dialog" aria-modal="true" aria-label="图片预览" onKeyDown={event=>{
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();closePreview();}
      if(event.key==="Tab")event.preventDefault();
    }}>
      <img src={preview} alt="笔记原图"/><button autoFocus onClick={closePreview}>关闭</button>
    </div>}
  </section>;
}


