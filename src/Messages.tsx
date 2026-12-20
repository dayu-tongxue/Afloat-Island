import {MailList,MailToolbar,type MailView} from './Mail';
import { qqNoticeBaseline, attentionState, parseMessageOptions, noticeRecord, type WechatSignal, type NoticeRecord, type MessageOptions } from "./wechatRules";
import {reportPluginHealth} from './pluginHealth';
import {listen} from "@tauri-apps/api/event";
import {useEffect,useRef,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";

const sources=["wechat","qq"] as const;
export type MessageSource=typeof sources[number];
export type MessagePreview={id:string;source:MessageSource;sequence:number;accepted?:boolean};
export const messageLabels={wechat:"微信",qq:"QQ"};
const key="island-message-options";
type Item=NoticeRecord&{simulated?:boolean};
type Snapshot=WechatSignal&{status:string;items:Item[];retry_after_ms?:number};
export const statuses:Record<string,string>={off:"未开启",checking:"正在检查连接…",connected:"监听正常，等待新通知。",denied:"Windows 已拒绝通知访问，请在系统设置中允许访问。",permission:"尚未授权 Windows 通知访问。",unavailable:"当前无法读取此来源。", "not-running":"微信未运行。","channel-not-ready":"QQ 通知通道未就绪，请检查 QQ 和 Windows 的通知设置。","no-notifications":"监听正常，等待新通知。"};

export function readOptions():MessageOptions {
  try{return parseMessageOptions(localStorage.getItem(key));}
  catch{return {wechat:false,qq:false};}
}
export function MessageSettings({id}:{id:string}){
  const [options,setOptions]=useState(readOptions);
  const [error,setError]=useState("");
  const [permission,setPermission]=useState("");
  const [authorizing,setAuthorizing]=useState(false);
  const [previewStatus,setPreviewStatus]=useState("");
  const latest=useRef(0), replyTimeout=useRef(0);
  useEffect(()=>{
    if(!(options.qq||options.wechat) || !isTauri())return;
    let live=true;
    void invoke<Snapshot>("message_snapshot",{id,source:options.qq?"qq":"wechat"})
      .then(result=>{if(live)setPermission(statuses[result.status]);},()=>{if(live)setPermission(statuses.unavailable);});
    return ()=>{live=false;};
  },[id,options.qq,options.wechat]);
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
    <small>仅显示新消息和提醒时间。微信使用 Windows 系统通知及窗口提醒，QQ 使用 Windows 系统通知。不读取联系人、标题、正文或未读数量。</small>
    {(options.qq||options.wechat) && <div className="settingsRow"><button disabled={authorizing || !isTauri()} onClick={async()=>{
      setAuthorizing(true);
      try{
        const status=await invoke<string>("message_request_qq",{id});
        if(status==="allowed"){
          const result=await invoke<Snapshot>("message_snapshot",{id,source:options.qq?"qq":"wechat"});
          setPermission(statuses[result.status]);
        }else setPermission(status==="unavailable"?"当前安装方式无法完成通知授权。":statuses[status]);
      }catch{setPermission("当前无法请求通知权限。");}
      finally{setAuthorizing(false);}
    }}>授权 Windows 通知</button></div>}
    {permission&&(options.qq||options.wechat)&&<p role="status">{permission}</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function useSource(id:string|undefined,source:MessageSource,enabled:boolean){
  const [data,setData]=useState<Snapshot>({status:"off",items:[]});
  const [notice,setNotice]=useState(0);
  const clearEpoch=useRef(0);
  const [openError,setOpenError]=useState("");
  const sourceEpoch=useRef(0);
  useEffect(()=>{setData({status:"off",items:[]});},[id]);
  useEffect(()=>{
    sourceEpoch.current++;setOpenError("");
    setData(previous=>({status:enabled&&id?"checking":"off",items:previous.items.filter(item=>item.simulated)}));setNotice(0);
    if(!enabled||!id||!isTauri()){if(source==="qq"&&isTauri())void invoke("message_clear_qq").catch(()=>{});return;}
    let active=true, timer=0;
    const qqNotices=qqNoticeBaseline<Item>();
    let attention={flash:0,activation:0,lastRecord:0};
    let firstPoll=true;
    async function poll(){
      const epoch=clearEpoch.current;
      let result:Snapshot;
      try{result=await invoke<Snapshot>("message_snapshot",{id,source});}
      catch{result={status:"unavailable",items:[]};}
      if(!active)return;
      reportPluginHealth(id+':'+source,result.status);
      if(source==="wechat"){
        const now=Date.now();
        const priorRecord=attention.lastRecord;
        const next=attentionState(firstPoll?{...attention,flash:result.flash??0}:attention,result,now);
        firstPoll=false;
        attention=next.state;
        if(next.acknowledged)setNotice(0);
        const fresh=qqNotices(result.status,result.items);
        if(result.status==="denied"||result.status==="permission"){
          setData(previous=>({...previous,items:previous.items.filter(item=>item.simulated||item.id.startsWith("attention:"))}));
        }
        if(fresh.length && !next.acknowledged && epoch===clearEpoch.current){
          const entries=fresh.map(item=>noticeRecord(item,now)).reverse();
          setData(previous=>({...previous,items:[...entries,...previous.items.filter(item=>!item.id.startsWith("attention:")||Math.abs(item.time-now)>6500)].slice(0,20)}));
          attention={...attention,lastRecord:now};
          if(!priorRecord||now-priorRecord>6500)setNotice(now);
        }else if(next.record && epoch===clearEpoch.current){
          const entry:Item={id:"attention:"+attention.flash,time:now};
          setData(previous=>({...previous,items:[entry,...previous.items].slice(0,20)}));
          setNotice(now);
        }
      }else if(result.status==="connected" || result.status==="no-notifications" || result.status==="channel-not-ready"){
        const fresh=qqNotices(result.status,result.items);
        if(fresh.length && epoch===clearEpoch.current){
          const time=Date.now();
          const entries=fresh.map(item=>noticeRecord(item,time)).reverse();
          setData(previous=>({...previous,items:[...entries,...previous.items].slice(0,20)}));
          setNotice(time);
        }
      }else if(result.status==="denied"||result.status==="permission"){
        qqNotices(result.status,result.items);
        setData(previous=>({...previous,items:previous.items.filter(item=>item.simulated)}));setNotice(0);
      }
      setData(previous=>({...previous,status:result.status}));
      timer=window.setTimeout(poll,source==="wechat"?1500:2000);
    }
    void poll();
    return ()=>{active=false;sourceEpoch.current++;clearTimeout(timer);if(source==="qq")void invoke("message_clear_qq").catch(()=>{});};
  },[id,source,enabled]);
  return {data,notice,openError,
    open:()=>{
      const epoch=sourceEpoch.current;
      setOpenError("");
      void invoke("message_open",{id,source})
        .catch(error=>{if(sourceEpoch.current===epoch)setOpenError(String(error));});
    },
    clear:()=>{clearEpoch.current++;setNotice(0);setData(previous=>({...previous,items:[]}));},
    recordSimulation:(sequence:number)=>{
      const item:Item={id:"simulation:"+sequence,time:Date.now(),simulated:true};
      setData(previous=>({...previous,items:[item,...previous.items].slice(0,20)}));
    },
  };
}
export function useMessages(id:string|undefined){
  const [options,setOptions]=useState(readOptions);
  useEffect(()=>{
    try {
      const stored=localStorage.getItem(key);
      if(stored!==null){
        const persisted=JSON.stringify(parseMessageOptions(stored));
        if(stored!==persisted)localStorage.setItem(key,persisted);
      }
    }catch{/* Legacy preview preferences are ignored even when storage is unavailable. */}
    const update=(event:StorageEvent)=>{if(event.key===key||event.key===null)setOptions(readOptions());};
    window.addEventListener("storage",update);
    return ()=>window.removeEventListener("storage",update);
  },[]);
  useEffect(()=>{
    if(!id||!options.wechat||!isTauri())return;
    void invoke("wechat_signals",{enabled:true}).catch(()=>{});
    return ()=>{void invoke("wechat_signals",{enabled:false}).catch(()=>{});};
  },[id,options.wechat]);
  const wechat=useSource(id,"wechat",options.wechat);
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
    ?"系统通知不可用，仍可接收有效的微信窗口闪烁提醒。"
    :source==="qq"&&status==="unavailable"?"当前 Windows 安装方式无法访问通知监听。":statuses[status];
  return <section className="messagePlugin" aria-label="消息">
    <div className="toolbar todoTabs"><div className="todoTools" role="group" aria-label="消息来源">{tabs.map(value=><button key={value} type="button" aria-pressed={value===source} onClick={()=>setSource(value)}>{value==="mail"?"邮箱":messageLabels[value]}</button>)}</div>{source==="mail"&&mail?<MailToolbar mail={mail}/>:<button className="messageClear" type="button" disabled={!items.length} onClick={current?.clear}>清空</button>}</div>
    {source==="mail"&&mail?<MailList mail={mail}/>:<div className="messagePluginList">
      {(!items.length || !connected) && <p className="messageConnection" role="status">{statusText}</p>}
      {current?.openError&&<p className="messageConnection" role="alert">{current.openError}</p>}
      {items.map((item,i)=><article key={item.id+":"+item.time+":"+i}>
        <div className="messageEntryHeading"><button type="button" disabled={item.simulated} onClick={current?.open}><strong>{source==="wechat"?"微信有新消息":"QQ 有新消息"}</strong></button>{item.simulated&&<small>模拟</small>}</div><time>{new Date(item.time).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</time>
      </article>)}
    </div>}
  </section>;
}
