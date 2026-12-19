export const MAX_LIQUID_RANGE = 240;
export const MAX_LIQUID_STRENGTH = 60;
export const LIQUID_CAPTURE_MARGIN = MAX_LIQUID_STRENGTH + 4;

export function effectiveLiquidRange(range: number, width: number, height: number) {
  return Math.max(0, Math.min(range, MAX_LIQUID_RANGE, width / 2, height / 2));
}
