'use strict';
const $ = id => document.getElementById(id);
const video = $('film'), stage = $('installation');
const screenCanvas = document.querySelector('canvas');
const ctx = screenCanvas.getContext('2d',{alpha:false});
const media = new URL('../v.01/media/',document.currentScript.src);
const files = {}, key = 'lifeafterlogic.left-the-frame.03';
let world = firstAudience();
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if(saved && Array.isArray(saved.cast) && saved.cast.every(a=>Object.hasOwn(prints,a.kind)) && saved.film>=0 && saved.film<reelLength && Number.isFinite(saved.time)) world=saved;
} catch {}
function save() {
  try { localStorage.setItem(key,JSON.stringify(world)); } catch {}
}
let width, height, unit, center, ratio, narrow, offset=0, destination=0;
let ready=false, playing=true, previous=0, lastSave=0, lastTap=0;
// Refine the transparent photographic mattes once, retaining their original grain.
const atlasPixels=new Map(), sampleCache=new Map(), registrations=new Map();
const capture=document.createElement('canvas');
capture.width=624;capture.height=528;
const cc=capture.getContext('2d',{willReadFrequently:true});
let videoPixels=null, captureTime=-1;
function cleanAtlas(name){
  const img=files[name],c=document.createElement('canvas');
  c.width=img.width;c.height=img.height;
  const q=c.getContext('2d',{willReadFrequently:true});q.drawImage(img,0,0);
  const im=q.getImageData(0,0,c.width,c.height),d=im.data,src=new Uint8ClampedArray(d);
  const [cols,rows]=prints[name],sw=c.width/cols,sh=c.height/rows;
  // Work per pose, measuring distance to the original transparent silhouette.
  // This removes opaque grey background slivers as well as the translucent halo.
  const W=c.width,H=c.height,dist=new Float32Array(W*H),INF=1e4;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const j=y*W+x;
    const localX=x%sw,localY=y%sh;
    dist[j]=(src[j*4+3]<160||localX<1||localX>=sw-1||localY<1||localY>=sh-1)?0:INF;
  }
  for(let y=1;y<H;y++)for(let x=1;x<W-1;x++){const j=y*W+x;dist[j]=Math.min(dist[j],dist[j-1]+1,dist[j-W]+1,dist[j-W-1]+1.414,dist[j-W+1]+1.414);}
  for(let y=H-2;y>=0;y--)for(let x=W-2;x>=1;x--){const j=y*W+x;dist[j]=Math.min(dist[j],dist[j+1]+1,dist[j+W]+1,dist[j+W-1]+1.414,dist[j+W+1]+1.414);}
  const trim=clamp(sh*.008,1.35,3.1);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const j=y*W+x,k=j*4,a=src[k+3];
    if(!a)continue;
    const coverage=ease((dist[j]-trim+.8)/1.5);
    d[k+3]=Math.round(a*coverage);
    if(!d[k+3])continue;
    // Pull colour from the interior along the matte normal to remove pale spill.
    let best=j,bd=dist[j];
    if(bd<trim+3){
      for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
        const xx=x+dx,yy=y+dy;
        if(xx<0||xx>=W||yy<0||yy>=H||Math.floor(xx/sw)!==Math.floor(x/sw)||Math.floor(yy/sh)!==Math.floor(y/sh))continue;
        const n=yy*W+xx,s=dist[n]-.19*Math.hypot(dx,dy);
        if(s>bd){bd=s;best=n;}
      }
    }
    const l=(i)=>.299*src[i*4]+.587*src[i*4+1]+.114*src[i*4+2];
    const value=mix(l(best),l(j),ease((dist[j]-trim)/3));
    d[k]=d[k+1]=d[k+2]=value;
  }
  q.putImageData(im,0,0);
  atlasPixels.set(name,{d:src,w:W,h:H});
  files[name]=c;
}
function updateCapture(){
  if(video.readyState<2||Math.floor(video.currentTime*10)===captureTime)return;
  try{
    cc.drawImage(video,0,0,capture.width,capture.height);
    videoPixels=cc.getImageData(0,0,capture.width,capture.height).data;
    captureTime=Math.floor(video.currentTime*10);
  }catch{videoPixels=null;}
}
function samples(name,frame,cols,rows){
  const key=name+':'+frame;if(sampleCache.has(key))return sampleCache.get(key);
  const im=atlasPixels.get(name);if(!im)return [];
  const sw=im.w/cols,sh=im.h/rows,ox=(frame%cols)*sw,oy=Math.floor(frame/cols)*sh,pts=[];
  for(let j=1;j<15;j++)for(let i=1;i<10;i++){
    const u=i/10,v=j/15,k=(Math.floor(oy+v*sh)*im.w+Math.floor(ox+u*sw))*4;
    if(im.d[k+3]>235)pts.push([u,v,.299*im.d[k]+.587*im.d[k+1]+.114*im.d[k+2]]);
  }
  sampleCache.set(key,pts);return pts;
}
// Local luminance correlation follows the actual film while the subject is still visible.
// Bounded offsets and confidence gating keep busy backgrounds from pulling the matte away.
function register(a,name,frame,cols,rows,w,base,facing){
  let r=registrations.get(a.id)||{x:0,y:0,t:-1};
  if(a.track==null){
    if(a.departTime!=null){
      const fade=1-ease((world.time-a.departTime)/1.4);
      return [r.x*fade,r.y*fade];
    }
    registrations.delete(a.id);return [0,0];
  }
  if(!videoPixels||r.t===captureTime)return [r.x,r.y];
  r.t=captureTime;
  const W=capture.width,H=capture.height,pts=samples(name,frame,cols,rows),px=(a.x+edge)*W/(2*edge),py=(a.y+.5)*H;
  function score(dx,dy){
    let A=0,B=0,AA=0,BB=0,AB=0,n=0;
    for(const [u,v,l] of pts){
      const X=Math.round(px+(u-.5)*w*a.dir*facing*W/(2*edge)+dx);
      const Y=Math.round(py+(v-base)*a.size*H+dy);
      if(X<2||X>=W-2||Y<2||Y>=H-2)continue;
      const k=(Y*W+X)*4,b=.299*videoPixels[k]+.587*videoPixels[k+1]+.114*videoPixels[k+2];
      A+=l;B+=b;AA+=l*l;BB+=b*b;AB+=l*b;n++;
    }
    if(n<18)return -1;
    const denom=Math.sqrt(Math.max(0,(AA-A*A/n)*(BB-B*B/n)));
    return denom>100?(AB-A*B/n)/denom-.0025*(dx*dx+dy*dy):-1;
  }
  let best=score(0,0),bx=0,by=0,zero=best;
  for(let dy=-4;dy<=4;dy+=2)for(let dx=-6;dx<=6;dx+=2){
    const s=score(dx,dy);if(s>best){best=s;bx=dx;by=dy;}
  }
  if(best>.49&&best-zero>.018){
    r.x=mix(r.x,bx*2*edge/W,.34);r.y=mix(r.y,by/H,.34);
  }
  registrations.set(a.id,r);return [r.x,r.y];
}
const grain = document.createElement('canvas');
grain.width=grain.height=230;
const g=grain.getContext('2d');
const pixels=g.createImageData(230,230);
for (let i=0; i<pixels.data.length; i+=4) {
  pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=Math.random()*255;
  pixels.data[i+3]=255;
}
g.putImageData(pixels,0,0);
const grainPattern=ctx.createPattern(grain,'repeat');
function resize() {
  width=stage.clientWidth;
  height=stage.clientHeight;
  ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(3600000/(width*height)));
  screenCanvas.width=Math.round(width*ratio);
  screenCanvas.height=Math.round(height*ratio);
  narrow=clamp((1.27-width/height)*1.8,0,1);
  unit=Math.min(height*.536,width*mix(.316,.49,narrow));
  center=height*mix(.464,.429,narrow);
  if (ready) render();
}
function glow(x,y,rx,ry,opacity,shade='255,255,255') {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(rx,ry);
  const light=ctx.createRadialGradient(0,0,0,0,0,1);
  light.addColorStop(0,'rgba('+shade+','+opacity+')');
  light.addColorStop(.45,'rgba('+shade+','+opacity*.38+')');
  light.addColorStop(1,'rgba('+shade+',0)');
  ctx.fillStyle=light;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();
}
function outside() {
  ctx.beginPath();
  ctx.rect(-10000,-10000,20000,20000);
  ctx.rect(-edge,-.5,edge*2,1);
  ctx.clip('evenodd');
}
function film() {
  ctx.save();
  const flicker = .988+.012*Math.sin(30*world.time);
  glow(0,0,1.36,1.08,.063*flicker);
  ctx.shadowColor='#ffffff24';
  ctx.shadowBlur=unit*ratio*.048;
  ctx.fillStyle='#bbb';
  ctx.fillRect(-edge,-.5,2*edge,1);
  ctx.shadowBlur=0;
  ctx.globalAlpha=flicker;
  // Never expose a decoded frame from a later scene, even during a seek.
  ctx.drawImage(video.readyState>=2 && video.currentTime<12 && !video.seeking ? video : files.opening,-edge,-.5,2*edge,1);
  const vignette=ctx.createRadialGradient(0,0,.25,0,0,.78);
  vignette.addColorStop(0,'#0000');
  vignette.addColorStop(1,'#0005');
  ctx.fillStyle=vignette;
  ctx.fillRect(-edge,-.5,2*edge,1);
  ctx.restore();
}
function character(a){
  if(!Object.hasOwn(prints,a.kind))return;
  const {dir,size,kind}=a;
  let x=a.x,y=a.y;
  if(size<=0||Math.abs(x-offset)>width/unit/2+size)return;
  const [cols,rows,base,facing]=prints[kind],img=files[kind];
  const frame=((Math.floor(a.cycle*cols*rows)%(cols*rows))+cols*rows)%(cols*rows);
  const sw=img.width/cols,sh=img.height/rows,w=size*sw/sh;
  const sx=(frame%cols)*sw,sy=Math.floor(frame/cols)*sh;
  if(a.track!=null||world.time-a.departTime<1.4){
    const [dx,dy]=register(a,kind,frame,cols,rows,w,base,facing);x+=dx;y+=dy;
  }else registrations.delete(a.id);
  ctx.save();
  // A strict edge mask: no cutout pixels ever appear over the real photograph.
  ctx.beginPath();
  ctx.rect(dir>0?edge:-10000,-10000,10000-edge,20000);
  ctx.clip();
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.globalAlpha=1;
  ctx.translate(x,y);ctx.scale(dir*facing,1);
  // Preserve sharp individual source poses; avoid translucent double limbs.
  ctx.drawImage(img,sx,sy,sw,sh,-w/2,-size*base,w,size);
  ctx.restore();
}
function render() {
  updateCapture();
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.fillStyle='#080808';
  ctx.fillRect(0,0,width,height);
  ctx.save();
  ctx.translate(width/2-offset*unit,center);
  ctx.scale(unit,unit);
  film();
  const near=world.cast.filter(a=>Math.abs(a.x-offset)<width/unit/2+1.1).sort((a,b)=>a.y-b.y);
  for(const a of near)character(a);
  ctx.restore();
  const t=Math.floor(world.time*16);
  ctx.save();
  ctx.translate(-t*53%230,-t*89%230);
  ctx.globalAlpha=.014;
  ctx.fillStyle=grainPattern;
  ctx.fillRect(0,0,width+230,height+230);
  ctx.restore();
  const total=world.cast.filter(a=>a.track==null).length;
  const count=String(total).padStart(2,'0');
  if ($('number').textContent!==count) $('number').textContent=count;
  $('home').hidden=Math.abs(destination)<.02;
}
function tick(now) {
  requestAnimationFrame(tick);
  if (!ready || document.hidden || now-previous<1000/60) return;
  const dt=Math.min(.1,(now-previous)/1000);
  previous=now;
  const running=playing && !video.paused && !video.seeking && video.readyState>=2;
  if (running) {
    // Stop before the first montage cut. The source file is shared, but this edition only plays its first shot.
    if(video.currentTime>=11.88){step(world,dt,11.88);video.currentTime=0;}
    else step(world,dt,video.currentTime);
    if (world.time-lastSave>5) { save(); lastSave=world.time; }
  }
  const pan=Math.abs(destination-offset)>.0001;
  offset=pan ? mix(offset,destination,1-Math.exp(-13*dt)) : destination;
  if ((running&&!video.seeking)||pan) render();
}
function label(button,text,tip,path) {
  button.setAttribute('aria-label',text);
  button.title=text+' ('+tip+')';
  button.querySelector('path').setAttribute('d',path);
}
async function playback(on) {
  playing=on;
  $('start').hidden=true;
  if (on) {
    try { await video.play(); }
    catch (e) {
      if (e.name==='AbortError') return;
      playing=false;
      $('start').hidden=false;
    }
  } else { video.pause(); if(ready) save(); }
  label($('pause'),playing?'Pause':'Play','Space',playing?'M8 5v14M16 5v14':'M6 4v16l13-8z');
}
function notice(text) {
  $('notice').textContent=text;
  $('notice').hidden=false;
}
async function load() {
  try {
    await Promise.all([...Object.keys(prints),'opening'].map(name=>{
      const img=files[name]=new Image();
      img.src = new URL(name+'.webp',media);
      return img.decode();
    }));
    for(const name of Object.keys(prints))cleanAtlas(name);
    resize();
    render();
    if (!video.readyState) await new Promise((resolve,reject)=>{
      video.onloadedmetadata=resolve;
      if (video.error) reject(video.error);
      else video.addEventListener('error',reject,{once:true});
    });
    if (world.film) {
      video.currentTime=world.film;
      video.addEventListener('seeked',render,{once:true});
    }
    ready=true;
    if (playing && !document.hidden) playback(true);
    requestAnimationFrame(tick);
  } catch(e) { notice('The projection could not load. Reload to try again.'); }
}
video.addEventListener('error',()=>notice('The reel could not load. Reload to try again.'));
$('pause').onclick=()=>playback(!playing);
$('start').onclick=()=>playback(true);
let resume=false;
const notes=document.querySelector('dialog');
$('info').onclick=()=>{
  resume=playing;
  playback(false);
  notes.showModal();
};
$('close').onclick=()=>notes.close();
notes.onclick=e=>{if(e.target===notes && (e.clientX<notes.offsetLeft || e.clientX>notes.offsetLeft+notes.offsetWidth ||
  e.clientY<notes.offsetTop || e.clientY>notes.offsetTop+notes.offsetHeight)) notes.close();};
notes.onclose=()=>{if(resume) playback(true);};
let hideTimer;
function reveal() {
  stage.classList.remove('idle');
  clearTimeout(hideTimer);
  if (stage.classList.contains('immersive')) hideTimer=setTimeout(()=>stage.classList.add('idle'),2200);
}
function mode(active) {
  stage.classList.toggle('immersive',active);
  label($('full'),active?'Exit full screen':'Full screen','F',
    active?'M9 4v5H3m12-5v5h6M9 20v-5H3m12 5v-5h6':'M3 9V4h6m6 0h6v5m0 6v5h-6m-6 0H3v-5');
  $('full').blur();
  reveal();
  resize();
}
async function full() {
  try {
    if(document.fullscreenElement) await document.exitFullscreen();
    else if(stage.classList.contains('immersive')) mode(false);
    else if(document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else mode(true);
  } catch { mode(!stage.classList.contains('immersive')); }
}
document.addEventListener('fullscreenchange',()=>mode(!!document.fullscreenElement));
$('full').onclick=full;
let drag;
function pan(x) { destination=clamp(x,-extent(world),extent(world)); }
$('home').onclick=()=>pan(0);
screenCanvas.onpointerdown=e=>{
  screenCanvas.setPointerCapture(e.pointerId);
  drag={x:e.clientX,start:destination};
  reveal();
};
screenCanvas.onpointermove=e=>{if(drag) pan(drag.start+(drag.x-e.clientX)/unit);};
screenCanvas.onpointerup=e=>{
  if(drag && Math.abs(e.clientX-drag.x)<8) {
    if (performance.now()-lastTap<360) pan(0);
    lastTap=performance.now();
  }
  drag=null;
};
screenCanvas.onpointercancel=()=>{drag=null;};
window.addEventListener('pointermove',reveal);
window.addEventListener('keydown',e=>{
  if (notes.open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key===' ' && e.target.matches('.version')) { e.preventDefault(); e.target.click(); return; }
  if (e.key===' ' && !e.target.closest('a,button')) { e.preventDefault();playback(!playing); }
  if (e.key==='Home') pan(0);
  if (e.key==='ArrowRight') pan(destination+.41);
  if (e.key==='ArrowLeft') pan(destination-.41);
  if (e.key==='Escape' && !document.fullscreenElement) mode(false);
  if (e.key.toLowerCase()==='f') full();
  reveal();
});
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) { if(ready) save(); video.pause(); }
  else if (ready && playing) playback(true);
});
window.addEventListener('pagehide',()=>{if(ready)save();});
window.addEventListener('resize',resize);
load();
