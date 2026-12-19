import {useEffect,useState} from "react";
import {messageLabels,readOptions,statuses,type MessageSource} from "./Messages";
import {usePluginHealth} from "./pluginHealth";
import {useMail} from "./Mail";

function SourceHealth({id,source,enabled}:{id:string;source:MessageSource;enabled:boolean}){
  const status=usePluginHealth(id+":"+source,10000);
  if(enabled&&status==="connected")return null;
  const hint=source==="wechat"&&status==="unavailable"?"无法读取会话列表，请检查微信是否打开且客户端版本兼容。":statuses[status];
  return <p>{messageLabels[source]}：{!enabled?"未开启，可在更多设置中开启。":hint||"未检测"}</p>;
}
export function MessageHealth({id}:{id:string}){
  const [options,setOptions]=useState(readOptions);
  useEffect(()=>{
    const refresh=()=>setOptions(readOptions());
    window.addEventListener("island-message-options",refresh);
    window.addEventListener("storage",refresh);
    return ()=>{window.removeEventListener("island-message-options",refresh);window.removeEventListener("storage",refresh);};
  },[]);
  return <div className="pluginHealth" role="status">
    <SourceHealth id={id} source="wechat" enabled={options.wechat}/>
    <SourceHealth id={id} source="qq" enabled={options.qq}/>
  </div>;
}
export function MailHealth({open}:{open:()=>void}){
  const mail=useMail(true);
  const issues=mail.error?[mail.error]:!mail.ready?["未检测"]:!mail.accounts.length?["请添加邮箱账号"]:mail.accounts.flatMap(({account,inbox})=>
    account.paused||inbox.status==="已连接"?[]:[account.email+"："+(inbox.status.includes("授权码不可用")?"请重新输入授权码（移除后重新添加账号）。":inbox.status||"未检测")]);
  return issues.length>0&&<div className="pluginHealth" role="status">
    {issues.map((issue,i)=><p key={i}>{issue}</p>)}
    <button type="button" onClick={open}>打开邮箱设置</button>
  </div>;
}
export function PhoneHealth(){
  const problem=usePluginHealth("phone-network",300000);
  return problem&&<p className="pluginHealth" role="status">{problem} 请检查 Wi-Fi 或 VPN，再尝试收发。</p>;
}
