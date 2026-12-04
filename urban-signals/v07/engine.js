import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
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
  q.n++;q.a+=alpha;q.s+=size;q.anis+=Math.min(5,max-min);
  const cx=(ijk[0]+.5)*voxel,cy=(ijk[1]+.5)*voxel,cz=(ijk[2]+.5)*voxel,d=(x-cx)**2+(y-cy)**2+(z-cz)**2;
  if(d<q.nearest){q.nearest=d;q.x=x;q.y=y;q.z=z;q.sample=i}
 }
 if(read<500||map.size<60)throw Error('Too few decoded scan samples in this view');
 const all=[...map.values()];for(const q of all){q.a/=q.n;q.s/=q.n;q.anis/=q.n;q.weight=clamp(Math.log1p(q.n)/3.4,.13,1);q.phase=hash(q.sample,7)*TAU;q.neighbors=[]}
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
 Object.assign(state,{samples:read,nodes:points.length,edges:edges.length,sourceCount:meta.count});
 $('data').textContent=read.toLocaleString('en-GB')+' sampled Gaussians / '+points.length.toLocaleString('en-GB')+' occupied cells';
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
function projection(p){v.set(p.x,p.y,p.z);camera.camera.worldToScreen(v,screen);return [screen.x,screen.y,screen.z]}
function cameraAt(time){const q=smooth(time/60);camera.setPosition(...camFrom.map((v,i)=>mix(v,camTo[i],q)));camera.lookAt(...target);camera.camera.fov=mix(29,26.5,q);app.renderNextFrame=true}
const rgb=['164,221,222','235,198,103','191,223,170','223,157,128','186,197,239'];
function color(p){return p.y<1.35?rgb[3]:p.anis>2.6?rgb[0]:p.weight>.65?rgb[1]:p.y>3.8?rgb[2]:rgb[4]}
function rgba(c,a){return 'rgba('+c+','+clamp(a,0,1).toFixed(3)+')'}
function glow(x,y,r,c,a){const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,rgba(c,a));g.addColorStop(.24,rgba(c,a*.23));g.addColorStop(1,rgba(c,0));ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2)}
function line(a,b,c,alpha,width){ctx.strokeStyle=rgba(c,alpha);ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke()}
function renderField(){
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.globalCompositeOperation='lighter';
 const intro=smooth((t-3)/12),network=smooth((t-14)/13),climax=smooth((t-28)/12)*(1-smooth((t-49)/9)),env=intro*(1-smooth((t-52)/8));
 const gridW=Math.ceil(w/7)+1,gridH=Math.ceil(h/7)+1,depth=new Float32Array(gridW*gridH);depth.fill(Infinity);
 for(const p of points){p.screen=projection(p);const [x,y,z]=p.screen;p.visible=z>0&&x>=0&&x<w&&y>=0&&y<h;if(p.visible){p.di=Math.floor(y/7)*gridW+Math.floor(x/7);depth[p.di]=Math.min(depth[p.di],z)}}
 const wave=(t-11)*.65,second=(t-33)*.9;let active=0,sum=0;
 for(const p of points){
  if(!p.visible||p.screen[2]>depth[p.di]+.55){p.energy=0;continue}
  const [x,y,z]=p.screen,dist=p.connected?p.path:p.radial+1.2;
  const band=Math.exp(-(((dist-wave)/1.2)**2)),band2=Math.exp(-(((p.radial-second)/1.6)**2));
  const flick=.5+.5*Math.sin(p.phase+t*.75+p.y*.45),surface=clamp((p.weight*.8+p.a*.2)*(.5+p.anis*.1),.06,1);
  let strength=env*surface*(.09+.24*flick+.55*band*network+.66*band2*climax);p.energy=strength;if(strength<.045)continue;const c=color(p);
  const radius=clamp(.5+Math.sqrt(p.n)*.12,.6,1.55);ctx.fillStyle=rgba(c,strength*.88);ctx.fillRect(x-radius/2,y-radius/2,radius,radius);
  if(p.seed>.965&&strength>.20){const rr=1.2+clamp(p.s*14,0,2.6);ctx.strokeStyle=rgba(c,strength*.55);ctx.lineWidth=.55;ctx.beginPath();ctx.moveTo(x-rr,y);ctx.lineTo(x+rr,y);ctx.moveTo(x,y-rr);ctx.lineTo(x,y+rr);ctx.stroke();if(band2>.7&&p.seed>.99){ctx.beginPath();ctx.arc(x,y,rr*2.8,0,TAU);ctx.stroke()}}
  if(p.seed>.991&&strength>.32){glow(x,y,7+strength*17,c,strength*.16);active++;sum+=p.weight}
 }
 for(const e of edges){const a=points[e.a],b=points[e.b];if(!a.energy||!b.energy)continue;const q=Math.min(a.energy,b.energy)*network;if(q<.17||Math.hypot(a.screen[0]-b.screen[0],a.screen[1]-b.screen[1])>24)continue;line(a.screen,b.screen,color(a),q*.55,.55)}
 if(climax>.02)for(let i=0;i<points.length;i+=7){const p=points[i];if(!p.energy||p.energy<.24||p.seed<.95)continue;const [x,y]=p.screen,phase=(t*.20+p.seed)%1,rad=3+phase*13;ctx.strokeStyle=rgba(color(p),climax*p.energy*(1-phase)*.4);ctx.lineWidth=.6;ctx.beginPath();ctx.arc(x,y,rad,0,TAU);ctx.stroke()}
 ctx.globalCompositeOperation='source-over';if(audio)updateAudio(active,sum)
}
function note(midi,amp,when){
 const ac=audio.ac,o=ac.createOscillator(),partial=ac.createOscillator(),pg=ac.createGain(),g=ac.createGain(),pan=ac.createStereoPanner(),freq=440*2**((midi-69)/12);
 o.type='sine';o.frequency.value=freq;partial.type='sine';partial.frequency.value=freq*2.003;pg.gain.value=.09;o.connect(g);partial.connect(pg);pg.connect(g);g.connect(pan);pan.connect(audio.bus);pan.pan.value=Math.sin(midi*2.7)*.55;
 g.gain.setValueAtTime(.0001,when);g.gain.exponentialRampToValueAtTime(amp,when+.08);g.gain.exponentialRampToValueAtTime(.0001,when+4.8);o.start(when);partial.start(when);o.stop(when+5);partial.stop(when+5);o.onended=()=>{o.disconnect();partial.disconnect();pg.disconnect();g.disconnect();pan.disconnect()}
}
async function sound(){
 if(audio){if(audio.ac.state==='running'){await audio.ac.suspend();$('sound').textContent='Sound off'}else{await audio.ac.resume();$('sound').textContent='Sound on'}return}
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
 const ac=new AC(),bus=ac.createGain(),master=ac.createGain(),reverb=ac.createConvolver(),wet=ac.createGain(),pad=ac.createGain(),filter=ac.createBiquadFilter();
 bus.gain.value=.45;master.gain.value=.0001;wet.gain.value=.42;pad.gain.value=.16;filter.type='lowpass';filter.frequency.value=500;
 const ir=ac.createBuffer(2,Math.floor(ac.sampleRate*4),ac.sampleRate);for(let c=0;c<2;c++){const x=ir.getChannelData(c);for(let i=0;i<x.length;i++){const u=i/x.length;x[i]=(hash(i,c)*2-1)*Math.pow(1-u,3.5)*Math.min(1,u*60)}}
 reverb.buffer=ir;bus.connect(master);bus.connect(reverb);reverb.connect(wet);wet.connect(master);master.connect(ac.destination);pad.connect(filter);filter.connect(bus);
 const chords=[[38,50,57,60,64],[34,50,57,60,65],[41,53,60,64,67],[38,50,57,60,64]],voices=[];
 for(let i=0;i<5;i++){const o=ac.createOscillator(),g=ac.createGain();o.type='sine';o.frequency.value=440*2**((chords[0][i]-69)/12);g.gain.value=i===0?.28:.11;o.connect(g);g.connect(pad);o.start();voices.push(o)}
 audio={ac,bus,master,pad,filter,voices,chords,section:-1};await ac.resume();$('sound').textContent='Sound on'
}
function updateAudio(active,energy){
 if(!audio||audio.ac.state!=='running')return;const a=audio,now=a.ac.currentTime,section=Math.min(3,Math.floor(t/15));
 a.master.gain.setTargetAtTime(.7*smooth(t/5)*(1-smooth((t-54)/6)),now,.3);
 if(section!==a.section){a.section=section;a.voices.forEach((o,i)=>o.frequency.setTargetAtTime(440*2**((a.chords[section][i]-69)/12),now,2.5))}
 a.filter.frequency.setTargetAtTime(350+Math.min(1100,active*25+energy*20),now,.65);
 const slot=Math.floor(t/2.7);
 if(slot!==lastTone&&t>5&&t<54){lastTone=slot;const visible=points.filter(p=>p.energy>.24);if(visible.length){const p=visible[Math.floor(hash(slot,9)*visible.length)],m=a.chords[section][Math.floor(p.weight*4)]+12+(p.y>3?12:0);note(m,.045+p.a*.025,now)}}
}
function asset(url){return new Promise((resolve,reject)=>{const a=new pc.Asset('street fragment','gsplat',{url});const timer=setTimeout(()=>reject(Error('Photographic tile loading timed out')),60000);a.on('error',e=>{clearTimeout(timer);reject(e)});a.ready(()=>{clearTimeout(timer);resolve(a)});app.assets.add(a);app.assets.load(a)})}
async function init(){
 device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_AUTO);app.scene.gsplat.radialSorting=true;app.scene.gsplat.splatBudget=0;
 camera=new pc.Entity('side-on camera');camera.addComponent('camera',{clearColor:new pc.Color(.035,.045,.052),fov:29,nearClip:.08,farClip:160,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(camera);resize();cameraAt(0);app.autoRender=true;app.start();new ResizeObserver(resize).observe(stage);
 let a,url=SOURCE;try{a=await asset(url)}catch(e){url=FALLBACK;a=await asset(url)}
 const splat=new pc.Entity('photographic scene');splat.addComponent('gsplat',{asset:a,unified:true});splat.setLocalEulerAngles(0,0,180);app.root.addChild(splat);
 status('Reading the same captured Gaussian tile…');await loadData(url);ready=true;state.ready=true;$('loading').hidden=true;$('play').hidden=false;$('black').style.opacity='.12';
 if(new URLSearchParams(location.search).has('test'))begin(false);requestAnimationFrame(loop)
}
async function begin(withSound){if(!ready||playing||finished)return;$('play').hidden=true;playing=true;started=performance.now();last=0;if(withSound)try{await sound()}catch(e){$('sound').textContent='Sound unavailable'}}
function loop(now){
 requestAnimationFrame(loop);if(!playing||!ready||document.hidden)return;
 try{t=Math.min(60,(now-started)/1000);cameraAt(t);
 if(now-last>=30){last=now;renderField();state.frames++;$('time').textContent='00:'+String(Math.min(59,Math.floor(t))).padStart(2,'0');$('bar').style.width=t/60*100+'%';$('black').style.opacity=String(Math.max(1-smooth(t/2.5),smooth((t-55)/5)))}
 if(t>=60){playing=false;finished=true;$('time').textContent='01:00';$('replay').hidden=false;if(audio)audio.master.gain.setTargetAtTime(0,audio.ac.currentTime,.25)}
 }catch(e){fail(e)}
}
$('start').onclick=()=>begin(true);$('silent').onclick=()=>begin(false);$('sound').onclick=()=>sound().catch(console.warn);$('retry').onclick=$('replay').onclick=()=>location.reload();
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){window.pausedAt=performance.now();if(audio?.ac.state==='running'){window.resumeSound=true;audio.ac.suspend()}}else if(window.pausedAt&&playing){started+=performance.now()-window.pausedAt;window.pausedAt=0;if(window.resumeSound){audio?.ac.resume();window.resumeSound=false}}});
window.addEventListener('unhandledrejection',e=>{if(!ready)fail(e.reason)});init().catch(fail);