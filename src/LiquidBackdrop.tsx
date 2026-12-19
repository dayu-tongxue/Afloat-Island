// Technical reference: Atrium Desktop, native/core/render/shaders/glass.hlsl (circular lens profile).
// Copyright (c) 2026 wynter-yaxley and Atrium Desktop contributors; MIT.
// Historical Custom 3.0.29 atrium_glass.cpp used the same profile; this implementation uses WebGL segment distances.
// See THIRD_PARTY_NOTICES.md and licenses/Atrium-MIT.txt.
import type { Frame } from "./motion";
import { effectiveLiquidRange } from "./liquidRange";

export type Snapshot = {url:string;top:number;width:number;height:number};
type Point = [number,number];
type Draw = {frame:Frame;points:Point[];range:number;strength:number;dispersion:number;blur:number};

const vertex=`#version 300 es
layout(location=0) in vec4 tile;
uniform vec2 viewport, origin;
out vec2 local;
flat out ivec2 indices;
void main() {
    vec2 corner=vec2(float(gl_VertexID & 1),float(gl_VertexID >> 1));
    local=tile.xy+corner*16.;
    vec2 screen=(local+origin)/viewport;
    gl_Position=vec4(screen*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
    indices=ivec2(tile.zw);
}`;
const fragment=`#version 300 es
precision highp float;
in vec2 local;
flat in ivec2 indices;
uniform highp sampler2D outlineData;
uniform vec2 origin, imageOrigin, imageSize;
uniform float band, strength, dispersion, blur;
uniform sampler2D backdrop, blurredBackdrop;
out vec4 outputColor;
vec3 sampleBackdrop(vec2 point) {
    vec2 uv=clamp(point/imageSize,0.,1.);
    if(blur<=0.) return texture(backdrop,uv).rgb;
    vec2 clearance=min(point,imageSize-point);
    float blend=smoothstep(2.,2.+blur*1.5,min(clearance.x,clearance.y));
    vec3 softened=texture(blurredBackdrop,uv).rgb;
    return blend>=1. ? softened : mix(texture(backdrop,uv).rgb,softened,blend);
}
void main() {
    vec2 original=local+origin-imageOrigin;
    vec2 clearance=min(original,imageSize-original);
    float room=min(clearance.x,clearance.y);
    float visibility=.88*smoothstep(2.,8.+blur*.5,room);
    if(visibility<=0.) discard;

    vec2 offset=vec2(0.);
    if(indices.y>0 && band>0.){
        vec2 direction=vec2(0.);
        float nearestSquared=band*band;
        for(int i=0;i<indices.y;i++){
            int index=indices.x+i;
            vec4 edge=texelFetch(outlineData,ivec2(index%256,index/256),0);
            vec2 segment=edge.zw-edge.xy;
            float nearest=clamp(dot(local-edge.xy,segment)/dot(segment,segment),0.,1.);
            vec2 directionToEdge=local-edge.xy-nearest*segment;
            float squared=dot(directionToEdge,directionToEdge);
            if(squared<nearestSquared){nearestSquared=squared;direction=directionToEdge;}
        }
        float distance=sqrt(nearestSquared);
        float t=1.-distance/band;
        float bend=strength*(1.-sqrt(max(0.,1.-t*t)));
        offset=direction*bend/max(distance,.001);

        // Leave space for the furthest color channel before sampling.
        float span=max(abs(offset.x),abs(offset.y))*(1.+dispersion);
        float safeRoom=max(0.,room-2.);
        float fit=safeRoom/max(safeRoom+span,.001);
        offset*=fit;
    }
    vec2 displaced=original+offset;
    vec3 color=sampleBackdrop(displaced);
    if(dispersion>0. && dot(offset,offset)>0.){
        vec2 spread=offset*dispersion;
        color.r=sampleBackdrop(displaced+spread).r;
        color.b=sampleBackdrop(displaced-spread).b;
    }
    outputColor=vec4(color*visibility,visibility);
}`;

// Keep the animation's polygon as the CSS clip. Simplify the shader segments
// to within a fraction of a CSS pixel to limit overlapping edge primitives.
function edges(points:Point[]) {
  const last=points.length;
  const closed=[...points,points[0]];
  const output:number[]=[];
  function append(start:number,end:number) {
    const [ax,ay]=closed[start],[bx,by]=closed[end];
    const vx=bx-ax,vy=by-ay,length=vx*vx+vy*vy;
    let max=.16,index=-1;
    for(let i=start+1;i<end;i++){
      const [x,y]=closed[i];
      const along=length ? Math.max(0,Math.min(1,((x-ax)*vx+(y-ay)*vy)/length)) : 0;
      const squared=(x-ax-along*vx)**2+(y-ay-along*vy)**2;
      if(squared>max){max=squared;index=i;}
    }
    if(index>=0){append(start,index);append(index,end);}
    else if(length>.0001)output.push(ax,ay,bx,by);
  }
  if(last>1)append(0,last);
  return new Float32Array(output);
}

class TileScratch {
  records: number[] = [];
  payload: number[] = [];
  vertices = new Float32Array(0);
  texture = new Float32Array(0);
  bins: number[][] = [];
}
function capacity(needed:number) {
  return 2 ** Math.ceil(Math.log2(Math.max(1,needed)));
}
function tiles(points:Point[],width:number,height:number,band:number,scratch:TileScratch) {
  const segments=edges(points),size=16,reach=Math.sqrt(2)*size/2;
  const {records,payload}=scratch, segmentCount=segments.length/4;
  records.length=0;
  payload.length=0;
  let left=0,right=width,top=0,bottom=height;
  for(const [x,y] of points){
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  left=Math.floor(left/size)*size;
  top=Math.floor(top/size)*size;
  const columns=Math.ceil((right-left)/size), rowsOfTiles=Math.ceil((bottom-top)/size);
  const count=columns*rowsOfTiles, bins=scratch.bins;
  for(let tile=0;tile<count;tile++){
    (bins[tile]??=[]).length=0;
  }
  if(band>0){
    // A segment outside this box cannot fall within the shader's search radius.
    const radius=band+reach+.02, limit=radius*radius;
    const firstX=left+size/2,firstY=top+size/2;
    for(let i=0;i<segmentCount*4;i+=4){
      const ax=segments[i],ay=segments[i+1],bx=segments[i+2],by=segments[i+3];
      const vx=bx-ax,vy=by-ay,length=vx*vx+vy*vy;
      const x0=Math.max(0,Math.ceil((Math.min(ax,bx)-radius-firstX)/size));
      const x1=Math.min(columns-1,Math.floor((Math.max(ax,bx)+radius-firstX)/size));
      const y0=Math.max(0,Math.ceil((Math.min(ay,by)-radius-firstY)/size));
      const y1=Math.min(rowsOfTiles-1,Math.floor((Math.max(ay,by)+radius-firstY)/size));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const dx=firstX+x*size-ax,dy=firstY+y*size-ay;
        const along=Math.max(0,Math.min(1,(dx*vx+dy*vy)/length));
        const distance=(dx-along*vx)**2+(dy-along*vy)**2;
        if(distance<=limit)bins[y*columns+x].push(i,distance);
      }
    }
  }
  const maxDistance=(band+reach)**2;
  for(let row=0;row<rowsOfTiles;row++)for(let column=0;column<columns;column++){
    const x=left+column*size,y=top+row*size, bin=bins[row*columns+column];
    let nearest=Infinity;
    for(let i=1;i<bin.length;i+=2) nearest=Math.min(nearest,bin[i]);
    if(nearest>maxDistance){
      records.push(x,y,0,0);
      continue;
    }
    const limit=(Math.min(band+reach,Math.sqrt(nearest)+2*reach)+.01)**2;
    const start=payload.length/4;
    for(let i=0;i<bin.length;i+=2){
      if(Math.fround(bin[i+1])<=limit){
        const offset=bin[i];
        payload.push(segments[offset],segments[offset+1],segments[offset+2],segments[offset+3]);
      }
    }
    records.push(x,y,start,payload.length/4-start);
  }
  const rows=Math.max(1,Math.ceil(payload.length/(256*4)));
  const textureLength=rows*256*4;
  if(scratch.texture.length<textureLength) scratch.texture=new Float32Array(capacity(textureLength));
  if(scratch.vertices.length<records.length) scratch.vertices=new Float32Array(capacity(records.length));
  scratch.texture.set(payload);
  scratch.vertices.set(records);
  return {vertices:scratch.vertices.subarray(0,records.length),texture:scratch.texture.subarray(0,textureLength),rows};
}

const blurVertex=`#version 300 es
void main() {
    vec2 corner=vec2(float(gl_VertexID & 1),float(gl_VertexID >> 1));
    gl_Position=vec4(corner*2.-1.,0.,1.);
}`;
const blurFragment=`#version 300 es
precision highp float;
uniform sampler2D source;
uniform vec2 direction;
uniform float centerWeight;
uniform vec2 taps[32];
uniform int tapCount;
out vec4 outputColor;
void main() {
    vec2 uv=gl_FragCoord.xy/vec2(textureSize(source,0));
    vec4 color=texture(source,uv)*centerWeight;
    for(int i=0;i<tapCount;i++){
        vec2 delta=direction*taps[i].x;
        color+=(texture(source,uv+delta)+texture(source,uv-delta))*taps[i].y;
    }
    outputColor=color;
}`;

function gaussianKernel(sigma:number) {
  const step=Math.max(1,Math.ceil(sigma*3/64));
  const limit=Math.min(64,Math.ceil(sigma*3/step));
  const weights=Array.from({length:limit+1},(_,i)=>Math.exp(-.5*(i*step/sigma)**2));
  const total=weights[0]+2*weights.slice(1).reduce((sum,value)=>sum+value,0);
  const taps=new Float32Array(64);
  for(let i=1;i<=limit;i+=2){
    const left=weights[i],right=weights[i+1]??0;
    const index=i-1;
    taps[index]=(i+right/(left+right))*step;
    taps[index+1]=(left+right)/total;
  }
  return {center:weights[0]/total,taps,count:Math.ceil(limit/2)};
}

function makeProgram(gl:WebGL2RenderingContext,vertexSource=vertex,fragmentSource=fragment) {
  const program=gl.createProgram()!;
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]] as const){
    const shader=gl.createShader(kind)!;
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
      gl.deleteShader(shader);gl.deleteProgram(program);return null;
    }
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);return null;}
  return program;
}

export class LiquidRenderer {
  private gl:WebGL2RenderingContext|null=null;
  private program:WebGLProgram|null=null;
  private buffer:WebGLBuffer|null=null;
  private texture:WebGLTexture|null=null;
  private blurProgram:WebGLProgram|null=null;
  private blurUniforms:Record<string,WebGLUniformLocation|null>={};
  private framebuffer:WebGLFramebuffer|null=null;
  private blurTargets:WebGLTexture[]=[];
  private cachedRadius=0;
  private blurRequest=0;
  private sourceWidth=0;
  private sourceHeight=0;
  private blurAvailable=true;
  private edgeTexture:WebGLTexture|null=null;
  private edgeRows=0;
  private uniforms:Record<string,WebGLUniformLocation|null>={};
  private snapshot:Snapshot|null=null;
  private desired:Draw|null=null;
  private stamp="";
  private tileScratch=new TileScratch();
  private geometry:{width:number;height:number;band:number;points:Point[]}|null=null;
  private vertexCapacity=0;
  private tileCount=0;
  private attempted=false;
  private generation=0;

  constructor(private canvas:HTMLCanvasElement) {}

  prepare() {
    if(!this.setup())return;
    this.resize();
  }

  private resize() {
    const w=Math.ceil(innerWidth*devicePixelRatio),h=Math.ceil(innerHeight*devicePixelRatio);
    if(this.canvas.width!==w)this.canvas.width=w;
    if(this.canvas.height!==h)this.canvas.height=h;
    return {w,h};
  }

  private setup() {
    if(this.attempted)return Boolean(this.program && !this.gl?.isContextLost());
    this.attempted=true;
    const gl=this.canvas.getContext("webgl2",{alpha:true,depth:false,premultipliedAlpha:true,antialias:false});
    if(!gl)return false;
    this.gl=gl;
    const program=makeProgram(gl);
    if(!program)return false;
    this.program=program;
    this.buffer=gl.createBuffer();
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
    gl.vertexAttribDivisor(0,1);
    for(const name of ["viewport","origin","imageOrigin","imageSize","band","strength","dispersion","blur","backdrop","outlineData","blurredBackdrop"])
      this.uniforms[name]=gl.getUniformLocation(program,name);
    gl.uniform1i(this.uniforms.backdrop,0);
    gl.uniform1i(this.uniforms.outlineData,1);
    gl.uniform1i(this.uniforms.blurredBackdrop,2);
    this.edgeTexture=gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,this.edgeTexture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }

  setSnapshot(snapshot:Snapshot) {
    this.clear();
    const generation=this.generation;
    if(!this.setup())return;
    const image=new Image();
    image.src=snapshot.url;
    void image.decode().then(()=>{
      const gl=this.gl;
      if(generation!==this.generation || !gl || gl.isContextLost())return;
      const texture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      this.texture=texture;
      this.sourceWidth=image.naturalWidth;
      this.sourceHeight=image.naturalHeight;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.activeTexture(gl.TEXTURE0);
      this.snapshot=snapshot;
      if(this.desired)this.draw(this.desired);
    }).catch(()=>{});
  }

  private scheduleBlur(radius:number) {
    if(radius<=0 || radius===this.cachedRadius || this.blurRequest || !this.blurAvailable)return;
    this.blurRequest=requestAnimationFrame(()=>{
      this.blurRequest=0;
      const latest=this.desired;
      if(!latest || !this.snapshot || latest.blur<=0 || latest.blur===this.cachedRadius)return;
      if(this.cacheBlur(latest.blur))this.draw(latest);
    });
  }

  private cacheBlur(radius:number) {
    const gl=this.gl,source=this.texture,snapshot=this.snapshot;
    if(!gl || !source || !snapshot || gl.isContextLost())return false;
    if(!this.blurProgram){
      this.blurProgram=makeProgram(gl,blurVertex,blurFragment);
      if(!this.blurProgram){this.blurAvailable=false;return false;}
      for(const name of ["source","direction","centerWeight","taps[0]","tapCount"])
        this.blurUniforms[name]=gl.getUniformLocation(this.blurProgram,name);
    }
    this.framebuffer??=gl.createFramebuffer();
    if(!this.framebuffer){this.blurAvailable=false;return false;}
    const width=this.sourceWidth,height=this.sourceHeight;
    gl.activeTexture(gl.TEXTURE2);
    if(!this.blurTargets.length){
      for(let i=0;i<2;i++){
        const texture=gl.createTexture();
        if(!texture)break;
        this.blurTargets.push(texture);
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      }
    }
    const uniforms=this.blurUniforms;
    const kernel=gaussianKernel(radius*width/snapshot.width/2);
    gl.useProgram(this.blurProgram);
    gl.uniform1i(uniforms.source,2);
    gl.uniform1f(uniforms.centerWeight,kernel.center);
    gl.uniform2fv(uniforms["taps[0]"],kernel.taps);
    gl.uniform1i(uniforms.tapCount,kernel.count);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);
    gl.viewport(0,0,width,height);
    let success=this.blurTargets.length===2;
    for(let i=0;i<2 && success;i++){
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.blurTargets[i],0);
      success=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      if(success){
        gl.bindTexture(gl.TEXTURE_2D,i===0?source:this.blurTargets[0]);
        gl.uniform2f(uniforms.direction,i===0?1/width:0,i===1?1/height:0);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.useProgram(this.program);
    gl.bindTexture(gl.TEXTURE_2D,success?this.blurTargets[1]:source);
    gl.activeTexture(gl.TEXTURE0);
    this.blurAvailable=success;
    this.cachedRadius=success?radius:0;
    return success;
  }

  draw(draw:Draw) {
    this.desired=draw;
    const {frame,points,range,strength,dispersion,blur}=draw;
    const gl=this.gl,snapshot=this.snapshot;
    if(!gl || !snapshot || gl.isContextLost())return;
    const band=strength>0?effectiveLiquidRange(range,frame.width,frame.height):0;
    if(frame.glass>0)this.scheduleBlur(blur);
    const activeBlur=blur>0?this.cachedRadius:0;
    if((!band && !activeBlur) || frame.glass<=0){
      this.canvas.style.visibility="hidden";
      this.stamp="";
      return;
    }
    const width=innerWidth,height=innerHeight,dpr=devicePixelRatio;
    const prior=this.geometry;
    const geometryChanged=!prior || prior.width!==frame.width || prior.height!==frame.height ||
      prior.band!==band || prior.points.length!==points.length ||
      (prior.points!==points && points.some(([x,y],i)=>x!==prior.points[i][0] || y!==prior.points[i][1]));
    const stamp=[frame.width,frame.height,frame.y,band,strength,dispersion,activeBlur,width,height,dpr].join(":");
    if(!geometryChanged && stamp===this.stamp)return;
    this.stamp=stamp;
    const {w,h}=this.resize();
    const x=(width-frame.width)/2;
    Object.assign(this.canvas.style,{width:width+"px",height:height+"px",left:-x+"px",top:-frame.y+"px",visibility:"visible"});
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.uniforms.viewport,width,height);
    gl.uniform2f(this.uniforms.origin,x,frame.y);
    gl.uniform2f(this.uniforms.imageOrigin,(width-snapshot.width)/2,snapshot.top);
    gl.uniform2f(this.uniforms.imageSize,snapshot.width,snapshot.height);
    gl.uniform1f(this.uniforms.band,band);
    gl.uniform1f(this.uniforms.strength,strength);
    gl.uniform1f(this.uniforms.dispersion,dispersion/100);
    gl.uniform1f(this.uniforms.blur,activeBlur);
    if(geometryChanged){
      const geometry=tiles(points,frame.width,frame.height,band,this.tileScratch);
      gl.activeTexture(gl.TEXTURE1);
      if(geometry.rows>this.edgeRows){
        this.edgeRows=capacity(geometry.rows);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,256,this.edgeRows,0,gl.RGBA,gl.FLOAT,null);
      }
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,256,geometry.rows,gl.RGBA,gl.FLOAT,geometry.texture);
      gl.activeTexture(gl.TEXTURE0);
      if(geometry.vertices.byteLength>this.vertexCapacity){
        this.vertexCapacity=capacity(geometry.vertices.byteLength);
        gl.bufferData(gl.ARRAY_BUFFER,this.vertexCapacity,gl.STREAM_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER,0,geometry.vertices);
      this.geometry={width:frame.width,height:frame.height,band,points};
      this.tileCount=geometry.vertices.length/4;
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.tileCount);
  }

  clear() {
    this.generation++;
    this.snapshot=null;this.stamp="";
    if(this.texture)this.gl?.deleteTexture(this.texture);
    this.texture=null;
    if(this.blurRequest)cancelAnimationFrame(this.blurRequest);
    this.blurRequest=0;
    for(const target of this.blurTargets)this.gl?.deleteTexture(target);
    this.blurTargets=[];
    if(this.framebuffer)this.gl?.deleteFramebuffer(this.framebuffer);
    this.framebuffer=null;
    this.cachedRadius=0;
    this.canvas.style.visibility="hidden";
  }

  dispose() {
    this.clear();
    this.gl?.deleteTexture(this.edgeTexture);
    this.gl?.deleteBuffer(this.buffer);
    this.gl?.deleteProgram(this.program);
    this.gl?.deleteProgram(this.blurProgram);
  }
}
