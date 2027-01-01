/* Stretched Personalities portrait adapter for Rheon Grains 0.2 · internal volume solver and point deformation.
   One offline rest preparation, then WebGPU passes with no per-frame readback. */
(function (root) {
'use strict';
const defaults=Object.freeze({
  spacing:.14, seed:42, clusterSize:.52, distribution:'uniform', glue:.8, bridge:.4,
  attraction:.2, friction:.25, damping:3, volume:.45, recovery:10, gravity:[0,0,0],
  force:4, frequency:3, speed:1, breaking:0, reform:0, iterations:4, substeps:2,
  timeScale:1, pointers:[]
});
const K=16, radius=1.72, maxHands=32;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const distance=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
function randomGenerator(seed) {
  let state=seed>>>0;
  return ()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
}
// Weld the topology used for connected components and normals. Original UV
// vertices and indices survive unchanged in the render buffers.
function geometry({positions,indices},h,flip) {
  const n=positions.length/3;
  if(!Number.isInteger(n)||n<4||!indices?.length||indices.length%3)
    throw Error('Grains needs indexed triangles and packed xyz positions.');
  const verts=[],faces=[],parent=[],weld=[],keys=new Map(),stars=[];
  const get=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
  const join=(i,j)=>{parent[get(i)]=get(j)};
  for(let i=0;i<n;i++){
    const v=[positions[3*i],positions[3*i+1],positions[3*i+2]];
    if(!v.every(Number.isFinite))throw Error('Invalid mesh vertex');
    const key=v.map(x=>Math.round(1e5*x/h)).join(',');
    if(!keys.has(key))keys.set(key,i);
    weld.push(keys.get(key));parent.push(weld[i]);verts.push(v);stars.push([]);
  }
  for(let f=0;f<indices.length;f+=3){
    const a=weld[indices[f]],b=weld[indices[f+1]],c=weld[indices[f+2]];
    if(a===undefined||b===undefined||c===undefined)throw Error('Invalid triangle index');
    if(a===b||b===c||a===c)continue;
    faces.push([a,b,c]);join(a,b);join(a,c);
  }
  const bodies=new Map(),ids=verts.map((v,i)=>get(i));
  for(const tri of faces){
    const id=ids[tri[0]];
    if(!bodies.has(id))bodies.set(id,{id,lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],tris:[],volume:0,grains:[]});
    const m=bodies.get(id),p=tri.map(i=>verts[i]);
    m.tris.push(p);
    for(const v of p)for(let k=0;k<3;k++){m.lo[k]=Math.min(m.lo[k],v[k]);m.hi[k]=Math.max(m.hi[k],v[k])}
    const [a,b,c]=p;
    m.volume+=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
  }
  // A disconnected shell nested inside another shell is an air cavity.
  // Fold odd-depth boundaries into their immediate parent for the parity
  // scan. Deeper solid islands get independent glue and skin bindings.
  const shells=[...bodies.values()];
  for(const m of shells){
    const point=m.tris[0][0],containers=[];
    for(const b of shells)if(b!==m&&b.lo.every((v,k)=>v<m.lo[k]&&b.hi[k]>m.hi[k])){
      const ray=[1,.178381797,.08237653];
      let crossings=0;
      for(const [a,y,z] of b.tris){
        const u=y.map((q,k)=>q-a[k]),v=z.map((q,k)=>q-a[k]),t=point.map((q,k)=>q-a[k]);
        const det=(r,s,p)=>r[0]*(s[1]*p[2]-s[2]*p[1])+r[1]*(s[2]*p[0]-s[0]*p[2])+r[2]*(s[0]*p[1]-s[1]*p[0]);
        const f=det(ray,u,v);
        if(!f)continue;
        const i=det(ray,t,v)/f,j=det(ray,u,t)/f;
        if(i>=0&&j>=0&&i+j<=1&&det(t,u,v)/f<0)crossings++;
      }
      if(crossings%2)containers.push(b);
    }
    if(containers.length%2){
      const volume=b=>b.hi.reduce((a,q,k)=>a*(q-b.lo[k]),1);
      m.outer=containers.sort((a,b)=>volume(a)-volume(b))[0];
    }
  }
  for(let [a,b,c] of faces){
    const m=bodies.get(ids[a]);
    if(((m.volume<0)!==!!m.outer)!==!!flip)[b,c]=[c,b];
    stars[a].push(b,c);stars[b].push(c,a);stars[c].push(a,b);
  }
  if(!bodies.size||ids.some(id=>!bodies.has(id)))throw Error('Empty mesh or unused vertices');
  for(let i=0;i<n;i++)ids[i]=bodies.get(ids[i]).outer?.id??ids[i];
  for(const m of shells)if(m.outer){
    for(const tri of m.tris)m.outer.tris.push(tri);
    bodies.delete(m.id);
  }
  return {verts,bodies,ids,weld,stars};
}
// Rasterise triangles in the YZ plane and fill odd/even X intervals. A
// jittered body-centred cubic lattice keeps nearest distances close to h.
// Perturb scanlines BEFORE intersection testing so samples stay inside.
function scatter(m,h,rand,points){
  const step=h*2/Math.sqrt(3),limit=1<<18;
  const nx=Math.ceil((m.hi[0]-m.lo[0])/step)+2;
  const ny=Math.ceil((m.hi[1]-m.lo[1])/step)+2,nz=Math.ceil((m.hi[2]-m.lo[2])/step)+2;
  if(nx*ny*nz>8e6||ny*nz>1e6)throw Error('Increase grain spacing for this mesh');
  const phase=m.lo.map(x=>x+step*(rand()-.75));
  for(let half=0;half<2;half++){
    const [ox,oy,oz]=phase.map(x=>x+half*.5*step),rows=[];
    for(let k=0;k<nz;k++)for(let j=0;j<ny;j++){
      rows.push({y:oy+step*(j+(rand()-.5)*.034),z:oz+step*(k+(rand()-.5)*.034),cuts:[]});
    }
    for(const [a,b,c] of m.tris){
      const y1=b[1]-a[1],y2=c[1]-a[1],z1=b[2]-a[2],z2=c[2]-a[2];
      const det=y1*z2-z1*y2;
      if(Math.abs(det)<1e-14*h*h)continue;
      const u0=Math.max(0,Math.ceil((Math.min(a[1],b[1],c[1])-oy)/step-.018));
      const u1=Math.min(ny-1,Math.floor((Math.max(a[1],b[1],c[1])-oy)/step+.018));
      const v0=Math.max(0,Math.ceil((Math.min(a[2],b[2],c[2])-oz)/step-.018));
      const v1=Math.min(nz-1,Math.floor((Math.max(a[2],b[2],c[2])-oz)/step+.018));
      for(let k=v0;k<=v1;k++)for(let j=u0;j<=u1;j++){
        const row=rows[k*ny+j],dy=row.y-a[1],dz=row.z-a[2];
        const u=(dy*z2-dz*y2)/det,v=(dz*y1-dy*z1)/det;
        if(u>=0&&v>=0&&u+v<=1)row.cuts.push(a[0]+u*(b[0]-a[0])+v*(c[0]-a[0]));
      }
    }
    for(const {cuts,y,z} of rows){
      cuts.sort((a,b)=>a-b);
      if(cuts.length%2)throw Error('Volume scan encountered an open mesh. Supply watertight triangles.');
      for(let t=0;t<cuts.length;t+=2){
        const left=cuts[t],right=cuts[t+1];
        for(let i=Math.ceil((left-ox)/step-.018);i<=(right-ox)/step+.018;i++){
          const x=ox+step*(i+(rand()-.5)*.034);
          if(x<=left||x>=right)continue;
          if(points.length>=limit)throw Error('Increase grain spacing (particle limit reached)');
          m.grains.push(points.length);points.push([x,y,z]);
        }
      }
    }
  }
  if(m.grains.length<4)throw Error('Mesh component is under-sampled. Reduce the grain spacing.');
}
// Uniform selects well separated seeds followed by two centroid relaxations.
// Seeds do not define rigid transforms. They only select glue compliance.
function partition(m,points,size,distribution,rand,labels,offset){
  const ids=m.grains,seeds=[];
  if(distribution==='grid'){
    const cells=new Map();
    for(const i of ids){
      const key=points[i].map((x,k)=>Math.floor((x-m.lo[k])/size)).join(',');
      if(!cells.has(key))cells.set(key,cells.size);
      labels[i]=cells.get(key)+offset;
    }
    return cells.size;
  }
  const density=1.5*Math.sqrt(3)/2;
  const count=Math.min(ids.length,Math.max(1,Math.round(ids.length/density*(m.spacing/size)**3)));
  if(ids.length*count>4e7)throw Error('Increase cluster size or spacing for this mesh');
  const pool=[...ids],best=new Float64Array(ids.length).fill(Infinity);
  let next=Math.floor(rand()*ids.length);
  for(let n=0;n<count;n++){
    if(distribution==='random'){
      const i=Math.floor(rand()*pool.length);
      seeds.push(points[pool[i]]);pool[i]=pool[pool.length-1];pool.pop();
    }else{
      const p=points[ids[next]];seeds.push(p);let max=-1;
      for(let j=0;j<ids.length;j++){
        const d=best[j]=Math.min(best[j],distance(p,points[ids[j]]));
        if(d>max){max=d;next=j}
      }
    }
  }
  const rounds=distribution==='random'?1:3;
  for(let round=0;round<rounds;round++){
    const sums=seeds.map(()=>[0,0,0,0]);
    for(const i of ids){
      const p=points[i];let choice=0,min=Infinity;
      for(let j=0;j<seeds.length;j++){const d=distance(p,seeds[j]);if(d<min){min=d;choice=j}}
      labels[i]=choice+offset;
      const s=sums[choice];s[0]+=p[0];s[1]+=p[1];s[2]+=p[2];s[3]++;
    }
    if(round+1<rounds)for(let j=0;j<sums.length;j++)if(sums[j][3])seeds[j]=sums[j].slice(0,3).map(x=>x/sums[j][3]);
  }
  return seeds.length;
}
// Build a local search index once for rest links and the render binding.
function indexBody(m,points,cell){
  const hash=new Map(),key=(x,y,z)=>(z*65536+y)*65536+x;
  for(const i of m.grains){
    const [x,y,z]=points[i].map((v,k)=>Math.floor((v-m.lo[k])/cell)),id=key(x,y,z);
    if(!hash.has(id))hash.set(id,[]);
    hash.get(id).push(i);
  }
  const cache=new Map();
  m.near=(p,r)=>{
    const result=[],[x,y,z]=p.map((v,k)=>Math.floor((v-m.lo[k])/cell));
    const id=key(x,y,z);
    if(r===1&&cache.has(id))return cache.get(id);
    for(let k=z-r;k<=z+r;k++)for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<=x+r;i++){
      const group=hash.get(key(i,j,k));
      if(group)for(const id of group)result.push(id);
    }
    if(r===1)cache.set(id,result);
    return result;
  };
}
// Moving least squares. Fit the rest-to-current displacement in a local
// affine basis. Only scalar coefficients survive into the render loop.
function bindVertex(p,m,points,h,regularity){
  const need=Math.min(K,m.grains.length);
  let list;
  for(let r=1;r<=3;r++){
    list=m.near(p,r);
    if(list.length>=need)break;
  }
  if(list.length<need)list=m.grains;
  const ids=Array.from({length:need},()=>[0,Infinity]);
  for(let i=0;i<list.length;i++){
    const j=list[i],d=distance(p,points[j]);
    if(d>=ids[need-1][1])continue;
    const entry=ids[need-1];let k=need-1;
    while(k>0&&d<ids[k-1][1]){ids[k]=ids[k-1];k--}
    entry[0]=j;entry[1]=d;ids[k]=entry;
  }
  const sigma=Math.max(h*h*.8,ids[need-1][1]*.36);
  // Taper the outermost influences to zero on slender appendages.
  // They otherwise jump when the last slot switches to another particle.
  const outer=Math.max(ids[need-1][1],1e-10);
  const weights=ids.map(([,d])=>Math.exp(-d/sigma)*(1-regularity*(d/outer)**2));
  const basis=ids.map(([i])=>[1,(points[i][0]-p[0])/h,(points[i][1]-p[1])/h,(points[i][2]-p[2])/h]);
  const A=new Float64Array(20);A[4]=1;
  for(let j=0;j<4;j++){
    if(j)A[j*5+j]=.002+regularity*.62;
    for(let i=0;i<need;i++)for(let k=0;k<4;k++)A[5*j+k]+=weights[i]*basis[i][j]*basis[i][k];
  }
  for(let j=0;j<4;j++){
    const pivot=A[6*j];
    for(let k=j;k<5;k++)A[5*j+k]/=pivot;
    for(let i=0;i<4;i++)if(i!==j){
      const v=A[5*i+j];
      for(let k=j;k<5;k++)A[5*i+k]-=v*A[5*j+k];
    }
  }
  let gain=0,total=0;
  for(let i=0;i<need;i++){
    const v=basis[i];total+=weights[i];
    gain+=Math.abs(ids[i][1]=weights[i]*(A[4]+A[9]*v[1]+A[14]*v[2]+A[19]*v[3]));
  }
  // Reduce extrapolation only where the volume is too thin to span 3D.
  if(gain>2.2){
    const t=1.2/(gain-1);
    for(let i=0;i<need;i++)ids[i][1]=t*ids[i][1]+(1-t)*weights[i]/total;
  }
  return ids;
}
function prepare(mesh,options={}){
  const cfg={...defaults,...options},h=Number(cfg.spacing);
  if(!(h>0&&Number.isFinite(h)))throw Error('Spacing must be positive.');
  const size=Math.max(h*1.45,Number(cfg.clusterSize));
  if(!Number.isFinite(size))throw Error('Invalid cluster size');
  if(mesh.capture!=null&&(!(mesh.capture instanceof Float32Array)||
     mesh.capture.length!==mesh.positions.length||!mesh.capture.every(Number.isFinite)))
    throw Error('Expected one finite xyz capture position per surface vertex.');
  // Only the closed head is a volume. Inset corneas are point-bound
  // render patches inside its eye sockets and share its grain set.
  const shell={positions:mesh.positions.subarray(0,3*mesh.shell),indices:mesh.indices.subarray(0,mesh.triangles)};
  const {verts,bodies,ids,weld,stars}=geometry(shell,h,cfg.flipNormals);
  for(let i=mesh.shell;i<mesh.positions.length/3;i++){
    verts.push(Array.from(mesh.positions.subarray(i*3,i*3+3)));
    ids.push(ids[0]);weld.push(i);stars.push([]);
  }
  for(let i=mesh.triangles;i<mesh.indices.length;i+=3){
    const [a,b,c]=mesh.indices.subarray(i,i+3);
    stars[a].push(b,c);stars[b].push(c,a);stars[c].push(a,b);
  }
  const points=[],rand=randomGenerator(cfg.seed);
  for(const m of bodies.values()){
    scatter(m,h,rand,points);m.spacing=h;indexBody(m,points,h*radius);
  }
  const count=points.length,clusters=new Uint32Array(count);
  let clusterCount=0;
  for(const m of bodies.values())clusterCount+=partition(m,points,size,cfg.distribution,rand,clusters,clusterCount);
  const rest=new Float32Array(count*4),meta=new Float32Array(count*4),graph=[];
  const range2=(radius*h)**2;
  for(const m of bodies.values())for(const i of m.grains){
    const p=points[i],start=graph.length/4;
    let rho=0;
    rest.set([...p,clusters[i]],4*i);
    for(const j of m.near(p,1))if(i!==j){
      const d2=distance(p,points[j]);
      if(d2>=range2)continue;
      const w=1-d2/range2;rho+=w*w*w;
      graph.push(j,Math.sqrt(d2),0,1);
    }
    meta.set([start,graph.length/4,rho,m.id],4*i);
  }
  // Two directed entries share the same initial state and update law.
  const links=new Float32Array(graph),surfaceRest=new Float32Array(4*verts.length);
  const regularity=clamp(Number(cfg.bindingDamping)||0,0,.98);
  const binding=new Float32Array(2*K*verts.length),fans=[],heads=new Uint32Array(2*verts.length);
  for(let i=0;i<verts.length;i++)if(weld[i]===i){
    const p=verts[i];
    // Optional material guide positions transfer motion from a cable
    // centreline, while retaining the original high resolution rest shape.
    const q=mesh.capture?Array.from(mesh.capture.subarray(i*3,i*3+3)):p;
    const list=bindVertex(q,bodies.get(ids[i]),points,h,regularity);
    surfaceRest.set([...p,clusters[list[0][0]]],i*4);
    for(let j=0;j<list.length;j++)binding.set(list[j],(i*K+j)*2);
    heads.set([fans.length/2,stars[i].length/2],i*2);
    for(const v of stars[i])fans.push(v);
  }else{
    const j=weld[i];
    binding.copyWithin(2*K*i,2*K*j,2*K*(j+1));
    surfaceRest.copyWithin(4*i,4*j,4*(j+1));heads.copyWithin(2*i,2*j,2*(j+1));
  }
  return {spacing:h,count,clusterCount,clusters,rest,meta,links,surfaceRest,binding,heads,fans:new Uint32Array(fans),vertexCount:verts.length};
}

const wgsl=`
struct Interaction { centre:vec4f, flow:vec4f, gesture:vec4f }
struct Controls {
  tick:vec4f,                // dt, field phase, spacing, buckets
  spring:vec4f,              // intra, inter, break, reform
  material:vec4f,            // attraction, friction, volume, recovery
  motion:vec4f,              // damping, force, angular density, iterations
  gravity:vec4f,             // gravity xyz, interaction count
  bounds:vec4f,              // wall half-extents, padding and restitution
  hands:array<Interaction,32>,
  stage:vec4f,
  response:vec4f,
  behaviour:vec4f
}
struct Vertex { p:vec4f, n:vec4f }
@group(0) @binding(0) var<uniform> ctl:Controls;
@group(0) @binding(1) var<storage,read> rest:array<vec4f>;
@group(0) @binding(2) var<storage,read> rowData:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> pos:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> vel:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> glue:array<vec4f>;
@group(0) @binding(6) var<storage,read> src:array<vec4f>;
@group(0) @binding(7) var<storage,read_write> dst:array<vec4f>;
@group(0) @binding(8) var<storage,read_write> grid:array<atomic<u32>>;
@group(0) @binding(9) var<storage,read_write> pressure:array<f32>;
@group(0) @binding(10) var<storage,read> skin:array<vec4f>;
@group(0) @binding(11) var<storage,read> weights:array<vec2f>;
@group(0) @binding(12) var<storage,read_write> warped:array<vec4f>;
@group(0) @binding(13) var<storage,read> heads:array<vec2u>;
@group(0) @binding(14) var<storage,read> fans:array<vec2u>;
@group(0) @binding(15) var<storage,read_write> surface:array<Vertex>;
@group(0) @binding(16) var<storage,read_write> near:array<u32>;
const R:f32=1.72;
const PADDED:f32=2.081;
const STRIDE:u32=80u;
fn limit(v:vec3f,r:f32)->vec3f{
  return v*min(1.,r*inverseSqrt(max(dot(v,v),1e-18)));
}
// Each transverse Fourier mode has k dot velocity = 0. Their sum is
// divergence-free, excites shear and applies no direct mesh displacement.
fn curl(q:vec3f,t:f32)->vec3f{
  let a=sin(q.y+q.z+t)*vec3f(.8,.4,-.4);
  let b=cos(q.x-q.y+.71*t)*vec3f(.5,.5,.7);
  let c=sin(q.x+q.z-.82*t)*vec3f(.5,-.7,-.5);
  let d=cos(1.93*q.x+.44*q.y-1.63*t)*vec3f(-.088,.386,.21);
  let e=sin(2.15*q.z-.63*q.y+1.22*t)*vec3f(-.23,.43,.126);
  return a+b+c+d+e;
}
// One moving rest frame per face. Only the grain solve drives the skin.
// Centre velocities are independent of shape recovery, so throwing a face
// never tethers it to its starting position.
struct Pose{
 home:vec4f, centre:vec4f, velocity:vec4f, angles:vec4f,
}
struct Cast {
 poses:array<Pose,32>,
 holds:array<vec4f,32>,
 spin:array<vec4f,32>,
 eyes:array<vec4f,32>,
 traits:array<vec4f,32>,
 reaction:array<vec4f,32>,
 mouth:array<vec4f,32>,
 brows:array<vec4f,32>,
 accents:array<vec4f,32>
}
@group(0) @binding(17) var<storage,read_write> ensemble:Cast;
@group(0) @binding(18) var<storage,read> canonical:array<vec4f>;
var<workgroup> pins:array<vec4f,32>;
var<workgroup> old:array<Pose,32>;
fn turn(p:vec3f,a:vec3f)->vec3f{
 let c=cos(a);let s=sin(a);
 let r=vec3f(p.x*c.x+p.z*s.x,p.y,p.z*c.x-p.x*s.x);
 let t=vec3f(r.x,r.y*c.y-r.z*s.y,r.z*c.y+r.y*s.y);
 return vec3f(t.x*c.z-t.y*s.z,t.y*c.z+t.x*s.z,t.z);
}
fn random01(x:f32)->f32{return fract(sin(x*37.21+9.54)*3651.71);}
fn rotate2(p:vec2f,a:f32)->vec2f{
 let c=cos(a);let s=sin(a);
 return vec2f(p.x*c-p.y*s,p.x*s+p.y*c);
}
@compute @workgroup_size(32) fn drift(@builtin(local_invocation_index) i:u32){
 let n=u32(ctl.stage.x);
 old[i]=ensemble.poses[i];pins[i]=ensemble.holds[i];
 workgroupBarrier();
 // Pin the nearest face once on press. Tokens survive changing hand order.
 if(i<u32(ctl.gravity.w)){
   let h=ctl.hands[i];
   var previous=vec4f(0.);
   if(h.gesture.z>0.){
     for(var k=0u;k<32u;k++){
       if(pins[k].w==h.gesture.z){previous=pins[k];break;}
     }
   }
   if(h.gesture.z>0.&&previous.w==0.){
     var best=1.34;var pick=-1.;var local=vec2f(0.);
     for(var j=0u;j<n;j++){
       let delta=h.gesture.xy-old[j].centre.xy;
       let dist=length(rotate2(delta,-old[j].angles.z)*vec2f(1.16,1.))/old[j].home.w;
       if(dist<best){best=dist;pick=f32(j);local=rotate2(delta,-old[j].angles.z);}
     }
     ensemble.holds[i]=vec4f(local,pick,h.gesture.z);
   }else{ensemble.holds[i]=previous;}
 }
 storageBarrier();
 if(i>=n){return;}
 let a=old[i];let t=ctl.tick.y;let phase=9.71*f32(i)+.92;
 let dt=ctl.tick.x;
 var p=a.centre.xy;var v=a.velocity.xy;
 let radius=a.home.w;
 let roll=a.angles.z;let state=ensemble.spin[i];
 let seed=phase*1.71+a.home.y;
 let pace=.39+.69*random01(seed);
 let wind=t*pace+seed;
 let flow=vec2f(cos(wind)+.62*sin(1.57*wind+phase),sin(.77*wind)+.67*cos(1.43*wind-seed));
 var force=flow*ctl.stage.y-v*.51;
 var gaze=vec2f(.53*sin(phase+t*pace*.64),.23*cos(phase+t*pace*.79));
 var focus=vec2f(0.);var twist=0.;var contactSpin=0.;var startle=0.;
 // Left and right cheek lift, protective squint, jaw opening.
 var response=vec4f(0.);
 var weight=0.;var held=0.;var impact=0.;var touching=false;
 for(var j=0u;j<n;j++){
   if(j==i){continue;}
   let o=old[j];let axis=vec2f(1.08,1.);
   let delta=(p-o.centre.xy)*axis;
   let l=max(.0001,length(delta));let normal=delta/l;
   let gap=radius+o.home.w-l;
   let speed=dot(v-o.velocity.xy,normal);
   if(gap>0.){
     contactSpin+=dot(v-o.velocity.xy,vec2f(-normal.y,normal.x))*gap*29.;
     impact+=max(-speed,0.)*gap*75.;
     force+=normal*(gap*125.-min(0.,speed)*4.)*o.home.w/radius;
   }
 }
 for(var k=0u;k<u32(ctl.gravity.w);k++){
   let h=ctl.hands[k];let d=h.centre.xy-p;let l=length(d);touching=touching||(h.gesture.w<0.&&l<radius+h.centre.w)||(h.gesture.w>=0.&&l<radius+.21);
   if(h.gesture.w>=0.){
     let u=(l-h.gesture.w)/h.centre.w;
     // A quick tap injects torque close to the strike. The wave itself
     // can reach the rest of the group without spinning every head.
     twist+=h.flow.z*(1.-smoothstep(.21,.70,l));
     impact+=h.flow.w*(1.-smoothstep(0.,1.,abs(u)));
     force-=d/max(.1,l)*h.flow.w*.13*(1.-smoothstep(0.,1.,abs(u)));
   }else if(h.gesture.z>0.&&ensemble.holds[k].z==f32(i)){
     let anchor=rotate2(ensemble.holds[k].xy,roll);
     let stretch=d-anchor;
     twist+=clamp((anchor.x*stretch.y-anchor.y*stretch.x)*68.,-15.,15.);
     force+=limit(vec3f(stretch,0.),.92).xy*ctl.stage.z-10.*v;
     held=1.;
     let site=ensemble.holds[k].xy/radius;
     let local=site-turn(vec3f(0.,0.,.71),vec3f(a.angles.xy,0.)).xy;
     let pull=rotate2(stretch,-roll)/radius;
     let side=smoothstep(-.22,.22,local.x);
     let nearEyes=smoothstep(-.26,.04,local.y);
     let jaw=1.-smoothstep(-.62,-.22,local.y);
     let tension=clamp(length(pull)*1.8,0.,1.);
     let lift=clamp(.78+pull.y*3.25+.71*abs(pull.x),-1.,1.)*(1.-nearEyes*.82-jaw*.72);
     response+=vec4f(lift*vec2f(1.-side,side)*1.32,nearEyes*.94+.12*tension,
       jaw*1.21+max(-pull.y*1.42,0.)+.24*tension);
   }else if(h.gesture.z==0.){
     let w=1.-smoothstep(0.,h.centre.w+radius,l);
     twist+=w*clamp(dot(h.flow.xy,vec2f(-d.y,d.x))*5.,-17.,17.);
     let local=rotate2(d,-roll)/radius;
     let brush=w*min(1.,.19+.36*length(h.flow.xy));
     let side=smoothstep(-.24,.24,local.x);
     let cheek=1.-smoothstep(.14,.56,abs(local.y+.20));
     let stroke=rotate2(h.flow.xy,-roll);
     response+=vec4f(brush*cheek*clamp(.81+stroke.y*.12,-.85,1.)*vec2f(1.-side,side),0.,0.);
     startle=max(startle,brush);
     response.z+=brush*smoothstep(-.25,.16,local.y);
     response.w+=brush*(1.-smoothstep(-.44,.12,local.y));
     force+=w*(h.flow.xy-d/max(l,.05)*h.flow.w*.18);
   }
   if(h.gesture.w<0.){
     let w=1.-smoothstep(.1,2.,l);
     let faceDir=rotate2(d,-roll);
     gaze+=vec2f(faceDir.x,-faceDir.y)*w*1.18;
     focus+=faceDir*w;
     weight+=w;
   }
 }
 v=limit(vec3f(v+force*dt,0.),3.55).xy;
 p+=v*dt;
 let room=max(vec2f(.03),ctl.bounds.xy-radius*vec2f(1.12,1.18));
 let hit=(abs(p)>room)&(p*v>vec2f(0.));
 v=select(v,-v*ctl.bounds.w,hit);p=clamp(p,-room,room);
 // Free roll, variable angular momentum and short tumbling bouts.
 // The angle itself is never clamped or interpolated through a wrap.
 let bout=t*.249+seed;
 let rollDrive=(.5*sin(wind*.93)+.31*cos(1.46*wind+phase)+
   (random01(floor(bout)+seed)-.5)*7.*pow(sin(fract(bout)*3.14159),2.))*ctl.response.y;
 let wallSpin=select(0.,-v.y*sign(p.x),hit.x)+select(0.,v.x*sign(p.y),hit.y);
 let spinChoice=select(0.,select(select(-1.,1.,random01(seed+t*13.7)>.5),0.,random01(seed+t*71.3)>=ctl.behaviour.z),touching);
 let contactChoice=select(spinChoice,state.w,touching&&state.z>0.);
 let omega=select(0.,clamp(state.x+(rollDrive+contactSpin*min(1.,ctl.response.y)+twist*ctl.behaviour.x*abs(contactChoice)-state.x*(1.53+held*.8))*dt+wallSpin*.44*min(1.,ctl.response.y),-3.15,3.15),ctl.response.y>0.||ctl.behaviour.x>0.);
 let targetAngles=clamp(gaze/(1.+weight*.42),vec2f(-.80,-.41),vec2f(.80,.41));
 // Keep the same patch under the fingers during a hold.
 let angles=vec3f(mix(a.angles.xy,targetAngles,1.-exp(-dt*5.*(1.-held))),roll+omega*dt);
 // Eye movements and expressions run independently for each portrait.
 // Blink clock is independent of the flow/noise speed. Offset the
 // timing inside each cycle so pauses and double blinks are irregular.
 let age=ctl.behaviour.y;
 let period=2.67+random01(seed+11.)*2.87;
 let turnIndex=age/period+random01(seed+2.);
 let since=fract(turnIndex)*period-.17-random01(seed+floor(turnIndex)*.38)*.88;
 let first=smoothstep(0.,.084,since)*(1.-smoothstep(.116,.269,since));
 let second=smoothstep(.301,.378,since)*(1.-smoothstep(.408,.55,since));
 let blink=max(first,select(0.,.87*second,random01(floor(turnIndex)+seed)>.857));
 let cycle=age*(.82+.54*random01(seed))+seed;
 let saccade=vec2f(random01(floor(cycle)+seed),random01(floor(cycle)-seed))-.5;
 let looking=mix(saccade*vec2f(.45,.24),clamp(focus*.81,vec2f(-.50,-.29),vec2f(.50,.29)),min(1.,weight*1.6));
 let e=ensemble.eyes[i];
 let alarm=max(startle,min(1.,abs(a.velocity.w)));
 let last=ensemble.reaction[i];
 let flinch=min(.82,impact*.021+select(0.,.29,any(hit)));
 response+=vec4f(0.,0.,flinch,flinch*.72);
 // Some faces smile back at a brush. More guarded faces narrow
 // their eyes. Direct manipulation still follows the grabbed feature.
 let affinity=random01(seed+53.);
 let warmth=smoothstep(.22,.78,affinity);
 let attention=max(startle,.65*held);
 response+=vec4f(vec2f((.53*warmth-.19)*(1.-min(1.,response.z))*attention),0.,0.);
 response.z+=.22*(1.-warmth)*attention;
 response.w+=.21*warmth*attention;
 let desired=clamp(response,vec4f(-1.),vec4f(1.));
 let reaction=mix(last,desired,1.-exp(-dt*select(vec4f(2.75,2.75,7.5,3.6),vec4f(16.,16.,28.,13.5),abs(desired)>abs(last))));
 ensemble.reaction[i]=reaction;
 let mood=ensemble.brows[i];
 let openness=ctl.response.z*clamp(1.-.32*mood.w*ctl.response.w+.14*reaction.w+.18*looking.y+
    .07*alarm-.89*reaction.z-.16*max(reaction.x,reaction.y),0.,1.12)*(1.-blink);
 // A small resting asymmetry. Larger smiles come from cheek motion.
 let expression=.044*sin(.89*age+seed)+.38*a.velocity.w*sin(phase);
 ensemble.eyes[i]=vec4f(mix(e.xy,looking,1.-exp(-dt*19.)),mix(e.z,openness,1.-exp(-dt*55.)),mix(e.w,clamp(expression,-1.,1.),1.-exp(-dt*9.)));
 ensemble.spin[i]=vec4f(omega,alarm,select(0.,1.,touching),contactChoice);
 ensemble.poses[i].centre=vec4f(p,a.home.z,held);
 // A damped response travels with each skull. A pressure front, pinch
 // or wall impact excites it. This impulse decays after release.
 let rate=9.2+1.5*sin(phase);
 let loading=impact*1.9+held*41.+select(0.,23.,any(hit));
 let speed=clamp(a.velocity.z+(loading-rate*rate*a.velocity.w-5.1*a.velocity.z)*dt,-14.,14.);
 let echo=clamp(a.velocity.w+speed*dt,-1.,1.);
 ensemble.poses[i].velocity=vec4f(v,speed,echo);
 ensemble.poses[i].angles=vec4f(angles,phase);
}
@compute @workgroup_size(64) fn predict(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&pos)){return;}
  let x=pos[i].xyz; let r=rest[i].xyz; let h=ctl.tick.z; let dt=ctl.tick.x;
  let id=u32(rowData[i].w);let body=ensemble.poses[id];
  let local=canonical[i].xyz;
  let offset=turn(local,body.angles.xyz);
  let goal=body.centre.xyz+offset;
  let tangent=vec3f(-offset.y,offset.x,0.)*ensemble.spin[id].x;
  let dv=vec3f(body.velocity.xy,0.)+tangent-vel[i].xyz;
  let spring=ctl.material.w;
  var a=ctl.gravity.xyz+(goal-x)*spring+dv*sqrt(spring)*.57;
  // The soft envelope limits flyaway grains under an extreme pull.
  let stretch=length(goal-x);
  // Allow the gripped face to extend, then catch extreme strains.
  // Scale the limit by head size so small faces can never unravel.
  let radius=body.home.w;
  let reach=radius*(.48+.55*body.centre.w);
  a+=(goal-x)*smoothstep(reach,reach+radius*.78,stretch)*180.;
  a+=ctl.motion.y*curl(mix(r,x,.6)*ctl.motion.z,ctl.tick.y);
  let room=max(vec2f(.03),ctl.bounds.xy-vec2f(radius*.16));
  let depth=max(vec2f(0.),abs(x.xy)+ctl.bounds.z-room);
  a-=vec3f(sign(x.xy)*depth*400.,0.);
  for(var k=0u;k<u32(ctl.gravity.w);k++){
    let pointer=ctl.hands[k];
    let d=x.xy-pointer.centre.xy;let l=length(d);
    if(pointer.gesture.w>=0.){
      let u=(l-pointer.gesture.w)/pointer.centre.w;
      let envelope=1.-smoothstep(0.,1.,abs(u));
      a+=pointer.flow.w*envelope*vec3f(clamp(4.*u+.3,-1.,1.)*d/max(.045,l),.5*sin(4.*u));
    }else if(pointer.gesture.z>0.){
      let hold=ensemble.holds[k];
      if(hold.z!=f32(id)){continue;}
      // Attach a rest-space patch, preserving offsets between neighbours
      // instead of contracting every selected particle to a single point.
      let facing=smoothstep(-.23,.29,offset.z/radius);
      let anchor=rotate2(hold.xy,body.angles.z);
      let span=clamp(pointer.centre.w*.83,.47*radius,1.04*radius);
      let w=facing*(1.-smoothstep(.05*radius,span,length(offset.xy-anchor)));
      let delta=pointer.centre.xy-body.centre.xy-anchor;
      let pull=limit(vec3f(delta,.17*min(radius,length(delta))),1.78*radius);
      let kPull=ctl.stage.w*w;
      let error=goal+pull-x;
      a+=kPull*error+dv*(1.18*sqrt(kPull));
    }else{
      let w=1.-smoothstep(0.,pointer.centre.w,l);
      let front=smoothstep(-.32,.45,local.z/body.home.w);
      a+=w*front*vec3f(pointer.flow.w*d/max(l,.05)+6.*pointer.flow.xy,-.87*pointer.flow.w);
    }
  }
  // An impulse can pull the lower face long, puff the cheeks or
  // compress the brow. Apply force in material space before the glue
  // and volume projections so the mesh and embedded grains stay coupled.
  let impulse=body.velocity.w*ctl.response.x;
  if(abs(impulse)>.001){
    let u=local/body.home.w;
    let front=smoothstep(-.08,.56,u.z);
    let jaw=1.-smoothstep(-.64,-.14,u.y);
    let cheek=exp(-9.*(u.y+.3)*(u.y+.3));
    let brow=exp(-22.*(u.y-.065)*(u.y-.065));
    let a0=vec3f(-u.x*13.,-jaw*29.+brow*11.,cheek*10.);
    let a1=vec3f(u.x*cheek*23.,-jaw*10.+brow*8.,cheek*19.);
    let a2=vec3f(-16.*u.x*brow,16.*jaw-12.*brow,17.*brow);
    let face=select(select(a0,a1,id%3u==1u),a2,id%3u==2u);
    a+=turn(face,body.angles.xyz)*(front*impulse);
  }
  a+=(vec3f(body.velocity.xy,0.)+tangent)*ctl.motion.x;
  let v=(vel[i].xyz+a*dt)*exp(-dt*ctl.motion.x);
  dst[i]=vec4f(x+limit(v*dt,.36*h),pos[i].w);
  for(var k=u32(rowData[i].x);k<u32(rowData[i].y);k++){
    let link=glue[k];
    var live=link.w;
    if(ctl.spring.z>0.||ctl.spring.w>0.){
      let strain=distance(x,pos[u32(link.x)].xyz)/link.y-1.;
      if(live>.5&&ctl.spring.z>0.&&strain>ctl.spring.z){live=0.;}
      else if(live<.5&&ctl.spring.w>0.&&abs(strain)<ctl.spring.w){live=1.;}
    }
    glue[k]=vec4f(link.xy,0.,live);
  }
}
fn cell(p:vec3f)->vec3i{return vec3i(floor(p/(PADDED*ctl.tick.z)));}
fn bucket(c:vec3i)->u32{
  let u=bitcast<vec3u>(c);
  return ((u.x*73856093u)^(u.y*19349663u)^(u.z*83492791u))&(u32(ctl.tick.w)-1u);
}
// One linked list per hash bucket. Cell coordinates are compared after
// hashing. Coincident keys cannot cause duplicate contacts or overflow.
@compute @workgroup_size(64) fn clearGrid(@builtin(global_invocation_id) g:vec3u){
  if(g.x<u32(ctl.tick.w)){atomicStore(&grid[g.x],0u);}
}
@compute @workgroup_size(64) fn scatter(@builtin(global_invocation_id) g:vec3u){
  if(g.x>=arrayLength(&src)){return;}
  let prev=atomicExchange(&grid[bucket(cell(src[g.x].xyz))],g.x+1u);
  atomicStore(&grid[u32(ctl.tick.w)+g.x],prev);
}
fn offset(k:i32)->vec3i{return vec3i(k%3,(k/3)%3,k/9)-vec3i(1);}
// Reuse the candidate list for two Jacobi iterations. The support
// includes 2 * .18h, the maximum relative displacement in one projection.
// Abnormally dense particles fall back to a full search, never a truncation.
@compute @workgroup_size(64) fn neighbours(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&src)){return;}
  let p=src[i].xyz;let c=cell(p);let h=ctl.tick.z;var count=0u;
  for(var k=0;k<27;k++){
    let ck=c+offset(k);var it=atomicLoad(&grid[bucket(ck)]);
    while(it!=0u){
      let j=it-1u;it=atomicLoad(&grid[u32(ctl.tick.w)+j]);
      if(j==i||any(cell(src[j].xyz)!=ck)){continue;}
      let d=(p-src[j].xyz)/h;
      // A pair shares its support. The extra .361 covers the largest two
      // relative projection steps, even at the minimum face scale.
      let support=.5*R*(rest[i].w+rest[j].w)+.361;
      if(dot(d,d)<support*support){
        count++;
        if(count<STRIDE){near[STRIDE*i+count]=j;}
      }
    }
  }
  near[STRIDE*i]=count;
}
// Position-based fluids density projection with an individual rest target.
// This avoids an artificial inward pull on the free surface.
@compute @workgroup_size(64) fn density(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&src)){return;}
  let p=src[i].xyz;let c=cell(p);let h=ctl.tick.z*rest[i].w;
  var rho=0.;var sq=0.;var grad=vec3f(0.);
  let size=near[STRIDE*i];let fallback=size>=STRIDE;
  for(var k=0u;k<select(size,arrayLength(&src),fallback);k++){
      var j=k;
      if(!fallback){j=near[STRIDE*i+1u+k];}
      if(j==i||rowData[i].w!=rowData[j].w){continue;}
      let d=(p-src[j].xyz)/h;let w=1.-dot(d,d)/(R*R);
      if(w<=0.){continue;}
      let dr=(-6./(R*R))*w*w*d;rho+=w*w*w;sq+=dot(dr,dr);grad+=dr;
  }
  pressure[i]=clamp((rowData[i].z-rho)/(.5+sq+dot(grad,grad)),-.17,.17);
}
@compute @workgroup_size(64) fn solve(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&src)){return;}
  let h=ctl.tick.z;let dt=ctl.tick.x;
  let p=src[i].xyz;let c=cell(p);let begin=u32(rowData[i].x);let end=u32(rowData[i].y);
  var elastic=vec3f(0.);
  for(var k=begin;k<end;k++){
    let link=glue[k];if(link.w<.5){continue;}
    let j=u32(link.x);let d=p-src[j].xyz;
    let strength=select(ctl.spring.y,ctl.spring.x,src[i].w==src[j].w);
    if(strength<=0.){continue;}
    let l=max(length(d),1e-7*h);
    let alpha=.006*(1.-strength)*(1.-strength)*h*h/(.0196*strength*dt*dt);
    let degree=max(f32(end-begin),rowData[j].y-rowData[j].x);
    // Relax both directed multipliers identically. No atomic float updates.
    let relax=min(1.,2./max(1.,degree));
    let dl=relax*(link.y-l-alpha*link.z)/(2.+alpha);
    glue[k].z=link.z+dl;elastic+=d*(dl/l);
  }
  var contact=vec3f(0.);var volume=vec3f(0.);var count=0.;
  var attraction=vec3f(0.);
  let size=near[STRIDE*i];let fallback=size>=STRIDE;
  for(var k=0u;k<select(size,arrayLength(&src),fallback);k++){
      var j=k;
      if(!fallback){j=near[STRIDE*i+1u+k];}
      if(j==i){continue;}
      let pairH=h*.5*(rest[i].w+rest[j].w);
      let d=(p-src[j].xyz)/pairH;let r2=dot(d,d);
      if(r2>=R*R){continue;}
      let l=sqrt(r2);
      let n=select(d/max(l,1e-6),vec3f(select(-1.,1.,j<i),0.,0.),l<1e-6);
      if(ctl.material.z>0.&&rowData[i].w==rowData[j].w){
        let w=1.-r2/(R*R);
        volume+=(-6./(R*R))*(pressure[i]+pressure[j])*w*w*d;
      }
      // For neighbours inside the same head, the rest spacing changes
      // with skull size and facial proportions. Avoid residual prestress.
      var minimum=.97;
      if(rowData[i].w==rowData[j].w){
        minimum=min(.94,.95*distance(rest[i].xyz,rest[j].xyz)/pairH);
      }
      if(l<minimum){
        let dp=(p-pos[i].xyz)-(src[j].xyz-pos[j].xyz);
        let overlap=(minimum-l)*pairH;
        contact+=.5*(n*overlap-limit(dp-n*dot(n,dp),ctl.material.y*overlap));
        count+=1.;
      }else{
        let w=max(0.,1.-abs(l-1.33)/.39);
        attraction-=n*w*w;
      }
  }
  let pull=attraction*(ctl.material.x*3.*dt*dt/ctl.motion.w);
  let corr=elastic+pull+contact/max(1.,count*.6)+volume*(h*rest[i].w*.38*ctl.material.z);
  dst[i]=vec4f(p+limit(corr,.18*h),src[i].w);
}
@compute @workgroup_size(64) fn finish(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&pos)){return;}
  let q=src[i];let radius=ensemble.poses[u32(rowData[i].w)].home.w;let room=max(vec2f(.03),ctl.bounds.xy-vec2f(radius*.16));
  let xy=select(q.xy,clamp(q.xy,-room,room),room>vec2f(0.));
  let v=limit(q.xyz-pos[i].xyz,.42*ctl.tick.z)/ctl.tick.x;
  let hit=(xy!=q.xy)&(q.xy*v.xy>vec2f(0.));
  vel[i]=vec4f(select(v.xy,-v.xy*ctl.bounds.w,hit),v.z,0.);
  pos[i]=vec4f(xy,q.zw);
}
// The first vector holds the skin's offset from its 16 grain anchors.
// The second is the scan-space position and signed lip or lid weight.
struct Detail { residual:vec4f, scan:vec4f }
@group(0) @binding(19) var<storage,read> detail:array<Detail>;
@compute @workgroup_size(64) fn deform(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&skin)){return;}
  let info=detail[i];let id=u32(info.residual.w);
  let body=ensemble.poses[id];let e=ensemble.eyes[id];let spin=ensemble.spin[id];
  let q=info.scan;let ax=abs(q.x);
  let front=smoothstep(.19,.33,q.z);
  var face=vec3f(0.);
  // Both sides of the lid and the eye insert read one shared aperture.
  // Keep brow poses out of the blink and limit prolonged forced winks.
  // A changing brow must never rescale the elapsed clock. Share this
  // fixed per-person phase across both lids, cheeks, jaw and dentition.
  let phase=ctl.behaviour.y*(.96+.037*f32((id*7u)%16u))+body.angles.w;
  let winkPulse=smoothstep(.76,.985,cos(phase));
  let wink=max(0.,ensemble.accents[id].x*sign(q.x))*ctl.response.w*winkPulse;
  let aperture=clamp(e.z*(1.-wink),0.,1.125);
  if(front>0.&&abs(q.w)<1.){
    let r=ensemble.reaction[id];
    let side=smoothstep(-.079,.079,q.x);
    let mouth=ensemble.mouth[id];let brows=ensemble.brows[id];
    let power=ctl.response.w;
    // Hold a recognisable pose between individual expression peaks.
    let breathing=.76+.28*smoothstep(-.74,.72,cos(phase)+.25*sin(phase*1.79));
    let secondary=ensemble.accents[id];
    let sneer=secondary.y*power*(.68+.32*cos(phase));
    let puff=secondary.z*power*(.8+.2*sin(phase));
    let act=power*(breathing+.19*spin.y);
    let lift=mix(r.x,r.y,side);
    let base=mix(mouth.x,mouth.y,side);
    let touched=clamp(max(abs(lift),max(r.z,r.w)),0.,1.);
    let smile=clamp(base*act*(1.-.91*touched)+
       (.5*e.w+1.14*lift+.32*(r.x+r.y)-.64*r.z-.28*r.w)*power,-1.05,1.15);
    let joy=max(0.,smile);
    let open=clamp(mouth.z*act*(1.-.76*r.z)+
       (.4*spin.y+1.05*r.w-.21*r.z)*power,0.,1.28);
    let funnel=mouth.w*act*(1.-.66*touched);
    let lips=exp(-156.*(q.y+.247)*(q.y+.247)-38.*q.x*q.x);
    let corners=smoothstep(.009,.137,ax);
    let cheek=exp(-108.*(q.y+.12)*(q.y+.12)-91.*(ax-.168)*(ax-.168));
    let sideBrow=brows.z*(2.*side-1.);
    let inner=exp(-363.*(q.y-.092)*(q.y-.092)-174.*(ax-.064)*(ax-.064));
    let outer=exp(-311.*(q.y-.094)*(q.y-.094)-211.*(ax-.173)*(ax-.173));
    let browInner=act*(brows.x+sideBrow*.31)+power*(.54*r.w-.82*r.z+.27*spin.y);
    let browOuter=act*(brows.y+sideBrow*.91)+power*(.36*r.w-.35*r.z);
    let eyes=exp(-163.*(ax-.132)*(ax-.132));
    let upper=exp(-805.*(q.y-.038)*(q.y-.038))*eyes;
    let lower=exp(-910.*(q.y+.026)*(q.y+.026))*eyes;
    let snarl=max(0.,-browInner)*.6;
    // Pull corners diagonally into the cheek and roll the lips outward.
    face.x=sign(q.x)*lips*corners*(.029*joy+.004*min(smile,0.)-.015*funnel);
    face.y=lips*(.033*corners*joy+.014*joy+.014*joy*smoothstep(.031,.131,ax)-.004*funnel)+.031*cheek*joy;
    let depressor=exp(-168.*(ax-.118)*(ax-.118)-86.*(q.y+.266)*(q.y+.266));
    face.y+=.021*depressor*min(smile,0.)-.004*lips*min(smile,0.);
    face.z=cheek*(.024*joy+.007*r.z)-.014*corners*lips*joy+.041*lips*funnel;
    face.y+=.027*inner*browInner+.026*outer*browOuter;
    face.x-=sign(q.x)*inner*.013*snarl;
    face.z+=.011*inner*snarl;
    face.y+=.012*joy*lower+.010*upper*e.y+.012*snarl*cheek;
    face.z+=.006*joy*lower;
    let wing=exp(-507.*(q.y+.147)*(q.y+.147)-315.*(ax-.062)*(ax-.062));
    let upperLip=exp(-1014.*(q.y+.222)*(q.y+.222)-134.*q.x*q.x);
    let pad=exp(-95.*(q.y+.184)*(q.y+.184)-128.*(ax-.198)*(ax-.198));
    let snicker=clamp(.84*sneer+.56*r.z,0.,1.1);
    face.y+=.018*wing*snicker+upperLip*(.012*snicker+.013*secondary.w*act);
    face.x+=sign(q.x)*(.011*wing*snicker+.025*pad*puff-.013*corners*lips*funnel);
    face.z+=.036*pad*puff+.012*wing*snicker;

    let mandible=smoothstep(.245,.313,-q.y)*open;
    face.y-=.266*(q.z-.068)*mandible;
    face.z+=.211*(q.y+.112)*mandible;
    if(q.y>-.15){
      let socket=(1.-smoothstep(.041,.079,abs(ax-.129)))*(1.-smoothstep(.018,.069,abs(q.y-.005)));
      // Eyelid margins slide over the cornea. Cancel cheek and brow
      // translation here to keep the inner and outer corners anchored.
      let lift=.003*smoothstep(.18,.88,r.z)+.002*joy;
      face.y=mix(face.y,lift,socket)+q.w*aperture;
      face.z=face.z*(1.-socket)-q.w*.095*aperture*aperture;
    }else{
      face.y+=q.w*open*(2.68-.50*joy);
    }
    face*=front*body.home.w/.49;
  }
  // Recess each cornea as its lids close to keep catchlights behind the wink.
  if(q.w< -1.5){
    // Leave clearance at both canthi, especially behind the lower lid.
    let corner=smoothstep(.018,.057,abs(ax-.128));
    let rim=1.-smoothstep(-.018,.011,q.y);
    face.z-=(.004+.006*corner+.006*rim+.024*(1.-smoothstep(.08,.61,aperture)))*body.home.w/.49;
  }
  // The lower arch and tongue use exactly the opening of the lip rig,
  // including asymmetric reactions, spin, and live expression blends.
  if(q.w>2.5){
    let r=ensemble.reaction[id];
    let breathe=.76+.28*smoothstep(-.74,.72,cos(phase)+.25*sin(phase*1.79));
    let jaw=clamp((ensemble.mouth[id].z*(breathe+.19*spin.y)*(1.-.76*r.z)
       +.4*spin.y+1.05*r.w-.21*r.z)*ctl.response.w,0.,1.28);
    let hinge=select(1.-smoothstep(-.32,-.20,q.y),select(.30,.49,q.w>4.5),q.w>3.5);
    let grin=max(0.,dot(ensemble.mouth[id].xy+r.xy,vec2f(.5)));
    let lift=select(0.,.004*sin(phase)*smoothstep(.18,.9,jaw),q.w==4.)
       +select(0.,select(.007,.036,q.w>4.5)*min(.94,grin)*smoothstep(.14,.70,jaw)+select(0.,.0045*smoothstep(.19,.56,jaw),q.w>4.5),q.w>=4.);
    face.y+=(-.101*jaw*hinge+lift)*body.home.w/.49;
    face.z-=.033*hinge*jaw*body.home.w/.49;
  }
  var v=turn(info.residual.xyz+face,body.angles.xyz);
  for(var k=0u;k<16u;k++){
    let link=weights[i*16u+k];
    v+=link.y*pos[u32(link.x)].xyz;
  }
  // A thin shell can extrapolate beyond its supporting particles.
  // Project the actual render vertices before rebuilding the normals.
  // Preserve the continuous skin surface; the physical particles resolve wall contacts.
  warped[i]=vec4f(v,skin[i].w);
}
@compute @workgroup_size(64) fn normals(@builtin(global_invocation_id) g:vec3u){
  let i=g.x;if(i>=arrayLength(&warped)){return;}
  let start=heads[i].x;let n=heads[i].y;let p=warped[i].xyz;
  var area=vec3f(0.);var stretch=0.;var before=0.;
  for(var k=0u;k<n;k++){
    let edge=fans[start+k];let a=warped[edge.x].xyz-p;let b=warped[edge.y].xyz-p;
    area+=cross(a,b);stretch+=length(a);before+=distance(skin[edge.x].xyz,skin[i].xyz);
  }
  surface[i].p=warped[i];
  surface[i].n=vec4f(area/max(length(area),1e-14),stretch/max(before,1e-12)-1.);
}
`;

const pipelines=new WeakMap();
function getPipelines(device){
  if(pipelines.has(device))return pipelines.get(device);
  const module=device.createShaderModule({label:'Rheon Grains',code:wgsl}),out={};
  for(const entryPoint of ['drift','predict','clearGrid','scatter','neighbours','density','solve','finish','deform','normals'])
    out[entryPoint]=device.createComputePipeline({label:'Grains '+entryPoint,layout:'auto',compute:{module,entryPoint}});
  pipelines.set(device,out);
  return out;
}
function create(device,mesh,options={}){
  const cfg={...defaults,...options},prepared=mesh.binding?mesh:prepare(mesh,cfg);
  const {rest,meta,links,surfaceRest,binding,heads,fans,count,clusters,clusterCount,spacing,vertexCount}=prepared;
  const buckets=2**Math.ceil(Math.log2(count*2));
  const U=GPUBufferUsage,B=[],params=new Float32Array(36+12*maxHands);
  const init=(id,data,extra=0)=>{
    const size=Math.max(16,typeof data==='number'?data:data.byteLength);
    const usage=U.COPY_DST|extra|(id===0?U.UNIFORM:U.STORAGE);
    if(size>device.limits.maxStorageBufferBindingSize)throw Error('Grains buffer exceeds device limits');
    const buffer=device.createBuffer({label:'Grains buffer '+id,size,usage});
    if(typeof data!=='number')device.queue.writeBuffer(buffer,0,data);
    return B[id]=buffer;
  };
  const pipe=getPipelines(device);
  // Shrinking a head with a fixed grain kernel used to overfill the
  // neighbour lists. Match the CPU density target and the GPU kernel.
  const kernel=rest.slice();
  for(let i=0;i<count;i++)kernel[4*i+3]=Math.min(1,mesh.poses[16*meta[4*i+3]+3]/.49);
  init(0,params.byteLength);init(1,kernel);init(2,meta);
  const particles=init(3,rest,U.VERTEX|U.COPY_SRC);
  init(4,rest.byteLength);const constraints=init(5,links,U.COPY_SRC);
  init(6,rest.byteLength);init(7,rest.byteLength);init(8,4*(buckets+count));init(9,count*4);
  init(10,surfaceRest);init(11,binding);init(12,surfaceRest.byteLength);init(13,heads);init(14,fans);
  const surface=init(15,vertexCount*32,U.VERTEX|U.COPY_SRC);
  init(16,count*80*4);
  const poses=init(17,mesh.poses,U.COPY_SRC);init(18,mesh.local);const rig=init(19,mesh.rig);
  function command(name,slots,n=count,swap=false){
    const pipeline=pipe[name];
    const entries=slots.map(binding=>({binding,resource:{buffer:B[swap&&(binding===6||binding===7)?13-binding:binding]}}));
    const group=device.createBindGroup({label:'Grains '+name,layout:pipeline.getBindGroupLayout(0),entries});
    return pass=>{pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(n/64))};
  }
  const pair=(name,slots)=>[command(name,slots),command(name,slots,count,true)];
  const drift=command('drift',[0,17],1);
  const predict=command('predict',[0,1,2,3,4,5,7,17,18]);
  const clear=command('clearGrid',[0,8],buckets);
  const scatter=pair('scatter',[0,6,8]),neighbours=pair('neighbours',[0,1,6,8,16]),density=pair('density',[0,1,2,6,9,16]);
  const solve=pair('solve',[0,1,2,3,5,6,7,9,16]),finish=pair('finish',[0,3,4,6]);
  const deform=command('deform',[0,3,10,11,12,17,19],vertexCount);
  const normals=command('normals',[10,12,13,14,15],vertexCount);
  let phase=0,age=0,disposed=false;
  function step(encoder,dt,controls={}){
    if(disposed)throw Error('Destroyed Grains instance');
    const value=(key,lo,hi)=>{
      const n=Number(controls[key]??cfg[key]);return clamp(Number.isFinite(n)?n:defaults[key],lo,hi);
    };
    // One frame of controls per submitted command buffer. A tab returning
    // from sleep never requests an unbounded catch-up simulation.
    const elapsed=clamp((Number(dt)||0)*value('timeScale',0,4),0,1/15);
    const steps=Math.max(Math.round(value('substeps',1,12)),Math.ceil(elapsed*120));
    const it=Math.round(value('iterations',1,12)),vol=value('volume',0,1);
    age+=elapsed;phase+=elapsed*value('speed',0,24);
    const gravity=controls.gravity||cfg.gravity,ptr=controls.pointers||cfg.pointers;
    const finite=x=>Number.isFinite(x)?x:0;
    const handCount=Math.min(ptr.length,maxHands);
    params.set([elapsed/steps,phase,spacing,buckets,
      value('glue',0,1),value('bridge',0,1),value('breaking',0,5),value('reform',0,5),
      value('attraction',0,1),value('friction',0,1),vol,value('recovery',0,300),
      value('damping',0,60),value('force',0,100),value('frequency',0,50),it,
      finite(gravity[0]),finite(gravity[1]),finite(gravity[2]),handCount]);
    const bounds=controls.bounds??cfg.bounds??{};
    const pad=Math.max(0,finite(bounds.padding??spacing));
    const inset=extent=>extent>0&&Number.isFinite(extent)?Math.max(.5*extent,extent-pad):0;
    params.set([inset(bounds.x),inset(bounds.y),Math.min(pad,
      bounds.x>0?bounds.x*.5:pad,bounds.y>0?bounds.y*.5:pad),
      clamp(finite(bounds.rebound??.46),0,1)],20);
    for(let i=0;i<handCount;i++){
      const p=ptr[i];
      params.set([finite(p.x),finite(p.y),Number.isFinite(p.z)?p.z:1e12,Math.max(.001,finite(p.radius??.5)),
        finite(p.vx),finite(p.vy),finite(p.vz),finite(p.strength??8),
        finite(p.anchorX),finite(p.anchorY),finite(p.grip),
        Number.isFinite(p.front)?Math.max(0,p.front):-1],24+12*i);
    }
    params.set([mesh.population,controls.drift??.3,controls.follow??65,controls.pinch??190,controls.echo??1,controls.tumble??0,controls.eyes??1,controls.expression??1],24+12*maxHands);
    params.set([controls.touchSpin??0,age,(controls.touchSpinChance??25)*.01,0],32+12*maxHands);
    device.queue.writeBuffer(B[0],0,params);
    const pass=encoder.beginComputePass({label:'Rheon Grains'});
    if(elapsed>1e-5)for(let j=0;j<steps;j++){
      drift(pass);predict(pass);let read=1;
      for(let k=0;k<it;k++){
        if(k%2===0){clear(pass);scatter[read](pass);neighbours[read](pass)}
        if(vol>0)density[read](pass);
        solve[read](pass);read^=1;
      }
      finish[read](pass);
    }
    // A particle-only renderer does not read the point-deformed mesh.
    // Switching back will refresh it in the same command buffer, even on pause.
    if(controls.updateSurface!==false){deform(pass);normals(pass)}
    pass.end();
  }
  function refresh(){
    const encoder=device.createCommandEncoder();step(encoder,0);device.queue.submit([encoder.finish()]);
  }
  function reset(){
    if(disposed)return;
    phase=age=0;device.queue.writeBuffer(poses,0,mesh.poses);
    device.queue.writeBuffer(particles,0,rest);
    device.queue.writeBuffer(B[4],0,new Float32Array(rest.length));
    if(links.length)device.queue.writeBuffer(constraints,0,links);
    refresh();
  }
  function destroy(){if(!disposed)for(const buffer of B)buffer.destroy();disposed=true}
  refresh();
  return {step,reset,destroy,rig,poses,particles,surface,constraints,vertexCount,spacing,count,clusterCount,clusters,linkCount:links.length/8,rest};
}
root.RheonGrains=Object.freeze({version:'0.2.0',defaults,prepare,create});
})(globalThis);
