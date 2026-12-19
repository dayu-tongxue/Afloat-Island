export type Stage = "line" | "capsule" | "panel";
export type Frame = { width: number; height: number; y: number; radius: number; glass: number; capsule: number; roundness?: number };
type Curve = readonly [number, number, number, number];
type Waypoint = { at: number; value: Partial<Frame>; curve?: Curve };
const growth: Curve = [.3,0,.2,1];
const settle: Curve = [.42,0,.58,1];
const easeOut: Curve = [1/3,1,2/3,1];

export function route(from: Stage, to: Stage, start: Frame, end: Frame, squeeze: number, reduced: boolean): Waypoint[] {
  const expanding = from === "capsule" && to === "panel";
  const wide = from === "panel" && to === "capsule" && end.width > squeeze && !reduced;
  const squeezeTime = wide && start.width > squeeze ? 247 : 0;
  const long = from === "line" || to === "panel" || (from === "panel" && to === "line");
  const duration = expanding && !reduced ? 431 : wide ? squeezeTime + 560 : long ? 560 : 380;
  const first = { at:0, value:start, curve:reduced || to === "panel" && !expanding ? easeOut : growth };
  const last = { at:duration, value:end };
  const panelToLine = from === "panel" && to === "line";
  const hold = {at:120,value:{width:start.width},curve:reduced ? easeOut : growth};
  if (reduced && panelToLine) return [first,hold,last];
  if (reduced || to === "panel" && !expanding) return [first,last];
  const peak = (at:number, value:Partial<Frame>):Waypoint => ({at,value,curve:settle});
  if (expanding) return [first, peak(274,{
    width:end.width+(end.width-start.width)*.02, height:end.height+Math.max(0,end.height-start.height)*.02, capsule:0,
  }), last];
  if (from === "panel" && to === "capsule") {
    if (!wide) return [first,{at:duration*.65,value:{height:end.height}},last];
    const neck: Waypoint = squeezeTime
      ? {at:squeezeTime,value:{width:squeeze,height:end.height,capsule:1},curve:growth}
      : {at:duration*.65,value:{height:end.height}};
    return [first,neck,peak(squeezeTime+560*.72,{width:end.width+Math.min(14*squeeze/79,(end.width-squeeze)*.05),height:end.height,capsule:1}),last];
  }
  const diff = Math.abs(end.width-start.width);
  if (panelToLine) return [first,hold,{at:287,value:{height:end.height,capsule:1}},
    peak(354,{width:Math.max(end.height,end.width-diff*.02)}),last];
  return [first,peak(duration*.72,{
    width:to==="capsule"?end.width+Math.min(14,diff*.05):Math.max(end.height,end.width-diff*.02),
    height:to==="capsule"?end.height+Math.min(4,Math.abs(end.height-start.height)*.08):end.height,capsule:1,
  }),last];
}

export function bezier(t:number,[x1,y1,x2,y2]:Curve) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const cubic = (s:number,a:number,b:number) => 3*(1-s)**2*s*a+3*(1-s)*s*s*b+s**3;
  let left=0, right=1;
  for(let i=0;i<16;i++) {
    const mid=(left+right)/2;
    if(cubic(mid,x1,x2)<t) left=mid;
    else right=mid;
  }
  return cubic((left+right)/2,y1,y2);
}

export const growthProgress = (t: number) => bezier(t, growth);

export const CAPSULE_SWITCH_NECK_MS = 247;

export function capsuleRebound(start: Frame, end: Frame, shortWidth: number): Waypoint[] {
  const delta = end.width - start.width;
  const distance = Math.abs(delta);
  const duration = Math.min(280, 160 + distance * 3);
  return [
    { at: 0, value: start, curve: settle },
    { at: duration * .72, value: { width: end.width + Math.sign(delta) * Math.min(14 * shortWidth / 79, distance * .03) }, curve: settle },
    { at: duration, value: end },
  ];
}

export function capsuleSwitch(start: Frame, width: number, shortWidth: number): Waypoint[] {
  const neck = Math.min(shortWidth, start.width, width);
  const open = { ...start, width };
  return [
    { at: 0, value: start, curve: growth },
    { at: CAPSULE_SWITCH_NECK_MS, value: { width: neck }, curve: growth },
    { at: CAPSULE_SWITCH_NECK_MS + 560 * .72, value: { width: width + Math.min(14 * shortWidth / 79, (width - neck) * .05) }, curve: settle },
    { at: CAPSULE_SWITCH_NECK_MS + 560, value: open },
  ];
}

export function atTime(points: Waypoint[], time: number, positionDuration?: number): Frame {
  const start = points[0].value as Frame;
  const end = points[points.length-1].value as Frame;
  if(time<=0) return start;
  if(time>=Math.max(points[points.length-1].at,positionDuration ?? 0)) return end;
  const value = (key:keyof Frame) => {
    let previous=points[0];
    for(const point of points.slice(1)) {
      if(point.value[key]===undefined) continue;
      if(time===point.at) return point.value[key]!;
      if(time<point.at) {
        const t=(time-previous.at)/(point.at-previous.at);
        const progress=previous.curve ? bezier(t,previous.curve) : t;
        return previous.value[key]!+(point.value[key]!-previous.value[key]!)*progress;
      }
      previous=point;
    }
    return end[key]!;
  };
  const vertical = positionDuration ? 1-(1-Math.min(1,time/positionDuration))**3 : null;
  return {...(start.roundness !== undefined && end.roundness !== undefined ? {roundness:value("roundness")} : {}),
    width:value("width"),height:value("height"),radius:value("radius"),glass:value("glass"),capsule:value("capsule"),
    y:vertical===null ? value("y") : start.y+(end.y-start.y)*vertical};
}

export function category(start:Frame,capsule:Frame,end:Frame) {
  const dip={...start,width:(start.width+capsule.width)/2,height:(start.height+capsule.height)/2,capsule:.5};
  const contraction:Waypoint[]=[{at:0,value:start,curve:[.4,0,.6,1]},{at:150,value:dip}];
  const expansion=route("capsule","panel",dip,end,79,false);
  expansion[1].at=380*.72;
  expansion[2].at=380;
  return {contraction,expansion};
}
