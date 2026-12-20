// Afloat Island 6.1.12: reconcile player observations with a monotonic clock.
import type {Media} from "./media";
import {boundedSeconds, captureClock, currentMedia, type PlaybackClock} from "./musicProgressState.ts";

function sameRecording(a: Media, b: Media): boolean {
  return a.source === b.source && a.title === b.title && a.artist === b.artist && a.album === b.album;
}

export function acceptMediaReading(previous: PlaybackClock | null, reading: Media, now: number, wallTime: number): PlaybackClock {
  const next = {...reading, updatedAt: wallTime};
  const same = previous !== null && sameRecording(previous.media, next);
  const projected = same && previous ? currentMedia(previous, now, wallTime).position : null;

  if (next.position === null && next.playbackKnown) {
    next.position = boundedSeconds(projected ?? 0, next.duration);
    next.estimated = true;
    next.canSeek = false;
  } else if (next.position !== null) {
    next.position = boundedSeconds(next.position, next.duration);
    // Suppress tiny polling corrections, including fractional Windows time rounding.
    if (previous && projected !== null && !next.estimated && !previous.media.estimated
      && previous.media.playing === next.playing && previous.media.duration === next.duration
      && Math.abs(projected - next.position) <= 0.3) {
      next.position = projected;
    }
  }

  return captureClock(next, now);
}

export function sliderTarget(value: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return Math.round(boundedSeconds(value, durationMs));
}

export function keyboardTarget(key: string, positionMs: number, durationMs: number): number | undefined {
  switch (key) {
    case "ArrowLeft": case "ArrowDown": return sliderTarget(positionMs - 5000, durationMs);
    case "ArrowRight": case "ArrowUp": return sliderTarget(positionMs + 5000, durationMs);
    case "Home": return 0;
    case "End": return sliderTarget(durationMs, durationMs);
  }
}
