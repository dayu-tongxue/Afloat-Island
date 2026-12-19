import type { Frame } from "./motion";

type Point = [number, number];

// Three collinear controls at either end give zero endpoint curvature.
const corner: Point[] = [[0,0],[.38,0],[.73,0],[1,.27],[1,.62],[1,1]];

export function continuousCorner(t: number): Point {
  const points = corner.map(([x,y]): Point => [x,y]);
  for (let remaining = points.length - 1; remaining > 0; remaining--) {
    for (let i = 0; i < remaining; i++) {
      points[i] = [
        points[i][0] + (points[i+1][0] - points[i][0]) * t,
        points[i][1] + (points[i+1][1] - points[i][1]) * t,
      ];
    }
  }
  return points[0];
}

export function outline(frame: Frame, sideBulge: number, verticalBulge: number, roundness:number): [number,number][] {
  const {width:w,height:h,capsule} = frame;
  const short = Math.min(w,h);
  const r = short*((frame.roundness ?? roundness)/100*(1-capsule)+.5*capsule);
  const side = Math.min(sideBulge*r/61.6,short*.08)*(1-capsule);
  const top = Math.min(verticalBulge*r/61.6,short*.08)*(1-capsule);
  const edge = (t:number) => { const u=2*Math.min(t,1-t); return u**3*(10+u*(-15+6*u)); };
  const upper:[number,number][] = [];
  for(let i=0;i<16;i++) upper.push([w/2+i/32*(w-2*r),top*(1-edge(.5+i/32))]);
  for(let i=0;i<=48;i++) {
    const angle=i*Math.PI/96;
    const [x,y] = continuousCorner(i/48);
    // Blend normalized coordinates so the same joins survive the stage morph.
    const cornerX = x*(1-capsule) + Math.sin(angle)*capsule;
    const cornerY = y*(1-capsule) + (1-Math.cos(angle))*capsule;
    upper.push([w-r+r*cornerX,top+r*cornerY]);
  }
  const right=[...upper];
  for(let i=1;i<32;i++) right.push([w+side*edge(i/32),top+r+i/32*(h-2*r)]);
  right.push(...upper.reverse().map(([x,y]):[number,number]=>[x,h+2*top-y]));
  return [...right,...right.slice().reverse().map(([x,y]):[number,number]=>[w-x,y])];
}

export function inside(points: [number,number][], x:number, y:number) {
  let hit=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const [ax,ay]=points[i], [bx,by]=points[j];
    if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) hit=!hit;
  }
  return hit;
}
