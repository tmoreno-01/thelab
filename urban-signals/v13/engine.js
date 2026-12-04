import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.24.0/build/playcanvas.mjs';
const $=s=>document.getElementById(s), V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z), clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
let app,cam,device,asset,entity,mat,centers,scale=1,a,b,events=[],playing=false,t=0,epoch=0,enabled=true,audio=null,voices=[],muted=true,frame=0,observer,objectURL,keys=new Set(),yaw=0,pitch=0,drag=null;
const status=s=>$('status').textContent=s;
function pose(){return {p:cam.getPosition().clone(),q:cam.getRotation().clone()}}
function applyPose(p){cam.setPosition(p.p);cam.setRotation(p.q)}
function resize(){const r=$('stage').getBoundingClientRect();device.maxPixelRatio=Math.min(devicePixelRatio||1,2);app.resizeCanvas(Math.max(1,r.width),Math.max(1,r.height))}
function compile(){mat=app.scene.gsplat.material;mat.getShaderChunks('glsl').set('gsplatModifyVS',`
uniform vec4 uPulse0;
uniform vec4 uPulse1;
uniform vec4 uPulse2;
uniform float uRadius;
uniform float uEnabled;
void modifySplatCenter(inout vec3 center){}
void modifySplatRotationScale(vec3 originalCenter, vec3 modifiedCenter, inout vec4 rotation, inout vec3 scale){}
float pulse(vec3 p,vec4 e){vec3 d=(p-e.xyz)/max(uRadius,.0001);return exp(-dot(d,d)*2.4)*e.w;}
void modifySplatColor(vec3 center,inout vec4 color){
vec3 base=max(color.rgb,vec3(0.0));
float x=pulse(center,uPulse0),y=pulse(center,uPulse1),z=pulse(center,uPulse2);
vec3 spectral=vec3(.22,.85,.72)*x+vec3(1.,.48,.16)*y+vec3(.46,.56,1.)*z;
vec3 response=pow(clamp(base,0.,1.),vec3(.55));
color.rgb=mix(base,base*.78+spectral*(response*1.7+.025),uEnabled);
}`);mat.setParameter('uRadius',scale*.045);mat.setParameter('uEnabled',0);for(let i=0;i<3;i++)mat.setParameter('uPulse'+i,new Float32Array(4));mat.update()}
function measure(){events=[];if(!a||!b)return;if(!centers?.length)throw Error('This resource does not expose CPU-side centres; use a standard PLY.');
const dir=a.q.transformVector(V(0,0,-1)).normalize(),right=a.q.transformVector(V(1,0,0)),up=a.q.transformVector(V(0,1,0)),delta=b.p.clone().sub(a.p),length=Math.max(delta.length(),scale*.035),range=Math.max(length*2,scale*.16),voxel=range/50, map=new Map(),stride=Math.max(1,Math.ceil(centers.length/3/240000));
for(let i=0;i<centers.length;i+=3*stride){const p=V(centers[i],centers[i+1],centers[i+2]);if(!Number.isFinite(p.x+p.y+p.z))continue;const v=p.clone().sub(a.p),d=v.dot(dir),x=v.dot(right),y=v.dot(up);if(d<range*.035||d>range||Math.abs(x)>d*1.1||Math.abs(y)>d*.48)continue;const k=[Math.floor(x/voxel),Math.floor(y/voxel),Math.floor(d/voxel)].join(',');let cell=map.get(k);if(!cell){cell={p:V(),n:0,d:0,x:0,y:0};map.set(k,cell)}cell.p.add(p);cell.n++;cell.d+=d;cell.x+=x;cell.y+=y;}
const bins=Array.from({length:24},()=>[]);for(const c of map.values()){if(c.n<3)continue;c.p.mulScalar(1/c.n);c.d/=c.n;c.x/=c.n;c.y/=c.n;bins[clamp(Math.floor(c.d/range*24),0,23)].push(c)}
for(let i=0;i<24;i++){const cells=bins[i].sort((a,b)=>b.n-a.n);for(const side of [-1,1]){const c=cells.find(c=>c.x*side>0);if(!c)continue;events.push({p:c.p,time:4+i*2.05+(side>0?.6:0),duration:4.5,shape:i%3,weight:clamp(Math.log1p(c.n)/4,.3,1),pan:side*.58,n:c.n})}}
events.sort((a,b)=>a.time-b.time);if(events.length<5)throw Error('Too few measured cells in this view. Set camera A looking into the street.');status(events.length+' measured surface events / local light study. Proxy shadows not yet installed.');$('play').disabled=false;$('sound').disabled=false;$('lights').disabled=false;$('time').disabled=false;}
function energy(e,t){const x=t-e.time;return x<0||x>e.duration?0:smooth(x/.65)*(1-smooth((x-.9)/(e.duration-.9)))*e.weight}
function update(t){if(a&&b){let p=a.p.clone().lerp(a.p,b.p,smooth(t/60)),q=new pc.Quat().slerp(a.q,b.q,smooth(t/60));applyPose({p,q})}for(let i=0;i<3;i++){const event=events.filter(e=>e.shape===i).sort((a,b)=>energy(b,t)-energy(a,t))[0];const k=event?energy(event,t):0;mat.setParameter('uPulse'+i,new Float32Array(event?[event.p.x,event.p.y,event.p.z,k]:[0,0,0,0]))}mat.setParameter('uEnabled',enabled&&events.length?1:0);$('time').value=t;$('clock').textContent='00:'+String(Math.floor(t)).padStart(2,'0').replace('60','60')+' / 01:00'}
function stopAudio(){for(const o of voices){try{o.stop()}catch{}}voices=[]}
function schedule(){stopAudio();if(muted||!audio||!playing)return;const now=audio.currentTime;const scaleNotes=[0,3,7,10,14,17,19];for(const e of events){if(e.time+e.duration<=t)continue;const onset=now+Math.max(0,e.time-t),dur=e.duration-Math.max(0,t-e.time),freq=55*2**(scaleNotes[(e.shape*2+Math.floor(Math.log2(e.n)))%7]/12);for(const ratio of [1,2.001,3]){const o=audio.createOscillator(),g=audio.createGain(),p=audio.createStereoPanner();o.type='sine';o.frequency.value=freq*ratio;p.pan.value=e.pan;g.gain.setValueAtTime(.0001,onset);g.gain.exponentialRampToValueAtTime(.025*e.weight/ratio,onset+Math.min(.6,dur*.3));g.gain.exponentialRampToValueAtTime(.0001,onset+dur);o.connect(g).connect(p).connect(audio.destination);o.start(onset);o.stop(onset+dur+.02);voices.push(o)}}}
function pause(){playing=false;stopAudio();$('play').textContent='Play'}
function play(){if(t>=60)t=0;playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';schedule()}
function tick(){frame=requestAnimationFrame(tick);if(playing){t=Math.min(60,(performance.now()-epoch)/1000);update(t);if(t>=60)pause()}else if(keys.size){const d=V();if(keys.has('w'))d.z--;if(keys.has('s'))d.z++;if(keys.has('a'))d.x--;if(keys.has('d'))d.x++;if(d.lengthSq()>0)cam.translateLocal(d.normalize().mulScalar(scale*.0015))}}
function dispose(){cancelAnimationFrame(frame);observer?.disconnect();stopAudio();app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL);app=null;keys.clear();a=b=null;events=[];t=0;playing=false}
export async function open(file){dispose();const canvas=$('city');canvas.hidden=false;try{device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_AUTO);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:new pc.Color(0,0,0),fov:37,nearClip:.01,farClip:10000});app.root.addChild(cam);resize();app.start();observer=new ResizeObserver(resize);observer.observe($('stage'));objectURL=URL.createObjectURL(file);asset=new pc.Asset(file.name,'gsplat',{url:objectURL,filename:file.name});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});centers=asset.resource.centers;const box=asset.resource.aabb;scale=Math.max(box.halfExtents.length(),.1);entity=new pc.Entity('authorised source');entity.addComponent('gsplat',{asset,unified:true});app.root.addChild(entity);cam.setPosition(box.center.clone().add(V(0,0,scale*.8)));cam.lookAt(box.center);yaw=0;pitch=0;compile();status('Loaded '+asset.resource.numSplats.toLocaleString()+' Gaussians. Frame the street and set camera A and B.');$('play').disabled=$('time').disabled=$('sound').disabled=$('lights').disabled=true;tick()}catch(e){dispose();throw e}}
$('city').onpointerdown=e=>{pause();drag=[e.clientX,e.clientY];e.currentTarget.setPointerCapture(e.pointerId)};
$('city').onpointermove=e=>{if(!drag||!cam)return;yaw-=(e.clientX-drag[0])*.15;pitch=clamp(pitch-(e.clientY-drag[1])*.15,-85,85);cam.setEulerAngles(pitch,yaw,0);drag=[e.clientX,e.clientY]};
$('city').onpointerup=$('city').onpointercancel=()=>drag=null;
$('city').onwheel=e=>{if(!cam)return;e.preventDefault();pause();cam.translateLocal(0,0,clamp(e.deltaY,-100,100)*scale*.00025)};
window.addEventListener('keydown',e=>{if(cam&&'wasd'.includes(e.key.toLowerCase())&&e.key.length===1&&e.target.tagName!=='INPUT'){pause();keys.add(e.key.toLowerCase())}});window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));window.addEventListener('blur',()=>keys.clear());
$('start').onclick=()=>{pause();a=pose();status('Camera A set. Move forwards and set camera B.')};$('end').onclick=()=>{pause();if(!a){status('Set camera A first.');return}b=pose();try{measure();t=0;update(t)}catch(e){status(e.message)}};
$('play').onclick=()=>playing?pause():play();$('time').oninput=e=>{pause();t=+e.target.value;update(t)};$('lights').onclick=()=>{enabled=!enabled;$('lights').textContent='Light study '+(enabled?'on':'off');mat.setParameter('uEnabled',enabled?1:0)};
$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;schedule()}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
