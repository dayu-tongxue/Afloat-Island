// QR Model 2, version 4-L, byte mode, mask 0. Pairing URLs fit in one block.
export function pairingQr(text:string){
  const bytes=new TextEncoder().encode(text);
  if(bytes.length>78)throw Error("配对地址过长");
  const bits:number[]=[];
  const append=(value:number,count:number)=>{
    for(let shift=count-1;shift>=0;shift--)bits.push((value>>>shift)&1);
  };
  append(4,4);
  append(bytes.length,8);
  for(const byte of bytes)append(byte,8);
  append(0,4);
  while(bits.length%8)bits.push(0);
  const data:number[]=[];
  for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((byte,bit)=>byte*2+bit,0));
  for(let pad=0;data.length<80;pad++)data.push(pad%2?0x11:0xec);

  function multiply(a:number,b:number){
    let value=0;
    while(b){
      if(b&1)value^=a;
      b>>>=1;
      a=(a<<1)^((a&128)?0x11d:0);
    }
    return value;
  }
  let generator=[1];
  for(let i=0,root=1;i<20;i++,root=multiply(root,2)){
    const next=Array<number>(generator.length+1).fill(0);
    generator.forEach((value,index)=>{next[index]^=value;next[index+1]^=multiply(value,root);});
    generator=next;
  }
  const remainder=[...data,...Array<number>(20).fill(0)];
  for(let i=0;i<80;i++){
    const factor=remainder[i];
    generator.forEach((value,index)=>{remainder[i+index]^=multiply(value,factor);});
  }
  const codewords=[...data,...remainder.slice(80)];
  const side=33;
  const grid=Array.from({length:side},()=>Array<number>(side).fill(-1));
  function square(cx:number,cy:number,radius:number,finder:boolean){
    for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++){
      if(grid[cy+y]?.[cx+x]===undefined)continue;
      const d=Math.max(Math.abs(x),Math.abs(y));
      grid[cy+y][cx+x]=Number(finder?d!==2&&d!==4:d!==1);
    }
  }
  for(let i=0;i<side;i++){grid[6][i]=1-i%2;grid[i][6]=1-i%2;}
  square(3,3,4,true);square(side-4,3,4,true);square(3,side-4,4,true);
  square(26,26,2,false);
  for(let i=0;i<15;i++){
    const bit=(0x77c4>>>i)&1;
    if(i<6)grid[i][8]=bit;
    else if(i<8)grid[i+1][8]=bit;
    else grid[8][i===8?7:14-i]=bit;
    if(i<8)grid[8][side-1-i]=bit;
    else grid[side-15+i][8]=bit;
  }
  grid[side-8][8]=1;
  let offset=0,up=true;
  for(let right=side-1;right>=1;right-=2,up=!up){
    if(right===6)right--;
    for(let i=0;i<side;i++){
      const y=up?side-1-i:i;
      for(let x=right;x>=right-1;x--){
        if(grid[y][x]!==-1)continue;
        const value=((codewords[offset>>>3]??0)>>>(7-(offset&7)))&1;
        grid[y][x]=value^Number((x+y)%2===0);
        offset++;
      }
    }
  }
  return grid;
}
