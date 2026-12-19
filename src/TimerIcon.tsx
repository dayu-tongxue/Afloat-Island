import {timerPaths} from "./playbackGeometry";

export function TimerIcon({kind,roundness}:{kind:"play"|"pause"|"stop";roundness:number}) {
  const size=kind==="stop"?22:28;
  return <svg width={size} height={size} viewBox="0 0 28 28" fill="currentColor" aria-hidden="true" focusable="false">
    {timerPaths(kind,roundness).map((path,index)=><path key={index} d={path}/>)}
  </svg>;
}
