const iconWidth = 25;
const iconStep = 30;
const pagerWidth = 60;

export function categoryPaging(width: number, count: number, widestLabel: number) {
  const preferred = Math.max(iconWidth, Math.min(108, widestLabel + 39));
  const fullWidth = count * iconStep - 5 + preferred - iconWidth;
  if (count <= 1 || fullWidth <= width) {
    return { limit: Math.max(1, count), selectedBudget: Math.max(iconWidth, Math.min(width, preferred)) };
  }
  const available = width - pagerWidth;
  const selectedBudget = available < 50 ? iconWidth : Math.min(preferred, available);
  const limit = Math.max(1, Math.floor((available + 5 - selectedBudget + iconWidth) / iconStep));
  return { limit, selectedBudget };
}
