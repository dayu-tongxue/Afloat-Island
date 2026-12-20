import {useCallback,useEffect,useRef,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {listen} from "@tauri-apps/api/event";
import {IslandSelect} from "./IslandControls";

type Presentation={provider?:string;defaultModel?:string;inputHint?:string;outputHint?:string};
type Status={installed:boolean;enabled:boolean;version?:string;presentation?:Presentation};
const command=<T,>(action:string,extra:Record<string,unknown>={})=>invoke<T>("translation_plugin",{action,...extra});
const modelKey="island-translation-model";
const readModel=()=>localStorage.getItem(modelKey)??"";
const consentKey="island-translation-consent";
const consentEvent="island-translation-consent-change";
export function useTranslationConsent(){
  const read=()=>localStorage.getItem(consentKey)==="yes";
  const [consent,setConsent]=useState(read);
  useEffect(()=>{
    const refresh=()=>setConsent(read());
    const storage=(event:StorageEvent)=>{if(event.key===consentKey||event.key===null)refresh();};
    window.addEventListener("storage",storage);
    window.addEventListener(consentEvent,refresh);
    window.addEventListener("focus",refresh);
    refresh();
    return ()=>{
      window.removeEventListener("storage",storage);
      window.removeEventListener(consentEvent,refresh);
      window.removeEventListener("focus",refresh);
    };
  },[]);
  async function update(value:boolean){
    if(isTauri())await command(value?"consent-grant":"consent-revoke");
    if(value)localStorage.setItem(consentKey,"yes");
    else localStorage.removeItem(consentKey);
    setConsent(value);
    window.dispatchEvent(new Event(consentEvent));
  }
  return {consent,update};
}
export function useTranslationPlugin(){
  const [status,setStatus]=useState<Status>({installed:false,enabled:false});
  const [loading,setLoading]=useState(isTauri());
  const [statusError,setStatusError]=useState("");
  const revision=useRef(0);
  const refresh=useCallback(async()=>{
    if(!isTauri())return;
    const id=++revision.current;
    setLoading(true);setStatusError("");
    try{const next=await command<Status>("status");if(id===revision.current)setStatus(next);}
    catch(error){if(id===revision.current)setStatusError(String(error));}
    finally{if(id===revision.current)setLoading(false);}
  },[]);
  useEffect(()=>{
    if(!isTauri())return;
    let live=true;
    const initial=()=>{if(live)void refresh();};
    const sub=listen("island-translation-plugin",initial);
    void sub.then(initial,initial);
    return ()=>{live=false;revision.current++;void sub.then(off=>off(),()=>{});};
  },[refresh]);
  return {status,refresh,loading,statusError};
}

export function TranslationPluginSettings({onReload,reloadBusy}:{onReload?:(version:string)=>void;reloadBusy?:boolean}={}){
  const {status,refresh,loading,statusError}=useTranslationPlugin();
  const authorization=useTranslationConsent();
  const [keyStatus,setKeyStatus]=useState<"unknown"|"missing"|"present"|"error">("unknown");
  useEffect(()=>{setKeyStatus("unknown");},[status.installed]);
  async function readKey(){
    setKeyStatus("unknown");
    try{setKeyStatus(await command<boolean>("key-status")?"present":"missing");}
    catch{setKeyStatus("error");}
  }
  const [secret,setSecret]=useState("");
  const [model,setModel]=useState(readModel);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState("");
  const [confirmRemove,setConfirmRemove]=useState(false);
  async function act(action:string,extra:Record<string,unknown>={}){
    if(busy)return;
    setBusy(true);setFeedback("");
    try{
      await command(action,extra);
      if(action.startsWith("key-")){setSecret("");await readKey();}
      else {if(action==="uninstall"){await authorization.update(false);setConfirmRemove(false);}await refresh();}
      setFeedback("已保存。");
    }catch(e){setFeedback(String(e));}
    finally{setBusy(false);}
  }
  if(!status.installed&&!loading&&!statusError)return null;
  return <article className="settingsCard pluginTile" aria-label="DeepSeek 翻译插件">
    <div className="pluginCardHeading"><span className="pluginCardIcon" aria-hidden="true">文</span><div><h3>DeepSeek 翻译</h3><small>作者：Island Rebuild</small></div></div>
    {statusError?<div><p role="alert">无法读取翻译插件状态：{statusError}</p><button type="button" onClick={()=>void refresh()}>重试</button></div>
      :loading&&!status.installed?<p role="status">正在读取翻译插件…</p>:null}
    {status.installed&&!statusError&&<>
    <p>v{status.version} · {status.enabled?"已启用":"已停用"}</p>
    <div className="pluginActions">
      <button disabled={busy} onClick={()=>void act(status.enabled?"disable":"enable")}>{status.enabled?"停用":"启用"}</button>
      {onReload&&<button disabled={busy||reloadBusy} onClick={()=>onReload(status.version??"")}>重新加载</button>}
      <button disabled={busy} onClick={()=>setConfirmRemove(true)}>卸载</button>
      {confirmRemove&&<div role="group" aria-label="卸载确认"><p>是否同时清除 Windows 凭据管理器中的 API Key？</p><button disabled={busy} onClick={()=>setConfirmRemove(false)}>取消</button><button disabled={busy} onClick={()=>void act("uninstall",{value:"keep-key"})}>保留密钥并卸载</button><button disabled={busy} onClick={()=>void act("uninstall",{value:"clear-key"})}>清除密钥并卸载</button></div>}
    </div>
    <details className="pluginDetails" onToggle={e=>{if(e.currentTarget.open)void readKey();}}><summary>更多设置</summary><div className="pluginDetailsBody">
      <label className="settingsRow">模型<input maxLength={128} value={model} placeholder={status.presentation?.defaultModel??"deepseek-flash"} onChange={e=>setModel(e.currentTarget.value)} onBlur={()=>localStorage.setItem(modelKey,model.trim())}/></label>
      <label className="settingsRow">API Key <input type="password" value={secret} placeholder={keyStatus==="present"?"已配置":"输入你的 API Key"} autoComplete="off" onChange={e=>setSecret(e.currentTarget.value)}/></label>
      <div className="settingsRow"><small>密钥仅保存在 Windows 凭据管理器。</small><div className="toolActions">
        <button disabled={busy||!secret.trim()} onClick={()=>void act("key-save",{value:secret})}>保存密钥</button>
        <button disabled={busy||keyStatus==="missing"} onClick={()=>void act("key-clear")}>清除密钥</button>
      </div></div>
      <div className="settingsRow"><small>{authorization.consent?"已授权发送原文至 DeepSeek":"尚未授权发送原文"}</small><button type="button" disabled={!authorization.consent} onClick={async()=>{try{await authorization.update(false);setFeedback("已撤销翻译授权。已发送的请求无法撤回。");}catch(e){setFeedback(String(e));}}}>撤销授权</button></div>
      {keyStatus==="unknown"&&<p role="status">正在读取密钥状态…</p>}
      {keyStatus==="error"&&<div><p role="alert">无法读取密钥状态。</p><button type="button" onClick={()=>void readKey()}>重试</button></div>}
    </div></details>
    </>}
    {feedback&&<p role="status">{feedback}</p>}
  </article>;
}

export function TranslationPluginPage({presentation}:{presentation?:Presentation}){
  const [text,setText]=useState(""),[direction,setDirection]=useState("auto"),[output,setOutput]=useState(""),[message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const {consent,update}=useTranslationConsent();
  const revision=useRef(0), pending=useRef(false);
  useEffect(()=>()=>{revision.current++;},[]);
  useEffect(()=>{if(!consent){revision.current++;setOutput("");setMessage("");}},[consent]);
  function invalidate(){revision.current++;setOutput("");setMessage("");}
  async function translate(){
    if(!consent||localStorage.getItem(consentKey)!=="yes"||pending.current||!text.trim())return;
    if(Array.from(text).length>5000){setMessage("单次最多翻译 5,000 个字符。");return;}
    pending.current=true;setBusy(true);setMessage("");setOutput("");
    const request=++revision.current;
    try{const result=await command<string>("translate",{value:text,direction,model:readModel()});if(request===revision.current&&localStorage.getItem(consentKey)==="yes")setOutput(result);}
    catch(e){if(request===revision.current&&localStorage.getItem(consentKey)==="yes")setMessage(String(e));}
    finally{pending.current=false;setBusy(false);}
  }
  return <>
    <div className="toolbar translationLanguages">
      <IslandSelect aria-label="翻译方向" value={direction} onValue={value=>{invalidate();setDirection(value);}}>
        <option value="auto">自动中英互译</option><option value="zh-en">中译英</option><option value="en-zh">英译中</option>
      </IslandSelect><small>{presentation?.provider??"DeepSeek"}</small>
    </div>
    {!consent ? <section className="translationConsent" aria-label="翻译授权">
      <p>翻译内容将发送至 DeepSeek，并消耗你的账号额度</p>
      <button type="button" onClick={async()=>{try{await update(true);}catch{setMessage("无法保存授权，请重试。");}}}>同意并启用</button>
      {message&&<p role="alert">{message}</p>}
    </section> : <>
    <div className="translationContent">
      <label>原文<textarea aria-label="待翻译文字" placeholder={presentation?.inputHint??"输入要翻译的文字"} value={text} onChange={e=>{invalidate();setText(e.currentTarget.value);}}/></label>
      <section aria-label="译文"><strong>译文</strong><div className="translationOutput">{output||presentation?.outputHint||"译文会显示在这里"}</div></section>
      {message&&<p role="alert">{message}</p>}
    </div>
    <div className="translateAction toolActions">
      {output&&<button type="button" onClick={()=>void navigator.clipboard.writeText(output).then(()=>setMessage("已复制译文。"),()=>setMessage("无法复制译文。"))}>复制译文</button>}
      <button type="button" disabled={busy||!consent||!text.trim()} onClick={()=>void translate()}>{busy?"翻译中…":"翻译"}</button>
    </div>
    </>}
  </>;
}
