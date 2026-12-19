export const TIMER_PEEK_MS=3000;
type Options={now:()=>number;schedule:(callback:()=>void,ms:number)=>number;clear:(id:number)=>void;
  eligible:()=>boolean;held:()=>boolean;close:()=>void};

/** A temporary presentation; cancellation invalidates even already-queued callbacks. */
export function createTimerPeek(options:Options) {
  let active=false,deadline:number|null=null,timeout:number|null=null,generation=0;
  function cancel(){generation++;active=false;deadline=null;if(timeout!==null)options.clear(timeout);timeout=null;}
  function check(){
    if(!active)return;
    if(!options.eligible()){cancel();return;}
    if(deadline!==null && options.now()>=deadline && !options.held()) {cancel();options.close();}
  }
  return {
    begin(){cancel();active=true;},
    settle(){
      if(!active || deadline!==null)return;
      deadline=options.now()+TIMER_PEEK_MS;
      const token=generation;
      timeout=options.schedule(()=>{if(generation!==token)return;timeout=null;check();},TIMER_PEEK_MS);
    },
    pointer(){const consumed=active;check();return consumed;},
    cancel,
    isActive:()=>active,
  };
}
