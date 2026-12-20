// Afloat Island 6.1.12 time label formatting.
export function formatTrackTime(milliseconds: number): string {
  let seconds = Number.isFinite(milliseconds) ? Math.trunc(Math.max(0, milliseconds) / 1000) : 0;
  const result = [seconds % 60];
  seconds = Math.floor(seconds / 60);
  result.unshift(seconds % 60);
  const hours = Math.floor(seconds / 60);
  if (hours) result.unshift(hours);
  return result.map((part, index) => index ? part.toString().padStart(2, "0") : part.toString()).join(":");
}
