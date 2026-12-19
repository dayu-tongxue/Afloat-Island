export const SHELF_TILE_LIMIT=4;
export function splitShelfName(name:string,isDir:boolean) {
  const dot=name.lastIndexOf(".");
  return !isDir && dot>0 && name.length-dot>1 && name.length-dot<=6
    ? {stem:name.slice(0,dot),extension:name.slice(dot)} : {stem:name,extension:""};
}
export function fitShelfName(stem:string,extension:string,width:number,measure:(text:string)=>number) {
  if(measure(stem+extension)<=width)return stem;
  const chars=Array.from(stem);
  const shortened=(kept:number)=>{
    const head=Math.ceil(kept*.6),tail=kept-head;
    return chars.slice(0,head).join("")+"…"+(tail?chars.slice(-tail).join(""):"");
  };
  let low=0,high=chars.length-1;
  while(low<high){const mid=Math.ceil((low+high)/2);if(measure(shortened(mid)+extension)<=width)low=mid;else high=mid-1;}
  return shortened(low);
}
export function shelfSize(bytes:number|null|undefined) {
  if(bytes==null || !Number.isFinite(bytes) || bytes<0)return "—";
  let unit=0,value=bytes;const units=["B","KB","MB","GB","TB"];
  while(value>=1024 && unit<units.length-1){value/=1024;unit++;}
  return `${value.toFixed(unit && value<10?1:0)} ${units[unit]}`;
}
export function shelfWindow(count:number,top:number,height:number) {
  const total=Math.ceil(count/2),first=Math.min(Math.max(0,total-1),Math.max(0,Math.floor(top/54)-3));
  const end=Math.max(first,Math.min(total,Math.ceil((top+height)/54)+3));
  return {first,end,total};
}
