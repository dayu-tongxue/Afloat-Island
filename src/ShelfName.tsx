import {useLayoutEffect,useRef,useState} from "react";
import {fitShelfName,splitShelfName} from "./shelfPresentation";

export function ShelfName({name,isDir,path}:{name:string;isDir:boolean;path:string}) {
  const ref=useRef<HTMLElement>(null);
  const {stem,extension}=splitShelfName(name,isDir);
  const [shown,setShown]=useState(stem);
  useLayoutEffect(()=>{
    const node=ref.current;if(!node)return;
    const canvas=document.createElement("canvas"),context=canvas.getContext("2d");
    let active=true;
    const update=()=>{if(!active || !context)return;context.font=getComputedStyle(node).font;
      setShown(fitShelfName(stem,extension,node.clientWidth,text=>context.measureText(text).width));};
    const resize=new ResizeObserver(update);resize.observe(node);update();
    void document.fonts.ready.then(update);window.addEventListener("resize",update);
    return ()=>{active=false;resize.disconnect();window.removeEventListener("resize",update);};
  },[stem,extension]);
  return <strong className="shelfName" title={path} aria-label={name} ref={ref}>
    <span className="shelfStem">{shown}</span><span className="shelfExtension">{extension}</span>
  </strong>;
}
