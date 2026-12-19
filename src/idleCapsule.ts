export type Battery = {percent:number; onBattery:boolean};

export function idleCapsule(battery:Battery|null, remaining=0) {
  if (remaining>0) return {kind:"todo" as const,detail:remaining+" 项待办"};
  const percent=battery?.percent;
  return {kind:"battery" as const,detail:percent!==undefined && Number.isInteger(percent) && percent>=0 && percent<=100 ? percent+"%" : null};
}

export function countPendingPlan(tasks:readonly {date:string;done:boolean}[], today:string) {
  return tasks.filter(task=>!task.done && task.date>=today).length;
}
