export const PANEL_WIDTH = 560;
export const PANEL_HEIGHTS = [113, 210, 308, 405, 502] as const;

export function panelHeightForTier(tier: number): number {
  return PANEL_HEIGHTS[tier - 1] ?? PANEL_HEIGHTS[2];
}

export function planPanelHeight(minimum: number, required: number | null): number {
  if (required === null) return minimum;
  return PANEL_HEIGHTS.find(height => height >= minimum && height >= required) ?? PANEL_HEIGHTS[4];
}

export function fitPanelHeight(base: number, scale: number, viewport: number, top: number, effects: number): number {
  return Math.min(base, Math.max(1, viewport - top - effects) / scale);
}

export const PLUGIN_PANEL_WIDTHS = [480, PANEL_WIDTH, 640] as const;
export function pluginPanelWidth(tier:number|undefined, viewport:number, scale:number):number {
  const desired=PLUGIN_PANEL_WIDTHS[(tier??2)-1]??PANEL_WIDTH;
  return Math.min(desired, Math.max(1, (viewport-16)/scale));
}
