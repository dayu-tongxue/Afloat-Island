import type { CSSProperties } from "react";
import type { Settings } from "./settings";

export function glassMaterial(settings: Settings): CSSProperties {
  const {glassLiquidStart:start,glassLiquidRange:range,glassGradientCurve:curve}=settings;
  const end=Math.min(100,start+range);
  const ry=100+start+curve;
  // At the first stop the ellipse meets the sides at start and center at start + curve.
  const rx=curve>0?50/Math.sqrt(1-((100+start)/ry)**2):0;
  const fade=100+(end-start)*100/ry;
  const flat="linear-gradient(#000 "+start+"%,rgb(5 10 19 / 35%) "+end+"%)";
  const curved=curve>0?"radial-gradient(ellipse "+rx+"% "+ry+"% at 50% -100%,#000 100%,rgb(5 10 19 / 35%) "+fade+"%)":flat;
  return {
    "--glass-flat-gradient":flat,
    "--glass-curved-gradient":curved,
    "--start": settings.glassLiquidStart + "%",
    "--end": Math.min(100, settings.glassLiquidStart + settings.glassLiquidRange) + "%",
    "--edge": settings.glassHighlightOpacity / 100,
    "--spot": settings.glassSpotSize + "px",
    "--inner": settings.glassLowerSpotSize + "px",
    "--outer": settings.glassOuterSpotSize + "px",
  } as CSSProperties;
}

export function GlassRim({ outlineId, reinforceBottom = false, highlightGain = 1 }: { outlineId: string; reinforceBottom?: boolean; highlightGain?: number }) {
  const filterId = outlineId + "-rim";
  const extraId = filterId + "-bottom";
  return <svg className={reinforceBottom ? "glassEdge reinforcedRim" : "glassEdge"} aria-hidden="true">
    <defs>
      <filter id={filterId} filterUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="4"/>
        <feOffset dy="-2" result="softInterior"/>
        <feComposite in="SourceAlpha" in2="softInterior" operator="out" result="insetRim"/>
        <feFlood floodColor="white"/>
        <feComposite in2="insetRim" operator="in"/>
        {highlightGain !== 1 && <feComponentTransfer><feFuncA type="linear" slope={highlightGain}/></feComponentTransfer>}
      </filter>
      {reinforceBottom && <filter id={extraId} filterUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="4" result="blurred"/>
        <feOffset in="blurred" dy="-2" result="originalInterior"/>
        <feOffset in="blurred" dy="-4" result="deeperInterior"/>
        <feComposite in="originalInterior" in2="deeperInterior" operator="arithmetic" k2="1" k3="-1" result="extra"/>
        <feComposite in="extra" in2="SourceAlpha" operator="in" result="inset"/>
        <feFlood floodColor="white"/>
        <feComposite in2="inset" operator="in"/>
        {highlightGain !== 1 && <feComponentTransfer><feFuncA type="linear" slope={highlightGain}/></feComponentTransfer>}
      </filter>}
    </defs>
    <use className="rimMain" href={"#" + outlineId} filter={`url(#${filterId})`}/>
    {reinforceBottom && <svg className="rimBottomCenter" width="100%" height="100%">
      <use href={"#" + outlineId} filter={`url(#${extraId})`}/>
    </svg>}
  </svg>;
}
