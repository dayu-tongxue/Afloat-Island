import {invoke,isTauri} from "@tauri-apps/api/core";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {MailReader} from "./MailReader";

type Account={email:string;host:string;port:number;web:string|null;paused:boolean};
type Mail={uid:number;validity:number;sender:string;subject:string;time:number};
type AccountView={account:Account;inbox:{status:string;notice:number;unread:number|null;items:Mail[]}};
const qq={email:"",host:"imap.qq.com",port:993,web:"https://mail.qq.com/",paused:false};
const custom={email:"",host:"",port:993,web:"",paused:false};
const manage=(action:string,params:Record<string,unknown>={})=>invoke<AccountView[]>("mail_manage",{action,...params});

export function useMail(enabled:boolean){
  const [ready,setReady]=useState(false);
  const [accounts,setAccounts]=useState<AccountView[]>([]);
  const [error,setError]=useState("");
  const [commandError,setCommandError]=useState("");
  const active=useRef(false);
  useEffect(()=>{
    if(!enabled||!isTauri())return;
    let live=true,timer=0;
    active.current=true;
    async function poll(){
      try{
        const snapshot=await manage("snapshot");
        if(live){setAccounts(snapshot);setReady(true);setError("");}
      }catch(e){if(live)setError(String(e));}
      if(live)timer=window.setTimeout(poll,2000);
    }
    void poll();
    return ()=>{live=false;active.current=false;clearTimeout(timer);};
  },[enabled]);
  return {ready,accounts:enabled?accounts:[],error:commandError||error,
    notice:enabled?Math.max(0,...accounts.map(view=>view.inbox.notice)):0,
    async command(action:string,email?:string){
      try{await manage(action,{email});if(active.current)setCommandError("");return true;}
      catch(e){if(active.current)setCommandError(String(e));return false;}
    },
  };
}
export type MailView=ReturnType<typeof useMail>;

export function MailSettings(){
  const mail=useMail(true);
  const [cleanup,setCleanup]=useState(0);
  const checkCleanup=async(retry=false)=>{try{const pending=await invoke<number>("mail_cleanup",{retry});setCleanup(pending);if(retry)setFeedback({text:pending?"仍有凭据未清理，请稍后重试。":"已确认待清理凭据处理完成。",error:pending>0});}catch(error){setFeedback({text:String(error),error:true});}};
  useEffect(()=>{if(isTauri())void checkCleanup();},[mail.accounts.length]);
  const [editing,setEditing]=useState(false);
  const [reauthorizing,setReauthorizing]=useState(false);
  const [isQQ,setQQ]=useState(true);
  const [draft,setDraft]=useState<Account>({...qq});
  const [secret,setSecret]=useState("");
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState<{text:string;error:boolean}|null>(null);
  const [removing,setRemoving]=useState<string|null>(null);
  const update=(patch:Partial<Account>)=>{setDraft(previous=>({...previous,...patch}));setFeedback(null);};
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const submitter=(event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
    const action=submitter?.value==="test"?"test":reauthorizing?"reauthorize":"add";
    setBusy(true);setFeedback(null);
    try{
      await manage(action,{account:draft,secret});
      setFeedback({text:action==="test"?"连接成功，可以添加账号。":"已添加邮箱账号。",error:false});
      if(action!=="test"){setDraft({...qq});setQQ(true);setSecret("");setEditing(false);setReauthorizing(false);}
    }catch(e){setFeedback({text:String(e),error:true});}
    finally{setBusy(false);}
  }
  return <div className="mailSettings">
    {cleanup>0&&<div role="alert">有 {cleanup} 个已移除账号的凭据待清理。<button onClick={()=>void checkCleanup(true)}>重试清理</button></div>}
    {mail.accounts.map(({account,inbox})=><div key={account.email} className="mailAccount">
      <div><strong>{account.email}</strong><div><small>{inbox.status}{inbox.unread!==null?" · "+inbox.unread+" 封未读":""}</small></div></div>
      {removing===account.email?<div className="toolActions"><small>移除账号会删除本机保存的授权码。</small><button autoFocus onClick={()=>setRemoving(null)}>取消</button><button onClick={async()=>{if(await mail.command("remove",account.email)){setRemoving(null);await checkCleanup();}}}>移除</button></div>
      :<div className="toolActions"><button onClick={()=>void mail.command(account.paused?"resume":"pause",account.email)}>{account.paused?"继续":"暂停"}</button>
        <button disabled={busy} onClick={()=>{setDraft(account);setSecret("");setFeedback(null);setReauthorizing(true);setEditing(true);}}>重新授权</button><button onClick={()=>setRemoving(account.email)}>移除</button></div>}
    </div>)}
    {!editing?<button onClick={()=>{setDraft({...qq});setQQ(true);setEditing(true);setReauthorizing(false);setFeedback(null);}}>添加账号</button>
    :<form onSubmit={save} className="mailAccountForm">
      {!reauthorizing&&<div className="toolActions" role="group" aria-label="邮箱服务">
        <button type="button" aria-pressed={isQQ} disabled={busy} onClick={()=>{setQQ(true);setDraft({...qq});setSecret("");setFeedback(null);}}>QQ 邮箱</button>
        <button type="button" aria-pressed={!isQQ} disabled={busy} onClick={()=>{setQQ(false);setDraft({...custom});setSecret("");setFeedback(null);}}>自定义 IMAP</button>
      </div>}
      <label>邮箱地址<input autoFocus required type="email" value={draft.email} disabled={busy||reauthorizing} onChange={e=>update({email:e.currentTarget.value})}/></label>
      {!isQQ&&!reauthorizing&&<><label>IMAP 主机<input required value={draft.host} disabled={busy} onChange={e=>update({host:e.currentTarget.value})}/></label>
        <label>端口<input required type="number" min="1" max="65535" value={draft.port||""} disabled={busy} onChange={e=>update({port:e.currentTarget.valueAsNumber||0})}/></label>
        <label>网页邮箱（可选）<input type="url" placeholder="https://" value={draft.web??""} disabled={busy} onChange={e=>update({web:e.currentTarget.value})}/></label></>}
      <label>邮箱授权码<input type="password" autoComplete="off" required value={secret} disabled={busy} onChange={e=>{setSecret(e.currentTarget.value);setFeedback(null);}}/></label>
      <small>请在邮箱网页开启 IMAP 并生成授权码。</small>
      <div className="toolActions"><button type="button" disabled={busy} onClick={()=>{setEditing(false);setReauthorizing(false);setSecret("");setFeedback(null);}}>取消</button><button type="submit" value="test" disabled={busy||!isTauri()}>测试连接</button><button type="submit" value="add" disabled={busy||!isTauri()}>{reauthorizing?"保存授权码":"添加账号"}</button></div>
    </form>}
    {busy&&<small role="status">正在连接…</small>}
    {feedback&&<small role={feedback.error?"alert":"status"}>{feedback.text}</small>}
    {mail.error&&<small role="alert">{mail.error}</small>}
  </div>;
}

export function MailToolbar({mail}:{mail:MailView}){
  return <button className="messageClear" disabled={!mail.accounts.some(({account})=>!account.paused)} onClick={()=>void mail.command("refresh")}>刷新</button>;
}
export function MailList({mail}:{mail:MailView}){
  const items=mail.accounts.flatMap(({account,inbox})=>inbox.items.map(item=>({...item,account}))).sort((a,b)=>b.time-a.time);
  const [selected,setSelected]=useState<(typeof items)[number]>();
  const list=useRef<HTMLDivElement>(null), scroll=useRef(0);
  useEffect(()=>{if(!selected&&list.current)list.current.scrollTop=scroll.current;},[selected]);
  if(selected)return <MailReader identity={{email:selected.account.email,uid:selected.uid,validity:selected.validity}}
    title={selected.subject} sender={selected.sender} web={Boolean(selected.account.web)} onBack={()=>setSelected(undefined)}
    onWeb={()=>void mail.command("open",selected.account.email)}/>;
  return <div className="messagePluginList" ref={list}>
    {mail.error&&<p className="messageConnection" role="alert">{mail.error}</p>}
    {!mail.accounts.length&&<p className="messageConnection">在「设置 → 插件 → 邮箱」添加账号。</p>}
    {mail.accounts.filter(({inbox})=>inbox.status!=="已连接").map(({account,inbox})=><p className="messageConnection" key={account.email}>{account.email} · {inbox.status}</p>)}
    {!items.length&&mail.accounts.some(({inbox})=>inbox.status==="已连接")&&<p className="messageConnection">暂无邮件</p>}
    {items.map(item=><article key={JSON.stringify([item.account.email,item.validity,item.uid])}>
      <div className="messageEntryHeading"><strong title={item.sender}>{item.sender}</strong></div>
      <time>{item.time?new Date(item.time).toLocaleString([], {month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}):"—"}</time>
      <button type="button" className="messageEntryPreview mailSubject" title={item.subject} onClick={()=>{
        scroll.current=list.current?.scrollTop??0;setSelected(item);
      }}>{item.subject}</button>
      <div className="mailEntryAccount"><small title={item.account.email}>{item.account.email}</small>{item.account.web&&<button onClick={()=>void mail.command("open",item.account.email)}>打开邮箱</button>}</div>
    </article>)}
  </div>;
}
