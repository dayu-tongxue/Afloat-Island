export type Task = { id: string; title: string; done: boolean; date: string; duration?: number; focusMinutes?: number };
export type Timer = { taskId: string | null; elapsed: number; since: number | null; limit?: number };
export type Archive = { tasks: Task[]; note: string };
export type Data = {
  version: 2; day: string; tasks: Task[]; timer: Timer | null; last: number | null;
  notes: Record<string, string>; history: Record<string, Archive>; carry: boolean; directory: string;
};
export type TaskInput = Pick<Task, "title" | "done">;
type LegacyData = Partial<Omit<Data, "version" | "tasks">> & {
  version?: number; tasks?: Array<Omit<Task, "date"> & {date?: string}>;
};

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth()+1, date.getDate()].map(value=>String(value).padStart(2,"0")).join("-");
}
export function adjacentDay(day:string, offset:number) {
  const date = new Date(day + "T12:00:00");
  date.setDate(date.getDate()+offset);
  return localDay(date);
}
export function restore(saved: LegacyData | null, day: string): Data {
  if (saved?.version === 2) return saved as Data;
  return {
    version:2, day, tasks:(saved?.tasks ?? []).map(task=>({...task,date:day})),
    timer:saved?.timer ?? null, last:saved?.last ?? null, notes:{}, history:{}, carry:false, directory:"",
  };
}
export function rollDay(data: Data, day: string): Data {
  if (day <= data.day) return data;
  const history = {...data.history};
  const dates = new Set([...data.tasks.map(task=>task.date), ...Object.keys(data.notes).filter(date=>data.notes[date].trim())]);
  for (const date of dates) {
    if (date < data.day || date >= day) continue;
    history[date] = {tasks:data.tasks.filter(task=>task.date===date),note:data.notes[date] ?? ""};
  }
  const carry = data.carry ? data.tasks.filter(task=>task.date>=data.day && task.date<day && !task.done) : [];
  const moving = new Set(carry.map(task=>task.id));
  return {...data, day, history, tasks:[
    ...data.tasks.filter(task=>!moving.has(task.id)),
    ...carry.map(task=>({...task,date:day})),
  ]};
}
export const elapsed = (timer: Timer, now: number) => timer.elapsed + (timer.since === null ? 0 : Math.max(0, now - timer.since));
export function syncPastTasks(before: Data, after: Data): Data {
  if (before.tasks === after.tasks) return after;
  const dates = new Set<string>();
  const prior = new Map<string, Set<string>>();
  for (const task of before.tasks) {
    if (task.date >= after.day) continue;
    dates.add(task.date);
    const ids = prior.get(task.date) ?? new Set<string>();
    ids.add(task.id);
    prior.set(task.date, ids);
  }
  const current = new Map<string, Task[]>();
  for (const task of after.tasks) {
    if (task.date >= after.day) continue;
    dates.add(task.date);
    const tasks = current.get(task.date) ?? [];
    tasks.push(task);
    current.set(task.date, tasks);
  }
  if (!dates.size) return after;
  const history = {...after.history};
  for (const date of dates) {
    const archive = history[date];
    const live = current.get(date) ?? [];
    const liveIds = new Set(live.map(task=>task.id));
    const preserved = (archive?.tasks ?? []).filter(task=>!prior.get(date)?.has(task.id) && !liveIds.has(task.id));
    history[date] = {tasks:[...preserved,...live],note:after.notes[date] ?? archive?.note ?? ""};
  }
  return {...after, history};
}

export function validTaskDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && localDay(new Date(value+"T12:00:00"))===value;
}
export const readTimer = (timer:Timer, now:number) => timer.limit === undefined ? elapsed(timer, now) : Math.max(0, timer.limit-elapsed(timer,now));
export function formatTime(ms: number, countdown = false) {
  const seconds = Math.max(0, (countdown ? Math.ceil : Math.floor)(ms / 1000));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}
export function finish(data: Data, now: number): Data {
  if (!data.timer) return data;
  const { taskId, limit } = data.timer;
  const duration = Math.min(elapsed(data.timer, now), limit ?? Infinity);
  const tasks = taskId === null ? data.tasks : data.tasks.map(task=>task.id===taskId ? {...task,duration} : task);
  const task = tasks.find(item=>item.id===taskId);
  const archive = task && data.history[task.date];
  const history = task && archive ? {...data.history,[task.date]:{...archive,
    tasks:archive.tasks.map(item=>item.id===taskId ? {...item,duration} : item),
  }} : data.history;
  return {...data, timer:null, tasks, history, last:taskId===null ? duration : data.last};
}
export function parseTasks(text:string): TaskInput[] {
  return text.split(/\r\n?|\n/).flatMap(line=>{
    const value=line.trim();
    if (!value) return [];
    const checkbox = /^-\s+\[([ xX])\](?:\s+(.*))?$/.exec(value);
    const title = checkbox ? checkbox[2]?.trim() : value;
    return title ? [{title,done:checkbox ? checkbox[1].toLowerCase()==="x" : false}] : [];
  });
}
export const AI_TASK_TEMPLATE = "请把我的需求整理成一份可导入 Island Rebuild 的待办清单。每行一项，每行以 `- [ ] ` 开头，后面写一条具体、可执行的任务。保持任务顺序，只输出清单，不加标题、解释或代码块。\n\n我的需求：";
export function markdown(day:string, {tasks,note}:Archive) {
  const lines = tasks.map(task=>"- [" + (task.done ? "x" : " ") + "] " +
    task.title.replace(/[\r\n]+/g," ") + (task.duration===undefined ? "" : "（用时 " + formatTime(task.duration) + "）"));
  return ["# " + day, "", ...lines, "", "## 每日笔记", "", note, ""].join("\n");
}

export function completedRecordGroups(tasks: Task[], history: Data["history"]) {
  const entries = new Map<string, Task>();
  for (const archive of Object.values(history)) {
    for (const task of archive.tasks) entries.set(JSON.stringify([task.date, task.id]), task);
  }
  for (const task of tasks) entries.set(JSON.stringify([task.date, task.id]), task);
  const groups = new Map<string, Task[]>();
  for (const task of entries.values()) {
    if (!task.done) continue;
    const group = groups.get(task.date) ?? [];
    group.push(task);
    groups.set(task.date, group);
  }
  return [...groups].sort(([a], [b]) => b.localeCompare(a));
}
