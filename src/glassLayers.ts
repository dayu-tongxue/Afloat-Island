import type { Settings } from "./settings";

export const glassLayerGroups = [
  { label: "底色与背景", layers: [
    ["base", "阶段黑底"],
    ["gradient", "玻璃渐变"],
    ["backdrop", "背景截图／液态折射"],
    ["tint", "染色"],
  ] },
  { label: "亮边", layers: [
    ["rim", "下半圈白色亮边"],
    ["rim-bottom", "底边中央加厚"],
  ] },
  { label: "光晕与投影", layers: [
    ["spot", "局部边缘光斑"],
    ["inner", "框内底部光晕"],
    ["outer", "框外底部光晕"],
    ["shadow", "外投影"],
  ] },
  { label: "波纹", layers: [
    ["wave", "框内白色波纹"],
    ["reflection", "框外倒影"],
  ] },
] as const;

export type GlassLayer = (typeof glassLayerGroups)[number]["layers"][number][0];
export const glassLayers = glassLayerGroups.flatMap(group => group.layers.map(([id]) => id));

export function hiddenGlassLayers(value: unknown): GlassLayer[] {
  return Array.isArray(value) ? glassLayers.filter(id => value.includes(id)) : [];
}

export function glassLayerAvailability(settings: Settings): Record<GlassLayer, boolean> {
  const glass = settings.classicMode !== 1;
  const liquid = settings.classicMode === 2;
  const finish = liquid && Boolean(settings.liquidFinishEnabled);
  const highlight = glass && (!finish || settings.liquidHighlightStrength > 0);
  return {
    base: !glass,
    gradient: glass,
    backdrop: glass && (!liquid || settings.liquidRefractionStrength > 0 && settings.liquidBendRange > 0 ||
      settings.liquidBackgroundBlur > 0),
    tint: finish && settings.liquidTintStrength > 0,
    rim: highlight && settings.glassHighlightOpacity > 0,
    "rim-bottom": highlight && settings.glassHighlightOpacity > 0,
    spot: highlight && settings.glassSpotSize > 0,
    inner: highlight && settings.glassLowerSpotSize > 0,
    outer: highlight && settings.glassOuterSpotSize > 0,
    shadow: glass && settings.shadowOpacity > 0,
    wave: glass && settings.audioGlowOpacity > 0 && settings.audioGlowHeight > 0,
    reflection: glass && settings.audioGlowOpacity > 0 && settings.audioGlowOuterHeight > 0,
  };
}
