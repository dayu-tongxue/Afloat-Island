import { playbackPaths, type PlaybackKind } from "./playbackGeometry";
export function PlaybackIcon({kind,roundness=50}:{kind:PlaybackKind;roundness?:number}) {
 const skip=kind==="previous" || kind==="next";
 return <svg className={"musicPlaybackIcon musicPlaybackIcon--"+kind} viewBox={skip?"0 0 24 24":"0 0 28 28"} fill="currentColor" aria-hidden="true" focusable="false">
 <g transform={kind==="previous"?"translate(24 0) scale(-1 1)":undefined}>{playbackPaths(kind,roundness).map((d,index)=><path key={index} d={d}/>)}</g></svg>;
}
