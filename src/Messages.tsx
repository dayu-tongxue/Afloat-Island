import {MailList,MailToolbar,type MailView} from './Mail';
import { qqNoticeBaseline, wechatRules, type WechatSignal, type WechatRow } from "./wechatRules";
import {reportPluginHealth} from './pluginHealth';
import {listen} from "@tauri-apps/api/event";
import {useEffect,useRef,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";

const sources=["wechat","qq"] as const;
export type MessageSource=typeof sources[number];
export type MessagePreview={id:string;source:MessageSource;sequence:number;accepted?:boolean};
export const messageLabels={wechat:"微信",qq:"QQ"};
const key="island-message-options";
type Options=Record<MessageSource,boolean>&{wechatPreview:boolean};
type Item=WechatRow&{time:number;simulated?:boolean;conversation?:string};
type Snapshot=WechatSignal&{status:string;items:Item[];retry_after_ms?:number};
export const statuses:Record<string,string>={"preview-off":"消息预览已关闭，仅接收通用提醒。",off:"未开启",checking:"正在检查连接…",connected:"监听正常，等待新通知。",denied:"Windows 已拒绝通知访问，请在系统设置中允许访问。",permission:"尚未授权 Windows 通知访问。",unavailable:"当前无法读取此来源。", "not-running":"微信未运行。","channel-not-ready":"QQ 通知通道未就绪，请检查 QQ 和 Windows 的通知设置。","no-notifications":"监听正常，等待新通知。"};

export function readOptions():Options {
  try{const value=JSON.parse(localStorage.getItem(key)||"{}");return {wechat:value.wechat===true,qq:value.qq===true,wechatPreview:value.wechatPreview!==false};}
  catch{return {wechat:false,qq:false,wechatPreview:true};}
}
export function MessageSettings({id}:{id:string}){
  const [options,setOptions]=useState(readOptions);
  const [error,setError]=useState("");
  const [permission,setPermission]=useState("");
  const [authorizing,setAuthorizing]=useState(false);
  const [previewStatus,setPreviewStatus]=useState("");
  const latest=useRef(0), replyTimeout=useRef(0);
  useEffect(()=>{
    if(!options.qq || !isTauri())return;
    let live=true;
    void invoke<Snapshot>("message_snapshot",{id,source:"qq",preview:false})
      .then(result=>{if(live)setPermission(statuses[result.status]);},()=>{if(live)setPermission(statuses.unavailable);});
    return ()=>{live=false;};
  },[id,options.qq]);
  useEffect(()=>{
    if(!isTauri())return;
    let active=true;
    const subscription=listen<MessagePreview>("island-message-preview-result",({payload})=>{
      if(active && payload.id===id && payload.sequence===latest.current){
        clearTimeout(replyTimeout.current);
        setPreviewStatus(payload.accepted?"正在预览"+messageLabels[payload.source]+"提醒":"主岛正在显示其他内容，请稍后再试。");
      }
    });
    void subscription.catch(()=>{});
    return ()=>{active=false;clearTimeout(replyTimeout.current);void subscription.then(stop=>stop(),()=>{});};
  },[id]);
  function simulate(source:MessageSource){
    const sequence=Math.max(performance.timeOrigin+performance.now(),latest.current+0.01);
    latest.current=sequence;
    clearTimeout(replyTimeout.current);
    setPreviewStatus("请求预览…");
    replyTimeout.current=window.setTimeout(()=>{if(latest.current===sequence)setPreviewStatus("主岛未响应，请稍后再试。");},1500);
    void invoke("message_preview_event",{id,source,sequence,accepted:null}).catch(()=>{
      if(latest.current===sequence){clearTimeout(replyTimeout.current);setPreviewStatus("无法开启预览，请检查插件是否启用。");}
    });
  }
  return <div>
    <div className="settingsRow"><span>动画预览</span><div className="toolActions">
      {sources.map(source=><button key={source} type="button" disabled={!isTauri()} onClick={()=>simulate(source)}>模拟{messageLabels[source]}消息</button>)}
    </div></div>
    {previewStatus&&<p role="status">{previewStatus}</p>}
    {sources.map(source=><label key={source} className="settingsRow">接收{messageLabels[source]}提醒
      <input type="checkbox" className="settingsSwitch" checked={options[source]} onChange={event=>{
        const value={...options,[source]:event.currentTarget.checked};
        try{localStorage.setItem(key,JSON.stringify(value));setOptions(value);window.dispatchEvent(new Event(key));setError("");}catch{setError("无法保存消息来源设置");}
      }}/></label>)}
    {options.wechat && <label className="settingsRow">显示微信消息预览
      <input type="checkbox" className="settingsSwitch" checked={options.wechatPreview} onChange={event=>{
        const value={...options,wechatPreview:event.currentTarget.checked};
        try{localStorage.setItem(key,JSON.stringify(value));setOptions(value);window.dispatchEvent(new Event(key));setError("");}catch{setError("无法保存预览设置");}
      }}/></label>}
    <small>QQ 需要 Windows 通知访问权限；微信只读取可访问的会话未读状态。</small>
    {options.qq && <div className="settingsRow"><button disabled={authorizing || !isTauri()} onClick={async()=>{
      setAuthorizing(true);
      try{
        const status=await invoke<string>("message_request_qq",{id});
        if(status==="allowed"){
          const result=await invoke<Snapshot>("message_snapshot",{id,source:"qq",preview:false});
          setPermission(statuses[result.status]);
        }else setPermission(status==="unavailable"?"当前安装方式无法完成通知授权。":statuses[status]);
      }catch{setPermission("当前无法请求通知权限。");}
      finally{setAuthorizing(false);}
    }}>授权 QQ 通知</button></div>}
    {permission&&options.qq&&<p role="status">{permission}</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function useSource(id:string|undefined,source:MessageSource,enabled:boolean,preview=true){
  const [data,setData]=useState<Snapshot>({status:"off",items:[]});
  const [notice,setNotice]=useState(0);
  const clearEpoch=useRef(0);
  const [openError,setOpenError]=useState("");
  const sourceEpoch=useRef(0);
  useEffect(()=>{setData({status:"off",items:[]});},[id]);
  useEffect(()=>{
    sourceEpoch.current++;setOpenError("");
    setData(previous=>({status:enabled&&id?"checking":"off",items:previous.items.filter(item=>item.simulated)}));setNotice(0);
    if(!enabled||!id||!isTauri())return;
    let active=true, timer=0;
    const qqNotices=qqNoticeBaseline<Item>();
    let rows:Item[]|null=null, flash=0, activation=0, pending=0, summaryRunning=false;
    let genericId:string|undefined, lastFlash=0;
    type SummaryRequest={signal:Snapshot;epoch:number;entryId?:string;revision:number};
    let queued: SummaryRequest | undefined;
    let retryTimer = 0;
    let revision = 0;
    let generation = clearEpoch.current;

    function valid(request: SummaryRequest) {
      return active && request.epoch === clearEpoch.current &&
        activation <= (request.signal.activated ?? 0);
    }

    function startSummary() {
      if (summaryRunning || retryTimer || !queued) return;
      const request = queued;
      queued = undefined;
      if (!valid(request)) return;
      const {signal, entryId} = request;
      summaryRunning = true;

      void invoke<Snapshot>("message_snapshot", {id, source, preview:true})
        .then(result => {
          if (!valid(request)) return;
          if (result.retry_after_ms) {
            queued ??= request;
            retryTimer = window.setTimeout(() => {
              retryTimer = 0;
              startSummary();
            }, result.retry_after_ms);
            return;
          }
          if (result.status !== "connected") return;
          if (!entryId) {
            rows = result.items;
            return;
          }
          if (result.foreground || (result.activated ?? 0) > (signal.activated ?? 0) ||
              request.revision !== revision || genericId !== entryId) return;
          const {items} = wechatRules(rows, result.items, signal, 0, activation, 0, Date.now());
          rows = result.items;
          if (items.length !== 1) return;
          const row = items[0];
          setData(previous => valid(request) && request.revision === revision && genericId === entryId
            ? {...previous, status:"connected", items:previous.items.map(item =>
              item.id === entryId ? {...row, id:item.id, time:item.time, conversation:row.id} : item)}
            : previous);
        }).catch(() => {}).finally(() => {
          summaryRunning = false;
          startSummary();
        });
    }

    function summary(signal: Snapshot, epoch: number, entryId?: string) {
      if (!preview || (!entryId && (summaryRunning || queued))) return;
      queued = {signal, epoch, entryId, revision: ++revision};
      startSummary();
    }

    async function poll(){
      const epoch=clearEpoch.current;
      if (generation !== epoch) {
        generation = epoch;
        queued = undefined;
        genericId = undefined;
        lastFlash = 0;
        rows = null;
        clearTimeout(retryTimer);
        retryTimer = 0;
      }
      let result:Snapshot;
      try{result=await invoke<Snapshot>("message_snapshot",{id,source,preview:false});}
      catch{result={status:"unavailable",items:[]};}
      if(!active)return;
      reportPluginHealth(id+':'+source,result.status);
      if(source==="wechat"){
        const stamp=result.flash??0, now=Date.now();
        activation=Math.max(activation,result.activated??0);
        if(result.foreground || activation>flash){pending=0;setNotice(0);}
        if(stamp>flash && stamp>activation && !result.foreground && now-stamp<=6500 && epoch===clearEpoch.current){
          if(!lastFlash || stamp-lastFlash>=4500){
            genericId="attention:"+stamp;
            const entry={id:genericId,title:"微信有新提醒",body:"",unread:0,time:now};
            setData(previous=>({...previous,items:[entry,...previous.items].slice(0,20)}));
            pending=now;setNotice(pending);
          }
          if(genericId)summary(result,epoch,genericId);
          lastFlash=stamp;
        }
        flash=Math.max(flash,stamp);
        if(!genericId && preview && rows===null && result.status==="preview-off")summary(result,epoch);
      }else if(result.status==="connected" || result.status==="no-notifications" || result.status==="channel-not-ready"){
        const fresh=qqNotices(result.status,result.items);
        if(fresh.length && epoch===clearEpoch.current){
          const time=Date.now();
          const entries=fresh.map(item=>({...item,time:item.time||time})).reverse();
          setData(previous=>({...previous,items:[...entries,...previous.items].slice(0,20)}));
          setNotice(time);
        }
      }else if(result.status==="denied"||result.status==="permission"){
        qqNotices(result.status,result.items);
        setData(previous=>({...previous,items:previous.items.filter(item=>item.simulated)}));setNotice(0);
      }
      setData(previous=>({...previous,status:source==="wechat"&&preview&&result.status==="preview-off"?"connected":result.status}));
      timer=window.setTimeout(poll,source==="wechat"?700:2000);
    }
    void poll();
    return ()=>{active=false;sourceEpoch.current++;clearTimeout(timer);clearTimeout(retryTimer);};
  },[id,source,enabled,preview]);
  return {data,notice,openError,
    open:(conversation?:string)=>{
      const epoch=sourceEpoch.current;
      setOpenError("");
      void invoke("message_open",{id,source,conversation:conversation?.startsWith("session_item_")?conversation:null})
        .catch(error=>{if(sourceEpoch.current===epoch)setOpenError(String(error));});
    },
    clear:()=>{clearEpoch.current++;setNotice(0);setData(previous=>({...previous,items:[]}));},
    recordSimulation:(sequence:number)=>{
      const item:Item={id:"simulation:"+sequence,title:source==="wechat"?"小林":"小陈",body:source==="wechat"?"文件收到了，我晚点看。":"今晚有空的话，记得来群里看看。",time:Date.now(),unread:0,simulated:true};
      setData(previous=>({...previous,items:[item,...previous.items].slice(0,20)}));
    },
  };
}
export function useMessages(id:string|undefined){
  const [options,setOptions]=useState(readOptions);
  useEffect(()=>{
    const update=(event:StorageEvent)=>{if(event.key===key||event.key===null)setOptions(readOptions());};
    window.addEventListener("storage",update);
    return ()=>window.removeEventListener("storage",update);
  },[]);
  useEffect(()=>{
    if(!id||!options.wechat||!isTauri())return;
    void invoke("wechat_signals",{enabled:true}).catch(()=>{});
    return ()=>{void invoke("wechat_signals",{enabled:false}).catch(()=>{});};
  },[id,options.wechat]);
  const wechat=useSource(id,"wechat",options.wechat,options.wechatPreview);
  const qq=useSource(id,"qq",options.qq);
  return {wechat,qq};
}
export function MessagesPanel({messages,initial,chat,mail}:{messages:ReturnType<typeof useMessages>;initial:MessageSource|"mail";chat:boolean;mail?:MailView}){
  const [selected,setSource]=useState<MessageSource|"mail">(initial);
  const source=selected==="mail"&&!mail?"wechat":!chat?"mail":selected;
  const tabs=[...(chat?sources:[]),...(mail?["mail" as const]:[])];
  const current=source==="mail"?null:messages[source];
  const status=current?.data.status??"off", items=current?.data.items??[];
  const connected=status==="connected";
  const statusText=connected?"暂无消息":source==="wechat"&&status==="unavailable"
    ?"无法读取微信会话列表，请确认客户端已打开且公开辅助功能。"
    :source==="qq"&&status==="unavailable"?"当前 Windows 安装方式无法访问通知监听。":statuses[status];
  return <section className="messagePlugin" aria-label="消息">
    <div className="toolbar todoTabs"><div className="todoTools" role="group" aria-label="消息来源">{tabs.map(value=><button key={value} type="button" aria-pressed={value===source} onClick={()=>setSource(value)}>{value==="mail"?"邮箱":messageLabels[value]}</button>)}</div>{source==="mail"&&mail?<MailToolbar mail={mail}/>:<button className="messageClear" type="button" disabled={!items.length} onClick={current?.clear}>清空</button>}</div>
    {source==="mail"&&mail?<MailList mail={mail}/>:<div className="messagePluginList">
      {(!items.length || !connected) && <p className="messageConnection" role="status">{statusText}</p>}
      {current?.openError&&<p className="messageConnection" role="alert">{current.openError}</p>}
      {items.map((item,i)=><article key={item.id+":"+item.time+":"+i}>
        <div className="messageEntryHeading"><button type="button" disabled={item.simulated} onClick={()=>current?.open(item.conversation ?? item.id)}><strong title={item.title}>{item.title}</strong></button>{item.simulated&&<small>模拟</small>}</div><time>{new Date(item.time).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</time>
        {item.body ? <p className="messageEntryPreview" title={item.body}>{item.body}</p> : item.unread>0 && <p className="messageEntryPreview">{item.unread} 条未读</p>}
      </article>)}
    </div>}
  </section>;
}
