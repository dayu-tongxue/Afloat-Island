const messagesEntry="messages";
type Identified={id:string};

export function pluginNavigationId(manifest:{id:string;page:string}){
  return manifest.page==="messages"||manifest.page==="mail"?messagesEntry:`plugin:${manifest.id}`;
}

export function orderNavigation<T extends Identified>(entries:readonly T[],order:readonly string[]):T[]{
  const remaining=new Map(entries.map(entry=>[entry.id,entry]));
  const result:T[]=[];
  for(const id of order){
    const entry=remaining.get(id);
    if(entry){result.push(entry);remaining.delete(id);}
  }
  return [...result,...remaining.values()];
}

export function moveNavigation(order:readonly string[],id:string,target:string,after:boolean):string[]{
  if(id===target||!order.includes(id)||!order.includes(target))return [...order];
  const next=order.filter(value=>value!==id);
  next.splice(next.indexOf(target)+Number(after),0,id);
  return next;
}

export function resolveNavigationPage<Page extends string>(
  entries:readonly {page:Page}[], remembered:Page|null, fallback:Page
):Page{
  return remembered!==null && entries.some(entry=>entry.page===remembered)
    ? remembered
    : entries[0]?.page??fallback;
}

export function navigationDropTarget(
  dragged:string,x:number,y:number,
  bounds:{left:number;right:number;top:number;bottom:number},
  rows:readonly {id:string;top:number;bottom:number}[]
):{id:string;after:boolean}|null{
  if(x<bounds.left||x>bounds.right||y<bounds.top||y>bounds.bottom)return null;
  const row=rows.find(item=>y>=item.top&&y<=item.bottom);
  if(!row||row.id===dragged)return null;
  return {id:row.id,after:y>=(row.top+row.bottom)/2};
}
