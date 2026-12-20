import {macNavigationGlyph} from "./MacNavigationGlyph";
import { useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode } from "react";

import { categoryPaging } from "./categoryPaging";

type Category = {id:string;label:string;icon:ReactNode};
type Paging = { page:number; outgoing:number|null; target:number; manual:boolean };
const navigate = (page:number):Paging => ({page,outgoing:null,target:page,manual:false});

export function CategoryBar({categories,selected,choose}:{categories:Category[];selected:string;choose:(id:string)=>void}) {
  const nav=useRef<HTMLElement>(null);
  const measure=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(275);
  const [labels,setLabels]=useState<number[]>([]);
  const [paging,setPaging]=useState<Paging>(()=>navigate(0));
  const order=JSON.stringify(categories.map(item=>[item.id,item.label]));
  useLayoutEffect(()=>{
    const element=nav.current;
    const labelRow=measure.current;
    if(!element || !labelRow)return;
    const read=()=>setLabels(Array.from(labelRow.children,label=>Math.ceil((label as HTMLElement).offsetWidth)));
    read();
    const observer=new ResizeObserver(entries=>{
      const layout=entries.find(entry=>entry.target===element);
      if(layout)setWidth(layout.contentRect.width);
      if(entries.some(entry=>entry.target!==element))read();
    });
    observer.observe(element);
    for(const label of labelRow.children)observer.observe(label);
    return ()=>observer.disconnect();
  },[order]);

  const {limit,selectedBudget}=categoryPaging(width,categories.length,Math.max(0,...labels));
  const pageCount=Math.max(1,Math.ceil(categories.length/limit));
  const activeIndex=categories.findIndex(item=>item.id===selected);
  const activePage=Math.floor(Math.max(0,activeIndex)/limit);
  const page=Math.min(paging.page,pageCount-1);
  const group=categories.slice(page*limit,(page+1)*limit);
  const showingActive=activeIndex>=0 && activePage===page;
  const activeWidth=Math.min(selectedBudget,(labels[activeIndex]??0)+39);
  const usedWidth=group.length*30-5+(showingActive?activeWidth-25:0)+(pageCount>1?60:0);
  const rebound=Math.min(4,(activeWidth-25)*.05,Math.max(0,width-usedWidth));

  useLayoutEffect(()=>setPaging(navigate(activePage)),[activePage,selected,order,width]);
  useLayoutEffect(()=>{
    if(paging.outgoing===null)return;
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    const finish=()=>setPaging(current=>{
      if(current.outgoing!==paging.outgoing || current.page!==paging.page)return current;
      return current.target===current.page
        ? {...current,outgoing:null}
        : {...current,page:current.target,outgoing:current.page};
    });
    const reduce=()=>{if(motion.matches)setPaging(current=>({...current,page:current.target,outgoing:null}));};
    motion.addEventListener("change",reduce);
    const timer=window.setTimeout(finish,160);
    return ()=>{
      window.clearTimeout(timer);
      motion.removeEventListener("change",reduce);
    };
  },[paging.outgoing,paging.page]);

  function flip(step:number) {
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPaging(current=>{
      const target=Math.min(pageCount-1,Math.max(0,current.target+step));
      if(target===current.target)return current;
      if(reduced)return {...navigate(target),manual:true};
      if(current.outgoing!==null)return {...current,target};
      return {page:target,outgoing:current.page,target,manual:true};
    });
  }

  function button(category:Category) {
    const glyph=macNavigationGlyph(category.id);
    return <button key={category.id} type="button" aria-label={category.label}
      data-category={category.id.startsWith("plugin:")?undefined:category.id} data-nav-id={category.id}
      aria-pressed={selected===category.id} onClick={()=>choose(category.id)}>
      {glyph ?? category.icon}
      <span className="categoryName" aria-hidden="true">{category.label}</span>
    </button>;
  }

  const direction=paging.outgoing===null?undefined:page>paging.outgoing?"next":"previous";
  return <nav className="islandNav" ref={nav} data-paging={paging.manual?"":undefined}
    data-compact-category={activeWidth===25?"":undefined}
    style={{"--selected-category-width":activeWidth+"px","--category-peak-width":activeWidth+rebound+"px"} as CSSProperties}
    aria-label="小岛分类">
    <div className="categoryMeasure" ref={measure} aria-hidden="true">
      {categories.map(item=><span className="categoryName" key={item.id}>{item.label}</span>)}
    </div>
    <div className="categoryViewport" data-direction={direction}>
      {paging.outgoing!==null && <div key={"out-"+paging.outgoing} className="categoryRow categoryLeaving" aria-hidden="true" inert>
        {categories.slice(paging.outgoing*limit,(paging.outgoing+1)*limit).map(button)}
      </div>}
      <div key={page} className="categoryRow" data-current="">
        {group.map(button)}
      </div>
    </div>
    {pageCount>1 && <div className="categoryPager">
      {([-1,1] as const).map(step=>{
        const label=step<0?"上一组分类":"下一组分类";
        const disabled=step<0?paging.target<=0:paging.target>=pageCount-1;
        return <button key={step} type="button" title={label} aria-label={label} aria-disabled={disabled}
          onClick={()=>{if(!disabled)flip(step);}}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor"
            strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={step<0?"M8.5 3.5 5.5 7l3 3.5":"m5.5 3.5 3 3.5-3 3.5"}/>
          </svg>
        </button>;
      })}
    </div>}
  </nav>;
}
