import type { Frame, Stage } from "./motion.ts";
import { inside } from "./outline.ts";

export type Point = { x: number; y: number };

export function containsReturnBand(point: Point, centerY: number, panelWidth: number, contour: [number, number][]) {
  return Math.abs(point.x - panelWidth / 2) <= 183 / 2
    && Math.abs(point.y - centerY) <= 14
    && inside(contour, point.x, point.y);
}
export function contains(point: Point, box: Frame): boolean {
  const x = Math.abs(point.x), y = Math.abs(point.y - box.y - box.height / 2);
  const halfWidth = box.width / 2, halfHeight = box.height / 2;
  const radius = Math.min(box.radius, halfWidth, halfHeight);
  return x <= halfWidth && y <= halfHeight
    && Math.hypot(Math.max(0, x - halfWidth + radius), Math.max(0, y - halfHeight + radius)) <= radius;
}

const lineHoverSlop = 3;

export function containsLineHover(point: Point, line: Frame): boolean {
  return Math.abs(point.x) <= line.width / 2
    && point.y >= line.y - lineHoverSlop
    && point.y <= line.y + line.height + lineHoverSlop;
}

export type HitBand = {top:number;bottom:number;width:number};
export function interactionBand(stage:Stage, frame:Frame, line:Frame):HitBand {
  if(stage!=="line")return {top:0,bottom:Math.max(0,frame.y),width:frame.width};
  const box=frame.height<=line.height+lineHoverSlop?frame:line;
  return {top:Math.max(0,box.y-lineHoverSlop),bottom:box.y+box.height+lineHoverSlop,width:box.width};
}
export function containsBand(point:Point, band:HitBand) {
  return band.bottom>band.top && point.y>=band.top && point.y<band.bottom && Math.abs(point.x)<band.width/2;
}

export function pointerStage(point: Point, stage: Stage, visible: Frame, line: Frame, destination: Frame,
  armed: boolean, moving: boolean, hit = (box:Frame) => contains(point, box)): Stage {
  if (stage === "line") return armed && visible.height <= line.height + lineHoverSlop && containsLineHover(point, visible) ? "capsule" : stage;
  if (containsBand(point,interactionBand(stage,visible,line))) return stage;
  if (stage === "panel") return hit(visible) || (moving && hit(destination)) ? stage : "line";
  if (hit(visible) || contains(point, destination) || containsLineHover(point, line)) return stage;
  const between = point.y >= line.y + line.height && point.y <= destination.y + destination.height / 2;
  const corridor = Math.max(line.width, destination.width) / 2;
  return between && Math.abs(point.x) <= corridor ? stage : "line";
}

