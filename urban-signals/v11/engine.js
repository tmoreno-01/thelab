import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import {compose,energy,Instrument} from './spatial-score.js';

const $=id=>document.getElementById(id);
const stage=$('stage'),canvas=$('city'),marks=$('marks'),ctx=marks.getContext('2d');
const BASE='https://willeastcott.github.io/splat-walk/scene/';
const RAW='https://raw.githubusercontent.com/willeastcott/splat-walk/main/public/scene/';
const SOURCE=BASE+'lod-meta.json',FALLBACK=RAW+'lod-meta.json';
const TAU=Math.PI*2,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const scanProgress=time=>time<4?0:time<51?smooth((time-4)/47):time<58?1-smooth((time-52)/6):0;
const hash=(x,y=0)=>{const a=Math.sin(x*127.1+y*311.7)*43758.5453;return a-Math.floor(a)};

// Camera is deliberately low and wide: a measured, continuous push into the passage.
const camFrom=[-2.15,2.68,29.05],target=[8.8,2.95,33.05],CAM_TRAVEL=6.2;
const f=target.map((v,i)=>v-camFrom[i]),fl=Math.hypot(...f);for(let i=0;i<3;i++)f[i]/=fl;
const rl=Math.hypot(f[0],f[2]),r=[-f[2]/rl,0,f[0]/rl],u=[-f[1]*r[2],f[0]*r[2]-f[2]*r[0],f[1]*r[0]];
let app,device,camera,w=1,h=1,dpr=1,points=[],edges=[],score,instrument,lightMaterial=null;
let playing=false,started=0,t=0,last=0,ready=false,finished=false,scrubbing=false,resumeAfterSeek=false,starting=false,audioBusy=false,pausedByVisibility=false;
let depthMin=1,depthMax=24,lateralMin=-5,lateralMax=5,scanLateral=0;
const state=window.urbanSignalsState={ready:false,frames:0,error:null,samples:0,nodes:0,edges:0,time:0,activeEvents:0};
const v=new pc.Vec3(),screen=new pc.Vec3();

function status(s){$('status').textContent=s}
function fail(e){
  console.error(e);$('loading').hidden=false;$('play').hidden=true;
  $('title').textContent='The study could not load';status(e?.message||String(e));
  $('retry').hidden=false;state.error=e?.message||String(e);playing=false;
}
async function fetchOK(url){
  const response=await fetch(url);if(!response.ok)throw Error('HTTP '+response.status+' — '+String(url).split('/').at(-1));return response;
}
async function pixels(url){
  const blob=await(await fetchOK(url)).blob();
  const image=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
  const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
  const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(image,0,0);image.close();
  return g.getImageData(0,0,c.width,c.height).data;
}
function decodeAxis(lo,hi,min,max){
  const k=min+(max-min)*((hi*256+lo)/65535);
  return Math.sign(k)*Math.expm1(Math.abs(k));
}
function cameraCoordinates(x,y,z){
  const a=x-camFrom[0],b=y-camFrom[1],c=z-camFrom[2];
  return [a*r[0]+c*r[2],a*u[0]+b*u[1]+c*u[2],a*f[0]+b*f[1]+c*f[2]];
}
function axes(bytes,o,logs){
  const a=(bytes[o]/255-.5)*Math.SQRT2,b=(bytes[o+1]/255-.5)*Math.SQRT2,c=(bytes[o+2]/255-.5)*Math.SQRT2;
  const d=Math.sqrt(Math.max(0,1-a*a-b*b-c*c));
  const q=[[a,b,c,d],[d,b,c,a],[b,d,c,a],[b,c,d,a]][bytes[o+3]-252];if(!q)return null;
  const [x,y,z,w]=q;
  const rot=[
    [1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)],
    [2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)],
    [2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]
  ].map(v=>[-v[0],-v[1],v[2]]);
  const order=[0,1,2].sort((i,j)=>logs[j]-logs[i]);
  return {major:rot[order[0]],minor:rot[order[2]],mid:rot[order[1]],length:Math.exp(logs[order[0]]),width:Math.exp(logs[order[1]])};
}

function addShard(meta,data,map,stats,shardIndex,voxel){
  if(meta.version!==2)throw Error('Unsupported SOG encoding in shard '+shardIndex);
  const [lo,hi,sc,col,quats]=data,key=(a,b,c)=>a+','+b+','+c;
  const cores=navigator.hardwareConcurrency||4,step=meta.count>900000?(cores>=8?2:3):1;
  for(let i=0;i<meta.count;i+=step){
    const o=i*4;
    if(lo[o+3]!==255||hi[o+3]!==255||sc[o+3]!==255)continue;
    const p=[0,1,2].map(axis=>decodeAxis(lo[o+axis],hi[o+axis],meta.means.mins[axis],meta.means.maxs[axis]));
    const x=-p[0],y=-p[1],z=p[2],alpha=col[o+3]/255;
    if(!Number.isFinite(x+y+z)||alpha<.17||y<.65||y>8||z<23||z>45||x< -5||x>18)continue;
    const camera=cameraCoordinates(x,y,z);
    if(camera[2]<.9||camera[2]>25||Math.abs(camera[0])>camera[2]*1.25||Math.abs(camera[1])>camera[2]*.41)continue;
    const logs=[meta.scales.codebook[sc[o]],meta.scales.codebook[sc[o+1]],meta.scales.codebook[sc[o+2]]];
    const max=Math.max(...logs),min=Math.min(...logs),size=Math.exp(max);
    if(!Number.isFinite(size)||size>.55||size<.0006)continue;
    const basis=axes(quats,o,logs);if(!basis)continue;
    stats.read++;
    const globalIndex=shardIndex*4194304+i;
    const ijk=[Math.floor(x/voxel),Math.floor(y/voxel),Math.floor(z/voxel)],k=key(...ijk);
    let q=map.get(k);
    if(!q){q={x,y,z,ijk,n:0,a:0,s:0,anis:0,lum:0,seed:hash(globalIndex,3),sample:globalIndex,nearest:Infinity};map.set(k,q)}
    q.n++;
    q.lum+=clamp(.5+.28209479*(.2126*meta.sh0.codebook[col[o]]+.7152*meta.sh0.codebook[col[o+1]]+.0722*meta.sh0.codebook[col[o+2]]),0,1);
    q.a+=alpha;q.s+=size;q.anis+=Math.min(5,max-min);
    const cx=(ijk[0]+.5)*voxel,cy=(ijk[1]+.5)*voxel,cz=(ijk[2]+.5)*voxel;
    const d=(x-cx)**2+(y-cy)**2+(z-cz)**2;
    if(d<q.nearest){q.nearest=d;q.x=x;q.y=y;q.z=z;q.sample=globalIndex;q.basis=basis}
  }
}
function makeField(map,sourceCount,read,voxel){
  if(read<500||map.size<60)throw Error('Too few decoded scan samples in the captured view');
  const all=[...map.values()];
  for(const q of all){
    q.a/=q.n;q.lum/=q.n;q.s/=q.n;q.anis/=q.n;
    q.weight=clamp(Math.log1p(q.n)/3.4,.13,1);q.phase=hash(q.sample,7)*TAU;
    q.neighbors=[];q.depth=(q.x-camFrom[0])*f[0]+(q.y-camFrom[1])*f[1]+(q.z-camFrom[2])*f[2];
    q.lateral=(q.x-camFrom[0])*r[0]+(q.y-camFrom[1])*r[1]+(q.z-camFrom[2])*r[2];
  }
  const eligible=all.filter(q=>q.n>=2||q.seed>.58);
  let d0=Infinity,d1=-Infinity;for(const p of eligible){d0=Math.min(d0,p.depth);d1=Math.max(d1,p.depth)}const range=Math.max(.01,d1-d0);
  const buckets=Array.from({length:36},()=>[]);
  for(const q of eligible){const i=clamp(Math.floor((q.depth-d0)/range*36),0,35);buckets[i].push(q)}
  points=[];
  const pointBudget=(navigator.hardwareConcurrency||4)>=8?22000:15000,quota=Math.ceil(pointBudget/buckets.length);
  for(const bucket of buckets){
    bucket.sort((a,b)=>b.weight-a.weight||a.seed-b.seed);
    points.push(...bucket.slice(0,quota));
  }
  points=points.slice(0,pointBudget);
  depthMin=Infinity;depthMax=-Infinity;lateralMin=Infinity;lateralMax=-Infinity;
  for(const p of points){depthMin=Math.min(depthMin,p.depth);depthMax=Math.max(depthMax,p.depth);lateralMin=Math.min(lateralMin,p.lateral);lateralMax=Math.max(lateralMax,p.lateral)}
  const key=(a,b,c)=>a+','+b+','+c,keep=new Map(points.map((p,i)=>[key(...p.ijk),i]));edges=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],candidates=[];
    for(let dz=-2;dz<=2;dz++)for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      if(!dx&&!dy&&!dz)continue;
      const j=keep.get(key(a.ijk[0]+dx,a.ijk[1]+dy,a.ijk[2]+dz));
      if(j===undefined||j===i)continue;
      const b=points[j],d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
      if(d>.27||d<.025)continue;candidates.push([j,d]);
    }
    candidates.sort((a,b)=>a[1]-b[1]);
    a.neighbors=candidates.filter(([j])=>Math.abs(a.basis.minor.reduce((v,n,k)=>v+n*points[j].basis.minor[k],0))>.60).slice(0,5);
    for(const [j,d] of a.neighbors)if(j>i&&hash(a.sample,points[j].sample)>.78)edges.push({a:i,b:j,d});
  }
  const candidates=points.map((p,i)=>({p,i})).filter(({p})=>p.y<1.6&&p.n>=3);
  const root=(candidates.sort((a,b)=>Math.abs(a.p.depth-2)+Math.abs(a.p.lateral)-Math.abs(b.p.depth-2)-Math.abs(b.p.lateral))[0]||{i:0}).i;
  const dist=new Float32Array(points.length);dist.fill(Infinity);dist[root]=0;const queue=[[root,0]];
  for(let head=0;head<queue.length&&head<points.length*10;head++){
    const [i,d]=queue[head];if(d>dist[i]+1e-4)continue;
    for(const [j,l] of points[i].neighbors){
      const n=d+l/(.5+points[j].weight);
      if(n+1e-4<dist[j]){dist[j]=n;queue.push([j,n])}
    }
  }
  const rootPoint=points[root];
  for(let i=0;i<points.length;i++){
    const q=points[i];q.path=Number.isFinite(dist[i])?dist[i]:Math.hypot(q.x-rootPoint.x,q.y-rootPoint.y,q.z-rootPoint.z)+1.2;
    q.connected=Number.isFinite(dist[i]);
  }
  score=compose(points,voxel);
  lateralMin=score.ranges.lateral[0];lateralMax=score.ranges.lateral[1];
  for(const e of score.events){
    if(e.boundary?.length)continue;
    const cells=new Map();
    for(const p of e.members){
      const ix=Math.floor(p.lateral/voxel),iy=Math.floor(p.y/voxel),k=ix+','+iy;
      const old=cells.get(k);if(!old||p.a>old.a)cells.set(k,p);
    }
    e.boundary=[];
    for(const [k,p] of cells){
      const [ix,iy]=k.split(',').map(Number);
      if(!cells.has((ix+1)+','+iy)||!cells.has((ix-1)+','+iy)||!cells.has(ix+','+(iy+1))||!cells.has(ix+','+(iy-1)))e.boundary.push(p);
    }
  }
  instrument=new Instrument(score);
  Object.assign(state,{samples:read,nodes:points.length,edges:edges.length,sourceCount,shards:5,events:score.events.length,covered:score.covered});
  $('data').textContent=read.toLocaleString('en-GB')+' sampled Gaussians / '+points.length.toLocaleString('en-GB')+' occupied cells / '+score.events.length+' measured events';
}
async function loadData(url){
  const lod=await(await fetchOK(url)).json();
  if(lod.version!==1||!Array.isArray(lod.filenames)||!lod.filenames.length)throw Error('Unsupported spatial Gaussian index');
  const base=new URL('.',url),map=new Map(),voxel=.085,stats={read:0};
  for(let shard=0;shard<lod.filenames.length;shard++){
    const shardUrl=new URL(lod.filenames[shard],base);
    status('Reading spatial capture '+(shard+1)+' / '+lod.filenames.length+' — positions, orientations and density…');
    const meta=await(await fetchOK(shardUrl.href)).json(),shardBase=new URL('.',shardUrl);
    const paths=[...meta.means.files,...meta.scales.files,...meta.sh0.files,...meta.quats.files];
    if(paths.length!==5)throw Error('Unexpected Gaussian texture layout in shard '+shard);
    const data=await Promise.all(paths.map(p=>pixels(new URL(p,shardBase))));
    if(data.some(d=>d.length<meta.count*4))throw Error('Incomplete Gaussian texture in shard '+shard);
    addShard(meta,data,map,stats,shard,voxel);
  }
  makeField(map,lod.count,stats.read,voxel);
}


function resize(){
  const rect=stage.getBoundingClientRect();w=Math.max(1,rect.width);h=Math.max(1,rect.height);dpr=Math.min(devicePixelRatio||1,2);
  marks.width=Math.round(w*dpr);marks.height=Math.round(h*dpr);
  if(app){device.maxPixelRatio=Math.min(dpr,2,2160/h);app.resizeCanvas(Math.round(w),Math.round(h));app.renderNextFrame=true}
  if(ready){cameraAt(t);renderField()}
}
function projection(p){v.set(p.x,p.y,p.z);camera.camera.worldToScreen(v,screen);return [screen.x,screen.y,(p.x-camFrom[0])*f[0]+(p.y-camFrom[1])*f[1]+(p.z-camFrom[2])*f[2]]}
function cameraAt(time){
  const q=smooth(time/60),travel=CAM_TRAVEL*q,drift=Math.sin(q*Math.PI*1.15)*.16;
  const pos=camFrom.map((v,i)=>v+f[i]*travel+r[i]*drift);
  const aim=target.map((v,i)=>v+f[i]*travel+r[i]*drift*.72+u[i]*Math.sin(q*Math.PI)*.045);
  camera.setPosition(...pos);camera.lookAt(...aim);camera.camera.fov=mix(29,27.2,q);app.renderNextFrame=true;
}
function rgba(c,a){return 'rgba('+c+','+clamp(a,0,1).toFixed(3)+')'}
function glow(x,y,radius,c,a){
  const g=ctx.createRadialGradient(x,y,0,x,y,radius);
  g.addColorStop(0,rgba(c,a));g.addColorStop(.18,rgba(c,a*.25));g.addColorStop(1,rgba(c,0));
  ctx.fillStyle=g;ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
}
function line(a,b,c,alpha,width=.7){
  ctx.strokeStyle=rgba(c,alpha);ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
}
function visible(p){return p.visible&&p.screen[2]<=p.front+.32}
function worldAt(p,axis,d){return projection({x:p.x+axis[0]*d,y:p.y+axis[1]*d,z:p.z+axis[2]*d})}
function surfaceMark(p,k,c,scale=1){
  const b=p.basis,L=clamp(b.length*1.8,.025,.22)*scale,W=clamp(b.width*1.6,.012,.12)*scale;
  const a=worldAt(p,b.major,-L),z=worldAt(p,b.major,L);line(a,z,c,k,.85);
  if(p.seed>.82){
    const x=worldAt(p,b.mid,-W),y=worldAt(p,b.mid,W);line(x,y,c,k*.64,.72);
    if(p.seed>.97){const n=worldAt(p,b.minor,.045);line(p.screen,n,c,k*.55,.5)}
  }
}
function installLight(){
  const m=app.scene.gsplat.material;if(!m?.getShaderChunks)return;
  const chunk=`
uniform vec3 uScanOrigin;
uniform vec3 uScanDirection;
uniform float uScanWidth;
uniform float uScanGain;
uniform float uNight;
uniform vec4 uUrbanA;
uniform vec4 uUrbanB;
uniform vec4 uUrbanC;
void modifySplatCenter(inout vec3 center) {}
void modifySplatRotationScale(vec3 originalCenter, vec3 modifiedCenter, inout vec4 rotation, inout vec3 scale) {}
float urbanGlow(vec3 p, vec4 event){vec3 d=p-event.xyz;return exp(-dot(d,d)*1.7)*event.w;}
void modifySplatColor(vec3 center, inout vec4 color){
  float d=dot(center-uScanOrigin,uScanDirection);
  float beam=exp(-(d*d)/(uScanWidth*uScanWidth));
  float halo=exp(-(d*d)/(uScanWidth*uScanWidth*5.0));
  float a=urbanGlow(center,uUrbanA),b=urbanGlow(center,uUrbanB),c=urbanGlow(center,uUrbanC);
  vec3 night=color.rgb*vec3(0.48,0.60,0.78)*uNight;
  vec3 scan=vec3(0.42,0.82,0.78)*(beam+halo*.16)*uScanGain;
  vec3 local=vec3(0.30,0.78,0.72)*a+vec3(0.90,0.55,0.24)*b+vec3(0.42,0.58,0.96)*c;
  color.rgb=clamp(night+scan+local,0.0,1.0);
}`;
  m.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',chunk);
  m.setParameter('uScanOrigin',new Float32Array(camFrom));
  m.setParameter('uScanDirection',new Float32Array(r));
  m.setParameter('uScanWidth',.85);m.setParameter('uScanGain',0);m.setParameter('uNight',.90);
  for(const key of ['uUrbanA','uUrbanB','uUrbanC'])m.setParameter(key,new Float32Array([0,0,0,0]));
  m.update();lightMaterial=m;state.lightInstalled=true;
}
function applyLight(active){
  if(!lightMaterial)return;
  const q=scanProgress(t);
  scanLateral=mix(lateralMin,lateralMax,q);
  const origin=camFrom.map((v,i)=>v+r[i]*scanLateral);
  lightMaterial.setParameter('uScanOrigin',new Float32Array(origin));
  lightMaterial.setParameter('uScanDirection',new Float32Array(r));
  lightMaterial.setParameter('uScanWidth',.85+.12*Math.sin(t*.17)**2);
  lightMaterial.setParameter('uScanGain',(1.25+.55*Math.sin(t*.22)**2)*(smooth(t/2)*(1-smooth((t-57)/3))));
  lightMaterial.setParameter('uNight',.90);
  const groups=[0,1,2].map(i=>active.filter(e=>e.shape===i).sort((a,b)=>energy(b,t)-energy(a,t))[0]);
  ['uUrbanA','uUrbanB','uUrbanC'].forEach((key,i)=>{
    const e=groups[i],k=e?energy(e,t)*.72:0;
    lightMaterial.setParameter(key,new Float32Array(e?[...e.center,k]:[0,0,0,0]));
  });
}
function renderField(){
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  ctx.globalCompositeOperation='screen';
  const env=smooth(t/3.2)*(1-smooth((t-56)/4));
  const gridW=Math.ceil(w/5)+1,gridH=Math.ceil(h/5)+1,depth=new Float32Array(gridW*gridH);depth.fill(Infinity);
  for(const p of points){
    p.screen=projection(p);const [x,y,z]=p.screen;
    p.visible=z>.1&&x>=0&&x<w&&y>=0&&y<h;
    p.e=0;p.scan=0;
    if(p.visible){
      p.di=Math.floor(y/5)*gridW+Math.floor(x/5);
      depth[p.di]=Math.min(depth[p.di],z);
      const d=p.lateral-scanLateral;p.scan=Math.exp(-(d*d)/1.05);
    }
  }
  for(const p of points)p.front=depth[p.di];
  scanLateral=mix(lateralMin,lateralMax,scanProgress(t));
  const active=score.events.filter(e=>e.time<=t&&t<=e.time+e.duration);
  applyLight(active);
  const chapter=t<20?0:t<43?1:2;
  // The scan beam is positioned from actual splat centres in its cross-section.
  const scanPoints=points.filter(p=>visible(p)&&p.scan>.15);
  state.scanPoints=scanPoints.length;state.scanLateral=scanLateral;state.depthRange=[depthMin,depthMax];state.lateralRange=[lateralMin,lateralMax];
  if(scanPoints.length){
    let sx=0,sy=0,minX=w,maxX=0,minY=h,maxY=0;
    for(const p of scanPoints){const x=p.screen[0],y=p.screen[1];sx+=x;sy+=y;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)}
    const cx=sx/scanPoints.length,cy=sy/scanPoints.length;
    const beam=ctx.createLinearGradient(cx-75,0,cx+75,0);
    beam.addColorStop(0,'rgba(180,235,225,0)');beam.addColorStop(.5,'rgba(180,235,225,.14)');beam.addColorStop(1,'rgba(180,235,225,0)');
    ctx.fillStyle=beam;ctx.fillRect(cx-75,Math.max(0,minY-18),150,Math.min(h,maxY+18)-Math.max(0,minY-18));
    ctx.strokeStyle='rgba(220,245,236,.26)';ctx.lineWidth=.9;ctx.beginPath();ctx.moveTo(cx,Math.max(0,minY-18));ctx.lineTo(cx,Math.min(h,maxY+18));ctx.stroke();
    glow(cx,cy,Math.min(220,h*.48),'176,235,222',.28*env);
    const stride=Math.max(1,Math.ceil(scanPoints.length/1250));
    for(let i=0;i<scanPoints.length;i+=stride){
      const p=scanPoints[i],[x,y]=p.screen,k=p.scan*env*(.32+.68*p.weight);
      const c=p.basis.minor[1]>.65?'222,190,132':'174,235,224';
      ctx.fillStyle=rgba(c,k*.9);ctx.fillRect(x-.85,y-.85,1.7,1.7);
      if(p.seed>.45)surfaceMark(p,k*.88,c,1.25);
      if(p.seed>.94)glow(x,y,10,c,k*.28);
    }
  }
  // Three measured readings accumulate: exposed surfaces, structural orientation,
  // then a return signal travelling over the captured neighbour graph.
  for(const e of active){
    const k=energy(e,t)*env,age=t-e.time,c=e.shape===1?'228,186,120':e.shape===2?'151,187,239':'174,229,218';
    if(k<.006)continue;
    const stride=Math.max(1,Math.ceil(e.members.length/760));
    for(let j=0;j<e.members.length;j+=stride){
      const p=e.members[j];if(!visible(p))continue;
      const [x,y]=p.screen;p.e=Math.max(p.e,k);
      const weight=.34+.66*p.weight,alpha=k*weight*(.5+.5*p.a);
      const size=clamp(.62+Math.sqrt(p.n)*.19,.65,1.8);
      ctx.fillStyle=rgba(c,alpha*.78);ctx.fillRect(x-size/2,y-size/2,size,size);
      if(chapter===1||p.seed>.77)surfaceMark(p,alpha*(chapter===1?1.1:.72),c,chapter===1?1.35:1);
      if(chapter===2&&p.connected){
        const phase=(p.path*.19-t*.64+e.id*.11)%1;
        if(phase<.055)glow(x,y,5,c,alpha*.7);
      }
    }
    for(const p of e.boundary||[]){
      if(!visible(p))continue;const [x,y]=p.screen;p.e=Math.max(p.e,k*.86);
      ctx.fillStyle=rgba(c,k*.66);ctx.fillRect(x-.72,y-.72,1.44,1.44);
      if(chapter===0&&p.seed>.72)surfaceMark(p,k*.65,c,1.15);
    }
    const anchor=visible(e.anchor)?e.anchor:e.boundary?.find(visible);
    if(anchor&&e.band===1&&k>.48&&Math.floor(e.time)%7===0){
      const [x,y]=anchor.screen,sz=8+Math.sqrt(e.area)*3.5,xx=Math.min(w-94,x+sz+8),yy=Math.max(14,y-14);
      glow(x,y,sz*2.1,c,k*.18);
      line([x-3.5,y],[x+3.5,y],c,k,.6);line([x,y-3.5],[x,y+3.5],c,k,.6);
      line([x,y],[xx-3,yy],c,k*.48,.55);
      ctx.fillStyle=rgba(c,k*.82);ctx.font='9px ui-monospace,monospace';
      ctx.fillText(e.area.toFixed(2)+' m²',xx,yy);
      ctx.fillStyle=rgba(c,k*.52);ctx.font='7px ui-monospace,monospace';
      ctx.fillText(Math.round(e.normalY*90)+'° / '+e.count+' cells',xx,yy+10);
    }
  }
  for(const e of edges){
    const a=points[e.a],b=points[e.b],k=Math.min(a.e,b.e);
    if(k<.10||!visible(a)||!visible(b))continue;
    if(Math.hypot(a.screen[0]-b.screen[0],a.screen[1]-b.screen[1])>34)continue;
    const c=chapter===2?'211,206,165':'157,213,207';
    line(a.screen,b.screen,c,k*(chapter===2?.32:.14),chapter===2?.5:.34);
  }
  // Quiet residual points keep the captured surface present between scan events.
  for(let i=0;i<points.length;i+=3){
    const p=points[i];if(!visible(p)||p.e>.18||p.scan>.2)continue;
    const [x,y]=p.screen;ctx.fillStyle=rgba('164,190,187',env*(.025+.055*p.weight));ctx.fillRect(x,y,.6,.6);
  }
  ctx.globalCompositeOperation='source-over';state.activeEvents=active.length;
}
async function sound(){
  if(!instrument||audioBusy)return;audioBusy=true;const b=$('sound');b.disabled=true;
  try{
    if(!instrument.muted){instrument.muted=true;instrument.pause();b.textContent='Sound off'}
    else{b.textContent='Preparing sound…';await instrument.enable();b.textContent='Sound on';if(playing&&!scrubbing)instrument.playFrom(t)}
  }catch(e){b.textContent='Sound unavailable';console.warn(e)}
  finally{audioBusy=false;b.disabled=false}
}
function asset(url){
  return new Promise((resolve,reject)=>{
    const a=new pc.Asset('street fragment','gsplat',{url});
    const timer=setTimeout(()=>reject(Error('Photographic tile loading timed out')),60000);
    a.on('error',e=>{clearTimeout(timer);reject(e)});
    a.ready(()=>{clearTimeout(timer);resolve(a)});
    app.assets.add(a);app.assets.load(a);
  });
}
async function init(){
  device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,powerPreference:'high-performance'});
  const opts=new pc.AppOptions();opts.graphicsDevice=device;
  opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];
  opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
  app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.scene.gsplat.radialSorting=true;app.scene.gsplat.splatBudget=0;app.scene.gsplat.lodUnderfillLimit=0;app.scene.gsplat.minPixelSize=.5;app.scene.gsplat.minContribution=0;
  camera=new pc.Entity('cinematic forward camera');
  camera.addComponent('camera',{clearColor:new pc.Color(.012,.019,.029),fov:29,nearClip:.08,farClip:160,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});
  app.root.addChild(camera);resize();cameraAt(0);app.autoRender=true;app.start();new ResizeObserver(resize).observe(stage);
  let a,url=SOURCE;try{a=await asset(url)}catch(e){url=FALLBACK;a=await asset(url)}
  const splat=new pc.Entity('photographic Gaussian environment');
  splat.addComponent('gsplat',{asset:a,unified:true});splat.setLocalEulerAngles(0,0,180);app.root.addChild(splat);
  status('Reading the captured Gaussian positions and orientations…');
  await loadData(RAW+'lod-meta.json');
  try{installLight()}catch(e){console.warn('Splat illumination shader unavailable',e)}
  app.renderNextFrame=true;ready=true;state.ready=true;state.captureGaussians=state.sourceCount;
  $('seek').disabled=false;$('pause').disabled=false;$('sound').disabled=false;$('loading').hidden=true;$('play').hidden=false;
  $('black').style.opacity='.18';setTime(0);
  if(new URLSearchParams(location.search).has('test'))begin(false);
  requestAnimationFrame(loop);
}
function setTime(next){
  t=clamp(next,0,60);cameraAt(t);renderField();
  $('time').textContent=t>=60?'01:00':'00:'+String(Math.floor(t)).padStart(2,'0');
  $('seek').value=String(t);$('seek').style.setProperty('--progress',t/60*100+'%');
  $('black').style.opacity=String(Math.max(1-smooth(t/2.8),smooth((t-56)/4)));
  $('chapter').textContent=t<19?'01 / SPATIAL SURVEY':t<42?'02 / SURFACE RESPONSE':'03 / SIGNAL RETURN';
  state.time=t;
}
function startPlayback(){
  if(!ready||playing||starting||scrubbing)return;
  if(t>=60)setTime(0);
  finished=false;$('replay').hidden=true;$('play').hidden=true;playing=true;
  started=performance.now()-t*1000;last=0;$('pause').textContent='Pause';instrument.playFrom(t);
}
function pausePlayback(){if(!playing)return;playing=false;instrument.pause();$('pause').textContent='Play'}
async function begin(withSound){
  if(!ready||playing||starting)return;starting=true;
  if(withSound){
    $('start').textContent='Preparing sound…';
    try{await instrument.enable();$('sound').textContent='Sound on'}
    catch(e){$('sound').textContent='Sound unavailable';console.warn(e)}
  }
  starting=false;startPlayback();
}
function seekTo(value){
  if(!ready)return;instrument.pause();setTime(Number(value));finished=t>=60;
  $('replay').hidden=!finished;
  if(playing&&!scrubbing){started=performance.now()-t*1000;instrument.playFrom(t)}
}
function beginScrub(){
  if(scrubbing||!ready)return;scrubbing=true;resumeAfterSeek=playing;pausePlayback();$('play').hidden=true;
}
function endScrub(){
  if(!scrubbing)return;scrubbing=false;
  if(resumeAfterSeek&&t<60)startPlayback();else $('pause').textContent='Play';
}
function loop(now){
  requestAnimationFrame(loop);if(!playing||!ready||document.hidden)return;
  try{
    if(now-last>=33){last=now;setTime(Math.min(60,(now-started)/1000));state.frames++}
    if(t>=60){playing=false;finished=true;$('pause').textContent='Play';$('replay').hidden=false;instrument.finish()}
  }catch(e){fail(e)}
}
$('start').onclick=()=>begin(true);$('silent').onclick=()=>begin(false);$('sound').onclick=sound;
$('pause').onclick=()=>playing?pausePlayback():startPlayback();
$('retry').onclick=()=>location.reload();
$('replay').onclick=()=>{seekTo(0);startPlayback()};
const seek=$('seek');
seek.addEventListener('pointerdown',beginScrub);
seek.addEventListener('input',()=>seekTo(seek.value));
seek.addEventListener('change',endScrub);
window.addEventListener('pointerup',endScrub);window.addEventListener('pointercancel',endScrub);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&playing){pausedByVisibility=true;pausePlayback()}
  else if(!document.hidden&&pausedByVisibility){pausedByVisibility=false;startPlayback()}
});
const viewer=$('viewer'),fs=$('fullscreen');let expanded=false;
function fsLabel(){
  const active=!!(document.fullscreenElement||document.webkitFullscreenElement)||expanded;
  fs.textContent=active?'Exit fullscreen':'Fullscreen';fs.setAttribute('aria-pressed',String(active));
}
async function toggleFullscreen(){
  try{
    if(document.fullscreenElement||document.webkitFullscreenElement)await(document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else if(expanded){expanded=false;viewer.classList.remove('is-expanded');document.body.classList.remove('expanded')}
    else if(viewer.requestFullscreen||viewer.webkitRequestFullscreen)await(viewer.requestFullscreen||viewer.webkitRequestFullscreen).call(viewer);
    else throw Error('Fullscreen API unavailable');
  }catch(e){
    expanded=!expanded;viewer.classList.toggle('is-expanded',expanded);document.body.classList.toggle('expanded',expanded);
  }
  fsLabel();requestAnimationFrame(resize);
}
fs.onclick=toggleFullscreen;
document.addEventListener('fullscreenchange',()=>{fsLabel();resize()});
document.addEventListener('webkitfullscreenchange',()=>{fsLabel();resize()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded)toggleFullscreen()});
window.addEventListener('unhandledrejection',e=>{if(!ready)fail(e.reason)});
init().catch(fail);
