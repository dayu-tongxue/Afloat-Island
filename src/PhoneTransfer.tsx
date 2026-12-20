import {invoke} from "@tauri-apps/api/core";
import {useEffect,useState,useRef} from "react";
import {reportPluginHealth} from "./pluginHealth";
import {pairingQr} from "./pairingQr";

type TransferProgress={sent:number;total:number;completed:number;info:string;busy:boolean;sequence:number;filename:string;elapsed_ms:number;finished_ms:number|null;offer_id:number|null};
type Session={url:string;state:"waiting"|"confirm"|"connected"|"expired";peer:string|null;incoming:TransferProgress;outgoing:TransferProgress;offers:{id:number;name:string;size:number;state:"waiting"|"downloading"|"sent"|"failed"}[]};
type FileItem={id:number;name:string;path:string;is_dir:boolean|null;status:string;size_bytes:number|null};
type Picked={id:string;name:string;path:string;size:number};
type Adapter={ip:string;name:string};
type PairingDetails={adapters?:Adapter[];adapter_name?:string;pairing_seconds?:number;session_seconds?:number;pending_receipts?:number};

function bytes(value:number){
  if(value>=1048576)return (value/1048576).toFixed(1)+" MB";
  if(value>=1024)return (value/1024).toFixed(1)+" KB";
  return Math.round(value)+" B";
}
const pathKey=(path:string)=>path.replaceAll("/","\\").replace(/^\\\\[?]\\/,"").toLowerCase();

function Code({url}:{url:string}){
  const cells=pairingQr(url);
  const path=cells.flatMap((line,y)=>line.map((cell,x)=>cell?`M${x+4} ${y+4}h1v1h-1z`:"")).join("");
  return <svg viewBox="0 0 41 41" width="132" height="132" shapeRendering="crispEdges" role="img" aria-label="手机配对二维码"><rect width="41" height="41" fill="white"/><path d={path} fill="black"/></svg>;
}
export function PhoneTransfer({initialIds,active,picking,request=invoke}:{initialIds:number[];active:boolean;picking:{current:boolean};request?:typeof invoke}){
  type Response=(Session&PairingDetails)|{state:"pending_receipts";pending_receipts:number}|null;
  const command=(action:string,ids?:number[],pickedIds?:string[],address?:string)=>request<Response>("phone_transfer",{action,ids,pickedIds,address});
  const [ids,setIds]=useState(initialIds);
  const [picked,setPicked]=useState<Picked[]>([]);
  const [feedback,setFeedback]=useState("");
  const [showShelf,setShowShelf]=useState(false);
  const [files,setFiles]=useState<FileItem[]>([]);
  const [session,setSession]=useState<(Session&PairingDetails)|null>(null);
  const [pendingReceipts,setPendingReceipts]=useState(0);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const operation=useRef({pending:false,revision:0});
  useEffect(()=>{
    let mounted=true;
    void request<FileItem[]>("library_shelf").then(rows=>{
      if(mounted)setFiles(rows.filter(row=>row.is_dir===false && (row.status==="ready" || row.status==="checking")));
    }).catch(e=>{if(mounted)setError(String(e));});
    return ()=>{mounted=false;};
  },[active,session?.incoming.completed,pendingReceipts]);
  useEffect(()=>{
    if(!active)return;
    let mounted=true,timer=0;
    async function poll(){
      const {revision,pending}=operation.current;
      try{
        if(!pending){
          const next=await command("status");
          if(mounted && revision===operation.current.revision){
            setPendingReceipts(next?.pending_receipts??0);
            setSession(previous=>next && next.state!=="pending_receipts"?next:(previous?{...previous,state:"expired"}:null));
          }
        }
      }catch(e){if(mounted && revision===operation.current.revision)setError(String(e));}
      if(mounted)timer=window.setTimeout(poll,500);
    }
    void poll();
    return ()=>{mounted=false;clearTimeout(timer);};
  },[active]);
  const chosenShelf=files.filter(file=>ids.includes(file.id) && !picked.some(item=>pathKey(item.path)===pathKey(file.path)));
  const selected=chosenShelf.map(file=>file.id);
  const count=selected.length+picked.length;
  async function pick(){
    if(operation.current.pending)return;
    operation.current={pending:true,revision:operation.current.revision+1};
    setBusy(true);setError(""); picking.current=true;
    try{
      const next=await request<Picked[]>("phone_pick_files",{keep:picked.map(file=>file.id)});
      const merged=[...new Map([...picked,...next].map(file=>[pathKey(file.path),file])).values()];
      if(merged.length+chosenShelf.filter(file=>!merged.some(item=>pathKey(item.path)===pathKey(file.path))).length>100){
        setError("最多选择 100 个文件。");
      }else setPicked(merged);
    }catch(e){setError(String(e));}
    finally{picking.current=false;operation.current.pending=false;setBusy(false);}
  }
  async function run(action:string,address?:string){
    if(operation.current.pending)return;
    operation.current={pending:true,revision:operation.current.revision+1};
    setBusy(true);
    setError("");
    try{const next=await command(action,action==="offer"?selected:undefined,action==="offer"?picked.map(file=>file.id):undefined,address);setSession(next?.state==="pending_receipts"?null:next);if(action==="connect")reportPluginHealth("phone-network","");if(action==="offer"){setIds([]);setPicked([]);setFeedback("文件已列入发送队列，请在手机上点击下载。");}else if(action==="stop"||action==="connect")setFeedback("");}
    catch(e){const message=String(e);setError(message);if(action==="connect"&&/连接 Wi-Fi|局域网 IPv4|局域网监听/.test(message))reportPluginHealth("phone-network",message);}
    finally{operation.current.pending=false;setBusy(false);}
  }
  const paired=session?.state==="connected";
  const pairing=session?.state==="waiting"||session?.state==="confirm";
  const live=paired||pairing;
  const endpoint=session?.url ? new URL(session.url) : null;
  const alternateAddresses=session?.adapters?.filter(item=>item.ip!==endpoint?.hostname)??[];
  const seconds=session?.pairing_seconds;
  return <section className="phoneTransferPage page" aria-label="手机互传">
    <div className="toolbar toolActions phoneTransferActions">
      <strong>手机互传</strong>
      {session?.state==="confirm"?
        <button type="button" disabled={busy} onClick={()=>void run("approve")}>确认连接 <span>{session.peer}</span></button>
        :!live&&<button type="button" disabled={busy} onClick={()=>void run("connect")}>{session?.state==="expired"?"重新生成":"连接手机"}</button>}
      {live&&<button type="button" disabled={busy} onClick={()=>void run("stop")}>取消会话</button>}
    </div>
    <div className="phoneTransferContent islandListScrollbar">
      {session&&pairing&&<div className="phonePairing">
        <Code url={session.url}/>
        <div>
          <p role="status">{session.state==="waiting"?"等待手机打开网页":"等待电脑确认"}</p>
          <p>{[session.adapter_name,endpoint?.host].filter(Boolean).join(" · ")}
            {seconds!==undefined && <> · 剩余 {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</>}</p>
          <button type="button" onClick={()=>void (request===invoke?navigator.clipboard.writeText(session.url):request("copy_pairing_link")).catch(()=>setError("无法复制配对链接。"))}>复制链接</button>
          {session.state==="waiting" && alternateAddresses.length>0 && <select aria-label="切换连接地址" value="" disabled={busy} onChange={event=>void run("switch_address",event.target.value)}>
            <option value="" disabled>切换连接地址</option>
            {alternateAddresses.map(item=><option key={item.ip} value={item.ip}>{item.name} · {item.ip}</option>)}
          </select>}
          {session.state==="waiting" && (seconds??180)<=165 && <details>
            <summary>连不上？</summary>
            <p>{alternateAddresses.length>0 && "可先切换连接地址。"}在可信 Wi-Fi 上，将 Windows 网络设为「专用」，并检查是否允许手机互传通过专用网络防火墙。两台设备要连到可互通的 Wi-Fi。访客网络或路由器设备隔离时，请换到另一个可信 Wi-Fi 后重新连接。</p>
          </details>}
        </div>
      </div>}
      {paired&&<p role="status">已连接 {session.peer} · 已传 {session.incoming.completed+session.outgoing.completed} 项{session.session_seconds!==undefined&&<> · 剩余 {Math.ceil(session.session_seconds/60)} 分钟</>}</p>}
      {error&&<p role="alert">{error}</p>}
      {pendingReceipts>0&&<p role="status">文件已保存，等待加入文件中转（{pendingReceipts} 项）。</p>}
      {session?.state==="expired"&&<p role="status">会话已过期，请重新开始。</p>}
      <p>仅在可信 Wi-Fi 使用。HTTP 传输未加密。二维码 3 分钟有效，会话从生成起最多 60 分钟。</p>
      {paired&&<section className="phoneDirection">
        <strong>发送到手机</strong>
        <div className="toolActions phoneFileSources">
          <button type="button" disabled={busy} onClick={()=>void pick()}>从电脑选文件</button>
          <button type="button" aria-expanded={showShelf} onClick={()=>setShowShelf(value=>!value)}>从文件中转选</button>
        </div>
        {showShelf&&<fieldset>
          <legend>文件中转</legend>
          {!files.length&&<p>暂无可发送的普通文件。</p>}
          {files.map(file=><label key={file.id} title={file.path}>
            <input type="checkbox" checked={ids.includes(file.id)||picked.some(item=>pathKey(item.path)===pathKey(file.path))}
              disabled={busy||picked.some(item=>pathKey(item.path)===pathKey(file.path))||(!ids.includes(file.id)&&count>=100)} onChange={e=>{
              const checked=e.currentTarget.checked;
              setIds(previous=>checked?[...previous,file.id]:previous.filter(id=>id!==file.id));
            }}/><span>{file.name}</span>
          </label>)}
        </fieldset>}
        {count>0&&<ul className="phoneSelected" aria-label={`待提交草稿：${count} 个文件`}>
          {[...picked.map(file=>({...file,source:"picked" as const})),...chosenShelf.map(file=>({...file,size:file.size_bytes,source:"shelf" as const}))].map(file=>
            <li key={file.source+file.id}>
              <strong title={file.path}>{file.name}</strong>
              <small>{file.size===null?"—":bytes(file.size)}</small>
              <button type="button" disabled={busy} aria-label={"移除 "+file.name} onClick={()=>{
                if(file.source==="picked"){setPicked(previous=>previous.filter(value=>value.id!==file.id));}
                setIds(previous=>previous.filter(id=>!files.some(row=>row.id===id&&pathKey(row.path)===pathKey(file.path))));
              }}>×</button>
            </li>)}
        </ul>}
        <button type="button" disabled={busy||!count} onClick={()=>void run("offer")}>{count?"发送 "+count+" 项到手机":"发送到手机"}</button>
        {feedback&&<p role="status">{feedback}</p>}
        {!!session.offers.length&&<><strong className="phoneQueueHeading">发送队列</strong><ul className="phoneSelected phoneQueue" aria-label="发送队列">{session.offers.map(file=><li key={file.id}>
          <strong title={file.name}>{file.name}</strong><small>{bytes(file.size)} · {{waiting:"等待下载",downloading:"下载中",sent:"已发送",failed:"传输中断"}[file.state]}</small>
          {file.state==="downloading"&&session.outgoing.offer_id===file.id&&<Meter key={session.url+":"+file.id} session={session.outgoing} hint="" compact/>}
          {file.state==="failed"&&session.outgoing.offer_id===file.id&&session.outgoing.info&&<p>{session.outgoing.info}</p>}
        </li>)}</ul></>}
      </section>}
      {paired&&<section className="phoneDirection"><strong>从手机接收</strong>
        <Meter key={session.url+":in"} session={session.incoming} hint="在手机上选择要上传的文件。"/>
      </section>}
    </div>
  </section>;
}

function Meter({session,hint,compact=false}:{session:TransferProgress;hint:string;compact?:boolean}){
  const samples=useRef<{key:string;points:Array<{time:number;bytes:number}>}>({key:"",points:[]});
  const [speed,setSpeed]=useState(0);
  useEffect(()=>{
    if(!session?.busy || !session.sequence){setSpeed(0);return;}
    const key=String(session.sequence);
    if(samples.current.key!==key)samples.current={key,points:[{time:0,bytes:0}]};
    const points=samples.current.points;
    const time=session.elapsed_ms;
    if(points.at(-1)?.time===time)return;
    points.push({time,bytes:session.sent});
    while(points.length>2 && points[1].time<=time-2000)points.shift();
    const first=points[0];
    setSpeed(Math.max(0,(session.sent-first.bytes)*1000/Math.max(1,time-first.time)));
  },[session]);
  return <div className="phoneTransferMeter">
    {!compact&&session.filename&&<strong title={session.filename}>{session.filename}</strong>}
    {session.busy?<><progress value={session.sent} max={session.total||1} aria-label="传输进度"/>
      <span>{bytes(session.sent)} / {bytes(session.total)}</span><span>{bytes(speed)}/s</span></>
      :session.finished_ms!==null?<span>{(session.finished_ms/1000).toFixed(1)} 秒 · 平均 {bytes(session.sent*1000/session.finished_ms)}/s</span>
      :!session.info&&<span>{hint}</span>}
    {session.info&&<p role="status">{session.info}</p>}
  </div>;
}
