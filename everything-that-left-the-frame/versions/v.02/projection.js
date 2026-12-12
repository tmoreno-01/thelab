'use strict';
const $ = id => document.getElementById(id);
const video = $('film'), stage = $('installation');
const screenCanvas = document.querySelector('canvas');
const ctx = screenCanvas.getContext('2d',{alpha:false});
const media = new URL('../v.01/media/',document.currentScript.src);
const files = {}, key = 'lifeafterlogic.left-the-frame.02';
let world = firstAudience();
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (saved && saved.cast?.length && saved.film>=0 && saved.film<reelLength) world=saved;
} catch {}
function save() {
  try { localStorage.setItem(key,JSON.stringify(world)); } catch {}
}
let width, height, unit, center, ratio, narrow, offset=0, destination=0;
let ready=false, playing=true, previous=0, lastSave=0, lastTap=0;
// Refine the transparent photographic mattes once, retaining their original grain.
const atlasPixels=new Map(), sampleCache=new Map(), registrations=new Map();
const capture=document.createElement('canvas');
capture.width=312;capture.height=264;
const cc=capture.getContext('2d',{willReadFrequently:true});
let videoPixels=null, captureTime=-1;
function cleanAtlas(name){
  const img=files[name],c=document.createElement('canvas');
  c.width=img.width;c.height=img.height;
  const q=c.getContext('2d',{willReadFrequently:true});q.drawImage(img,0,0);
  const im=q.getImageData(0,0,c.width,c.height), d=im.data, src=new Uint8ClampedArray(d);
  const stride=c.width*4;
  for(let y=1;y<c.height-1;y++)for(let x=1;x<c.width-1;x++){
    const k=y*stride+x*4, a=src[k+3];if(!a)continue;
    const mn=Math.min(src[k-4+3],src[k+4+3],src[k-stride+3],src[k+stride+3]);
    // Subpixel inward matte: suppress the pale extraction halo, not the opaque subject.
    const coverage=clamp((a-18)/237,0,1);
    const edgeMix=(1-mn/255)*.24;
    d[k+3]=Math.round(255*coverage*(1-edgeMix));
    const l=.299*src[k]+.587*src[k+1]+.114*src[k+2];
    const tone=clamp(l*(1-.19*edgeMix)-6*edgeMix,0,255);
    d[k]=d[k+1]=d[k+2]=tone;
  }
  q.putImageData(im,0,0);
  if(name in prints)atlasPixels.set(name,{d:src,w:c.width,h:c.height});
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
  ctx.drawImage(video.readyState>=2 ? video : files.opening,-edge,-.5,2*edge,1);
  const vignette=ctx.createRadialGradient(0,0,.25,0,0,.78);
  vignette.addColorStop(0,'#0000');
  vignette.addColorStop(1,'#0005');
  ctx.fillStyle=vignette;
  ctx.fillRect(-edge,-.5,2*edge,1);
  ctx.restore();
}
// Draw behind the engine at the lip of its chimney, in the train's local coordinates.
// Call plume(ctx, atlas, timeInSeconds, x + w * .118, y + h * .026, h).
function plume(ctx, atlas, seconds, stackX, stackY, h) {
  const ticks = seconds * 8;
  const newest = Math.floor(ticks);
  const alpha = ctx.globalAlpha;
  for (let i = 31; i >= 0; --i) {
    const id = newest - i;
    const age = (ticks - id) / 32;
    const r = Math.sin(7 * id), q = Math.cos(17 * id);
    const x = stackX + h * (2.07 * age ** 1.28 + .11 * r * age);
    const y = stackY - h * (.89 * age ** .61 + .14 * q * age);
    const diameter = h * (.19 + 1.03 * age ** .83) * (1 + .15 * q);
    const frame = Math.floor(age * 36 + id * 7) & 15;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-r * 1.4 - age * .58);
    ctx.globalAlpha = alpha * .84 * (1 - age) ** 1.25 * Math.min(1, age * 42);
    ctx.drawImage(atlas, (frame & 3) * 320, (frame >> 2) * 320, 320, 320,
      -diameter / 2, -diameter / 2, diameter, diameter);
    ctx.restore();
  }
}
function train(a,front) {
  let x = a.x, h=a.size, y=a.y;
  // Keep the leading wheels just in sight when the viewport is tall.
  const close = ease((h-.17)*5);
  x += clamp(1.72-width/(2*unit),-.45,.68)*close*ease((-x-edge)/.8);
  h *= 1-.235*narrow;
  y += .59*narrow;
  const w=h*1920/392;
  if (x-offset>width/unit/2 || x+w-offset<-width/unit/2) return;
  ctx.save();
  if (!front) {
    glow(x+w/2,y,w*.6,h*.18,.84,'0,0,0');
    plume(ctx,files['steam-small'],world.time,x+w*.118,y-h*.974,h);
  }
  // An engine leaving on the left is still in the projection at its trailing end.
  if (narrow<.65) {
    ctx.beginPath();
    ctx.rect(x-w,-10,Math.max(0,-edge-x+w),20);
    ctx.clip();
  }
  if (front) {
    if (narrow<.2) outside();
    // A little condensate below the wheels.
    for (let i=0;i<8;i++) {
      const t=(world.time*.45+i/8)%1;
      const d=h*(.16+t*.46);
      const n=Math.floor(16*t);
      ctx.globalAlpha=.33*Math.sin(t*Math.PI);
      ctx.drawImage(files['steam-small'],(n%4)*320,(n>>2)*320,320,320,
        x+w*(.1+t*.39)-d/2,y-d*.66,d,d*.9);
    }
    ctx.restore();
    return;
  }
  ctx.drawImage(files.train,x,y-h,w,h);
  glow(x+.046*w,y-.894*h,h*.18,h*.14,.19);
  glow(x+.046*w,y-.894*h,h*.045,h*.042,.86);
  ctx.restore();
}

function character(a) {
  const {dir,size,kind}=a;
  let x=a.x,y=a.y;
  if (Math.abs(x-offset)>width/unit/2+size*1.2) return;
  const bird=kind==='bird', flight=kind==='daisy360';
  const border=a.track!=null||a.departSide!=null;
  const inPicture=a.onFilm||a.study||a.visiting;
  if (!border && !inPicture && Math.abs(x)+size<edge && y-size>-.5) return;
  let print=a.dropped ? 'light' : kind;
  const greeting=kind==='gent' && a.salute!=null && a.wait>world.time;
  if (greeting) print='salute';
  const [cols,rows,base,facing] = prints[print];
  let frame = Math.floor(a.cycle*cols*rows)%(cols*rows);
  if (greeting) frame=clamp(Math.floor(11*Math.min(world.time-a.salute,a.wait-world.time)),0,9);
  if (bird && Math.sin(world.time*2+a.id*13)>.72) frame=2;
  const img=files[print];
  const sw=img.width/cols,sh=img.height/rows, w=size*sw/sh;
  const sx=(frame%cols)*sw,sy=Math.floor(frame/cols)*sh;
  if(border){const [dx,dy]=register(a,print,frame,cols,rows,w,base,facing);x+=dx;y+=dy;}
  if (!bird && !inPicture && !border) y+=narrow*.29*ease((Math.abs(x)-edge)/.25);
  ctx.save();
  // The source reel remains untouched. A travelling matte is revealed only past
  // the correct vertical edge; no duplicated head, feet or ghost over the footage.
  if(border||a.onFilm||a.study){
    const side=a.departSide??a.dir;
    ctx.beginPath();
    ctx.rect(side>0?edge:-10000,-10000,side>0?10000-edge:10000-edge,20000);
    ctx.clip();
  }else outside();
  const depth=border?1:bird?.84:clamp(.56+size*1.02,.60,1);
  ctx.globalAlpha=depth;
  if(a.staged&&!border){
    const reveal=ease((dir*x-edge+w*.46)/Math.max(.06,w*.58));
    ctx.globalAlpha*=inPicture?reveal:1;
  }
  if (kind==='lamp') {
    const lx=x+size*.09, ly=y-size*.735;
    glow(lx,ly,size*.45,size*.46,.23);
    glow(lx,ly,size*.12,size*.145,.5);
    glow(lx,y,size*.49,size*.079,.14);
    glow(lx,ly,size*.026,size*.026,1);
  }
  if (!bird && !a.study && kind!=='lamp') {
    glow(x,y+.004,w*.53,size*.035,.72,'0,0,0');
    glow(x,y+.009,w*.71,size*.073,.028);
  }
  ctx.translate(x,y);
  ctx.scale(dir*facing,1);
  // The photographed ten-fps pose is held across the seam; outside it, a
  // very short fractional-pose blend softens the repeated cycle without doubling outlines.
  const frac=(a.cycle*cols*rows)%1;
  const blend=(!border&&!greeting&&cols*rows>1)?Math.max(0,(frac-.72)/.28)*.28:0;
  if(blend){
    const next=(frame+1)%(cols*rows),alpha=ctx.globalAlpha;
    ctx.globalAlpha=alpha*(1-blend);
    ctx.drawImage(img,sx,sy,sw,sh,-w/2,-size*base,w,size);
    ctx.globalAlpha=alpha*blend;
    ctx.drawImage(img,(next%cols)*sw,Math.floor(next/cols)*sh,sw,sh,-w/2,-size*base,w,size);
    ctx.globalAlpha=alpha;
  }else ctx.drawImage(img,sx,sy,sw,sh,-w/2,-size*base,w,size);
  // Broken silver reflections at the foot of the image.
  if (!bird && !inPicture && !border && size>.22) {
    ctx.scale(1,-.55);
    ctx.globalAlpha=.034*depth;
    ctx.drawImage(img,sx,sy+.66*sh,sw,(base-.66)*sh,-w/2,-(base-.66)*size,w,(base-.66)*size);
  }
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
  glow(offset,.41,3,.25,.022);
  glow(0,.51,1.27,.16,.044);
  const near=world.cast.filter(a=>a.kind==='train' || Math.abs(a.x-offset)<width/unit/2+1.1);
  near.sort((a,b)=>a.y-b.y);
  for (const a of near) if (a.kind==='train') train(a,false);
  film();
  for (const a of near) if (a.kind==='train') train(a,true);
  for (const a of near) if (a.kind!=='train') character(a);
  ctx.restore();
  const t=Math.floor(world.time*16);
  ctx.save();
  ctx.translate(-t*53%230,-t*89%230);
  ctx.globalAlpha=.036;
  ctx.fillStyle=grainPattern;
  ctx.fillRect(0,0,width+230,height+230);
  ctx.restore();
  const total=world.cast.filter(a=>!a.study && (Math.abs(a.x)>edge ||
    (a.track==null && !a.onFilm && !a.visiting))).length;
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
    step(world,dt,video.currentTime);
    if (world.time-lastSave>5) { save(); lastSave=world.time; }
  }
  const pan=Math.abs(destination-offset)>.0001;
  offset=pan ? mix(offset,destination,1-Math.exp(-13*dt)) : destination;
  if (running||pan) render();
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
    await Promise.all([...Object.keys(prints),'opening','steam-small','train'].map(name=>{
      const img=files[name]=new Image();
      img.src = new URL(name+'.webp',media);
      return img.decode();
    }));
    for(const name of [...Object.keys(prints),'train'])cleanAtlas(name);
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
