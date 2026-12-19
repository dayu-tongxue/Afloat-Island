// Shared todo scroll fade for main, settings and isolated plugin documents.
export function attachScrollFade(root, scrollRegions) {
  const depth = node => Math.min(16,node.clientHeight/3);
  const getRegions=()=>Array.from(root.querySelectorAll(scrollRegions));
    let regions=[];
    let frame=0, scanNeeded=true;
    const observed=new Set();
    const observer=new ResizeObserver(()=>schedule());
    function update(node) {
      const style=getComputedStyle(node);
      const remaining=node.scrollHeight-node.clientHeight-node.scrollTop;
      const fade=node.clientHeight>0 && remaining>1 && /^(auto|scroll)$/.test(style.overflowY);
      node.toggleAttribute("data-fade-bottom",fade);
      if(!fade)return;
      const borders=(parseFloat(style.borderLeftWidth)||0)+(parseFloat(style.borderRightWidth)||0);
      node.style.setProperty("--list-rail-width",Math.max(0,node.offsetWidth-node.clientWidth-borders)+"px");
      node.style.setProperty("--list-fade-depth",depth(node)+"px");
    }
    function refresh() {
      frame=0;
      if(scanNeeded && root){
        scanNeeded=false;
        regions=getRegions();
        const next=new Set([root,...regions,...regions.flatMap(node=>Array.from(node.children))]);
        for(const node of observed)if(!next.has(node)){observer.unobserve(node);observed.delete(node);}
        for(const node of next)if(!observed.has(node)){observer.observe(node);observed.add(node);}
      }
      regions.forEach(update);
    }
    function schedule() {
      if(!frame)frame=requestAnimationFrame(refresh);
    }
    const changes=new MutationObserver(()=>{
      scanNeeded=true;
      schedule();
    });
    changes.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","open"]});

    function onScroll(event) {
      if(event.target instanceof HTMLElement && regions.includes(event.target))update(event.target);
    }
    function onFocus(event) {
      const target=event.target;
      if(!(target instanceof HTMLElement) || !target.matches(":focus-visible"))return;
      for(const node of regions.slice().reverse()){
        if(node===target || !node.contains(target))continue;
        if(node.scrollHeight-node.clientHeight-node.scrollTop<=1 || !/^(auto|scroll)$/.test(getComputedStyle(node).overflowY))continue;
        const item=target.closest(".codexSessionList section,.shelfVirtualPair,.taskRow,.messagePluginList article")??target;
        const bounds=node.getBoundingClientRect();
        const scale=node.offsetHeight?bounds.height/node.offsetHeight:0;
        if(scale<=0)continue;
        const bottom=bounds.top+(node.clientTop+node.clientHeight)*scale;
        const push=(item.getBoundingClientRect().bottom-bottom)/scale+depth(node)+2;
        if(push>0)node.scrollTop+=Math.ceil(push);
        update(node);
      }
    }
    root.addEventListener("scroll",onScroll,true);
    root.addEventListener("focusin",onFocus);
    root.addEventListener("input",schedule);
    refresh();
    return ()=>{
      changes.disconnect();
      observer.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener("scroll",onScroll,true);
      root.removeEventListener("focusin",onFocus);
      root.removeEventListener("input",schedule);
      for(const node of regions)node.removeAttribute("data-fade-bottom");
    };
}
