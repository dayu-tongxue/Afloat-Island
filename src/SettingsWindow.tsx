import {useBottomFade} from "./useBottomFade";
import { GlassLayerInspector } from "./GlassLayerInspector";
import { glassLayers, type GlassLayer } from "./glassLayers";
import { IslandSelect } from "./IslandControls";
import appIcon from "../src-tauri/icons/logo.png?url";
import {TaskSettings} from "./TaskSettings";
import {RoundnessControl} from "./RoundnessControl";
import {TimerIcon} from "./TimerIcon";
import {AboutSettings} from "./AboutSettings";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CAPSULE_WIDTH_PRESETS, labels, type Activity } from "./capsule";
import { PluginSettings, PluginIcon, pluginNavigation, usePlugins } from "./Plugins";
import {CategoryGlyph} from "./CategoryBar";
import {NavigationSettings} from "./NavigationSettings";
import {orderNavigation} from "./navigationOrder";
import { ShortcutSettings } from "./ShortcutSettings";
import { LibrarySettings } from "./LibraryPanels";
import { CodexSettings } from "./CodexPanel";
import { MusicControlSettings, MusicSettings } from "./MusicSettings";
import { PANEL_HEIGHTS } from "./panelSize";
import { visiblePages, fields, releaseSettingsTheme, shadowDefaults, heightKey, load, pages, sanitize, SETTINGS_EVENT, SETTINGS_KEY, roundnessKey, pageRoundness, type Page, type PreviewTarget, type Settings } from "./settings";

const desktopWindow = isTauri() ? getCurrentWindow() : null;
const resizeEdges = ["North", "NorthEast", "East", "SouthEast", "South", "SouthWest", "West", "NorthWest"] as const;

const categoryGroups = [
  {label:"应用", items:[["general","通用"],["navigation","导航模块"]]},
  {label:"外观", items:[["appearance","外观"],["material","小岛材质"]]},
  {label:"功能", items:[["tasks","待办与日记"],["music","音乐"],["agent","AI 会话"],["library","剪贴板与文件"],["plugins","插件"]]},
  {label:"支持", items:[["about","关于与维护"]]},
] as const;
const categories = categoryGroups.flatMap(group=>[...group.items] as ReadonlyArray<typeof categoryGroups[number]["items"][number]>);
type Category = typeof categories[number][0];
type SettingsTheme = "system" | "light" | "dark";
const releaseDefaults = sanitize(null);
const themeKey = "island-settings-theme";
const settingIcons: Record<Category, string> = {
  general:"M5 7h14M5 12h14M5 17h14M9 5v4m6 1v4m-6 1v4",
  navigation:"M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  appearance:"M4 8h16v8H4zM8 8v8m8-8v8",
  material:"m12 3 8 9-8 9-8-9zM12 3v18",
  tasks:"m4 8 2 2 4-5m2 4h8M4 17h16",
  music:"M10 17V6l9-2v11m-9 2a3 2 0 1 1-6 0 3 2 0 0 1 6 0m9-2a3 2 0 1 1-6 0 3 2 0 0 1 6 0",
  agent:"M4 5h16v11H9l-5 4zM8 9h8m-8 3h5",
  library:"M7 4h10v4H7zM7 6H4v15h16V6h-3M8 12h8m-8 4h8",
  plugins:"M4 5h7v7H4zM13 12h7v7h-7zM15 4v5m-2-2.5h5M4 17h5",
  about:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 8v6m0-10v.5",
};

function Segments<T extends string | number>({label,value,options,onChange}:{label:string;value:T;options:readonly (readonly [T,string])[];onChange:(value:T)=>void}) {
  return <div className="settingsSegments" role="group" aria-label={label}>
    {options.map(([key,name])=><button key={key} type="button" aria-pressed={key===value} onClick={()=>onChange(key)}>{name}</button>)}
  </div>;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="settingsGroup">
    <h2>{title}</h2>
    <div className="settingsCard">{children}</div>
  </section>;
}

function NumericRow({ name, value, min, max, step, onChange }: {
  name: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const adjust = (direction: number) =>
    onChange(Math.min(max, Math.max(min, Number((value + direction * step).toFixed(8)))));
  return <div className="settingsRow">
    <span>{name}</span>
    <div className="numberStepper">
      <button type="button" aria-label={"减少" + name} disabled={value <= min} onClick={() => adjust(-1)}>−</button>
      <input aria-label={name} type="number" min={min} max={max} step={step} value={draft ?? value}
        onChange={event => setDraft(event.target.value)}
        onBlur={event => {
          const next = event.currentTarget.valueAsNumber;
          setDraft(null);
          if (Number.isFinite(next) && next !== value) onChange(next);
        }}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}/>
      <button type="button" aria-label={"增加" + name} disabled={value >= max} onClick={() => adjust(1)}>＋</button>
    </div>
  </div>;
}

type RecoveryHealth={issues:{module:string;message:string}[];pending_credentials:number};
function DataRecovery({always}:{always:boolean}){
  const [health,setHealth]=useState<RecoveryHealth>();
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const revision=useRef(0);
  useEffect(()=>{
    let live=true;
    if(!isTauri())return;
    async function check(){
      const request=revision.current;
      try{
        const result=await invoke<RecoveryHealth>("module_recovery",{action:"status"});
        if(live&&request===revision.current)setHealth(result);
      }catch{}
    }
    void check();
    const timer=window.setInterval(()=>void check(),2500);
    return ()=>{live=false;clearInterval(timer);};
  },[]);
  async function action(action:"retry"|"open"){
    const request=++revision.current;
    setBusy(true);setMessage("");
    try{
      const result=await invoke<RecoveryHealth>("module_recovery",{action});
      if(request!==revision.current)return;
      setHealth(result);
      if(action==="retry")setMessage(result.issues.length||result.pending_credentials?"仍有项目待恢复。":"数据模块可用。");
    }catch(error){if(request===revision.current)setMessage(String(error));}
    finally{if(request===revision.current)setBusy(false);}
  }
  if(!always&&!health?.issues.length&&!health?.pending_credentials)return null;
  return <Group title="数据恢复">
    {health?.issues.map(issue=><p key={issue.module} className="settingsError" role="alert">{issue.module}：{issue.message}</p>)}
    {Boolean(health?.pending_credentials)&&<p role="status">有 {health?.pending_credentials} 个邮箱凭据待清理。</p>}
    <div className="settingsRow toolActions">
      <button type="button" disabled={busy||!isTauri()} onClick={()=>void action("open")}>打开数据目录</button>
      <button type="button" disabled={busy||!isTauri()} onClick={()=>void action("retry")}>重试</button>
    </div>
    {message&&<p role="status">{message}</p>}
  </Group>;
}

export function SettingsWindow() {
  const scrollRoot=useRef<HTMLElement>(null);
  useBottomFade(scrollRoot,true,"settings");
  const [theme,setTheme]=useState<SettingsTheme>(()=>{
    const saved=localStorage.getItem(themeKey);
    return saved==="light" || saved==="dark" || saved==="system" ? saved : releaseSettingsTheme;
  });
  useEffect(()=>{localStorage.setItem(themeKey,theme);},[theme]);
  const [version, setVersion] = useState("");
  useEffect(() => {
    if (!desktopWindow) return;
    let mounted = true;
    void getVersion().then(value => {
      if (mounted) setVersion(value);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const [settings, setSettings] = useState(load);
  const plugins=usePlugins();
  const pluginRows=pluginNavigation(plugins.items);
  const cachedNavigationIds=[...pages.map(([id])=>({id})),...pluginRows];
  useEffect(()=>{
    if(!plugins.ready)return;
    const order=orderNavigation(cachedNavigationIds,settings.navigationOrder).map(({id})=>id);
    const hidden= settings.hiddenPluginNavigation.filter(id=>order.includes(id));
    if(order.join(",")!==settings.navigationOrder.join(",") || hidden.length!==settings.hiddenPluginNavigation.length)
      changeSettings({...settings,navigationOrder:order,hiddenPluginNavigation:hidden});
  },[plugins.ready,plugins.items,settings.navigationOrder,settings.hiddenPluginNavigation]);
  const [startupError,setStartupError]=useState("");
  const [startup, setStartup] = useState(false);
  const [startupBusy, setStartupBusy] = useState(Boolean(desktopWindow));
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => {
    if (!desktopWindow) return;
    void invoke<boolean>("startup_enabled").then(setStartup).catch(()=>setStartupError("无法读取开机自启动状态")).finally(()=>setStartupBusy(false));
  }, []);
  async function changeStartup(enabled: boolean) {
    setStartupBusy(true);
    try {
      if (desktopWindow) await invoke("set_startup", {enabled});
      setStartup(enabled);
      setStartupError("");
      return true;
    } catch {
      setStartupError("无法修改开机自启动");
      return false;
    } finally { setStartupBusy(false); }
  }
  const [activity, showActivity] = useState<Activity>("empty");
  const [textDestination,setTextDestination]=useState(()=>localStorage.getItem("island-text-destination")??"choose");
  const [pluginHeaderActions,setPluginHeaderActions]=useState<HTMLDivElement|null>(null);
  const [category, setCategory] = useState<Category>("general");
  const [appearanceUnlocked, setAppearanceUnlocked] = useState(false);
  const aboutClicks = useRef(0);
  const visibleCategoryGroups = categoryGroups.map(({label,items}) => ({
    label, items: ([...items] as typeof categories).filter(([key]) => key !== "appearance" || appearanceUnlocked),
  }));

  function chooseCategory(next: Category, unlockClick = false) {
    if (next === "appearance" && !appearanceUnlocked) return;
    if (next !== "about") aboutClicks.current = 0;
    else if (unlockClick && !appearanceUnlocked && ++aboutClicks.current === 10) setAppearanceUnlocked(true);
    setCategory(next);
  }
  const [error, setError] = useState("");
  const previewing = useRef(false);
  const [resetFeedback,setResetFeedback]=useState("");
  const [previewActive, setPreviewActive] = useState(false);
  const [shown, setShown] = useState(!desktopWindow);
  const [shelfCount,setShelfCount]=useState(0);
  useEffect(()=>{
    if(!shown || category!=="appearance" || !isTauri())return;
    let active=true;
    const read=()=>void invoke<number>("library_shelf_count").then(count=>{if(active)setShelfCount(count);}).catch(()=>{});
    read();
    const timer=window.setInterval(read,1000);
    return ()=>{active=false;clearInterval(timer);};
  },[shown,category]);
  useEffect(() => {
    const win = desktopWindow;
    if (!win) return;
    let active = true;
    const syncVisibility = () => void Promise.all([win.isVisible(), win.isMinimized()]).then(([visible, minimized]) => {
      if (active) setShown(visible && !minimized);
    }).catch(() => {});
    const subscription = listen<boolean>("island-settings-visibility", ({payload}) => {
      if (!active) return;
      if (!payload) {
        aboutClicks.current = 0;
        setAppearanceUnlocked(false);
        setCategory(current => current === "appearance" ? "about" : current);
      }
      setShown(payload);
    });
    void subscription.catch(() => {});
    window.addEventListener("focus", syncVisibility);
    syncVisibility();
    return () => {
      active = false;
      window.removeEventListener("focus", syncVisibility);
      void subscription.then(unlisten => unlisten(), () => {});
    };
  }, []);

  function windowAction(action: "minimize" | "close") {
    if (!desktopWindow) {
      if (action === "close") window.close();
      return;
    }
    endPreview();
    setShown(false);
    void desktopWindow[action]().catch(() => {
      setShown(true);
      setError("无法操作设置窗口");
    });
  }

  const [soloLayer, setSoloLayer] = useState<GlassLayer | null>(null);
  function sync(update: { settings?: Settings; activity?: Activity; previewPage?: PreviewTarget; endPreview?: boolean; hiddenGlass?: GlassLayer[] }) {
    if (isTauri()) {
      void invoke("sync_visual_settings", { update }).catch(() => setError("无法同步到小岛"));
    } else {
      const channel = new BroadcastChannel(SETTINGS_EVENT);
      channel.postMessage(update);
      channel.close();
    }
  }

  function endPreview() {
    if (!previewing.current) return;
    previewing.current = false;
    setPreviewActive(false);
    setSoloLayer(null);
    sync({endPreview:true,activity:"empty"});
  }

  useEffect(() => { endPreview(); setResetFeedback(""); }, [shown, category]);
  useEffect(() => {
    const win = desktopWindow;
    if (!win || !previewActive) return;
    const interval = setInterval(() => void Promise.all([win.isVisible(), win.isMinimized()]).then(([visible, minimized]) => {
      if (!visible || minimized) setShown(false);
    }).catch(() => {}), 250);
    return () => clearInterval(interval);
  }, [previewActive]);
  useEffect(() => {
    const stop = () => endPreview();
    window.addEventListener("pagehide", stop);
    return () => window.removeEventListener("pagehide", stop);
  }, []);

  function changeSettings(next: Settings, previewPage?: PreviewTarget) {
    const clean = sanitize(next);
    setSettings(clean);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
      setError("");
      sync({settings:clean, previewPage:previewing.current ? previewPage : undefined});
      return true;
    } catch {
      setError("无法保存视觉设置");
      return false;
    }
  }

  function numbers(preview: PreviewTarget | undefined, ...keys: (keyof typeof fields)[]) {
    return keys.map(key => {
      const [name, min, max, step] = fields[key];
      return <NumericRow key={key} name={name} value={settings[key]} min={min} max={max} step={step}
        onChange={value => changeSettings({...settings,[key]:value}, preview)}/>;
    });
  }

  const liquidGlassControls=()=><Group title="液态玻璃">
              <div className="roundnessRow">
                <NumericRow name="折射强度（px）" value={settings.liquidRefractionStrength}
                  min={fields.liquidRefractionStrength[1]} max={fields.liquidRefractionStrength[2]} step={1}
                  onChange={value=>changeSettings({...settings,liquidRefractionStrength:value}, "current")}/>
                <input type="range" aria-label="折射强度滑块" min={fields.liquidRefractionStrength[1]} max={fields.liquidRefractionStrength[2]}
                  step={1} value={settings.liquidRefractionStrength}
                  onChange={event=>changeSettings({...settings,liquidRefractionStrength:event.currentTarget.valueAsNumber}, "current")}/>
              </div>
              <div className="roundnessRow">
                <NumericRow name="弯曲范围（px）" value={settings.liquidBendRange}
                  min={fields.liquidBendRange[1]} max={fields.liquidBendRange[2]} step={1}
                  onChange={value=>changeSettings({...settings,liquidBendRange:value}, "current")}/>
                <input type="range" aria-label="弯曲范围滑块" min={fields.liquidBendRange[1]} max={fields.liquidBendRange[2]}
                  step={1} value={settings.liquidBendRange} onChange={event=>changeSettings({...settings,liquidBendRange:event.currentTarget.valueAsNumber}, "current")}/>
              </div>
              <div className="roundnessRow">
                <NumericRow name="背景模糊（px）" value={settings.liquidBackgroundBlur}
                  min={fields.liquidBackgroundBlur[1]} max={fields.liquidBackgroundBlur[2]} step={1}
                  onChange={value=>changeSettings({...settings,liquidBackgroundBlur:value}, "current")}/>
                <input type="range" aria-label="背景模糊滑块" min={fields.liquidBackgroundBlur[1]} max={fields.liquidBackgroundBlur[2]}
                  step={1} value={settings.liquidBackgroundBlur}
                  onChange={event=>changeSettings({...settings,liquidBackgroundBlur:event.currentTarget.valueAsNumber}, "current")}/>
              </div>
              <div className="roundnessRow">
                <NumericRow name="边缘色散（%）" value={settings.liquidEdgeDispersion} min={0} max={50} step={1}
                  onChange={value=>changeSettings({...settings,liquidEdgeDispersion:value}, "current")}/>
                <input type="range" aria-label="边缘色散滑块" min={0} max={50} step={1} value={settings.liquidEdgeDispersion}
                  onChange={event=>changeSettings({...settings,liquidEdgeDispersion:event.currentTarget.valueAsNumber}, "current")}/>
              </div>
              <label className="settingsRow">染色和高光
                <input className="settingsSwitch" type="checkbox" checked={Boolean(settings.liquidFinishEnabled)}
                  onChange={event=>changeSettings({...settings,liquidFinishEnabled:Number(event.target.checked)}, "current")}/>
              </label>
              {Boolean(settings.liquidFinishEnabled) && <>
                <label className="settingsRow">染色颜色
                  <input className="liquidTintPicker" type="color" value={settings.liquidTintColor}
                    onChange={event=>changeSettings({...settings,liquidTintColor:event.currentTarget.value}, "current")}/>
                </label>
                {numbers("current", "liquidTintStrength","liquidHighlightStrength")}
                          </>}
            </Group>;

  return <main ref={scrollRoot} className="settingsWindow" data-settings-theme={theme} onContextMenu={event=>event.preventDefault()}>
    <section className="settingsShell">
      <div className="settingsLayout">
        <header className="settingsTitlebar" onPointerDown={event => {
          if (!desktopWindow || event.button !== 0 || (event.target as Element).closest("button")) return;
          event.preventDefault();
          void desktopWindow.startDragging().catch(() => setError("无法拖动设置窗口"));
        }}>
          <span className="settingsBrand"><img src={appIcon} alt=""/>Afloat Island 设置</span>
          <div className="settingsWindowActions">
            <button type="button" aria-label="最小化" title="最小化" onClick={() => windowAction("minimize")}>−</button>
            <button type="button" aria-label="关闭" title="关闭" onClick={() => windowAction("close")}>×</button>
          </div>
        </header>
        <nav className="settingsNav" aria-label="设置分类">
          {visibleCategoryGroups.map(({label,items})=><div key={label} className="settingsNavGroup" role="group" aria-label={label}>
            {label!=="支持" && <span aria-hidden="true">{label}</span>}
            {items.map(([key,name])=><button type="button" key={key} aria-pressed={category===key}
              onClick={()=>chooseCategory(key,true)}><i className="settingsNavIcon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={settingIcons[key]}/></svg></i>{name}</button>)}
          </div>)}
        </nav>
        <label className="settingsCategoryPicker">
          <span>设置分类</span>
          <IslandSelect value={category} onValue={value=>chooseCategory(value as Category)}>
            {visibleCategoryGroups.map(({label,items})=><optgroup key={label} label={label}>
              {items.map(([key,name])=><option key={key} value={key}>{name}</option>)}
            </optgroup>)}
          </IslandSelect>
        </label>
        <div key={category} className="settingsPane">
          <header className="settingsPageHeader"><div><h1>{category === "about" && !appearanceUnlocked && <button className="settingsAboutTap" type="button" onClick={()=>chooseCategory("about",true)}>关于与维护</button>}<span className={category === "about" && !appearanceUnlocked ? "settingsAboutHeading" : undefined}>{categories.find(([key]) => key === category)?.[1]}</span></h1>
            <p>{{general:"管理启动行为、游戏模式和快捷键。",navigation:"调整岛上分类的顺序和显示。",about:"查看版本、更新日志和诊断工具。",appearance:"调整位置、尺寸、动画、光效和设置主题。",material:"选择小岛使用的材质。",tasks:"管理未完成待办的跨天处理，或按日期导出记录。",music:"选择播放来源，查看播放器适配。",agent:"管理 Codex 连接、会话列表和提醒。",library:"管理剪贴板历史和文件中转。",plugins:"安装、启用和管理扩展功能。"}[category]}</p>
            </div>
            {(category==="appearance" || category==="material") && <div className="settingsPreviewActions">{previewActive&&<span role="status">预览中</span>}{previewActive&&category==="appearance"&&<button type="button" onClick={()=>sync({previewPage:"animation",activity})}>重播动画</button>}<button type="button" aria-pressed={previewActive} onClick={()=>{
              if(previewing.current){endPreview();return;}
              previewing.current=true;setPreviewActive(true);
              sync({previewPage:"current"});
            }}>{previewActive?"结束预览":"预览"}</button></div>}
            {category==="plugins" && <div className="settingsHeaderActions" ref={setPluginHeaderActions}/>}
          </header>
          <div className="settingsContent" data-settings-page={category}>
          <DataRecovery key={category} always={category==="general"}/>
          {error && <p className="settingsError" role="alert">{error}</p>}
          {category === "about" && <>
            <AboutSettings version={version} historyUnlocked={appearanceUnlocked}/>
            <Group title="维护">
              <label className="settingsRow">导入视觉参数
                <span className="pluginImport">选择 JSON<input aria-label="导入视觉参数" type="file" accept=".json" onChange={async event => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  if (!file) return;
                  try {
                    const parsed: unknown = JSON.parse(await file.text());
                    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("Invalid settings");
                    changeSettings(sanitize(parsed));
                  } catch { setError("无法读取设置 JSON"); }
                  finally { input.value = ""; }
                }}/></span>
              </label>
              <div className="settingsRow">
                <span>{confirmReset ? "恢复全部设置默认值？待办和用时会保留。" : "恢复默认值"}</span>
                {confirmReset ? <span className="toolActions">
                  <button onClick={()=>setConfirmReset(false)}>取消</button>
                  <button className="islandDanger" disabled={startupBusy} onClick={async ()=>{
                    if (await changeStartup(false)) {
                      changeSettings(sanitize(null));
                      setTheme(releaseSettingsTheme);
                      showActivity("empty");
                      sync({activity:"empty"});
                      setConfirmReset(false);
                    }
                  }}>确认恢复</button></span> : <button onClick={()=>setConfirmReset(true)}>恢复</button>}
              </div>
            </Group>
          </>}
          {category === "plugins" && <PluginSettings {...plugins} headerActions={pluginHeaderActions}/>}
          {category === "library" && <LibrarySettings/>}
          {category === "music" && <MusicSettings/>}
          {category === "agent" && <CodexSettings settings={settings}
            saveCredits={(remaining,total)=>changeSettings({...settings,workbuddyRemaining:remaining,workbuddyTotal:total,workbuddyUpdatedAt:remaining<0?0:Date.now()})}
            change={(key,value)=>changeSettings({...settings,[key]:Number(value)})}/>}
          {category === "navigation" && <section className="settingsGroup">
              <h2>分类顺序与显示</h2>
              <label className="settingsRow">图标风格 <IslandSelect aria-label="图标风格" value={settings.navigationIconStyle} onValue={value=>changeSettings({...settings,navigationIconStyle:value==="mac"?"mac":"classic"})}><option value="classic">经典</option><option value="mac">圆润实心风格</option></IslandSelect></label>
              <NavigationSettings order={settings.navigationOrder} rows={[
                ...pages.map(([id,,label],index)=>{
                  const bit=1 << index, checked=Boolean(settings.navigationMask & bit);
                  const next={...settings,navigationMask:settings.navigationMask ^ bit};
                  return {id,label,icon:<CategoryGlyph id={id}/>,visible:checked,locked:!visiblePages(next).length,toggle:()=>changeSettings(next)};
                }),
                ...pluginRows.map(row=>{
                  const hidden=settings.hiddenPluginNavigation;
                  const visible=!hidden.includes(row.id);
                  return {...row,icon:<PluginIcon manifest={row.manifest}/>,visible,toggle:()=>changeSettings({
                    ...settings,hiddenPluginNavigation:visible?[...hidden,row.id]:hidden.filter(id=>id!==row.id),
                  })};
                }),
              ]} save={navigationOrder=>changeSettings({...settings,navigationOrder})}
                restoreVisibility={()=>changeSettings({...settings,navigationMask:127,hiddenPluginNavigation:[]})}/>
          </section>}
          {category === "general" && <>
            <Group title="启动与全屏">
              <label className="settingsRow">开机自启动
                <input className="settingsSwitch" type="checkbox" checked={startup} disabled={startupBusy}
                  onChange={event=>void changeStartup(event.target.checked)}/>
              </label>
              {startupError && <p className="settingsError" role="alert">{startupError}</p>}
              <label className="settingsRow">游戏模式
                <input className="settingsSwitch" type="checkbox" checked={Boolean(settings.gameQuiet)}
                  onChange={event=>changeSettings({...settings,gameQuiet:Number(event.target.checked)})}/>
              </label>
            </Group>
            <Group title="拖放"><label className="settingsRow">拖入文字 <IslandSelect aria-label="拖入文字" value={textDestination} onValue={value=>{localStorage.setItem("island-text-destination",value);setTextDestination(value);}}><option value="choose">每次选择</option><option value="todo">直接加入待办</option><option value="notes">直接存为速记</option><option value="links">直接收藏链接</option></IslandSelect></label></Group>
            <Group title="快捷键"><ShortcutSettings/></Group>
          </>}
          {category === "tasks" && <TaskSettings/>}
          {category === "appearance" && <>
            <Group title="位置">{numbers("current", "overallOffsetY", "capsuleOffsetY")}<div className="settingsRow"><button onClick={()=>{if(changeSettings({...settings,overallOffsetY:releaseDefaults.overallOffsetY,capsuleOffsetY:releaseDefaults.capsuleOffsetY},"current"))setResetFeedback("位置");}}>恢复默认位置</button>{resetFeedback==="位置"&&<small role="status">已恢复整体和面板偏移</small>}</div></Group>
            <Group title="第一阶段 · 细线">{numbers(undefined, "lineWidth", "lineHeight")}</Group>
            <Group title="第二阶段 · 胶囊">
              <label className="settingsRow">自动宽度
                <input className="settingsSwitch" type="checkbox" checked={Boolean(settings.collapsedAutoWidth)}
                  onChange={event => changeSettings({...settings,collapsedAutoWidth:Number(event.target.checked)})}/>
              </label>
              <label className="settingsRow">宽度档位
                <IslandSelect value={CAPSULE_WIDTH_PRESETS.includes(settings.collapsedWidth) ? settings.collapsedWidth : ""}
                  onValue={value => changeSettings({...settings,collapsedWidth:Number(value),collapsedAutoWidth:0})}>
                  <option value="" disabled>自定义</option>
                  {CAPSULE_WIDTH_PRESETS.map(width => <option key={width} value={width}>{width} px</option>)}
                </IslandSelect>
              </label>
              {numbers(undefined, "collapsedWidth", "collapsedHeight", "collapsedScale")}
            </Group>
            <Group title="第三阶段 · 面板">{numbers("current", "expandedScale", "islandSideBulge", "verticalBulge")}</Group>
            <Group title="面板高度">
              {pages.map(([tab,,label]) => {
                const key = heightKey(tab);
                return <label key={tab} className="settingsRow">{label}
                  <IslandSelect value={settings[key]} onValue={value => changeSettings({...settings,[key]:Number(value)}, tab)}>
                    {PANEL_HEIGHTS.map((height,index) => <option key={height} value={index+1}>{index+1} 档 · {height} px</option>)}
                  </IslandSelect>
                </label>;
              })}
            </Group>
            <Group title="面板圆角">{pages.map(([page,,label]) => {
              const key = roundnessKey(page);
              const current=pageRoundness(settings,page,shelfCount);
              const custom=settings.customPanelRoundness.includes(page);
              const adjust = (value: number) => {
                const next = Math.min(50, Math.max(0, Math.round(value)));
                if (next !== current) changeSettings({...settings,[key]:next,customPanelRoundness:custom?settings.customPanelRoundness:[...settings.customPanelRoundness,page]}, page);
              };
              return <div className="roundnessRow" key={key}>
                <NumericRow name={label + "圆角（%）"} value={current} min={0} max={50} step={1} onChange={adjust}/>
                <input type="range" aria-label={label + "圆角滑块"} min={0} max={50} step={1} value={current}
                  onChange={event=>adjust(event.currentTarget.valueAsNumber)}/>
                {custom && <button type="button" onClick={()=>changeSettings({...settings,[key]:releaseDefaults[key],customPanelRoundness:settings.customPanelRoundness.filter(id=>id!==page)},page)}>恢复默认圆角</button>}
              </div>;
            })}</Group>
            <MusicControlSettings roundness={settings.musicControlRoundness} onRoundness={value=>changeSettings({...settings,musicControlRoundness:value}, "music")}/>
          <Group title="计时控件">
              <RoundnessControl label="计时按钮圆角" value={settings.timerControlRoundness} change={value=>changeSettings({...settings,timerControlRoundness:value},"timer")}/>
              <div className="settingsRow" aria-label="开始、暂停与停止图标预览">
                <TimerIcon kind="play" roundness={settings.timerControlRoundness}/>
                <TimerIcon kind="pause" roundness={settings.timerControlRoundness}/>
                <TimerIcon kind="stop" roundness={settings.timerControlRoundness}/>
              </div>
            </Group>

            <Group title="内容入场动画">
              <div className="settingsRow">展开时的位移
                <Segments label="展开时的位移" value={settings.contentEntrance} options={[[0,"向下滑入"],[1,"左右分组滑入"],[2,"无位移"]]} onChange={value=>changeSettings({...settings,contentEntrance:value})}/>
              </div>
              <div className="roundnessRow">{numbers(undefined,"categoryEntranceOffset")}
                <input type="range" aria-label="白色分类胶囊开始时机滑块" min={fields.categoryEntranceOffset[1]} max={fields.categoryEntranceOffset[2]}
                  step={fields.categoryEntranceOffset[3]} value={settings.categoryEntranceOffset}
                  onChange={event=>changeSettings({...settings,categoryEntranceOffset:event.currentTarget.valueAsNumber})}/>
              </div>
              <div className="settingsRow"><small>相对面板停稳：负值提前，最早在最后一段展开开始时生效；正值延后。</small>
                <button type="button" onClick={()=>{if(changeSettings({...settings,categoryEntranceOffset:releaseDefaults.categoryEntranceOffset}))setResetFeedback("时机");}}>恢复默认时机</button>{resetFeedback==="时机"&&<small role="status">已恢复为 {releaseDefaults.categoryEntranceOffset} ms</small>}
              </div>
            </Group>
            <Group title="胶囊预览">
              <label className="settingsRow">胶囊演示
                <IslandSelect value={activity} onValue={value => {
                  const next = value as Activity;
                  showActivity(next);
                  if(previewing.current)sync({activity:next});
                }}>{Object.entries(labels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</IslandSelect>
              </label>
            </Group>

            <Group title="渐变">{numbers("current", "glassLiquidStart", "glassLiquidRange")}
<div className="roundnessRow">{numbers("current", "glassGradientCurve")}
<input type="range" aria-label="渐变弧度滑块" min={0} max={30} step={1} value={settings.glassGradientCurve}
onChange={event=>changeSettings({...settings,glassGradientCurve:event.currentTarget.valueAsNumber},"current")}/></div></Group>
            <Group title="投影">
              {(Object.keys(shadowDefaults) as (keyof typeof shadowDefaults)[]).map(key=>{
                const [label,min,max,step]=fields[key];
                return <div className="roundnessRow" key={key}>{numbers("current",key)}
                  <input type="range" aria-label={label+"滑块"} min={min} max={max} step={step} value={settings[key]}
                    onChange={event=>changeSettings({...settings,[key]:event.currentTarget.valueAsNumber},"current")}/></div>;
              })}
              <p className="settingsRow">0° 朝下，90° 朝右。不透明度 0% 隐藏投影。</p>
              <div className="settingsRow"><button type="button" onClick={()=>{if(changeSettings({...settings,...shadowDefaults},"current"))setResetFeedback("投影");}}>恢复默认投影</button>{resetFeedback==="投影"&&<small role="status">已恢复模糊、不透明度、距离和方向</small>}</div>
            </Group>
            <details className="settingsAdvanced"><summary>高级光效</summary>
            {liquidGlassControls()}
            <Group title="高光">{numbers("current", "glassHighlightOpacity", "glassSpotSize", "glassLowerSpotSize", "glassOuterSpotSize")}</Group>
            <Group title="波纹尺寸">{numbers("current", "audioGlowHeight", "audioGlowOuterHeight")}</Group>
            <Group title="波纹光效">{numbers("current", "audioGlowBrightness", "audioGlowOpacity", "audioGlowBlur", "audioGlowCoreDensity")}</Group>
            </details>
            <Group title="设置外观">
              <div className="settingsRow"><div>主题<p className="settingsRowHelp">主题仅应用到设置窗口。</p></div>
                <Segments label="设置主题" value={theme} options={[["system","跟随系统"],["light","浅色"],["dark","深色"]]} onChange={setTheme}/>
              </div>
            </Group>
          </>}
          {category === "material" && <>
            <Group title="材质">
              <label className="settingsRow">小岛材质
                <IslandSelect value={settings.classicMode} onValue={value=>changeSettings({...settings,classicMode:Number(value)}, "current")}>
                  <option value={0}>玻璃</option><option value={1}>经典</option><option value={2}>液态玻璃</option>
                </IslandSelect>
              </label>
            </Group>
            <details className="settingsAdvanced"><summary>高级光效</summary>
              <GlassLayerInspector settings={settings} soloLayer={soloLayer}
                stop={endPreview}
                isolate={layer=>{
                  previewing.current=true;
                  setPreviewActive(true);
                  setSoloLayer(layer);
                  sync({previewPage:"current",hiddenGlass:glassLayers.filter(id=>id!==layer)});
                }}
                update={layers=>{
                  if(changeSettings({...settings,hiddenGlass:layers}) && soloLayer!==null){
                    setSoloLayer(null);
                    sync({hiddenGlass:[]});
                  }
                }}/>
            </details>
            {settings.classicMode===2 && <details className="settingsAdvanced"><summary>液态玻璃参数</summary>
              {liquidGlassControls()}
            </details>}
          </>}
        </div>
        </div>
      </div>
    </section>
    {desktopWindow && resizeEdges.map(direction => <div key={direction} aria-hidden="true"
      className={"settingsResize " + direction.toLowerCase()} onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        void desktopWindow.startResizeDragging(direction).catch(() => setError("无法缩放设置窗口"));
      }}/>)}
  </main>;
}
