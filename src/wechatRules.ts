export type WechatRow={id:string;title:string;body:string;unread:number;muted?:boolean;mentioned?:boolean;mentions_me?:boolean;selected?:boolean};
export type WechatSignal={flash?:number;activated?:number;foreground?:boolean};
export function qqNoticeBaseline<T extends {id:string}>(){
  const seen=new Set<string>();
  let started=false;
  return (status:string,items:readonly T[]):T[]=>{
    if(status==="denied" || status==="permission"){seen.clear();started=false;return [];}
    if(!["connected","no-notifications","channel-not-ready"].includes(status))return [];
    const fresh:T[]=[];
    for(const item of items){
      if(started&&!seen.has(item.id))fresh.push(item);
      seen.add(item.id);
    }
    started=true;
    while(seen.size>300){
      const oldest=seen.values().next();
      if(oldest.done)break;
      seen.delete(oldest.value);
    }
    return fresh;
  };
}
export function wechatRules<T extends WechatRow>(before:readonly T[]|null,after:readonly T[],signal:WechatSignal,previousFlash:number,previousActivation:number,pending:number,now:number){
  const flash=signal.flash??0, activation=signal.activated??0;
  const acknowledged=Boolean(signal.foreground||activation>previousActivation);
  if(acknowledged)return {items:[] as T[],pending:0,flash,activation};
  const freshFlash=flash>previousFlash && flash>activation && now-flash<=6500;
  const recentVisit=activation>0&&now-activation<5000;
  const old=new Map(before?.map(row=>[row.id,row]));
  const changed=before===null?[]:after.filter(row=>{
    const prev=old.get(row.id);
    return row.unread>(prev?.unread??0) || Boolean(row.mentions_me&&!prev?.mentions_me)
      || Boolean(row.mentioned&&!prev?.mentioned)
      || Boolean(freshFlash && !recentVisit && row.selected && prev?.selected && row.unread===0 && prev.unread===0 && row.body && row.body!==prev.body);
  });
  const eligible=changed.filter(row=>!row.muted||row.mentions_me);
  const items=eligible.filter(row=>row.body.trim());
  const generic=freshFlash && !(changed.length>0 && eligible.length===0);
  const next=items.length || eligible.some(row=>row.mentions_me) || generic && (!pending || flash-previousFlash>=4500) ? now : pending;
  return {items,pending:next,flash,activation};
}
