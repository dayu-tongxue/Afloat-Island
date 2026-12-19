// Copyright (C) 2026 flyl1u and contributors. Source comparison: Fly Island 3.2.7, src/features/media/trackTime.ts. Attribution updated in Afloat Island 6.1.4.
// SPDX-License-Identifier: GPL-3.0-only
// Reused from flyl1u/fly-island; adapted for Island Rebuild 3.0.3.
/** A track time as `m:ss`, or `h:mm:ss` past an hour. */
export function formatTrackTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}
