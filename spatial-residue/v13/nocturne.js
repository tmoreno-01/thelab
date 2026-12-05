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
export class NightLighting {
 constructor(pc,app,device,cam,cloud,field,sections){
  this.pc=pc;this.app=app;this.device=device;this.cam=cam;
  const layer=new pc.Layer({name:'Nocturne lighting proxy'});app.scene.layers.push(layer);this.layer=layer;
  const proxy=buildProxy(field),mesh=new pc.Mesh(device);mesh.setPositions(proxy.positions);mesh.setNormals(proxy.normals);mesh.setIndices(proxy.indices);mesh.update(pc.PRIMITIVE_TRIANGLES);
  const material=new pc.StandardMaterial();material.diffuse=new pc.Color(.53,.53,.53);material.useMetalness=false;material.shininess=8;material.specular=new pc.Color(0,0,0);material.cull=pc.CULLFACE_NONE;
  material.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('outputPS','gl_FragColor.a = 1.0;');material.shaderChunksVersion='2.8';material.update();
  const entity=new pc.Entity('Reconstructed scan surface');const mi=new pc.MeshInstance(mesh,material,entity);entity.addComponent('render',{meshInstances:[mi],layers:[layer.id],castShadows:true,receiveShadows:true});app.root.addChild(entity);this.entity=entity;this.mi=mi;
  const fmt=device.getRenderableHdrFormat([pc.PIXELFORMAT_RGBA16F],true)??pc.PIXELFORMAT_SRGBA8;
  this.tex=new pc.Texture(device,{name:'Linear proxy illumination',width:1200,height:400,format:fmt,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
  const rt=new pc.RenderTarget({colorBuffer:this.tex,depth:true});
  const proxyCam=new pc.Entity('Lighting camera');proxyCam.addComponent('camera',{layers:[layer.id],priority:-10,clearColor:new pc.Color(0,0,0,0),nearClip:.008,farClip:40,fov:29,gammaCorrection:pc.GAMMA_NONE,toneMapping:pc.TONEMAP_NONE,renderTarget:rt});cam.addChild(proxyCam);this.proxyCam=proxyCam.camera;
  app.scene.ambientLight=new pc.Color(.025,.035,.06);
  this.material=app.scene.gsplat.material;
  this.material.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyPS',`
   uniform sampler2D uRelightMap;uniform vec4 screen_size;uniform float uNightAmbient;uniform vec3 uAmbientTint;uniform float uIllumination,uProxyBlend;uniform vec4 uEmitPosition[8];uniform vec4 uEmitColor[8];uniform vec3 uEye,uRight,uUp,uForward;uniform vec2 uFov;uniform sampler2D uSceneDepth;
   void modifySplatColor(vec2 gaussianUV,inout vec4 color){
    vec2 uv=gl_FragCoord.xy*screen_size.zw;
    vec2 px=screen_size.zw*4.;vec4 lit=vec4(0.);float weight=0.;
    for(int y=-2;y<=2;y++){for(int x=-2;x<=2;x++){float w=exp(-float(x*x+y*y)*.45);vec4 s=textureLod(uRelightMap,clamp(uv+vec2(float(x),float(y))*px,0.,1.),0.);lit+=s*w;weight+=w;}}
    lit/=weight;
    vec2 enc=texture2D(uSceneDepth,uv).rg;float depth=(enc.r*255.*256.+enc.g*255.)/4096.;
    vec3 world=uEye+depth*(uForward+(uv.x*2.-1.)*uRight*uFov.x+(uv.y*2.-1.)*uUp*uFov.y);
    vec3 direct=vec3(0.);for(int i=0;i<8;i++){vec3 d=world-uEmitPosition[i].xyz;float r=uEmitPosition[i].w;float falloff=exp(-dot(d,d)/max(.003,r*r*.48));direct+=uEmitColor[i].rgb*uEmitColor[i].a*falloff;}
    if(depth>14.)direct*=0.;
    vec3 base=max(color.rgb,vec3(0.0));float luminance=dot(base,vec3(.2126,.7152,.0722));
    // Suppress captured daylight, particularly bright low-chroma areas, retaining fine photographic texture.
    vec3 albedo=mix(vec3(luminance),base,.76);albedo=pow(clamp(albedo,0.,1.),vec3(1.12));
    vec3 night=uAmbientTint*(.003+uNightAmbient*1.55);
    vec3 proxy=max(lit.rgb-vec3(.008,.012,.018),vec3(0.));
    vec3 irradiance=night*.85+uIllumination*(direct*.75+proxy*uProxyBlend*.65);
    color.rgb=albedo*irradiance;
   }`);
  this.material.setParameter('uRelightMap',this.tex);this.material.setParameter('uNightAmbient',.045);this.material.setParameter('uIllumination',1.);this.material.setParameter('uProxyBlend',.22);this.material.setParameter('uAmbientTint',new Float32Array([.52,.72,1.]));this.material.update();
  const make=(name,color,range,intensity,shadow)=>{
   const e=new pc.Entity(name);e.addComponent('light',{type:'omni',color:new pc.Color(...color),range,intensity,castShadows:shadow,shadowResolution:512,shadowBias:.06,normalOffsetBias:.025,layers:[layer.id]});app.root.addChild(e);return e;
  };
  this.statics=[];
  // Designed warm night-light pools are placed against measured facades, not claimed to be existing lamps.
  for(const [i,sec] of sections.filter((s,i)=>i%11===4).slice(0,3).entries()){
   const anchors=i%2?sec.R:sec.L,c=anchors.find(c=>c.p[1]<sec.gy-.24)||anchors[0];if(!c)continue;
   const e=make('Architectural glow '+i,[1,.53,.22],.85,.85,true);e.setPosition(...add(c.p,mul(c.normal,.16)));this.statics.push(e);
  }
  this.lights=Array.from({length:8},(_,i)=>{const e=make('Data emission '+i,[.3,.8,1],.40,0,i<2);e.enabled=false;return e;});
  this.positions=new Float32Array(32);this.colors=new Float32Array(32);window.spatialResidueState.proxyTriangles=proxy.indices.length/3;window.spatialResidueState.stitchedTriangles=proxy.stitched;
 }
 update(sources,ambient,power,spill,depthMask,proxyBlend,showProxy){
  this.proxyCam.fov=this.cam.camera.fov;this.material.setParameter('uIllumination',spill?power:0);this.material.setParameter('uProxyBlend',proxyBlend);this.material.setParameter('uSceneDepth',depthMask);const vec=v=>new Float32Array([v.x,v.y,v.z]);const t=Math.tan(this.cam.camera.fov*Math.PI/360);for(const [k,v] of [['uEye',this.cam.getPosition()],['uRight',this.cam.right],['uUp',this.cam.up],['uForward',this.cam.forward]])this.material.setParameter(k,vec(v));this.material.setParameter('uFov',new Float32Array([3*t,t]));this.entity.render.layers=showProxy?[this.layer.id, this.pc.LAYERID_WORLD]:[this.layer.id];
  this.material.setParameter('uNightAmbient',ambient);this.material.setParameter('uAmbientTint',new Float32Array([.52+ambient*.6,.72+ambient*.4,1.]));this.app.scene.ambientLight=new this.pc.Color(.007+ambient*.42,.011+ambient*.48,.021+ambient*.58);for(const e of this.statics)e.light.intensity=.85*(1-.28*ambient/.4);window.spatialResidueState.ambient=ambient;
  const selected=[];for(const q of sources.slice().sort((a,b)=>b.k-a.k)){if(selected.length===this.lights.length)break;if(selected.every(p=>dist(p.p,q.p)>.16))selected.push(q);}
  this.positions.fill(0);this.colors.fill(0);
  for(let i=0;i<this.lights.length;i++){
   const e=this.lights[i],q=selected[i];e.enabled=!!q&&spill;if(!e.enabled)continue;
   this.positions.set([...q.p,clamp(q.r*2.2,.16,.55)],i*4);this.colors.set([...q.c,q.k*1.8],i*4);e.setPosition(...q.p);e.light.color=new this.pc.Color(...q.c);e.light.range=clamp(q.r*2.6,.26,.55);e.light.intensity=q.k*1.8;
  }
  this.material.setParameter('uEmitPosition[0]',this.positions);this.material.setParameter('uEmitColor[0]',this.colors);window.spatialResidueState.illumination=spill?power:0;window.spatialResidueState.lightSources=selected.length;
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
