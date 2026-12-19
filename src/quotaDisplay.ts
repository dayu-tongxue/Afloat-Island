export type QuotaWindow = { usedPercent:number; resetsAt:number|null };
export type Usage = { updatedAt:string|number; source?:string; fiveHour:QuotaWindow|null; sevenDay:QuotaWindow|null };
export function quotaDisplay(window:QuotaWindow, now:number) {
  return {
    remaining: Math.round(100-window.usedPercent),
    used: Math.round(window.usedPercent),
    expired: window.resetsAt!==null && window.resetsAt*1000<=now,
  };
}
