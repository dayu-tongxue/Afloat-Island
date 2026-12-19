export function popupEnter(node:HTMLElement, above=false){
  node.dataset.motionOffset=above?"4":"-4";
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  node.animate([{opacity:0,transform:"translateY("+node.dataset.motionOffset+"px)"},{opacity:1,transform:"translateY(0)"}],{duration:140,easing:"ease-out"});
}

export function popupExit(node:HTMLElement|null, done:()=>void){
  if(!node || matchMedia("(prefers-reduced-motion: reduce)").matches){done();return;}
  if(node.inert)return;
  const opacity=getComputedStyle(node).opacity,transform=getComputedStyle(node).transform;
  node.getAnimations().forEach(animation=>animation.cancel());
  node.inert=true;
  const exit=node.animate([{opacity,transform},{opacity:0,transform:"translateY("+(node.dataset.motionOffset??"-4")+"px)"}],{duration:100,easing:"ease-in",fill:"forwards"});
  void exit.finished.then(()=>{if(node.isConnected)done();},()=>{});
}

export function watchPanelCollapse(node:HTMLElement, close:()=>void){
  const panel=node.closest(".panelBody");
  if(!panel)return ()=>{};
  const observer=new MutationObserver(()=>{if(panel.hasAttribute("inert"))close();});
  observer.observe(panel,{attributes:true,attributeFilter:["inert"]});
  return ()=>observer.disconnect();
}
