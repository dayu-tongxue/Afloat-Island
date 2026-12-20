// Afloat Island 6.1.12: native range control with a local seek draft.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Media } from "./media";
import { keyboardTarget, sliderTarget } from "./musicPositionAnchor";
import { formatTrackTime } from "./musicTrackTime";
import "./MusicProgress.css";

type Props = {
  media: Media;
  durationMs: number;
  onSeek: (milliseconds: number) => void;
};

export function MusicProgress({ media, durationMs, onSeek }: Props) {
  const [draft, setDraft] = useState<number | null>(null);
  const pointer = useRef<number | null>(null);
  const previousPosition = useRef<number | null>(null);
  const seekable = media.canSeek && !media.estimated && media.position !== null && durationMs > 0;
  const position = sliderTarget(draft ?? (media.position ?? 0) * 1000, durationMs);
  const moving = media.playing && draft === null && previousPosition.current !== null
    && position >= previousPosition.current && position - previousPosition.current <= 1500;

  const cancel = () => {
    pointer.current = null;
    setDraft(null);
  };

  useLayoutEffect(() => { cancel(); }, [seekable, durationMs]);
  useLayoutEffect(() => { previousPosition.current = position; }, [position]);

  const label = formatTrackTime(position) + " / " + formatTrackTime(durationMs);
  const style = { "--progress-ratio": durationMs > 0 ? position / durationMs : 0 } as CSSProperties;

  return <div className="playerProgress" data-estimated={Boolean(media.estimated)} style={style}>
    <span className="playerProgressTime">{formatTrackTime(position)}</span>
    <div className="playerProgressControl" data-moving={moving} data-dragging={draft !== null}
      title={media.estimated ? "估算进度不可拖动" : undefined}>
      <div className="playerProgressRail" aria-hidden="true"><div className="playerProgressFill"/></div>
      {seekable ? <input className="playerProgressInput" type="range" min={0} max={Math.round(durationMs)} step={1}
        value={position} aria-label="播放进度" aria-valuetext={label}
        onPointerDown={event=>{
          if (event.button !== 0 || pointer.current !== null) return;
          pointer.current = event.pointerId;
          setDraft(position);
        }}
        onChange={event=>{
          const target = sliderTarget(event.currentTarget.valueAsNumber, durationMs);
          if (pointer.current !== null) setDraft(target);
          else onSeek(target);
        }}
        onPointerUp={event=>{
          if (pointer.current !== event.pointerId) return;
          const target = sliderTarget(event.currentTarget.valueAsNumber, durationMs);
          cancel();
          onSeek(target);
        }}
        onPointerCancel={event=>{if (pointer.current === event.pointerId) cancel();}}
        onLostPointerCapture={event=>{if (pointer.current === event.pointerId) cancel();}}
        onBlur={()=>{if (pointer.current !== null) cancel();}}
        onKeyDown={event=>{
          const target = keyboardTarget(event.key, position, durationMs);
          if (target === undefined) return;
          event.preventDefault();
          cancel();
          onSeek(target);
        }}/>
      : <span className="playerProgressReadout" role="progressbar" aria-label="播放进度"
        aria-valuemin={0} aria-valuemax={Math.round(durationMs)} aria-valuenow={position} aria-valuetext={label}/>}
    </div>
    <span className="playerProgressTime playerProgressDuration">{formatTrackTime(durationMs)}</span>
  </div>;
}
