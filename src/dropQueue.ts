export type Destination="todo"|"notes"|"links";
export type Job={id:string;text:string;target:Destination;attempt:number;error?:string};
export type Receipt=(job:Job,error?:string,remaining?:string)=>void;
export function settle(queue:Job[],job:Job,error?:string,remaining?:string){
  if(queue[0]!==job)return queue;
  return error?[{...job,error,text:remaining??job.text},...queue.slice(1)]:queue.slice(1);
}
export function retry(queue:Job[],job:Job,target=job.target){
  if(queue[0]!==job)return queue;
  return [{...job,target,error:undefined,attempt:job.attempt+1},...queue.slice(1)];
}
