import {continuousCorner} from "./outline.ts";
export type PlaybackKind = "previous" | "play" | "pause" | "next";
type Point = [number,number];
const mix=(a:Point,b:Point,t:number):Point=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const point=(p:Point)=>p.map(v=>Number(v.toFixed(5))).join(" ");

// Paired cubics share first/second derivatives; straight joins have zero curvature.
function rounded(vertices:Point[],cut:number, continuous=false) {
  const corners=vertices.map((b,i)=>{
    const before=vertices[(i+vertices.length-1)%vertices.length],after=vertices[(i+1)%vertices.length];
    const size=Math.min(cut,distance(b,before)*.5,distance(b,after)*.5);
    return {b,a:mix(b,before,size/distance(b,before)),c:mix(b,after,size/distance(b,after))};
  });
  return corners.map(({a,b,c},i)=>{
    if(continuous){
      const samples=Array.from({length:24},(_,index)=>{
        const [x,y]=continuousCorner((index+1)/24);
        return point([a[0]+x*(b[0]-a[0])+y*(c[0]-b[0]),a[1]+x*(b[1]-a[1])+y*(c[1]-b[1])]);
      });
      return `${i?"L":"M"}${point(a)} L${samples.join(" ")}`;
    }
    const p=mix(a,b,.7),q=mix(c,b,.7),middle=mix(p,q,.5);
    return `${i?"L":"M"}${point(a)} C${point(mix(a,b,.4))} ${point(p)} ${point(middle)} C${point(q)} ${point(mix(c,b,.4))} ${point(c)}`;
  }).join(" ")+" Z";
}
const rect=(x:number,y:number,w:number,h:number,cut:number,continuous=false)=>rounded([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],cut,continuous);
export function playbackPaths(kind:PlaybackKind,value:number):string[] {
  const scale=(Number.isFinite(value)?Math.max(0,value):50)/50;
  if(kind==="play")return [rounded([[4,1],[28,14],[4,27]],3.3*scale)];
  if(kind==="pause")return [rect(6.5,4,5,20,1.6*scale),rect(16.5,4,5,20,1.6*scale)];
  return [rounded([[3,3],[19,12],[3,21]],2.6*scale),rect(20,5,2.7,14,1.1*scale)];
}

export function timerPaths(kind:"play"|"pause"|"stop",value:number):string[] {
  const scale=Math.max(0,value)/50;
  if(kind==="play")return [rounded([[4,1],[28,14],[4,27]],3.3*scale,true)];
  if(kind==="pause")return [rect(6.5,4,5,20,1.6*scale,true),rect(16.5,4,5,20,1.6*scale,true)];
  const cross:Point[]=[[-11,-2],[-2,-2],[-2,-11],[2,-11],[2,-2],[11,-2],[11,2],[2,2],[2,11],[-2,11],[-2,2],[-11,2]];
  return [rounded(cross.map(([x,y])=>[14+(x-y)*.7071,14+(x+y)*.7071]),1.25*scale,true)];
}
