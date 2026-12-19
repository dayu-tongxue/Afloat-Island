import { hiddenGlassLayers, type GlassLayer } from "./glassLayers.ts";
import { MAX_LIQUID_RANGE, MAX_LIQUID_STRENGTH } from "./liquidRange.ts";

export const SETTINGS_KEY = "island-rebuild-visual";
export const SETTINGS_EVENT = "island-visual-settings";
export const shadowDefaults = {shadowBlur:26,shadowOpacity:22.5,shadowDistance:12,shadowDirection:0};
const defaults = {
  ...shadowDefaults,
  navigationMask:127, contentEntrance:1, categoryEntranceOffset:-200, agentSort:0, musicControlRoundness:169, timerControlRoundness:169,
  shelfRoundness:22, clipboardRoundness:22, shelfHeightTier:3, clipboardHeightTier:4,
  codexEnabled:1, codexShowTitle:1, codexStarted:1, codexWaiting:1, codexSound:0,
  claudeEnabled:0, workbuddyEnabled:0, workbuddyRemaining:-1, workbuddyTotal:-1, workbuddyUpdatedAt:0,
  codexReminders:1, agentRoundness:22, agentHeightTier:3,
  gameQuiet:0, classicMode:2, liquidBendRange:45, liquidRefractionStrength:60, liquidEdgeDispersion:2, liquidBackgroundBlur:0,
  liquidFinishEnabled:1, liquidTintStrength:12, liquidHighlightStrength:200,
  todoRoundness:26, musicRoundness:26, timerRoundness:29, translationRoundness:23,
  todoHeightTier:3, musicHeightTier:3, timerHeightTier:2, translationHeightTier:4,
  lineWidth:72, lineHeight:5, collapsedWidth:183, collapsedHeight:37, overallOffsetY:3, capsuleOffsetY:12, collapsedAutoWidth:0,
  collapsedScale:1, expandedScale:1, panelRoundness:22, islandSideBulge:1.4, verticalBulge:0, glassLiquidStart:35, glassLiquidRange:39, glassGradientCurve:11,
  glassHighlightOpacity:60, glassSpotSize:200, glassLowerSpotSize:200, glassOuterSpotSize:0,
  audioGlowHeight:69, audioGlowOuterHeight:69, audioGlowBrightness:200, audioGlowOpacity:100, audioGlowBlur:60, audioGlowCoreDensity:190,
};
const defaultTintColor = "#ffffff";
export const releaseNavigationOrder = ["todo","music","timer","translation","agent","shelf","clipboard","plugin:island.pomodoro","messages","plugin:island.phone-transfer"];
export const releaseSettingsTheme = "light";
export type Settings = typeof defaults & { navigationIconStyle: "classic" | "mac"; liquidTintColor: string; navigationOrder: string[]; hiddenPluginNavigation: string[]; customPanelRoundness: Page[]; hiddenGlass: GlassLayer[] };
export const fields: Record<keyof typeof defaults, [string, number, number, number]> = {
  categoryEntranceOffset:["白色分类胶囊开始时机（ms）",-600,600,10],
  contentEntrance:["内容入场动画",0,2,1],
  navigationMask:["导航模块",1,127,1], agentSort:["会话排序",0,1,1],
  timerControlRoundness:["计时按钮圆角",0,100,1],
  musicControlRoundness:["播放控件圆角",0,100,1],
  todoRoundness:["待办",0,50,1], musicRoundness:["音乐",0,50,1],
  timerRoundness:["计时",0,50,1], translationRoundness:["翻译",0,50,1],
  shelfRoundness:["文件中转",0,50,1], clipboardRoundness:["剪贴板历史",0,50,1],
  shelfHeightTier:["文件中转",1,5,1], clipboardHeightTier:["剪贴板历史",1,5,1],
  codexEnabled:["启用 AI 会话",0,1,1], codexShowTitle:["运行时显示 AI 思考中",0,1,1],
  workbuddyEnabled:["启用 WorkBuddy",0,1,1], workbuddyRemaining:["剩余积分",-1,1e12,0.01],
  workbuddyTotal:["总积分",-1,1e12,0.01], workbuddyUpdatedAt:["积分更新时间",0,1e14,1],
  claudeEnabled:["启用 Claude Code",0,1,1],
  codexStarted:["任务开始时提醒",0,1,1], codexWaiting:["等待确认",0,1,1], codexSound:["提示音",0,1,1],
  codexReminders:["完成提醒",0,1,1], agentRoundness:["AI 会话",0,50,1], agentHeightTier:["AI 会话",1,5,1],
  gameQuiet:["游戏模式",0,1,1], classicMode:["小岛材质",0,2,1],
  liquidBendRange:["弯曲范围",0,MAX_LIQUID_RANGE,1],
  liquidRefractionStrength:["折射强度",0,MAX_LIQUID_STRENGTH,1],
  liquidEdgeDispersion:["边缘色散",0,50,1],
  liquidBackgroundBlur:["背景模糊",0,24,1],
  liquidFinishEnabled:["染色和高光",0,1,1], liquidTintStrength:["染色强度（%）",0,100,1], liquidHighlightStrength:["高光强度（%）",0,200,1],
  todoHeightTier:["待办",1,5,1], musicHeightTier:["音乐",1,5,1],
  timerHeightTier:["计时",1,5,1], translationHeightTier:["翻译",1,5,1],
  lineWidth:["细线长度",24,200,1], lineHeight:["细线厚度",2,18,1],
  collapsedWidth:["胶囊长度",1,480,1], collapsedHeight:["胶囊高度",32,60,1],
  collapsedAutoWidth:["自动宽度",0,1,1],
  overallOffsetY:["整体下移",0,80,1], capsuleOffsetY:["胶囊与面板额外下移",0,80,1], collapsedScale:["胶囊缩放",.75,1.4,.01],
  expandedScale:["面板缩放",.85,1.2,.01], panelRoundness:["面板圆角比例",10,35,1],
  islandSideBulge:["横向弧度",0,16,.1], verticalBulge:["纵向弧度",0,16,.1],
  shadowBlur:["模糊度（px）",0,40,1],
  shadowOpacity:["不透明度（%）",0,100,.1],
  shadowDistance:["偏移距离（px）",0,40,1],
  shadowDirection:["方向（°）",0,359,1],
  glassGradientCurve:["弧度（%）",0,30,1],
  glassLiquidStart:["玻璃渐变起点",0,95,1], glassLiquidRange:["玻璃渐变范围",0,100,1],
  glassHighlightOpacity:["亮边强度",0,100,1], glassSpotSize:["边缘光斑",0,240,1],
  glassLowerSpotSize:["内光晕",0,240,1], glassOuterSpotSize:["外光晕",0,240,1],
  audioGlowHeight:["框内波峰",0,180,1], audioGlowOuterHeight:["框外波峰",0,160,1],
  audioGlowBrightness:["波峰亮度",0,200,1], audioGlowOpacity:["波峰不透明度",0,200,1],
  audioGlowBlur:["波峰羽化",0,1000,1], audioGlowCoreDensity:["波峰中心强度",0,200,1],
};
export function sanitize(value: unknown): Settings {
  const result: Settings = { ...defaults, navigationIconStyle:"mac", liquidTintColor: defaultTintColor, navigationOrder: [...releaseNavigationOrder], hiddenPluginNavigation: [], customPanelRoundness: [], hiddenGlass: [] };
  if (!value || typeof value !== "object") return result;
  if ((value as Partial<Settings>).navigationIconStyle==="classic") result.navigationIconStyle="classic";
  const order = (value as Partial<Settings>).navigationOrder;
  if (Array.isArray(order)) result.navigationOrder = [...new Set(order.filter(id => typeof id === "string" && /^(?:[a-z]+|plugin:[a-z][a-z0-9.-]{1,63})$/.test(id)))].slice(0,71);
  const hidden = (value as Partial<Settings>).hiddenPluginNavigation;
  if (Array.isArray(hidden)) result.hiddenPluginNavigation = [...new Set(hidden.filter(id => typeof id === "string" && /^(?:messages|plugin:[a-z][a-z0-9.-]{1,63})$/.test(id)))].slice(0,64);
  result.hiddenGlass = hiddenGlassLayers((value as Partial<Settings>).hiddenGlass);
  const custom = (value as Partial<Settings>).customPanelRoundness;
  const color = (value as Partial<Settings>).liquidTintColor;
  if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) result.liquidTintColor = color.toLowerCase();
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const number = (value as Partial<Settings>)[key];
    const [, min, max] = fields[key];
    if (key==="collapsedAutoWidth" && typeof number==="boolean") result[key]=Number(number);
    else if (typeof number === "number" && Number.isFinite(number)) {
      if(key==="musicControlRoundness" || key==="timerControlRoundness"){
        result[key]=Math.max(0,number);
        continue;
      }
      const bounded = Math.min(max, Math.max(min, number));
      if (key === "categoryEntranceOffset") {
        result[key] = Math.round(bounded / 10) * 10 || 0;
        continue;
      }
      result[key] = (key === "glassGradientCurve" || key === "navigationMask" || key === "agentSort" || key.startsWith("codex") || key.endsWith("HeightTier") || key === "gameQuiet" || key === "classicMode" || key === "liquidBendRange" || key === "liquidRefractionStrength" || key === "liquidEdgeDispersion" || key === "liquidBackgroundBlur" || key === "liquidFinishEnabled" || key === "liquidTintStrength" || key === "liquidHighlightStrength") ? Math.round(bounded) : bounded;
    }
  }
  if (!visiblePages(result).length) result.navigationMask=127;
  if (!Number.isFinite((value as Partial<Settings>).codexWaiting)) result.codexWaiting=result.codexReminders;
  const sharedRoundness = (value as Partial<Settings>).panelRoundness;
  const hasShared = typeof sharedRoundness === "number" && Number.isFinite(sharedRoundness);
  for (const [page] of pages) {
    const key = roundnessKey(page);
    const entry = (value as Partial<Settings>)[key];
    if (hasShared && (typeof entry !== "number" || !Number.isFinite(entry))) result[key] = result.panelRoundness;
    if (Array.isArray(custom) ? custom.includes(page) : result[key] !== defaults[key] &&
        (typeof entry === "number" && Number.isFinite(entry) || hasShared && result.panelRoundness !== defaults.panelRoundness)) {
      result.customPanelRoundness.push(page);
    }
  }
  return result;
}
export function load() {
  try { return sanitize(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null")); }
  catch { return sanitize(null); }
}
export const pages = [["todo","☷","待办"],["music","♫","音乐"],["timer","◷","计时"],["translation","文","翻译"],["agent","◎","AI 会话"],["shelf","⇥","文件中转"],["clipboard","▤","剪贴板历史"]] as const;
export type Page = typeof pages[number][0];
export const roundnessKey = (page: Page) => `${page}Roundness` as const;
export type PreviewTarget = Page | "current" | "animation";
export const heightKey = (page: Page) => `${page}HeightTier` as const;

export const visiblePages = (settings: Settings) => pages.filter(([page],i) => (settings.navigationMask & (1 << i)) && (page !== "agent" || settings.codexEnabled || settings.claudeEnabled || settings.workbuddyEnabled))
  .sort(([a],[b]) => {
    const index = (id: Page) => { const position=settings.navigationOrder.indexOf(id); return position<0?Infinity:position; };
    return index(a)-index(b) || 0;
  });

export function tierRoundness(tier:number,legacy:number){
  return tier===2?30:tier===3?26:tier===4?22:legacy;
}
export function panelHeightTier(settings:Settings,page:Page,shelfCount=0){
  return page==="shelf" && shelfCount>=5?4:settings[heightKey(page)];
}
export function pageRoundness(settings:Settings,page:Page,shelfCount=0){
  const key=roundnessKey(page);
  return settings.customPanelRoundness.includes(page)?settings[key]:
    tierRoundness(panelHeightTier(settings,page,shelfCount),defaults[key]);
}
