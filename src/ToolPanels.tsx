import { useCover, musicTrackKey, type useMedia } from "./media";
import { MusicProgress } from "./MusicProgress";
import {progressState} from "./musicProgressState";
import {PlaybackIcon} from "./PlaybackIcon";
import { formatTime } from "./tasks";

export {TimerPanel} from "./TimerPanel";

export function MusicPanel({player,roundness=50}: {player:ReturnType<typeof useMedia>;roundness?:number}) {
  const {media,control} = player;
  const cover = useCover(media);
  const artist = media?.artist?.trim();
  const position = media?.position ?? null;
  const duration = media?.duration ?? null;
  const time = (seconds:number|null) => seconds===null ? "—" : formatTime(seconds * 1000).replace(/^0(?=\d:)/, "");
  const unavailable = !media ? "暂无播放" : "当前来源未提供此操作，详情见设置中的音乐";
  return <section className="musicPlayer" aria-label="音乐播放器">
    <div className="playerTrack">
      <span className="musicRecord" aria-hidden="true">{cover && <img src={cover} alt=""/>}</span>
      <div><strong title={media?.title || "暂无播放"}>{media?.title || "暂无播放"}</strong>{artist && <small className="playerArtist" title={artist}>{artist}</small>}</div>
    </div>
    {media && duration!==null && duration>0 ? <MusicProgress key={musicTrackKey(media)} mediaState={progressState(media)}
      durationMs={duration*1000} onSeek={milliseconds=>void control("seek",milliseconds/1000)}/> :
    <div className="playerTimeline">
      <small>{time(position)}</small>
      <span className="musicSeek" title={unavailable}><input aria-label="播放进度" type="range" min={0} max={1} value={0} disabled/></span>
      <small>{time(duration)}</small>
    </div>}
    <div className="playerActions">
      <span title={media?.canPrevious ? "上一首" : unavailable}><button aria-label="上一首" disabled={!media?.canPrevious} onClick={()=>void control("previous")}><PlaybackIcon roundness={roundness} kind="previous"/></button></span>
      <span title={media?.canToggle ? (media.playing ? "暂停" : "播放") : unavailable}><button aria-label={media?.playing ? "暂停" : "播放"} disabled={!media?.canToggle} onClick={()=>void control("toggle")}><PlaybackIcon roundness={roundness} kind={media?.playing?"pause":"play"}/></button></span>
      <span title={media?.canNext ? "下一首" : unavailable}><button aria-label="下一首" disabled={!media?.canNext} onClick={()=>void control("next")}><PlaybackIcon roundness={roundness} kind="next"/></button></span>
    </div>
  </section>;
}
