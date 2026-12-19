import {retry,settle,type Destination,type Job,type Receipt} from "./dropQueue";
import {capsuleEnabled,capsuleSummary,capsuleGroupParts,usePluginCapsuleRevision,type CapsuleLayout} from "./pluginCapsule";
import { hiddenGlassLayers, type GlassLayer } from "./glassLayers";
import { captureClock } from "./captureClock";
import {TranslationPluginPage,useTranslationPlugin,useTranslationConsent} from "./TranslationPlugin";
import {ExternalPluginPage} from "./ExternalPluginPage";
import {PhonePluginFrame} from "./PhonePluginFrame";
import {useBottomFade} from "./useBottomFade";
import {orderNavigation} from "./navigationOrder";
import {useMail} from './Mail';
import { messageLabels, MessagesPanel, useMessages, type MessagePreview, type MessageSource } from "./Messages";
import {diagnostic,installDiagnostics} from "./diagnostics";
import {createTimerPeek} from "./timerPeek";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview, type DragDropEvent } from "@tauri-apps/api/webview";
import { CategoryBar } from "./CategoryBar";
import { pluginFor, pluginPage, pluginNavigation, PluginIcon, usePlugins, type PluginPage } from "./Plugins";
import { PomodoroArt, PomodoroPanel, usePomodoro } from "./Pomodoro";
import { QuickNotes } from "./QuickNotes";
import { ClipboardPanel, ShelfPanel } from "./LibraryPanels";
import { listen } from "@tauri-apps/api/event";
import { atTime, capsuleRebound, capsuleSwitch, CAPSULE_SWITCH_NECK_MS, category, growthProgress, route, type Frame, type Stage } from "./motion";
import { inside, outline } from "./outline";
import { capsuleWidth, compactCapsuleLabel, defaultCapsuleSource, EMPTY_CAPSULE_WIDTH, labels, todoCapsuleLabel, type Activity, type CapsuleSource } from "./capsule";
import { containsBand, interactionBand, containsLineHover, containsReturnBand, pointerStage, type Point } from "./pointer";
import { resting, visualAt, type Visual } from "./visual";
import { drawWaves } from "./waves";
import { stageOffsets } from "./position";
import { PANEL_WIDTH, PANEL_HEIGHTS, PLUGIN_PANEL_WIDTHS, pluginPanelWidth, panelHeightForTier, fitPanelHeight } from "./panelSize";
import { visiblePages, heightKey, load, pages, pageRoundness, panelHeightTier, tierRoundness, sanitize, SETTINGS_EVENT, type Page as BuiltinPage, type PreviewTarget } from "./settings";
import { SettingsWindow } from "./SettingsWindow";
import { CodexPanel, useCodex, type Selection } from "./CodexPanel";
import { LIQUID_CAPTURE_MARGIN } from "./liquidRange";
import { LiquidRenderer } from "./LiquidBackdrop";
import { GlassRim, glassMaterial } from "./GlassMaterial";
import { useTasks, readTimer, formatTime } from "./tasks";
import { useMedia } from "./media";
import { TimerPanel, MusicPanel } from "./ToolPanels";
import { TodoPanel } from "./TodoPanel";
import { countPendingPlan, idleCapsule, type Battery } from "./idleCapsule";
import { parseTasks } from "./taskData";
import "./style.css";

const capsuleMeasure = document.createElement("canvas").getContext("2d");
if (capsuleMeasure) capsuleMeasure.font = '600 13px "Segoe UI", "Microsoft YaHei", sans-serif';
const measureCapsuleText = (text: string) => capsuleMeasure?.measureText(text).width ?? text.length * 13;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Page=BuiltinPage|PluginPage;
const isBuiltin=(page:Page):page is BuiltinPage=>!page.startsWith("plugin:");

const trafficCapsuleMinWidth=2*Math.ceil(Math.max(...["↓","↑"].flatMap(arrow=>["KB/s","MB/s","GB/s","TB/s","PB/s"].map(unit=>measureCapsuleText(arrow+" 999.9 "+unit)))))+48;
const trafficId="afloat-tools.network-traffic";
type TrafficSummary={capsule:boolean;speed:{down:number;up:number}|null};
function rate(value:number|undefined) {
  if(value===undefined)return "—";
  const units=["KB/s","MB/s","GB/s","TB/s","PB/s"];
  let speed=value/1000, index=0;
  while(speed>=999.95 && index<units.length-1){speed/=1000;index++;}
  return `${speed===0?"0":speed.toFixed(1)} ${units[index]}`;
}
function useTrafficCapsule(enabled:boolean) {
  const [snapshot,set]=useState<TrafficSummary|null>(null);
  useEffect(()=>{
    if(!enabled){set(null);return;}
    let ended=false, timer:number;
    const read=async()=>{
      try { const value=await invoke<TrafficSummary>("traffic_snapshot",{details:false}); if(!ended)set(old=>old?.capsule===value.capsule && (!value.capsule || (old.speed?.down===value.speed?.down && old.speed?.up===value.speed?.up)) ? old : value); }
      catch { if(!ended)set(null); }
      if(!ended)timer=window.setTimeout(read,1000);
    };
    void read();
    return ()=>{ended=true;window.clearTimeout(timer);};
  },[enabled]);
  return enabled?snapshot:null;
}

function App() {
  const [settings, changeSettings] = useState(load);
  const {items:plugins,reloads:pluginReloads}=usePlugins();
  const latestPlugins=useRef(plugins);
  latestPlugins.current=plugins;
  const {status:translationPlugin}=useTranslationPlugin();
  const {consent:translationConsent}=useTranslationConsent();
  const enabledPlugins=plugins.filter(plugin=>plugin.enabled);
  usePluginCapsuleRevision();
  const traffic=useTrafficCapsule(enabledPlugins.some(plugin=>plugin.manifest.id===trafficId));
  const phonePlugin=enabledPlugins.find(plugin=>plugin.manifest.page==="phone-transfer");
  const phonePage=phonePlugin?pluginPage(phonePlugin.manifest.id):null;
  const pomoId=enabledPlugins.find(p=>p.manifest.page==="pomodoro")?.manifest.id;
  const pomo=usePomodoro(pomoId);
  const messageId=enabledPlugins.find(p=>p.manifest.page==="messages")?.manifest.id;
  const messages=useMessages(messageId);
  const mailId=enabledPlugins.find(p=>p.manifest.page==="mail")?.manifest.id;
  const messagePageId=messageId??mailId;
  const mail=useMail(Boolean(mailId));
  const [pomoToast,setPomoToast]=useState("");
  const [visitedLinkPage,setVisitedLinkPage]=useState(false);
  const [page, setPage] = useState<Page>(()=>visiblePages(settings)[0]?.[0] ?? "todo");
  const [animationReplay,replayAnimation]=useState(0);
  const [previewHiddenGlass, setPreviewHiddenGlass] = useState<GlassLayer[]>([]);
  const [previewPage, setPreviewPage] = useState<PreviewTarget | null>(null);
  const dropOrigin = useRef<{stage:Stage;page:Page}|null>(null);
  const dropHandler = useRef<(event:DragDropEvent)=>void>(()=>{});
  const [dropping,setDropping] = useState(false);
  const [shelfRevision,setShelfRevision] = useState(0);
  const [shelfItemCount,setShelfItemCount] = useState(0);
  const [holdShelfList,setHoldShelfList] = useState(false);
  const reportShelfItems = useCallback((count:number) => {
    setShelfItemCount(count);
    if (count >= 5) setHoldShelfList(true);
  }, []);
  const [dropError,setDropError] = useState("");
  const previewOrigin = useRef<{stage:Stage; page:Page} | null>(null);
  const previewWake = useRef(false);
  const applyPreview = useRef<() => void>(() => {});
  const latestSettings = useRef(settings);
  latestSettings.current = settings;
  const pendingPage = useRef<Page | null>(null);
  const [demo, setActivity] = useState<Activity>("empty");
  const [paused, setPaused] = useState(false);
  const tasks = useTasks(), player = useMedia();
  const planResize=useRef(false);
  const todoDialog = useRef(false);
  const textOrigin=useRef<{stage:Stage;page:Page}|null>(null);
  const [textHover,setTextHover]=useState<string|null>(null);
  const textDropVisible=textHover!==null;
  const previousTextDrop=useRef(false);
  const [queue,setQueue]=useState<Job[]>([]);
  const [todoDrafts,setTodoDrafts]=useState<Job[]>([]);
  const head=queue[0];
  const delivery=head?.error?undefined:head;
  const finishDrop:Receipt=useCallback((job,error,remaining)=>setQueue(q=>settle(q,job,error,remaining)),[]);
  const enqueueDrop=useCallback((target:Destination,text:string)=>{
    const job={id:crypto.randomUUID(),target,text,attempt:0};
    setQueue(q=>[...q,job]);
  },[]);
  const dispatched=useRef<Job|null>(null);
  const textDrag=useRef({hover:(_x:number,_y:number)=>{},leave:()=>{}});
  const todoDrop = useRef<(text:string,x:number,y:number)=>void>(()=>{});
  const timerAction = useRef<(id:string,minutes?:number)=>void>(()=>{});
  const leaveTodoAdd=useRef<(() => boolean)|null>(null);
  const todoControls = useRef({start:(id:string,minutes?:number)=>timerAction.current(id,minutes),hold:(active:boolean)=>{todoDialog.current=active;}});
  const [now, setNow] = useState(Date.now);
  const [gameActive, setGameActive] = useState(false);
  useEffect(() => {
    if (tasks.timer?.since == null) return;
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [tasks.timer?.since]);
  const timerValue = tasks.timer ? readTimer(tasks.timer, now) : 0;
  const remaining = countPendingPlan(tasks.tasks,tasks.day);
  const [selectedAgent,setSelectedAgent]=useState<Selection>();
  const agentEnabled=Boolean(settings.codexEnabled || settings.claudeEnabled || settings.workbuddyEnabled);
  const aiDeferred=Boolean(tasks.timer || tasks.notice);
  const aiQuiet=gameActive || Boolean(previewPage);
  const codexAgent=useCodex(settings,aiDeferred,aiQuiet);
  const claudeAgent=useCodex(settings,aiDeferred || Boolean(codexAgent.notice),aiQuiet,"claude");
  const workbuddyAgent=useCodex(settings,aiDeferred || Boolean(codexAgent.notice || claudeAgent.notice),aiQuiet,"workbuddy");
  const agents=[codexAgent,claudeAgent,workbuddyAgent];
  const activityTime=(agent:typeof codexAgent)=>agent.current?.activityAt ?? agent.current?.time ?? -1;
  const codex=agents.find(agent=>agent.notice) ?? agents.reduce((latest,agent)=>activityTime(agent)>activityTime(latest)?agent:latest);
  useEffect(()=>{
    if(selectedAgent && !agents.some(agent=>agent.provider===selectedAgent.provider && agent.enabled))setSelectedAgent(undefined);
  },[selectedAgent,settings.codexEnabled,settings.claudeEnabled,settings.workbuddyEnabled]);
  const codexNotice = Boolean(codex.notice);
  const codexThinking = codex.notice?.kind==="UserPromptSubmit";
  const thinkingText=codex.provider==="workbuddy"?"WorkBuddy 思考中":codex.provider==="claude"?"Claude 思考中":"AI 思考中";
  const codexNoticeText = codexThinking ? (codex.provider==="codex"?"AI 开始":thinkingText)
    : codex.notice?.kind==="PermissionRequest" ? "等待确认" : codex.notice?.failed ? "Claude 本轮失败" : codex.provider==="workbuddy"?"WorkBuddy 完成":"AI 完成";
  const codexTitle = !tasks.timer && !tasks.notice && !codexNotice ? codex.current : undefined;
  const focusNotice = !tasks.timer && Boolean(tasks.notice);
  const noticeVisible = codexNotice || focusNotice;
  useEffect(()=>{
    if (!tasks.notice) return;
    const timeout=window.setTimeout(tasks.clearNotice,6000);
    return ()=>clearTimeout(timeout);
  },[tasks.notice]);
  const noticeWokeLine = useRef(false);
  const noticeHovered = useRef(false);
  const paintedNotice = useRef<{text:string; thinking:boolean}|null>(null);
  const [closingNotice,setClosingNotice] = useState<{text:string; thinking:boolean}|null>(null);
  const real: Activity = tasks.timer ? "timer" : noticeVisible || codexTitle ? "message" : player.media?.playing ? "music" : remaining ? "todo" : "empty";
  const pomoShowing=!!pomoId && !tasks.timer && !noticeVisible && !codexTitle && Boolean(pomoToast || pomo.clock?.phase);
  const [wheelSelection,setWheelSelection]=useState<{source?:CapsuleSource; priority:string; sender?:MessageSource; frozenText?:string}>();
  const wheelTarget=useRef<CapsuleSource|"idle"|null>(null);
  const lastCapsuleWheel=useRef(-Infinity);
  const interruptedCapsuleWheel=useRef(false);
  const todoWheel=useRef<{timeout:number|null; frame:number; target:number; sampledAt:number; normalWidth:number; limit:number}|null>(null);
  const timerPaused = !!tasks.timer && tasks.timer.since === null;
  const [error, setError] = useState("");
  const [viewportWidth,setViewportWidth]=useState(innerWidth);
  const [viewportHeight, setViewportHeight] = useState(innerHeight);
  const [stage, setStage] = useState<Stage>("line");
  const [battery,setBattery] = useState<Battery|null>(null);
  const idle = !pomoShowing && !closingNotice && (real==="empty" && demo==="empty" || real==="todo");
  useEffect(()=>{
    if (!idle || stage!=="capsule") { setBattery(null); return; }
    let active=true, reading=false;
    async function power() {
      if (!isTauri() || reading) return;
      reading=true;
      try {
        const value=await invoke<Battery|null>("idle_battery");
        if(active)setBattery(value);
      } catch { if(active)setBattery(null); }
      finally {reading=false;}
    }
    void power();
    const interval=window.setInterval(power,5000);
    return ()=>{active=false;clearInterval(interval);};
  },[idle,stage]);
  const freshSource=messages.wechat.notice>=messages.qq.notice?"wechat":"qq";
  const [messageFresh,setMessageFresh]=useState(false);
  const lastMessage=messages[freshSource].notice;
  useEffect(()=>{setMessageFresh(Boolean(lastMessage && Date.now()-lastMessage<8000));if(!lastMessage)return;const timeout=window.setTimeout(()=>setMessageFresh(false),Math.max(0,8000-(Date.now()-lastMessage)));return ()=>clearTimeout(timeout);},[lastMessage]);
  const [messagePreview,setMessagePreview]=useState<MessageSource|null>(null);
  const showMessages=Boolean(messageId && idle && (messagePreview || (lastMessage && messageFresh)));
  const [mailPeek,setMailPeek]=useState(false);
  const mailOpen=useRef(false);
  const mailOpenSequence=useRef(0);
  const [mailFresh,setMailFresh]=useState(false);
  useEffect(()=>{
    const remainingMs=mail.notice ? 8000-(Date.now()-mail.notice) : 0;
    setMailFresh(remainingMs>0);
    if(remainingMs<=0)return;
    const timeout=window.setTimeout(()=>setMailFresh(false),remainingMs);
    return ()=>clearTimeout(timeout);
  },[mail.notice]);
  const availableSources:CapsuleSource[]=[];
  if(tasks.timer)availableSources.push("timer");
  if(tasks.notice)availableSources.push("focus");
  if(codex.notice || codex.current)availableSources.push("ai");
  if(pomoId && (pomoToast || pomo.clock?.phase))availableSources.push("pomo");
  if(messageId && (messagePreview || messageFresh))availableSources.push("messages");
  if(mailId && (mailPeek || mailFresh))availableSources.push("mail");
  if(player.media?.playing)availableSources.push("music");
  if(remaining>0)availableSources.push("todo");
  const capsulePlugins=new Map(enabledPlugins.flatMap(({manifest})=>manifest.capsule
    ? [[("plugin-capsule:"+manifest.id) as CapsuleSource,manifest] as const]:[]));
  for(const [source,manifest] of capsulePlugins) {
    if(manifest.id===trafficId ? traffic?.capsule : capsuleEnabled(manifest.id))availableSources.push(source);
  }
  if(traffic?.capsule && !capsulePlugins.has(`plugin-capsule:${trafficId}`))availableSources.push("traffic");
  const committedCapsule=useRef<{stage:Stage;source?:CapsuleSource;sender:MessageSource;text:string}>({stage:"line",sender:freshSource,text:""});
  const defaultSource=defaultCapsuleSource(availableSources,stage==="capsule" && committedCapsule.current.stage==="capsule"
    ? committedCapsule.current.source : undefined,Boolean(codex.noticeKey));
  const priority=JSON.stringify([defaultSource,tasks.notice,codex.noticeKey,
    pomoToast,messagePreview,messageFresh?lastMessage:0,mailFresh?mail.notice:0]);
  const latestCapsulePriority=useRef(priority);
  latestCapsulePriority.current=priority;
  const handledCapsuleNotices=useRef({wechat:messages.wechat.notice,qq:messages.qq.notice,mail:mail.notice});
  const handledAiCapsuleNotices=useRef(new Set<string>());
    const handled=handledCapsuleNotices.current;
    const candidates=[
      {source:"messages" as const,sender:"wechat" as const,stamp:messages.wechat.notice,seen:handled.wechat},
      {source:"messages" as const,sender:"qq" as const,stamp:messages.qq.notice,seen:handled.qq},
      {source:"mail" as const,sender:undefined,stamp:mail.notice,seen:handled.mail},
    ];
    const newMessage=candidates.filter(item=>item.stamp>item.seen && Date.now()-item.stamp<8000 && availableSources.includes(item.source))
      .sort((a,b)=>b.stamp-a.stamp)[0];
    const aiKey=codex.noticeKey;
    const aiSeen=handledAiCapsuleNotices.current;
    const newest=aiKey && !aiSeen.has(aiKey) ? {source:"ai" as const,sender:undefined} : newMessage;
  const previousCapsule=committedCapsule.current;
  const endedAi=!wheelTarget.current && previousCapsule.source==="ai" && previousCapsule.text.endsWith("思考中") && !availableSources.includes("ai");
  const pendingSwitch=newest ?? (endedAi ? {source:defaultSource,sender:undefined} : undefined);
  const animatePendingSwitch=pendingSwitch && stage==="capsule" && previousCapsule.stage==="capsule"
    && !gameActive && !previewOrigin.current && !document.hidden;
  const shownSelection=animatePendingSwitch && !reduced()
    ? {source:previousCapsule.source,priority,sender:previousCapsule.sender,frozenText:previousCapsule.text}
    : wheelTarget.current && wheelSelection ? {...wheelSelection,priority} : wheelSelection;
  const capsuleSource=shownSelection?.priority===priority && (shownSelection.frozenText!==undefined || shownSelection.source && availableSources.includes(shownSelection.source))
    ? shownSelection.source : defaultSource;
  const displayMessageSource=capsuleSource==="messages" && shownSelection?.priority===priority
    ? shownSelection.sender ?? messagePreview ?? freshSource : messagePreview ?? freshSource;
  const wheelEligible=availableSources.length>=2;
  const capsuleMessages=capsuleSource==="messages", capsuleMail=capsuleSource==="mail";
  const capsulePlugin=capsuleSource?capsulePlugins.get(capsuleSource):undefined;
  const activity:Activity=capsuleSource==="focus" || capsuleSource==="ai" || capsuleSource==="pomo" || capsuleMessages || capsuleMail || capsuleSource==="traffic" || capsuleSource?.startsWith("plugin-capsule:")
    ? "message" : (capsuleSource as Activity|undefined) ?? demo;
  const idleInfo=idleCapsule(battery,remaining);
  const capsuleWheelContent=JSON.stringify([availableSources,priority,aiKey,messageFresh?messages.wechat.notice:0,messageFresh?messages.qq.notice:0,remaining,Boolean(battery),Boolean(closingNotice)]);
  const shell = useRef<HTMLElement>(null);
  const panelBody=useRef<HTMLElement>(null);
  useBottomFade(panelBody,stage==="panel",page);
  const categoryReveal = useRef(0);
  const categoryOffset = useRef(0);
  const innerWave = useRef<HTMLCanvasElement>(null), outerWave = useRef<HTMLCanvasElement>(null);
  const waveBitmapWidth = useRef(0);
  const waveContour = useRef<ReturnType<typeof outline>>([]);
  const shadowOutline = useRef<SVGPolygonElement>(null);
  const backdrop = useRef<HTMLImageElement>(null), backdropUrl = useRef("");
  const liquidCanvas = useRef<HTMLCanvasElement>(null);
  const liquidRenderer = useRef<LiquidRenderer|null>(null);
  const liquidUrl = useRef("");
  const captureSequence = useRef(0), backdropTop = useRef(0);
  const cancelGlassCapture = useRef<(() => void) | null>(null);
  const stageRef = useRef<Stage>("line");
  const peekHooks=useRef<{eligible:()=>boolean;held:()=>boolean;close:()=>void}>({eligible:()=>false,held:()=>false,close:()=>{}});
  const timerPeek=useRef<ReturnType<typeof createTimerPeek>|null>(null);
  const rightClickPeek=useRef<ReturnType<typeof createTimerPeek>|null>(null);
  const closeRightClickPeek=useRef(()=>{});
  closeRightClickPeek.current=()=>go("line");
  if(!rightClickPeek.current)rightClickPeek.current=createTimerPeek({
    now:()=>performance.now(),schedule:(fn,ms)=>window.setTimeout(fn,ms),clear:id=>window.clearTimeout(id),
    eligible:()=>stageRef.current==="capsule" && !document.hidden && !previewOrigin.current,
    held:()=>false,close:()=>closeRightClickPeek.current(),
  });
  if(!timerPeek.current)timerPeek.current=createTimerPeek({now:()=>performance.now(),schedule:(fn,ms)=>window.setTimeout(fn,ms),clear:id=>window.clearTimeout(id),eligible:()=>peekHooks.current.eligible(),held:()=>peekHooks.current.held(),close:()=>peekHooks.current.close()});
  const pomoEligible=useRef<()=>boolean>(()=>false);
  const simulationHooks=useRef<{eligible:()=>boolean;close:()=>void}>({eligible:()=>false,close:()=>{}});
  const simulationPeek=useRef<ReturnType<typeof createTimerPeek>|null>(null);
  if(!simulationPeek.current)simulationPeek.current=createTimerPeek({now:()=>performance.now(),schedule:(fn,ms)=>window.setTimeout(fn,ms),clear:id=>clearTimeout(id),eligible:()=>simulationHooks.current.eligible(),held:()=>peekHooks.current.held(),close:()=>simulationHooks.current.close()});
  const pomoPeek=useRef<ReturnType<typeof createTimerPeek>|null>(null);
  if(!pomoPeek.current)pomoPeek.current=createTimerPeek({now:()=>performance.now(),schedule:(fn,ms)=>window.setTimeout(fn,ms),clear:id=>window.clearTimeout(id),eligible:()=>pomoEligible.current(),held:()=>peekHooks.current.held(),close:()=>{setPomoToast("");peekHooks.current.close();}});
  const musicPeek=useRef<ReturnType<typeof createTimerPeek>|null>(null);
  const wasPlayingMusic=useRef(false);
  const automaticMusic = useRef<{text:string; width:number} | null>(null);
  if(!musicPeek.current)musicPeek.current=createTimerPeek({now:()=>performance.now(),schedule:(fn,ms)=>window.setTimeout(fn,ms),clear:id=>window.clearTimeout(id),eligible:()=>musicEligible.current(),held:()=>peekHooks.current.held(),close:()=>peekHooks.current.close()});
  const musicEligible=useRef<()=>boolean>(()=>false);
  const animation = useRef(0), waveStart = useRef(Infinity);
  const syncWaves = useRef<() => void>(() => {});
  const visual = useRef(resting("line"));
  const capsuleLayoutWidth = useRef<number | null>(null);
  const audioLevel = useRef(0);
  const angle=settings.shadowDirection*Math.PI/180;
  const shadowX=Math.round(Math.sin(angle)*settings.shadowDistance*1000)/1000;
  const shadowY=Math.round(Math.cos(angle)*settings.shadowDistance*1000)/1000;
  const shadowSpace=settings.shadowOpacity>0?Math.ceil(settings.shadowBlur*4+Math.max(0,shadowY)):0;
  const effectPadding = Math.max(60, settings.audioGlowOuterHeight + 16) + 8;
  const drawingPadding = Math.max(effectPadding,shadowSpace+8);
  const effectSpace = Math.min(effectPadding, Math.max(0, viewportHeight - 97 * settings.expandedScale));
  const tallestPage = Math.max(
    shelfItemCount >= 5 ? panelHeightForTier(4) : 0,
    ...pages.map(([tab])=>panelHeightForTier(settings[heightKey(tab)])),
    ...enabledPlugins.map(plugin=>panelHeightForTier(plugin.heightTier)));
  const roundnessFor=(tab:Page,visualSettings=settings,available=plugins)=>{
    if(isBuiltin(tab))return pageRoundness(visualSettings,tab,shelfItemCount);
    const plugin=pluginFor(tab,available);
    return plugin?.customRoundness ? plugin.roundness : tierRoundness(plugin?.heightTier??3,22);
  };
  const reservedHeight = tallestPage * settings.expandedScale + effectSpace;
  const availablePanelHeight = Math.max(tallestPage, PANEL_HEIGHTS[4]);
  const requestedHeight = Math.max(650, Math.ceil(availablePanelHeight * settings.expandedScale + drawingPadding
    + settings.overallOffsetY + settings.capsuleOffsetY));
  const offsets = stageOffsets(settings.overallOffsetY, settings.capsuleOffsetY, viewportHeight - reservedHeight);
  const previousOffsets = useRef(offsets);
  const panelWidth=(tab:Page)=>{
    if(isBuiltin(tab))return PANEL_WIDTH;
    const plugin=pluginFor(tab,plugins);
    return pluginPanelWidth(plugin?.widthTier??plugin?.manifest.widthTier??undefined,viewportWidth,settings.expandedScale);
  };
  const basePanelHeight = (tab: Page) => Math.max(tab==="translation"&&!translationConsent?210:0,panelHeightForTier(isBuiltin(tab)?settings[heightKey(tab)]:pluginFor(tab,plugins)?.heightTier??3));
  const shelfHeight = panelHeightForTier(panelHeightTier(settings,"shelf",shelfItemCount));
  const panelHeight = (tab: Page) => fitPanelHeight(
    tab==="shelf" ? shelfHeight : basePanelHeight(tab),
    settings.expandedScale, viewportHeight, offsets.panel, effectSpace);
  const panelAnchor = useRef(offsets.panel);
  const armed = useRef(true), moving = useRef(false), returnBandY = useRef<number | null>(null);
  const phonePicking = useRef(false);
  const pointerHandler = useRef<(point: Point) => void>(() => {});
  const lastPointer = useRef<Point | null>(null);
  const frame = useRef<Frame>({width:settings.lineWidth,height:settings.lineHeight,y:offsets.line,radius:3,glass:0,capsule:1,roundness:22});
  const sendPending = useRef(false), queued = useRef<{ value:Frame; points:ReturnType<typeof outline>; band:ReturnType<typeof interactionBand> } | null>(null);

  function publish(value: Frame, points = outline(value,settings.islandSideBulge,settings.verticalBulge,settings.panelRoundness)) {
    if (!isTauri()) return;
    queued.current = {value,points,band:interactionBand(stageRef.current,value,target("line"))};
    if (sendPending.current) return;
    sendPending.current = true;
    void (async () => {
      while (queued.current) {
        const {value:region,points,band} = queued.current;
        queued.current = null;
        await invoke("update_shape",{value:{...region,x:(innerWidth-region.width)/2,
          points,band:{...band,center:innerWidth/2}}}).catch(() => {});
      }
      sendPending.current = false;
    })();
  }
  function positionWaves(node: HTMLElement, value: Frame) {
    node.style.setProperty("--wave-bottom", value.height + "px");
    node.style.setProperty("--wave-scale", String(waveBitmapWidth.current ? value.width / waveBitmapWidth.current : 1));
  }

  function paint(value: Frame, look = visual.current) {
    visual.current = look;
    frame.current = value;
    const node = shell.current;
    if (!node) return;
    const gesture=todoWheel.current;
    if(gesture && stageRef.current==="capsule"){
      const distance=gesture.normalWidth-gesture.limit;
      const progress=distance>0 && !(gesture.timeout===null && gesture.target>gesture.normalWidth)
        ? Math.max(0,Math.min(1,(gesture.normalWidth-value.width)/distance)) : 0;
      node.style.setProperty("--todo-wheel-blur",`${2*progress}px`);
      node.style.setProperty("--todo-wheel-opacity",String(1-.35*progress));
    }
    Object.assign(node.style,{width:value.width+"px",height:value.height+"px",top:value.y+"px",
      borderRadius:value.radius+"px"});
    node.style.setProperty("--glass", String(settings.classicMode===1 ? 0 : look.glass));
    node.style.setProperty("--panel-offset", look.panelOffset + "px");
    node.toggleAttribute("data-side-entrance", Boolean(look.panelSideOffset));
    if (look.panelSideOffset) node.style.setProperty("--panel-side-offset", look.panelSideOffset + "px");
    else if (node.style.getPropertyValue("--panel-side-offset")) node.style.removeProperty("--panel-side-offset");
    node.style.setProperty("--panel-opacity", String(look.panel));
    node.style.setProperty("--panel-blur", look.panelBlur + "px");
    if (backdrop.current) backdrop.current.style.top = backdropTop.current - value.y + "px";
    node.style.setProperty("--panel-top", panelAnchor.current - value.y + "px");
    node.style.setProperty("--capsule-opacity", String(look.capsule));
    node.style.setProperty("--capsule-blur", (look.capsuleLayerBlur ? 0 : look.capsuleBlur) + "px");
    node.style.setProperty("--capsule-layer-blur", (look.capsuleLayerBlur ? look.capsuleBlur : 0) + "px");
    if (capsuleLayoutWidth.current !== null && (stageRef.current === "capsule" || look.capsule > 0)) {
      node.style.setProperty("--capsule-layout-width", capsuleLayoutWidth.current + "px");
      node.style.setProperty("--capsule-inset", capsuleLayoutWidth.current * .07 + "px");
    } else {
      capsuleLayoutWidth.current = null;
      node.style.removeProperty("--capsule-layout-width");
      node.style.removeProperty("--capsule-inset");
    }
    const contour = outline(value, settings.islandSideBulge, settings.verticalBulge, settings.panelRoundness);
    waveContour.current = contour;
    positionWaves(node, value);
    const points = contour.map(([x, y]) => [x.toFixed(3), y.toFixed(3)]);
    const clip = stageRef.current === "capsule" && !moving.current && value.capsule === 1
      ? `inset(0 round ${Math.min(value.width, value.height) / 2}px)`
      : "polygon(" + points.map(([x, y]) => x + "px " + y + "px").join(",") + ")";
    node.style.setProperty("--outline", clip);
    if (stageRef.current === "panel" && settings.audioGlowOuterHeight > 0) {
      const first = points[0].join("px ") + "px";
      const contourPath = points.map(([x,y]) => x + "px " + y + "px").join(",");
      const below = value.height + effectPadding;
      node.style.setProperty("--wave-outside", `polygon(evenodd, 0 0, ${value.width}px 0, ${value.width}px ${below}px, 0 ${below}px, 0 0, ${contourPath}, ${first}, 0 0)`);
    }
    const corner = Math.min(value.width, value.height) *
      ((value.roundness ?? settings.panelRoundness) / 100 * (1 - value.capsule) + .5 * value.capsule);
    node.style.setProperty("--rim-inset", corner + "px");
    shadowOutline.current?.setAttribute("points", points.map(point => point.join(",")).join(" "));
    const {classicMode,liquidBendRange,liquidRefractionStrength,liquidEdgeDispersion,liquidBackgroundBlur}=latestSettings.current;
    if (classicMode===2) liquidRenderer.current?.draw({
      frame:value,points:contour,range:liquidBendRange,strength:liquidRefractionStrength,dispersion:liquidEdgeDispersion,blur:liquidBackgroundBlur,
    });
    publish(value, contour);
    syncWaves.current();
  }
  const aiSession=codex.notice ?? codex.current;
  const sourceText:Partial<Record<CapsuleSource,string>> & {todo:string}={
    timer:formatTime(timerValue,tasks.timer?.limit!==undefined),
    focus:tasks.notice,
    ai:codexNotice ? codexNoticeText : aiSession?.kind==="PermissionRequest" ? "等待确认" : thinkingText,
    pomo:pomo.clock?.phase ? (pomoToast || (pomo.clock.phase===2?"休息":"专注"))+(pomo.clock.end?" ":" · 暂停 ")+pomo.time : pomoToast,
    messages:messageLabels[displayMessageSource]+"有新消息",
    mail:"邮箱有新邮件",
    music:player.media?.title || "正在播放",
    todo:`${remaining} 项待办`,
    traffic:`↓ ${rate(traffic?.speed?.down)}  ↑ ${rate(traffic?.speed?.up)}`, 
  };
  const groupParts=(id:string,group:CapsuleLayout["groups"][number])=>capsuleGroupParts(group,capsuleSummary(id),id===trafficId?traffic?.speed:null,rate);
  const pluginLabel=capsulePlugin?.capsule?.wide.groups.map(group=>{const part=groupParts(capsulePlugin.id,group);return [part.icon,part.text].filter(Boolean).join(" ");}).join("  ");
  const activityText=(shownSelection?.priority===priority ? shownSelection.frozenText : undefined)
    ?? (pluginLabel ?? (capsuleSource ? sourceText[capsuleSource] : undefined) ?? labels[activity]);
  const outgoingNotice = !noticeVisible && !tasks.timer
    ? closingNotice ?? (stage==="capsule" && noticeWokeLine.current ? paintedNotice.current : null)
    : null;
  function sourceWidth(source?:CapsuleSource) {
    const layout=source && capsulePlugins.get(source)?.capsule;
    if(layout) {
      const budget=(spec:CapsuleLayout)=>28+(spec.gap==="tight"?4:12)*(spec.groups.length-1)+spec.groups.reduce((n,g)=>
        n+measureCapsuleText([g.icon?"↓":"",g.text,g.binding==="summary"?"摘要示例文字":g.binding?"999.9 MB/s":"",g.unit].filter(Boolean).join(" "))+4,0);
      const wide=budget(layout.wide), compact=budget(layout.compact??layout.wide);
      return Math.ceil(Math.min(Math.max(110,(compact<wide && wide>280?compact:wide)*Math.max(1,settings.collapsedScale)),280*Math.max(1,settings.collapsedScale)));
    }
    if(source==="traffic")return Math.ceil(trafficCapsuleMinWidth*Math.max(1,settings.collapsedScale));
    if(source==="messages" || source==="mail")return Math.max(146*settings.collapsedScale,122);
    if(source==="todo")return Math.max(146*settings.collapsedScale,measureCapsuleText(sourceText.todo)+28);
    if(!source && idle)return Math.max(idleInfo.detail?86:0,EMPTY_CAPSULE_WIDTH*settings.collapsedScale);
    const kind=source==="timer" || source==="music" ? source : source ? "message" : demo;
    const label=source ? sourceText[source] ?? "" : labels[demo];
    const width=measureCapsuleText(kind==="timer"?label.replace(/\d/g,"8"):label)+(source==="ai"?18:0);
    const base=capsuleWidth(kind,settings.collapsedWidth,Boolean(settings.collapsedAutoWidth),settings.collapsedScale,width,kind==="timer" && timerPaused);
    return source && kind==="message" ? Math.max(base,width+30) : base;
  }
  const musicPlaying=Boolean(player.media?.playing);
  const musicBlocked=Boolean(pomoShowing || tasks.timer || noticeVisible || codexTitle || closingNotice || gameActive || previewPage ||
    defaultSource && defaultSource!=="music" && defaultSource!=="todo" && defaultSource!=="traffic" && !defaultSource.startsWith("plugin-capsule:"));
  const stoppedMusic = !musicPlaying && !musicBlocked && stage!=="panel" ? automaticMusic.current : null;
  const noticeWidth=stoppedMusic?.width ?? sourceWidth(capsuleSource);
  const todoLabel=capsuleSource==="todo" ? {text:sourceText.todo,icon:false} : todoCapsuleLabel(noticeWidth,measureCapsuleText);
  const capsuleLabel = activity === "music" || activity === "message"
    ? (capsuleSource ? activityText : compactCapsuleLabel(activity, noticeWidth, measureCapsuleText)) : activityText;
  function target(to: Stage, tab = page): Frame {
    if (to === "line") return {width:settings.lineWidth*settings.collapsedScale,height:settings.lineHeight*settings.collapsedScale,y:offsets.line,radius:settings.lineHeight*settings.collapsedScale/2,glass:0,capsule:1,roundness:22};
    if (to === "capsule") return {width:noticeWidth,
      height:settings.collapsedHeight*settings.collapsedScale,y:offsets.panel,radius:settings.collapsedHeight*settings.collapsedScale/2,glass:0,capsule:1,roundness:22};
    const height = panelHeight(textDropVisible?"shelf":tab);
    const roundness = roundnessFor(tab);
    const width=panelWidth(tab);
    return {width:width*settings.expandedScale,height:height*settings.expandedScale,
      y:offsets.panel,radius:Math.min(width,height)*roundness/100*settings.expandedScale,glass:1,capsule:0,roundness};
  }
  const latestTarget = useRef(target);
  latestTarget.current = target;

  const pomoBlocked=Boolean(tasks.timer || noticeVisible || codexTitle || gameActive || previewPage || closingNotice);
  pomoEligible.current=()=>!!pomoId && !pomoBlocked && !previewOrigin.current && !document.hidden && stageRef.current==="capsule";
  useEffect(()=>{
    if(!pomo.notice || !pomoId || pomoBlocked || previewOrigin.current || document.hidden || (stageRef.current!=="line" && !(pomo.notice.text==="开始专注" && stageRef.current==="panel" && page===pluginPage(pomoId))))return;
    setPomoToast(pomo.notice.text);
    pomoPeek.current?.begin();
    go("capsule",page,Math.max(noticeWidth,measureCapsuleText(pomo.notice.text+" 888:88")+48));
  },[pomo.notice]);
  useEffect(()=>{
    if(pomoBlocked || !pomoId || stage!=="capsule"){
      pomoPeek.current?.cancel();
      setPomoToast("");
    }
  },[pomoBlocked,pomoId,stage]);
  musicEligible.current=()=>musicPlaying && !musicBlocked && !previewOrigin.current && !document.hidden && stageRef.current==="capsule";
  peekHooks.current={
    eligible:()=>Boolean(tasks.timer && tasks.timer.since!==null) && stageRef.current==="capsule" && !gameActive && !previewOrigin.current && !noticeVisible && !document.hidden,
    held:()=>{const point=lastPointer.current;return Boolean(point && pointerStage(point,"capsule",frame.current,target("line"),target("capsule"),true,moving.current)==="capsule");},
    close:()=>{diagnostic("timer_close");go("line");},
  };
  const simulationBlocked=!messageId || !idle || gameActive || Boolean(previewPage);
  simulationHooks.current={
    eligible:()=>!simulationBlocked && stageRef.current==="capsule" && !document.hidden && !previewOrigin.current,
    close:()=>go("line"),
  };
  useEffect(()=>{
    if(simulationBlocked){simulationPeek.current?.cancel();setMessagePreview(null);}
  },[simulationBlocked]);
  const wechatAuto=useRef(false);
  useEffect(()=>{
    const pending=messages.wechat.notice;
    if(!pending){
      if(wechatAuto.current && simulationPeek.current?.isActive() && !messagePreview){
        simulationPeek.current.cancel();
        if(!peekHooks.current.held() && stageRef.current==="capsule" && !simulationBlocked)go("line");
      }
      wechatAuto.current=false;
      return;
    }
    if(simulationBlocked || messagePreview || document.hidden || previewOrigin.current || dropOrigin.current || stageRef.current!=="line")return;
    wechatAuto.current=true;
    simulationPeek.current?.begin();
    go("capsule",page,Math.max(146*settings.collapsedScale,122));
  },[messages.wechat.notice]);
  const mailPeekController=useRef<ReturnType<typeof createTimerPeek>|null>(null);
  const mailPeekHooks=useRef<{eligible:()=>boolean;close:()=>void}>({eligible:()=>false,close:()=>{}});
  mailPeekHooks.current={
    eligible:()=>Boolean(mailId) && idle && !showMessages && !gameActive && !previewPage &&
      stageRef.current==="capsule" && !document.hidden && !previewOrigin.current,
    close:()=>go("line"),
  };
  if(!mailPeekController.current)mailPeekController.current=createTimerPeek({
    now:()=>performance.now(),schedule:(fn,ms)=>window.setTimeout(fn,ms),clear:id=>clearTimeout(id),
    eligible:()=>mailPeekHooks.current.eligible(),held:()=>peekHooks.current.held(),close:()=>mailPeekHooks.current.close(),
  });
  const lastMailNotice=useRef(0);
  useEffect(()=>{
    if(!mail.notice || mail.notice<=lastMailNotice.current)return;
    lastMailNotice.current=mail.notice;
    if(!mailId || !idle || showMessages || gameActive || previewPage || document.hidden ||
        previewOrigin.current || dropOrigin.current || stageRef.current!=="line" || Date.now()-mail.notice>8000)return;
    setMailPeek(true);
    mailPeekController.current?.begin();
    go("capsule",page,Math.max(146*settings.collapsedScale,122));
  },[mail.notice]);
  useEffect(()=>{
    if(mailPeek && (!mailId || !idle || gameActive || previewPage || showMessages)) {
      mailPeekController.current?.cancel();
      setMailPeek(false);
    }
  },[mailPeek,mailId,idle,gameActive,previewPage,showMessages]);
  const handleSimulation=useRef<(request:MessagePreview)=>boolean>(()=>false);
  handleSimulation.current=request=>{
    if(simulationBlocked || request.id!==messageId || stageRef.current==="panel" ||
       document.hidden || previewOrigin.current || dropOrigin.current)return false;
    wechatAuto.current=false;
    messages[request.source].recordSimulation(request.sequence);
    setMessagePreview(request.source);
    simulationPeek.current?.begin();
    if(stageRef.current==="line")go("capsule",page,Math.max(146*settings.collapsedScale,122));
    if(!moving.current)simulationPeek.current?.settle();
    return true;
  };
  useEffect(()=>{
    if(!isTauri())return;
    let active=true,latest=0;
    const subscription=listen<MessagePreview>("island-message-preview",({payload})=>{
      if(!active || payload.sequence<=latest)return;
      latest=payload.sequence;
      const accepted=handleSimulation.current(payload);
      void invoke("message_preview_event",{...payload,accepted}).catch(()=>{});
    });
    void subscription.catch(()=>{});
    return ()=>{active=false;simulationPeek.current?.cancel();void subscription.then(stop=>stop(),()=>{});};
  },[]);
  useEffect(()=>{
    if(!tasks.timer || tasks.timer.since===null || gameActive || previewPage || noticeVisible)timerPeek.current?.cancel();
  },[tasks.timer?.since,gameActive,previewPage,noticeVisible]);
  useEffect(()=>{
    const cancel=()=>{cancelTodoWheel();rightClickPeek.current?.cancel();timerPeek.current?.cancel();musicPeek.current?.cancel();pomoPeek.current?.cancel();setPomoToast("");};
    const visibility=()=>{if(document.hidden)cancel();};
    document.addEventListener("visibilitychange",visibility);window.addEventListener("pagehide",cancel);
    return ()=>{cancel();document.removeEventListener("visibilitychange",visibility);window.removeEventListener("pagehide",cancel);};
  },[]);

  function pauseCategoryCapsule() {
    cancelAnimationFrame(categoryReveal.current);
    categoryReveal.current = 0;
    categoryOffset.current = latestSettings.current.categoryEntranceOffset;
    shell.current?.setAttribute("data-category-wait", "");
  }

  function finishCategoryCapsule() {
    if (categoryReveal.current || stageRef.current !== "panel" || !shell.current?.hasAttribute("data-category-wait")) return;
    const deadline = performance.now() + Math.max(0, categoryOffset.current);
    const reveal = (time: number) => {
      categoryReveal.current = 0;
      if (stageRef.current !== "panel") return;
      if (time < deadline) categoryReveal.current = requestAnimationFrame(reveal);
      else shell.current?.removeAttribute("data-category-wait");
    };
    categoryReveal.current = requestAnimationFrame(reveal);
  }

  function play(points: Parameters<typeof atTime>[0], done?: () => void, positionDuration?:number, appearance?: (time: number) => Visual, movePanelAnchor = false, roundnessPage?: Page, revealCategory = false, checkpoint?: {at:number; commit:()=>void}, captureGate?: {top:number; pending:(now:number)=>boolean}) {
    cancelAnimationFrame(animation.current);
    if (!captureGate) cancelGlassCapture.current?.();
    planResize.current = false;
    moving.current = true;
    if (points[0].value.y === points[points.length-1].value.y) positionDuration = undefined;
    const start = performance.now(), end = Math.max(points[points.length-1].at,positionDuration ?? 0);
    const clock = captureClock(start);
    const tick = (time: number) => {
      const terminal = points[points.length - 1];
      if (roundnessPage && previewOrigin.current) {
        Object.assign(terminal.value, latestTarget.current("panel", roundnessPage));
      } else if (roundnessPage) {
        const roundness = roundnessFor(roundnessPage,latestSettings.current,latestPlugins.current);
        terminal.value.roundness = roundness;
        terminal.value.radius = Math.min(terminal.value.width!, terminal.value.height!) * roundness / 100;
      }
      const capturePending = captureGate?.pending(time);
      const elapsedTime = clock(time, captureGate && capturePending ? at => {
        const frame = atTime(points, at, positionDuration);
        const contour = outline(frame, settings.islandSideBulge, settings.verticalBulge, settings.panelRoundness);
        return contour.every(([, y]) => frame.y + y + 2 <= captureGate.top);
      } : undefined);
      const checkpointFrame = checkpoint && elapsedTime >= checkpoint.at ? checkpoint : undefined;
      const elapsed = checkpointFrame?.at ?? elapsedTime;
      const sampled = atTime(points, elapsed, positionDuration);
      const height = sampled.glass > 0
        ? fitPanelHeight(sampled.height, 1, viewportHeight, sampled.y, effectSpace) : sampled.height;
      const value = height === sampled.height ? sampled : {...sampled, height,
        radius:Math.min(sampled.radius, height * (sampled.roundness ?? settings.panelRoundness) / 100)};
      if (movePanelAnchor || (roundnessPage && previewOrigin.current)) panelAnchor.current = value.y;
      moving.current = elapsed < end;
      paint(value, appearance?.(elapsed));
      if(checkpointFrame){
        checkpoint=undefined;
        checkpointFrame.commit();
      }
      if (revealCategory && stageRef.current === "panel" && categoryOffset.current < 0 &&
          elapsed >= Math.max(0, end + categoryOffset.current)) {
        shell.current?.removeAttribute("data-category-wait");
      }
      if (moving.current) animation.current = requestAnimationFrame(tick);
      else {
        if(stageRef.current==="capsule")rightClickPeek.current?.settle();
        if(stageRef.current==="capsule" && timerPeek.current?.isActive()){timerPeek.current.settle();diagnostic("timer_settled");}
        if(stageRef.current==="capsule"){musicPeek.current?.settle();pomoPeek.current?.settle();simulationPeek.current?.settle();mailPeekController.current?.settle();}
        done?.();
        if (!moving.current && stageRef.current === "panel") finishCategoryCapsule();
      }
    };
    animation.current = requestAnimationFrame(tick);
  }
  function releaseLiquid() {
    if (liquidUrl.current) URL.revokeObjectURL(liquidUrl.current);
    liquidUrl.current="";
    liquidRenderer.current?.clear();
  }
  useEffect(() => {
    if (settings.classicMode!==2 && liquidUrl.current) releaseLiquid();
    if (settings.classicMode!==2 || !liquidCanvas.current) return;
    const warm=window.requestIdleCallback(()=>{
      if (!liquidRenderer.current && liquidCanvas.current) liquidRenderer.current=new LiquidRenderer(liquidCanvas.current);
      liquidRenderer.current?.prepare();
    },{timeout:240});
    return ()=>window.cancelIdleCallback(warm);
  },[settings.classicMode]);

  function go(to: Stage, tab = page, width?: number, done?: () => void, options?: { slidePanel?: boolean; rightClickPeek?: boolean; retainStoppedMusic?: boolean }) {
    const from = stageRef.current;
    if(from==="panel" && to!=="panel" && page==="todo" && leaveTodoAdd.current?.()===false)return;
    if(to!=="capsule")cancelTodoWheel();
    if(to!=="capsule"){
      wheelTarget.current=null;
      if(wheelSelection?.frozenText!==undefined)setWheelSelection(undefined);
    }
    if(to!=="capsule")rightClickPeek.current?.cancel();
    if(from==="panel" && to==="capsule" && options?.rightClickPeek)rightClickPeek.current?.begin();
    if(to!=="capsule"){simulationPeek.current?.cancel();setMessagePreview(null);mailPeekController.current?.cancel();setMailPeek(false);timerPeek.current?.cancel();musicPeek.current?.cancel();pomoPeek.current?.cancel();}
    if (from === to) return;
    if (to!=="capsule" && !options?.retainStoppedMusic) automaticMusic.current=null;
    pauseCategoryCapsule();
    if (to !== "line") setClosingNotice(null);
    if (to !== "panel" || from !== "capsule") returnBandY.current = null;
    pendingPage.current = null;
    const destination = target(to, tab);
    if (width !== undefined) destination.width = width;
    if (to === "panel" && tab !== page) setPage(tab);
    cancelGlassCapture.current?.();
    const capture = ++captureSequence.current;
    shell.current?.removeAttribute("data-capturing-glass");
    let captureGate: {top:number; pending:(now:number)=>boolean} | undefined;
    if (to === "panel" && settings.classicMode===2 && !liquidUrl.current && frame.current.glass < .02 && isTauri()) {
      releaseLiquid();
      const sampleTop=Math.ceil(frame.current.y+frame.current.height+8);
      const dpi=devicePixelRatio;
      const origin = [window.screenX, window.screenY, innerWidth, innerHeight, dpi];
      const sameOrigin = () => [window.screenX, window.screenY, innerWidth, innerHeight, devicePixelRatio]
        .every((value,index) => value === origin[index]);
      const expires = performance.now() + 84;
      let pending = true;
      const finishCapture = () => {
        pending = false;
        if (cancelGlassCapture.current === finishCapture) cancelGlassCapture.current = null;
        if (captureSequence.current === capture) shell.current?.removeAttribute("data-capturing-glass");
      };
      cancelGlassCapture.current = finishCapture;
      shell.current?.setAttribute("data-capturing-glass","");
      captureGate = {top:sampleTop,pending:now=>{
        if (pending && (now >= expires || !sameOrigin())) finishCapture();
        return pending;
      }};
      void invoke<ArrayBuffer>("sample_backdrop",{
        top:sampleTop,width:Math.min(900,Math.ceil(Math.max(destination.width,...enabledPlugins.map(item=>panelWidth(pluginPage(item.manifest.id))*settings.expandedScale)))+2*LIQUID_CAPTURE_MARGIN),
        height:Math.min(700,Math.ceil(availablePanelHeight*settings.expandedScale+LIQUID_CAPTURE_MARGIN)),
      }).then(bytes=>{
        const accept = pending && performance.now() < expires && sameOrigin();
        finishCapture();
        if (!accept || captureSequence.current!==capture || stageRef.current!=="panel" || latestSettings.current.classicMode!==2) return;
        const data=new DataView(bytes);
        if (data.byteLength<54) return;
        const width=data.getInt32(18,true)/dpi,height=Math.abs(data.getInt32(22,true))/dpi;
        if (width<=0 || height<=0) return;
        const url=URL.createObjectURL(new Blob([bytes],{type:"image/bmp"}));
        liquidUrl.current=url;
        if (!liquidRenderer.current && liquidCanvas.current) {
          liquidRenderer.current=new LiquidRenderer(liquidCanvas.current);
        }
        liquidRenderer.current?.setSnapshot({url,top:sampleTop,width,height});
      }).catch(finishCapture);
    }
    if (to === "panel" && from === "capsule" && frame.current.glass < .02 && settings.classicMode===0 && isTauri()) {
      const sampleTop = Math.ceil(frame.current.y + frame.current.height + 5);
      void invoke<ArrayBuffer>("sample_backdrop", {
        top:sampleTop, width:Math.ceil(destination.width), height:Math.ceil(destination.height),
      }).then(bytes => {
        if (captureSequence.current !== capture || !backdrop.current) return;
        if (backdropUrl.current) URL.revokeObjectURL(backdropUrl.current);
        backdropUrl.current = URL.createObjectURL(new Blob([bytes],{type:"image/bmp"}));
        backdrop.current.src = backdropUrl.current;
        backdrop.current.style.width = destination.width + "px";
        backdropTop.current = sampleTop;
        backdrop.current.style.top = sampleTop - frame.current.y + "px";
      }).catch(() => {});
    }
    stageRef.current = to;
    if (to === "line") armed.current = lastPointer.current === null || !containsLineHover(lastPointer.current, destination);
    setStage(to);
    diagnostic(to);
    const reduceMotion = reduced();
    const entranceSetting = latestSettings.current.contentEntrance;
    const entrance = options?.slidePanel ? entranceSetting === 0 ? "down" : entranceSetting === 1 ? "split" : null : null;
    const start = frame.current, look = visual.current;
    if (from === "line" && to === "capsule" && !reduceMotion && look.capsule === 0) {
      capsuleLayoutWidth.current = destination.width;
    }
    const squeeze = EMPTY_CAPSULE_WIDTH * settings.collapsedScale;
    const points = route(from, to, start, destination, squeeze, reduceMotion);
    const duration = points.at(-1)!.at;
    const neck = from === "panel" && to === "capsule" && destination.width > squeeze && !reduceMotion
      ? start.width > squeeze ? 247 : 0 : null;
    if (to === "panel" && look.panel === 0) panelAnchor.current = destination.y;
    waveStart.current = Infinity;
    syncWaves.current();
    audioLevel.current = 0;
    play(points, () => {
      if (to === "capsule" && capsuleLayoutWidth.current !== null) {
        capsuleLayoutWidth.current = null;
        paint(frame.current);
      }
      if (to === "panel") { waveStart.current = performance.now(); syncWaves.current(); }
      else if (liquidUrl.current) releaseLiquid();
      done?.();
    }, from === "line" || to === "panel" || from === "panel" && to === "line" ? 560 : 380,
    time => visualAt(look, from, to, time, duration, neck, reduceMotion, (to === "panel" ? tab : page) === "translation", entrance), false, to === "panel" ? tab : undefined, to === "panel", undefined, captureGate);
  }
  function showTimerPeek() {
    musicPeek.current?.cancel();
    timerPeek.current?.cancel();
    if(gameActive || previewOrigin.current || codexNotice || document.hidden)return;
    timerPeek.current?.begin();
    diagnostic("timer_peek");
    if(stageRef.current==="capsule") {
      if(!moving.current)timerPeek.current?.settle();
    } else go("capsule", page, capsuleWidth("timer",settings.collapsedWidth,Boolean(settings.collapsedAutoWidth),
      settings.collapsedScale,measureCapsuleText("88:88")));
  }
  function startTimer(id: string | null, minutes?:number) {
    if (!tasks.start(id,minutes)) return;
    tasks.clearNotice();
    setNow(Date.now());
    showTimerPeek();
  }
  function toggleTimer() {
    const resume=tasks.timer?.since===null;
    if(!tasks.pause())return;
    if(resume){setNow(Date.now());showTimerPeek();}
    else timerPeek.current?.cancel();
  }
  function stopTimer(){timerPeek.current?.cancel();tasks.stop();}
  timerAction.current = startTimer;
  function closeStoppedMusic() {
    const outgoing = automaticMusic.current;
    if (!outgoing || stageRef.current !== "capsule") return;
    capsuleLayoutWidth.current = outgoing.width;
    go("line", page, undefined, () => {
      if (automaticMusic.current === outgoing) automaticMusic.current = null;
    }, {retainStoppedMusic:true});
  }
  pointerHandler.current = point => {
    lastPointer.current = point;
    if (gameActive || phonePicking.current || todoDialog.current || dropOrigin.current || previewOrigin.current) return;
    if(stageRef.current==="capsule" && todoWheel.current)return;
    if(stageRef.current==="capsule" && stoppedMusic){
      if(!peekHooks.current.held()) closeStoppedMusic();
      return;
    }
    if(stageRef.current==="capsule" && rightClickPeek.current?.pointer())return;
    if(stageRef.current==="capsule" && (timerPeek.current?.pointer() || musicPeek.current?.pointer() || pomoPeek.current?.pointer() || simulationPeek.current?.pointer() || mailPeekController.current?.pointer()))return;
    if (noticeWokeLine.current && noticeVisible && stageRef.current==="capsule") {
      const stays = pointerStage(point,"capsule",frame.current,target("line"),target("capsule"),true,moving.current)==="capsule";
      if(stays) noticeHovered.current=true;
      else if(noticeHovered.current) {
        noticeWokeLine.current=false;
        noticeHovered.current=false;
        codex.clearNotice();
        go("line");
      }
      return;
    }
    const current = stageRef.current;
    const line = target("line");
    if (!containsLineHover(point, line) &&
      (current !== "line" || frame.current.height > line.height + 3 || !containsLineHover(point, frame.current))) {
      armed.current = true;
    }
    const hit = (box:Frame) => inside(outline(box,settings.islandSideBulge,settings.verticalBulge,settings.panelRoundness), point.x+box.width/2,point.y-box.y);
    const next = pointerStage(point, current, frame.current, line, target(current), armed.current, moving.current, hit);
    if (next !== current) go(next);
  };
  function cancelTodoWheel() {
    const gesture=todoWheel.current;
    if(!gesture)return;
    if(gesture.timeout!==null)clearTimeout(gesture.timeout);
    cancelAnimationFrame(gesture.frame);
    todoWheel.current=null;
    shell.current?.style.removeProperty("--todo-wheel-blur");
    shell.current?.style.removeProperty("--todo-wheel-opacity");
    cancelAnimationFrame(animation.current);
    moving.current=false;
  }
  function switchCapsule(event: React.WheelEvent<HTMLElement>) {
    if(stageRef.current!=="capsule" || previewOrigin.current || gameActive || (!event.deltaY && !event.deltaX))return;
    const now=performance.now(), previous=lastCapsuleWheel.current;
    lastCapsuleWheel.current=now;
    if(interruptedCapsuleWheel.current && now-previous<180)return;
    interruptedCapsuleWheel.current=false;
    if(!wheelEligible && event.deltaY!==0 && !reduced() && (!moving.current || todoWheel.current)){
      const normal=latestTarget.current("capsule");
      const shortWidth=EMPTY_CAPSULE_WIDTH*settings.collapsedScale;
      const protectedWidth=activity==="timer" || capsuleMessages || capsuleMail ? normal.width*.9 : 0;
      const limit=Math.min(normal.width,Math.max(protectedWidth,(normal.width+Math.min(shortWidth,normal.width))/2));
      if(todoWheel.current?.timeout===null)cancelTodoWheel();
      const gesture=todoWheel.current ?? {timeout:null,frame:0,target:frame.current.width,sampledAt:performance.now(),normalWidth:normal.width,limit};
      todoWheel.current=gesture;
      const bound=event.deltaY>0 ? limit : normal.width+(normal.width-limit>0?(normal.width-limit)/3:4*settings.collapsedScale);
      const reversed=(gesture.target-frame.current.width)*(bound-frame.current.width)<0;
      const width=reversed ? frame.current.width : gesture.target;
      const pixels=Math.abs(event.deltaY)*(event.deltaMode===1?16:event.deltaMode===2?120:1);
      const next=bound+(width-bound)*Math.exp(-Math.min(pixels,240)/150);
      gesture.target=Math.abs(next-bound)<.25?bound:next;
      function follow(now:number){
        if(todoWheel.current!==gesture)return;
        gesture.frame=0;
        const current=frame.current.width;
        const remaining=(gesture.target-current)*Math.exp(-Math.max(0,now-gesture.sampledAt)/55);
        gesture.sampledAt=now;
        paint({...frame.current,width:Math.abs(remaining)<.05?gesture.target:gesture.target-remaining});
        if(Math.abs(remaining)>=.05)gesture.frame=requestAnimationFrame(follow);
      }
      if(!gesture.frame){
        gesture.sampledAt=performance.now();
        gesture.frame=requestAnimationFrame(follow);
      }
      if(gesture.timeout!==null)clearTimeout(gesture.timeout);
      gesture.timeout=window.setTimeout(()=>{
        if(todoWheel.current!==gesture)return;
        cancelAnimationFrame(gesture.frame);
        gesture.frame=0;
        gesture.timeout=null;
        play(capsuleRebound(frame.current,latestTarget.current("capsule"),shortWidth),()=>{
          if(todoWheel.current===gesture)cancelTodoWheel();
          if(lastPointer.current)pointerHandler.current(lastPointer.current);
        });
      },80);
      return;
    }
    if(!wheelEligible)return;
    if(now-previous<180 || (moving.current && !wheelTarget.current)) return;
    const targetSource=wheelTarget.current==="idle"?undefined:wheelTarget.current;
    const index=availableSources.indexOf(targetSource ?? capsuleSource ?? availableSources[0]);
    const direction=(event.deltaY || event.deltaX)>0 ? 1 : -1;
    const next=availableSources[(index+direction+availableSources.length)%availableSources.length];
    switchCapsuleSource(next);
  }
  function switchCapsuleSource(next:CapsuleSource|undefined, sender?:MessageSource) {
    const selection={source:next,priority,sender};
    if(reduced()){setWheelSelection(selection);return;}
    wheelTarget.current=next ?? "idle";
    const start=frame.current, opacity=visual.current.capsule;
    const width=sourceWidth(next);
    play(capsuleSwitch(start,width,EMPTY_CAPSULE_WIDTH*settings.collapsedScale),()=>{
      wheelTarget.current=null;
    },undefined,time=>{
      const alpha=time<CAPSULE_SWITCH_NECK_MS
        ? opacity*(1-growthProgress(time/CAPSULE_SWITCH_NECK_MS))
        : growthProgress((time-CAPSULE_SWITCH_NECK_MS)/403.2);
      return {...resting("capsule"),capsule:alpha};
    },false,undefined,false,{at:CAPSULE_SWITCH_NECK_MS,commit:()=>flushSync(()=>setWheelSelection({...selection,priority:latestCapsulePriority.current}))});
  }
  useEffect(() => {
    if (!settings.gameQuiet || !isTauri()) { setGameActive(false); return; }
    let active = true, timeout = 0;
    async function poll() {
      try {
        const fullscreen = await invoke<boolean>("foreground_fullscreen");
        if (active) setGameActive(fullscreen);
      } catch { if (active) setGameActive(false); }
      if (active) timeout = window.setTimeout(poll, 500);
    }
    void poll();
    return () => { active = false; clearTimeout(timeout); };
  }, [settings.gameQuiet]);
  useEffect(() => { if (gameActive) { previewWake.current = false; go("line"); } }, [gameActive]);
  useEffect(() => {
    if (noticeVisible) paintedNotice.current = focusNotice ? null : {text:codexNoticeText,thinking:codexThinking};
    if (noticeVisible && !gameActive && !previewOrigin.current && (stageRef.current === "line" || musicPeek.current?.isActive() || pomoPeek.current?.isActive())) {
      musicPeek.current?.cancel();
      pomoPeek.current?.cancel();
      noticeWokeLine.current = true;
      noticeHovered.current = false;
      go("capsule");
    } else if ((!noticeVisible || gameActive) && noticeWokeLine.current) {
      noticeWokeLine.current = false;
      const point=lastPointer.current;
      const held=point && pointerStage(point,"capsule",frame.current,target("line"),target("capsule"),true,moving.current)==="capsule";
      noticeHovered.current=false;
      if (!previewOrigin.current && stageRef.current === "capsule" && (!held || gameActive)) {
        const outgoing = paintedNotice.current;
        if (outgoing && !gameActive && !tasks.timer) {
          capsuleLayoutWidth.current = frame.current.width;
          setClosingNotice(outgoing);
          go("line",page,undefined,()=>setClosingNotice(null));
        } else go("line");
      }
      paintedNotice.current=null;
    }
  }, [noticeVisible, gameActive, codex.notice, focusNotice]);
  useLayoutEffect(()=>{
    const started=musicPlaying && !wasPlayingMusic.current;
    if(player.media || player.status!=="read_error") wasPlayingMusic.current=musicPlaying;
    if(musicBlocked){
      automaticMusic.current=null;
      musicPeek.current?.cancel();
      return;
    }
    if(!musicPlaying){
      musicPeek.current?.cancel();
      if(stoppedMusic && !peekHooks.current.held()) closeStoppedMusic();
      return;
    }
    if(started && !document.hidden && !previewOrigin.current && !todoDialog.current && !dropOrigin.current){
      if(stageRef.current==="line" && capsuleSource==="music"){
        automaticMusic.current={text:capsuleLabel,width:noticeWidth};
        musicPeek.current?.begin();
        go("capsule");
      } else if(stageRef.current==="capsule" && automaticMusic.current){
        musicPeek.current?.begin();
        if(!moving.current) musicPeek.current?.settle();
      }
    }
    if(stageRef.current==="capsule" && automaticMusic.current && capsuleSource==="music"){
      automaticMusic.current.text=capsuleLabel;
      automaticMusic.current.width=noticeWidth;
    }
  });
  function select(next: Page) {
    if(page==="todo" && next!=="todo" && leaveTodoAdd.current?.()===false)return;
    musicPeek.current?.cancel();
    timerPeek.current?.cancel();
    if ((next==="agent" && !agentEnabled) || next === (pendingPage.current ?? page)) return;
    pauseCategoryCapsule();
    pendingPage.current = next;
    const from = frame.current, end = target("panel",next);
    if (reduced()) {
      cancelGlassCapture.current?.();
      cancelAnimationFrame(animation.current);
      moving.current = false;
      pendingPage.current = null;
      setPage(next);
      paint(end, resting("panel"));
      shell.current?.removeAttribute("data-category-wait");
      if (!Number.isFinite(waveStart.current)) { waveStart.current = performance.now(); syncWaves.current(); }
      return;
    }
    const {contraction,expansion}=category(from,target("capsule"),end);
    const look = visual.current;
    const fading = (time: number) => visualAt(look, "panel", "capsule", time, Infinity, null, false, page === "translation");
    play(contraction, () => {
      pendingPage.current = null;
      setPage(next);
      const start = {...visual.current, panel:0, panelOffset:0, panelSideOffset:0};
      play(expansion, () => {
        if (!Number.isFinite(waveStart.current)) { waveStart.current = performance.now(); syncWaves.current(); }
      }, undefined, time => visualAt(start, "capsule", "panel", time, 380, null, false, next === "translation"), false, next, true);
    }, undefined, time => ({...look, panel:fading(time).panel, panelBlur:fading(time).panelBlur}));
  }

  const shortcutAction=useRef<(target:"translation"|"clipboard")=>void>(()=>{});
  shortcutAction.current=destination=>{
    if(destination==="translation"&&!translationPlugin.enabled)return;
    if(gameActive || previewOrigin.current || todoDialog.current) return;
    if(stageRef.current==="panel") select(destination);
    else go("panel",destination);
  };
  useEffect(()=>{
    if(!isTauri())return;
    const subscription=listen<"translation"|"clipboard">("island-shortcut",({payload})=>shortcutAction.current(payload));
    return ()=>{void subscription.then(stop=>stop(),()=>{});};
  },[]);
  useEffect(()=>{if(!translationPlugin.enabled&&page==="translation"){if(stageRef.current==="panel")select("todo");else setPage("todo");}},[translationPlugin.enabled,page]);
  const previousNavigation=useRef(settings.navigationMask);
  useEffect(()=>{
    const removed=previousNavigation.current & ~settings.navigationMask;
    previousNavigation.current=settings.navigationMask;
    const first=visiblePages(settings)[0]?.[0] ?? "todo";
    const current=pendingPage.current ?? page;
    if(!isBuiltin(current) || !(removed & (1 << pages.findIndex(([id])=>id===current))) || previewOrigin.current) return;
    if(stageRef.current==="panel") select(first);
    else setPage(first);
  },[settings.navigationMask]);

  useEffect(()=>{
    if (agentEnabled || (page!=="agent" && pendingPage.current!=="agent")) return;
    pendingPage.current=null;
    if (page==="agent" && stageRef.current==="panel") select(visiblePages(settings)[0]?.[0] ?? "todo");
    else if (stageRef.current==="panel") {
      cancelAnimationFrame(animation.current);
      moving.current=false;
      paint(target("panel",page),resting("panel"));
      finishCategoryCapsule();
    } else setPage(visiblePages(settings)[0]?.[0] ?? "todo");
  },[agentEnabled,page]);

  useEffect(()=>{
    const destination=pendingPage.current??page;
    if(isBuiltin(destination) || pluginFor(destination,plugins)?.enabled)return;
    if(stageRef.current==="panel") {
      if(page==="todo") {
        cancelAnimationFrame(animation.current);
        moving.current=false;
        pendingPage.current=null;
        paint(target("panel","todo"),resting("panel"));
      finishCategoryCapsule();
      } else select("todo");
    } else setPage("todo");
  },[plugins,page]);
  useEffect(()=>{
    if(!isTauri())return;
    const active=!gameActive && !previewPage;
    void invoke("plugin_text_drop",{enabled:active}).catch(()=>{});
  },[gameActive,previewPage]);

  const notesDrop=plugins.find(p=>p.enabled&&p.manifest.page==="quick-notes");
  const linksDrop=plugins.find(p=>p.enabled&&p.manifest.id==="afloat-tools.link-collector"&&p.manifest.page==="external-page");
  const dropHit=(x:number,y:number)=>document.elementFromPoint(x,y)?.closest<HTMLElement>("[data-text-destination]")?.dataset.textDestination;
  textDrag.current={hover(x,y){
    if(gameActive||previewOrigin.current||(localStorage.getItem("island-text-destination")??"choose")!=="choose"){if(textOrigin.current)textDrag.current.leave();return;}
    if(!textOrigin.current&&stageRef.current!=="panel"){textOrigin.current={stage:stageRef.current,page};go("panel",page);}
    if(!textOrigin.current)textOrigin.current={stage:stageRef.current,page};
    const editable=textOrigin.current.stage==="panel"&&document.elementFromPoint(x,y)?.closest(".quickNotes,input:not([readonly]),textarea:not([readonly]),[contenteditable=true]");
    setTextHover(editable?null:dropHit(x,y)??"");
  },leave(){const origin=textOrigin.current;textOrigin.current=null;setTextHover(null);if(origin&&origin.stage!=="panel")go(origin.stage,origin.page);}};
  const navigateDrop=(target:Destination)=>{
    const plugin=target==="notes"?notesDrop:linksDrop;
    const dest=target==="todo"?"todo":plugin?pluginPage(plugin.manifest.id):page;
    if(stageRef.current!=="panel")go("panel",dest);
    else if(page!==dest)select(dest);
  };
  useEffect(()=>{
    if(!delivery){dispatched.current=null;return;}
    const {target,text}=delivery;
    if((target==="notes"&&!notesDrop)||(target==="links"&&!linksDrop)){
      if(stageRef.current!=="panel")go("panel",page);
      finishDrop(delivery,"目标插件未启用，请启用后重试或改投");return;
    }
    const items=target==="todo"?parseTasks(text):[];
    if(dispatched.current!==delivery){
      dispatched.current=delivery;
      if(target==="todo"&&items.length<=1){
        if(items.length&&tasks.add(items))finishDrop(delivery);
        else {navigateDrop("todo");finishDrop(delivery,"无法保存待办");}
        return;
      }
      if(target==="todo"){setTodoDrafts(q=>[...q,delivery]);finishDrop(delivery);}
      navigateDrop(target);
    }
    if(target==="todo")return;
    const timer=window.setTimeout(()=>finishDrop(delivery,"保存未确认，请检查列表后重试"),15000);
    return ()=>clearTimeout(timer);
  },[delivery,!!notesDrop,!!linksDrop]);
  todoDrop.current = (text,x,y) => {
    const choosing=Boolean(textOrigin.current);
    const mode=choosing?dropHit(x,y):localStorage.getItem("island-text-destination");
    const hit=document.elementFromPoint(x,y);
    const editable=hit?.closest("input,textarea,[contenteditable=true]");
    if(gameActive||previewOrigin.current||!text.trim()||(choosing&&!mode&&!editable&&!hit?.closest(".quickNotes"))){
      textDrag.current.leave();return;
    }
    textOrigin.current=null;setTextHover(null);
    if(stageRef.current==="panel"&&hit?.closest(".quickNotes")){
      if(hit.closest("[contenteditable=true]")){
        hit.closest(".quickNotes")?.dispatchEvent(new CustomEvent("island-quick-note-drop",{detail:{text,x,y}}));
      }else enqueueDrop("notes",text);
      return;
    }
    if((editable instanceof HTMLInputElement&&editable.type==="text"&&!editable.readOnly)||
      (editable instanceof HTMLTextAreaElement&&!editable.readOnly)||(editable instanceof HTMLElement&&editable.isContentEditable)){
      editable.focus();document.execCommand("insertText",false,text);return;
    }
    if(mode==="links"||mode==="notes"||mode==="todo")enqueueDrop(mode,text);
    else if(!choosing){go("panel",page);const id=crypto.randomUUID();setQueue(q=>[...q,{id,text,target:"links",attempt:0,error:"请选择投放目标"}]);}
  };
  useEffect(()=>{
    if (!isTauri()) return;
    const cancel=()=>{if(textOrigin.current)textDrag.current.leave();};
    window.addEventListener("blur",cancel);
    const hover=getCurrentWebview().listen<{x:number;y:number}>("island-text-hover",({payload})=>textDrag.current.hover(payload.x/devicePixelRatio,payload.y/devicePixelRatio));
    const leave=getCurrentWebview().listen("island-text-leave",()=>textDrag.current.leave());
    const subscription=getCurrentWebview().listen<{text:string;position:{x:number;y:number}}>("island-note-drop",({payload})=>{
      todoDrop.current(payload.text,payload.position.x/devicePixelRatio,payload.position.y/devicePixelRatio);
    });
    return ()=>{window.removeEventListener("blur",cancel);for(const event of [hover,leave,subscription])void event.then(stop=>stop(),()=>{});};
  },[]);

  dropHandler.current = event => {
    if (gameActive || previewOrigin.current) return;
    if (event.type === "enter" && event.paths.length) {
      textOrigin.current=null;setTextHover(null);
      if (!dropOrigin.current) dropOrigin.current = {stage:stageRef.current,page};
      setDropError("");
      setDropping(true);
      if (stageRef.current === "panel") select("shelf");
      else go("panel","shelf");
    } else if (event.type === "drop" && event.paths.length) {
      dropOrigin.current = null;
      setDropping(false);
      if (stageRef.current === "panel") select("shelf");
      else go("panel","shelf");
      void invoke("library_add_paths",{paths:event.paths}).then(()=>setShelfRevision(value=>value+1))
        .catch(error=>setDropError(String(error)));
    } else if (event.type === "leave" && dropOrigin.current) {
      const origin = dropOrigin.current;
      dropOrigin.current = null;
      setDropping(false);
      if (origin.stage === "panel") select(origin.page);
      else go(origin.stage,page,undefined,()=>setPage(origin.page));
    }
  };
  useEffect(()=>{
    if (!isTauri()) return;
    let active=true;
    const subscription=getCurrentWebview().onDragDropEvent(({payload})=>{if(active)dropHandler.current(payload);});
    void subscription.catch(error=>{if(active)setDropError(String(error));});
    return ()=>{active=false;void subscription.then(unlisten=>unlisten(),()=>{});};
  },[]);

  applyPreview.current = () => {
    if (previewPage && (previewPage!=="agent" || agentEnabled)) {
      cancelTodoWheel();
      rightClickPeek.current?.cancel();
      if (!previewOrigin.current) previewOrigin.current = {stage:stageRef.current, page};
      if (gameActive || previewWake.current) return;
      const currentPage = pendingPage.current ?? page;
      const animate = previewPage === "animation";
      const destination = previewPage === "current" || animate ? (currentPage==="agent"&&!agentEnabled?"todo":currentPage) : previewPage;
      if (stageRef.current === "line" || (animate && stageRef.current === "panel")) {
        previewWake.current = true;
        go("capsule", page, undefined, () => {
          previewWake.current = false;
          applyPreview.current();
        });
      } else if (stageRef.current === "capsule") {
        go("panel", destination, undefined, undefined, {slidePanel:animate});
      } else {
        select(destination);
      }
      return;
    }
    const origin = previewOrigin.current;
    if (!origin) return;
    previewOrigin.current = null;
    previewWake.current = false;
    if (gameActive) {
      setPage(origin.page);
    } else if (origin.stage === "panel") {
      if (stageRef.current === "panel") select(origin.page);
      else go("panel", origin.page);
    } else if (stageRef.current === origin.stage) {
      setPage(origin.page);
    } else {
      go(origin.stage, page, undefined, () => setPage(origin.page));
    }
  };
  useEffect(() => { applyPreview.current(); }, [previewPage, gameActive, animationReplay]);

  useEffect(()=>{
    if (page!=="shelf" || stage!=="panel") {
      if (shelfItemCount<5) setHoldShelfList(false);
    }
    const wasTextDrop=previousTextDrop.current;
    previousTextDrop.current=textDropVisible;
    if ((!textDropVisible && !wasTextDrop && page!=="todo" && page!=="shelf" && page!=="translation" && !planResize.current) || stage!=="panel") return;
    let retry=0;
    const finishResize=()=>{
      planResize.current=false;
      if (page==="shelf" && shelfItemCount<5) setHoldShelfList(false);
    };
    const resize=()=>{
      if (stageRef.current!=="panel" || pendingPage.current) return;
      if (moving.current && !planResize.current) {
        retry=requestAnimationFrame(resize);
        return;
      }
      const from=frame.current, to=latestTarget.current("panel",page);
      if (Math.abs(from.height-to.height)<.01) {
        if (planResize.current) {
          cancelAnimationFrame(animation.current);
          moving.current=false;
          planResize.current=false;
          paint(to,visual.current);
        }
        finishResize();
        return;
      }
      if (reduced()) {
        cancelAnimationFrame(animation.current);
        moving.current=false;
        planResize.current=false;
        paint(to,visual.current);
        finishResize();
      } else {
        const growing=!textDropVisible && !wasTextDrop && page==="shelf" && shelfItemCount>=5 && from.height<to.height;
        const shrinking=!textDropVisible && !wasTextDrop && page==="shelf" && holdShelfList
          && shelfItemCount<5 && from.height>to.height;
        const peak=growing
          ? fitPanelHeight(to.height+8*settings.expandedScale,1,viewportHeight,to.y,effectSpace)
          : shrinking ? to.height-6*settings.expandedScale : to.height;
        const points: Parameters<typeof atTime>[0] = Math.abs(peak-to.height)>.01
          ? [{at:0,value:from,curve:[.2,0,.3,1]},
             {at:200,value:{...to,height:peak,radius:Math.min(to.width,peak)*(to.roundness ?? settings.panelRoundness)/100},curve:[.35,0,.4,1]},
             {at:300,value:to}]
          : [{at:0,value:from,curve:[.2,0,.3,1]},{at:200,value:to}];
        play(points,finishResize,undefined,undefined,false,page);
        planResize.current=true;
      }
    };
    resize();
    return ()=>cancelAnimationFrame(retry);
  },[shelfHeight,page,stage,textDropVisible,translationConsent]);

  useLayoutEffect(() => {
    const previous=committedCapsule.current;
    if(aiKey && !aiSeen.has(aiKey)){
      if(aiSeen.size>=256)aiSeen.delete(aiSeen.values().next().value!);
      aiSeen.add(aiKey);
    }
    for(const item of candidates){
      const key=item.sender??"mail";
      if(availableSources.includes(item.source) || stage!=="capsule")handled[key]=Math.max(handled[key],item.stamp);
    }
    if(pendingSwitch && animatePendingSwitch && stageRef.current==="capsule"){
      cancelTodoWheel();
      if(!reduced()){
        setWheelSelection({source:previous.source,priority,sender:previous.sender,frozenText:previous.text});
      }
      switchCapsuleSource(pendingSwitch.source,pendingSwitch.sender);
      return;
    }
    const switchingTo=wheelTarget.current;
    if(switchingTo==="idle"? !defaultSource : switchingTo && availableSources.includes(switchingTo))return;
    if(todoWheel.current || wheelTarget.current){
      interruptedCapsuleWheel.current=true;
      cancelTodoWheel();
      if(wheelTarget.current){
        wheelTarget.current=null;
        cancelAnimationFrame(animation.current);
        moving.current=false;
      }
      if(wheelSelection?.frozenText!==undefined)setWheelSelection(undefined);
      if(stageRef.current==="capsule")paint(latestTarget.current("capsule"),resting("capsule"));
    }
  },[capsuleWheelContent]);

  useLayoutEffect(()=>{
    committedCapsule.current={stage,source:capsuleSource,sender:displayMessageSource,text:!capsuleSource && idle ? idleInfo.detail ?? "" : activityText};
  });

  useEffect(() => {
    if(wheelEligible || wheelTarget.current)return;
    setWheelSelection(undefined);
  },[wheelEligible]);

  useEffect(() => {
    const prior = previousOffsets.current;
    previousOffsets.current = offsets;
    const current = stageRef.current;
    const destination = target(current);
    const panelDelta = offsets.panel - prior.panel;
    const offsetChanged = current === "line" ? offsets.line !== prior.line : panelDelta !== 0;
    if(todoWheel.current){
      if(!wheelEligible && current==="capsule" && !offsetChanged && !reduced())return;
      cancelTodoWheel();
    }
    if (current === "panel" && moving.current && previewOrigin.current && !pendingPage.current) return;
    if (current==="capsule" && wheelTarget.current && (offsetChanged || frame.current.y + frame.current.height > viewportHeight - effectSpace)) {
      wheelTarget.current=null;
      setWheelSelection(undefined);
    }
    if (offsetChanged && frame.current.y !== destination.y && !reduced()) {
      pendingPage.current = null;
      previewWake.current = false;
      const look = visual.current;
      play([{at:0,value:frame.current},{at:160,value:destination}], () => {
        panelAnchor.current = offsets.panel;
        if (current === "panel" && !Number.isFinite(waveStart.current)) { waveStart.current = performance.now(); syncWaves.current(); }
        if (previewOrigin.current) applyPreview.current();
      }, 160, time => visualAt(look, current, current, time, 160, null, false, page === "translation"),
      current === "panel");
    } else if (!moving.current || offsetChanged || frame.current.y + frame.current.height > viewportHeight - effectSpace) {
      cancelAnimationFrame(animation.current);
      moving.current = false;
      pendingPage.current = null;
      panelAnchor.current = offsets.panel;
      cancelGlassCapture.current?.();
      paint(destination, resting(current));
      finishCategoryCapsule();
      if(current==="capsule")rightClickPeek.current?.settle();
      if(current==="capsule"){timerPeek.current?.settle();musicPeek.current?.settle();pomoPeek.current?.settle();simulationPeek.current?.settle();mailPeekController.current?.settle();}
      if (current === "panel" && !Number.isFinite(waveStart.current)) { waveStart.current = performance.now(); syncWaves.current(); }
    }
  },[settings,activity,viewportHeight,viewportWidth,noticeWidth,plugins,capsuleWheelContent]);

  useEffect(() => {
    type Update = { settings?: unknown; activity?: Activity; previewPage?: PreviewTarget; endPreview?: boolean; hiddenGlass?: unknown };
    const apply = (update: Update) => {
      if (update.settings) changeSettings(sanitize(update.settings));
      if (update.activity) setActivity(update.activity);
      if (update.endPreview) {
        setPreviewHiddenGlass([]);
        setPreviewPage(null);
      } else if (update.hiddenGlass !== undefined) {
        setPreviewHiddenGlass(hiddenGlassLayers(update.hiddenGlass));
      }
      if (!update.endPreview && update.previewPage) {
        setPreviewPage(update.previewPage);
        if(update.previewPage==="animation")replayAnimation(value=>value+1);
      }
    };
    if (!isTauri()) {
      const channel = new BroadcastChannel(SETTINGS_EVENT);
      channel.onmessage = event => apply(event.data);
      return () => channel.close();
    }
    let active = true;
    const subscription = listen<Update>(SETTINGS_EVENT, ({payload}) => { if (active) apply(payload); });
    void subscription.catch(() => { if (active) setError("无法接收视觉设置"); });
    return () => {
      active = false;
      void subscription.then(unlisten => unlisten(), () => {});
    };
  },[]);

  useEffect(() => {
    if (isTauri()) void invoke("work_area", {requestedHeight}).catch(error => setError(String(error)));
  },[requestedHeight]);
  useEffect(() => {
    const localPoint = (event: PointerEvent) => pointerHandler.current({x:event.clientX-innerWidth/2,y:event.clientY});
    let active = true;
    const native = isTauri() ? listen<[number, number]>("island-pointer", ({payload:[x,y]}) => {
      if (active) pointerHandler.current({x:x-innerWidth/2,y});
    }) : null;
    if (native) void native.catch(error => setError(String(error)));
    else window.addEventListener("pointermove", localPoint);
    const resize = () => {
      setViewportHeight(innerHeight);setViewportWidth(innerWidth);
      publish(frame.current);
    };
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animation.current);
      cancelAnimationFrame(categoryReveal.current);
      active = false;
      void native?.then(unlisten => unlisten(), () => {});
      window.removeEventListener("pointermove", localPoint);
      if (backdropUrl.current) URL.revokeObjectURL(backdropUrl.current);
      if (liquidUrl.current) URL.revokeObjectURL(liquidUrl.current);
      liquidRenderer.current?.dispose();
    };
  },[]);
  useEffect(() => {
    let token = 0, previous = 0;
    let staticFrame: Frame | null = null;
    const layers = [innerWave.current, outerWave.current].map(el => el?.getContext("2d"));
    // Reserve the animation peak once. Keep any larger buffer after a live settings change.
    const reserveWidth = Math.ceil((plugins.length?PLUGIN_PANEL_WIDTHS[2]:PANEL_WIDTH) * settings.expandedScale * 1.02 + 1);
    const reserveHeight = Math.min(viewportHeight, availablePanelHeight * settings.expandedScale * 1.02);
    const blur = settings.audioGlowBlur;
    const upper = Math.ceil(blur > 48 ? reserveHeight : Math.min(reserveHeight,
      reserveHeight / 2 + settings.audioGlowHeight + blur * 3));
    const lower = Math.ceil(settings.audioGlowOuterHeight + 16);
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const visible = () => !document.hidden && settings.classicMode!==1 &&
      stageRef.current === "panel" && Number.isFinite(waveStart.current) &&
      settings.audioGlowOpacity > 0 && (settings.audioGlowHeight > 0 || settings.audioGlowOuterHeight > 0);
    const schedule = () => {
      if (!visible()) {
        if (token) cancelAnimationFrame(token);
        token = 0;
        if (waveBitmapWidth.current) {
          for (const ctx of layers) ctx?.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
          waveBitmapWidth.current = 0;
          staticFrame = null;
          previous = 0;
        }
        return;
      }
      if (!token && (!media.matches || staticFrame !== frame.current)) token = requestAnimationFrame(tick);
    };
    const tick = (now: number) => {
      token = 0;
      const node = shell.current;
      const current = frame.current;
      if (node && visible() && (media.matches ? staticFrame !== current : now - previous >= 32)) {
        const { width, height } = current;
        const age = Math.max(0, now - waveStart.current);
        const target = real === "empty" && activity === "music" && !paused
          ? (.2 + .8 * Math.max(0, Math.sin(age / 145)) ** 2) ** .55 : 0;
        const level = audioLevel.current;
        audioLevel.current += (target - level) * (1 - Math.exp(-Math.min(64, now - previous) / (target > level ? 95 : 260)));
        previous = now;
        layers.forEach((ctx, index) => {
          if (!ctx) return;
          const reflection = index === 1;
          const canvas = ctx.canvas;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          if ((reflection ? settings.audioGlowOuterHeight : settings.audioGlowHeight) === 0 || settings.audioGlowOpacity === 0) return;
          const baseline = upper;
          const neededWidth = Math.max(reserveWidth, Math.ceil(width));
          const neededHeight = Math.max(1, baseline + (reflection ? lower : 0));
          if (canvas.width < neededWidth) canvas.width = neededWidth;
          if (canvas.height < neededHeight) canvas.height = neededHeight;
          canvas.style.setProperty("--wave-baseline", baseline + "px");
          ctx.save();
          ctx.translate(0, baseline - height);
          drawWaves(ctx, width, height, waveContour.current, media.matches ? 3400 * .32 : age,
            media.matches ? 0 : audioLevel.current, media.matches, settings, reflection);
          ctx.restore();
        });
        waveBitmapWidth.current = width;
        positionWaves(node, current);
        staticFrame = media.matches ? current : null;
      }
      schedule();
    };
    const updateMotion = () => { staticFrame = null; schedule(); };
    syncWaves.current = schedule;
    document.addEventListener("visibilitychange", schedule);
    media.addEventListener("change", updateMotion);
    schedule();
    return () => {
      syncWaves.current = () => {};
      cancelAnimationFrame(token);
      document.removeEventListener("visibilitychange", schedule);
      media.removeEventListener("change", updateMotion);
    };
  },[settings,activity,paused,real,availablePanelHeight,viewportHeight]);
  const liquidFinish = settings.classicMode===2 && Boolean(settings.liquidFinishEnabled);
  const hiddenGlass = previewPage && previewHiddenGlass.length ? previewHiddenGlass : settings.hiddenGlass;
  const highlightGain = liquidFinish ? settings.liquidHighlightStrength / 100 : 1;
  const material = {
    ...glassMaterial(settings), "--content-scale":settings.expandedScale,
    "--liquid-tint":settings.liquidTintColor,
    "--liquid-tint-opacity":settings.liquidTintStrength / 100,
    "--spot-alpha":Math.min(1, 7/15 * highlightGain),
    "--halo-alpha":Math.min(1, 6/15 * highlightGain),
  } as React.CSSProperties;

  const linkCollectorId="afloat-tools.link-collector";
  const linkCollectorActive=enabledPlugins.some(item=>item.manifest.id===linkCollectorId&&item.manifest.page==="external-page");
  const showLinkCollector=stage==="panel"&&page===pluginPage(linkCollectorId);
  useEffect(()=>{
    if(!linkCollectorActive)setVisitedLinkPage(false);
    else if(showLinkCollector)setVisitedLinkPage(true);
  },[linkCollectorActive,showLinkCollector]);
  function openCapsule(clientY:number|null) {
          returnBandY.current = clientY===null ? null : clientY - frame.current.y;
          if (capsuleSource==="ai") {
            setSelectedAgent(aiSession?{provider:codex.provider,id:aiSession.sessionId}:undefined);
            codex.clearNotice();
          }
          if (capsuleSource==="focus") tasks.clearNotice();
          mailOpen.current=capsuleMail;
          if(capsuleMail || capsuleMessages)mailOpenSequence.current++;
          go("panel", stoppedMusic ? "music" : capsulePlugin ? pluginPage(capsulePlugin.id) : capsuleSource==="traffic" ? pluginPage(trafficId) : capsuleSource==="pomo" && pomoId ? pluginPage(pomoId) : capsuleSource==="focus" ? "todo" : capsuleSource==="ai" ? "agent" : (capsuleMessages || capsuleMail) && messagePageId ? pluginPage(messagePageId) : activity === "todo" || activity === "music" || activity === "timer" ? activity : page, undefined, undefined, { slidePanel: true });
  }
  const inBand=(event:React.MouseEvent)=>containsBand({x:event.clientX-innerWidth/2,y:event.clientY},interactionBand(stageRef.current,frame.current,target("line")));
  return <main onClick={event=>{
    if(previewOrigin.current || event.button!==0 || !inBand(event))return;
    const current=stageRef.current;
    if(current==="line")go("capsule");
    else if(current==="capsule")openCapsule(null);
  }} onDragOver={event=>{
      if (!isTauri() && event.dataTransfer.types.includes("text/plain") && !event.dataTransfer.types.includes("Files"))
        event.preventDefault();
    }} onDrop={event=>{
      if (isTauri() || event.dataTransfer.files.length || !event.dataTransfer.types.includes("text/plain")) return;
      event.preventDefault();
      todoDrop.current(event.dataTransfer.getData("text/plain"),event.clientX,event.clientY);
    }} onContextMenu={event => event.preventDefault()}
    onPointerUp={event => {
      if (event.button !== 2 || previewOrigin.current || (!shell.current?.contains(event.target as Node) && !inBand(event))) return;
      const current = stageRef.current;
      if (current === "panel") go("capsule",page,undefined,undefined,{rightClickPeek:true});
      if (current === "capsule") {
        go("line");
        armed.current = false;
      }
    }} onKeyDown={event => { if(event.key==="Escape" && !previewOrigin.current) go("line"); }}>
    <section ref={shell} data-hidden-glass={hiddenGlass.length ? hiddenGlass.join(" ") : undefined} className={"shell "+stage+(settings.classicMode===1?" classic":settings.classicMode===2?" liquid":"")} style={material} onClick={event => {
      if (gameActive && stageRef.current === "line" && !previewOrigin.current && event.button === 0) {
        const line = target("line");
        const contour = outline(line,settings.islandSideBulge,settings.verticalBulge,settings.panelRoundness);
        if (inside(contour,event.clientX-(innerWidth-line.width)/2,event.clientY-line.y) || inBand(event)) {
          event.stopPropagation();
          go("capsule");
        }
        return;
      }
      const centerY = returnBandY.current;
      if (previewOrigin.current || stageRef.current !== "panel" || centerY === null ||
        (event.target as Element).closest("button,input,textarea,select,label,a,summary,[role=button],[contenteditable]:not([contenteditable=false])")) return;
      const box = frame.current;
      const point = {x:event.clientX - (innerWidth - box.width)/2,y:event.clientY - box.y};
      const contour = outline(box,settings.islandSideBulge,settings.verticalBulge,settings.panelRoundness);
      if (containsReturnBand(point,centerY,box.width,contour)) go("capsule");
    }}>
      <svg className="materialShadow" aria-hidden="true">
        <defs>
          <filter id="material-shadow" filterUnits="userSpaceOnUse" x="-210" y="-210" width="1400" height="1200">
            <feGaussianBlur in="SourceAlpha" stdDeviation={settings.shadowBlur}/>
            <feOffset dx={shadowX} dy={shadowY}/>
            <feComposite in2="SourceAlpha" operator="out" result="outside"/>
            <feFlood floodColor="black" floodOpacity={settings.shadowOpacity/100}/>
            <feComposite in2="outside" operator="in"/>
          </filter>
          <polygon id="material-outline" ref={shadowOutline}/>
        </defs>
        {settings.shadowOpacity>0 && <use className="shadowPaint" href="#material-outline" filter="url(#material-shadow)"/>}
      </svg>
      <div className="glass" aria-hidden="true">
        <div className="stageBase"/>
        <div className="glassBody">
          <img ref={backdrop} className="backdrop" alt="" />
          <canvas ref={liquidCanvas} className="liquidSnapshot" aria-hidden="true"/>
          {liquidFinish && <div className="liquidTint"/>}
        </div>
        <GlassRim outlineId="material-outline" reinforceBottom highlightGain={highlightGain}/><div className="glassSpot"/><div className="glassInner"/>
      </div>
      <div className="glassOuter" aria-hidden="true"/>
      <div className="waveLayer waveInside" aria-hidden="true"><canvas ref={innerWave} className="wave" width={1} height={1}/></div>
      <div className="waveLayer waveOutside" aria-hidden="true"><canvas ref={outerWave} className="wave" width={1} height={1}/></div>
      <div className="capsuleClip">
      <div className="capsuleBar" inert={stage!=="capsule"} onWheel={switchCapsule}>
        <button className={activity==="music"||stoppedMusic?"open capsuleMusicOpen":"open"} aria-label={stoppedMusic ? stoppedMusic.text+"，展开面板" : capsuleSource ? activityText+"，展开面板" : idleInfo.detail ? idleInfo.detail+"，展开面板" : "展开面板"} onClick={event => {
          event.stopPropagation();
          openCapsule(event.detail ? event.clientY : null);
        }}><span className={!stoppedMusic && activity === "todo" ? "capsuleTodo" : !stoppedMusic && activity === "timer" ? "capsuleTimer" : undefined}>
          {stoppedMusic ? stoppedMusic.text : capsuleSource==="pomo" ? <>{<PomodoroArt rest={pomo.clock?.phase===2} fill={(pomo.clock?.phase ? pomo.ms/((pomo.clock.phase===2?pomo.clock.rest:pomo.clock.focus)*60000) : 0)} paused={!pomo.clock?.end}/>} {activityText}</> : stage!=="capsule" && outgoingNotice ? <>{outgoingNotice.thinking && <i aria-hidden="true" className="capsuleCodexIcon">◎</i>}{outgoingNotice.text}</>
            : capsulePlugin?.capsule ? <span className="manifestCapsule">{shownSelection?.frozenText!==undefined ? activityText :
              ([["wide",capsulePlugin.capsule.wide], ...(capsulePlugin.capsule.compact?[["compact",capsulePlugin.capsule.compact] as const]:[])] as const).map(([name,layout])=>
                <i key={name} className={"manifestCapsuleLayout "+name} data-compact={Boolean(capsulePlugin.capsule?.compact)} data-gap={layout.gap}>
                  {layout.groups.map((group,i)=>{const part=groupParts(capsulePlugin.id,group);return <i key={i} className="manifestCapsuleGroup" data-align={group.align} data-tone={group.tone}>
                    {group.icon==="plugin"&&capsulePlugin.iconPng?<img alt="" src={"data:image/png;base64,"+capsulePlugin.iconPng}/>:part.icon?part.icon+" ":null}{part.text}
                  </i>;})}
                </i>)}</span>
            : capsuleSource==="traffic" ? <span className="trafficCapsule">{(activityText.match(/[↓↑] [^↓↑]+/g) ?? [activityText]).map((part,i)=>{const [arrow,value,unit]=part.trim().split(/\s+/);return <i className="trafficRate" key={i}><i className="trafficReading">{arrow} {value}{unit&&" "+unit}</i><i className="trafficReadingCompact">{arrow} {value?.replace(/\.\d+$/,"")}{unit&&" "+unit}</i></i>;})}</span> : capsuleMail ? <span className="capsuleMessage"><b>邮箱</b><small>新邮件</small></span> : capsuleMessages ? <span className="capsuleMessage" data-source={displayMessageSource}>
              <b><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {displayMessageSource==="wechat"
                  ? <><path d="M9.4 4.9C8.9 3.5 7.4 2.5 5.6 2.5c-2.3 0-4.1 1.5-4.1 3.4 0 .9.4 1.7 1.1 2.3l-.3 1.5 1.6-.7c.5.2 1.1.3 1.7.3"/><path d="M14.5 9.5c0 1-.5 1.8-1.2 2.4l.3 1.5-1.6-.8c-.5.2-1 .3-1.6.3-2.3 0-4.1-1.5-4.1-3.4s1.8-3.4 4.1-3.4 4.1 1.5 4.1 3.4Z"/></>
                  : <path d="M14 7.6c0 2.5-2.7 4.5-6 4.5-.8 0-1.5-.1-2.1-.3L3.3 13l.5-2.1C2.7 10.1 2 8.9 2 7.6c0-2.5 2.7-4.6 6-4.6s6 2.1 6 4.6Z"/>}
              </svg>{messageLabels[displayMessageSource]}</b>
              <small>{displayMessageSource==="wechat" ?
                (messages.wechat.data.items[0]?.body || "有新提醒") : "新消息"}</small>
            </span> : (!capsuleSource && (idle || shownSelection?.frozenText!==undefined)) || capsuleSource==="todo" ? <span className="capsuleIdle" data-kind={idleInfo.kind}>{(shownSelection?.frozenText ?? idleInfo.detail) && <small>{idleInfo.kind==="battery" && <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true"><rect x="1" y="1.5" width="12" height="7" rx="2" fill="none" stroke="currentColor"/><path d="M15 4v2M3 5h2" stroke="currentColor" strokeLinecap="round"/></svg>}{shownSelection?.frozenText ?? idleInfo.detail}</small>}</span>
            : activity === "todo" ? <>{todoLabel.icon && <i className="todoStatusIcon" aria-hidden="true"/>}{todoLabel.text}</>
            : activity === "empty" ? "" : <>{(capsuleSource==="ai" && (codexTitle || codexThinking || shownSelection?.frozenText?.endsWith("思考中"))) && <i aria-hidden="true" className="capsuleCodexIcon">◎</i>}{capsuleLabel}</>}
        </span>{(activity==="music" || stoppedMusic) && <i className={"capsuleWave"+(stoppedMusic?" stopped":"")} aria-hidden="true"><i/><i/><i/><i/></i>}</button>
        {capsuleSource==="timer" ? <>
          <button className="transport" aria-label={timerPaused?"继续":"暂停"} onClick={toggleTimer}>{timerPaused?"▶":"Ⅱ"}</button>
          {timerPaused && <button className="transport" aria-label="停止" onClick={stopTimer}>■</button>}
        </> : activity==="timer" && <button className="transport" aria-label={paused?"继续":"暂停"} onClick={() => setPaused(!paused)}>{paused?"▶":"Ⅱ"}</button>}
      </div>
      </div>
      <div className="contentClip">
      <article ref={panelBody} data-text-drop={textDropVisible} className={"panelBody" + (page === "translation" ? " fixedText" : "") + (panelHeight(textDropVisible?"shelf":page) < 160 ? " compactPanel" : "")} inert={stage!=="panel"} style={{height:panelHeight(textDropVisible?"shelf":page), "--panel-width": panelWidth(page) + "px"} as React.CSSProperties}>
        <header>
          <CategoryBar categories={[
            ...orderNavigation([
              ...visiblePages(settings).filter(([id])=>id!=="translation"||translationPlugin.enabled).map(([id,icon,label])=>({id,page:id,icon,label})),
              ...pluginNavigation(enabledPlugins).filter(({id})=>!settings.hiddenPluginNavigation.includes(id)).map(({id,page,label,manifest})=>({id,page,label,icon:<PluginIcon manifest={manifest}/>})),
            ],settings.navigationOrder).map(({page,icon,label})=>({id:page,icon,label}))
          ]} iconStyle={settings.navigationIconStyle} selected={page} choose={id=>{if(!previewOrigin.current){mailOpen.current=false;select(id as Page);}}}/>
          <div className="actions">
            <button title="收回细线" onClick={() => { if (!previewOrigin.current) go("line"); }}>−</button>
          </div>
        </header>
        {codexNotice && stage==="panel" && page!=="timer" && <button type="button" className="codexInlineNotice" onClick={()=>{
          setSelectedAgent({provider:codex.provider,id:codex.notice?.sessionId});
          codex.clearNotice();
          select("agent");
        }}><span role="status">{codexNoticeText}</span><span aria-hidden="true">›</span></button>}
        {focusNotice && stage==="panel" && page!=="timer" && <div className="todoTools"><small role="status">{tasks.notice}</small><button onClick={tasks.clearNotice}>关闭</button></div>}
        <div key={page} hidden={!isBuiltin(page)} className={"page "+page} inert={previewPage !== null}>
          {page==="todo" && <TodoPanel leaveAdd={leaveTodoAdd} store={tasks} start={todoControls.current.start} dropped={todoDrafts[0]??null} consumeDrop={()=>setTodoDrafts(q=>q.slice(1))}/>}
          {page==="music" && <MusicPanel player={player} roundness={settings.musicControlRoundness}/>}
          {page==="timer" && <TimerPanel roundness={settings.timerControlRoundness} store={tasks} value={timerValue} start={()=>startTimer(null)} onToggle={toggleTimer} onStop={stopTimer}/>}
          {page==="clipboard" && <ClipboardPanel/>}
          {page==="shelf" && <><ShelfPanel dropping={dropping} revision={shelfRevision} onItems={reportShelfItems} holdList={holdShelfList}/>{dropError && <small role="alert">{dropError}</small>}</>}
          {page==="agent" && agentEnabled && <CodexPanel codex={codexAgent} claude={claudeAgent} workbuddy={workbuddyAgent} settings={settings} sort={settings.agentSort}
            selected={selectedAgent} onSelect={setSelectedAgent} quotaActive={stage==="panel" && !previewPage}
            onOpen={(provider,id)=>agents.find(agent=>agent.provider===provider)?.openSession(id,()=>{if(stageRef.current==="panel") go("line");})}/>}
          {page==="translation" && translationPlugin.enabled && <TranslationPluginPage presentation={translationPlugin.presentation}/>}
        </div>
        {plugins.filter(p=>p.manifest.page==="quick-notes").map(({manifest,enabled})=><QuickNotes key={manifest.id} plugin={manifest.id} name={manifest.name}
          drop={manifest.id===notesDrop?.manifest.id&&delivery?.target==="notes"?delivery:null} consumeDrop={finishDrop} queueText={text=>enqueueDrop("notes",text)} active={enabled && stage==="panel" && !previewPage && page===pluginPage(manifest.id)}/>)}
        {messagePageId && (page===pluginPage(messagePageId) || (mailId && page===pluginPage(mailId))) && <MessagesPanel key={mailOpenSequence.current} messages={messages} chat={Boolean(messageId)} mail={mailId?mail:undefined} initial={mailOpen.current||!messageId||page===pluginPage(mailId??"")?"mail":displayMessageSource}/>}
        {enabledPlugins.filter(item=>item.manifest.page==="external-page"&&(item.manifest.id===linkCollectorId?(showLinkCollector||visitedLinkPage||delivery?.target==="links"):pluginPage(item.manifest.id)===page)).map(({manifest})=>
          <ExternalPluginPage key={manifest.id+":"+manifest.version+":"+(pluginReloads[manifest.id]??0)} manifest={manifest} visible={stage==="panel"&&page===pluginPage(manifest.id)} drop={manifest.id===linksDrop?.manifest.id&&delivery?.target==="links"?delivery:null} consumeDrop={finishDrop} width={panelWidth(pluginPage(manifest.id))} height={panelHeight(pluginPage(manifest.id))}/>)}
        {phonePage && page===phonePage && <PhonePluginFrame picking={phonePicking} initialIds={[]} active={stage==="panel" && !previewPage}/>}
        {pomoId && page===pluginPage(pomoId) && <PomodoroPanel value={pomo}/>}
        {head?.error&&<div className="dropFailure" role="alert"><span>{head.error}（待处理 {queue.length}）</span>
          <button onClick={()=>setQueue(q=>retry(q,head))}>{head.error==="请选择投放目标"?"链接":"重试"}</button>
          {(["links","notes","todo"] as const).map((t,i)=>t!==head.target&&<button key={t} onClick={()=>setQueue(q=>retry(q,head,t))}>改投{["链接","速记","待办"][i]}</button>)}
          <button onClick={()=>finishDrop(head)}>取消</button></div>}
        {textHover!==null&&<div className="textDropTargets" aria-label="选择投放位置">{([
          {id:"todo",label:"待办",icon:pages.find(([id])=>id==="todo")?.[1],enabled:true},
          {id:"notes",label:"速记",icon:<PluginIcon manifest={(notesDrop??plugins.find(p=>p.manifest.page==="quick-notes"))?.manifest??{schemaVersion:1,id:"island.quick-notes",name:"速记",version:"1.0.0",page:"quick-notes"}}/>,enabled:Boolean(notesDrop)},
          {id:"links",label:"链接",icon:<PluginIcon manifest={(linksDrop??plugins.find(p=>p.manifest.id==="afloat-tools.link-collector"))?.manifest??{schemaVersion:1,id:"afloat-tools.link-collector",name:"链接",version:"1.0.0",page:"external-page"}}/>,enabled:Boolean(linksDrop)},
        ]).map(({id,icon,label,enabled})=><div key={id} data-text-destination={id} data-highlight={textHover===id} aria-disabled={!enabled}><span className="textDropIcon" aria-hidden="true">{icon}</span><span>{label}</span>{!enabled&&<small>{plugins.some(p=>id==="notes"?p.manifest.page==="quick-notes":p.manifest.id==="afloat-tools.link-collector")?"请启用兼容插件":"请安装插件"}</small>}</div>)}</div>}
        {error && <p role="alert">{error}</p>}
      </article>
      </div>
    </section>
  </main>;
}
const isSettings = isTauri() ? getCurrentWindow().label === "settings" : new URLSearchParams(location.search).has("settings");
installDiagnostics();
createRoot(document.getElementById("root")!,{onUncaughtError:()=>diagnostic("render"),onCaughtError:()=>diagnostic("render"),onRecoverableError:()=>diagnostic("render")}).render(isSettings ? <SettingsWindow/> : <App/>);


document.addEventListener("pointerdown",()=>{
  delete document.documentElement.dataset.keyboardFocus;
},true);
document.addEventListener("keydown",event=>{
  if(event.key==="Tab" && !event.altKey && !event.ctrlKey && !event.metaKey)
    document.documentElement.dataset.keyboardFocus="true";
},true);


