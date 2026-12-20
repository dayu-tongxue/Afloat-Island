import appIcon from "../src-tauri/icons/logo.png?url";
import license from "../LICENSE?raw";
import notices from "../THIRD_PARTY_NOTICES.md?raw";
import projectLinks from "./project-links.json";
import {useEffect,useRef,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
type Entry={time:number;version:string;window:string;module:string;summary:string;count:number};
type Status={enabled:boolean;bytes:number;errors:Entry[]};
const changes=[
  ["6.1.27","关于与维护直接展示交流群和赞赏二维码。"],
  ["6.1.26","支持作者页面可在线刷新赞赏二维码。"],
  ["6.1.25","AI 会话入口在客户端全部未启用时也可打开。"],
  ["6.1.24","修复导航排序手柄拖动，支持边缘滚动及取消操作。"],
  ["6.1.23","高级光效和液态玻璃参数随外观设置一同解锁。"],
  ["6.1.22","安装前可选择开机自启动，运行冲突时询问关闭并继续。"],
  ["6.1.21","设置内直接展示可远程更新的微信交流群二维码。"],
  ["6.1.20","增加在线用户交流群入口，群二维码由项目仓库统一维护。"],
  ["6.1.19","完善项目主页、问题反馈和新版下载入口。"],
  ["6.1.18","统一导航和设置中的圆润实心分类图标。"],
  ["6.1.17","第三阶段记忆本次运行最后访问的分类，重启后打开第一个可用分类。"],
  ["6.1.16","修复 AI 思考期间音乐播放未唤起胶囊的问题。"],
  ["6.1.15","增加 QQ 音乐进程音频检测和音乐连接诊断。"],
  ["6.1.13","改善网易云与 QQ 音乐播放控制、状态同步和封面读取。"],
  ["6.1.11","微信和 QQ 仅显示消息提醒与时间，移除正文读取和预览设置。"],
  ["6.1.10","安装器一键升级，自动处理旧版并保留数据。"],
  ["6.1.9","完整安装器自动升级随附插件，保留启停状态与已有数据。"],
  ["6.1.8","重写文件图标提取，完善通知、AI 缓存、互传和翻译隐私。"],
  ["6.1.7","微信改用 Windows 通知及窗口提醒，完善邮箱校验与隐私说明。"],
  ["6.1.6","补齐 WebView2、NSIS 和 MPL 来源说明，统一自绘来源图标。"],
  ["6.1.5","补齐依赖许可，更新玻璃及微信来源声明和图标来源记录。"],
  ["6.1.4","完善第三方版权、许可证和源码来源记录。"],
  ["5.0.33","保护损坏的待办原始记录，隔离数据模块启动故障，邮箱凭据清理支持恢复。"],
  ["5.0.32","修复 QQ 通道恢复漏报、微信连续消息摘要，以及已读邮件误报。"],
  ["5.0.31","微信基础提醒与摘要分开，QQ 接入通知变更和通道诊断，邮箱支持正文与附件。"],
  ["5.0.30","WorkBuddy 隔离会话读取故障，完善提醒去重与跳转反馈。"],
  ["5.0.29","接入 WorkBuddy 本地会话、运行提醒、会话跳转和手动积分环。"],
  ["5.0.28","Claude 钩子配置或事件目录异常时，仍可读取近期会话，并在设置里显示故障原因。"],
  ["5.0.27","点击额度环只筛选下方会话，再点一次恢复全部。"],
  ["5.0.26","新增 Claude Code 会话、实时提醒和额度。点击额度环可切换会话来源。"],
  ["5.0.4","修复完整安装包的插件预装，支持补装和重试。"],
  ["5.0.3","更名为 Afloat Island，新增微信群入口，默认显示最近三条更新。"],
  ["5.0.2","插件卡片可选择文件重新加载，保留设置和启停状态。"],
  ["5.0.1","手机互传成功收件后可重试登记，避免文件中转漏收件。"],
  ["4.0.30","AI 提醒从事件实际发生时开始计时，修复恢复读取后漏弹。"],
  ["4.0.29","统一 AI 会话实时状态与排序，过滤恢复连接后已过期的提醒。"],
  ["4.0.28","修复旧 Codex 会话或中断动画导致胶囊残留「AI 思考中」。"],
  ["4.0.27","手机互传优先使用 Wi-Fi，新增网页自检、配对倒计时和备用连接地址。"],
  ["4.0.26","游戏模式下可点击细线和胶囊逐级展开，悬停和自动弹出保持静默。"],
  ["4.0.25","安装结束时可选择登录 Windows 后自动启动。"],
  ["4.0.24","连续点击「关于与维护」10 次可临时显示外观设置，设置窗口屏蔽默认右键菜单。"],
  ["4.0.23","设置窗口采用黑白灰，更新日志默认展示最近三个版本。"],
  ["4.0.19","新增可安装番茄钟、专注与休息胶囊。"],
  ["4.0.18","重排 AI 会话页，改善玻璃背景下的阅读对比。"],
  ["4.0.17","胶囊展开时，内容在完全显现前停止下滑。"],
  ["4.0.16","展开时内容先快后慢，接近原位时平滑停止。"],
  ["4.0.15","从胶囊展开时，导航和页面内容一起向下滑入。"],
  ["4.0.14","完整面板的黑色投影支持调节与恢复默认。"],
  ["4.0.13","第三阶段液态玻璃支持可调弧形渐变。"],
  ["4.0.12","按浅色参考重绘珍珠灰玻璃胶囊图标。"],
  ["4.0.11","桌面和托盘图标采用不透明银灰玻璃胶囊。"],
  ["4.0.10","采用通透玻璃岛标识。"],
  ["4.0.9","隐藏鼠标焦点外框，键盘焦点改用浅灰。"],
  ["4.0.8","统一设置中文本框和数值框的深色样式。"],
  ["4.0.7","修复设置里快捷键输入框的白底。"],
  ["4.0.6","统一批量待办、编辑、专注、翻译、速记与次级设置排版。"],
  ["4.0.5","重排添加待办表单的日期与提交操作。"],
  ["4.0.4","统一内置页面、设置与胶囊的文字排版。"],
  ["4.0.3","仅放大计划页的暂无计划文字。"],
  ["4.0.1","放大待办记录页的任务名和空状态文字。"],
  ["3.0.30","统一待办三页高度与空状态对齐。"],
  ["3.0.29","重排计划、记录与日记。"],
  ["3.0.28","移除提醒跳转后的定位蓝框，保留滚动定位。"],
  ["3.0.27","统一 AI 会话页的字号、分隔线和透明列表排版。"],
  ["3.0.26","移除剪贴板历史列表的深色底板。"],
  ["3.0.25","重排剪贴板历史，加入图标操作和条目重命名。"],
  ["3.0.24","优先显示本机 Codex 应用图标。"],
  ["3.0.23","AI 运行时显示请求摘要和当前工具。"],
  ["3.0.22","新增导航模块开关、位置恢复、AI 排序和全局快捷键。"],
  ["3.0.21","移除 AI 会话列表的状态灯。"],
  ["3.0.20","AI 会话显示 Codex 来源图标，设置提供四种来源图标预览。"],
  ["3.0.19","AI 会话采用单行布局，左侧独立显示 Codex 用量。"],
  ["3.0.18","恢复原生滚动条样式并扩大日记编辑框。"],
  ["3.0.17","待办设置与 Markdown 导出移入通用设置，统一滚动条。"],
  ["3.0.16","待办新增已完成记录和按日期编辑的日记。"],
  ["3.0.15","点击添加框外或移出面板时自动保存单条待办。"],
  ["3.0.14","待办默认显示计划，点击右上角加号添加待办。"],
  ["3.0.13","音乐胶囊右侧显示波纹，点击歌名或波纹可展开音乐页。"],
  ["3.0.12","音乐开始或恢复播放时短暂显示歌曲胶囊。"],
  ["3.0.11","计时按钮采用连续曲率圆角，音乐和计时圆角支持输入。"],
  ["3.0.10","设置新增版本信息、更新日志和本机问题排查。"],
  ["3.0.9","停止计时后显示 00:00，保留计时记录。"],
  ["3.0.8","开始或继续计时后，胶囊短暂显示计时。"],
  ["3.0.7","计时页改为无标题横向布局。"],
  ["3.0.6","文件中转支持四格、双列、系统图标和文件大小。"],
];
type ProjectQrKind="community"|"support";
const qrContent={
  community:{title:"用户交流群",description:"扫码加入微信交流群，二维码由项目仓库更新。",alt:"微信用户交流群二维码",failed:"二维码暂未发布或网络连接失败，请刷新或打开交流群页面。",page:"打开交流群页面",url:projectLinks.communityQr},
  support:{title:"支持作者",description:"如果 Afloat Island 对你有帮助，欢迎请开发者喝杯咖啡。赞赏完全自愿，不影响下载、使用或获取源码。",alt:"支持 Afloat Island 开发的赞赏二维码",failed:"赞赏码准备中，或网络连接失败。请稍后刷新。",page:"打开支持作者页面",url:projectLinks.supportQr},
};
type QrRequest={id:number;status:"loading"|"ready"|"failed"};
function ProjectQr({kind,onError}:{kind:ProjectQrKind;onError:(message:string)=>void}){
  const content=qrContent[kind];
  const lastRequest=useRef(Date.now());
  const [request,setRequest]=useState<QrRequest>(()=>({id:lastRequest.current,status:"loading"}));
  function refresh(){
    lastRequest.current=Math.max(Date.now(),lastRequest.current+1);
    setRequest({id:lastRequest.current,status:"loading"});
  }
  function finish(id:number,status:"ready"|"failed"){
    setRequest(previous=>previous.id===id && previous.status==="loading"?{id,status}:previous);
  }
  useEffect(()=>{
    if(request.status!=="loading")return;
    const timeout=window.setTimeout(()=>finish(request.id,"failed"),15000);
    return ()=>window.clearTimeout(timeout);
  },[request]);
  return <section className="aboutQrCard" aria-label={content.title}>
    <h3>{content.title}</h3>
    <p>{content.description}</p>
    <div className="aboutQrImage">
      {request.status==="loading" && <p role="status">正在加载二维码…</p>}
      {request.status==="failed" ? <p role="status">{content.failed}</p> :
        <img key={request.id} src={content.url+"?v="+request.id}
          alt={content.alt} referrerPolicy="no-referrer" style={{display:request.status==="ready"?"block":"none"}}
          onLoad={()=>finish(request.id,"ready")} onError={()=>finish(request.id,"failed")}/>}
    </div>
    <div className="toolActions">
      <button type="button" onClick={refresh} aria-label={"刷新"+content.title+"二维码"}>刷新</button>
      <button type="button" disabled={!isTauri()} onClick={()=>void invoke("open_project_link",{key:kind}).then(()=>onError(""),e=>onError(String(e)))}>{content.page}</button>
    </div>
  </section>;
}

export function AboutSettings({version,historyUnlocked}:{version:string;historyUnlocked:boolean}){
  const [showAllChanges,setShowAllChanges]=useState(false);
  useEffect(()=>{if(!historyUnlocked)setShowAllChanges(false);},[historyUnlocked]);
  const [status,setStatus]=useState<Status>(),[error,setError]=useState(""),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
  async function run(action:string,enabled?:boolean){
    if(!isTauri())return;
    setBusy(true);
    try{setStatus(await invoke<Status>("diagnostic_manage",{action,enabled}));setError("");if(action==="clear")setConfirm(false);}
    catch(e){setError(String(e));}
    finally{setBusy(false);}
  }
  useEffect(()=>{void run("read");},[]);
  return <>
    <section className="settingsGroup"><div className="settingsCard"><div className="settingsRow">
      <img className="aboutMark" src={appIcon} alt=""/><div><strong>Afloat Island {version && "v"+version}</strong><p>一方浮屿</p><p>在屏幕顶部查看待办、计时、音乐、文件中转和 AI 状态。</p></div>
    </div></div></section>
    <section className="settingsGroup"><h2>项目与支持</h2><div className="settingsCard">
      <div className="aboutQrGrid">
        <ProjectQr kind="community" onError={setError}/>
        <ProjectQr kind="support" onError={setError}/>
      </div>
      {([["homepage","项目主页"],["feedback","问题反馈"],["releases","下载新版"]] as const).map(([key,label])=><div className="settingsRow" key={key}>
        <span>{label}</span>{projectLinks[key] ? <button type="button" disabled={!isTauri()} onClick={()=>void invoke("open_project_link",{key}).then(()=>setError(""),e=>setError(String(e)))}>打开{label}</button> : <small>发布后开放</small>}
      </div>)}
      <details><summary>查看开源许可</summary>
        <h3>GNU GPL v3.0</h3><pre className="aboutLicenseText">{license}</pre>
        <h3>Copyright (c) 2026 dayu-tongxue（本项目自有部分）</h3><h3>第三方许可声明</h3><pre className="aboutLicenseText">{notices}</pre>
      </details>
    </div></section>
    <details className="settingsAdvanced"><summary>诊断与日志</summary><div className="settingsCard">
      <label className="settingsRow"><span>记录详细日志</span><input type="checkbox" className="settingsSwitch" checked={status?.enabled??false} disabled={busy||!status} onChange={event=>void run("toggle",event.currentTarget.checked)}/></label>
      <p>错误日志默认记录。复现问题时可开启详细日志，日志仅保存在本机。</p>
      <div className="settingsRow aboutLogActions"><span>{status?(status.bytes/1024).toFixed(1)+" KB":"—"} / 10 MB</span><div className="toolActions">
        <button disabled={busy||!isTauri()} onClick={()=>void run("open")}>打开文件夹</button>
        <button disabled={busy||!isTauri()} onClick={()=>void run("read")}>刷新</button>
        <button disabled={busy||!status} onClick={()=>setConfirm(true)}>清空</button>
      </div></div>
      {confirm && <div className="settingsRow"><span>清空本机诊断日志？</span><div className="toolActions"><button onClick={()=>setConfirm(false)}>取消</button><button className="islandDanger" disabled={busy} onClick={()=>void run("clear")}>确认清空</button></div></div>}
      {error && <p role="alert">{error}</p>}
      <h3>最近错误</h3>
      {status?.errors.length ? status.errors.map((entry,index)=><details key={index}><summary>{new Date(entry.time).toLocaleString()} · {entry.module} · {entry.summary}{entry.count>1?" ×"+entry.count:""}</summary><p>版本 {entry.version} · 窗口 {entry.window}</p></details>):<p>{busy?"正在读取…":status?"暂无错误记录":"日志状态不可用"}</p>}
    </div></details>
    <section className="settingsGroup"><h2>更新日志</h2><div className="settingsCard">{(historyUnlocked && showAllChanges?changes:changes.slice(0,3)).map(([release,note])=><div className="settingsRow releaseEntry" key={release}><strong>v{release}</strong><span>{note}</span></div>)}{historyUnlocked && <div className="settingsRow"><button type="button" aria-expanded={showAllChanges} onClick={()=>setShowAllChanges(value=>!value)}>{showAllChanges?"收起旧版本":"查看全部"}</button></div>}</div></section>
  </>;
}



