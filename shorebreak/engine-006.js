import * as THREE from "three";
import {GLTFLoader} from "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js";
const B={x0:-9.5,x1:8.2,z0:-5.2,z1:5.2,y0:-.87,y1:6};
const stage=document.getElementById("stage"),status=document.getElementById("status"),canvas=document.getElementById("canvas");
const renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:"high-performance"});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;
const scene=new THREE.Scene();scene.background=new THREE.Color(0xa4a6aa);
const camera=new THREE.PerspectiveCamera(39,1,.1,100);
let az=.92,elev=.13,radius=12.5,drag=null,paused=false,ready=false,pending=false,worker;
const sun=new THREE.Vector3(-.42,.77,.44).normalize();
scene.add(new THREE.HemisphereLight(0xe5e9f4,0x77756b,1.12));
const light=new THREE.DirectionalLight(0xffeee1,2.6);light.position.copy(sun).multiplyScalar(20);scene.add(light);
const terrain=new THREE.Group();scene.add(terrain);
// Place the actual scan in the solver's world coordinates. A nested offset
// group preserves any authored GLTF root transform. Never stretch the scan.
let scanName="",terrainInfo="";
async function loadCliff(asset){
 let src="https://dl.polyhaven.org/file/ph-assets/Models/gltf/4k/"+asset+"/"+asset+"_4k.gltf";
 try{const res=await fetch("https://api.polyhaven.com/files/"+asset);if(res.ok){const a=await res.json();src=a.gltf?.["4k"]?.gltf?.url||a.gltf?.["2k"]?.gltf?.url||a.gltf?.["1k"]?.gltf?.url||src;}}catch(e){}
 const gltf=await new GLTFLoader().loadAsync(src),model=gltf.scene;
 terrain.clear();terrain.position.set(0,0,0);terrain.rotation.set(0,0,0);terrain.scale.setScalar(1);
 terrain.add(model);terrain.updateMatrixWorld(true);
 const box=new THREE.Box3().setFromObject(model),c=box.getCenter(new THREE.Vector3()),s=box.getSize(new THREE.Vector3());
 if(!Number.isFinite(s.x+s.y+s.z)||Math.min(s.x,s.y,s.z)<.00001)throw Error("Invalid cliff scan bounds");
 const offset=new THREE.Group();terrain.remove(model);offset.add(model);offset.position.copy(c).multiplyScalar(-1);terrain.add(offset);
 const scale=Math.min(18/Math.max(s.x,s.z),Math.max(9.8/Math.max(s.x,s.z),2.9/s.y));
 terrain.scale.setScalar(scale);
 // Position the upper surface above sea level even for naturally shallow scans.
 // The previous version anchored the bottom and then incorrectly required a
 // cell over one metre high. The actual obstacle is defined relative to water.
 terrain.position.set(-4.9,2.3-scale*s.y*.5,-.45);
 model.traverse(m=>{if(m.isMesh){for(const mat of Array.isArray(m.material)?m.material:[m.material]){if(mat.map)mat.map.anisotropy=Math.min(12,renderer.capabilities.getMaxAnisotropy());mat.roughness=.83;}}});
 terrain.updateMatrixWorld(true);scanName=asset;return model;
}
function collisionEnvelope(){
 const w=156,h=100,x0=B.x0-.1,z0=B.z0-.1,dx=(B.x1-B.x0+.2)/(w-1),dz=(B.z1-B.z0+.2)/(h-1);
 const y=new Float32Array(w*h);y.fill(B.y0);
 const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
 const splat=(x,z,height)=>{
  const i=Math.round((x-x0)/dx),j=Math.round((z-z0)/dz);
  if(i>=0&&j>=0&&i<w&&j<h&&Number.isFinite(height))y[j*w+i]=Math.max(y[j*w+i],height);
 };
 terrain.updateMatrixWorld(true);
 terrain.traverse(m=>{if(!m.isMesh||!m.geometry?.attributes?.position)return;const p=m.geometry.attributes.position,idx=m.geometry.index,n=idx?idx.count:p.count;
 for(let k=0;k+2<n;k+=3){
 a.fromBufferAttribute(p,idx?idx.getX(k):k).applyMatrix4(m.matrixWorld);b.fromBufferAttribute(p,idx?idx.getX(k+1):k+1).applyMatrix4(m.matrixWorld);c.fromBufferAttribute(p,idx?idx.getX(k+2):k+2).applyMatrix4(m.matrixWorld);
 // Include fine triangles and vertical faces that would otherwise disappear
 // when their projection misses every grid centre.
 splat(a.x,a.z,a.y);splat(b.x,b.z,b.y);splat(c.x,c.z,c.y);
 splat((a.x+b.x+c.x)/3,(a.z+b.z+c.z)/3,(a.y+b.y+c.y)/3);
 const den=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);if(Math.abs(den)<1e-9)continue;
 const i0=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-x0)/dx)),i1=Math.min(w-1,Math.ceil((Math.max(a.x,b.x,c.x)-x0)/dx)),j0=Math.max(0,Math.floor((Math.min(a.z,b.z,c.z)-z0)/dz)),j1=Math.min(h-1,Math.ceil((Math.max(a.z,b.z,c.z)-z0)/dz));
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const x=x0+i*dx,z=z0+j*dz,u=((b.z-c.z)*(x-c.x)+(c.x-b.x)*(z-c.z))/den,v=((c.z-a.z)*(x-c.x)+(a.x-c.x)*(z-c.z))/den,t=1-u-v;if(u>=-.012&&v>=-.012&&t>=-.012)y[j*w+i]=Math.max(y[j*w+i],u*a.y+v*b.y+t*c.y);}
 }
 });
 // Close small sampling holes only; preserve open water and the scan silhouette.
 const src=y.slice();for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){const k=j*w+i;if(src[k]>B.y0+.02)continue;const v=[src[k-1],src[k+1],src[k-w],src[k+w]].filter(a=>a>B.y0+.02);if(v.length>=3)y[k]=v.reduce((a,b)=>a+b,0)/v.length;}
 let occupied=0,peak=B.y0;
 for(const v of y){peak=Math.max(peak,v);if(v>B.y0+.16)occupied++;}
 return {w,h,x0,z0,dx,dz,y,occupied,peak};
}
async function prepareCliff(){
 const errors=[];
 for(const asset of ["coastal_cliff_04","coastal_cliff_01"]){
  try{
   status.textContent="06 / loading "+asset.replaceAll("_"," ");
   await loadCliff(asset);
   // If the scan's highest area lies outside the water domain, reposition
   // the same asset, regenerate collision heights, and validate again.
   let ground=collisionEnvelope();
   if(ground.occupied<24||ground.peak<-.15){
    terrain.position.x=-3.5;terrain.position.z=0;terrain.updateMatrixWorld(true);
    ground=collisionEnvelope();
   }
   if(ground.occupied>=24&&ground.peak>=-.15){
    terrainInfo=scanName.replaceAll("_"," ")+" · "+ground.occupied+" terrain cells";return ground;
   }
   errors.push(asset+": "+ground.occupied+" cells, peak "+ground.peak.toFixed(2)+" m");
  }catch(err){errors.push(asset+": "+err.message);}
 }
 throw Error("Cliff collision preparation failed ("+errors.join("; ")+")");
}

// Continuous GPU water; the scan-derived shoreline is shared by the crest,
// reflected swell, foam and spray. No fluid worker or screen-space splat passes.
const ground=await prepareCliff();
const N=256,edgeData=new Uint8Array(N*4),raw=new Float32Array(ground.h),valid=new Float32Array(ground.h);
for(let j=0;j<ground.h;j++){
 let right=B.x0;
 for(let i=0;i<ground.w;i++)if(ground.y[j*ground.w+i]>-.20)right=Math.max(right,ground.x0+i*ground.dx);
 raw[j]=right;valid[j]=right>B.x0+.1?1:0;
}
if(!valid.some(v=>v>0))throw Error("No shoreline intersects the water level");
let first=valid.findIndex(v=>v>0),last=valid.lastIndexOf(1);
for(let i=0;i<raw.length;i++)if(!valid[i]){
 let a=i-1,c=i+1;while(a>=0&&!valid[a])a--;while(c<raw.length&&!valid[c])c++;
 raw[i]=a>=0&&c<raw.length?raw[a]+(raw[c]-raw[a])*(i-a)/(c-a):raw[Math.max(first,Math.min(last,i<first?first:last))];
}
const filtered=raw.map((v,i)=>{let sum=0,n=0;for(let k=-2;k<=2;k++){const j=Math.max(0,Math.min(raw.length-1,i+k)),w=3-Math.abs(k);sum+=raw[j]*w;n+=w;}return sum/n;});
for(let i=0;i<N;i++){
 const q=i/(N-1)*(ground.h-1),a=Math.floor(q),b=Math.min(ground.h-1,a+1),f=q-a,x=filtered[a]*(1-f)+filtered[b]*f,v=valid[a]*(1-f)+valid[b]*f;
 const encoded=Math.round(65535*THREE.MathUtils.clamp((x-B.x0)/(B.x1-B.x0),0,1));
 edgeData[i*4]=encoded>>8;edgeData[i*4+1]=encoded&255;edgeData[i*4+2]=Math.round(v*255);edgeData[i*4+3]=255;
}
const edgeTex=new THREE.DataTexture(edgeData,N,1,THREE.RGBAFormat,THREE.UnsignedByteType);
edgeTex.minFilter=edgeTex.magFilter=THREE.LinearFilter;edgeTex.generateMipmaps=false;edgeTex.needsUpdate=true;
const time={value:0},force={value:1.15},uShore={value:edgeTex},uShoreZ={value:new THREE.Vector2(ground.z0,ground.z0+(ground.h-1)*ground.dz)};
const uSun={value:sun},uResolution={value:1};
const shared=`
uniform float uTime,uForce;uniform sampler2D uShore;uniform vec2 uShoreZ;
const float PI=3.14159265;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return .57*noise(p)+.28*noise(p*2.03+17.3)+.15*noise(p*4.17-8.1);}
vec2 shore(float z){float u=clamp((z-uShoreZ.x)/(uShoreZ.y-uShoreZ.x),0.,1.);vec3 s=texture2D(uShore,vec2(u,.5)).rgb;float x=-9.5+17.7*(s.r*65280.+s.g*255.)/65535.;float fade=smoothstep(uShoreZ.x,uShoreZ.x+.7,z)*(1.-smoothstep(uShoreZ.y-.7,uShoreZ.y,z));return vec2(x,s.b*fade);}
float localPhase(float t,float z){return mod(t+1.35+.19*sin(z*.85)+.12*sin(z*2.1),6.6);}
float gauss(float x,float w){float q=x/w;return exp(-q*q);}
float pulse(float phase){return smoothstep(.05,.55,phase)*(1.-smoothstep(3.0,3.85,phase));}
vec4 wave(vec2 p){
 vec2 sh=shore(p.y);float d=p.x-sh.x,phase=localPhase(uTime,p.y);
 float crest=7.7-phase*3.0,rel=d-crest;
 float amp=uForce*(.64+.17*sin(p.y*1.45+floor((uTime+1.35)/6.6)*1.7));
 float nearShore=sh.y*smoothstep(-2.,0.,d)*(1.-smoothstep(8.,12.,d));
 float steep=smoothstep(3.7,.4,crest); // replaced below with defined-order smoothstep
 float a=amp*pulse(phase)*nearShore;
 float packet=gauss(rel,1.12),peak=gauss(rel,.53);
 // Crest has an asymmetric, horizontally displaced lip, rather than spheres.
 float runup=gauss(d,.53)*gauss(phase-2.60,.46)*sh.y*uForce;
 float rebound=gauss(d-(phase-2.65)*2.1,.92)*smoothstep(2.65,3.1,phase)*(1.-smoothstep(4.1,5.1,phase))*sh.y*uForce;
 float y=a*(.46*packet+.78*peak*(.58+.42*steep))+.76*runup+.21*rebound;
 float x=-a*(.26*packet+.38*peak*steep)-.13*runup;
 float foam=clamp(a*peak*(.30+.8*steep)+runup*1.25+rebound*.38,0.,1.);
 return vec4(x,y,foam,nearShore);
}
vec3 surface(vec2 p){
 vec4 w=wave(p);
 float t=uTime;
 float a=dot(p,vec2(1.68,.77))-t*2.0,b=dot(p,vec2(3.9,-2.1))-t*2.9,c=dot(p,vec2(7.2,4.8))-t*3.5;
 float height=.071*sin(a)+.031*sin(b)+.015*sin(c)+w.y;
 return vec3(p.x+w.x+.022*cos(a),-.17+height,p.y+.013*cos(b));
}
`.replace("smoothstep(3.7,.4,crest)","(1.-smoothstep(.4,3.7,crest))");
const uniforms={uTime:time,uForce:force,uShore,uShoreZ,uSun};
const waterMat=new THREE.ShaderMaterial({uniforms,side:THREE.DoubleSide,vertexShader:shared+`
varying vec3 vWorld;varying vec2 vBase;varying vec3 vNormal;varying vec2 vData;
void main(){vec2 p=position.xz;vec3 w=surface(p);vec3 dx=surface(p+vec2(.035,0.))-surface(p-vec2(.035,0.)),dz=surface(p+vec2(0.,.035))-surface(p-vec2(0.,.035));
vWorld=w;vBase=p;vNormal=normalize(cross(dz,dx));vec4 q=wave(p);vData=q.zw;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}
`,fragmentShader:shared+`
uniform vec3 uSun;varying vec3 vWorld;varying vec2 vBase;varying vec3 vNormal;varying vec2 vData;
vec3 skyColor(vec3 r){float h=clamp(r.y,0.,1.);vec3 c=mix(vec3(.46,.49,.51),vec3(.19,.27,.35),pow(h,.52));float cloud=fbm(r.xz*5.0+vec2(r.y*3.));c=mix(c,vec3(.64,.65,.65),smoothstep(.48,.74,cloud)*.58);return c+vec3(.85,.79,.67)*pow(max(dot(r,uSun),0.),52.)*.55;}
void main(){
 vec2 p=vBase,sh=shore(p.y);float d=p.x-sh.x,ph=localPhase(uTime,p.y),t=uTime;
 vec3 n=normalize(vNormal);
 // Several independent capillary wave bands, world locked and advecting.
 vec2 q=p+vec2(t*.35,-t*.07);float a=dot(q,vec2(17.3,9.1))+noise(q*2.2)*2.9,b=dot(q,vec2(-10.8,24.4))+noise(q*3.4)*2.2,c=dot(q,vec2(53.2,-39.7));
 vec2 perturb=vec2(cos(a)*.055+cos(b)*.032+cos(c)*.013,sin(a)*.036+cos(b)*.052-sin(c)*.014);
 n=normalize(n+vec3(perturb.x,0.,perturb.y));if(!gl_FrontFacing)n=-n;
 vec3 v=normalize(cameraPosition-vWorld);if(dot(n,v)<0.)n=-n;
 float fres=.024+.976*pow(1.-clamp(dot(n,v),0.,1.),5.);vec3 r=reflect(-v,n);
 float highlight=pow(max(dot(n,normalize(v+uSun)),0.),95.),wide=pow(max(dot(n,normalize(v+uSun)),0.),15.);
 float body=clamp(vWorld.y*.55+.32,0.,1.);
 vec3 deep=mix(vec3(.014,.039,.053),vec3(.039,.115,.129),body);
 float shoreTint=sh.y*exp(-abs(d)*.36);deep=mix(deep,vec3(.069,.082,.073),shoreTint*.34);
 vec3 refl=skyColor(r);refl=mix(refl,vec3(.27,.25,.19),shoreTint*.47*smoothstep(-.05,.3,-r.x));
 vec3 col=mix(deep,refl,fres*.91+.07)+vec3(1.,.92,.77)*(highlight*.94+wide*.052);
 // Foam is a multiscale, advected lace field, concentrated at the breaking
 // crest, impact and retreat. Fine bubbles are shading, not oversized dots.
 vec2 fuv=p+vec2(t*.68,0.);float warp=fbm(fuv*2.7);
 float broad=fbm(fuv*4.5+vec2(warp*2.1,warp*1.2));
 float fine=noise(fuv*34.+vec2(warp*3.,-warp*2.)),micro=noise(fuv*105.);
 float lace=1.-smoothstep(.018,.095,abs(noise(fuv*13.+warp*3.)-.49));
 float wash=sh.y*gauss(d-(ph-2.8)*1.7,1.25)*smoothstep(2.65,3.0,ph)*(1.-smoothstep(4.5,5.8,ph))*.57*uForce;
 float edge=sh.y*gauss(d,.28)*(.22+.32*gauss(ph-2.9,.84));
 float amount=clamp(vData.x+wash+edge,0.,1.);
 float coverage=smoothstep(.31,.72,amount*.88+broad*.51+fine*.12)*smoothstep(.015,.28,amount);
 coverage=max(coverage,lace*amount*.73);
 float holes=smoothstep(.14,.48,fine*.65+micro*.35);
 coverage=clamp(coverage*(.65+.35*holes),0.,1.);
 vec3 white=mix(vec3(.34,.40,.42),vec3(.94,.95,.93),clamp(.42+broad*.65+fine*.22,0.,1.));
 col=mix(col,white,coverage);
 float fog=1.-exp(-length(cameraPosition-vWorld)*.011);col=mix(col,vec3(.48,.50,.52),fog*.35);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}
`});
// Nonuniform mesh: concentrate vertices in the visible coastal wave region,
// coarsen progressively toward the horizon. No separate flat sea underneath.
function waterGeometry(){
 const nx=256,nz=184,vs=new Float32Array((nx+1)*(nz+1)*3),ind=new Uint32Array(nx*nz*6);
 function axis(t,inner,outer){const a=t*2-1,k=Math.abs(a);return Math.sign(a)*(k<.72?k/.72*inner:inner+(outer-inner)*Math.pow((k-.72)/.28,1.45));}
 let k=0;for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){vs[k++]=axis(i/nx,12,76);vs[k++]=0;vs[k++]=axis(j/nz,8,76);}
 k=0;for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;ind[k++]=a;ind[k++]=c;ind[k++]=b;ind[k++]=b;ind[k++]=c;ind[k++]=d;}
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(vs,3));g.setIndex(new THREE.BufferAttribute(ind,1));return g;
}
const water=new THREE.Mesh(waterGeometry(),waterMat);water.frustumCulled=false;scene.add(water);
// Fine ballistic spray; motion evaluated in the vertex shader. The static
// seed buffer is uploaded once, avoiding JS per-particle simulation and copying.
const maxSpray=64000,particleSeeds=new Float32Array(maxSpray*3),dummy=new Float32Array(maxSpray*3);
let seed=23791;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
for(let i=0;i<maxSpray;i++){particleSeeds[i*3]=random();particleSeeds[i*3+1]=random();particleSeeds[i*3+2]=random();}
const sprayGeo=new THREE.BufferGeometry();sprayGeo.setAttribute("position",new THREE.BufferAttribute(dummy,3));sprayGeo.setAttribute("aSeed",new THREE.BufferAttribute(particleSeeds,3));sprayGeo.setDrawRange(0,maxSpray);
const sprayMat=new THREE.ShaderMaterial({uniforms:{...uniforms,uPixelScale:uResolution},transparent:true,depthWrite:false,vertexShader:shared+`
attribute vec3 aSeed;uniform float uPixelScale;varying float vAlpha;
void main(){
 vec3 s=aSeed;float cycle=floor((uTime+1.35)/6.6),z=mix(uShoreZ.x+.25,uShoreZ.y-.25,s.x);
 vec2 sh=shore(z);float phase=localPhase(uTime,z);
 float birth=2.02+s.y*1.18+.15*hash(vec2(s.x,cycle)),age=phase-birth;
 float life=.38+s.z*.98;
 float power=uForce*(.63+.40*hash(vec2(s.y,cycle+13.)));
 float vx=.28+hash(s.xy*39.+cycle)*2.25,vy=(1.15+3.9*pow(hash(s.zy*19.+cycle),1.5))*power,vz=(hash(s.xz*57.+cycle)-.5)*2.7;
 float initialY=.18+.58*hash(s.yx*23.+cycle)*power;
 vec3 p=vec3(sh.x+.12+s.z*.48,initialY,z)+vec3(vx*age,vy*age-4.905*age*age,vz*age);
 float crest=7.7-phase*3.;float valid=step(0.,age)*step(age,life)*step(-.11,p.y)*sh.y;
 vAlpha=valid*(1.-smoothstep(life*.50,life,age))*(.28+.52*s.z);
 vec4 view=modelViewMatrix*vec4(p,1.);float size=(.003+.010*pow(s.z,3.))*uPixelScale/max(1.,-view.z);
 gl_PointSize=clamp(size,.65,1.65);gl_Position=valid>.01?projectionMatrix*view:vec4(2.,2.,2.,1.);
}
`,fragmentShader:`
varying float vAlpha;void main(){float r=length(gl_PointCoord-.5)*2.;float a=vAlpha*(1.-smoothstep(.05,1.,r));if(a<.022)discard;gl_FragColor=vec4(.95,.97,.98,a);}
`});
const spray=new THREE.Points(sprayGeo,sprayMat);spray.frustumCulled=false;scene.add(spray);
let quality=1,dirty=true,lastTime=performance.now(),report=lastTime,frames=0,fps=60;
function updateCamera(){camera.position.set(Math.sin(az)*Math.cos(elev)*radius,Math.sin(elev)*radius+1.0,Math.cos(az)*Math.cos(elev)*radius);camera.lookAt(-2.8,1.05,-.25);camera.updateMatrixWorld();dirty=true;}
function resize(){const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();uResolution.value=h*renderer.getPixelRatio()/(2*Math.tan(camera.fov*Math.PI/360));updateCamera();}
new ResizeObserver(resize).observe(stage);resize();
canvas.addEventListener("pointerdown",e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];});
canvas.addEventListener("pointermove",e=>{if(!drag)return;az-=(e.clientX-drag[0])*.005;elev=THREE.MathUtils.clamp(elev+(e.clientY-drag[1])*.004,.07,.68);drag=[e.clientX,e.clientY];updateCamera();});
for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,()=>drag=null);
canvas.addEventListener("wheel",e=>{e.preventDefault();radius=THREE.MathUtils.clamp(radius+e.deltaY*.012,8,24);updateCamera();},{passive:false});
const pauseBtn=document.getElementById("pause");
pauseBtn.onclick=()=>{paused=!paused;pauseBtn.textContent=paused?"Play":"Pause";dirty=true;};
document.getElementById("strength").oninput=e=>{force.value=Number(e.target.value);dirty=true;};
document.getElementById("view").onclick=()=>{az=.92;elev=.13;radius=12.5;updateCamera();};
document.getElementById("full").onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else if(stage.requestFullscreen)stage.requestFullscreen().catch(()=>{});else stage.classList.toggle("expanded");};
if(matchMedia("(prefers-reduced-motion: reduce)").matches){paused=true;pauseBtn.textContent="Play";}
const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting;dirty=true;});let visible=true;observer.observe(stage);
function loop(now){
 requestAnimationFrame(loop);const dt=Math.min(.06,(now-lastTime)/1000);lastTime=now;
 if(document.hidden||!visible){report=now;frames=0;return;}
 if(!paused){time.value+=dt;dirty=true;}
 if(dirty){renderer.render(scene,camera);dirty=false;frames++;}
 if(now-report>1800){
  if(!paused){fps=Math.round(frames*1000/(now-report));if(fps<29&&quality>.53){quality*=.84;renderer.setPixelRatio(Math.max(.70,Math.min(devicePixelRatio,1.5)*quality));sprayGeo.setDrawRange(0,Math.round(maxSpray*quality));resize();}}
  status.textContent="06 / "+(paused?"paused":fps+" fps")+" · "+terrainInfo+" · GPU surface / micro-spray";report=now;frames=0;
 }
}
status.textContent="06 / "+terrainInfo+" · GPU water ready";requestAnimationFrame(loop);
