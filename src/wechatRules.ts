export type MessageOptions={wechat:boolean;qq:boolean};
export type NoticeRecord={id:string;time:number};
export function parseMessageOptions(stored:string|null):MessageOptions {
  try {
    const value=JSON.parse(stored||"{}");
    return {wechat:value.wechat===true,qq:value.qq===true};
  } catch {return {wechat:false,qq:false};}
}
export function noticeRecord(item:NoticeRecord,now:number):NoticeRecord {
  return {id:item.id,time:item.time||now};
}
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
export function attentionState(previous:{flash:number;activation:number;lastRecord:number},signal:WechatSignal,now:number){
  const flash=Math.max(previous.flash,signal.flash??0);
  const activation=Math.max(previous.activation,signal.activated??0);
  const acknowledged=Boolean(signal.foreground||activation>previous.activation);
  const record=!acknowledged && flash>previous.flash && flash>activation &&
    now>=flash && now-flash<=6500 &&
    (previous.lastRecord===0 || flash-previous.lastRecord>=4500);
  return {acknowledged,record,state:{flash,activation,lastRecord:record?flash:previous.lastRecord}};
}
