export function stageOffsets(overall: number, extra: number, room: number) {
  const available = Math.max(0, room);
  const panelExtra = Math.min(extra, available);
  const line = Math.min(overall, available - panelExtra);
  return { line, panel: line + panelExtra };
}
