import * as THREE from "three";
import {GLTFLoader} from "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js";
import {B} from "./liquid-005.js";
const stage=document.getElementById("stage"),status=document.getElementById("status"),canvas=document.getElementById("canvas");
const renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:"high-performance"});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.45));renderer.outputColorSpace=THREE.SRGBColorSpace;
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
   status.textContent="05 / loading "+asset.replaceAll("_"," ");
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
const uTime={value:0};
const sea=new THREE.Mesh(new THREE.PlaneGeometry(180,180),new THREE.ShaderMaterial({uniforms:{uTime,uSun:{value:sun}},vertexShader:"varying vec3 vP;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}",fragmentShader:SHADER_SEA()}));
sea.rotation.x=-Math.PI/2;sea.position.y=-.33;scene.add(sea);
function SHADER_SEA(){return `
uniform float uTime;uniform vec3 uSun;varying vec3 vP;
void main(){vec2 p=vP.xz;float a=sin(p.x*4.+p.y*1.7-uTime*2.),b=sin(p.y*5.2-p.x*2.1+uTime*1.3),c=sin(p.x*12.+p.y*8.+uTime*.6);vec3 n=normalize(vec3(.18*a+.05*c,1.,.15*b+.04*c));vec3 v=normalize(cameraPosition-vP);float f=.04+.96*pow(1.-max(dot(n,v),0.),5.);float s=pow(max(dot(n,normalize(v+uSun)),0.),110.);vec3 col=mix(vec3(.025,.066,.080),vec3(.53,.58,.64),f)+s*.65;gl_FragColor=vec4(col,1.);
#include <colorspace_fragment>
}
`;}
const liquidScene=new THREE.Scene(),sprayScene=new THREE.Scene(),screen=new THREE.Scene(),quadCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
const pixelScale={value:700},particleRadius={value:.145};
const particleGeo=new THREE.BufferGeometry(),sprayGeo=new THREE.BufferGeometry();
const cap=100000,sCap=65000;
const positions=new Float32Array(cap*3),foam=new Float32Array(cap),sprayPos=new Float32Array(sCap*3),spraySize=new Float32Array(sCap),sprayAlpha=new Float32Array(sCap);
function attr(g,n,a,size){g.setAttribute(n,new THREE.BufferAttribute(a,size).setUsage(THREE.DynamicDrawUsage));}
attr(particleGeo,"position",positions,3);attr(particleGeo,"aFoam",foam,1);particleGeo.setDrawRange(0,0);
attr(sprayGeo,"position",sprayPos,3);attr(sprayGeo,"aSize",spraySize,1);attr(sprayGeo,"aAlpha",sprayAlpha,1);sprayGeo.setDrawRange(0,0);
const depthMat=new THREE.ShaderMaterial({uniforms:{uScale:pixelScale,uRadius:particleRadius,uProj:{value:camera.projectionMatrix}},vertexShader:`
attribute float aFoam;uniform float uScale,uRadius;varying vec3 vView;varying float vFoam;
void main(){vec4 p=modelViewMatrix*vec4(position,1.);vView=p.xyz;vFoam=aFoam;gl_PointSize=clamp(2.*uRadius*uScale/max(.1,-p.z),1.,100.);gl_Position=projectionMatrix*p;}
`,fragmentShader:`
uniform float uRadius;uniform mat4 uProj;varying vec3 vView;varying float vFoam;
void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;float z=sqrt(1.-r)*uRadius;vec4 clip=uProj*vec4(vView+vec3(p.x*uRadius,-p.y*uRadius,z),1.);gl_FragDepth=clip.z/clip.w*.5+.5;gl_FragColor=vec4(-vView.z-z,vFoam,0.,1.);}
`});
const liquid=new THREE.Points(particleGeo,depthMat);liquid.frustumCulled=false;liquidScene.add(liquid);
const spray=new THREE.Points(sprayGeo,new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uScale:pixelScale},vertexShader:`
attribute float aSize,aAlpha;uniform float uScale;varying float vA;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(aSize*uScale/max(.1,-p.z),.8,2.8);vA=aAlpha;gl_Position=projectionMatrix*p;}
`,fragmentShader:`
varying float vA;void main(){float d=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.12,1.,d))*vA;if(a<.03)discard;gl_FragColor=vec4(vec3(.95,.97,.98),a);}
`}));spray.frustumCulled=false;scene.add(spray);
const rtScene=new THREE.WebGLRenderTarget(1,1,{depthBuffer:true});rtScene.depthTexture=new THREE.DepthTexture(1,1);
const makeRT=depth=>new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:depth,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
const rtDepth=makeRT(true),blurA=makeRT(false),blurB=makeRT(false);
const plane=new THREE.PlaneGeometry(2,2);
const commonVS="varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}";
const blur=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:{map:{value:null},dir:{value:new THREE.Vector2()}},vertexShader:commonVS,fragmentShader:`
varying vec2 vUv;uniform sampler2D map;uniform vec2 dir;
void main(){vec4 center=texture2D(map,vUv);if(center.r<.01){gl_FragColor=vec4(0.);return;}float sum=0.,z=0.,f=0.;for(int i=-12;i<=12;i++){float d=float(i);vec4 v=texture2D(map,vUv+dir*d);if(v.r<.01)continue;float w=exp(-d*d/42.-pow((v.r-center.r)/.48,2.));sum+=w;z+=v.r*w;f+=v.g*w;}gl_FragColor=vec4(z/max(sum,.0001),f/max(sum,.0001),0.,1.);}
`});
const composite=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:{water:{value:blurB.texture},colorTex:{value:rtScene.texture},sceneDepth:{value:rtScene.depthTexture},res:{value:new THREE.Vector2(1,1)},inverseProjection:{value:camera.projectionMatrixInverse},viewSun:{value:new THREE.Vector3()},uTime},vertexShader:commonVS,fragmentShader:`
uniform sampler2D water,colorTex,sceneDepth;uniform vec2 res;uniform mat4 inverseProjection;uniform vec3 viewSun;uniform float uTime;varying vec2 vUv;
vec3 ray(vec2 uv){vec4 p=inverseProjection*vec4(uv*2.-1.,1.,1.);return p.xyz/p.w;}
vec3 point(vec2 uv,float z){vec3 r=ray(uv);return r*z/max(.001,-r.z);}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){
 vec4 bg=texture2D(colorTex,vUv);vec2 d=1./res;vec4 w=texture2D(water,vUv);float z=w.r;
 if(z<.01){gl_FragColor=linearToOutputTexel(bg);return;}
 float sd=texture2D(sceneDepth,vUv).r;vec4 s=inverseProjection*vec4(vUv*2.-1.,sd*2.-1.,1.);float rock=-s.z/s.w;
 if(z>rock+.03){gl_FragColor=linearToOutputTexel(bg);return;}
 float a=texture2D(water,vUv+vec2(d.x,0)).r,b=texture2D(water,vUv-vec2(d.x,0)).r,c=texture2D(water,vUv+vec2(0,d.y)).r,e=texture2D(water,vUv-vec2(0,d.y)).r;
 if(a<.01||abs(a-z)>.45)a=z;if(b<.01||abs(b-z)>.45)b=z;if(c<.01||abs(c-z)>.45)c=z;if(e<.01||abs(e-z)>.45)e=z;
 vec3 p=point(vUv,z),dx=point(vUv+vec2(d.x,0),a)-point(vUv-vec2(d.x,0),b),dy=point(vUv+vec2(0,d.y),c)-point(vUv-vec2(0,d.y),e);
 vec3 n=normalize(cross(dx,dy));if(n.z<0.)n=-n;
 float grain=noise(p.xy*48.+p.z*7.+uTime*.9);n=normalize(n+vec3((grain-.5)*.045,(noise(p.yz*35.-uTime*.3)-.5)*.055,0.));
 vec3 v=normalize(-p);float fres=.025+.975*pow(1.-max(dot(n,v),0.),5.),spec=pow(max(dot(n,normalize(v+viewSun)),0.),110.);
 float thickness=clamp(rock-z,0.,3.);vec3 refr=texture2D(colorTex,vUv+n.xy*.014*min(thickness,1.)).rgb;
 vec3 absorption=exp(-vec3(1.25,.42,.30)*(.22+thickness*.68));vec3 deep=vec3(.025,.095,.125);
 vec3 col=refr*absorption+deep*(1.-absorption);
 col=mix(col,vec3(.57,.63,.70),fres*.83);col+=spec*vec3(1.,.96,.88)*1.3;
 float micro=noise(p.xz*145.+uTime*1.3);float turbulence=noise(p.xy*26.+p.z*11.+uTime*.5)*.64+noise(p.xy*91.+p.z*35.)*.36;
 float foam=smoothstep(.19,.70,w.g*1.2+turbulence*.38+micro*.21)*clamp(w.g*2.8,0.,1.);
 float crest=smoothstep(.30,.78,1.-n.z)*smoothstep(.52,.77,micro)*.18;foam=max(foam,crest);
 vec3 white=mix(vec3(.45,.53,.56),vec3(.99,.99,.98),clamp(.42+turbulence*.68+micro*.25,0.,1.));
 col=mix(col,white,foam);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}
`});
const quad=new THREE.Mesh(plane,composite);screen.add(quad);
function updateCamera(){camera.position.set(Math.sin(az)*Math.cos(elev)*radius,Math.sin(elev)*radius+1.0,Math.cos(az)*Math.cos(elev)*radius);camera.lookAt(-2.8,1.05,-.25);camera.updateMatrixWorld();composite.uniforms.viewSun.value.copy(sun).transformDirection(camera.matrixWorldInverse);}
function resize(){let w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);renderer.setSize(w,h,false);const px=renderer.getPixelRatio(),W=Math.round(w*px),H=Math.round(h*px);for(const t of [rtScene,rtDepth,blurA,blurB])t.setSize(W,H);camera.aspect=w/h;camera.updateProjectionMatrix();pixelScale.value=H/(2*Math.tan(camera.fov*Math.PI/360));composite.uniforms.res.value.set(W,H);updateCamera();}
new ResizeObserver(resize).observe(stage);resize();
function render(){
 renderer.setRenderTarget(rtScene);renderer.render(scene,camera);
 renderer.setRenderTarget(rtDepth);renderer.setClearColor(0,0);renderer.clear();renderer.render(liquidScene,camera);
 quad.material=blur;blur.uniforms.map.value=rtDepth.texture;blur.uniforms.dir.value.set(1/composite.uniforms.res.value.x,0);renderer.setRenderTarget(blurA);renderer.render(screen,quadCam);
 blur.uniforms.map.value=blurA.texture;blur.uniforms.dir.value.set(0,1/composite.uniforms.res.value.y);renderer.setRenderTarget(blurB);renderer.render(screen,quadCam);
 quad.material=composite;renderer.setRenderTarget(null);renderer.render(screen,quadCam);
}
function next(){if(!pending&&!paused&&worker){pending=true;worker.postMessage({type:"step"});}}
function receive(e){const m=e.data;pending=false;if(m.type!=="frame")return;const n=Math.min(cap,m.data.length/4),sn=Math.min(sCap,m.spray.length/5);
 for(let i=0;i<n;i++){let k=i*3,j=i*4;positions[k]=m.data[j];positions[k+1]=m.data[j+1];positions[k+2]=m.data[j+2];foam[i]=m.data[j+3];}
 for(let i=0;i<sn;i++){let k=i*3,j=i*5;sprayPos[k]=m.spray[j];sprayPos[k+1]=m.spray[j+1];sprayPos[k+2]=m.spray[j+2];spraySize[i]=m.spray[j+3];sprayAlpha[i]=m.spray[j+4];}
 for(const a of Object.values(particleGeo.attributes))a.needsUpdate=true;for(const a of Object.values(sprayGeo.attributes))a.needsUpdate=true;
 particleGeo.setDrawRange(0,n);sprayGeo.setDrawRange(0,sn);uTime.value=m.t;status.textContent="05 / "+n.toLocaleString()+" fluid particles · "+sn.toLocaleString()+" spray · "+m.t.toFixed(1)+" s";ready=true;
}
canvas.addEventListener("pointerdown",e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];});
canvas.addEventListener("pointermove",e=>{if(!drag)return;az-=(e.clientX-drag[0])*.005;elev=THREE.MathUtils.clamp(elev+(e.clientY-drag[1])*.004,.07,.68);drag=[e.clientX,e.clientY];updateCamera();});
for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,()=>drag=null);
canvas.addEventListener("wheel",e=>{e.preventDefault();radius=THREE.MathUtils.clamp(radius+e.deltaY*.012,8,24);updateCamera();},{passive:false});
document.getElementById("pause").onclick=e=>{paused=!paused;e.target.textContent=paused?"Play":"Pause";};
document.getElementById("strength").oninput=e=>worker?.postMessage({type:"force",value:Number(e.target.value)});
document.getElementById("view").onclick=()=>{az=.92;elev=.13;radius=12.5;updateCamera();};
document.getElementById("full").onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else if(stage.requestFullscreen)stage.requestFullscreen().catch(()=>{});else stage.classList.toggle("expanded");};
const ground=await prepareCliff();status.textContent="05 / "+terrainInfo;
worker=new Worker(new URL("./worker-005.js",import.meta.url),{type:"module"});
worker.onmessage=receive;worker.onerror=e=>{const error=document.getElementById("error");error.hidden=false;error.textContent="Fluid worker failed: "+e.message;};
worker.postMessage({type:"init",terrain:ground},[ground.y.buffer]);
function loop(){requestAnimationFrame(loop);if(document.hidden)return;next();render();}requestAnimationFrame(loop);
