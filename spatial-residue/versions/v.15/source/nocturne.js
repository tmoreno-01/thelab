import { makePigmentTextures, pigmentGLSL } from './pigment.js';
// Spatial Residue v10 / nocturne.
// All spatial source points, branch connectivity and audio channel values originate in the PLY.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,smooth=x=>{x=clamp(x);return x*x*(3-2*x)},TAU=Math.PI*2;
const rand=n=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),len=a=>Math.hypot(...a),unit=a=>mul(a,1/(len(a)||1)),dist=(a,b)=>len(sub(a,b)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],lerp=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
const palette=[[.16,.66,1],[1,.43,.095],[.53,.24,1],[.48,1,.24],[.20,1,.76]],white=[.86,.95,1];
const samplePath=(p,f)=>{const x=clamp(f)*(p.length-1),i=Math.min(p.length-2,Math.floor(x));return lerp(p[i],p[i+1],x-i)};
const eventEnv=(e,t)=>{const a=(t-e.time)/e.duration;return a<0||a>=1?0:smooth(a/.15)*(1-smooth((a-.68)/.32));};
export function buildNocturne(field,features,sections,channels,D,corridor){
 const lattice=new Map(field.map(c=>[c.ijk.join(','),c])),voxel=.04;
 function near(p){
  const base=p.map(v=>Math.floor(v/voxel));let best=null,d=.14;
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
   const c=lattice.get([base[0]+x,base[1]+y,base[2]+z].join(','));if(c){const q=dist(c.p,p);if(q<d){best=c;d=q;}}}
  return {c:best,d};
 }
 const prepared=sections.map((sec,i)=>{
  const paths=[],branches=[],seeds=[];
  // Stratified sources from both facades and pavement; preserve genuine measured positions.
  for(const group of [sec.ground,sec.L,sec.R])for(const c of group.slice(0,14))if(!seeds.includes(c))seeds.push(c);
  if(!seeds.length)seeds.push(...sec.anchors.slice(0,20));
  for(const [j,c] of seeds.entries()){
   const seed=rand(i*193+j*79),origin=add(c.p,mul(c.normal,.025)),path=[origin],kind=j%3;
   let p=origin,v=unit(add(mul(c.normal,.52),[0,-.68,0]));
   // Midpoint integration of a spatial vector field: measured normal/contrast, curl,
   // attraction to the measured void, and repulsion from occupied surface cells.
   const velocity=(p,k)=>{
    const q=(k/88),[cx,gy]=corridor(p[2]),toward=unit([cx-p[0],gy-.26-.19*seed-p[1],(seed-.5)*.20]);
    const w=7.5+sec.detail*4.5,a=p[0]*w,b=p[1]*w,z=p[2]*w+seed*TAU;
    const curl=[Math.sin(z)-Math.cos(b),Math.sin(a)-Math.cos(z),Math.sin(b)-Math.cos(a)];
    const n=near(p),rep=n.c&&n.d<.075?mul(n.c.normal,(.075-n.d)*9):[0,0,0];
    const lift=[0,-(.40+.33*sec.density)*(1-q),(.14+.25*sec.scaleValue)*(seed>.5?1:-1)];
    return unit(add(add(mul(toward,.52+.38*q),mul(curl,.28+.20*sec.detail)),add(rep,lift)));
   };
   for(let k=0;k<88;k++){
    const step=.009+.004*sec.scaleValue,dir=velocity(p,k),mid=add(p,mul(dir,step*.5));
    v=unit(add(mul(v,.37),mul(velocity(mid,k+.5),.63)));let next=add(p,mul(v,step));
    const [cx,gy]=corridor(next[2]);next[0]=clamp(next[0],cx-sec.width*.44,cx+sec.width*.44);next[1]=clamp(next[1],gy-.85,gy-.025);
    const obstacle=near(next);if(obstacle.c&&obstacle.d<.022)next=add(next,mul(obstacle.c.normal,.026-obstacle.d));
    p=next;path.push(p);
   }
   paths.push({p:path,source:c,seed,kind});
  }
  // Actual organic propagation on the measured surface adjacency graph.
  // A multi-source branching tree is grown by low-cost traversal of contrast/normal neighbours.
  const local=sec.anchors.filter(c=>c.neighbors?.length).slice(0,9),claimed=new Set();
  for(const [j,root] of local.entries()){
   if(claimed.has(root))continue;
   const queue=[{c:root,depth:0}],edges=[];
   claimed.add(root);
   for(let k=0;k<queue.length&&edges.length<90;k++){
    const {c,depth}=queue[k];if(depth>=12)continue;
    const choices=c.neighbors.filter(q=>!claimed.has(q)&&dist(q.p,root.p)<.55&&dot(q.normal,c.normal)>.25).sort((a,b)=>b.salience-a.salience).slice(0,depth%3===0?3:2);
    for(const q of choices){claimed.add(q);queue.push({c:q,depth:depth+1});edges.push({a:c,b:q,depth:depth+1});}
   }
   if(edges.length>3)branches.push({root,edges,seed:rand(i*79+j*43)});
  }
  return {...sec,paths,branches};
 });
 const nearest=z=>prepared.reduce((best,s)=>Math.abs(s.z-z)<Math.abs(best.z-z)?s:best,prepared[0]);
 const events=[false,true].map((reverse,di)=>{
  const result=[];let n=0;
  // Asymmetric phrasing: long growth/currents and quicker impulses share a continuous channel clock.
  const gaps=[1.4,2.1,.9,1.7,1.25,2.35];
  for(let t=-2.1;t<D-1;t+=gaps[n%gaps.length]){
   const cz=reverse?-2.1+5*t/D:2.9-5*t/D,dir=reverse?1:-1,desired=cz+dir*(1.4+.48*Math.sin(n*1.19)),sec=nearest(desired);
   const frame=channels[di][clamp(Math.round(t*60),0,channels[di].length-1)],ch=frame.signal,kind=n%5;
   const pitch=[38,50,57,62,69][kind]+[0,2,3,5,7,9,10][Math.min(6,Math.floor(sec.detail*4+sec.scaleValue*3))]+[0,3,5,7][Math.floor(Math.max(0,t)/13.5)%4];
   result.push({time:t,duration:[6.8,4.2,5.6,3.9,5.3][kind]*(.85+.28*ch[kind%4]),kind,section:sec,seed:rand(n*51+sec.id*113),ch:ch.slice(),slope:frame.slope.slice(),frequency:440*2**((pitch-69)/12),pan:clamp((sec.cx-corridor(sec.z)[0])*3+Math.sin(n*1.7)*.35,-.75,.75)});
   n++;
  }return result;
 });
 return {field,features,sections:prepared,channels,events,D,corridor};
}
export function drawNocturne(scene,t,dir,density,depth,push,line,emit,flags){
 let active=0,central=0,branches=0,vectorPaths=0,measurements=0;
 const frame=scene.channels[dir][clamp(Math.round(t*60),0,scene.channels[dir].length-1)],ch=frame.signal;
 for(const e of scene.events[dir]){
  const env=eventEnv(e,t);if(env<.012)continue;
  const s=e.section,d=depth([s.cx,s.gy-.26,s.z]),visibility=smooth((d-.28)/.35)*(1-smooth((d-3.1)/1.4)),gain=env*visibility;
  if(gain<.025)continue;active++;
  const age=t-e.time,u=age/e.duration,color=palette[e.kind],bright=lerp(color,white,.62);
  // Multi-scale advected particles occupy the corridor; streaks follow integrated paths.
  if(flags.field){
   for(const [j,path] of s.paths.entries()){
    if(rand(j*29+e.seed*180)>density||j%3!==e.kind%3&&e.kind!==0)continue;
    const points=path.p,seed=path.seed,front=smooth(u*2.3),phase=(age*(.16+.09*ch[3])+seed*.33)%1;
    const amp=gain*(.36+.64*seed),count=Math.round(12+35*density+ch[0]*14);vectorPaths++;
    for(let k=1;k<points.length;k+=2){
     const f=k/(points.length-1);if(f>front)break;
     const a=amp*(.08+.60*Math.exp(-Math.pow((f-phase)/.18,2)));
     line(points[k-1],points[k],color,a);
    }
    for(let k=0;k<count;k++){
     const r=rand(j*71+k*41+e.seed*500),lag=rand(k*51+j*39)*.78,f=(phase-lag+1)%1;if(f>front)continue;
     const p=samplePath(points,f),prev=samplePath(points,Math.max(0,f-.017)),axis=unit(sub(p,prev)),b=unit(cross(axis,[0,-1,0])),n=unit(cross(axis,b));
     const spread=(.004+.024*ch[1])*Math.sin(f*Math.PI),ang=r*TAU+age*.65;
     const q=add(p,add(mul(b,spread*Math.sin(ang)),mul(n,spread*Math.cos(ang))));
     const a=amp*smooth(f/.07)*(1-smooth((f-.86)/.14))*(.25+.75*r);
     push(q,lerp(color,bright,r*r),a,.5+r*1.2);
     if(r>.64)line(add(prev,sub(q,p)),q,bright,a*.74);
     if(Math.abs(q[0]-s.cx)<s.width*.33&&q[1]<s.gy-.08&&a>.035)central++;
    }
    if(j%7===0&&phase<front){const p=samplePath(points,phase);push(p,bright,amp,2.0);emit(p,color,amp*.30,.20);}
   }
  }
  // Graph growth runs across the scan itself, then sheds particles from terminal branches.
  if(flags.growth&&(e.kind===0||e.kind===2||e.kind===4)){
   for(const branch of s.branches){
    const front=smooth(u*1.65)*13;
    for(const edge of branch.edges){
     const a=gain*smooth(front-edge.depth+.8)*(1-smooth((u-.73)/.27));if(a<.015)continue;branches++;
     const p=add(edge.a.p,mul(edge.a.normal,.016)),q=add(edge.b.p,mul(edge.b.normal,.018)),f=clamp(front-edge.depth+1),tip=lerp(p,q,f);
     line(p,tip,color,a*.73);push(tip,bright,a*.81,1.25);
     if(edge.depth>=5&&rand(edge.depth*53+edge.b.seed*100)>.52){
      const life=(age*.32+edge.b.seed)%1,rise=Math.sin(Math.PI*life)*(.035+.09*ch[1]),particle=add(tip,add(mul(edge.b.normal,rise),[0,-rise*.5,0]));
      push(particle,color,a*Math.sin(Math.PI*life),.78);
     }
    }
    if(branch.edges.length){emit(add(branch.root.p,mul(branch.root.normal,.06)),color,gain*.23,.16);}
   }
  }
  // CHOP waveform ribbons: the amplitude is the filtered spatial channel history, not a sine-only decoration.
  if(flags.wave&&(e.kind===1||e.kind===3||e.kind===4)&&s.paths.length){
   const path=s.paths[Math.floor(e.seed*s.paths.length)].p,origin=path[0];
   for(let band=0;band<3;band++){
    let prev=null;
    for(let i=0;i<=64;i++){
     const f=i/64,base=samplePath(path,f),ix=clamp(Math.round(t*60)-i*3-band*11,0,scene.channels[dir].length-1),value=scene.channels[dir][ix].signal[(e.kind+band)%4];
     const a=gain*Math.sin(Math.PI*f)*(.40+.60*value),offset=(value-.35)*(.13+band*.035);
     const q=add(base,[(band-1)*.022+offset*.55,-offset,Math.sin(f*TAU)*offset*.3]);
     if(prev)line(prev,q,palette[(e.kind+band)%palette.length],a*.77);if(i%3===0)push(q,bright,a*.75,.85);prev=q;
    }
   }
   emit(origin,color,gain*.30,.16);
  }
  // Rare brackets only around an actually sampled, compact feature.
  if(flags.bounds&&e.kind===4&&u>.32&&u<.64&&measurements===0){
   const f=scene.features.filter(f=>f.side!==2&&f.patch.length>12&&Math.abs(f.n.p[2]-s.z)<.28).sort((a,b)=>b.score-a.score)[0];
   if(f){const a=gain*smooth((u-.32)/.07)*(1-smooth((u-.57)/.07)),xy=(x,y)=>add(f.n.p,add(mul(f.u,x),add(mul(f.v,y),mul(f.normal,.035))));
    const corners=[xy(f.lo[0],f.lo[1]),xy(f.hi[0],f.lo[1]),xy(f.hi[0],f.hi[1]),xy(f.lo[0],f.hi[1])];
    for(let i=0;i<4;i++){line(corners[i],lerp(corners[i],corners[(i+1)%4],.22),white,a*.5);line(corners[i],lerp(corners[i],corners[(i+3)%4],.22),white,a*.5);}measurements++;
   }
  }
 }
 return {active,central,branches,vectorPaths,measurements};
}
// Geometry proxy. Tangent-space quads use measured cell positions, covariance-derived normals
// and neighbouring cells. This is an approximate surface reconstruction, not a watertight mesh.
export function buildProxy(field){
 // Reconstruct connected local tangent sheets; never bridge unrelated surfaces.
 const positions=[],normals=[],indices=[],lookup=new Map(field.map((c,i)=>[c.ijk.join(','),i])),used=new Uint16Array(field.length),seen=new Set();
 const ns=field.map(c=>{let n=mul(c.normal,2.5);for(const q of c.neighbors||[])if(dot(c.normal,q.normal)>.74&&Math.abs(dot(sub(q.p,c.p),c.normal))<.022)n=add(n,q.normal);return unit(n);});
 for(let i=0;i<field.length;i++){positions.push(...field[i].p);normals.push(...ns[i]);}
 const valid=(i,j)=>{const d=sub(field[j].p,field[i].p);return len(d)<.078&&len(d)>.005&&dot(ns[i],ns[j])>.72&&Math.abs(dot(d,ns[i]))<.026&&Math.abs(dot(d,ns[j]))<.026;};
 for(let i=0;i<field.length;i++){
  const c=field[i],neighbors=(c.neighbors||[]).map(q=>lookup.get(q.ijk.join(','))).filter(j=>j!==undefined&&valid(i,j)),n=ns[i],u=unit(cross(n,Math.abs(n[1])>.85?[0,0,1]:[0,1,0])),v=unit(cross(n,u));
  neighbors.sort((j,k)=>{const p=sub(field[j].p,c.p),q=sub(field[k].p,c.p);return Math.atan2(dot(p,v),dot(p,u))-Math.atan2(dot(q,v),dot(q,u));});
  for(let k=0;k<neighbors.length;k++){
   const j=neighbors[k],z=neighbors[(k+1)%neighbors.length];if(j===z||!valid(j,z))continue;
   const p=sub(field[j].p,c.p),q=sub(field[z].p,c.p),normal=cross(p,q),area=len(normal);
   if(area<.00016||dot(unit(normal),n)<.77||dot(unit(p),unit(q))<-.20)continue;
   const key=[i,j,z].sort((a,b)=>a-b).join(',');if(seen.has(key))continue;seen.add(key);indices.push(i,j,z);used[i]++;used[j]++;used[z]++;
  }
 }
 const stitched=indices.length/3;
 // Round tangent surfels only fill sparse samples. No square patches.
 for(let i=0;i<field.length;i++){if(used[i]>=3)continue;const c=field[i],n=ns[i];if(len(n)<.5)continue;
  const u=unit(cross(n,Math.abs(n[1])>.85?[0,0,1]:[0,1,0])),v=unit(cross(n,u)),r=clamp(.019+c.extent*.45,.021,.035)*(used[i]?.75:1),k=positions.length/3;
  positions.push(...c.p);normals.push(...n);for(let j=0;j<8;j++){const t=j*TAU/8;positions.push(...add(c.p,add(mul(u,r*Math.cos(t)),mul(v,r*Math.sin(t)))));normals.push(...n);}
  for(let j=0;j<8;j++)indices.push(k,k+1+j,k+1+(j+1)%8);
 }
 return {positions:new Float32Array(positions),normals:new Float32Array(normals),indices:new Uint32Array(indices),stitched};
}
// Beauty pass: no proxy texture, screen-depth lookup, or proxy mesh contributes to Gaussian colour.
export class NightLighting {
 constructor(pc,app,device,cam,cloud,field,sections,pigments){
  this.pc=pc;this.app=app;this.device=device;this.cam=cam;this.cloud=cloud;this.field=field;this.debug=null;
  this.material=cloud.gsplat.material;if(!this.material?.getShaderChunks)throw Error('Gaussian material unavailable');
  const count=12,declarations=Array.from({length:count},(_,i)=>'uniform vec4 uP'+i+';uniform vec4 uC'+i+';').join('\n'),calls=Array.from({length:count},(_,i)=>'lit+=lightAt(p,resNormal,uP'+i+',uC'+i+');').join('\n');
  this.material.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',
   'uniform float uNightAmbient,uIllumination,uLightSoftness;\n'+declarations+'\n'+pigmentGLSL+`
   vec3 resNormal=vec3(0.,-1.,0.);
   void modifySplatCenter(inout vec3 p){}
   void modifySplatRotationScale(vec3 a,vec3 b,inout vec4 rotation,inout vec3 scale){
    vec3 axis=scale.x<scale.y?(scale.x<scale.z?vec3(1.,0.,0.):vec3(0.,0.,1.)):(scale.y<scale.z?vec3(0.,1.,0.):vec3(0.,0.,1.));
    vec3 q=2.*cross(rotation.xyz,axis);resNormal=normalize(axis+rotation.w*q+cross(rotation.xyz,q));
   }
   vec3 lightAt(vec3 p,vec3 n,vec4 pos,vec4 col){
    if(pos.w<.0001)return vec3(0.);
    vec3 d=pos.xyz-p;float d2=dot(d,d),r=max(.03,col.w*uLightSoftness),v=d2/(r*r);
    if(v>9.)return vec3(0.);
    float facing=.32+.68*abs(dot(n,d*inversesqrt(max(d2,.000001))));
    return col.rgb*pos.w*exp(-v*1.2)*facing/(1.+v*.65);
   }
   void modifySplatColor(vec3 p,inout vec4 col){
    vec3 albedo=pow(clamp(pigmentTransfer(p,col.rgb),0.,1.),vec3(2.2));vec3 lit=vec3(0.);
    `+calls+`
    vec3 night=vec3(.67,.81,1.)*(.008+uNightAmbient*1.8);
    vec3 radiance=albedo*(night+uIllumination*lit);
    radiance=radiance/(1.+radiance*.55);
    col.rgb=pow(max(radiance,vec3(0.)),vec3(1./2.2));
   }`);
  this.pos=Array.from({length:count},()=>new Float32Array(4));this.col=Array.from({length:count},()=>new Float32Array([0,0,0,.2]));
  for(let i=0;i<count;i++){this.material.setParameter('uP'+i,this.pos[i]);this.material.setParameter('uC'+i,this.col[i]);}
  this.pigTex=makePigmentTextures(pc,device,pigments);for(const [i,key] of ['uPigSource','uPigTarget','uPigTime'].entries())this.material.setParameter(key,this.pigTex[i]);this.material.setParameter('uPigDuration',pigments.D);this.pigmentAt(0,1,1);this.material.setParameter('uNightAmbient',.16);this.material.setParameter('uIllumination',1.6);this.material.setParameter('uLightSoftness',1.);this.material.update();
  // Fixed architectural light locations are inferred from the measured surfaces.
  this.practicals=sections.filter((s,i)=>i%10===4).slice(0,4).map((s,i)=>{const a=i%2?s.R:s.L,c=a.find(c=>c.p[1]<s.gy-.20)||a[0];return c?{p:add(c.p,mul(c.normal,.12)),c:[1,.67,.36],k:.25,r:.32}:null;}).filter(Boolean);
  window.spatialResidueState.lightingMode='Gaussian vertex colour only';window.spatialResidueState.proxyVisible=false;
 }
 pigmentAt(time,erase,deposit){this.material.setParameter('uPigSeconds',time);this.material.setParameter('uPigErase',erase);this.material.setParameter('uPigDeposit',deposit);}
 inspect(show){
  if(show&&!this.debug){
   const pc=this.pc,p=buildProxy(this.field),mesh=new pc.Mesh(this.device);mesh.setPositions(p.positions);mesh.setNormals(p.normals);mesh.setIndices(p.indices);mesh.update(pc.PRIMITIVE_TRIANGLES);
   const mat=new pc.StandardMaterial();mat.useLighting=false;mat.emissive=new pc.Color(.30,.58,.69);mat.diffuse=new pc.Color(0,0,0);mat.cull=pc.CULLFACE_NONE;mat.update();
   const e=new pc.Entity('DEBUG ONLY — scan reconstruction');e.addComponent('render',{meshInstances:[new pc.MeshInstance(mesh,mat,e)],layers:[pc.LAYERID_WORLD],castShadows:false,receiveShadows:false});this.app.root.addChild(e);this.debug=e;
   window.spatialResidueState.proxyTriangles=p.indices.length/3;
  }
  if(this.debug)this.debug.enabled=show;
  this.cloud.enabled=!show;window.spatialResidueState.proxyVisible=show;
 }
 update(sources,ambient,power,spill,softness,showProxy){
  this.inspect(showProxy);
  this.material.setParameter('uNightAmbient',ambient);this.material.setParameter('uIllumination',spill?power:0);this.material.setParameter('uLightSoftness',softness);
  const selected=[];for(const q of sources.slice().sort((a,b)=>b.k-a.k)){if(selected.length===9)break;if(selected.every(p=>dist(p.p,q.p)>.105))selected.push(q);}
  const eye=this.cam.getPosition(),e=[eye.x,eye.y,eye.z];const fixed=this.practicals.slice().sort((a,b)=>dist(a.p,e)-dist(b.p,e)).slice(0,3);
  const all=selected.concat(fixed);
  for(let i=0;i<12;i++){const q=all[i];this.pos[i].set(q?[...q.p,clamp(q.k*2.2,0,1.25)]:[0,0,0,0]);this.col[i].set(q?[...q.c,clamp(q.r*1.65,.12,.65)]:[0,0,0,.2]);this.material.setParameter('uP'+i,this.pos[i]);this.material.setParameter('uC'+i,this.col[i]);}
  window.spatialResidueState.illumination=spill?power:0;window.spatialResidueState.lightSources=selected.length;window.spatialResidueState.ambient=ambient;
 }
}
// Public-domain/CC0 field recordings. Each source is credited on the experiment page.
const urls=[
 'https://upload.wikimedia.org/wikipedia/commons/c/c4/Car_on_cobblestone.ogg',
 'https://upload.wikimedia.org/wikipedia/commons/0/05/Sonido_trafico_cercano_jardin_botanico_ucm.ogg',
 'https://upload.wikimedia.org/wikipedia/commons/5/5d/Sunday_in_the_city_street_noise1.ogg'
];
export const recordings=[];
export async function loadRecordings(files){
 const AC=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
 if(!AC)throw Error('Audio decoding unavailable');
 const context=new AC(1,1,48000);
 const tasks=(files?files.slice(0,3).map(f=>()=>f.arrayBuffer()):urls.map(url=>async()=>{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Recording HTTP '+r.status);return r.arrayBuffer();}));
 const decoded=await Promise.allSettled(tasks.map(async get=>{
  const b=await context.decodeAudioData(await get()),n=Math.min(b.length,b.sampleRate*18),mono=new Float32Array(n);let energy=0;
  for(let j=0;j<n;j++){let v=0;for(let c=0;c<b.numberOfChannels;c++)v+=b.getChannelData(c)[j]/b.numberOfChannels;mono[j]=v;energy+=v*v;}
  const gain=clamp(.18/(Math.sqrt(energy/n)||1),.25,4);for(let j=0;j<n;j++)mono[j]*=gain;
  return {data:mono,rate:b.sampleRate};
 }));
 if(files&&decoded.some(d=>d.status==='fulfilled'))recordings.length=0;for(const d of decoded)if(d.status==='fulfilled'&&recordings.length<3&&d.value.data.length>8)recordings.push(d.value);
 if(files&&!decoded.some(d=>d.status==='fulfilled'))throw Error('None of the selected audio files could be decoded');
 return recordings.length;
}
export function renderScore(scene,dir,samples){
 const rate=48000,n=Math.round(scene.D*rate),l=new Float32Array(n),r=new Float32Array(n);
 const read=(sample,pos)=>{const b=sample.data,x=((pos%b.length)+b.length)%b.length,i=Math.floor(x);return mix(b[i],b[(i+1)%b.length],x-i);};
 const addStereo=(i,v,pan)=>{if(i<0||i>=n)return;l[i]+=v*Math.sqrt((1-pan)*.5);r[i]+=v*Math.sqrt((1+pan)*.5);};
 // Sample-granular time stretching. Overlapped Hann windows preserve texture while the
 // sample pointer is slowed independently of playback pitch; grains also reverse and transpose.
 for(const [j,e] of scene.events[dir].entries()){
  const start=Math.max(0,e.time),end=Math.min(scene.D,e.time+e.duration),kind=e.kind,ch=e.ch,sample=samples.length?samples[j%samples.length]:null;
  const hop=[.115,.075,.18,.043,.13][kind]*(1.20-.36*ch[0]),duration=[.39,.19,.72,.105,.44][kind];
  for(let t=start,k=0;t<end;t+=hop,k++){
   const env=eventEnv(e,t),seed=rand(j*91+k*51),length=Math.round(rate*duration*(.72+.56*seed)),offset=sample?(e.seed*.71*sample.data.length+(t-e.time)*sample.rate*(.07+.10*ch[3])+seed*sample.rate*.3):0;
   const speed=(kind===2?.39:kind===0?.54:kind===1?1.12:kind===3?1.7:.73)*(seed>.87?-1:1),pan=clamp(e.pan+(seed-.5)*.62,-.88,.88),base=Math.round(t*rate);
   let lo=0,rng=Math.floor(seed*4294967295)>>>0;
   for(let i=0;i<length&&base+i<n;i++){
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;const noise=rng/4294967296*2-1;
    const raw=sample?read(sample,offset+i*speed*sample.rate/rate):noise*.18;lo+=.035*(raw-lo);
    const tone=kind===0||kind===2?lo:raw-lo*.65,window=Math.sin(Math.PI*i/Math.max(1,length-1))**2;
    addStereo(base+i,tone*window*env*(.14+.12*ch[1])*(kind===3?.64:1),pan);
   }
  }
  // Measured signal excites a bank of tuned damped resonators, with harmonies following the same event.
  const frequencies=[e.frequency,e.frequency*1.5,e.frequency*2,e.frequency*2**(7/12)],coeff=frequencies.map(f=>2*Math.cos(TAU*f/rate)*.9995),y1=[0,0,0,0],y2=[0,0,0,0];
  let rng=Math.floor(e.seed*4294967295)>>>0,slow=0;
  for(let i=Math.max(0,Math.floor(e.time*rate));i<Math.min(n,(e.time+e.duration+1.8)*rate);i++){
   const t=i/rate,age=t-e.time,env=eventEnv(e,t),beat=([.48,.32,.64,.21,.40][kind])*(1+.12*ch[3]),pulse=Math.exp(-((age/beat)%1)*8);
   rng=(Math.imul(rng,1664525)+1013904223)>>>0;const noise=rng/4294967296*2-1,exc=sample?read(sample,e.seed*sample.data.length+age*sample.rate*.43):noise*.1;
   slow+=.07*(exc-slow);let sum=0;
   for(let k=0;k<4;k++){const input=(exc-slow)*(.00011+.00016*pulse)*env,yn=coeff[k]*y1[k]-.99900025*y2[k]+input;y2[k]=y1[k];y1[k]=yn;sum+=Math.tanh(yn)*[.35,.24,.18,.12][k];}
   const f=e.frequency,phase=TAU*f*age,drift=.4*Math.sin(age*.73+e.seed*TAU);
   const pad=(Math.sin(phase*.5+drift)*.40+Math.sin(phase*.75+drift)*.22+Math.sin(phase*1.001)*.16)*env*.033*(kind===0||kind===2?1:.38);
   const struck=Math.sin(phase+1.9*Math.exp(-age*4)*Math.sin(phase*2.01))*env*pulse*.026*(kind===1||kind===3?1:.15);
   addStereo(i,sum*.17+pad+struck,e.pan);
  }
 }
 // Diffuse stereo feedback-delay network. Delays incommensurate, ~2.5–4 s decay;
 // filtered feedback avoids shrill repeats. Render and WAV use the same signal.
 const delays=[.071,.113,.157,.229,.293,.367].map(d=>new Float32Array(Math.round(d*rate))),heads=delays.map(()=>0),lp=delays.map(()=>0);
 let peak=0;
 for(let i=0;i<n;i++){
  const dryL=l[i],dryR=r[i],outs=delays.map((d,j)=>d[heads[j]]),mean=outs.reduce((a,b)=>a+b,0)/outs.length;
  for(let j=0;j<delays.length;j++){const input=(j%2?dryR:dryL)*.20;lp[j]=.68*lp[j]+.32*(outs[j]-2*mean);delays[j][heads[j]]=input+lp[j]*.79;heads[j]=(heads[j]+1)%delays[j].length;}
  const fade=smooth(i/rate/1.2)*(1-smooth((i/rate-scene.D+3)/3));
  l[i]=Math.tanh((dryL+(.45*outs[0]+.35*outs[2]+.28*outs[4]))*1.65)*fade;
  r[i]=Math.tanh((dryR+(.45*outs[1]+.35*outs[3]+.28*outs[5]))*1.65)*fade;
  peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
 }
 const gain=peak>.001?Math.min(3,.82/peak):1;for(let i=0;i<n;i++){l[i]*=gain;r[i]*=gain;}
 return {rate,l,r};
}
