import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import * as THREE from 'three';
import { GVRM } from '../v05/gvrm-compact.js';
import { UrbanScore } from './score.js';

const $=id=>document.getElementById(id),stage=$('stage'),city=$('city'),avatarCanvas=$('avatars');
const mobile=matchMedia('(pointer:coarse)').matches,testMode=new URLSearchParams(location.search).has('test'),SCENE='https://willeastcott.github.io/splat-walk/scene/lod-meta.json';
const FILES=['sample4','sample5','sample9'].map(n=>'https://raw.githubusercontent.com/naruya/gaussian-vrm/f6f552a24f7c2b7fb0d8c73f9c0b5581273b1e4c/assets/'+n+'.gvrm');
const WALK='https://raw.githubusercontent.com/naruya/gaussian-vrm/f6f552a24f7c2b7fb0d8c73f9c0b5581273b1e4c/assets/Walking.fbx';
const lightCanvas=$('lightField'),light=lightCanvas.getContext('2d');
let score=null,playing=false,ended=false,shotIndex=-1,fadeStart=-100,clockOrigin=0;
const DURATION=180,SHOTS=[
 {from:[-2.7,4.9,35.8],to:[-2.35,4.4,33.2],target:[-1.55,1.65,24.2],fov:36},
 {from:[-1.8,3.65,32.8],to:[-1.65,3.0,29.3],target:[-1.6,1.42,20.0],fov:39},
 {from:[-2.5,4.2,35.1],to:[-1.9,3.15,30.4],target:[-1.5,1.65,23.2],fov:37}
];
const dissolve=$('dissolve'),dc=dissolve.getContext('2d');
let fieldW=1,fieldH=1,fieldDpr=1,signals=[],memoryTick=0,fieldClock=0,exchanges=0;
const PALETTE=[0xd5c4a4,0x9eb3a4,0xb58f78,0xb9c2a0],TAU=Math.PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t,rand=(a,b)=>a+Math.random()*(b-a);
const FLOOR=[[12,1.08],[14,1.09],[17,1.08],[20,1.09],[23,1.10],[26,1.02],[29,.96],[32,.91],[36,.91]];
const ROUTE=[[12,1.61],[17,1.82],[20.6,1.5],[23.4,1.13],[26,1.55],[28.4,2.15],[30.5,2.15]];
const interp=(tab,z)=>{if(z<=tab[0][0])return tab[0][1];for(let i=1;i<tab.length;i++){const a=tab[i-1],b=tab[i];if(z<=b[0])return mix(a[1],b[1],(z-a[0])/(b[0]-a[0]))}return tab.at(-1)[1]};
const ground=z=>interp(FLOOR,z),streetX=z=>-interp(ROUTE,z);
let pcApp,pcDevice,pcCamera,renderer,scene,camera,ready=false,added=false,settled=0,loadingTotal=0,sceneAttached=false,citySettled=false,failed=false;
window.urbanSignalsState={city:false,avatars:0,ready:false,frames:0,error:null};
let agents=[],echoes=[],links=[],density,contours=[],t=0,last=0,lastCity=0,lastTrail=0,lastContour=0,lastDeposit=0,eventUntil=0;
const GW=52,GH=112,X0=-4.25,X1=.15,Z0=12.5,Z1=33.2;
const setStatus=(a,b,p)=>{$('loadingTitle').textContent=a;$('loadingText').textContent=b;if(p!==undefined)$('progressFill').style.width=clamp(p,0,100)+'%'};
function event(s){$('eventText').textContent=s;$('event').classList.add('visible');eventUntil=t+4.5}
function resize(){
 const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
 fieldW=w;fieldH=h;fieldDpr=Math.min(devicePixelRatio||1,2);lightCanvas.width=Math.round(w*fieldDpr);lightCanvas.height=Math.round(h*fieldDpr);
 if(pcApp){pcDevice.maxPixelRatio=Math.min(devicePixelRatio||1,testMode?1:(mobile?1.35:1.9),2160/h);pcApp.resizeCanvas(w,h);pcApp.renderNextFrame=true}
 if(renderer&&camera){renderer.setPixelRatio(Math.min(devicePixelRatio||1,testMode?1:(mobile?1.1:1.6)));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
}
function setupThree(){
 scene=new THREE.Scene();scene.background=null;camera=new THREE.PerspectiveCamera(36,1,.12,180);
 camera.position.set(-2.7,4.9,35.8);camera.lookAt(-1.25,1.75,24.0);
 renderer=new THREE.WebGLRenderer({canvas:avatarCanvas,alpha:true,antialias:false,powerPreference:'high-performance',premultipliedAlpha:false,preserveDrawingBuffer:true});
 renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;renderer.autoClear=true;
 scene.add(new THREE.AmbientLight(0xffffff,.8));makeShadows();density=new Float32Array(GW*GH);resize()
}
let shadowTexture;
function makeShadows(){
 const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),grad=g.createRadialGradient(64,64,2,64,64,62);
 grad.addColorStop(0,'rgba(10,12,10,.34)');grad.addColorStop(.32,'rgba(10,12,10,.17)');grad.addColorStop(1,'rgba(10,12,10,0)');
 g.fillStyle=grad;g.fillRect(0,0,128,128);shadowTexture=new THREE.CanvasTexture(c)
}
function shadow(){
 const m=new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,opacity:.8,depthWrite:false,toneMapped:false});
 const o=new THREE.Mesh(new THREE.PlaneGeometry(.72,1.02),m);o.rotation.x=-Math.PI/2;o.renderOrder=1;scene.add(o);return o
}
function makeContours(){
 density=new Float32Array(GW*GH);
 [0,.16,.29,.45,.65].slice(1).forEach((level,i)=>{
  const g=new THREE.BufferGeometry().setFromPoints([]),m=new THREE.LineBasicMaterial({color:[0xb7b19b,0xc3b99d,0x9fac94,0xd4c4a3][i],transparent:true,opacity:[.12,.18,.23,.29][i],depthWrite:false,depthTest:true});
  const line=new THREE.LineSegments(g,m);line.renderOrder=0;scene.add(line);contours.push({line,level})
 })
}
function world(ix,iz){return [mix(X0,X1,ix/(GW-1)),mix(Z0,Z1,iz/(GH-1))]}
function contourPoints(level){
 const out=[],edge=(a,b,va,vb)=>{const u=(level-va)/(vb-va);return [mix(a[0],b[0],u),mix(a[1],b[1],u)]};
 for(let z=0;z<GH-1;z++)for(let x=0;x<GW-1;x++){
  const v=[density[z*GW+x],density[z*GW+x+1],density[(z+1)*GW+x+1],density[(z+1)*GW+x]],p=[world(x,z),world(x+1,z),world(x+1,z+1),world(x,z+1)],hits=[];
  for(let e=0;e<4;e++){const n=(e+1)%4;if((v[e]<level&&v[n]>=level)||(v[e]>=level&&v[n]<level))hits.push(edge(p[e],p[n],v[e],v[n]))}
  const seg=(a,b)=>out.push(a[0],ground(a[1])+.035,a[1],b[0],ground(b[1])+.035,b[1]);
  if(hits.length===2)seg(hits[0],hits[1]);else if(hits.length===4){seg(hits[0],hits[1]);seg(hits[2],hits[3])}
 }
 return out
}
function updateContours(){
 for(const c of contours){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(contourPoints(c.level),3));g.computeBoundingSphere();c.line.geometry.dispose();c.line.geometry=g}
}
function deposit(x,z,amount){
 const gx=(x-X0)/(X1-X0)*(GW-1),gz=(z-Z0)/(Z1-Z0)*(GH-1);
 for(let dz=-6;dz<=6;dz++)for(let dx=-5;dx<=5;dx++){const ix=Math.round(gx)+dx,iz=Math.round(gz)+dz;if(ix<0||ix>=GW||iz<0||iz>=GH)continue;density[iz*GW+ix]+=amount*Math.exp(-.5*(dx*dx/2.7+dz*dz/5.2))}
}
function echo(x,z){
 const ring=new THREE.Mesh(new THREE.RingGeometry(.055,.075,48),new THREE.MeshBasicMaterial({color:0xd9c7a5,transparent:true,opacity:.42,side:THREE.DoubleSide,depthWrite:false,depthTest:true}));
 ring.rotation.x=-Math.PI/2;ring.position.set(x,ground(z)+.045,z);ring.userData.age=0;ring.renderOrder=2;scene.add(ring);echoes.push(ring);
 if(echoes.length>18){const e=echoes.shift();scene.remove(e);e.geometry.dispose();e.material.dispose()}
}
// Advance the retargeted walking clip before uploading the bone matrices.
function syncAvatar(a,dt){
 const g=a.gvrm,ch=g.character,vrm=ch.currentVrm,action=ch.action;
 if(action)action.setEffectiveTimeScale(clamp(a.speedNow/.83,.14,1.5));
 ch.currentMixer.update(dt);
 vrm.update(dt);
 a.group.updateMatrixWorld(true);
 const skin=vrm.scene.children[2]?.isSkinnedMesh?vrm.scene.children[2]:vrm.scene.getObjectByProperty('isSkinnedMesh',true);
 if(!skin?.skeleton)throw Error('Gaussian avatar skeleton not found');
 skin.skeleton.update();
 if(skin.skeleton.boneTexture)skin.skeleton.boneTexture.needsUpdate=true;
 const q=a.group.quaternion.clone().multiply(a.group.quaternion0.clone().invert());
 g.gs.viewer.quaternion.copy(q);
 g.gs.viewer.position.copy(a.group.position.clone().sub(a.group.position0));
 g.gs.viewer.updateMatrixWorld(true);
 g.updateByBones();
}
function makeAgent(gvrm,i){
 const dir=i%2===0?1:-1,z=23.6+i*2.8,lane=(i%3-1)*.25+rand(-.08,.08),x=streetX(z)+lane,group=gvrm.character.currentVrm.scene;
 const rot0=group.rotation0?.y||0;group.position.set(x,ground(z),z);group.rotation.y=(dir>0?0:Math.PI)+rot0;
 const a={id:i,gvrm,group,dir,z,x,y:ground(z),lane,speed:rand(.62,1.02),speedNow:.8,phase:rand(0,TAU),style:i%3,inherit:0,copyTimer:rand(7,15),pause:0,dist:0,trail:[],lastTrail:0,lastEcho:0,shadow:shadow(),line:null,glow:null,colour:PALETTE[i%4]};
 a.shadow.position.set(x,a.y+.025,z);agents.push(a);syncAvatar(a,0);gvrm.gs.visible=true
}
function trail(a){
 if(a.trail.length<3)return;const pts=a.trail.slice(-120).map(p=>new THREE.Vector3(p.x,ground(p.z)+.055,p.z)),curve=new THREE.CatmullRomCurve3(pts,false,'centripetal');
 const core=new THREE.TubeGeometry(curve,Math.min(110,pts.length*2),.008,4,false),glow=new THREE.TubeGeometry(curve,Math.min(110,pts.length*2),.026,4,false);
 if(a.line){scene.remove(a.line);a.line.geometry.dispose();a.line.material.dispose()}
 if(a.glow){scene.remove(a.glow);a.glow.geometry.dispose();a.glow.material.dispose()}
 a.line=new THREE.Mesh(core,new THREE.MeshBasicMaterial({color:a.colour,transparent:true,opacity:.42,depthWrite:false,depthTest:true,toneMapped:false}));a.line.renderOrder=1;scene.add(a.line);
 a.glow=new THREE.Mesh(glow,new THREE.MeshBasicMaterial({color:a.colour,transparent:true,opacity:.045,blending:THREE.AdditiveBlending,depthWrite:false,depthTest:true,toneMapped:false}));a.glow.renderOrder=1;scene.add(a.glow)
}
function relation(a,b){
 if(links.some(r=>(r.a===a&&r.b===b)||(r.a===b&&r.b===a)))return;
 const geo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()]),mat=new THREE.LineBasicMaterial({color:0xd7c8aa,transparent:true,opacity:.18,depthWrite:false,depthTest:true});
 const line=new THREE.Line(geo,mat);line.renderOrder=2;scene.add(line);links.push({a,b,line,age:0});
 if(links.length>12){const r=links.shift();scene.remove(r.line);r.line.geometry.dispose();r.line.material.dispose()}
}
function updateLinks(dt){
 for(let i=links.length-1;i>=0;i--){const r=links[i];r.age+=dt;const a=new THREE.Vector3(r.a.x,r.a.y+1.05,r.a.z),b=new THREE.Vector3(r.b.x,r.b.y+1.05,r.b.z),m=a.clone().add(b).multiplyScalar(.5);m.y+=.22+Math.sin(t*1.7)*.07;r.line.geometry.setFromPoints([a,m,b]);r.line.material.opacity=.16*Math.max(0,1-r.age/4);
  if(r.age>4){scene.remove(r.line);r.line.geometry.dispose();r.line.material.dispose();links.splice(i,1)}
 }
}
function simulate(dt){
 for(const a of agents){
  a.copyTimer-=dt;
  if(a.pause>0){a.pause=Math.max(0,a.pause-dt);a.speedNow=mix(a.speedNow,0,1-Math.exp(-dt*3))}
  else{a.speedNow=mix(a.speedNow,a.speed,1-Math.exp(-dt*2.8));a.z+=a.dir*a.speedNow*dt;a.dist+=a.speedNow*dt;
   const amp=a.style===0?.08:a.style===1?.22:.14;a.x=mix(a.x,streetX(a.z)+a.lane+Math.sin(t*.38+a.id*1.3)*amp,1-Math.exp(-dt*2.1));
   if(a.z>32.2||a.z<17.2){a.z=clamp(a.z,17.2,32.2);a.dir*=-1;a.pause=0;a.speed=rand(.62,1.02);a.lane=clamp(a.lane+rand(-.14,.14),-.45,.45);event('A ROUTE REVERSES')}
  }
  a.y=ground(a.z);a.phase+=dt*(1.15+a.speedNow*4.4);
  const target=(a.dir>0?0:Math.PI)+(a.group.rotation0?.y||0);a.group.rotation.y+=Math.atan2(Math.sin(target-a.group.rotation.y),Math.cos(target-a.group.rotation.y))*(1-Math.exp(-dt*4));
  a.group.position.set(a.x,a.y,a.z);syncAvatar(a,dt);
  a.shadow.position.set(a.x,a.y+.024,a.z);a.shadow.material.opacity=.65+Math.min(.2,a.speedNow*.12);
  if(t-a.lastTrail>.12){a.lastTrail=t;a.trail.push({x:a.x,z:a.z});if(a.trail.length>140)a.trail.shift();if(t-a.lastEcho>1.9){a.lastEcho=t;signalAt(a.x,a.z,a.id)}}
  if(a.copyTimer<=0){const near=agents.filter(b=>b!==a&&Math.hypot(a.x-b.x,a.z-b.z)<1.25);
   if(near.length){const leader=near.sort((p,q)=>p.speedNow-q.speedNow).at(-1);a.style=leader.style;a.speed=mix(a.speed,leader.speed,.7);a.lane=mix(a.lane,leader.lane,.42);a.inherit=2.5;exchange(a,leader);event('A WALKING PATTERN IS INHERITED')}
   a.copyTimer=rand(7,16)
  }
  if(a.inherit>0){a.inherit=Math.max(0,a.inherit-dt);const targetColour=PALETTE[a.style%4],c=new THREE.Color(a.colour).lerp(new THREE.Color(targetColour),1-Math.exp(-dt*1.1));a.colour=c.getHex()}
 }
 if(t-lastDeposit>.10){
  lastDeposit=t;
  for(let i=0;i<density.length;i++)density[i]*=.994;
  for(const a of agents)deposit(a.x,a.z,.06);
  // A local diffusive field, fed by footfall and repeated routes.
  const previous=density.slice();
  for(let z=1;z<GH-1;z++)for(let x=1;x<GW-1;x++){
   const k=z*GW+x;density[k]=Math.min(4,previous[k]*.88+.03*(previous[k-1]+previous[k+1]+previous[k-GW]+previous[k+GW]));
  }
 }
 signals=signals.filter(e=>t-e.at<e.life);

}
async function loadAvatars(){
 const count=testMode?1:(mobile?2:3);
 for(let i=0;i<count;i++){
  setStatus('A street remembers.','Loading captured figure '+(i+1)+' / '+count,50+(i/count)*45);
  const g=await Promise.race([GVRM.load(FILES[i%3],scene,camera,renderer,'sample'+[4,5,9][i%3]+'.gvrm'),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Captured figure '+(i+1)+' timed out')),90000))]);g.gs.visible=false;
  await g.changeFBX(WALK);
  const action=g.character.action,clip=action?.getClip();
  if(!action||!clip?.tracks?.length)throw Error('Walking clip did not bind to avatar '+(i+1));
  // Remove horizontal root motion; the simulation supplies translation.
  for(const track of clip.tracks)if(track.name.endsWith('.position')){
   for(let j=0;j<track.values.length;j+=3){track.values[j]=track.values[0];track.values[j+2]=track.values[2]}
  }
  action.reset().setEffectiveWeight(1).play();action.time=(i*.31)%clip.duration;g.character.currentMixer.update(0);
  makeAgent(g,i);window.urbanSignalsState.avatars=agents.length;window.urbanSignalsState.walkTracks=clip.tracks.length;renderer.render(scene,camera)
 }
}
async function loadStatic(){
 pcDevice=await pc.createGraphicsDevice(city,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=pcDevice;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 pcApp=new pc.AppBase(city);pcApp.init(opts);pcApp.setCanvasFillMode(pc.FILLMODE_NONE);pcApp.setCanvasResolution(pc.RESOLUTION_AUTO);pcApp.autoRender=false;
 const gs=pcApp.scene.gsplat;gs.radialSorting=true;gs.splatBudget=testMode?350000:(mobile?1000000:0);gs.lodUnderfillLimit=0;
 pcCamera=new pc.Entity('fixed street camera');pcCamera.addComponent('camera',{clearColor:new pc.Color(.035,.042,.052),fov:36,nearClip:.12,farClip:180,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});
 pcApp.root.addChild(pcCamera);pcCamera.setPosition(-2.7,4.9,35.8);pcCamera.lookAt(-1.25,1.75,24.0);
 resize();
 const attach=asset=>{if(sceneAttached)return;sceneAttached=true;const splat=new pc.Entity('photographic street');splat.addComponent('gsplat',{asset,unified:true});splat.setLocalEulerAngles(0,0,180);pcApp.root.addChild(splat);pcApp.renderNextFrame=true;
  window.urbanSignalsState.city=true;setStatus('A street remembers.','Streaming the street and preparing captured figures',40);
  if(!added){added=true;afterScene()}
 };
 pcApp.systems.gsplat.on('frame:ready',(cam,layer,isReady,loading)=>{
  if(!sceneAttached)return;loadingTotal=Math.max(loadingTotal,loading||0);
  settled=loading===0?settled+1:0;if(settled>=8){citySettled=true;window.urbanSignalsState.citySettled=true}
 });
 pcApp.on('update',()=>{if(!citySettled)pcApp.renderNextFrame=true});
 pcApp.start();
 function fetchScene(url){return new Promise((resolve,reject)=>{const asset=new pc.Asset('Artillery Passage','gsplat',{url});const timer=setTimeout(()=>reject(new Error('Street index timed out')),20000);asset.on('error',e=>{clearTimeout(timer);reject(e)});asset.ready(()=>{clearTimeout(timer);resolve(asset)});pcApp.assets.add(asset);pcApp.assets.load(asset)})}
 let asset;try{asset=await fetchScene(SCENE)}catch{asset=await fetchScene('https://raw.githubusercontent.com/willeastcott/splat-walk/main/public/scene/lod-meta.json')}
 attach(asset);
}
async function afterScene(){
 try{setStatus('A street remembers.','Preparing the moving Gaussian figures',50);const data=await fetch(new URL('./scan-field.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('Scan metadata unavailable');return r.json()});score=new UrbanScore(data.nodes,ground);await loadAvatars();ready=true;window.urbanSignalsState.ready=true;$('loading').hidden=true;$('register').hidden=false;updateCamera(0);if(testMode)begin(false);else $('playPanel').hidden=false;}
 catch(e){fail(e)}
}
function fail(e){failed=true;window.urbanSignalsState.error=e?.message||String(e);console.error(e);$('loading').hidden=false;$('loadingTitle').textContent='The field could not initialise';$('loadingText').textContent=e?.message||String(e);$('retry').hidden=false}
function freezeOutgoing(){
 try{
  dissolve.width=city.width;dissolve.height=city.height;
  dc.clearRect(0,0,dissolve.width,dissolve.height);
  dc.filter=getComputedStyle(city).filter;dc.drawImage(city,0,0,dissolve.width,dissolve.height);
  dc.filter=getComputedStyle(avatarCanvas).filter;dc.drawImage(avatarCanvas,0,0,dissolve.width,dissolve.height);
  dc.filter='none';dc.drawImage(lightCanvas,0,0,dissolve.width,dissolve.height);
  fadeStart=t;
 }catch(e){console.warn('Dissolve snapshot unavailable',e);fadeStart=-100}
}
function ease(v){v=clamp(v,0,1);return v*v*(3-2*v)}
function updateCamera(time){
 const index=Math.min(2,Math.floor(time/60)),u=clamp((time-index*60)/60,0,1),q=SHOTS[index];
 if(index!==shotIndex){if(shotIndex>=0)freezeOutgoing();shotIndex=index}
 const pos=q.from.map((v,i)=>mix(v,q.to[i],u));
 camera.position.set(...pos);camera.fov=q.fov;camera.lookAt(...q.target);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
 if(pcCamera){pcCamera.setPosition(...pos);pcCamera.lookAt(...q.target);pcCamera.camera.fov=q.fov;pcApp.renderNextFrame=true}
 dissolve.style.opacity=String(1-ease((time-fadeStart)/8));
 const endFade=1-ease((time-170)/10),startFade=ease(time/5);
 $('blackout').style.opacity=String(1-startFade*endFade);
}
async function begin(sound){
 if(playing||ended)return;
 $('playPanel').hidden=true;playing=true;clockOrigin=performance.now();last=clockOrigin;
 if(sound&&score){try{const on=await score.toggle();$('sound').textContent=on?'Sound on':'Sound off'}catch(e){$('sound').textContent='Sound unavailable'}}
}
function frame(dt){
 const next=Math.min(DURATION,(performance.now()-clockOrigin)/1000);
 // Fixed-length presentation, even when the display drops frames.
 const step=Math.min(.25,Math.max(0,next-t));t=next;
 simulate(step);score?.update(step,t,agents,exchanges);updateCamera(t);
 renderer.render(scene,camera);renderLight();window.urbanSignalsState.frames++;
 $('elapsed').textContent=String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0');
 $('timeline').style.width=(t/DURATION*100)+'%';
 if(t>eventUntil)$('event').classList.remove('visible');
 if(t>=DURATION){playing=false;ended=true;score?.finish();$('replay').hidden=false}
}
function loop(now){const dt=Math.min(.05,(now-(last||now))/1000);last=now;if(ready&&playing&&!failed){try{frame(dt)}catch(e){fail(e)}}else if(pcApp&&!citySettled&&!failed)pcApp.renderNextFrame=true;requestAnimationFrame(loop)}

const tmp=new THREE.Vector3(),pal=['192,230,222','237,191,121','166,183,245','222,151,178'];
function project(x,y,z){tmp.set(x,y,z).project(camera);return [(tmp.x*.5+.5)*fieldW,(.5-tmp.y*.5)*fieldH,tmp.z]}
function on(p){return p[2]>-1&&p[2]<1&&p[0]>-80&&p[0]<fieldW+80&&p[1]>-80&&p[1]<fieldH+80}
function stroke(a,b,col,alpha,width=.6){
 if(!on(a)||!on(b))return;light.strokeStyle='rgba('+col+','+clamp(alpha,0,1)+')';light.lineWidth=width;light.beginPath();light.moveTo(a[0],a[1]);light.lineTo(b[0],b[1]);light.stroke()
}
function bloom(p,r,col,a){if(!on(p))return;r=Math.max(1,r);const g=light.createRadialGradient(p[0],p[1],0,p[0],p[1],r);g.addColorStop(0,'rgba('+col+','+clamp(a,0,1)+')');g.addColorStop(.22,'rgba('+col+','+clamp(a*.32,0,1)+')');g.addColorStop(1,'rgba('+col+',0)');light.fillStyle=g;light.fillRect(p[0]-r,p[1]-r,r*2,r*2)}
function pixel(p,c,a,r=1){if(!on(p))return;light.fillStyle='rgba('+c+','+clamp(a,0,1)+')';light.fillRect(p[0]-r*.5,p[1]-r*.5,r,r)}
function signalAt(x,z,id){signals.push({x,z,id,at:t,life:9,type:'step'});if(signals.length>55)signals.shift()}
function exchange(a,b){signals.push({x:(a.x+b.x)/2,z:(a.z+b.z)/2,id:a.id,at:t,life:13,type:'exchange',from:a,to:b});exchanges++}
function hash(x,y){let n=Math.sin(x*127.1+y*311.7)*43758.5453;return n-Math.floor(n)}
function groundP(x,z,y=.035){return project(x,ground(z)+y,z)}
function renderLight(){
 light.setTransform(fieldDpr,0,0,fieldDpr,0,0);light.clearRect(0,0,fieldW,fieldH);
 if(!ready)return;light.globalCompositeOperation='lighter';
 // Soft light pools in the photographic scene; these are composited light, not physical relighting.
 for(let i=0;i<6;i++){
  const z=18.5+i*2.65,x=streetX(z)+(i%2?-.93:.95),p=project(x,ground(z)+2.9,z),q=groundP(x,z);
  const pulse=.85+.15*Math.sin(t*.19+i*1.7);
  bloom(p,fieldH*(.055+.02*(i/6)),'240,164,88',.13*pulse);
  bloom(q,fieldH*.12,'224,157,78',.065*pulse);
 }
 // Each occupied cell becomes a fine, pulsing data sample. Neighbours join into a network.
 for(let z=1;z<GH-1;z+=2)for(let x=1;x<GW-1;x+=2){
  const k=z*GW+x,v=density[k];if(v<.035)continue;
  const pos=world(x,z),p=groundP(pos[0],pos[1]),phase=.5+.5*Math.sin(t*1.2-z*.35+x*.29);
  const a=clamp(v*.52,.035,.72),c=pal[(Math.floor(x/13)+Math.floor(z/29))%pal.length],r=hash(x,z)>.9?1.7:.7;
  pixel(p,c,a*(.4+.6*phase),r);
  if(x<GW-3&&density[k+2]>.06&&hash(x,z)>.45){const q=world(x+2,z);stroke(p,groundP(...q),c,a*.35,.45)}
  if(z<GH-3&&density[k+GW*2]>.06){const q=world(x,z+2);stroke(p,groundP(...q),c,a*.24,.45)}
  if(v>.33&&hash(x,z)>.88){const h=.05+Math.min(.8,v*.22),q=groundP(pos[0],pos[1],h);stroke(p,q,c,a*.32,.5);pixel(q,c,a,1.1);if(phase>.92)bloom(q,8,c,a*.13)}
 }
 // Memory waves expand from a measured footfall, intersecting earlier paths.
 for(const e of signals){
  const age=t-e.at,life=1-age/e.life,c=pal[e.id%pal.length],rad=.1+age*(e.type==='exchange'?.29:.19);
  const center=groundP(e.x,e.z);bloom(center,Math.min(fieldH*.08,18+rad*16),c,.11*life);
  const rings=e.type==='exchange'?3:2;
  for(let n=0;n<rings;n++){
   const rr=Math.max(.04,rad-n*.13),alpha=life*(n===0?.45:.16);let prev=null;
   for(let j=0;j<=70;j++){const u=j/70*Math.PI*2,mod=1+.06*Math.sin(u*5+age),p=groundP(e.x+Math.cos(u)*rr*mod,e.z+Math.sin(u)*rr*.68*mod);
    if(prev&&(j%9!==0||n===0))stroke(prev,p,c,alpha,.62);if(j%11===0)pixel(p,c,alpha,1.1);prev=p}
  }
  if(e.type==='exchange'){
   const a=e.from,b=e.to,p=project(a.x,a.y+1.2,a.z),q=project(b.x,b.y+1.2,b.z);let prev=null;
   for(let j=0;j<=50;j++){const u=j/50,x=mix(a.x,b.x,u),z=mix(a.z,b.z,u),y=mix(a.y,b.y,u)+1.05+Math.sin(Math.PI*u)*.9,v=project(x,y,z);if(prev)stroke(prev,v,c,.35*life,.7);if(j%9===0)pixel(v,c,.65*life,1.5);if(Math.abs(u-((age*.48)%1))<.025)bloom(v,13,c,.55*life);prev=v}
  }
 }
 for(const a of agents){
  const c=pal[a.id%pal.length],p=groundP(a.x,a.z),head=project(a.x,a.y+1.55,a.z),scale=clamp(Math.abs(p[1]-head[1]),10,150);
  bloom(p,scale*.65,c,.20);bloom(p,scale*.19,c,.35);
  for(let i=1;i<a.trail.length;i++){
   const u=i/a.trail.length,q=a.trail[i-1],r=a.trail[i];if(Math.hypot(q.x-r.x,q.z-r.z)>.6)continue;
   const P=groundP(q.x,q.z),Q=groundP(r.x,r.z);
   for(let j=-1;j<=1;j++){const f=j*.035*Math.sin(i*.4);stroke(groundP(q.x+f,q.z),groundP(r.x+f,r.z),c,u*u*(j===0?.50:.16),j===0?.85:.45)}
   if(i%5===0){pixel(Q,c,u*.62,1.2);if(i%20===0)bloom(Q,5,c,u*.2)}
  }
  // A little cloud of spatial samples surrounds the lower body, linked to gait phase.
  for(let i=0;i<22;i++){
   const u=i/22*Math.PI*2+Math.sin(t*.5+a.id)*.3,rr=.22+.13*hash(i,a.id),y=.04+hash(i+19,a.id)*.5,pt=project(a.x+Math.cos(u)*rr,a.y+y,a.z+Math.sin(u)*rr);
   pixel(pt,c,.22+.29*Math.pow(.5+.5*Math.sin(a.phase+i*.6),3),i%7===0?1.7:.8)
  }
 }
 score?.draw({ctx:light,project,stroke,pixel,bloom,groundP,h:fieldH,t});
 light.globalCompositeOperation='source-over';
 // Minimal readout outside the image; all numbers describe this simulation.
 $('fieldReadout').textContent=String(agents.length).padStart(2,'0')+' walkers / '+String(exchanges).padStart(3,'0')+' inherited exchanges / '+Math.round(density.reduce((sum,v)=>sum+v,0))+' field energy';
}

function start(){
 $('retry').onclick=()=>location.reload();$('replay').onclick=()=>location.reload();
 $('playSound').onclick=()=>begin(true);$('playSilent').onclick=()=>begin(false);
 $('sound').onclick=async()=>{if(!score||!playing)return;try{const on=await score.toggle();$('sound').textContent=on?'Sound on':'Sound off'}catch(e){$('sound').textContent='Sound unavailable'}};
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)window.hiddenAt=performance.now();else if(window.hiddenAt&&playing){clockOrigin+=performance.now()-window.hiddenAt;window.hiddenAt=0}});
 new ResizeObserver(resize).observe(stage);window.addEventListener('resize',resize);
 window.addEventListener('unhandledrejection',e=>{if(!failed)fail(e.reason)});setupThree();loadStatic().catch(fail);setTimeout(()=>{if(!ready&&!failed){$('loadingText').textContent='The reconstruction is taking longer than expected. The scene may still be streaming.';$('retry').hidden=false}},120000);requestAnimationFrame(loop)
}
start();