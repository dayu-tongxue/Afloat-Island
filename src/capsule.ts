export const EMPTY_CAPSULE_WIDTH = 79;
export const CAPSULE_WIDTH_PRESETS: readonly number[] = [EMPTY_CAPSULE_WIDTH, 120, 150, 183, 210, 240, 280];
export type Activity = "empty" | "todo" | "music" | "timer" | "message";
export type CapsuleSource = "timer" | "focus" | "ai" | "pomo" | "messages" | "mail" | "music" | "todo" | "traffic" | `plugin-capsule:${string}`;

export function defaultCapsuleSource(sources: readonly CapsuleSource[], current: CapsuleSource | undefined, aiNotice: boolean) {
  if (!aiNotice && sources[0] === "ai" && current && sources.includes(current)) return current;
  return sources.at(0);
}
export const TODO_COUNT = 1;
export const labels = { empty:"空白", todo:`剩余${TODO_COUNT}个待办`, music:"夜间漫步", timer:"00:42", message:"消息预览" };

const transportSpace = 28; // 24px button and 4px gap
const innerWidthFor = (width: number) => width - 2 * Math.min(15, Math.max(6, width * .07));

export function todoCapsuleLabel(width: number, measure: (label: string) => number, countValue = TODO_COUNT) {
  const available = innerWidthFor(width);
  const short = `${countValue} 个待办`;
  const full = "剩余" + countValue + "个待办";
  if (measure(full) <= available) return { text: full, icon: false };
  if (measure(short) <= available) return { text: short, icon: false };
  const count = String(countValue);
  return { text: count, icon: measure(count) + 16 <= available };
}

export function compactCapsuleLabel(activity: "music" | "message", width: number, measure: (label: string) => number) {
  const available = innerWidthFor(width);
  if (activity === "music") {
    return available - transportSpace >= 24 ? labels.music : "♫";
  }
  if (measure(labels.message) <= available) return labels.message;
  return measure("消息") <= available ? "消息" : "✉";
}

export function capsuleWidth(activity: Activity, manual: number, automatic: boolean, scale: number, textWidth: number, extraControl = false) {
  if (activity === "empty") return EMPTY_CAPSULE_WIDTH * scale;
  const controls = activity === "music" || activity === "timer" ? transportSpace * (extraControl ? 2 : 1) : 0;
  const naturalWidth = Math.ceil(textWidth + controls + 30);
  const preferred = automatic
    ? Math.max(120 * scale, activity === "music" ? Math.min(240 * scale, naturalWidth) : naturalWidth)
    : manual * scale;

  // Exact inverse of the 6–15px (7%) inset clamp, including both sides.
  const required = activity === "timer" ? Math.ceil(textWidth) + controls + 1
    : activity === "music" ? 16 + controls : 0;
  const minimum = required ? Math.ceil(Math.max(required + 12, Math.min(required / .86, required + 30))) : 0;
  return Math.max(preferred, minimum);
}
