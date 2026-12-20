// Afloat Island 6.1.12: one render clock for all progress consumers.
import type { Media } from "./media";

export type PlaybackClock = { media: Media; measuredAt: number };

export function boundedSeconds(value: number, duration: number | null): number {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return duration !== null && Number.isFinite(duration) && duration >= 0
    ? Math.min(safe, duration)
    : safe;
}

export function captureClock(media: Media, measuredAt: number): PlaybackClock {
  return { media, measuredAt };
}

export function currentMedia(clock: PlaybackClock, now: number, wallTime: number): Media {
  const {media, measuredAt} = clock;
  if (!media.playing || media.position === null) return media;
  const elapsed = Math.max(0, now - measuredAt) / 1000;
  return { ...media, position: boundedSeconds(media.position + elapsed, media.duration), updatedAt: wallTime };
}
