import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import {GLTFLoader} from "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js";
import {Ocean,ROCKS,solid,NX,NZ,DX,X0,Z0,DT} from "./physics-002.js";
const canvas=document.getElementById("canvas"),status=document.getElementById("status"),stage=document.getElementById("stage");
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.setClearColor(0xa2b0b7);const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(44,1,.08,220);
const ocean=new Ocean(),tex=new THREE.DataTexture(ocean.pack(),NX,NZ,THREE.RGBAFormat,THREE.FloatType);
tex.minFilter=tex.magFilter=THREE.NearestFilter;tex.needsUpdate=true;
const sun=new THREE.Vector3(-.65,.65,.32).normalize(),uTime={value:0},uField={value:tex};
const noise=String.raw`
float hash(vec3 p){p=fract(p*.3183099+vec3(.1,.21,.31));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float n=0.,a=.5;for(int i=0;i<5;i++){n+=a*noise3(p);p=p*2.07+vec3(13.1,7.2,5.3);a*=.5;}return n;}
vec3 sky(vec3 d,vec3 s){float h=max(d.y,0.);vec3 c=mix(vec3(.63,.73,.76),vec3(.20,.39,.56),pow(h,.55));float glow=pow(max(dot(d,s),0.),32.);return c+glow*vec3(.55,.42,.23);}
`;
const field=String.raw`
uniform sampler2D uField;uniform float uTime;
vec4 fieldAt(vec2 p){vec2 uv=(p-vec2(-14.4,-9.6))/.2-.5;vec2 i=floor(uv),f=fract(uv),sz=vec2(144.,96.);vec2 a=clamp(i,vec2(0.),sz-1.),b=clamp(i+1.,vec2(0.),sz-1.);
vec4 r=mix(mix(texture2D(uField,(a+.5)/sz),texture2D(uField,(vec2(b.x,a.y)+.5)/sz),f.x),mix(texture2D(uField,(vec2(a.x,b.y)+.5)/sz),texture2D(uField,(b+.5)/sz),f.x),f.y);
float edge=smoothstep(0.,2.,min(14.4-abs(p.x),9.6-abs(p.y)));return r*edge;}
float swell(vec2 p){return .055*sin(p.x*1.3+p.y*.55-uTime*1.8)+.035*sin(p.x*2.7-p.y*1.9-uTime*2.3);}
float heightAt(vec2 p){return fieldAt(p).r+swell(p);}
`;
const water=new THREE.ShaderMaterial({uniforms:{uTime,uField,uSun:{value:sun}},vertexShader:field+String.raw`
varying vec3 vWorld;varying vec2 vXZ;
void main(){vec3 p=position;vec4 w=modelMatrix*vec4(p,1.);w.y+=heightAt(w.xz);vWorld=w.xyz;vXZ=w.xz;gl_Position=projectionMatrix*viewMatrix*w;}
`,fragmentShader:noise+field+String.raw`
uniform vec3 uSun;varying vec3 vWorld;varying vec2 vXZ;
void main(){
 vec2 p=vXZ;vec4 f=fieldAt(p);float h=heightAt(p),e=.13;
 float dx=(heightAt(p+vec2(e,0))-heightAt(p-vec2(e,0)))/(2.*e),dz=(heightAt(p+vec2(0,e))-heightAt(p-vec2(0,e)))/(2.*e);
 float rip=fbm(vec3(p*5.2,uTime*.32)),rx=noise3(vec3((p+vec2(.035,0.))*17.,uTime*.6))-noise3(vec3(p*17.,uTime*.6)),rz=noise3(vec3((p+vec2(0.,.035))*17.,uTime*.6))-noise3(vec3(p*17.,uTime*.6));
 vec3 n=normalize(vec3(-dx+rx*.36,1.,-dz+rz*.36)),v=normalize(cameraPosition-vWorld),r=reflect(-v,n);
 float fre=.025+.975*pow(1.-max(dot(n,v),0.),5.);
 vec3 deep=vec3(.012,.042,.044),green=vec3(.028,.125,.113);
 vec3 waterColor=mix(deep,green,clamp(.32+h*.7+rip*.4,0.,1.));
 vec3 col=mix(waterColor,sky(r,uSun),fre*.78+.065);
 float spec=pow(max(dot(n,normalize(v+uSun)),0.),170.);col+=vec3(1.,.95,.85)*spec*1.65;
 float turbulence=fbm(vec3(p*6.8+vec2(-uTime*.45,uTime*.13),uTime*.26));
 float cells=abs(noise3(vec3(p*14.,uTime*.32))-.48);
 float crest=smoothstep(.24,.75,h)*smoothstep(.15,.57,length(vec2(dx,dz)))*.97;
 float foam=clamp(f.g*1.45+crest,0.,1.);
 float broken=smoothstep(.17,.56,foam*1.18+turbulence*.42-cells*.43);
 float lace=smoothstep(.06,.17,foam)*(1.-smoothstep(.015,.11,cells))*.50;
 foam=max(broken*pow(foam,.62),lace);
 vec3 white=mix(vec3(.40,.49,.49),vec3(.98,.99,.97),clamp(.35+turbulence*.8+max(dot(n,uSun),0.)*.24,0.,1.));
 col=mix(col,white,clamp(foam*1.35,0.,1.));float fog=1.-exp(-length(cameraPosition-vWorld)*.018);col=mix(col,vec3(.60,.70,.73),fog*.25);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}
`});
// Dense central ocean; distant ocean is separate and sits just below it.
const nearGeo=new THREE.PlaneGeometry(28.8,19.2,240,160);nearGeo.rotateX(-Math.PI/2);
const near=new THREE.Mesh(nearGeo,water);near.frustumCulled=false;scene.add(near);
const farGeo=new THREE.PlaneGeometry(160,160,160,160);farGeo.rotateX(-Math.PI/2);
const far=new THREE.Mesh(farGeo,water);far.position.y=-.13;far.frustumCulled=false;scene.add(far);
const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{uSun:{value:sun}},vertexShader:'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:noise+String.raw`varying vec3 vDir;uniform vec3 uSun;void main(){vec3 d=normalize(vDir);vec3 c=sky(d,uSun);float cloud=fbm(d*8.+vec3(8.1,1.,0.));c=mix(c,vec3(.70,.76,.78),smoothstep(.47,.73,cloud)*.34*max(d.y,0.));gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(100,32,16),skyMat));
const rockMat=new THREE.ShaderMaterial({uniforms:{uTime,uField,uSun:{value:sun}},vertexShader:String.raw`varying vec3 vP;varying vec3 vN;void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}`,fragmentShader:noise+field+String.raw`
uniform vec3 uSun;varying vec3 vP;varying vec3 vN;
void main(){
 vec3 p=vP,n=normalize(vN);float coarse=fbm(p*2.7),fine=fbm(p*22.),fleck=noise3(p*73.);
 float seams=sin(p.y*19.+p.x*3.8+p.z*2.+coarse*12.);float band=smoothstep(.68,.97,seams);
 vec3 c=mix(vec3(.034,.037,.036),vec3(.24,.245,.22),coarse*.85+fine*.26);
 c=mix(c,vec3(.18,.16,.123),band*.32);c*=.78+fine*.39+fleck*.12;
 float wet=1.-smoothstep(.1,1.1,p.y-heightAt(p.xz));c*=mix(1.,.47,wet);
 // Surface grain alters the lighting normal, not just the colour.
 vec3 g=vec3(noise3((p+vec3(.018,0,0))*29.)-noise3(p*29.),noise3((p+vec3(0,.018,0))*29.)-noise3(p*29.),noise3((p+vec3(0,0,.018))*29.)-noise3(p*29.));
 n=normalize(n+g*.30);
 float diffuse=max(dot(n,uSun),0.),ao=.50+.50*smoothstep(-.12,1.55,p.y);
 vec3 v=normalize(cameraPosition-p),halfv=normalize(v+uSun);float spec=pow(max(dot(n,halfv),0.),mix(19.,75.,wet));
 c*=ao*(.52+.88*diffuse);c+=vec3(.71,.80,.82)*spec*(.035+wet*.22);
 float foam=fieldAt(p.xz).g*(1.-smoothstep(.08,.32,abs(p.y-heightAt(p.xz))));
 c=mix(c,vec3(.66,.76,.73),foam*.70*smoothstep(.36,.68,fine));
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
}
`});
const placeholders=[];let scanState="loading rock scan";
scene.add(new THREE.HemisphereLight(0xd8e8f0,0x6b6253,2.0));const keyLight=new THREE.DirectionalLight(0xffe9d0,3.2);keyLight.position.copy(sun).multiplyScalar(15);scene.add(keyLight);
for(const r of ROCKS){
 const g=new THREE.IcosahedronGeometry(1,5),a=g.attributes.position;
 for(let i=0;i<a.count;i++){
  const x=a.getX(i),y=a.getY(i),z=a.getZ(i),s=r.seed;
  const n=.10*Math.sin(x*5.8+z*3.4+s)*Math.cos(y*5.1-z*2.1)+.07*Math.sin(z*10.2+x*3.1+s)*Math.sin(y*8.3-x*4.2)+.035*Math.sin(x*23+y*17+z*19+s);
  const ridge=.06*Math.sin(y*15+x*4+z*3+s);
  a.setXYZ(i,(x*(1+n)+y*.12)*r.rx,(y*(1+n*.8)+ridge)*r.ry,(z*(1+n)+x*.06)*r.rz);
 }
 g.computeVertexNormals();const m=new THREE.Mesh(g,rockMat);m.position.set(r.x,r.y,r.z);m.rotation.y=r.angle;scene.add(m);placeholders.push(m);
}
// CC0 photographed boulder. Preserve its original albedo, UVs and normal maps.
// Fit the scanned shape to the solver's collision envelopes.
const assetURL="https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/boulder_01/boulder_01_1k.gltf";
new GLTFLoader().load(assetURL,gltf=>{
 const original=gltf.scene;original.updateMatrixWorld(true);
 const bounds=new THREE.Box3().setFromObject(original),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
 if(Math.min(size.x,size.y,size.z)<=0)return;
 original.traverse(m=>{
  if(!m.isMesh)return;
  m.material=m.material.clone();m.material.roughness=.53;m.material.metalness=0;
  m.material.color.multiplyScalar(.67);
  m.material.onBeforeCompile=shader=>{
   shader.uniforms.uField=uField;shader.uniforms.uTime=uTime;
   shader.vertexShader="varying vec3 vWetWorld;\n"+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace("#include <worldpos_vertex>","#include <worldpos_vertex>\nvWetWorld=(modelMatrix*vec4(transformed,1.)).xyz;");
   shader.fragmentShader="varying vec3 vWetWorld;\n"+field+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nfloat wet=1.-smoothstep(.12,1.15,vWetWorld.y-heightAt(vWetWorld.xz));roughnessFactor=mix(roughnessFactor,.23,wet);diffuseColor.rgb*=mix(1.,.48,wet);");
  };
 });
 for(let i=0;i<ROCKS.length;i++){
  const r=ROCKS[i],group=new THREE.Group(),model=original.clone(true);
  model.position.sub(center);group.add(model);group.scale.set(2*r.rx/size.x,2*r.ry/size.y,2*r.rz/size.z);
  group.position.set(r.x,r.y,r.z);group.rotation.y=r.angle+(i%2)*Math.PI;scene.add(group);
  scene.remove(placeholders[i]);placeholders[i].geometry.dispose();
 }
 scanState="photographic rock";
},undefined,e=>{scanState="procedural fallback (scan unavailable)";console.warn("Boulder scan load failed",e);});
// Ballistic droplets emitted only where the wave meets an obstacle.
const COUNT=28000,positions=new Float32Array(COUNT*3),vel=new Float32Array(COUNT*3),life=new Float32Array(COUNT),opacity=new Float32Array(COUNT),sizes=new Float32Array(COUNT);
const pg=new THREE.BufferGeometry();pg.setAttribute("position",new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));pg.setAttribute("aOpacity",new THREE.BufferAttribute(opacity,1).setUsage(THREE.DynamicDrawUsage));pg.setAttribute("aSize",new THREE.BufferAttribute(sizes,1).setUsage(THREE.DynamicDrawUsage));
const pm=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uScale:{value:600}},vertexShader:String.raw`attribute float aOpacity;attribute float aSize;varying float vA;uniform float uScale;void main(){vec4 v=modelViewMatrix*vec4(position,1.);vA=aOpacity;gl_PointSize=clamp(aSize*uScale/max(1.,-v.z),1.,24.);gl_Position=projectionMatrix*v;}`,fragmentShader:String.raw`varying float vA;void main(){float r=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.12,1.,r))*vA;if(a<.01)discard;float c=mix(.72,1.,1.-smoothstep(0.,.85,r));gl_FragColor=vec4(vec3(c,c+.015,c+.02),a);}`});
const points=new THREE.Points(pg,pm);points.frustumCulled=false;scene.add(points);
let cursor=0;
function spray(dt){
 const impacts=ocean.impacts;
 const n=Math.min(560,Math.floor(impacts.length*3.6*ocean.strength));
 for(let j=0;j<n;j++){
  const p=impacts[Math.floor(Math.random()*impacts.length)],i=cursor++%COUNT,k=i*3,a=Math.random()*Math.PI*2,s=.35+Math.random()*p.power*3.8;
  positions[k]=p.x+(Math.random()-.5)*.15;positions[k+1]=p.y+.06;positions[k+2]=p.z+(Math.random()-.5)*.15;
  vel[k]=Math.cos(a)*s+.9;vel[k+1]=1.3+Math.pow(Math.random(),.78)*p.power*6.4;vel[k+2]=Math.sin(a)*s;
  life[i]=.7+Math.random()*1.1;sizes[i]=.009+Math.pow(Math.random(),2.8)*.085;
 }
 for(let i=0;i<COUNT;i++){
  if(life[i]<=0){opacity[i]=0;continue;}const k=i*3;life[i]-=dt;vel[k+1]-=8.8*dt;vel[k]*=.992;vel[k+2]*=.992;
  positions[k]+=vel[k]*dt;positions[k+1]+=vel[k+1]*dt;positions[k+2]+=vel[k+2]*dt;
  if(positions[k+1]<ocean.sample(positions[k],positions[k+2])-.05||ROCKS.some(r=>solid(positions[k],positions[k+2],r)&&positions[k+1]<r.y+r.ry*.64)){life[i]=0;opacity[i]=0;continue;}
  opacity[i]=Math.min(1,life[i]*2)*.92;
 }
 pg.attributes.position.needsUpdate=pg.attributes.aOpacity.needsUpdate=pg.attributes.aSize.needsUpdate=true;
}
const sheetMat=new THREE.ShaderMaterial({
 side:THREE.DoubleSide,transparent:true,depthWrite:false,
 uniforms:{uTime,uSun:{value:sun}},
 vertexShader:"attribute float aEnergy; varying float vEnergy; varying vec2 vUv; varying vec3 vWorld; void main(){vEnergy=aEnergy;vUv=uv;vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
 fragmentShader:noise+`
 varying float vEnergy;varying vec2 vUv;varying vec3 vWorld;uniform float uTime;uniform vec3 uSun;
 void main(){
  float n=fbm(vec3(vWorld.xz*12.,vWorld.y*6.-uTime*1.8));
  float small=noise3(vWorld*47.+vec3(uTime*.6,0.,0.));
  float edge=1.-smoothstep(.62,.99,vUv.y+n*.26);
  float sides=smoothstep(0.,.12,vUv.x)*smoothstep(0.,.12,1.-vUv.x);
  float holes=smoothstep(.18,.47,n+small*.19+(.45-vUv.y)*.22);
  float alpha=clamp(vEnergy*1.4,0.,.91)*edge*sides*holes;
  if(alpha<.035)discard;
  vec3 col=mix(vec3(.52,.66,.67),vec3(.98,1.,.99),smoothstep(.18,.69,n+small*.17));
  gl_FragColor=vec4(col,alpha);
 }
`});
const sheets=ROCKS.slice(0,4).map(r=>{
 const g=new THREE.PlaneGeometry(1,1,52,26),pos=g.attributes.position,energy=new Float32Array(pos.count);
 g.setAttribute("aEnergy",new THREE.BufferAttribute(energy,1));const m=new THREE.Mesh(g,sheetMat);m.frustumCulled=false;scene.add(m);
 return {r,g,m,energy:0};
});
function updateSheets(dt){
 for(const sheet of sheets){
  const r=sheet.r;let sum=0,count=0;
  for(const p of ocean.impacts)if(p.x<r.x+.2&&Math.abs(p.z-r.z)<r.rz*1.35&&Math.abs(p.x-r.x)<r.rx*1.55){sum+=p.power;count++;}
  const target=count?Math.min(1,sum/12):0;
  sheet.energy+=(target-sheet.energy)*(target>sheet.energy?Math.min(1,dt*10):Math.min(1,dt*3.4));
  const E=sheet.energy;sheet.m.visible=E>.025;if(!sheet.m.visible)continue;
  const a=sheet.g.attributes.position,uv=sheet.g.attributes.uv,ener=sheet.g.attributes.aEnergy;
  for(let i=0;i<a.count;i++){
   const u=uv.getX(i),v=uv.getY(i),theta=(u-.5)*2.25,variation=.71+.17*Math.sin(u*23+ocean.t*11)+.12*Math.sin(u*53-ocean.t*7);
   const z=r.z+Math.sin(theta)*r.rz*(1.+v*.30),x=r.x-Math.cos(theta)*r.rx*(1.03+v*.26)+v*v*E*.62;
   const base=Math.max(.01,ocean.sample(x,z)),height=base+E*(r.ry*1.8+.22)*Math.sin(v*Math.PI*.69)*variation;
   a.setXYZ(i,x+Math.sin(u*38+v*9+ocean.t*8)*.045*v,height,z+Math.sin(u*31+v*16-ocean.t*8)*.055*v);ener.setX(i,E);
  }
  a.needsUpdate=ener.needsUpdate=true;
 }
}
let az=-.72,elev=.28,radius=8.7,drag=null,paused=false,last=performance.now(),acc=0,quality=1;
function updateCamera(){camera.position.set(Math.sin(az)*Math.cos(elev)*radius,Math.sin(elev)*radius+.2,Math.cos(az)*Math.cos(elev)*radius);camera.lookAt(-.28,.55,0);}
function resize(){const w=stage.clientWidth,h=stage.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();pm.uniforms.uScale.value=h*renderer.getPixelRatio();updateCamera();}
new ResizeObserver(resize).observe(stage);resize();
canvas.addEventListener("pointerdown",e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];});
canvas.addEventListener("pointermove",e=>{if(!drag)return;az-=(e.clientX-drag[0])*.005;elev=THREE.MathUtils.clamp(elev+(e.clientY-drag[1])*.004,.12,.85);drag=[e.clientX,e.clientY];updateCamera();});
for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,()=>drag=null);
canvas.addEventListener("wheel",e=>{e.preventDefault();radius=THREE.MathUtils.clamp(radius+e.deltaY*.012,7,24);updateCamera();},{passive:false});
document.getElementById("pause").onclick=e=>{paused=!paused;e.target.textContent=paused?"Play":"Pause";};
document.getElementById("strength").oninput=e=>{ocean.strength=Number(e.target.value);};
document.getElementById("view").onclick=()=>{az=-.72;elev=.28;radius=8.7;updateCamera();};
document.getElementById("full").onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else if(stage.requestFullscreen)stage.requestFullscreen().catch(()=>{});else stage.classList.toggle("expanded");};
let fps=60,frames=0,report=performance.now();
function loop(now){
 requestAnimationFrame(loop);const dt=Math.min(.08,(now-last)/1000);last=now;
 if(document.hidden){acc=0;return;}
 if(!paused){acc+=dt;let n=0;while(acc>=DT&&n++<5){ocean.step();spray(DT);updateSheets(DT);acc-=DT;}uTime.value=ocean.t;tex.needsUpdate=true;}
 renderer.render(scene,camera);frames++;
 if(now-report>1000){fps=Math.round(frames*1000/(now-report));status.textContent="02 / "+fps+" fps · "+scanState+" · "+ocean.impacts.length+" collision cells";frames=0;report=now;if(fps<28&&quality>.64){quality*=.87;renderer.setPixelRatio(Math.max(.75,Math.min(devicePixelRatio,1.65)*quality));resize();}}
}
if(matchMedia("(prefers-reduced-motion: reduce)").matches){paused=true;document.getElementById("pause").textContent="Play";}
requestAnimationFrame(loop);
