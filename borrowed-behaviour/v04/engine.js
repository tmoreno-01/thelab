(()=>{"use strict";
const $=id=>document.getElementById(id),canvas=$("film"),stage=$("stage"),status=$("status"),ctx=canvas.getContext("2d",{alpha:false});
const base=new URL(".",document.currentScript.src),media=new URL("media/",base);
let data,plate,atlases=[],agents=[],memory=[],elapsed=0,last=0,acc=0,paused=false,ready=false,original=false,seed=0,strength=.86,showMap=false;
const mobile=matchMedia("(pointer:coarse)").matches;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t,smooth=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x);};
const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const range=(a,b)=>mix(a,b,rnd());
const angleDiff=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
const GW=32,GH=18;
function image(url){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error("Unable to load "+url));im.src=url;});}
function resize(){const r=stage.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,mobile?1.4:2),w=Math.min(mobile?1280:2560,Math.round(r.width*d));canvas.width=Math.max(2,w);canvas.height=Math.round(w*9/16);}
new ResizeObserver(resize).observe(stage);resize();
function point(track,u){
 const t=clamp(u,0,1)*(track.frames.length-1),i=Math.floor(t),f=track.frames[i],g=track.frames[Math.min(i+1,track.frames.length-1)],q=t-i;
 return {x:mix(f.x,g.x,q),y:mix(f.y,g.y,q),h:mix(f.h,g.h,q)};
}
function sample(track,phase){const n=track.frames.length,i=clamp(Math.floor(phase),0,n-1);return track.frames[i];}
function gene(){return {rate:range(.81,1.14),rhythm:range(1.7,3.6),rest:range(.10,.35),phase:rnd(),repeat:0,affinity:range(.1,.6),lineage:1+Math.floor(rnd()*1000000),generation:0};}
function inherit(a,g){const old=a.g;a.g={rate:clamp(g.rate*range(.92,1.08),.55,1.45),rhythm:clamp(g.rhythm*range(.91,1.09),1.3,5),rest:clamp(g.rest+range(-.045,.045),.06,.58),phase:g.phase,repeat:rnd()<.13?1-g.repeat:g.repeat,affinity:clamp(g.affinity+range(-.07,.07),0,1),lineage:g.lineage,generation:g.generation+1};a.blend=0;a.old=old;a.refractory=range(1.2,3.8);a.transfers++;}
function reset(){
 if(!data)return;
 seed=(Math.random()*4294967296)>>>0;elapsed=0;acc=0;memory=Array.from({length:GW*GH},()=>({g:null,power:0,route:-1,t:0}));agents=[];
 const n=mobile?42:76;
 for(let i=0;i<n;i++)agents.push(spawn(i,true));
}
function spawn(id,initial=false){
 const route=data.tracks[Math.floor(rnd()*data.tracks.length)];
 const compatible=data.tracks.filter(t=>angleDiff(t.angle,route.angle)<.55);
 const actor=compatible[Math.floor(rnd()*compatible.length)]||route;
 const u=initial?range(.04,.96):0,g=gene();
 if(id%19===0){g.repeat=1;g.rest=.34;g.rhythm=2.1;g.affinity=.8;}
 const p=point(route,u);
 return {id,route,actor,u,phase:u*(actor.frames.length-1),g,old:g,blend:1,refractory:range(1,3),transfers:0,x:p.x,y:p.y,h:p.h,life:initial?2:0,offset:range(-.10,.10),lateral:range(-.18,.18),speed:1,visible:1,hold:0,lastCell:-1,carry:null};
}
function key(x,y){return clamp(Math.floor(y/data.height*GH),0,GH-1)*GW+clamp(Math.floor(x/data.width*GW),0,GW-1);}
function update(dt){
 elapsed+=dt;
 const pressure=smooth(4,24,elapsed)*strength;
 for(const m of memory)m.power=Math.max(0,m.power-dt*.022);
 // A sparse local memory of behaviours persists after its carriers leave.
 const bins=new Map();
 for(const a of agents){const k=key(a.x,a.y);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(a);}
 for(let i=0;i<agents.length;i++){
  const a=agents[i];a.life+=dt;a.refractory-=dt;a.blend=Math.min(1,a.blend+dt*.7);
  const k=key(a.x,a.y),m=memory[k],g=a.g;
  if(!original&&a.refractory<=0&&pressure>.02){
   // Encounters transfer a whole correlated timing pattern, not merely a speed.
   const cx=k%GW,cy=Math.floor(k/GW);let donor=null,best=Infinity;
   for(let y=Math.max(0,cy-1);y<=Math.min(GH-1,cy+1);y++)for(let x=Math.max(0,cx-1);x<=Math.min(GW-1,cx+1);x++){
    for(const b of bins.get(y*GW+x)||[]){if(a===b||a.g.lineage===b.g.lineage)continue;
     const d=Math.hypot(a.x-b.x,a.y-b.y)/Math.max(12,(a.h+b.h)*.5);
     if(d<1.7&&d<best){donor=b;best=d;}
    }
   }
   if(donor&&rnd()<dt*pressure*(.45+donor.g.affinity)*1.5){inherit(a,donor.g);a.carry=donor.route;}
   else if(m.g&&m.power>.18&&m.g.lineage!==g.lineage&&rnd()<dt*pressure*m.power*.8){inherit(a,m.g);a.carry=data.tracks[m.route]||null;}
  }
  if(a.lastCell!==k){
   if(m.power<.28||m.g?.lineage===a.g.lineage||rnd()<.20){m.g={...a.g};m.power=clamp(m.power*.65+.44,0,1);m.route=a.route.id;m.t=elapsed;}
   a.lastCell=k;
  }
  const gg=a.g,baseRate=original?1:mix(a.old.rate,gg.rate,a.blend),clock=((elapsed/gg.rhythm+gg.phase)%1+1)%1;
  // A shared hesitation is inherited, followed by release or a short retraced step.
  const pauseShape=smooth(0,.09,clock)*(1-smooth(gg.rest,gg.rest+.09,clock));
  const wait=original?0:pressure*pauseShape;
  const reverse=original?0:(gg.repeat&&clock>.49&&clock<.62?pressure*.95:0);
  const rate=baseRate*(1-.98*wait)-reverse*1.6;
  a.speed=mix(a.speed,rate,Math.min(1,dt*4));
  const seconds=(a.route.frames.length-1)/data.fps;
  a.u+=dt*a.speed/Math.max(1,seconds);
  if(a.u<0){a.u=0;a.speed=Math.abs(a.speed)*.35;}
  const p=point(a.route,a.u),dir=a.route.angle;
  // Reproduce a predecessor's path near its original line, with small lateral variation.
  const drift=Math.sin(Math.PI*clamp(a.u,0,1))*a.lateral*p.h;
  a.x=mix(a.x,p.x-Math.sin(dir)*drift,Math.min(1,dt*12));
  a.y=mix(a.y,p.y+Math.cos(dir)*drift,Math.min(1,dt*12));a.h=p.h;
  a.phase=clamp(a.u*(a.actor.frames.length-1),0,a.actor.frames.length-1);
  if(a.u>=1){
   const old=a.g,borrow=a.carry,transfers=a.transfers,na=spawn(a.id,false);
   // Descendants return using a remembered route, sometimes with another body.
   if(!original&&pressure>.1&&rnd()<pressure*.72){
    na.g={...old,generation:old.generation+1,rate:clamp(old.rate*range(.97,1.03),.55,1.45)};
    na.old=na.g;na.transfers=transfers;
    if(borrow&&rnd()<.73){na.route=borrow;const candidates=data.tracks.filter(t=>angleDiff(t.angle,borrow.angle)<.40);na.actor=candidates[Math.floor(rnd()*candidates.length)]||borrow;}
    const q=point(na.route,0);na.x=q.x;na.y=q.y;na.h=q.h;
   }
   agents[i]=na;
  }
 }
}
function draw(){
 if(!ready)return;const w=canvas.width,h=canvas.height,sx=w/data.width,sy=h/data.height;
 ctx.setTransform(sx,0,0,sy,0,0);ctx.globalAlpha=1;ctx.drawImage(plate,0,0,data.width,data.height);
 const sorted=agents.slice().sort((a,b)=>a.y-b.y);
 for(const a of sorted){
  const frame=sample(a.actor,a.phase),im=atlases[frame.page],scale=a.h/frame.h*(frame.h/frame.sh);
  const edge=smooth(0,.055,a.u)*(1-smooth(.945,1,a.u));
  if(edge<.02)continue;
  const s=scale,ww=frame.sw*s,hh=frame.sh*s,x=a.x-frame.ax*s,y=a.y-frame.ay*s;
  // A small grounded contact shadow; never a halo or graphic marker.
  ctx.globalAlpha=edge*.17;ctx.fillStyle="#171c1c";ctx.beginPath();ctx.ellipse(a.x,a.y+1,Math.max(2,a.h*.16),Math.max(1,a.h*.035),0,0,Math.PI*2);ctx.fill();
  ctx.globalAlpha=edge;ctx.drawImage(im,frame.sx,frame.sy,frame.sw,frame.sh,x,y,ww,hh);
 }
 ctx.globalAlpha=1;
}
function frame(now){
 requestAnimationFrame(frame);
 if(document.hidden||!ready)return;
 const dt=last?Math.min(.07,(now-last)/1000):0;last=now;
 if(!paused){acc+=dt;while(acc>=1/60){update(1/60);acc-=1/60;}}
 draw();
}
$("play").onclick=()=>{paused=!paused;$("play").textContent=paused?"Play":"Pause";};
$("reset").onclick=()=>reset();
$("compare").onclick=()=>{original=!original;$("compare").textContent=original?"Inherited behaviour":"Independent population";reset();};
$("strength").oninput=e=>strength=Number(e.target.value);
$("full").onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else stage.requestFullscreen?.();};
document.addEventListener("visibilitychange",()=>{last=0;});
async function init(){
 try{
  const response=await fetch(new URL("library.json",media),{cache:"no-cache"});
  if(!response.ok)throw Error("Photographic library has not been published");
  data=await response.json();
  if(!Array.isArray(data.tracks)||data.tracks.length<5)throw Error("Incomplete actor library");
  [plate,...atlases]=await Promise.all([image(new URL("plate.jpg",media)),...Array.from({length:data.atlases},(_,i)=>image(new URL("actors-"+i+".webp",media)))]);
  ready=true;reset();status.hidden=true;$("play").disabled=false;
  if(matchMedia("(prefers-reduced-motion:reduce)").matches){paused=true;$("play").textContent="Play";}
  requestAnimationFrame(frame);
 }catch(e){status.innerHTML="The photographic movement library is not available yet. <a href='../versions/v.03/' id='previous'>Open v.03</a>";const link=$("previous");link.href=new URL("../versions/v.03/",base).href;console.error(e);}
}
init();
})();