import {localDay,restore} from "./taskData.ts";
export const TASK_DATA_KEY="island-tools-v1";
export const CARRY_KEY="island-task-carry";
export function readCarry(){
  try{return localStorage.getItem(CARRY_KEY)!=="false";}
  catch{return true;}
}
export function readTaskData(){
  return loadTaskData().data;
}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const finite=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const date=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v);
function validTask(value:unknown,legacy:boolean){
  return object(value)&&typeof value.id==="string"&&typeof value.title==="string"&&typeof value.done==="boolean"&&
    (legacy||date(value.date))&&(value.duration===undefined||finite(value.duration))&&
    (value.focusMinutes===undefined||finite(value.focusMinutes));
}
export function parseTaskBackup(raw:string){
  const value:unknown=JSON.parse(raw);
  if(!object(value)||![undefined,1,2].includes(value.version as number|undefined))throw Error("不支持的待办备份格式");
  const legacy=value.version!==2;
  const timer=value.timer;
  if(!Array.isArray(value.tasks)||!value.tasks.every(task=>validTask(task,legacy))||
    (timer!==null && !(legacy&&timer===undefined) && !(object(timer)&&(timer.taskId===null||typeof timer.taskId==="string")&&
      finite(timer.elapsed)&&(timer.since===null||finite(timer.since))&&(timer.limit===undefined||finite(timer.limit))))||
    (!(legacy&&value.last===undefined)&&value.last!==null&&!finite(value.last)))throw Error("待办或计时记录格式无效");
  if(!legacy&&(!date(value.day)||typeof value.carry!=="boolean"||typeof value.directory!=="string"||
    !object(value.notes)||!Object.values(value.notes).every(note=>typeof note==="string")||
    !object(value.history)||!Object.values(value.history).every(archive=>object(archive)&&
      typeof archive.note==="string"&&Array.isArray(archive.tasks)&&archive.tasks.every(task=>validTask(task,false)))))
    throw Error("待办历史记录格式无效");
  return restore(value as Parameters<typeof restore>[0],localDay());
}
export function loadTaskData(){
  let raw:string|null=null;
  const empty=()=>restore(null,localDay());
  try{
    raw=localStorage.getItem(TASK_DATA_KEY);
    return {data:raw===null?empty():parseTaskBackup(raw),fault:null,missing:raw===null};
  }catch{return {data:empty(),fault:{raw},missing:false};}
}
