// Copyright (C) 2026 flyl1u and contributors. Source comparison: Fly Island 3.2.7, src/features/media/lyrics/lrc.ts (playbackPosition). Attribution updated in Afloat Island 6.1.4.
// GPL-3.0-only. State adapter for the reused Fly Island progress component.
import type {Media} from "./media";
export type MediaState = {
  positionMs:number; durationMs:number; updatedAt:number; playbackStatus:string;
  title:string; artist:string; sourceApp:string; activeSessionId:string;
  canSeek:boolean; hasTimeline:boolean;
};
// Reused from flyl1u/fly-island src/features/media/lyrics/lrc.ts.
export function playbackPosition(state:Pick<MediaState,"positionMs"|"durationMs"|"updatedAt"|"playbackStatus">,now:number) {
  const moved=state.playbackStatus==="playing" ? Math.max(0,now-state.updatedAt) : 0;
  const position=state.positionMs+moved;
  return state.durationMs>0 ? Math.min(position,state.durationMs) : position;
}
export function hasTimeline(state:MediaState) {return state.hasTimeline;}
export function progressState(media:Media):MediaState {
  return {
    positionMs:(media.position ?? 0)*1000,durationMs:(media.duration ?? 0)*1000,
    updatedAt:media.updatedAt ?? Date.now(),playbackStatus:media.playing?"playing":"paused",
    canSeek:media.canSeek,hasTimeline:media.position!==null && !media.estimated,
    title:media.title,artist:media.artist,sourceApp:media.source,activeSessionId:media.source,
  };
}
