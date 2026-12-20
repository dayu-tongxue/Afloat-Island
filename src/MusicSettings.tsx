import { IslandSelect } from "./IslandControls";
import {RoundnessControl} from "./RoundnessControl";
import { useState } from "react";
import { PlaybackIcon } from "./PlaybackIcon";
import { useCover, useMedia, sourceLabel } from "./media";

const statuses:Record<string,string> = {
  qq_audio:"已检测到 QQ 音乐进程的音频输出。",
  connecting:"正在连接播放器…",
  not_running:"未检测到所选播放器运行。",
  no_session:"当前未发现系统媒体会话。请开始播放，并检查播放器的系统媒体控制设置。",
  source_offline:"所选来源已离线，重新出现后自动连接。",
  read_error:"暂时无法读取播放器，正在重试…",
  connected:"已连接系统媒体会话。",
  window_metadata:"当前使用窗口辅助读取。",
};
export function MusicControlSettings({roundness,onRoundness}:{roundness:number;onRoundness:(value:number)=>void}) {

  const [previewPlaying,setPreviewPlaying]=useState(false);
  return <>
    <section className="settingsGroup"><h2>播放控件</h2><div className="settingsCard">
      <RoundnessControl label="播放控件圆角" value={roundness} change={onRoundness}/>
      <div className="musicPlayer" aria-label="播放控件圆角预览"><div className="playerActions">
        <button type="button" aria-label="上一首图标预览"><PlaybackIcon kind="previous" roundness={roundness}/></button>
        <button type="button" aria-label={previewPlaying?"暂停图标预览":"播放图标预览"} onClick={()=>setPreviewPlaying(value=>!value)}><PlaybackIcon kind={previewPlaying?"pause":"play"} roundness={roundness}/></button>
        <button type="button" aria-label="下一首图标预览"><PlaybackIcon kind="next" roundness={roundness}/></button>
      </div></div>
    </div></section>
  </>;
}
export function MusicSettings() { const player=useMedia();
  const cover=useCover(player.media);
  const m=player.media;
  return <>
    <section className="settingsGroup"><h2>播放来源</h2><div className="settingsCard">
      <label className="settingsRow">来源
        <IslandSelect aria-label="播放来源" value={player.preference} onValue={value=>player.setPreference(value)}>
          <option value="auto">自动</option><option value="netease">网易云音乐</option><option value="qq">QQ 音乐</option>
          {player.sessions.map(source=><option key={source} value={"session:"+source}>{sourceLabel(source)}</option>)}
          {player.preference.startsWith("session:") && !player.sessions.includes(player.preference.slice(8)) &&
            <option value={player.preference}>{sourceLabel(player.preference.slice(8))}（离线）</option>}
        </IslandSelect>
      </label>
      <p className="settingsRow connectionSummary" role="status">{statuses[player.status] || player.status}</p>
      {player.media && <p className="settingsRow">进度拖动 · {player.media.canSeek && !player.media.estimated && player.media.duration ? "可用" : "当前来源未提供"}</p>}
      {player.qq?.version && <p className="settingsRow">QQ 音乐 {player.qq.version} · 音频输出{player.qq.output===null?"未检测到会话":player.qq.output?"活跃":"静音"} · 系统媒体{player.sessions.some(id=>/qqmusic/i.test(id))?"已连接":"未连接"}</p>}
      {m && <>
        <p className="settingsRow">歌曲信息{m.source==="qq-window" && m.title==="QQ 音乐"?"未提供":"已读取"} · 封面{cover?"已读取":"未获取"}</p>
        <p className="settingsRow">播放/暂停{m.canToggle?"已检测":"不可用"} · 上一首{m.canPrevious?"已检测":"不可用"} · 下一首{m.canNext?"已检测":"不可用"}</p>
        {m.source==="qq-window" && !m.canToggle && <p className="settingsRow">未检测到可调用的播放按钮，请检查 QQ 音乐的系统媒体控制设置。</p>}
      </>}
      {player.error && <p className="settingsRow" role="alert">{player.error}</p>}
      {player.media && <p className="settingsRow">{sourceLabel(player.media.source)} · {player.media.playbackKnown ? player.media.playing ? "正在播放" : "已暂停" : "播放状态不可用"}</p>}
      {player.media?.estimated && <p className="settingsRow">进度为估算值，播放器未提供真实时间轴。</p>}
    </div></section>
  </>;
}
