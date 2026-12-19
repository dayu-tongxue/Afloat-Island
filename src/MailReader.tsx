import {invoke} from "@tauri-apps/api/core";
import {useEffect,useMemo,useState,type MouseEvent} from "react";

export type MailIdentity={email:string;uid:number;validity:number};
type Attachment={section:string;name:string;size:number};
type Content={body:string;html:boolean;attachments:Attachment[]};
type Line={text:string;href?:string};

function readableHtml(source:string):Line[]{
  const template=document.createElement("template");
  template.innerHTML=source;
  const lines:Line[]=[];
  const ignore=new Set(["SCRIPT","STYLE","TITLE","HEAD","TEMPLATE","NOSCRIPT","IFRAME","OBJECT","EMBED","SVG","MATH","FORM"]);
  const block=new Set(["P","DIV","LI","BR","TR","SECTION","ARTICLE","H1","H2","H3","BLOCKQUOTE","HR"]);
  const newline=()=>{if(lines.length && !lines.at(-1)?.text.endsWith("\n"))lines.push({text:"\n"});};
  const visit=(node:Node,depth:number)=>{
    if(depth>100 || lines.length>=10_000)return;
    if(node.nodeType===Node.TEXT_NODE){lines.push({text:(node.textContent??"").replace(/\s+/g," ")});return;}
    if(!(node instanceof Element)||ignore.has(node.tagName))return;
    if(block.has(node.tagName))newline();
    if(node.tagName==="A"){
      const label=node.textContent?.trim()??"";
      let href:string|undefined;
      try{
        const url=new URL(node.getAttribute("href")??"");
        if(["https:","http:"].includes(url.protocol)&&!url.username&&!url.password)href=url.href;
      }catch{}
      if(label)lines.push({text:label,href});
    }else for(const child of node.childNodes)visit(child,depth+1);
    if(block.has(node.tagName))newline();
    else if(node.tagName==="TD"||node.tagName==="TH")lines.push({text:" "});
  };
  for(const node of template.content.childNodes)visit(node,0);
  return lines;
}

export function MailReader({identity,title,sender,web,onBack,onWeb}:{identity:MailIdentity;title:string;sender:string;web:boolean;onBack:()=>void;onWeb:()=>void}){
  const [content,setContent]=useState<Content>();
  const [error,setError]=useState("");
  const [revision,retry]=useState(0);
  const [saving,setSaving]=useState<string>();
  const [feedback,setFeedback]=useState("");
  const rendered=useMemo(()=>content?.html?readableHtml(content.body):null,[content]);
  useEffect(()=>{
    let live=true;
    setContent(undefined);setError("");
    void invoke<Content>("mail_read",identity).then(value=>{if(live)setContent(value);},
      error=>{if(live)setError(String(error));});
    return ()=>{live=false;};
  },[identity.email,identity.uid,identity.validity,revision]);
  async function save(part:string){
    setSaving(part);setFeedback("");
    try{
      const path=await invoke<string>("mail_save_attachment",{...identity,part});
      setFeedback("已保存到 "+path);
    }catch(error){setFeedback(String(error));}
    finally{setSaving(undefined);}
  }
  function openLink(event:MouseEvent<HTMLAnchorElement>,address:string){
    event.preventDefault();
    void invoke("mail_open_link",{address}).catch(error=>setFeedback(String(error)));
  }
  return <div className="mailReader islandListScrollbar">
    <div className="toolActions"><button type="button" onClick={onBack}>‹ 返回列表</button>
      {web && <button type="button" onClick={onWeb}>打开网页版</button>}</div>
    <h3>{title}</h3><small>{sender} · {identity.email}</small>
    {error?<div role="alert">{error} <button type="button" onClick={()=>retry(n=>n+1)}>重试</button></div>:
      !content?<p role="status">正在读取邮件…</p>:<>
      <div className="mailBody">{rendered?rendered.map(({text,href},index)=>
        href?<a key={index} href={href} onClick={event=>openLink(event,href)}>{text}</a>:text):content.body || "无文字正文"}</div>
      {content.attachments.map(file=><div className="mailAttachment" key={file.section}>
        <span title={file.name}>{file.name} <small>{Math.ceil(file.size/1024)} KB（邮件大小）</small></span>
        <button type="button" disabled={saving!==undefined} onClick={()=>void save(file.section)}>{saving===file.section?"正在保存…":"保存"}</button>
      </div>)}
    </>}
    {feedback && <p role="status">{feedback}</p>}
  </div>;
}

