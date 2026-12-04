import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import * as THREE from 'three';
import { GVRM } from './gvrm-compact.js';

const $=id=>document.getElementById(id),stage=$('stage'),city=$('city'),avatarCanvas=$('avatars');
const mobile=matchMedia('(pointer:coarse)').matches,testMode=new URLSearchParams(location.search).has('test'),SCENE='https://willeastcott.github.io/splat-walk/scene/lod-meta.json';
const FILES=['sample4','sample5','sample9'].map(n=>'https://raw.githubusercontent.com/naruya/gaussian-vrm/f6f552a24f7c2b7fb0d8c73f9c0b5581273b1e4c/assets/'+n+'.gvrm');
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
 if(pcApp){pcDevice.maxPixelRatio=Math.min(devicePixelRatio||1,testMode?1:(mobile?1.35:1.9),2160/h);pcApp.resizeCanvas(w,h);pcApp.renderNextFrame=true}
 if(renderer&&camera){renderer.setPixelRatio(Math.min(devicePixelRatio||1,testMode?1:(mobile?1.1:1.6)));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
}
function setupThree(){
 scene=new THREE.Scene();scene.background=null;camera=new THREE.PerspectiveCamera(50,1,.12,180);
 camera.position.set(-2.35,8.9,36.1);camera.lookAt(-1.9,1.4,25.4);
 renderer=new THREE.WebGLRenderer({canvas:avatarCanvas,alpha:true,antialias:false,powerPreference:'high-performance',premultipliedAlpha:false});
 renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;renderer.autoClear=true;
 scene.add(new THREE.AmbientLight(0xffffff,.8));makeShadows();makeContours();resize()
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
function bonesFor(gvrm){
 const h=gvrm.character.currentVrm.humanoid,o={};
 for(const n of ['leftUpperLeg','rightUpperLeg','leftLowerLeg','rightLowerLeg','leftFoot','rightFoot','leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm','spine','chest','head','hips']){
  const node=h.getNormalizedBoneNode(n);if(node)o[n]={node,base:node.rotation.clone()}
 }return o
}
function bone(b,n,x=0,y=0,z=0){const q=b[n];if(q)q.node.rotation.set(q.base.x+x,q.base.y+y,q.base.z+z)}
function pose(a){
 const b=a.bones,s=Math.sin(a.phase),active=a.speedNow>.08?1:.07;
 bone(b,'leftUpperLeg',.34*s*active);bone(b,'rightUpperLeg',-.34*s*active);
 bone(b,'leftLowerLeg',.58*Math.max(0,-s)*active);bone(b,'rightLowerLeg',.58*Math.max(0,s)*active);
 bone(b,'leftFoot',-.14*Math.max(0,s)*active);bone(b,'rightFoot',-.14*Math.max(0,-s)*active);
 bone(b,'leftUpperArm',.23*Math.sin(a.phase+Math.PI)*active,0,-.90);bone(b,'rightUpperArm',.23*Math.sin(a.phase)*active,0,.90);
 bone(b,'leftLowerArm',.10+.07*Math.sin(a.phase+Math.PI));bone(b,'rightLowerArm',.10+.07*Math.sin(a.phase));
 bone(b,'spine',-.018*active+.018*Math.sin(a.phase*2),0,.012*Math.sin(a.phase));
 bone(b,'chest',.012*Math.sin(a.phase*2));bone(b,'head',0,.012*Math.sin(a.phase*.5),.008*Math.sin(a.phase));
 bone(b,'hips',0,.018*Math.sin(a.phase),.012*Math.sin(a.phase*2))
}
function makeAgent(gvrm,i){
 const dir=i%2===0?1:-1,z=25.2+i*2.05,lane=(i%3-1)*.25+rand(-.08,.08),x=streetX(z)+lane,group=gvrm.character.currentVrm.scene;
 const rot0=group.rotation0?.y||0;group.position.set(x,ground(z),z);group.rotation.y=(dir>0?0:Math.PI)+rot0;
 const a={id:i,gvrm,group,bones:bonesFor(gvrm),dir,z,x,y:ground(z),lane,speed:rand(.62,1.02),speedNow:0,phase:rand(0,TAU),style:i%3,inherit:0,copyTimer:rand(7,15),pause:rand(.5,3),dist:0,trail:[],lastTrail:0,lastEcho:0,shadow:shadow(),line:null,glow:null,colour:PALETTE[i%4]};
 a.shadow.position.set(x,a.y+.025,z);agents.push(a)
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
   if(a.z>32.2||a.z<13.2){a.dir*=-1;a.pause=rand(.3,1.2);a.speed=rand(.62,1.02);a.lane=clamp(a.lane+rand(-.14,.14),-.45,.45);event('A ROUTE REVERSES')}
  }
  a.y=ground(a.z);a.phase+=dt*(1.15+a.speedNow*4.4);
  const target=(a.dir>0?0:Math.PI)+(a.group.rotation0?.y||0);a.group.rotation.y+=Math.atan2(Math.sin(target-a.group.rotation.y),Math.cos(target-a.group.rotation.y))*(1-Math.exp(-dt*4));
  a.group.position.set(a.x,a.y+.018*Math.sin(a.phase*2)*(a.speedNow>.08?1:.12),a.z);pose(a);a.gvrm.character.currentVrm.humanoid.update();a.group.updateMatrixWorld(true);a.gvrm.update();
  a.shadow.position.set(a.x,a.y+.024,a.z);a.shadow.material.opacity=.65+Math.min(.2,a.speedNow*.12);
  if(t-a.lastTrail>.12){a.lastTrail=t;a.trail.push({x:a.x,z:a.z});if(a.trail.length>140)a.trail.shift();if(t-a.lastEcho>2.2){a.lastEcho=t;echo(a.x,a.z)}}
  if(a.copyTimer<=0){const near=agents.filter(b=>b!==a&&Math.hypot(a.x-b.x,a.z-b.z)<1.25);
   if(near.length){const leader=near.sort((p,q)=>p.speedNow-q.speedNow).at(-1);a.style=leader.style;a.speed=mix(a.speed,leader.speed,.7);a.lane=mix(a.lane,leader.lane,.42);a.inherit=2.5;relation(a,leader);event('A WALKING PATTERN IS INHERITED')}
   a.copyTimer=rand(7,16)
  }
  if(a.inherit>0){a.inherit=Math.max(0,a.inherit-dt);const targetColour=PALETTE[a.style%4],c=new THREE.Color(a.colour).lerp(new THREE.Color(targetColour),1-Math.exp(-dt*1.1));a.colour=c.getHex()}
 }
 if(t-lastDeposit>.12){lastDeposit=t;for(let i=0;i<density.length;i++)density[i]*=.997;for(const a of agents)deposit(a.x,a.z,.095)}
 if(t-lastTrail>.34){lastTrail=t;for(const a of agents)trail(a)}
 if(t-lastContour>.55){lastContour=t;updateContours()}
 updateLinks(dt);
 for(let i=echoes.length-1;i>=0;i--){const e=echoes[i];e.userData.age+=dt;const q=e.userData.age/2.5;e.scale.setScalar(1+q*5);e.material.opacity=.42*(1-q);if(q>=1){scene.remove(e);e.geometry.dispose();e.material.dispose();echoes.splice(i,1)}}
}
async function loadAvatars(){
 const count=testMode?1:(mobile?2:3);
 for(let i=0;i<count;i++){
  setStatus('A street remembers.','Loading captured figure '+(i+1)+' / '+count,50+(i/count)*45);
  const g=await Promise.race([GVRM.load(FILES[i%3],scene,camera,renderer,'sample'+[4,5,9][i%3]+'.gvrm'),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Captured figure '+(i+1)+' timed out')),90000))]);makeAgent(g,i);window.urbanSignalsState.avatars=agents.length;renderer.render(scene,camera)
 }
}
async function loadStatic(){
 pcDevice=await pc.createGraphicsDevice(city,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=pcDevice;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 pcApp=new pc.AppBase(city);pcApp.init(opts);pcApp.setCanvasFillMode(pc.FILLMODE_NONE);pcApp.setCanvasResolution(pc.RESOLUTION_AUTO);pcApp.autoRender=false;
 const gs=pcApp.scene.gsplat;gs.radialSorting=true;gs.splatBudget=testMode?350000:(mobile?1000000:0);gs.lodUnderfillLimit=0;
 pcCamera=new pc.Entity('fixed street camera');pcCamera.addComponent('camera',{clearColor:new pc.Color(.79,.80,.77),fov:50,nearClip:.12,farClip:180,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});
 pcApp.root.addChild(pcCamera);pcCamera.setPosition(-2.35,8.9,36.1);pcCamera.lookAt(-1.9,1.4,25.4);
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
 try{setStatus('A street remembers.','Preparing the moving Gaussian figures',50);await loadAvatars();ready=true;window.urbanSignalsState.ready=true;$('loading').hidden=true;$('register').hidden=false;event('THE STREET BEGINS TO REMEMBER')}
 catch(e){fail(e)}
}
function fail(e){failed=true;window.urbanSignalsState.error=e?.message||String(e);console.error(e);$('loading').hidden=false;$('loadingTitle').textContent='The field could not initialise';$('loadingText').textContent=e?.message||String(e);$('retry').hidden=false}
function frame(dt){
 t+=dt;simulate(dt);renderer.render(scene,camera);window.urbanSignalsState.frames++;
 if(pcApp&&!citySettled&&t-lastCity>1/30){pcApp.renderNextFrame=true;lastCity=t}
 if(t>eventUntil)$('event').classList.remove('visible')
}
function loop(now){if(!last)last=now;const dt=Math.min(.05,(now-last)/1000);last=now;if(ready&&!failed){try{frame(dt)}catch(e){fail(e)}}else if(pcApp&&!citySettled&&!failed)pcApp.renderNextFrame=true;requestAnimationFrame(loop)}
function start(){
 $('retry').onclick=()=>location.reload();new ResizeObserver(resize).observe(stage);window.addEventListener('resize',resize);
 window.addEventListener('unhandledrejection',e=>{if(!failed)fail(e.reason)});setupThree();loadStatic().catch(fail);setTimeout(()=>{if(!ready&&!failed){$('loadingText').textContent='The reconstruction is taking longer than expected. The scene may still be streaming.';$('retry').hidden=false}},120000);requestAnimationFrame(loop)
}
start();