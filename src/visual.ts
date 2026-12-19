import { bezier, growthProgress, type Stage } from "./motion.ts";

export const smooth = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

const fadeEase = [.25, .1, .25, 1] as const;
const blurEaseOut = [0, 0, .58, 1] as const;

export type Visual = { glass: number; panel: number; panelBlur: number; panelOffset: number; panelSideOffset: number; capsule: number; capsuleBlur: number; capsuleLayerBlur?: boolean };

export function resting(stage: Stage): Visual {
  return { glass: +(stage === "panel"), panel: +(stage === "panel"), panelBlur: 0, panelOffset: 0, panelSideOffset: 0,
    capsule: +(stage === "capsule"), capsuleBlur: 0 };
}

export function visualAt(start: Visual, from: Stage, to: Stage, time: number, duration: number,
  neck: number | null, reduced: boolean, translation: boolean, entrance: "down" | "split" | null = null): Visual {
  if (time >= duration) return resting(to);
  const mix = (a: number, b: number, phase: number) => a + (b - a) * smooth(phase);
  const reveal = neck === null ? 0 : growthProgress((time - neck) / (560 * .72));
  const panelReveal = start.panel > 0 ? time / 240 : (time - 120) / 240;
  const slideElapsed = (start.panelOffset !== 0 || start.panelSideOffset !== 0) ? time : time - 120 - 45;
  const slideRemaining = (1 - Math.min(1, Math.max(0, slideElapsed / 135))) ** 2;
  const panelProgress = to === "panel" ? panelReveal : time / 120;
  const lineWake = from === "line" && to === "capsule" && !reduced && start.capsule === 0;
  const fadeTime = lineWake ? time - 140 : time;
  const amount = to === "capsule" && neck !== null
    ? mix(start.capsule, 0, time / Math.max(1, neck)) * (1 - reveal) + reveal
    : lineWake ? bezier(fadeTime / 120, fadeEase)
    : mix(start.capsule, +(to === "capsule"), fadeTime / 120);
  let capsuleBlur = mix(start.capsuleBlur, 0, time / 120);
  if (lineWake) {
    capsuleBlur = time <= 202
      ? start.capsuleBlur + (4 - start.capsuleBlur) * bezier((time - 125) / 77, blurEaseOut)
      : 4 * (1 - bezier((time - 202) / 143, blurEaseOut));
  } else if (neck !== null && to === "capsule") {
    capsuleBlur = (neck === 0 && start.capsule > 0 ? start.capsuleBlur : 4) * (1 - reveal);
  }
  const offset = (current: number, initial: number) => reduced ? 0 : (to === "panel"
    ? (current || (from === "capsule" && start.panel === 0 && !start.panelOffset && !start.panelSideOffset ? initial : 0)) * slideRemaining
    : current * (1 - smooth(panelProgress))) || 0;
  return {
    glass: reduced ? +(to === "panel") : mix(start.glass, +(to === "panel"), time / duration),
    panel: mix(start.panel, +(to === "panel"), panelProgress),
    panelBlur: translation || reduced ? 0 : to === "panel"
      ? mix(start.panel ? start.panelBlur : 3, 0, panelReveal)
      : mix(start.panelBlur, from === "panel" ? 3 : 0, panelProgress),
    panelOffset: offset(start.panelOffset, entrance === "down" ? -12 : 0),
    panelSideOffset: offset(start.panelSideOffset, entrance === "split" ? 12 : 0),
    capsule: Math.min(1, amount),
    capsuleBlur: reduced ? 0 : capsuleBlur,
    capsuleLayerBlur: !reduced && (lineWake || (neck === null && start.capsuleLayerBlur && capsuleBlur > 0)),
  };
}



