import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import {compose,energy,Instrument,palette} from './spatial-score.js';
let score,instrument;
const $=id=>document.getElementById(id),stage=$('stage'),canvas=$('city'),marks=$('marks'),ctx=marks.getContext('2d');
const SOURCE='https://willeastcott.github.io/splat-walk/scene/0_4/meta.json',FALLBACK='https://raw.githubusercontent.com/willeastcott/splat-walk/main/public/scene/0_4/meta.json';
const TAU=Math.PI*2,clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t,smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const hash=(x,y=0)=>{let a=Math.sin(x*127.1+y*311.7)*43758.5453;return a-Math.floor(a)};
const camFrom=[-2.15,2.68,29.05],camTo=[-1.94,2.68,29.13],target=[8.8,2.95,33.05];
const f=target.map((v,i)=>v-camFrom[i]),fl=Math.hypot(...f);for(let i=0;i<3;i++)f[i]/=fl;
const rl=Math.hypot(f[0],f[2]),r=[-f[2]/rl,0,f[0]/rl],u=[-f[1]*r[2],f[0]*r[2]-f[2]*r[0],f[1]*r[0]];
let app,device,camera,w=1,h=1,dpr=1,points=[],edges=[],playing=false,started=0,t=0,last=0,ready=false,finished=false,audio=null,lastTone=-1;
const state=window.urbanSignalsState={ready:false,frames:0,error:null,samples:0,nodes:0,edges:0};
const v=new pc.Vec3(),screen=new pc.Vec3();
function status(s){$('status').textContent=s}
function fail(e){console.error(e);$('loading').hidden=false;$('play').hidden=true;$('title').textContent='The study could not load';status(e?.message||String(e));$('retry').hidden=false;state.error=e?.message||String(e);playing=false}
async function fetchOK(url){const x=await fetch(url);if(!x.ok)throw Error('HTTP '+x.status+' — '+String(url).split('/').at(-1));return x}
async function pixels(url){
 const blob=await (await fetchOK(url)).blob(),im=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
 const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0);im.close();return g.getImageData(0,0,c.width,c.height).data
}
// SOG v2 center decoding: identical signed-log inverse to the renderer.
function decodeAxis(lo,hi,min,max){const k=min+(max-min)*((hi*256+lo)/65535);return Math.sign(k)*Math.expm1(Math.abs(k))}
function cameraCoordinates(x,y,z){const a=x-camFrom[0],b=y-camFrom[1],c=z-camFrom[2];return [a*r[0]+c*r[2],a*u[0]+b*u[1]+c*u[2],a*f[0]+b*f[1]+c*f[2]]}
function makeField(meta,lo,hi,sc,col){
 if(meta.version!==2)throw Error('Unsupported SOG encoding');
 const map=new Map(),step=2,voxel=.115,key=(a,b,c)=>a+','+b+','+c;let read=0;
 for(let i=0;i<meta.count;i+=step){
  const o=i*4;
  if(lo[o+3]!==255||hi[o+3]!==255||sc[o+3]!==255)continue;
  const p=[0,1,2].map(a=>decodeAxis(lo[o+a],hi[o+a],meta.means.mins[a],meta.means.maxs[a]));
  const x=-p[0],y=-p[1],z=p[2],alpha=col[o+3]/255;
  if(!Number.isFinite(x+y+z)||alpha<.17||y<.65||y>8||z<23||z>45||x< -5||x>18)continue;
  const c=cameraCoordinates(x,y,z);if(c[2]<.9||c[2]>25||Math.abs(c[0])>c[2]*1.25||Math.abs(c[1])>c[2]*.41)continue;
  const logs=[meta.scales.codebook[sc[o]],meta.scales.codebook[sc[o+1]],meta.scales.codebook[sc[o+2]]],max=Math.max(...logs),min=Math.min(...logs),size=Math.exp(max);
  if(!Number.isFinite(size)||size>.55||size<.0006)continue;
  read++;const ijk=[Math.floor(x/voxel),Math.floor(y/voxel),Math.floor(z/voxel)],k=key(...ijk);let q=map.get(k);
  if(!q){q={x,y,z,ijk,n:0,a:0,s:0,anis:0,seed:hash(i,3),sample:i,nearest:Infinity};map.set(k,q)}
  q.n++;q.lum=(q.lum||0)+clamp(.5+.28209479*(.2126*meta.sh0.codebook[col[o]]+.7152*meta.sh0.codebook[col[o+1]]+.0722*meta.sh0.codebook[col[o+2]]),0,1);q.a+=alpha;q.s+=size;q.anis+=Math.min(5,max-min);
  const cx=(ijk[0]+.5)*voxel,cy=(ijk[1]+.5)*voxel,cz=(ijk[2]+.5)*voxel,d=(x-cx)**2+(y-cy)**2+(z-cz)**2;
  if(d<q.nearest){q.nearest=d;q.x=x;q.y=y;q.z=z;q.sample=i}
 }
 if(read<500||map.size<60)throw Error('Too few decoded scan samples in this view');
 const all=[...map.values()];for(const q of all){q.a/=q.n;q.lum/=q.n;q.s/=q.n;q.anis/=q.n;q.weight=clamp(Math.log1p(q.n)/3.4,.13,1);q.phase=hash(q.sample,7)*TAU;q.neighbors=[]}
 points=all.filter(q=>q.n>=2||q.seed>.58).sort((a,b)=>b.weight-a.weight||a.seed-b.seed).slice(0,14500);
 const keep=new Map(points.map((p,i)=>[key(...p.ijk),i]));edges=[];
 for(let i=0;i<points.length;i++){
  const a=points[i],candidates=[];
  for(let dz=-2;dz<=2;dz++)for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
   if(!dx&&!dy&&!dz)continue;const j=keep.get(key(a.ijk[0]+dx,a.ijk[1]+dy,a.ijk[2]+dz));if(j===undefined||j===i)continue;
   const b=points[j],d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);if(d>.27||d<.025)continue;candidates.push([j,d])
  }
  candidates.sort((a,b)=>a[1]-b[1]);a.neighbors=candidates.slice(0,4);
  for(const [j,d] of a.neighbors)if(j>i&&hash(a.sample,points[j].sample)>.47)edges.push({a:i,b:j,d})
 }
 // Shortest-path distances over the observed spatial neighbourhood.
 const candidates=points.map((p,i)=>({p,i})).filter(({p})=>p.y<1.6&&p.n>=3);
 const root=(candidates.sort((a,b)=>Math.abs(a.p.z-32)+Math.abs(a.p.x-3)-Math.abs(b.p.z-32)-Math.abs(b.p.x-3))[0]||{i:0}).i;
 const dist=new Float32Array(points.length);dist.fill(Infinity);dist[root]=0;const queue=[[root,0]];
 for(let head=0;head<queue.length&&head<points.length*12;head++){
  const [i,d]=queue[head];if(d>dist[i]+1e-4)continue;
  for(const [j,l] of points[i].neighbors){const n=d+l/(.5+points[j].weight);if(n+1e-4<dist[j]){dist[j]=n;queue.push([j,n])}}
 }
 const rootPoint=points[root];for(let i=0;i<points.length;i++){const q=points[i];q.radial=Math.hypot(q.x-rootPoint.x,(q.y-rootPoint.y)*.8,q.z-rootPoint.z);q.path=Number.isFinite(dist[i])?dist[i]:q.radial+1.2;q.connected=Number.isFinite(dist[i])}
 score=compose(points,r,voxel);instrument=new Instrument(score);Object.assign(state,{samples:read,nodes:points.length,edges:edges.length,sourceCount:meta.count,events:score.events.length,covered:score.covered});
 $('data').textContent=read.toLocaleString('en-GB')+' sampled Gaussians / '+points.length.toLocaleString('en-GB')+' occupied cells / '+score.events.length+' audiovisual events';
}
async function loadData(url){
 const meta=await (await fetchOK(url)).json(),base=new URL('.',url),paths=[...meta.means.files,...meta.scales.files,...meta.sh0.files];
 if(paths.length!==4)throw Error('Unexpected SOG texture layout');
 status('Decoding captured Gaussian positions, scale and opacity…');
 const data=await Promise.all(paths.map(p=>pixels(new URL(p,base))));
 if(data.some(d=>d.length<meta.count*4))throw Error('Incomplete Gaussian texture');makeField(meta,...data)
}
function resize(){
 const rect=stage.getBoundingClientRect();w=Math.max(1,rect.width);h=Math.max(1,rect.height);dpr=Math.min(devicePixelRatio||1,2);
 marks.width=Math.round(w*dpr);marks.height=Math.round(h*dpr);
 if(app){device.maxPixelRatio=Math.min(dpr,2,1440/h);app.resizeCanvas(Math.round(w),Math.round(h));app.renderNextFrame=true}
}
function projection(p){v.set(p.x,p.y,p.z);camera.camera.worldToScreen(v,screen);return [screen.x,screen.y,cameraCoordinates(p.x,p.y,p.z)[2]]}
function cameraAt(time){const q=smooth(time/60);camera.setPosition(...camFrom.map((v,i)=>mix(v,camTo[i],q)));camera.lookAt(...target);camera.camera.fov=mix(29,26.5,q);app.renderNextFrame=true}
function rgba(c,a){return 'rgba('+c+','+clamp(a,0,1).toFixed(3)+')'}
function glow(x,y,r,c,a){const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,rgba(c,a));g.addColorStop(.21,rgba(c,a*.27));g.addColorStop(1,rgba(c,0));ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2)}
function line(a,b,c,alpha,width=.7){ctx.strokeStyle=rgba(c,alpha);ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke()}
function visible(p){return p.visible&&p.screen[2]<=p.front+.32}
function glyph(x,y,size,shape,c,alpha){
 ctx.strokeStyle=rgba(c,alpha);ctx.lineWidth=.8;ctx.beginPath();
 if(shape===0)ctx.arc(x,y,size,0,TAU);
 else if(shape===1){ctx.moveTo(x,y-size);ctx.lineTo(x+size*.87,y+size*.5);ctx.lineTo(x-size*.87,y+size*.5);ctx.closePath()}
 else ctx.rect(x-size*.76,y-size*.76,size*1.52,size*1.52);
 ctx.stroke()
}
function renderField(){
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 ctx.globalCompositeOperation='lighter';
 const env=smooth(t/3)*(1-smooth((t-54)/6));
 const gridW=Math.ceil(w/6)+1,gridH=Math.ceil(h/6)+1,depth=new Float32Array(gridW*gridH);depth.fill(Infinity);
 for(const p of points){p.screen=projection(p);const [x,y,z]=p.screen;p.visible=z>.1&&x>=0&&x<w&&y>=0&&y<h;p.e=0;
  if(p.visible){p.di=Math.floor(y/6)*gridW+Math.floor(x/6);depth[p.di]=Math.min(depth[p.di],z)}}
 for(const p of points)p.front=depth[p.di];
 const active=score.events.filter(e=>e.time<=t&&t<=e.time+e.duration);
 for(const e of active){
  const k=energy(e,t)*env,c=palette[e.shape],age=t-e.time;if(k<.005)continue;
  // Dense micro-geometries are attached to measured surface samples, not placed at random.
  const stride=Math.max(1,Math.floor(e.members.length/360));
  const v=[];
  for(let j=0;j<e.members.length;j+=stride){
   const p=e.members[j];if(!visible(p))continue;const [x,y]=p.screen;
   p.e=Math.max(p.e,k);const weight=.35+.65*p.weight,alpha=k*weight*(.55+.45*p.a),size=clamp(.65+Math.sqrt(p.n)*.20,.8,2.5);
   ctx.fillStyle=rgba(c,alpha);ctx.fillRect(x-size/2,y-size/2,size,size);
   if(p.seed>.86){const rad=1.4+Math.min(3,p.s*34);glyph(x,y,rad,e.shape,c,alpha*.87)}
   if(p.seed>.985)glow(x,y,5+Math.sqrt(e.area)*6,c,alpha*.19);
   if(p.seed>.91)v.push(p)
  }
  // A single measured event creates both the local marker and its corresponding note.
  // Choose a visible representative rather than putting a callout behind a facade.
  const p=visible(e.anchor)?e.anchor:v.reduce((a,b)=>!a||b.weight>a.weight?b:a,null);
  if(p){
   const [x,y]=p.screen,sz=clamp(5+Math.sqrt(e.area)*6,6,25),reveal=smooth(age/.3);
   glyph(x,y,sz*reveal,e.shape,c,k*.92);
   if(age<1.8){glyph(x,y,sz*(1+age*.8),e.shape,c,k*.42*(1-age/1.8));glow(x,y,sz*2.5,c,k*.18)}
   // Nearby occupied surface cells provide short, physically anchored traces.
   for(const [idx] of p.neighbors){const b=points[idx];if(visible(b)&&Math.hypot(x-b.screen[0],y-b.screen[1])<70)line(p.screen,b.screen,c,k*.58,.65)}
   // Tiny annotation, only at one of the measured events in each cross-section.
   if(e.band===1&&k>.24){
    const labelX=x+sz+12,labelY=y-sz*.55;
    line([x+sz,y],[labelX-3,labelY],c,k*.56,.65);
    ctx.fillStyle=rgba(c,k*.78);ctx.font='8px ui-monospace,monospace';
    ctx.fillText(e.area.toFixed(2)+' u² / '+e.midi,labelX,labelY);
   }
  }
 }
 // Existing adjacency is only illuminated by the same active measurement events.
 for(const e of edges){const a=points[e.a],b=points[e.b],k=Math.min(a.e,b.e);if(k<.13||!visible(a)||!visible(b))continue;if(Math.hypot(a.screen[0]-b.screen[0],a.screen[1]-b.screen[1])>32)continue;line(a.screen,b.screen,'180,216,208',k*.36,.58)}
 // A very quiet persistent field of surface measurements holds the visual composition together.
 for(let i=0;i<points.length;i+=4){const p=points[i];if(!visible(p)||p.e>.2)continue;const [x,y]=p.screen;ctx.fillStyle=rgba('172,196,190',env*(.055+.095*p.weight));ctx.fillRect(x,y,.8,.8)}
 ctx.globalCompositeOperation='source-over';
 state.activeEvents=active.length;instrument.tick(t);
}
async function sound(){if(!instrument)return;const on=await instrument.toggle(t);$('sound').textContent=on?'Sound on':'Sound off'}
function asset(url){return new Promise((resolve,reject)=>{const a=new pc.Asset('street fragment','gsplat',{url});const timer=setTimeout(()=>reject(Error('Photographic tile loading timed out')),60000);a.on('error',e=>{clearTimeout(timer);reject(e)});a.ready(()=>{clearTimeout(timer);resolve(a)});app.assets.add(a);app.assets.load(a)})}
async function init(){
 device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_AUTO);app.scene.gsplat.radialSorting=true;app.scene.gsplat.splatBudget=0;
 camera=new pc.Entity('side-on camera');camera.addComponent('camera',{clearColor:new pc.Color(.035,.045,.052),fov:29,nearClip:.08,farClip:160,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(camera);resize();cameraAt(0);app.autoRender=false;app.start();new ResizeObserver(resize).observe(stage);
 let a,url=SOURCE;try{a=await asset(url)}catch(e){url=FALLBACK;a=await asset(url)}
 const splat=new pc.Entity('photographic scene');splat.addComponent('gsplat',{asset:a,unified:true});splat.setLocalEulerAngles(0,0,180);app.root.addChild(splat);
 status('Reading the same captured Gaussian tile…');await loadData(url);app.renderNextFrame=true;ready=true;state.ready=true;$('loading').hidden=true;$('play').hidden=false;$('black').style.opacity='.12';
 if(new URLSearchParams(location.search).has('test'))begin(false);requestAnimationFrame(loop)
}
async function begin(withSound){if(!ready||playing||finished)return;$('play').hidden=true;if(withSound)try{await sound()}catch(e){$('sound').textContent='Sound unavailable'}playing=true;started=performance.now();last=0;}
function loop(now){
 requestAnimationFrame(loop);if(!playing||!ready||document.hidden)return;
 try{t=Math.min(60,(now-started)/1000);cameraAt(t);
 if(now-last>=30){last=now;renderField();state.frames++;$('time').textContent='00:'+String(Math.min(59,Math.floor(t))).padStart(2,'0');$('bar').style.width=t/60*100+'%';$('black').style.opacity=String(Math.max(1-smooth(t/2.5),smooth((t-55)/5)))}
 if(t>=60){playing=false;finished=true;$('time').textContent='01:00';$('replay').hidden=false;instrument?.finish()}
 }catch(e){fail(e)}
}
$('start').onclick=()=>begin(true);$('silent').onclick=()=>begin(false);$('sound').onclick=()=>sound().catch(console.warn);$('retry').onclick=$('replay').onclick=()=>location.reload();
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){window.pausedAt=performance.now();if(instrument?.audio?.ac.state==='running'){window.resumeSound=true;instrument.audio.ac.suspend()}}else if(window.pausedAt&&playing){started+=performance.now()-window.pausedAt;window.pausedAt=0;if(window.resumeSound){instrument?.audio?.ac.resume();window.resumeSound=false}}});
window.addEventListener('unhandledrejection',e=>{if(!ready)fail(e.reason)});init().catch(fail);