import {TranslationPluginSettings} from "./TranslationPlugin";
import {PLUGIN_PANEL_WIDTHS} from "./panelSize";
import {tierRoundness} from "./settings";
import { pluginNavigationId } from "./navigationOrder";
import {MessageHealth,MailHealth,PhoneHealth} from "./PluginHealthCards";
import { MailSettings } from './Mail';
import { MessageSettings } from "./Messages";
import { IslandSelect } from "./IslandControls";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import {capsuleEnabled, setCapsuleEnabled, usePluginCapsuleRevision} from "./pluginCapsule";
import type {CapsuleDescription} from "./pluginCapsule";
export type Manifest={schemaVersion:number;id:string;name:string;version:string;page:"external-page"|"quick-notes"|"pomodoro"|"messages"|"mail"|"phone-transfer";widthTier?:number|null;iconPng?:string|null;author?:string|null;description?:string|null;capsule?:CapsuleDescription|null};
export type Plugin={manifest:Manifest;enabled:boolean;heightTier:number;widthTier?:number|null;roundness:number;customRoundness:boolean};
export type PluginPage=`plugin:${string}`;
export const pluginPage=(id:string):PluginPage=>`plugin:${id}`;
export const pluginFor=(page:string,items:Plugin[])=>items.find(item=>pluginPage(item.manifest.id)===page);

export function usePlugins() {
  const [items,setItems]=useState<Plugin[]>([]);
  const [error,setError]=useState("");
  const [ready,setReady]=useState(!isTauri());
  const [reloads,setReloads]=useState<Record<string,number>>({});
  useEffect(()=>{
    if(!isTauri())return;
    let active=true, revision=0;
    async function load() {
      const current=++revision;
      try {
        const items=await invoke<Plugin[]>("plugins_list");
        if(active && current===revision){setItems(items);setError("");setReady(true);}
      }catch(error){if(active && current===revision)setError(String(error));}
    }
    const subscription=listen("island-plugins",()=>void load());
    const reloaded=listen<string>("island-plugin-reloaded",({payload})=>{
      if(active)setReloads(current=>({...current,[payload]:(current[payload]??0)+1}));
    });
    void subscription.then(load,()=>load());
    return ()=>{active=false;void subscription.then(stop=>stop(),()=>{});void reloaded.then(stop=>stop(),()=>{});};
  },[]);
  return {items,setItems,error,ready,reloads};
}

export function PluginIcon({manifest}:{manifest:Manifest}) {
  return manifest.iconPng
    ? <img className="pluginIcon" alt="" src={"data:image/png;base64,"+manifest.iconPng}/>
    : manifest.page==="phone-transfer" ? <svg className="pluginTransferIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="11" height="18" rx="2"/><path d="M7 17h3m2-6h9m-3-3 3 3-3 3"/>
    </svg>
    : (manifest.page==="messages" || manifest.page==="mail") ? <svg className="pluginMessageIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 7h16c0-1-2-2-2-7M10 20a2.3 2.3 0 0 0 4 0"/>
    </svg> : manifest.page==="pomodoro"
      ? <svg className="pluginTomatoIcon" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="currentColor" d="M7.9 8.7c1.6 0 2.7.7 4.1.7s2.5-.7 4.1-.7c3.5 0 5.5 2.6 5.5 5.8 0 4.5-4 7.4-9.6 7.4s-9.6-2.9-9.6-7.4c0-3.2 2-5.8 5.5-5.8Z"/>
          <path fill="currentColor" d="M11.3 7.8C8.5 7.5 7 5.8 6.7 3.5c2.6-.2 4.4.8 5.4 2.5 1-1.9 2.9-3.1 5.5-3.2-.3 2.6-2.2 4.5-5.2 5.1Z"/>
        </svg>
      : manifest.page==="quick-notes" ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6m-6 4h6m-6 4h3"/></svg>
      : manifest.id==="afloat-tools.link-collector" ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m10 14 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/></svg>
      : <span className="pluginDefaultIcon" aria-hidden="true">✦</span>;
}

function PluginCardInfo({manifest}:{manifest:Manifest}) {
  const bundled=manifest.id==="island.pomodoro" && manifest.page==="pomodoro";
  return <>
    <div className="pluginCardHeading"><span className="pluginCardIcon"><PluginIcon manifest={manifest}/></span>
      <div><h3>{manifest.name}</h3><small>作者：{manifest.author?.trim() || (bundled?"Island Rebuild":"未提供作者")}</small></div>
    </div>
    <p>{manifest.description?.trim() || (bundled?"在灵动岛安排专注和休息，随时查看剩余时间。":"暂无介绍")}</p>
  </>;
}

type NativePreview={id:"island.phone-transfer"|"island.translation";version:string;name:string;author:string;capability:string;notice:string};
type BundleIssue={id:string;name:string;state:"missing"|"failed"|"removed"|"updated";error?:string};
type ReloadTarget={id:string;version:string;native?:boolean};

export function PluginSettings({items,setItems,error,headerActions}:ReturnType<typeof usePlugins>&{headerActions?:HTMLElement|null}) {
  const [nativePackage,setNativePackage]=useState<{source:string;meta:NativePreview;target?:ReloadTarget}|null>(null);
  const [phoneVersion,setPhoneVersion]=useState("");
  const [bundles,setBundles]=useState<BundleIssue[]>([]);
  const [bundleError,setBundleError]=useState("");
  useEffect(()=>{
    if(!isTauri())return;
    let active=true,revision=0;
    const load=()=>{
      const current=++revision;
      void invoke<BundleIssue[]>("bundled_status").then(value=>{if(active&&current===revision){setBundles(value);setBundleError("");}},error=>{if(active&&current===revision)setBundleError(String(error));});
      void invoke<{version:string}|null>("phone_package_metadata").then(value=>{if(active&&current===revision)setPhoneVersion(value?.version??"");}).catch(()=>{if(active&&current===revision)setPhoneVersion("");});
    };
    const events=[listen("island-bundles-changed",load),listen("island-plugins",load)];
    void Promise.allSettled(events).then(()=>{if(active)load();});
    return ()=>{active=false;for(const event of events)void event.then(stop=>stop(),()=>{});};
  },[]);
  const [candidate,setCandidate]=useState<{source:string;manifest:Manifest;target?:ReloadTarget}|null>(null);
  const [message,setMessage]=useState("");
  const [remove,setRemove]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const feedback=useRef<HTMLDivElement>(null);
  function revealFeedback(){feedback.current?.focus({preventScroll:true});}
  useEffect(()=>{if(candidate||nativePackage||message)revealFeedback();},[candidate,nativePackage,message]);
  const reloadFile=useRef<HTMLInputElement>(null);
  const reloadTarget=useRef<ReloadTarget>(undefined);
  function chooseReload(target:ReloadTarget){
    reloadTarget.current=target;
    reloadFile.current?.click();
  }
  async function inspect(file:File,target?:ReloadTarget) {
    setBusy(true);setMessage("");setCandidate(null);setNativePackage(null);revealFeedback();
    try{
      if(file.size>64*1024*1024)throw Error("插件包过大。");
      const source=await file.text();
      if(/\.island-(plugin|translation)$/i.test(file.name)){
        const meta=await invoke<NativePreview|null>("native_plugin_inspect",{source});
        if(meta){
          if(target && (!target.native || target.id!==meta.id))throw Error("所选文件与当前插件不匹配。");
          setNativePackage({source,meta,target});setMessage("");return;
        }
      }
      if(file.size>1200000)throw Error("页面插件或清单过大。");
      const manifest=await invoke<Manifest>("plugin_inspect",{source});
      if(target && (target.native || target.id!==manifest.id))throw Error("所选文件与当前插件不匹配。");
      setCandidate({source,manifest,target});setMessage("");
    }catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  }
  async function change(command:string,args:Record<string,unknown>) {
    setBusy(true);
    try{
      setItems(await invoke<Plugin[]>(command,args));
      if(command==="plugin_remove" && args.id==="island.phone-transfer")setPhoneVersion("");
      setCandidate(null);setRemove(null);setMessage(command==="plugin_install" && candidate ? (args.replaceId?"已重新加载：":"已安装：")+candidate.manifest.name+" · "+candidate.manifest.version : "");
    }catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  }
  const patch=(id:string,value:object)=>void change("plugin_change",{id,change:value});
  const installed=candidate && !candidate.target && items.some(item=>item.manifest.id===candidate.manifest.id && item.manifest.version===candidate.manifest.version);
  const itemImport=<label className="pluginImport">导入插件<input type="file" accept=".json,.island-plugin,.island-page,.island-translation" disabled={busy || !isTauri()} onChange={event=>{
        const file=event.currentTarget.files?.[0];
        if(file)void inspect(file);
        event.currentTarget.value="";
      }}/></label>;
  return <section className="settingsGroup pluginSettingsLayout">
    {headerActions ? createPortal(itemImport,headerActions) : itemImport}

    <input ref={reloadFile} type="file" hidden accept=".json,.island-plugin,.island-page,.island-translation" onChange={event=>{
      const file=event.currentTarget.files?.[0], target=reloadTarget.current;
      event.currentTarget.value="";
      reloadTarget.current=undefined;
      if(file && target)void inspect(file,target);
    }}/>
    <p className="settingsHint">选择 .island-plugin 插件包。也兼容旧版 .island-page、.island-translation 和 JSON 清单。</p>
    <div className="pluginInstallFeedback" tabIndex={-1} ref={feedback}>
    {busy && <p role="status">{candidate||nativePackage?"正在处理插件…":"正在处理…"}</p>}
    {(message || error) && <p role="status">{message || error}</p>}
    {nativePackage&&<section className="settingsCard pluginTile"><strong>{nativePackage.target?"等待确认重新加载":"等待确认安装"} · {nativePackage.meta.name} · v{nativePackage.meta.version}</strong>
      {nativePackage.target&&<small>当前版本 {nativePackage.target.version || "未安装功能包"} · 所选版本 {nativePackage.meta.version}</small>}
      <small>作者：{nativePackage.meta.author} · 已验证发布签名</small>
      <p className="pluginInstallDescription">{nativePackage.meta.notice}</p>
      <div className="pluginActions"><button disabled={busy} onClick={async()=>{
        setBusy(true);setMessage("");
        try{
          if(nativePackage.meta.id==="island.translation"){
            const version=await invoke<string>("translation_plugin",{action:nativePackage.target?"reload":"install",source:nativePackage.source});
            setNativePackage(null);setMessage((nativePackage.target?"已重新加载":"已安装")+" DeepSeek 翻译 "+version);return;
          }
          const version=await invoke<string>("phone_package_install",{source:nativePackage.source,reload:Boolean(nativePackage.target)});
          setPhoneVersion(version);setNativePackage(null);
          const existing=items.find(item=>item.manifest.id==="island.phone-transfer");
          if(!existing)setItems(await invoke<Plugin[]>("plugin_install",{source:JSON.stringify({schemaVersion:1,id:"island.phone-transfer",name:"手机互传",version:"1.0.0",page:"phone-transfer",author:"Island Rebuild"})}));
          setMessage((nativePackage.target?"已重新加载":"已安装")+"手机互传 "+version);
        }catch(error){setMessage(String(error));}finally{setBusy(false);}
      }}>{nativePackage.target?"确认重新加载":"确认安装"}</button><button disabled={busy} onClick={()=>setNativePackage(null)}>取消</button></div>
    </section>}
    {candidate && <section className="settingsGroup"><h2>{candidate.target?"等待确认重新加载":installed?"此版本已安装":"尚未安装 · 等待确认"}</h2><div className="pluginCards"><article className="settingsCard pluginTile">
      <PluginCardInfo manifest={candidate.manifest}/>
      {candidate.target&&<small>当前版本 {candidate.target.version} · 所选版本 {candidate.manifest.version}</small>}
      {candidate.manifest.page==="external-page"&&<small>v{candidate.manifest.version} · 推荐宽度 {PLUGIN_PANEL_WIDTHS[(candidate.manifest.widthTier??2)-1]} px · 仅保存本插件设置</small>}
      <div className="pluginActions">
        <button disabled={busy || installed===true} onClick={()=>void change("plugin_install",{source:candidate.source,replaceId:candidate.target?.id})}>{candidate.target?"确认重新加载":installed?"已安装":"安装并启用"}</button>
        <button disabled={busy} onClick={()=>setCandidate(null)}>取消</button>
      </div>
    </article></div></section>}
    </div>
    <div className="pluginInstalledScroll">
    <h2>已安装</h2>
    {bundleError&&<p role="alert">无法读取随附插件：{bundleError}</p>}
    {bundles.some(item=>item.state==="updated")&&<section className="settingsGroup"><h2>随附插件已自动升级</h2>{bundles.filter(item=>item.state==="updated").map(item=><p key={item.id} role="status">{item.name} · {item.error}</p>)}</section>}
    {bundles.some(item=>item.state!=="removed"&&item.state!=="updated")&&<section className="settingsGroup"><h2>随附插件安装与升级</h2>
      {bundles.filter(item=>item.state!=="removed"&&item.state!=="updated").map(item=><div key={item.id} className="settingsCard pluginTile">
        <h3>{item.name}</h3><p>{item.error || "尚未安装或功能包缺失。"}</p>
        <div className="pluginActions"><button disabled={busy} onClick={async()=>{
          setBusy(true);setMessage("");
          try{await invoke("bundled_restore",{id:item.id});setMessage("随附插件检查完成。");}
          catch(error){setMessage(String(error));}finally{setBusy(false);}
        }}>{item.state==="failed"?"重试":"补装"}</button></div>
      </div>)}
    </section>}
    <div className="pluginCards">
    <TranslationPluginSettings onReload={version=>chooseReload({id:"island.translation",version,native:true})} reloadBusy={busy}/>
    {items.map(({manifest,enabled,roundness,heightTier,widthTier,customRoundness})=><article className="settingsCard pluginTile" key={manifest.id}>
      <PluginCardInfo manifest={manifest}/>
      {manifest.page==="phone-transfer"&&<small>{phoneVersion?"功能包 "+phoneVersion:"尚未安装功能包"}</small>}
      {!enabled?<p className="pluginHealth">已停用</p>:manifest.page==="messages"?<MessageHealth id={manifest.id}/>:manifest.page==="mail"?<MailHealth open={()=>{const details=document.querySelector<HTMLDetailsElement>("#mail-plugin-settings");if(details){details.open=true;details.querySelector("summary")?.focus();}}}/>:manifest.page==="phone-transfer"?<PhoneHealth/>:null}
      <div className="pluginActions">
        <button disabled={busy} onClick={()=>patch(manifest.id,{enabled:!enabled})}>{enabled?"停用":"启用"}</button>
        <button disabled={busy||!isTauri()} onClick={()=>chooseReload({id:manifest.id,version:manifest.page==="phone-transfer"?phoneVersion:manifest.version,native:manifest.page==="phone-transfer"})}>重新加载</button>
        <button disabled={busy} aria-expanded={remove===manifest.id} onClick={()=>setRemove(manifest.id)}>卸载</button>
      </div>
      {remove===manifest.id && <div className="islandConfirm islandMotionIn" role="group" aria-label={"卸载"+manifest.name}
        onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();(event.currentTarget.previousElementSibling?.lastElementChild as HTMLElement)?.focus();setRemove(null);}}}>
        <p>{manifest.page==="pomodoro"?"卸载会清除面板设置、专注与休息时长及当前计时。":manifest.page==="messages"?"卸载会停止接收并清除本次消息提醒。":manifest.page==="mail"?"卸载会停止收件并清除本地邮箱账号和授权码。":manifest.page==="phone-transfer"?"卸载会停止当前传输，已收到的文件会保留。":"卸载会清除面板设置，保留已有速记内容。"}</p>
        <div className="toolActions">
          <button autoFocus disabled={busy} onClick={event=>{(event.currentTarget.closest(".islandConfirm")?.previousElementSibling?.lastElementChild as HTMLElement)?.focus();setRemove(null);}}>取消</button>
          <button className="islandDanger" disabled={busy} onClick={()=>void change("plugin_remove",{id:manifest.id})}>确认卸载</button>
        </div>
      </div>}
      <details className="pluginDetails" id={manifest.page==="mail"?"mail-plugin-settings":undefined}><summary>更多设置</summary><div className="pluginDetailsBody">{manifest.page==="messages" && enabled && <MessageSettings id={manifest.id}/>}{manifest.page==="mail" && enabled && <MailSettings/>}{manifest.capsule && manifest.id!=="afloat-tools.network-traffic" && <PluginCapsuleToggle id={manifest.id} disabled={!enabled}/>}
      <div className="pluginActions">
        <small>v{manifest.version}</small>

      </div>
      <label className="settingsRow">面板宽度
        <IslandSelect disabled={busy} value={widthTier??0} onValue={value=>patch(manifest.id,Number(value)?{widthTier:Number(value)}:{resetWidthTier:true})}>
          <option value={0}>插件默认 · {PLUGIN_PANEL_WIDTHS[(manifest.widthTier??2)-1]??560} px</option>
          {PLUGIN_PANEL_WIDTHS.map((width,i)=><option key={width} value={i+1}>{i+1} 档 · {width} px</option>)}
        </IslandSelect>
      </label>
      <label className="settingsRow">面板高度
        <IslandSelect disabled={busy} value={heightTier} onValue={value=>patch(manifest.id,{heightTier:Number(value)})}>
          {[1,2,3,4,5].map(tier=><option key={tier} value={tier}>{tier} 档</option>)}
        </IslandSelect>
      </label>
      <form className="settingsRow" onSubmit={event=>{
        event.preventDefault();
        const amount=Number(new FormData(event.currentTarget).get("roundness"));
        if(Number.isFinite(amount))patch(manifest.id,{roundness:Math.max(0,Math.min(50,Math.round(amount)))});
      }}>
        <label>面板圆角 <input key={customRoundness?roundness:tierRoundness(heightTier,22)} name="roundness" type="number" min={0} max={50} required defaultValue={customRoundness?roundness:tierRoundness(heightTier,22)}/> %</label>
        <button disabled={busy}>保存</button>
        {customRoundness && <button type="button" disabled={busy} onClick={()=>patch(manifest.id,{resetRoundness:true})}>恢复默认圆角</button>}
      </form>
      </div></details>
    </article>)}
    </div>

  </div>

  </section>;
}


export function pluginNavigation(items:Plugin[]){
  const chat=items.find(item=>item.manifest.page==="messages");
  return items.filter(({manifest})=>manifest.page!=="mail"||!chat).map(item=>({
    id:pluginNavigationId(item.manifest),
    page:pluginPage(item.manifest.id),
    label:item.manifest.name,
    manifest:item.manifest,
  }));
}

function PluginCapsuleToggle({id,disabled}:{id:string;disabled:boolean}){
  usePluginCapsuleRevision();
  return <label><input type="checkbox" disabled={disabled} checked={capsuleEnabled(id)} onChange={e=>setCapsuleEnabled(id,e.target.checked)}/> 小胶囊显示</label>;
}
