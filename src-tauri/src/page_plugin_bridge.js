(()=>{
  const channel="island-page-v1", pending=new Map();
  let serial=0;
  const send=(message)=>parent.postMessage({channel,...message},"*");
  const call=(method,value)=>new Promise((resolve,reject)=>{
    const id=++serial;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error("Host unavailable"));},3000);
    pending.set(id,{resolve,reject,timer});
    send({id,method,value});
  });
  addEventListener("message",event=>{
    if(event.source!==parent||event.data?.channel!==channel)return;
    if(event.data.method==="context"){
      dispatchEvent(new CustomEvent("island-context",{detail:event.data.result}));return;
    }
    const item=pending.get(event.data.id);
    if(!item)return;
    pending.delete(event.data.id);clearTimeout(item.timer);
    if(event.data.error)item.reject(Error(event.data.error));else item.resolve(event.data.result);
  });
  Object.defineProperty(window,"island",{value:Object.freeze({
    context:()=>call("context"),
    loadSettings:()=>call("loadSettings"),
    saveSettings:value=>call("saveSettings",value),
    openExternal:url=>call("openExternal",url),
    publishCapsule:summary=>call("publishCapsule",summary),
    trafficSnapshot:()=>call("trafficSnapshot"),
    trafficPreferences:value=>call("trafficPreferences",value),
  })});
  addEventListener("load",()=>send({method:"ready"}),{once:true});
  addEventListener("error",event=>{if(event.error)send({method:"error"});});
})();
