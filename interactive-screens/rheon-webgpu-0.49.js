/* Rheon WebGPU 0.49 — experimental GPU-resident tetrahedral Jacobi solver.
   Positions, previous positions, body AABBs, elastic constraints, contact corrections
   and indexed surface rendering stay on the device. Canvas mode requires no readback. External renderers can consume one batched stream.
   Critical Mass uses WebGPU for both physics and display. */
// Keep the public vertex, skin and incidence order intact. Partition just
// the packed contact primitives by their rest centroids. Powers of two
// align branches to the leaf runs read by the GPU, including the ragged end.
function clusterPrimitives(meta,offset,count,width,body,base,stream){
 const pos=body.rest,centres=new Float32Array(count*3);
 const order=Uint32Array.from({length:count},(_,i)=>i);
 const data=meta.slice(offset,offset+count*width);
 for(let i=0;i<count;i++)for(let k=0;k<width;k++){
   const v=3*(data[i*width+k]-base);
   for(let j=0;j<3;j++)centres[i*3+j]+=pos[v+j];
 }
 function split(start,end){
   if(end-start<=8)return;
   let axis=0,extent=-1;
   for(let j=0;j<3;j++){
     let lo=Infinity,hi=-Infinity;
     for(let i=start;i<end;i++){
       const c=centres[order[i]*3+j];lo=Math.min(lo,c);hi=Math.max(hi,c);
     }
     if(hi-lo>extent){axis=j;extent=hi-lo;}
   }
   const mid=start+2**(Math.ceil(Math.log2(end-start))-1);
   order.subarray(start,end).sort((a,b)=>centres[a*3+axis]-centres[b*3+axis]);
   split(start,mid);split(mid,end);
 }
 split(0,count);
 for(let i=0;i<count;i++)for(let k=0;k<width;k++){
   const id=data[order[i]*width+k];
   meta[offset+i*width+k]=id;
   if(width===2)meta[stream+3*i+k]=id;
 }
}
// Store the rest differential in the dual basis of the body. Multiplying
// by the current cross covariance recovers the corresponding differential
// after any affine change of pose, including anisotropic compression.
// The four spare words on the first face record avoid a new vertex buffer.
function bindBending(body,adj,base){
 const r=body.rest;
 let xx=0,xy=0,xz=0,yy=0,yz=0,zz=0;
 for(const i of body.surfaceVertices){
   const x=r[i*3],y=r[i*3+1],z=r[i*3+2];
   xx+=x*x;xy+=x*y;xz+=x*z;yy+=y*y;yz+=y*z;zz+=z*z;
 }
 const a=yy*zz-yz*yz,b=xz*yz-xy*zz,c=xy*yz-xz*yy;
 const d=xx*zz-xz*xz,e=xy*xz-xx*yz,f=xx*yy-xy*xy;
 const det=xx*a+xy*b+xz*c;
 if(!(det>1e-12*(xx+yy+zz)**3))return;
 const tmp=new Float32Array(4),words=new Uint32Array(tmp.buffer);
 for(const i of body.surfaceVertices){
   const faces=adj[i];
   if(!faces.length)continue;
   let x=0,y=0,z=0;
   for(const face of faces){
     const k=face[4]-base;
     x+=r[3*k]-r[3*i];y+=r[3*k+1]-r[3*i+1];z+=r[3*k+2]-r[3*i+2];
   }
   const w=1/(det*faces.length);
   tmp[0]=(a*x+b*y+c*z)*w;tmp[1]=(b*x+d*y+e*z)*w;tmp[2]=(c*x+e*y+f*z)*w;
   tmp[3]=1/faces.length;
   for(let j=0;j<4;j++)faces[0][4+j]=words[j];
 }
}
export async function createRheonGPU(canvas, objects, onLost=()=>{}, diagnostics=false) {
 if(!navigator.gpu)throw Error('WebGPU is not available');
 let adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});if(!adapter)adapter=await navigator.gpu.requestAdapter();if(!adapter)throw Error('No WebGPU adapter. Enable browser graphics acceleration and check chrome://gpu.');
 const requested={};for(const key of ['maxBufferSize','maxStorageBufferBindingSize','maxStorageBuffersPerShaderStage']){if(adapter.limits?.[key])requested[key]=adapter.limits[key];}let device;try{device=await adapter.requestDevice({requiredLimits:requested});}catch(first){adapter=await navigator.gpu.requestAdapter();if(!adapter)throw first;device=await adapter.requestDevice();}const adapterLabel=adapter.info?.description||adapter.info?.device||adapter.info?.vendor||'WebGPU adapter';
 let disposed=false,depth=null,msColor=null,width=0,height=0,samples=1,context=null,initializing=true,firstFailure='',scopeOpen=false;
 function reportFailure(reason){if(disposed||firstFailure)return;firstFailure=String(reason||'WebGPU failure');if(!initializing)onLost(firstFailure);}
 device.addEventListener('uncapturederror',e=>{reportFailure(e.error?.message||'WebGPU validation error')});
 device.lost.then(info=>{if(!disposed)reportFailure(info.message||'WebGPU device lost')});
 try {
 device.pushErrorScope('validation');scopeOpen=true;
 const external=canvas===null;
 if(!external){context=canvas.getContext('webgpu');if(!context)throw Error('WebGPU canvas is unavailable');
 context.configure({device,format:navigator.gpu.getPreferredCanvasFormat(),alphaMode:'opaque'});}
 const format=navigator.gpu.getPreferredCanvasFormat();
 const B=objects.length,N=objects.reduce((a,o)=>a+o.shell.n,0);
 const pos=new Float32Array(N*4),bodyStats=new Float32Array(B*36);
 // A body retains its material during inflation. Set a common mass unit
 // for conditioning, leaving density ratios independent of mesh resolution.
 const weights=objects.map(({shell,mass,masses})=>mass??(masses?masses.reduce((a,x)=>a+x,0):shell.restVolume));
 if(weights.some(x=>!Number.isFinite(x)||x<=0))throw Error("Body mass must be positive");
 const sorted=weights.slice().sort((a,b)=>a-b);
 const unit=Math.sqrt(sorted[B>>1]*sorted[(B-1)>>1]);
 // Allocate incidence, skin and material tables once, without growing arrays
 // or duplicating the same subdivision stencil for every instance.
 const skins=new Map();
 const header=N*8+B*21,links=header+6;
 let linkStart=links+N+1,words=linkStart,ic=0,ec=0,vc=0,tc=0;
 for(const {shell:b,skin} of objects){
   linkStart+=2*b.edges.length;
   words+=2*b.surfaceEdges.length+9*b.surface.length+16*b.edges.length+8*b.tets.length;
   ec+=b.surfaceEdges.length;
   if(!external){
     ic+=skin.faces.length;vc+=skin.offsets.length-1;
     if(!skins.has(skin)){skins.set(skin,tc);tc+=skin.indices.length*2;}
   }
 }
 words+=linkStart-links-N-1;
 const edgeOffset=words,skinHead=edgeOffset+1+3*ec,skinTerms=skinHead+3*vc;
 const materialHead=skinTerms+tc,accentHead=materialHead+3*N,end=accentHead+3*B;
 // Index contiguous runs of triangles and edges once. Refit their
 // boxes directly on the device for each new candidate pose.
 const blocks=[],firstBlock=new Uint32Array(2*B);
 for(const edges of [false,true])for(let b=0;b<B;b++){
   const shell=objects[b].shell;
   const count=edges?shell.surfaceEdges.length:shell.surface.length/3;
   firstBlock[b+(edges?B:0)]=blocks.length;
   if(count>=256)for(let i=0;i<count;i+=64){
     for(let k=i;k<i+64;k+=8)blocks.push([b,edges,k,Math.min(8,Math.max(0,count-k))]);
   }
 }
 // Triangle blocks precede edge blocks. Only edge-to-edge contact needs
 // both ranges. The guard tests segments against triangles exclusively.
 const tableEnd=end+1+2*B+2*blocks.length;
 if(4*tableEnd>Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize))
   throw Error('This physical mesh requires '+Math.ceil(tableEnd/262144)+' MiB of GPU storage. Choose a lower cage level or population.');
 const meta=new Uint32Array(tableEnd),indices=new Uint32Array(ic);
 meta.set([edgeOffset,skinHead,skinTerms,materialHead,accentHead],header);
 let link=links+N+1,cursor=linkStart,ei=edgeOffset+1,vi=skinHead,mi=materialHead,ai=accentHead,ii=0,renderBase=0;
 meta[edgeOffset]=ec;
 const f32=new Float32Array(1),u32=new Uint32Array(f32.buffer),bits=f=>{f32[0]=f;return u32[0]};
 for(const [skin,start] of skins){
   let a=skinTerms+start;
   for(let j=0;j<skin.indices.length;j++){meta[a++]=skin.indices[j];meta[a++]=bits(skin.weights[j]);}
 }
 let base=0;
 for(let j=0;j<B;j++){
   const o=objects[j],b=o.shell,n=b.n,head=N*8+j*8,adj=Array.from({length:n},()=>[]);
   const home=o.home||b.center,profile=N*8+B*10+j*4;meta[profile]=bits(home[0]);meta[profile+1]=bits(home[1]);meta[profile+2]=bits(home[2]);meta[profile+3]=bits(b.structure||0);const edgeHead=N*8+B*8+j*2;meta[edgeHead]=cursor;meta[edgeHead+1]=b.surfaceEdges.length;for(const [a,c] of b.surfaceEdges){meta[cursor++]=meta[ei++]=base+a;meta[cursor++]=meta[ei++]=base+c;meta[ei++]=j;}
   const mass=Math.max(.125,Math.min(8,weights[j]/unit));
   meta[N*8+B*20+j]=bits(mass);
   const nodes=new Float64Array(n);
   if(o.masses)nodes.set(o.masses);
   else for(let t=0;t<b.tets.length;t++)nodes[b.tets[t]]+=b.tetRest[t>>2]*.25;
   const floor=nodes.reduce((a,x)=>a+x,0)*.025/n;
   for(let k=0;k<n;k++)nodes[k]=Math.max(nodes[k],floor);
   const total=nodes.reduce((a,x)=>a+x,0);
   meta[head]=base;meta[head+1]=n;
   meta[head+2]=cursor;meta[head+3]=b.surface.length/3;
   const col=o.color||[.6,.3,.85];const accent=o.accent||col;for(const c of accent)meta[ai++]=bits(c);meta[head+4]=bits(col[0]);meta[head+5]=bits(col[1]);meta[head+6]=bits(col[2]);meta[head+7]=o.pattern||0;
   for(let k=0;k<b.surface.length;k+=3){
     const ids=[b.surface[k],b.surface[k+1],b.surface[k+2]];
     for(const id of ids)meta[cursor++]=id+base;
     for(let l=0;l<3;l++){
       const v=ids[l],next=ids[(l+1)%3];
       adj[v].push([2,base+ids[0],base+ids[1],base+ids[2],base+next,0,0,0]);
     }
   }
   // Incidence order is faces, links, then cells. Keep the face count in
   // the surface flag and derive the link count from the existing CSR row.
   const valence=adj.map(row=>row.length);
   if(o.experimental)bindBending(b,adj,base);
   // Bind the deflation plane to the material once. As the body rolls,
   // the same two axes are carried by its fitted rotation on the GPU.
   const raw=o.collapseAxis||[1,0,0];
   const len=Math.hypot(...raw);
   if(!(len>1e-8))throw Error('Missing collapse axis');
   const axis=Array.from(raw,x=>x/len);
   const side=o.collapseNormal||(Math.abs(axis[2])>.88?[axis[2],0,-axis[0]]:[-axis[1],axis[0],0]);
   const dot=axis.reduce((v,x,i)=>v+x*side[i],0);
   const normal=axis.map((x,i)=>side[i]-x*dot);
   const mag=Math.hypot(...normal);
   if(!(mag>1e-8))throw Error('Collapse normal must be independent of collapse axis');
   for(let k=0;k<3;k++){
     meta[N*8+B*14+j*3+k]=bits(axis[k]);
     meta[N*8+B*17+j*3+k]=bits(normal[k]/mag);
   }
   for(const e of b.edges){
     const depth=normal.reduce((sum,x,k)=>sum+x*(b.rest[3*e.a+k]-b.rest[3*e.b+k]),0)/(mag*Math.max(e.rest,1e-9));
     const axial=axis.reduce((sum,x,k)=>sum+x*(b.rest[3*e.a+k]-b.rest[3*e.b+k]),0)/Math.max(e.rest,1e-9);
     const projection=bits(Math.min(1,axial*axial));
     adj[e.a].push([0,base+e.a,base+e.b,projection,bits(Math.min(1,depth*depth)),bits(e.rest),0,e.brace?1:e.radial?2:0]);
     adj[e.b].push([0,base+e.a,base+e.b,projection,bits(Math.min(1,depth*depth)),bits(e.rest),1,e.brace?1:e.radial?2:0]);
   }
   for(let t=0;t<b.tets.length;t+=4){
     const ids=Array.from(b.tets.subarray(t,t+4));
     ids.forEach((v,k)=>adj[v].push([1,...ids.map(x=>x+base),bits(b.tetRest[t/4]),k,bits(o.experimental?
       Math.max(.5,Math.min(2,Math.cbrt(b.tetRest[t/4]*b.tetRest.length/b.restVolume))):1)]));
   }
   for(let k=0;k<n;k++){
     const i=base+k,h=i*8,scale=Math.max(.0001,b.meanRestRadius);
     pos.set([b.pos[k*3],b.pos[k*3+1],b.pos[k*3+2],b.invMass[k]>0?total/(mass*nodes[k]):0],i*4);
     meta[h]=j;meta[h+1]=cursor;meta[h+2]=adj[k].length;meta[h+3]=valence[k];
     meta[h+4]=bits(b.rest[k*3]/scale);meta[h+5]=bits(b.rest[k*3+1]/scale);meta[h+6]=bits(b.rest[k*3+2]/scale);meta[h+7]=bits(scale);for(let a=0;a<3;a++)meta[mi++]=bits(o.materialRest?.[k*3+a]??b.rest[k*3+a]/scale);
     meta[links+i]=link;for(const c of adj[k]){if(c[0]===0)meta[link++]=c[1]===i?c[2]:c[1];meta.set(c,cursor);cursor+=8;}
   }
   if(!external){
     const skin=o.skin,start=skins.get(skin);
     for(let v=0;v<skin.offsets.length-1;v++){
       meta[vi++]=j;meta[vi++]=start+skin.offsets[v]*2;meta[vi++]=skin.offsets[v+1]-skin.offsets[v];
     }
     for(const idx of skin.faces)indices[ii++]=renderBase+idx;
     renderBase+=skin.offsets.length-1;
   }
   bodyStats.set([b.center[0],b.center[1],b.center[2],b.scale,...b.min,0,...b.max,1,1,0,0,0,0,1,0,b.scale,0,0,1,1,0,0,0,0,0,0,0,b.restVolume],j*36);
   base+=n;
 }
 let streamEdge=edgeOffset+1;
 for(let b=0;b<B;b++){
   const head=N*8+b*8,edges=N*8+B*8+b*2;
   const shell=objects[b].shell;
   if(meta[head+3]>=256)clusterPrimitives(meta,meta[head+2],meta[head+3],3,shell,meta[head]);
   if(meta[edges+1]>=256)clusterPrimitives(meta,meta[edges],meta[edges+1],2,shell,meta[head],streamEdge);
   streamEdge+=3*meta[edges+1];
 }
 meta[links+N]=link;
 meta[header+5]=end;meta[end]=blocks.length;meta.set(firstBlock,end+1);
 for(let j=0;j<blocks.length;j++){
   const [b,edges,i,count]=blocks[j],width=edges?2:3;
   const off=edges?N*8+B*8+2*b:N*8+b*8+2;
   meta[end+1+2*B+2*j]=meta[off]+i*width;
   meta[end+2+2*B+2*j]=count*width;
 }
 if(link!==linkStart||cursor!==words||ei!==skinHead||vi!==skinTerms||mi!==accentHead||ai!==end||ii!==ic)throw Error('Invalid Rheon table layout');
 const U=GPUBufferUsage,ST=GPUShaderStage;
 const make=(data,usage)=>{if(device.limits?.maxBufferSize&&data.byteLength>device.limits.maxBufferSize)throw Error('GPU buffer exceeds device limit');if((usage&U.STORAGE)&&device.limits?.maxStorageBufferBindingSize&&data.byteLength>device.limits.maxStorageBufferBindingSize)throw Error('GPU storage buffer exceeds device limit; reduce mesh quality');const buffer=device.createBuffer({size:Math.max(16,Math.ceil(data.byteLength/4)*4),usage:usage|U.COPY_DST,mappedAtCreation:true});new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));buffer.unmap();return buffer};
 const unity=make(new Float32Array([1]),U.COPY_SRC);
 const positionUsage=U.STORAGE|((diagnostics||external)?U.COPY_SRC:0);const positions=[make(pos,positionUsage),make(pos,positionUsage)],previous=make(pos,positionUsage);
 const stream=external?device.createBuffer({size:N*32,usage:U.COPY_DST|U.MAP_READ}):null;
 const loads=external?new Float32Array(4*N):null;
 const state=external?new Float32Array(6*N):null;
 const staticData=make(meta,U.STORAGE),stats=make(bodyStats,positionUsage),index=make(indices,U.INDEX);
 // Checkpoint vertices, pre-step body transforms, then either surface strain or external accelerations.
 const normals=device.createBuffer({size:(3*N+12*B+2*blocks.length+blocks.length/4+(external?0:7*N+16*B))*16,usage:U.STORAGE|U.COPY_DST});const corrections=device.createBuffer({size:N*20+B*(B+5)*4+12*B*B,usage:U.STORAGE|U.COPY_DST}),uniform=device.createBuffer({size:54*16,usage:U.UNIFORM|U.COPY_DST});
 const common=`
 struct Params { v: array<vec4<f32>,54> };
 struct Body { center:vec4<f32>, low:vec4<f32>, high:vec4<f32>, rot0:vec4<f32>, rot1:vec4<f32>, rot2:vec4<f32>, escape:vec4<f32>, pressure:vec4<f32>, impact:vec4<f32> };
 @group(0) @binding(0) var<uniform> u:Params;
 @group(0) @binding(1) var<storage,read> src:array<vec4<f32>>;
 @group(0) @binding(2) var<storage,read_write> dst:array<vec4<f32>>;
 @group(0) @binding(3) var<storage,read_write> prev:array<vec4<f32>>;
 @group(0) @binding(4) var<storage,read> m:array<u32>;
 @group(0) @binding(5) var<storage,read_write> stats:array<Body>;
 @group(0) @binding(6) var<storage,read_write> corr:array<atomic<i32>>;
 @group(0) @binding(7) var<storage,read_write> normals:array<vec4<f32>>;
 fn nverts()->u32 {return u32(u.v[0].x);}
 fn nbodies()->u32 {return u32(u.v[0].y);}
 fn dt()->f32 {return u.v[0].z;}
 fn room()->vec3<f32>{return u.v[1].xyz;}
 fn bh(b:u32)->u32{return nverts()*8u+b*8u;}
 fn bodyMass(b:u32)->f32{return bitcast<f32>(m[8u*nverts()+20u*nbodies()+b]);}
 fn profile(b:u32)->vec4<f32>{let h=nverts()*8u+nbodies()*10u+b*4u;return vec4<f32>(bitcast<f32>(m[h]),bitcast<f32>(m[h+1u]),bitcast<f32>(m[h+2u]),bitcast<f32>(m[h+3u]));}
 fn cap(v:vec3<f32>,lim:f32)->vec3<f32>{return v*min(1.,lim/max(length(v),1e-8));}
 fn gesture(p:vec3<f32>)->vec3<f32>{
   var q=0.;var f=vec2<f32>(0.);
   for(var i=0u;i<u32(u.v[3].w);i++){
     let g=u.v[5u+i];let start=u.v[28u+i].xy;let sweep=g.xy-start;
     let t=clamp(dot(p.xy-start,sweep)/max(dot(sweep,sweep),1e-8),0.,1.);
     let d=p.xy-start-t*sweep;let w=exp(-dot(d,d)/max(g.z*g.z,1e-6))*g.w;
     q=max(q,w);
     let velocity=cap(vec3<f32>(sweep/max(.004,max(dt(),u.v[46].w)*g.z*6.),0.),1.).xy;
     // A stationary inflation gesture must not keep kicking the piece away.
     let sweepGain=length(velocity);
     let still=select(1.,.19+.81*sweepGain,u.v[48].x>.5);
     let radialGain=select(.09+.74*sweepGain,still,u.v[3].z>1.5);
     f+=(d/max(length(d),.012)*radialGain+velocity)*w;
   }return vec3<f32>(cap(vec3<f32>(f,0.),1.5).xy,q);
 }
 // Continuous blend between local tet stiffness and whole-piece pressure.
 fn driven()->bool{return u.v[47].w>.5;}
 fn compliance()->f32{return u.v[49].x;}
 // Only the very soft end of the slider has this extra range of
 // movement. Pudding (3.95) and all firmer presets keep their response.
 fn deepGel()->f32{return smoothstep(.55,1.,u.v[52].z);}
 fn floppy()->f32{return smoothstep(0.,1.,u.v[4].y);}
 fn memoryWeight(b:u32)->f32{
   let k=1.-u.v[4].y;
   return (.46+.54*profile(b).w)*(.022+.978*k*k)*(1.-.96*compliance());
 }
 fn restVector(i:u32)->vec3<f32>{let h=i*8u;return vec3<f32>(bitcast<f32>(m[h+4u]),bitcast<f32>(m[h+5u]),bitcast<f32>(m[h+6u]))*bitcast<f32>(m[h+7u]);}
 // The collapsed rest shape has the same volume as a uniformly scaled
 // cage, but retains length. Use the same metric for edge and strain limits.
 fn fibre(b:u32)->vec3<f32>{
   let h=nverts()*8u+nbodies()*14u+b*3u;
   return vec3<f32>(bitcast<f32>(m[h]),bitcast<f32>(m[h+1u]),bitcast<f32>(m[h+2u]));
 }
 // Store the smooth pressure rate, free travel, and filtered contact
 // resistance outside the per-pass transform scratch space.
 fn history(b:u32)->u32{return 2u*nverts()+nbodies()+b;}
 fn lengthFactor(b:u32,sc:f32)->f32{
   if(u.v[48].x<.5||sc>=.72){return 1.;}
   let retained=select(.63,1.01,profile(b).w>.9);
   // Ease the last stretch out with a matched slope at both ends.
   let gap=max(0.,.72-sc);
   let u0=min(1.,gap/.14);
   // A long vented tube used to retain its whole length while its
   // thickness vanished. Limit the stretch continuously, before applying
   // the reciprocal stretch, so the chamber volume is still exact.
   let stretch=retained*gap*u0*(2.-u0)/max(.20,sc);
   let limit=select(1.16,.76,profile(b).w>.9);
   let t=stretch/limit;
   return 1.+stretch*inverseSqrt(1.+t*t);
 }
 // A vented membrane retains a wide face and loses depth. The principal
 // stretches multiply to one so pressure still means the same volume.
 fn ventNormal(b:u32)->vec3<f32>{
   let h=nverts()*8u+nbodies()*17u+b*3u;
   return vec3<f32>(bitcast<f32>(m[h]),bitcast<f32>(m[h+1u]),bitcast<f32>(m[h+2u]));
 }
 fn narrow(v:vec3<f32>,axis:vec3<f32>,face:vec3<f32>,ratio:f32)->vec3<f32>{
   return v+axis*(dot(v,axis)*(ratio-1.))+face*(dot(v,face)*(1./ratio-1.));
 }
 fn materialRest(i:u32,b:u32,sc:f32)->vec3<f32>{
   let r=restVector(i);
   if(sc>=.72||u.v[48].x<.5){return r;}
   let a=fibre(b);let n=ventNormal(b);
   return narrow(r,a,n,lengthFactor(b,sc));
 }
 fn edgeMetric(a:u32,b:u32,sc:f32)->f32{
   let rest=bitcast<f32>(m[a+5u]);
   if(sc>=.72||u.v[48].x<.5){return rest;}
   let k=lengthFactor(b,sc);
   let axial=bitcast<f32>(m[a+3u]);let face=bitcast<f32>(m[a+4u]);
   return rest*sqrt(max(.02,1.+axial*(k*k-1.)+face*(1./(k*k)-1.)));
 }
 fn rotateAxis(v:vec3<f32>,axis:vec3<f32>,co:f32,si:f32)->vec3<f32>{return v*co+cross(axis,v)*si+axis*dot(axis,v)*(1.-co);}
 fn cellStart(i:u32)->u32{
   let links=nverts()*8u+nbodies()*21u+6u+i;
   return m[8u*i+3u]+(m[links+1u]-m[links]);
 }
 fn volumeGradient(i:u32,c:vec3<f32>)->vec3<f32>{
   let h=i*8u;var grad=vec3<f32>(0.);
   for(var j=0u;j<m[h+3u];j++){let a=m[h+1u]+j*8u;let v0=m[a+1u];let v1=m[a+2u];let v2=m[a+3u];let x=src[v0].xyz-c;let y=src[v1].xyz-c;let z=src[v2].xyz-c;if(i==v0){grad+=cross(y,z)/6.;}else if(i==v1){grad+=cross(z,x)/6.;}else{grad+=cross(x,y)/6.;}}
   return grad;
 }
 // Separate centre transport from local strain, especially while
 // pressure changes. Angular drag should never brake a translating body.
 // Previous incident displacement, separate from pose and contact scratch.
 fn incident(i:u32)->u32{return arrayLength(&normals)-6u*nbodies()-nverts()+i;}
 fn motionSlot(b:u32)->u32{return arrayLength(&normals)-2u*nbodies()+2u*b;}
 // One persistent vector per cage, before the five transport and motion slots.
 fn valve(b:u32)->u32{return arrayLength(&normals)-6u*nbodies()+b;}
 fn transport(b:u32)->u32{return arrayLength(&normals)-5u*nbodies()+3u*b;}
 fn wallIndex(b:u32,d:u32)->u32{return nverts()*4u+(2u+d)*nbodies()+b;}
 // Limit surface travel to the display. Record contact direction only.
 // One high-speed vertex must never launch a stationary centre.
 fn projectRoom(b:u32,q:vec3<f32>,v:vec3<f32>)->vec3<f32>{
   for(var d=0u;d<2u;d++){
     if(abs(q[d])<room()[d]||q[d]*v[d]<=0.){continue;}
     atomicOr(&corr[wallIndex(b,d)],select(1,2,q[d]>0.));
   }
   return clamp(q,-room(),room());
 }
 const bendGain=.29;
 const bendDrag=.18;
 fn driveBody(b:u32){
   let h=bh(b);let first=m[h];let count=m[h+1u];
   var mean=vec3<f32>(0.);var c=vec3<f32>(0.);var lo=vec3<f32>(1e6);var hi=vec3<f32>(-1e6);var n=0.;
   for(var i=0u;i<count;i++){let v=first+i;if(m[v*8u+3u]==0u){continue;}let p=src[v].xyz;c+=p;mean+=p-prev[v].xyz;lo=min(lo,p);hi=max(hi,p);n+=1.;}
   c/=max(n,1.);var scale=stats[b].center.w;var charge=stats[b].low.w;var ratio=1.;
   {
     let adr=motionSlot(b);
     let velocity=mean*(u.v[47].z/(dt()*max(1.,n)));
     normals[adr]=vec4<f32>(velocity,0.);
     if(u.v[48].x>.5){
       // Least-squares angular step of this cage. Remove translation
       // before fitting so damping cannot brake its flight.
       var diag=vec3<f32>(0.);var off=vec3<f32>(0.);var spin=vec3<f32>(0.);
       for(var j=0u;j<count;j++){
         let i=first+j;if(m[i*8u+3u]==0u){continue;}
         let r=src[i].xyz-c;
         diag+=vec3<f32>(dot(r,r))-r*r;off-=r.xyz*r.yzx;
         spin+=cross(r,(src[i].xyz-prev[i].xyz)*u.v[47].z-velocity*dt());
       }
       // Regularise the long axis of a collapsed or slender shape.
       diag+=vec3<f32>(max(1e-10,.004*(diag.x+diag.y+diag.z)));
       let x=vec3<f32>(diag.x,off.x,off.z);
       let y=vec3<f32>(off.x,diag.y,off.y);
       let z=vec3<f32>(off.z,off.y,diag.z);
       let inv=mat3x3<f32>(cross(y,z),cross(z,x),cross(x,y));
       normals[transport(b)]=vec4<f32>(cap(inv*spin/max(1e-24,dot(x,inv[0])),6.*dt()),0.);
     }
   }
   if(!driven()){
     let isField=u.v[48].x>.5;
     let q=stats[b].rot0.w;
     // A held contact stays on a plateau. Decay only starts outside its release radius.
     let fade=u.v[25].z*(.96+.58*u.v[47].y);
     charge=select(select(charge*exp(-dt()*fade),1.,q>.5),q,isField);
     let idleScale=.32+u.v[2].y*.185;
     let full=clamp((1.16+.18*u.v[2].z)*u.v[2].x,1.15,2.55);
     // Keep two 60 Hz camera misses, then close the inlet continuously.
     // The size of the body must not become its own moving pressure target.
     let memory=normals[valve(b)];
     let linger=select(max(0.,memory.y-dt()),.085,q>.5);
     let inlet=smoothstep(0.,.050,linger);
     let ceiling=max(scale,full*stats[b].escape.x);
     let goal=select(select(idleScale,ceiling,linger>0.),q,isField);
     let oldScale=scale;stats[b].rot1.w=oldScale;
     // Throttle growth in a jam. Unloading still works at full speed.
     let restVol=stats[b].pressure.w*scale*scale*scale;
     let fill=stats[b].pressure.z/max(restVol,1e-12);
     let h0=normals[history(b)];
     // Integrate a bounded velocity in log radius. A contact may reduce
     // the available volume, but one short step cannot switch the pump off.
     let load=select(1.-smoothstep(.55,.95,fill),0.,stats[b].pressure.y==0.);
     let drag=mix(h0.y,max(load,1.-stats[b].rot2.w),1.-exp(-11.*dt()));
     let resistance=1.-.66*drag;
     let err=log(max(.08,goal)/max(.08,oldScale));
     let span=(hi-lo)/(2.*room());
     let constrained=smoothstep(.70,1.,max(span.x,max(span.y,span.z)));
     // Evolve flow in log radius. Integrate the exponential velocity
     // response over the whole sample, even on uneven display intervals.
     let free=mix(memory.z,stats[b].escape.y,1.-exp(-dt()*12.));
     let ease=(1.-.45*constrained)*(1.-.86*constrained*drag);
     // Open quickly on an unopposed sweep without defeating the
     // pressure budget or speeding up automatic breathing.
     let onset=(1.-drag)*(1.-constrained)*(1.-smoothstep(0.,1.6,normals[transport(b)+2u].w));
     let boost=onset*(1.-smoothstep(1.,1.8,u.v[3].x));
     let flow=mix(1.70,2.80,free)*u.v[3].x*resistance*ease*(1.+.34*boost);
     var limit=select(2.4*u.v[25].z,flow,err>0.);
     var gain=select(1.94*u.v[25].z,5.6,err>0.);
     var response=19.+9.*boost*smoothstep(.01,.25,err);
     if(isField){
       limit=select(6.65,7.65*resistance,err>0.);
       gain=16.;
       response=43.;
     }
     // Separate inlet and exhaust conductance. Scale the relaxation
     // time with the valve so slow settings do not add oscillation.
     let conductance=.48+1.04*select(u.v[52].y,u.v[52].x,err>0.);
     response*=conductance;
     // The available wall stroke is shared by all loaded faces.
     // Ease the inlet at high flow in clusters. Keep the low-flow
     // slope, target pressure and exhaust unchanged.
     let crowd=smoothstep(.9,2.8,normals[transport(b)+2u].w);
     let stroke=limit*(1.-select(0.,.32*crowd,err>0.&&u.v[48].x>1.5));
     let command=conductance*stroke*tanh(gain*err/max(.001,stroke));
     let vent=.15+.85*smoothstep(.05,.24,1.-charge);
     let desired=select(command*select(vent,inlet,linger>0.),command,isField);
     let turn=1.-exp(-response*dt());
     // Do not erase stored inlet momentum on an input reversal. Only
     // Chain Reaction vents through this transition. Retain autonomous
     // timing for the independent Pressure Field animation.
     let initial=select(h0.x,0.,isField&&h0.x*err<=0.);
     let rate=mix(initial,desired,turn);
     let integral=desired*dt()+(initial-desired)*turn/response;
     let capStep=select(.057,.115,isField);
     let toward=sign(err)*min(abs(err),min(capStep,abs(integral)));
     let coast=clamp(integral,log(min(1.,idleScale/oldScale)),log(ceiling/oldScale));
     let growth=select(toward,coast,!isField&&integral*err<=0.);
     scale=oldScale*exp(growth);
     let saturated=abs(growth-integral)>1e-6;
     let saved=select(rate,growth/dt(),!isField&&saturated);
     normals[history(b)]=vec4<f32>(saved,drag,h0.zw);
     // Radial inertia responds to a change in pump speed. Sustained
     // flow and resting bodies receive no extra impulse.
     let lag=clamp(initial-saved,-.9,.9)*dt();
     normals[valve(b)]=vec4<f32>(memory.x,linger,free,lag);
     ratio=scale/max(.08,oldScale);
   }
   stats[b].center=vec4<f32>(c,scale);stats[b].low=vec4<f32>(lo,charge);stats[b].high=vec4<f32>(hi,ratio);
 }
 // One workgroup per cage. The lanes share two reductions, first for
 // bounds and then for the co-rotated frame and pressure. All lanes
 // participate in the barriers, even on a partial last vertex batch.
 fn sphereSlot(b:u32)->u32{return boxSlot(0u)-3u*nbodies()-1u-b;}
 struct ExtentSum { center:vec4<f32>, low:vec3<f32>, radius2:f32, high:vec3<f32> }
 struct FitSum { x:vec3<f32>, y:vec3<f32>, z:vec3<f32>,
   dx:vec3<f32>, dy:vec3<f32>, dz:vec3<f32>, volume:vec2<f32> }
 var<workgroup> boundsSum:array<ExtentSum,64>;
 var<workgroup> poseSum:array<FitSum,64>;
 fn measureBody(b:u32,lane:u32,fit:bool){
   let h=bh(b);let first=m[h];let count=m[h+1u];
   let origin=stats[b].center.xyz;var radius2=0.;
   var sum=vec4<f32>(0.);var lo=vec3<f32>(1e6);var hi=vec3<f32>(-1e6);
   for(var i=lane;i<count;i+=64u){
     let v=first+i;if(m[v*8u+3u]==0u){continue;}
     let p=src[v].xyz;let rel=p-origin;
     radius2=max(radius2,dot(rel,rel));sum+=vec4<f32>(p,1.);lo=min(lo,p);hi=max(hi,p);
   }
   boundsSum[lane]=ExtentSum(sum,lo,radius2,hi);
   workgroupBarrier();
   for(var stride=32u;stride>0u;stride/=2u){
     if(lane<stride){
       let t=boundsSum[lane+stride];
       boundsSum[lane].center+=t.center;
       boundsSum[lane].radius2=max(boundsSum[lane].radius2,t.radius2);
       boundsSum[lane].low=min(boundsSum[lane].low,t.low);
       boundsSum[lane].high=max(boundsSum[lane].high,t.high);
     }
     workgroupBarrier();
   }
   let total=boundsSum[0].center;
   let c=total.xyz/max(total.w,1.);lo=boundsSum[0].low;hi=boundsSum[0].high;
   if(fit){
     let scale=stats[b].center.w;
     var vol=0.;var den=0.;
     var a0=vec3<f32>(0.);var a1=vec3<f32>(0.);var a2=vec3<f32>(0.);
     var da0=vec3<f32>(0.);var da1=vec3<f32>(0.);var da2=vec3<f32>(0.);
     for(var i=lane;i<count;i+=64u){
       let v=first+i;if(m[v*8u+3u]==0u){continue;}
       let d=src[v].xyz-c;let r=materialRest(v,b,scale);
       a0+=d*r.x;a1+=d*r.y;a2+=d*r.z;
       let delta=src[v].xyz-prev[v].xyz;
       da0+=delta*r.x;da1+=delta*r.y;da2+=delta*r.z;

       if(floppy()>.001){
         let grad=volumeGradient(v,c);vol+=dot(d,grad)/3.;
         let blocked=min(0.,dot(grad,supportedAxis(contactLoad(v))));
         den+=src[v].w*(dot(grad,grad)-.72*u.v[51].z*blocked*blocked);
       }
     }
     poseSum[lane]=FitSum(a0,a1,a2,da0,da1,da2,vec2<f32>(vol,den));
     workgroupBarrier();
     for(var stride=32u;stride>0u;stride/=2u){
       if(lane<stride){
         let t=poseSum[lane+stride];
         poseSum[lane].x+=t.x;poseSum[lane].y+=t.y;poseSum[lane].z+=t.z;
         poseSum[lane].dx+=t.dx;poseSum[lane].dy+=t.dy;poseSum[lane].dz+=t.dz;
         poseSum[lane].volume+=t.volume;
       }
       workgroupBarrier();
     }
     if(lane!=0u){return;}
     let allTerms=poseSum[0];
     a0=allTerms.x;a1=allTerms.y;a2=allTerms.z;
     da0=allTerms.dx;da1=allTerms.dy;da2=allTerms.dz;
     vol=allTerms.volume.x;den=allTerms.volume.y;
     // Reuse the reduction already needed by the rotating rest frame.
     let basis=boxSlot(0u)-3u*(b+1u);
     // Remove affine velocity too. A spinning or uniformly inflating
     // cage has no relative bending rate, even at irregular vertices.
     normals[basis]=vec4<f32>(bendGain*a0+bendDrag*da0,0.);
     normals[basis+1u]=vec4<f32>(bendGain*a1+bendDrag*da1,0.);
     normals[basis+2u]=vec4<f32>(bendGain*a2+bendDrag*da2,0.);
     var r0=stats[b].rot0.xyz;var r1=stats[b].rot1.xyz;var r2=stats[b].rot2.xyz;
     for(var j=0u;j<5u;j++){let omega=(cross(r0,a0)+cross(r1,a1)+cross(r2,a2))/(abs(dot(r0,a0)+dot(r1,a1)+dot(r2,a2))+1e-10);let l=length(omega);if(l<1e-5){break;}let axis=omega/l;let angle=min(l,.65);let co=cos(angle);let si=sin(angle);r0=rotateAxis(r0,axis,co,si);r1=rotateAxis(r1,axis,co,si);r2=rotateAxis(r2,axis,co,si);}
     stats[b].rot0=vec4<f32>(r0,0.);stats[b].rot1=vec4<f32>(r1,stats[b].rot1.w);stats[b].rot2=vec4<f32>(r2,stats[b].rot2.w);

     if(floppy()>.001){
       let desired=stats[b].pressure.w*scale*scale*scale;
       let deficit=max(0.,(desired-vol)/max(1e-12,desired));
       let boost=1.+u.v[51].z*.17*smoothstep(.025,.28,deficit);
       let lambda=(desired-vol)/max(den,1e-20)*sqrt(floppy())*(.16+.54*u.v[4].z)*boost*(1.-.28*u.v[52].z);
       stats[b].pressure=vec4<f32>(lambda,max(.00012,length(hi-lo)*.016),vol,stats[b].pressure.w);
     }
   }
   if(lane==0u){
     normals[sphereSlot(b)]=vec4<f32>(origin,sqrt(boundsSum[0].radius2)+1e-6);
     stats[b].center.x=c.x;stats[b].center.y=c.y;stats[b].center.z=c.z;
     stats[b].low=vec4<f32>(lo,stats[b].low.w);stats[b].high=vec4<f32>(hi,1.);
   }
 }
 // Pressure Field uses a separate clock and seed. No gesture, contact or
 // position enters the pressure envelope. Each cycle draws a new duration
 // fraction, amplitude and release time from the body and cycle number.
 fn random01(v:u32)->f32{
   var h=v*747796405u+2891336453u;
   h=((h>>((h>>28u)+4u))^h)*277803737u;
   return f32((h>>22u)^h)/4294967296.;
 }
 fn autonomousScale(a:u32)->f32{
   let seed=a*7853u+u32(u.v[48].w);
   // Independently stagger each deflation, quiet interval and fast refill.
   let period=max(3.2,(7.7+4.7*random01(seed))/max(.12,u.v[49].y));
   let clock=u.v[48].y/period+random01(seed+1u);
   let k=seed+u32(floor(clock))*17u;
   let t=fract(clock)*period;
   let start=.16+max(0.,period-3.2)*random01(k+2u);
   let empty=start+.25+.49*random01(k+3u);
   let refill=empty+.56+.69*random01(k+4u);
   let full=refill+.22+.22*random01(k+5u);
   let depth=select(0.,u.v[48].z,u.v[49].y>.001);
   // One monotone stroke per event. Vary the position of peak flow,
   // without stopping mid-stroke or adding time-driven shape noise.
   let drain=clamp((t-start)/(empty-start),0.,1.);
   let fill=clamp((t-refill)/(full-refill),0.,1.);
   let loss=smoothstep(0.,1.,drain+(random01(k+7u)-.5)*1.28*drain*(1.-drain));
   let rise=smoothstep(0.,1.,fill+(random01(k+9u)-.5)*1.18*fill*(1.-fill));
   let vent=loss*(1.-rise);
   let crest=rise*(1.-smoothstep(full,full+.34,t));
   let phase=fract(clock);
   let arc=sin(3.14159265*(phase+(random01(k+8u)-.5)*1.42*phase*(1.-phase)));
   let swell=(.15+.35*random01(k+6u))*arc*arc*u.v[2].z;
   let rest=.72+swell+.037*crest*depth;
   return clamp(mix(rest,.24,vent*depth),.24,1.62);
 }
 @compute @workgroup_size(64) fn rawCharge(@builtin(global_invocation_id) id:vec3<u32>){
   let a=id.x;if(a>=nbodies()){return;}
   let isField=u.v[48].x>.5;
   let brush=isField&&u.v[28].z>.5;
   var hit=0.;
   if(u.v[3].z<1.5||brush){
     let h=bh(a);let c=stats[a].center.xy;
     for(var j=0u;j<u32(u.v[3].w);j++){
       let g=u.v[5u+j];if(g.w<=0.){continue;}
       let start=u.v[28u+j].xy;let sweep=g.xy-start;
       let inv=1./max(dot(sweep,sweep),1e-9);
       let radius=g.z*select(.84,1.,stats[a].low.w>.86);
       let delta=c-start-sweep*clamp(dot(c-start,sweep)*inv,0.,1.);
       if(length(delta)<=radius){hit=1.;break;}
       // Allow a fingertip to stay on a long arm after the centre moves away.
       if(length(delta)>radius+length(stats[a].high.xy-stats[a].low.xy)){continue;}
       for(var k=0u;k<m[h+1u];k++){
         let v=m[h]+k;if(m[v*8u+3u]==0u){continue;}
         let d=src[v].xy-start;
         if(length(d-sweep*clamp(dot(d,sweep)*inv,0.,1.))<radius*.52){hit=1.;break;}
       }
       if(hit>.5){break;}
     }
   }
   if(isField){
     var baseScale=.72;
     if(u.v[48].x>1.5){baseScale=autonomousScale(a);}
     // Preserve a short pulse after a swept hit, independent of pump phase.
     // The next pass apportions the available chamber volume.
     let past=normals[valve(a)];
     let hold=select(0.,max(hit,past.x-dt()*2.35),brush);
     normals[valve(a)]=vec4<f32>(hold,past.yzw);
     let peak=clamp(1.16+.18*u.v[2].z,1.16,1.62);
     stats[a].rot0.w=mix(baseScale,max(baseScale,peak),smoothstep(0.,.64,hold));
     stats[a].escape.x=1.;
     return;
   }
   stats[a].escape.w=hit;
 }
 @compute @workgroup_size(64) fn budgetCharge(@builtin(global_invocation_id) id:vec3<u32>){
   let a=id.x;if(a>=nbodies()){return;}
   if(u.v[48].x>.5){
     if(a!=0u){return;}
     // Reserve each resting core before distributing remaining space
     // proportionally to requested added volume. A venting neighbour
     // returns its space immediately. Flow integration smooths the target.
     var cores=0.;var extra=0.;
     for(var i=0u;i<nbodies();i++){
       let r=stats[i].rot0.w;let volume=stats[i].pressure.w;
       let base=min(r,.72);
       cores+=volume*base*base*base;
       extra+=volume*max(0.,r*r*r-.72*.72*.72);
     }
     let capacity=8.*room().x*room().y*room().z*(.55+.17*floppy());
     if(cores+extra<=capacity){return;}
     let share=clamp((capacity-cores)/max(1e-12,extra),0.,1.);
     for(var i=0u;i<nbodies();i++){
       let r=stats[i].rot0.w;
       if(r>.72){stats[i].rot0.w=pow(mix(.72*.72*.72,r*r*r,share),1./3.);}
     }
     return;
   }
   stats[a].rot0.w=stats[a].escape.w;
   let full=clamp((1.16+.18*u.v[2].z)*u.v[2].x,1.15,2.55);
   var demand=0.;
   let lo=stats[a].low.xyz;let hi=stats[a].high.xyz;
   let roomGap=min(lo+room(),room()-hi);
   let near=max(.003,length(hi-lo)*.20);
   var space=min(roomGap.x,min(roomGap.y,roomGap.z));
   for(var j=0u;j<nbodies();j++){
     let s=mix(.32+.185*u.v[2].y,full,max(stats[j].low.w,stats[j].escape.w));
     demand+=stats[j].pressure.w*s*s*s;
     if(a!=j){
       let gap=max(lo-stats[j].high.xyz,stats[j].low.xyz-hi);
       space=min(space,max(gap.x,max(gap.y,gap.z)));
     }
   }
   stats[a].escape.y=smoothstep(-.15*near,near,space);
   let capacity=8.*room().x*room().y*room().z*(.52+.12*floppy());
   stats[a].escape.x=pow(min(1.,capacity/max(1e-10,demand)),1./3.);
 }
 @compute @workgroup_size(64) fn drive(@builtin(global_invocation_id) id:vec3<u32>){if(id.x<nbodies()){
   driveBody(id.x);
   // The pump already consumed the budget. Cache the centre sample
   // for every vertex of this cage, even for multi-hand sweeps.
   stats[id.x].escape=vec4<f32>(gesture(stats[id.x].center.xyz),0.);
 }}
 @compute @workgroup_size(64) fn measure(@builtin(workgroup_id) id:vec3<u32>,@builtin(local_invocation_index) lane:u32){measureBody(id.x,lane,true);}
 @compute @workgroup_size(64) fn boundsOnly(@builtin(workgroup_id) id:vec3<u32>,@builtin(local_invocation_index) lane:u32){measureBody(id.x,lane,false);}
 // Free shear gives the softest gels a longer elastic response.
 // Repeated inflation supplies its own energy. Hold the small-strain
 // stiffness there until a face is actually loaded. Both reach the
 // original safety stiffness at 45% displacement relative to radius.
 fn shearFlex(strain:f32)->f32{
   let softness=u.v[52].z;
   let preload=smoothstep(.6,1.,softness)*smoothstep(.018,.115,strain);
   // With the pump disabled there is less restoring pressure.
   // Preserve more shear support for recovery after a gesture.
   let passive=select(softness,select(.42,0.,u.v[28].z>.5)*softness,u.v[48].x>.5);
   return select(passive,preload,u.v[48].x>1.5)*(1.-smoothstep(.21,.45,strain));
 }
 fn shearReduction()->f32{return select(.32,.36,u.v[48].x>1.5);}
 // A loaded gel can shear while the pressure chamber preserves volume.
 // Relax shear under load and let it recover gradually after release.
 // The spare component survives alongside each vertex's incident velocity.
 fn strokeReserve()->f32{
   // Fast pump settings already drive the surface through a long stroke.
   // Cross-fade the extra contact travel as the requested slew rate rises.
   return select(1.-smoothstep(1.15,1.9,u.v[3].x),1.,driven()||u.v[48].x>.5);
 }
 fn gelCompliance()->f32{
   return (.50+.12*u.v[4].y+.21*compliance()+.17*u.v[52].z)*(1.-.46*u.v[4].x);
 }
 // A body spanning the chamber in two directions has little room
 // for sideways flow. Keep shear support in a confined pump stroke.
 // Being close to just the back plane leaves this response unchanged.
 fn roomForFlow(b:u32)->f32{
   // Field chambers keep an inflated baseline and can be pinned after
   // a stroke. Local inflators already back off via their inlet budget.
   if(u.v[48].x<.5){return 1.;}
   let fill=(stats[b].high.xyz-stats[b].low.xyz)/(2.*room());
   let second=max(min(fill.x,fill.y),min(fill.z,max(fill.x,fill.y)));
   return 1.-smoothstep(.33,.55,second);
 }
 @compute @workgroup_size(64) fn predict(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}let p=src[i];let b=m[i*8u];let c=stats[b].center.xyz;
   let wall=normals[motionSlot(b)+1u];
   let supportLoad=smoothstep(0.,.85,normals[transport(b)+2u].w);
   let wallLoad=smoothstep(.00003,.003,length(wall));
   let g=stats[b].escape.xyz;
   // A push on a passive chamber already applies differential traction.
   // Relax the springs further only if pressure is also driving the mesh.
   let pumping=u.v[3].z<1.5||u.v[48].x>1.5||u.v[28].z>.5;
   let handLoad=select(0.,smoothstep(.1,.9,length(g.xy)),pumping&&u.v[3].z>.5&&u.v[3].w>.5);
   let demand=max(wallLoad,max(supportLoad,handLoad))*roomForFlow(b);
   let prior=normals[incident(i)].w;
   let contact=mix(prior,demand,1.-exp(-dt()*select(6.,66.,demand>prior)));
   normals[incident(i)]=vec4<f32>(p.xyz-prev[i].xyz,contact);
   // Apply shear to the previous accepted shape. An implicit spring on
   // the predicted pose overdamps fast rebounds, especially on small cages.
   let body=stats[b];
   let jelly=u.v[49].z;
   let sizeGain=clamp(.12/bitcast<f32>(m[i*8u+7u]),.54,1.13);
   let k=min(.48,dt()*dt()*147.*sizeGain*sizeGain*exp(2.9*(1.15-jelly)));
   let localRest=materialRest(i,b,body.rot1.w)*body.rot1.w;
   let fitted=body.rot0.xyz*localRest.x+body.rot1.xyz*localRest.y+body.rot2.xyz*localRest.z;
   let offsetFromRest=c+fitted-p.xyz;
   let distortion=length(offsetFromRest)/max(.0001,bitcast<f32>(m[i*8u+7u])*body.rot1.w);
   // Force-driven cages have no inflation stress to restore shape.
   // Retain a stronger large-strain spring in that case.
   // The autonomous pressure cycle already supplies a restoring force.
   // Let it recover the shape without a second kick near the rest pose.
   let yieldStrength=select(.86+.067*smoothstep(.08,.34,distortion),.927,u.v[48].x>1.5);
   let support=1.-u.v[52].z*select(yieldStrength*(1.-smoothstep(.51,.84,distortion)),.84*(1.-smoothstep(.43,.74,distortion)),driven());
   let flex=shearFlex(distortion);
   let relaxed=contact*gelCompliance()*(1.-smoothstep(.22,.52,distortion));
   let springMove=offsetFromRest*k*compliance()*support*(1.-shearReduction()*flex)*(1.-.72*relaxed);
   if(driven()){
     let accel=normals[nverts()+nbodies()+i].xyz;
     let old=(p.xyz-prev[i].xyz+dst[i].xyz)*u.v[47].z;
     let damp=exp(-dt()*(.04+1.4*u.v[47].x+6.2*u.v[4].x)*(1.-.55*u.v[52].z));
     let carrier=normals[motionSlot(b)].xyz*dt();
     let v=cap(carrier*exp(-dt()*(1.4*u.v[47].x+.08*u.v[52].w))+(old-carrier)*damp+springMove*(1.+.18*smoothstep(1.15,1.34,jelly))+(accel/u.v[50].y)*dt()*dt(),dt()*2.8);
     prev[i]=p;
     dst[i]=vec4<f32>(projectRoom(b,p.xyz+v,v),p.w);return;
   }
   let phase=f32(b)*2.39996;let time=u.v[0].w;let roomSize=room();let xy=c.xy/max(roomSize.xy,vec2<f32>(.01));
   // Incompressible-inspired, travelling currents plus independent, aperiodic body steering.
   // No attraction to spawn positions or depth planes.
   let tide=vec3<f32>(sin(xy.y*3.3+time*.49)+.55*cos(xy.y*6.1-time*.23),-sin(xy.x*3.1-time*.37)+.48*cos(xy.x*5.7+time*.19),sin(xy.x*2.9+xy.y*1.8+time*.41));
   let wander=vec3<f32>(sin(time*(.41+.31*fract(sin(phase+2.)*1873.7))+phase)+.53*cos(time*.97-phase*1.7),cos(time*(.34+.39*fract(sin(phase+4.)*927.1))+phase*1.41)+.50*sin(time*1.13+phase),sin(time*.53+phase*2.3));
   let mobility=.83+.34*fract(sin(phase+1.)*1437.2);
   let motion=u.v[3].y*mobility;
   let flowVelocity=(tide*vec3<f32>(.060,.037,.027)+wander*vec3<f32>(.084,.062,.047))*motion;
   let bounds=stats[b];let pad=max(vec3<f32>(.008),roomSize*.057);
   let towardCenter=(smoothstep(vec3<f32>(0.),pad,max(vec3<f32>(0.),-roomSize-bounds.low.xyz+pad))-smoothstep(vec3<f32>(0.),pad,max(vec3<f32>(0.),bounds.high.xyz-roomSize+pad)))*vec3<f32>(0.,0.,.19);
   let drift=flowVelocity*2.0+towardCenter*motion;
   var push=vec2<f32>(0.);var squeeze=vec3<f32>(0.);
   if(u.v[3].z>.5&&u.v[3].w>.5){
     let local=gesture(p.xyz);
     // Amplify differential traction, leaving uniform translation alone.
     // Compress along the applied force, allowing equal lateral spread.
     // This trace-free strain field has no translation at the centroid.
     let axis=vec3<f32>(g.xy,0.)*inverseSqrt(.015+dot(g.xy,g.xy));
     let r=p.xyz-c;
     let axial=axis*dot(axis,r);
     let transverse=r*dot(axis,axis)-axial;
     // Stronger differential grip, with no extra centre force. Ease off
     // on stretched lobes and in the thin phase of a venting shell.
     let grip=deepGel()*(1.-smoothstep(.22,.53,distortion))*roomForFlow(b)*
       select(1.,smoothstep(.32,.72,body.center.w),u.v[48].x>.5);
     let traction=min(1.,length(g.xy))*gelCompliance()*(1.+1.65*grip);
     squeeze=(.5*transverse-axial)*traction*select(14.,select(8.,4.,u.v[48].x>1.5),u.v[48].x>.5);
     let gradientGain=.18+.53*compliance()+select(1.46,select(1.72,1.22,u.v[48].x>1.5),u.v[48].x>.5)*gelCompliance();
     push=(g.xy+cap(vec3<f32>(local.xy-g.xy,0.)*gradientGain*(1.+.31*grip),1.75).xy)*select(.86,1.72,u.v[48].x>.5);
   }
   var offset=(p.xyz-c)*stats[b].high.w;
   if(u.v[48].x>.5&&min(body.center.w,body.rot1.w)<.72){
     let a=fibre(b);
     let world=body.rot0.xyz*a.x+body.rot1.xyz*a.y+body.rot2.xyz*a.z;
     let change=lengthFactor(b,body.center.w)/lengthFactor(b,body.rot1.w);
     let n=ventNormal(b);
     let face=body.rot0.xyz*n.x+body.rot1.xyz*n.y+body.rot2.xyz*n.z;
     offset=narrow(offset,world,face,change);
   }
   let expansion=max(0.,body.high.w-1.);
   let roomPos=room()-c;let roomNeg=room()+c;
   let lowGrowth=max(vec3<f32>(0.),(c-body.low.xyz)*(1.+expansion)-roomNeg);
   let highGrowth=max(vec3<f32>(0.),(body.high.xyz-c)*(1.+expansion)-roomPos);
   // Let the wall-facing side flatten. Chamber pressure redistributes
   // displaced volume over the rest of the surface.
   let roomShift=(lowGrowth-highGrowth)*(.88-.70*gelCompliance());
   let grown=c+offset+roomShift;
   let speed=max(.24*max(.35,u.v[3].y),length(body.high.xyz-body.low.xyz)*select(2.,1.35,floppy()>.5));
   let travel=normals[motionSlot(b)].xyz;
   let bulkStep=travel*dt();
   let relative=(p.xyz-prev[i].xyz+dst[i].xyz)*u.v[47].z-bulkStep;
   let radial=offset*dot(relative,offset)/max(dot(offset,offset),1e-8);
   let tangential=relative-radial;
   let angular=exp(-dt()*clamp(u.v[27].x,0.,1.)*3.4);
   let slack=select(0.,1.-smoothstep(.235,.62,body.center.w),u.v[48].x>.5);
   // Damp residual internal vibration without braking translation or
   // imposing a clock-driven cycle on a resting body.
   let quiet=1.-smoothstep(.035,.42,length(relative)/max(.00001,(bitcast<f32>(m[i*8u+7u])*body.center.w)*dt()));
   let internalDrag=2.4+3.5*quiet-1.01*compliance()+u.v[4].x*4.+3.*u.v[47].x+slack*4.8;
   var velocity=cap(bulkStep*exp(-dt()*(.18+.20*u.v[52].w+3.*u.v[47].x))+(radial+tangential*angular)*exp(-dt()*internalDrag),dt()*speed);
   if(u.v[48].x>.5){
     let rotation=cross(normals[transport(b)].xyz,p.xyz-c);
     let residual=relative-rotation;
     let activity=length(residual)/max(.00001,bitcast<f32>(m[i*8u+7u])*body.center.w*dt());
     // Preserve rolling. Dissipate small vibrations faster than an impact.
     let decay=internalDrag+mix(10.,2.8-2.25*compliance(),smoothstep(.12,1.25,activity))
                    *(1.-select(.72,.46,u.v[48].x>1.5)*u.v[52].z*smoothstep(.14,.64,activity));
     let spinDrag=.7+2.8*clamp(u.v[27].x,0.,1.);
     velocity=cap(bulkStep*exp(-dt()*(.18+.20*u.v[52].w+3.*u.v[47].x))+rotation*exp(-dt()*spinDrag)
                  +residual*exp(-dt()*decay),dt()*speed);
   }
   let radius=max(.006,bitcast<f32>(m[i*8u+7u])*body.center.w);
   let mobilityScale=clamp(inverseSqrt(pow(bodyMass(b),.66667)),.55,1.68)/u.v[50].y;
   // Ambient steering is a body acceleration. Only a local push,
   // pressure change, or contact should distort a freely moving cage.
   // Accelerate the whole piece promptly, independently of the
   // differential force bending its surface. Fade as it catches up.
   let direction=g.xy*inverseSqrt(.01+dot(g.xy,g.xy));
   let caught=smoothstep(.02,.28,dot(travel.xy,direction));
   let direct=u.v[28].w;
   let pickup=strokeReserve()*(1.-caught)*select(.52,1.35,u.v[48].x>.5)*(.30+.70*direct);
   if(u.v[3].z>.5){push+=g.xy*pickup;}
   var driveForce=(drift+vec3<f32>(push,0.))*mobilityScale+squeeze;
   // Keep a fraction of inward surface momentum during pressure loss.
   // Both direction and amplitude come from the actual cage contraction.
   let contraction=offset-(p.xyz-c);
   // A venting shell bends more on its leading face.
   let wind=dot(travel,offset)/(max(length(offset),1e-6)*(.22+length(travel)));
   let follow=select(0.,(.22+.24*floppy())*(1.+.72*wind),u.v[48].x>.5&&body.center.w<body.rot1.w);
   prev[i]=vec4<f32>(grown-cap(contraction*follow,.68*radius*dt()),p.w);
   driveForce.y-=u.v[46].z;
   let radialLag=select(normals[valve(b)].w*.32*u.v[52].z,0.,u.v[48].x>.5);
   let step=velocity+springMove+driveForce*dt()*dt()+offset*radialLag;
   dst[i]=vec4<f32>(projectRoom(b,grown+step,step),p.w);
 }
 // The preceding contact pass left its bilateral displacements in corr.
 // Reuse these impulses as a patch load without another collision search.
 fn supportedAxis(load:vec3<f32>)->vec3<f32>{
   // Ramp pressure resistance with compression. A quantisation unit
   // must never block a whole face of the pressure chamber.
   let width=max(1e-6,.16*u.v[4].w);
   return load*inverseSqrt(dot(load,load)+width*width);
 }
 fn contactLoad(i:u32)->vec3<f32>{
   let k=i*4u;let n=atomicLoad(&corr[k+3u]);
   if(n==0){return vec3<f32>(0.);}
   let d=vec3<f32>(f32(atomicLoad(&corr[k])),f32(atomicLoad(&corr[k+1u])),f32(atomicLoad(&corr[k+2u])));
   return d/(1e6*max(1.,f32(n)*(.55/256.)));
 }
 @compute @workgroup_size(64) fn elastic(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}let p=src[i];let h=i*8u;let scale=stats[m[h]].center.w;
   var ring=vec3<f32>(0.);var gradient=vec3<f32>(0.);
   let center=stats[m[h]].center.xyz;
   let first=m[h+1u];let isSkin=m[h+3u]!=0u;
   let invCount=select(0.,bitcast<f32>(m[first+7u]),isSkin);
   var patchLoad=vec3<f32>(0.);var edge=vec3<f32>(0.);var tet=vec3<f32>(0.);var ne=0.;var nt=0.;var inversion=vec3<f32>(0.);var ni=0.;var nc=0.;let flop=floppy();
   let cells=cellStart(i);
   for(var j=0u;j<m[h+3u];j++){
       let a=first+j*8u;
       // One outgoing edge per incident face of a closed, oriented mesh.
       // Share the face walk with pressure so no second gather is needed.
       let v0=m[a+1u];let v1=m[a+2u];let v2=m[a+3u];
       let k=select(select(v0,v2,i==v1),v1,i==v0);
       let l=select(select(v1,v0,i==v1),v2,i==v0);
       let q=src[k].xyz;
       if(flop>.001){gradient+=cross(q-center,src[l].xyz-center)/6.;}
       if(invCount>0.){
         let d=q-p.xyz;
         ring+=bendGain*d+bendDrag*(d-(prev[k].xyz-prev[i].xyz));
       }
   }
   for(var j=m[h+3u];j<cells;j++){
       let a=first+j*8u;let rest=edgeMetric(a,m[h],scale);let slot=m[a+6u];
       let q0=src[m[a+1u]];let q1=src[m[a+2u]];
       let d=q1.xyz-q0.xyz;let l=max(length(d),1e-8);
       let keep=memoryWeight(m[h]);let rel=(1.+7.*compliance())*.003*exp(log(2.35/.003)*u.v[4].y)/(3600.*dt()*dt());let edgeType=m[a+7u];let relax=select(select(1.6,3.1,edgeType==2u),4.2,edgeType==1u);let den=(q0.w+q1.w)*(1.+rel*select(1.-.65*keep,.25+5.*(1.-keep),edgeType==1u)*(1.+flop*relax));
       let excess=max(0.,l-rest*scale*(1.33+.16*u.v[52].z+.30*(1.-memoryWeight(m[h]))+.10*flop-.34*compliance()));let oldLen=length(prev[m[a+2u]].xyz-prev[m[a+1u]].xyz);let compression=select(1.,1.-flop*select(select(.40,.58,edgeType==2u),.64,edgeType==1u),l<rest*scale);// Large tensile strains recruit the membrane. Compressed
       // surface edges yield sooner in materials that buckle readily.
       let stretch=l/max(1e-7,rest*scale);
       let tensile=1.+u.v[51].x*2.8*smoothstep(1.04,1.48,stretch);
       let fold=select(1.,1.-.53*u.v[51].y*flop*smoothstep(.035,.32,1.-stretch),edgeType==0u);
       let delta=-((l-rest*scale)*compression*tensile*fold+excess*(1.8+16.*compliance())+(.045+.18*u.v[4].x+.045*u.v[4].y*u.v[4].y)*(l-oldLen))/max(den,1e-8);
       edge+=select(-1.,1.,slot==1u)*p.w*delta*d/l;ne+=1.;if(edgeType==0u){patchLoad+=contactLoad(select(m[a+2u],m[a+1u],slot==1u));nc+=1.;}
   }
   for(var j=cells;j<m[h+2u];j++){
       let a=first+j*8u;let rest=bitcast<f32>(m[a+5u]);let slot=m[a+6u];
       let q0=src[m[a+1u]];let q1=src[m[a+2u]];
       let q2=src[m[a+3u]];let q3=src[m[a+4u]];
       let x=q1.xyz-q0.xyz;let y=q2.xyz-q0.xyz;let z=q3.xyz-q0.xyz;
       let g1=cross(y,z)/6.;let g2=cross(z,x)/6.;let g3=cross(x,y)/6.;let g0=-g1-g2-g3;
       let vol=dot(x,cross(y,z))/6.;
       let desiredVolume=rest*scale*scale*scale;
       let grad=q0.w*dot(g0,g0)+q1.w*dot(g1,g1)+q2.w*dot(g2,g2)+q3.w*dot(g3,g3);let den=grad*(1.+(.004+(1.-u.v[4].z)*.075)*(1.+12.*flop)/(3600.*dt()*dt()));
       var g=g0;if(slot==1u){g=g1;}else if(slot==2u){g=g2;}else if(slot==3u){g=g3;}
       let floorVolume=desiredVolume*(.32-.04*flop);if(vol<floorVolume){inversion+=cap(p.w*g*((floorVolume-vol)/max(grad,1e-20)),.012);ni+=smoothstep(0.,.08,(floorVolume-vol)/max(1e-16,desiredVolume));} {let measure=bitcast<f32>(m[a+7u]);tet+=measure*cap(p.w*g*((desiredVolume-vol)/max(den,1e-20)),.012)*(1.-.82*flop-.095*compliance());nt+=measure;}
   }
   let restRad=length(vec3<f32>(bitcast<f32>(m[h+4u]),bitcast<f32>(m[h+5u]),bitcast<f32>(m[h+6u])));let radial=p.xyz-stats[m[h]].center.xyz;let keep=memoryWeight(m[h]);let roundWeight=clamp((scale-1.)*.5,0.,1.)*u.v[24].z*.008*(1.-.8*flop)*(1.-.94*profile(m[h]).w)*(1.-.75*keep);let rounding=radial*(1.-restRad)*roundWeight;let rest=materialRest(i,m[h],scale)*scale;let b=stats[m[h]];let fit=b.rot0.xyz*rest.x+b.rot1.xyz*rest.y+b.rot2.xyz*rest.z;// Restoring spring in the co-rotating frame. Low shear stiffness at small
   // strains permits flattening, but large excursions always recover.
   let residual=b.center.xyz+fit-p.xyz;
   let extent=max(.0002,bitcast<f32>(m[h+7u])*scale);
   let strain=length(residual)/extent;
   // Relax shear independently of chamber pressure and inversion repair.
   // Restore full support at high local strain to keep thin lobes intact.
   // Let opposed faces flatten before shape memory recruits the core.
   // The load envelope decays after separation, so a released gel
   // recovers its spring. Keep cell inversion repair independent.
   let loaded=normals[incident(i)].w;
   let travel=deepGel()*loaded;
   let yieldFactor=u.v[52].z*select(1.-smoothstep(.49+.065*travel,.85,strain),
     (.956+.044*travel)*(1.-smoothstep(.42+.125*travel,.77,strain)),driven());
   let stiffen=smoothstep(.34+.12*u.v[52].z+.074*travel,.96,strain);
   let spring=(106.*(1.-compliance())+(195.+335.*u.v[51].x)*stiffen)*dt()*dt()/max(2.,u.v[27].w);
   // Ease a locally blocked distortion back into the valid range
   // while leaving unblocked poses at their selected softness.
   // Restore support gradually in overstretched areas only. A shortened
   // step on one lobe must not snap the entire body toward its rest pose.
   let repair=smoothstep(.52,.94,strain)*.014;
   let flex=shearFlex(strain);
   // A constant correction per iteration can lock a firm shape at high
   // frame rates. Bound the memory spring by its physical substep.
   let memoryGain=min(.10,480.*dt()*dt());
   let relax=gelCompliance()*(1.-smoothstep(.22+.11*travel,.51+.09*travel,strain));
   let eased=loaded*relax;
   let memory=cap(residual*(max(memoryGain*keep,flop*min(.16,spring))*(1.-.78*eased)*(1.-shearReduction()*flex)*(1.-(.62+.18*smoothstep(.10,.36,strain))*yieldFactor)+repair),extent*.055);
   var bend=vec3<f32>(0.);
   if(invCount>0.){
     let slot=boxSlot(0u)-3u*(m[h]+1u);
     var dual=vec3<f32>(bitcast<f32>(m[first+4u]),bitcast<f32>(m[first+5u]),bitcast<f32>(m[first+6u]));
     if(scale<.72&&u.v[48].x>.5){
       dual=narrow(dual,fibre(m[h]),ventNormal(m[h]),1./lengthFactor(m[h],scale));
     }
     let targetDiff=normals[slot].xyz*dual.x+normals[slot+1u].xyz*dual.y+normals[slot+2u].xyz*dual.z;
     let differential=ring*invCount-targetDiff;
     let weight=smoothstep(60.,740.,f32(m[bh(m[h])+3u]));
     bend=differential*weight;
   }
   var pressure=vec3<f32>(0.);var spreadLoad=vec3<f32>(0.);
   if(flop>.001&&m[h+3u]!=0u){
     let load=contactLoad(i);
     let normal=supportedAxis(load);
     pressure=cap(gradient*p.w*b.pressure.x,b.pressure.y);
     // A compressed patch resists reinflation into the neighbour. The
     // remaining volume error drives the unblocked surface on the next solve.
     pressure-=normal*min(0.,dot(pressure,normal))*.92;
     spreadLoad=cap(patchLoad/max(1.,nc)*((.30+.34*u.v[51].w+.70*u.v[25].w)*flop),extent*.036);
   }
   let localCap=clamp(length(b.high.xyz-b.low.xyz)*.065,.0003,.012);let displacement=cap(edge/max(ne,1.)*(.98-.884*yieldFactor)*(1.-.22*flex)*(1.-.70*eased)+tet/max(nt,1.)*(1.15-.92*yieldFactor)*(1.-.51*eased)+inversion/max(ni,1.)*1.30+rounding+memory+pressure+spreadLoad+bend,localCap);
   dst[i]=vec4<f32>(clamp(p.xyz+displacement,-room(),room()),p.w);
 }
 // Exact closest point and barycentric weights for a nondegenerate triangle.
 fn closest(p:vec3<f32>,a:vec3<f32>,b:vec3<f32>,c:vec3<f32>)->vec3<f32>{
   let ab=b-a;let ac=c-a;let ap=p-a;let d1=dot(ab,ap);let d2=dot(ac,ap);
   if(d1<=0.&&d2<=0.){return vec3<f32>(1.,0.,0.);}
   let bp=p-b;let d3=dot(ab,bp);let d4=dot(ac,bp);
   if(d3>=0.&&d4<=d3){return vec3<f32>(0.,1.,0.);}
   let vc=d1*d4-d3*d2;
   if(vc<=0.&&d1>=0.&&d3<=0.){let v=d1/max(d1-d3,1e-12);return vec3<f32>(1.-v,v,0.);}
   let cp=p-c;let d5=dot(ab,cp);let d6=dot(ac,cp);
   if(d6>=0.&&d5<=d6){return vec3<f32>(0.,0.,1.);}
   let vb=d5*d2-d1*d6;
   if(vb<=0.&&d2>=0.&&d6<=0.){let w=d2/max(d2-d6,1e-12);return vec3<f32>(1.-w,0.,w);}
   let va=d3*d6-d5*d4;
   if(va<=0.&&d4-d3>=0.&&d5-d6>=0.){let w=(d4-d3)/max(d4-d3+d5-d6,1e-12);return vec3<f32>(0.,1.-w,w);}
   let denom=max(va+vb+vc,1e-12);let v=vb/denom;let w=vc/denom;return vec3<f32>(1.-v-w,v,w);
 }
 fn rayHit(p:vec3<f32>,a:vec3<f32>,b:vec3<f32>,c:vec3<f32>,d:vec3<f32>)->bool{
   let e1=b-a;let e2=c-a;let h=cross(d,e2);let det=dot(e1,h);
   if(abs(det)<1e-10){return false;}let s=p-a;let uu=dot(s,h)/det;if(uu<=1e-7||uu>=1.-1e-7){return false;}
   let q=cross(s,e1);let vv=dot(d,q)/det;if(vv<=1e-7||uu+vv>=1.-1e-7){return false;}return dot(e2,q)/det>1e-7;
 }
 fn rayParity(p:vec3<f32>,first:u32,count:u32,d:vec3<f32>)->bool{
   var hits=0u;for(var j=0u;j<count;j++){let t=first+j*3u;if(rayHit(p,src[m[t]].xyz,src[m[t+1u]].xyz,src[m[t+2u]].xyz,d)){hits+=1u;}}return (hits&1u)==1u;
 }
 fn rayBox(k:u32,p:vec3<f32>,inv:vec3<f32>)->bool{
   let entry=(normals[k].xyz-p-vec3<f32>(1e-6))*inv;
   let exitT=(normals[k+1u].xyz-p+vec3<f32>(1e-6))*inv;
   return max(0.,max(entry.x,max(entry.y,entry.z)))<=min(exitT.x,min(exitT.y,exitT.z));
 }
 fn pointInside(p:vec3<f32>,first:u32,count:u32,boxes:u32)->bool{
   // Share the same triangle fetches for both votes. All rays have
   // positive components, so faces entirely behind any axis cannot hit.
   var hits=vec2<u32>(0u);
   for(var j=0u;j<count;j++){
     if(boxes!=0u&&count>=256u&&(j&7u)==0u){
       let k=boxes+j/4u;
       if(!rayBox(k,p,1./vec3<f32>(1.,.371390676,.217129272))&&
          !rayBox(k,p,1./vec3<f32>(.217129272,1.,.413271))){j+=7u;continue;}
     }
     let t=first+j*3u;let a=src[m[t]].xyz;let b=src[m[t+1u]].xyz;let c=src[m[t+2u]].xyz;
     if(any(max(a,max(b,c))<p)){continue;}
     let x=rayHit(p,a,b,c,vec3<f32>(1.,.371390676,.217129272));
     let y=rayHit(p,a,b,c,vec3<f32>(.217129272,1.,.413271));
     hits+=vec2<u32>(u32(x),u32(y));
   }
   let inside=(hits&vec2<u32>(1u))!=vec2<u32>(0u);
   if(inside.x==inside.y){return inside.x;}
   return rayParity(p,first,count,vec3<f32>(.331271,.179317,1.));
 }
 // Only topology neighbours exclude self contact. Skip tet and
 // normal incidence records even at high-valence interior junctions.
 fn connected(a:u32,b:u32)->bool{
   if(a==b){return true;}
   let h=nverts()*8u+nbodies()*21u+6u+a;
   for(var j=m[h];j<m[h+1u];j++){if(m[j]==b){return true;}}
   return false;
 }
 // Store one strongest closing impact per body. A symmetric strain
 // pulse uses the same axis on both sides, so its sign is immaterial.
 fn contactSlot(a:u32,b:u32)->u32{
   return arrayLength(&corr)-3u*nbodies()*nbodies()+3u*(min(a,b)*nbodies()+max(a,b));
 }
 fn patchNormal(a:u32,b:u32,axis:vec3<f32>,depth:f32){
   if(a==b){return;}
   let k=contactSlot(a,b);
   let w=clamp(depth/max(.0001,u.v[4].w),0.,2.);
   let q=vec3<i32>(round(axis*w*select(-2048.,2048.,a<b)));
   atomicAdd(&corr[k],q.x);atomicAdd(&corr[k+1u],q.y);atomicAdd(&corr[k+2u],q.z);
 }
 fn patchVector(a:u32,b:u32)->vec3<f32>{
   let k=contactSlot(a,b);
   let v=vec3<f32>(f32(atomicLoad(&corr[k])),f32(atomicLoad(&corr[k+1u])),f32(atomicLoad(&corr[k+2u])));
   return v*select(-1.,1.,a<b);
 }
 fn contactAxis(a:u32,b:u32)->vec3<f32>{
   let v=patchVector(a,b);
   return v/max(1.,length(v));
 }
 fn recordHit(body:u32,axis:vec3<f32>,closing:f32){
   let size=max(.002,length(stats[body].high.xyz-stats[body].low.xyz)*.5);
   let speed=clamp(closing/max(size*dt(),1e-7)-.06,0.,4.);
   if(speed<=0.){return;}
   let q=vec3<u32>(round(clamp(axis*.5+vec3<f32>(.5),vec3<f32>(0.),vec3<f32>(1.))*127.));
   let packedHit=(u32(round(speed*255.))<<21u)|(q.x<<14u)|(q.y<<7u)|q.z;
   atomicMax(&corr[nverts()*4u+body],i32(packedHit));
 }
 fn patchIndex(i:u32)->u32{return 4u*nverts()+nbodies()*(nbodies()+5u)+i;}
 fn scatter(i:u32,d:vec3<f32>){
   if(all(abs(d)<vec3<f32>(.0000005))){return;}
   let w=smoothstep(0.,max(.000001,.08*u.v[4].w),length(d));
   let units=max(1,i32(round(w*256.)));
   if(!driven()){atomicMax(&corr[patchIndex(i)],units);}
   let k=i*4u;let v=vec3<i32>(round(cap(d,.025)*1000000.));
   atomicAdd(&corr[k],v.x);atomicAdd(&corr[k+1u],v.y);atomicAdd(&corr[k+2u],v.z);atomicAdd(&corr[k+3u],units);
 }
 // Compact the possible body pairs once per projection pass. Dense scenes
 // then scan the local list per edge/vertex instead of the entire field.
 fn list(b:u32)->u32{return 4u*nverts()+nbodies()*4u+b*(nbodies()+1u);}
 fn candidate(b:u32,k:u32)->u32{return u32(atomicLoad(&corr[list(b)+k]));}
 @compute @workgroup_size(64) fn neighbours(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   let pad=vec3<f32>(max(.009,u.v[4].w*3.));
   var count=0u;
   for(var j=0u;j<nbodies();j++){
     if(j==b||any(stats[j].low.xyz>stats[b].high.xyz+pad)||any(stats[j].high.xyz<stats[b].low.xyz-pad)){continue;}
     count++;atomicStore(&corr[list(b)+count],i32(j));
   }
   atomicStore(&corr[list(b)],i32(count));
 }
 // Boxes live in their own interval before incident velocity history.
 // They are recomputed from src after every pose change, including guard
 // recovery. A rejected box cannot contain a closer triangle or edge.
 fn blockTable()->u32{return m[nverts()*8u+nbodies()*21u+5u];}
 fn boxSlot(index:u32)->u32{return incident(0u)-2u*(m[blockTable()]-index)-m[blockTable()]/4u;}
 fn parentBox(leaf:u32)->u32{return boxSlot(m[blockTable()])+(leaf-boxSlot(0u))/8u;}
 fn firstBox(b:u32)->u32{return boxSlot(m[blockTable()+1u+b]);}
 // Eight lanes refit eight leaves and a shared parent. Neither the rest
 // order nor the bounds of the preceding pose decide actual contacts.
 var<workgroup> leafLow:array<vec3<f32>,64>;
 var<workgroup> leafHigh:array<vec3<f32>,64>;
 @compute @workgroup_size(64) fn refitBoxes(@builtin(global_invocation_id) id:vec3<u32>,@builtin(local_invocation_index) lane:u32){
   let table=blockTable();let k=boxSlot(id.x);
   var lo=vec3<f32>(1e20);var hi=-lo;
   if(id.x<m[table]){
     let h=table+1u+2u*nbodies()+2u*id.x;
     let begin=m[h];let stop=begin+m[h+1u];
     for(var q=begin;q<stop;q++){
       let p=src[m[q]].xyz;lo=min(lo,p);hi=max(hi,p);
     }
     normals[k]=vec4<f32>(lo,0.);normals[k+1u]=vec4<f32>(hi,0.);
   }
   leafLow[lane]=lo;leafHigh[lane]=hi;
   workgroupBarrier();
   if((lane&7u)==0u&&id.x<m[table]){
     for(var j=1u;j<8u;j++){
       lo=min(lo,leafLow[lane+j]);hi=max(hi,leafHigh[lane+j]);
     }
     let root=parentBox(k);
     normals[root]=vec4<f32>(lo,0.);normals[root+1u]=vec4<f32>(hi,0.);
   }
 }
 // Use only on the pose for which bounds were just reduced. The radius
 // contains every surface vertex and hence all linear triangle interiors.
 fn beyondSphere(b:u32,lo:vec3<f32>,hi:vec3<f32>,pad:f32)->bool{
   let s=normals[sphereSlot(b)];
   let d=s.xyz-clamp(s.xyz,lo,hi);let r=s.w+pad;
   return dot(d,d)>r*r;
 }
 fn outsideBox(h:u32,lo:vec3<f32>,hi:vec3<f32>)->bool{
   return any(lo>normals[h+1u].xyz)||any(hi<normals[h].xyz);
 }
 fn distantBox(h:u32,p:vec3<f32>,best:f32)->bool{
   let d=max(vec3<f32>(0.),max(normals[h].xyz-p,p-normals[h+1u].xyz));
   return dot(d,d)>best;
 }
 @compute @workgroup_size(64) fn contacts(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()||m[i*8u+3u]==0u){return;}
   let owner=m[i*8u];let p=src[i];let margin=max(.00035,u.v[4].w);
   for(var idx=1u;idx<=candidate(owner,0u);idx++){
     let b=candidate(owner,idx);
     let lo=stats[b].low.xyz;let hi=stats[b].high.xyz;
     if(any(p.xyz<lo-vec3<f32>(margin))||any(p.xyz>hi+vec3<f32>(margin))){continue;}
     if(beyondSphere(b,p.xyz,p.xyz,margin)){continue;}
     let head=bh(b);let first=m[head+2u];let count=m[head+3u];
     let insideBox=all(p.xyz>=lo)&&all(p.xyz<=hi);
     var best=select(margin*margin,1e6,insideBox);var bary=vec3<f32>(0.);var d=vec3<f32>(0.);var normal=vec3<f32>(0.);var tri=vec3<u32>(0u);var hit=false;
     let boxStart=firstBox(b);let tree=parentBox(boxStart);
     for(var j=0u;j<count;j++){
       if(count>=256u&&(j&7u)==0u){
         if((j&63u)==0u&&distantBox(tree+j/32u,p.xyz,best)){j+=63u;continue;}
         if(distantBox(boxStart+j/4u,p.xyz,best)){j+=7u;continue;}
       }
       let t=first+j*3u;let a=src[m[t]].xyz;let q=src[m[t+1u]].xyz;let c=src[m[t+2u]].xyz;
       let lb=min(a,min(q,c));let hb=max(a,max(q,c));let box=max(max(lb-p.xyz,p.xyz-hb),vec3<f32>(0.));
       if(dot(box,box)>best){continue;}let raw=cross(q-a,c-a);if(dot(raw,raw)<1e-18){continue;}
       let w=closest(p.xyz,a,q,c);let delta=p.xyz-(a*w.x+q*w.y+c*w.z);let d2=dot(delta,delta);
       if(d2<best){best=d2;bary=w;d=delta;normal=normalize(raw);tri=vec3<u32>(m[t],m[t+1u],m[t+2u]);hit=true;}
     }
     if(!hit){continue;}
     // Evaluate the signed distance on the current deformed surface.
     // A nearest edge or vertex has no single face normal. Resolve its
     // sign by parity instead of letting triangle order decide the side.
     let dist=sqrt(best);
     let seam=min(bary.x,min(bary.y,bary.z))<.035;
     var inside=false;
     if(insideBox){
       inside=dot(d,normal)<0.;
       // A close edge contact is exactly where the nearest triangle can
       // alternate from one step to the next. Keep the same signed side
       // across that transition, even inside half the contact margin.
       // For a free impact between constant-volume cages, preserve
       // the local face response until another support joins the pair.
       let packed=max(normals[transport(owner)+2u].w,normals[transport(b)+2u].w)>1.;
       if((seam&&(!driven()||packed))||((seam||inside||u.v[24].y>.5)&&best>=.25*margin*margin)){
         inside=pointInside(p.xyz,first,count,boxStart);
       }
     }
     let phi=select(dist,-dist,inside);
     if(phi>=margin){continue;}
     let nn=select(normal,d/max(dist,1e-9)*select(1.,-1.,inside),dist>1e-8);
     let weights=vec3<f32>(src[tri.x].w,src[tri.y].w,src[tri.z].w);
     let den=p.w+dot(bary*bary,weights);
     let penetration=min(margin-phi,.05);let contactMove=(p.xyz-prev[i].xyz)-((src[tri.x].xyz-prev[tri.x].xyz)*bary.x+(src[tri.y].xyz-prev[tri.y].xyz)*bary.y+(src[tri.z].xyz-prev[tri.z].xyz)*bary.z);let closing=max(0.,-dot(contactMove,nn));patchNormal(owner,b,nn,penetration);recordHit(owner,nn,closing);recordHit(b,nn,closing);let tangent=contactMove-nn*dot(contactMove,nn);let delta=(nn*(penetration)-cap(tangent,penetration*u.v[24].x)*.65)/max(den,1e-8)*.95;
     scatter(i,delta*p.w);scatter(tri.x,-delta*bary.x*weights.x);scatter(tri.y,-delta*bary.y*weights.y);scatter(tri.z,-delta*bary.z*weights.z);
   }
 }
 // Surface edges are checked independently so a crossing with no penetrating vertex
 // still produces a mass-weighted correction on all four endpoints.
 fn segmentPair(a:vec3<f32>,b:vec3<f32>,c:vec3<f32>,d:vec3<f32>)->vec2<f32>{
   let x=b-a;let y=d-c;let z=a-c;let aa=dot(x,x);let bb=dot(x,y);let cc=dot(y,y);let dd=dot(x,z);let ee=dot(y,z);let den=aa*cc-bb*bb;
   var ss=0.;if(den>1e-12){ss=clamp((bb*ee-cc*dd)/den,0.,1.);}
   var tt=clamp((bb*ss+ee)/max(cc,1e-12),0.,1.);
   ss=clamp((bb*tt-dd)/max(aa,1e-12),0.,1.);tt=clamp((bb*ss+ee)/max(cc,1e-12),0.,1.);return vec2<f32>(ss,tt);
 }
 @compute @workgroup_size(64) fn edgeContacts(@builtin(global_invocation_id) id:vec3<u32>){
   let offset=m[u32(u.v[0].x)*8u+u32(u.v[0].y)*21u+0u];let count=m[offset];if(id.x>=count){return;}
   let h=offset+1u+id.x*3u;let ai=m[h];let aj=m[h+1u];let owner=m[h+2u];let a=src[ai];let b=src[aj];let lo=min(a.xyz,b.xyz);let hi=max(a.xyz,b.xyz);let margin=u.v[4].w;
   let pad=vec3<f32>(max(.009,margin*3.));
   for(var idx=0u;idx<=candidate(owner,0u);idx++){
     let body=select(candidate(owner,idx),owner,idx==0u);
     if(body<owner||(body==owner&&u.v[24].y<.5)){continue;}
     if(any(lo>stats[body].high.xyz+pad)||any(hi<stats[body].low.xyz-pad)){continue;}
     if(beyondSphere(body,lo,hi,margin*3.)){continue;}
     let eh=nverts()*8u+nbodies()*8u+body*2u;let start=m[eh];let len=m[eh+1u];
     let boxStart=firstBox(body+nbodies());let tree=parentBox(boxStart);
     for(var j=0u;j<len;j++){
       if(len>=256u&&(j&7u)==0u){
         if((j&63u)==0u&&outsideBox(tree+j/32u,lo-pad,hi+pad)){j+=63u;continue;}
         if(outsideBox(boxStart+j/4u,lo-pad,hi+pad)){j+=7u;continue;}
       }
       let k=start+j*2u;let ci=m[k];let cj=m[k+1u];
       if(body==owner&&(ci<ai||(ci==ai&&cj<=aj))){continue;}
       let c=src[ci];let d=src[cj];if(any(lo>max(c.xyz,d.xyz)+pad)||any(hi<min(c.xyz,d.xyz)-pad)){continue;}
       if(body==owner&&(connected(ai,ci)||connected(ai,cj)||connected(aj,ci)||connected(aj,cj))){continue;}let st=segmentPair(a.xyz,b.xyz,c.xyz,d.xyz);let diff=mix(a.xyz,b.xyz,st.x)-mix(c.xyz,d.xyz,st.y);let dist=length(diff);if(dist>=margin*3.){continue;}
       // The growth-adjusted velocity buffer is already on the far side
       // after rapid expansion. Test against the last accepted cage.
       let old=mix(normals[ai].xyz,normals[aj].xyz,st.x)-mix(normals[ci].xyz,normals[cj].xyz,st.y);
       if(dist>=margin&&(dot(old,diff)>=0.||min(min(st.x,st.y),min(1.-st.x,1.-st.y))<.002)){continue;}
       var nn=diff/max(dist,1e-9);if(dist<1e-8){let raw=cross(b.xyz-a.xyz,d.xyz-c.xyz);nn=raw/max(length(raw),1e-9);if(dot(nn,old)<0.){nn=-nn;}}
       if(dot(nn,nn)<.25){continue;}
       let w=vec4<f32>(1.-st.x,st.x,1.-st.y,st.y);let mass=vec4<f32>(a.w,b.w,c.w,d.w);
       // Orient the normal before measuring impact speed. On crossed
       // edges the raw closest-point normal points towards the wrong body.
       let crossed=dot(nn,old)<0.;if(crossed){nn=-nn;}
       if(body!=owner){let closing=max(0.,dot(old-diff,nn));recordHit(owner,nn,closing);recordHit(body,nn,closing);}patchNormal(owner,body,nn,select(margin-dist,margin+dist,crossed));let den=dot(w*w,mass);let delta=nn*select(margin-dist,margin+dist,crossed)/max(den,1e-8)*.92;
       scatter(ai,delta*w.x*mass.x);scatter(aj,delta*w.y*mass.y);scatter(ci,-delta*w.z*mass.z);scatter(cj,-delta*w.w*mass.w);
     }
   }
 }
 // Low-cost convex support fallback for smooth lobes when parallel face patches overlap
 // without a penetrating vertex or crossing edge. Structured crosses/tubes use exact surface contacts.
 @compute @workgroup_size(64) fn supportContacts(@builtin(global_invocation_id) id:vec3<u32>){
   let pair=id.x;let total=nbodies()*nbodies();if(pair>=total){return;}let a=pair/nbodies();let b=pair%nbodies();if(b<=a){return;}
   if(profile(a).w>.90||profile(b).w>.90){return;}
   let margin=u.v[4].w;let aa=stats[a];let bb=stats[b];
   if(any(aa.low.xyz>bb.high.xyz+vec3<f32>(margin))||any(bb.low.xyz>aa.high.xyz+vec3<f32>(margin))){return;}
   let delta=bb.center.xyz-aa.center.xyz;let dist=length(delta);var dir=vec3<f32>(1.,0.,0.);if(dist>1e-7){dir=delta/dist;}
   let ha=bh(a);let hb=bh(b);let fa=m[ha];let fb=m[hb];let na=m[ha+1u];let nb=m[hb+1u];
   var ia0=fa;var ia1=fa;var ib0=fb;var ib1=fb;var ra0=-1e6;var ra1=-1e6;var rb0=-1e6;var rb1=-1e6;
   for(var k=0u;k<na;k++){let v=fa+k;if(m[v*8u+3u]==0u){continue;}let q=dot(src[v].xyz-aa.center.xyz,dir);if(q>ra0){ra1=ra0;ia1=ia0;ra0=q;ia0=v;}else if(q>ra1){ra1=q;ia1=v;}}
   for(var k=0u;k<nb;k++){let v=fb+k;if(m[v*8u+3u]==0u){continue;}let q=dot(bb.center.xyz-src[v].xyz,dir);if(q>rb0){rb1=rb0;ib1=ib0;rb0=q;ib0=v;}else if(q>rb1){rb1=q;ib1=v;}}
   if(ra0<0.||ra1<0.||rb0<0.||rb1<0.){return;}
   // Skip the convex support approximation for offset tips. It
   // otherwise kicks long or flattened objects that merely slide past.
   let gap=src[ib0].xyz-src[ia0].xyz;
   if(length(gap-dir*dot(dir,gap))>.16*min(length(aa.high.xyz-aa.low.xyz),length(bb.high.xyz-bb.low.xyz))){return;}
   let penetration=ra0+rb0-dist;if(penetration<=margin*.15){return;}
   let wa0=src[ia0].w;let wa1=src[ia1].w;let wb0=src[ib0].w;let wb1=src[ib1].w;let den=(wa0+wa1+wb0+wb1)*.25;
   let sizeA=length(aa.high.xyz-aa.low.xyz)*.5;let sizeB=length(bb.high.xyz-bb.low.xyz)*.5;
   let correction=min(penetration*.55,max(margin*.9,min(sizeA,sizeB)*.035));patchNormal(a,b,-dir,correction);let contactDelta=dir*(correction/max(den,1e-8));
   scatter(ia0,-contactDelta*wa0*.5);scatter(ia1,-contactDelta*wa1*.5);scatter(ib0,contactDelta*wb0*.5);scatter(ib1,contactDelta*wb1*.5);
 }
 // Near non-neighbouring faces within the same body are treated as contact.
 @compute @workgroup_size(64) fn selfContacts(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()||m[i*8u+3u]==0u){return;}let p=src[i];let body=m[i*8u];if(u.v[24].y<.5&&stats[body].low.w<.08&&stats[body].center.w<.62){return;}let h=bh(body);let start=m[h+2u];let len=m[h+3u];let margin=u.v[4].w*min(.65,stats[body].center.w*.65);
   var best=margin*margin;var tri=vec3<u32>(0u);var bary=vec3<f32>(0.);var delta=vec3<f32>(0.);var norm=vec3<f32>(0.);var found=false;
   let boxStart=firstBox(body);let tree=parentBox(boxStart);
   for(var j=0u;j<len;j++){
     if(len>=256u&&(j&7u)==0u){
       if((j&63u)==0u&&distantBox(tree+j/32u,p.xyz,best)){j+=63u;continue;}
       if(distantBox(boxStart+j/4u,p.xyz,best)){j+=7u;continue;}
     }
     let k=start+j*3u;let a=m[k];let b=m[k+1u];let c=m[k+2u];
     let aa=src[a].xyz;let bb=src[b].xyz;let cc=src[c].xyz;let lo=min(aa,min(bb,cc));let hi=max(aa,max(bb,cc));let box=max(max(lo-p.xyz,p.xyz-hi),vec3<f32>(0.));
     if(dot(box,box)>best||connected(i,a)||connected(i,b)||connected(i,c)){continue;}
     let w=closest(p.xyz,aa,bb,cc);let d=p.xyz-(aa*w.x+bb*w.y+cc*w.z);let d2=dot(d,d);let raw=cross(bb-aa,cc-aa);
     if(d2<best&&dot(raw,raw)>1e-18){best=d2;tri=vec3<u32>(a,b,c);bary=w;delta=d;norm=normalize(raw);found=true;}
   }
   if(!found){return;}let dist=sqrt(best);var nn=delta/max(dist,1e-9);if(dist<1e-8){nn=norm;}
   let old=prev[i].xyz-(prev[tri.x].xyz*bary.x+prev[tri.y].xyz*bary.y+prev[tri.z].xyz*bary.z);
   if(dot(old,nn)<0.){nn=-nn;}
   let weights=vec3<f32>(src[tri.x].w,src[tri.y].w,src[tri.z].w);let den=p.w+dot(bary*bary,weights);let d=nn*(margin-dist)/max(den,1e-8)*.8;
   scatter(i,d*p.w);scatter(tri.x,-d*bary.x*weights.x);scatter(tri.y,-d*bary.y*weights.y);scatter(tri.z,-d*bary.z*weights.z);
 }
 fn veto(b:u32,other:u32){
   // Reuse the completed vertex scatter buffer for the guard. Accumulate
   // every crossing instead of choosing the highest-numbered neighbour.
   let gap=stats[b].center.xyz-stats[other].center.xyz;
   let direction=gap/max(1e-7,length(gap));
   let n=contactAxis(b,other);
   let axis=mix(direction,n,.38*smoothstep(.05,.55,dot(direction,n)));
   let share=bodyMass(other)/(bodyMass(other)+bodyMass(b));
   let impulse=vec3<i32>(round(4096.*share*axis));
   let k=b*4u;
   atomicAdd(&corr[k],impulse.x);atomicAdd(&corr[k+1u],impulse.y);
   atomicAdd(&corr[k+2u],impulse.z);atomicAdd(&corr[k+3u],i32(round(share*4096.)));
   atomicAdd(&corr[nverts()*4u+b],1);
 }
 fn guardLoad(b:u32,count:i32)->vec4<f32>{
   let k=b*4u;
   return vec4<f32>(f32(atomicLoad(&corr[k])),f32(atomicLoad(&corr[k+1u])),
     f32(atomicLoad(&corr[k+2u])),f32(atomicLoad(&corr[k+3u])))/(4096.*f32(count));
 }
 @compute @workgroup_size(64) fn guardEdges(@builtin(global_invocation_id) id:vec3<u32>){checkEdges(id,false,false);}
 // A recovered body can move back into a third body's path. Only retest
 // pairs touched by this rollback, in both segment/triangle directions.
 @compute @workgroup_size(64) fn guardRecovery(@builtin(global_invocation_id) id:vec3<u32>){checkEdges(id,true,false);}
 @compute @workgroup_size(64) fn patchCrossings(@builtin(global_invocation_id) id:vec3<u32>){checkEdges(id,false,true);}
 fn checkEdges(id:vec3<u32>,recovered:bool,repair:bool){
   let offset=m[u32(u.v[0].x)*8u+u32(u.v[0].y)*21u+0u];if(id.x>=m[offset]){return;}
   let h=offset+1u+id.x*3u;let ai=m[h];let aj=m[h+1u];let owner=m[h+2u];
   let p=src[ai].xyz;let q=src[aj].xyz;let lo=min(p,q);let hi=max(p,q);
   for(var idx=1u;idx<=candidate(owner,0u);idx++){
     let b=candidate(owner,idx);
     if(recovered&&normals[motionSlot(owner)].w==0.&&normals[motionSlot(b)].w==0.){continue;}
     if(any(lo>stats[b].high.xyz)||any(hi<stats[b].low.xyz)){continue;}
     if(beyondSphere(b,lo,hi,0.)){continue;}
     let head=bh(b);let start=m[head+2u];
     let boxStart=firstBox(b);let tree=parentBox(boxStart);
     for(var j=0u;j<m[head+3u];j++){
       if(m[head+3u]>=256u&&(j&7u)==0u){
         if((j&63u)==0u&&outsideBox(tree+j/32u,lo,hi)){j+=63u;continue;}
         if(outsideBox(boxStart+j/4u,lo,hi)){j+=7u;continue;}
       }
       let k=start+j*3u;let a=src[m[k]].xyz;let c=src[m[k+1u]].xyz;let d=src[m[k+2u]].xyz;
       if(any(lo>max(a,max(c,d)))||any(hi<min(a,min(c,d)))){continue;}
       let n=cross(c-a,d-a);
       if(dot(p-a,n)*dot(q-a,n)>0.){continue;}
       let e=q-p;let x=dot(e,cross(a-p,c-p));let y=dot(e,cross(c-p,d-p));let z=dot(e,cross(d-p,a-p));
       if((min(x,min(y,z))>=0.||max(x,max(y,z))<=0.)&&abs(x+y+z)>1e-13){
         if(repair){
           // Oriented separating plane on the incident face. Accumulate
           // the reaction on its three vertices with barycentric weights.
           let face=n/max(length(n),1e-12);
           let tip=select(aj,ai,dot(p-q,face)<0.);
           let point=src[tip];
           let weights=closest(point.xyz,a,c,d);
           let masses=vec3<f32>(src[m[k]].w,src[m[k+1u]].w,src[m[k+2u]].w);
           let depth=clamp(u.v[4].w-dot(point.xyz-a,face),0.,.025);
           let correction=face*depth/max(1e-8,point.w+dot(weights*weights,masses));
           scatter(tip,correction*point.w);
           for(var t=0u;t<3u;t++){scatter(m[k+t],-correction*weights[t]*masses[t]);}
           patchNormal(owner,b,face,depth);
         }else{
           veto(owner,b);veto(b,owner);
           // A tip that barely touches a face needs only a small slide.
           // Estimate the deepest incursion into either side of this
           // plane. Subsequent guards still test exact crossings.
           let depth=min(abs(dot(p-a,n)),abs(dot(q-a,n)))*inverseSqrt(max(1e-24,dot(n,n)));
           let units=i32(min(1e6,depth*1e6));
           atomicMax(&corr[4u*nbodies()+owner],units);
           atomicMax(&corr[4u*nbodies()+b],units);
         }
         break;
       }
     }
   }
 }
 // A failed surface proposal cannot cancel an independent release.
 // Uniform contraction preserves the signed-volume and edge tests. Project
 // translation against the feasible room interval of the *entire* old cage.
 // Try sliding the strained, validated cage clear first. Translation
 // preserves all relative edge lengths and signed volumes. Only pairs
 // still crossed after the next guard need the conservative recovery.
 @compute @workgroup_size(64) fn slideMotion(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   let flag=atomicLoad(&corr[nverts()*4u+b]);if(flag==0){return;}
   let load=guardLoad(b,flag);
   normals[motionSlot(b)].w=1.;
   let size=length(stats[b].high.xyz-stats[b].low.xyz);
   let expansion=max(0.,stats[b].center.w-stats[b].rot1.w)/max(.08,stats[b].center.w);
   let step=min(.065*size,.30*dt()+size*expansion*.53);
   let depth=f32(atomicLoad(&corr[4u*nbodies()+b]))*1.e-6;
   // Inflation alone has no brush traction to carry the material
   // through contact. Account for the accepted growth in that case.
   let radial=select(0.,size*expansion*.53,u.v[3].z<.5);
   let depthGain=clamp((1.4*depth+u.v[4].w+radial)/max(1.e-6,step),.32,1.);
   let relief=select(depthGain,1.,driven()&&normals[transport(b)+2u].w<=1.);
   let travel=load.xyz*(step*relief);
   let shift=clamp(travel,-room()-stats[b].low.xyz,room()-stats[b].high.xyz);
   // Let pressure carry a blocked load. Compress the proposed cage about
   // its own centre before sacrificing the entire deformation. Keep the
   // pneumatic target intact so the next volume pass restores the dent.
   let sc=stats[b].center.w;
   let fill=stats[b].pressure.z/max(1e-12,stats[b].pressure.w*sc*sc*sc);
   let give=smoothstep(.77,1.,fill)*min(.028,dt()*1.9)*(.35+.65*floppy());
   stats[b].escape=vec4<f32>(shift,1.-give*relief);
 }
 @compute @workgroup_size(64) fn slidePose(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}let b=m[i*8u];let p=src[i];dst[i]=p;
   if(atomicLoad(&corr[nverts()*4u+b])==0){return;}
   let shift=stats[b].escape.xyz+(stats[b].center.xyz-p.xyz)*(1.-stats[b].escape.w);
   dst[i]=vec4<f32>(p.xyz+shift,p.w);
   prev[i]=vec4<f32>(prev[i].xyz+shift,p.w);
 }
 @compute @workgroup_size(64) fn recoverMotion(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   let flag=atomicLoad(&corr[nverts()*4u+b]);if(flag==0){return;}
   normals[motionSlot(b)].w=1.;
   let old=normals[nverts()+b];
   let load=guardLoad(b,flag);
   let a=load.xyz/max(.0001,load.w);let h=bh(b);
   var lo=vec3<f32>(1e6);var hi=-lo;
   for(var k=0u;k<m[h+1u];k++){
     let q=mix(old.xyz,normals[m[h]+k].xyz,old.w);
     lo=min(q,lo);hi=max(q,hi);
   }
   let size=length(hi-lo);
   let wall=smoothstep(vec3<f32>(0.),vec3<f32>(.024),hi-room()+vec3<f32>(.024))
           -smoothstep(vec3<f32>(0.),vec3<f32>(.024),-lo-room()+vec3<f32>(.024));
   let intent=stats[b].center.xyz-old.xyz;
   let incoming=normals[motionSlot(b)].xyz*dt();
   let keep=mix(intent,incoming,.42);
   let slip=keep-a*min(dot(keep,a),0.);
   let away=a-.80*wall;
   let lateral=away-a*dot(away,a);
   let share=load.w;
   let travel=cap(.70*slip+dt()*share*(.21*away+.10*lateral),min(.036*size,.24*dt()));
   // A blocked translation still admits an affine squeeze. Scale the old
   // cage along loaded axes, preserving tet orientation and the pressure
   // target. Bound cumulative compression by the measured volume reserve.
   let sc=stats[b].rot1.w;
   let fill=stats[b].pressure.z/max(1e-12,stats[b].pressure.w*sc*sc*sc);
   let complianceRate=mix(.35,1.65,floppy());
   let give=min(.018,dt()*complianceRate)*smoothstep(.79,.98,fill);
   let weights=a*a+vec3<f32>(.08);
   let scale=vec3<f32>(1.)-give*weights/dot(weights,vec3<f32>(1.));
   normals[transport(b)+1u]=vec4<f32>(scale,0.);
   let minShift=-room()-old.xyz-(lo-old.xyz)*scale;
   let maxShift=room()-old.xyz-(hi-old.xyz)*scale;
   let shift=clamp(travel,min(minShift,maxShift),max(minShift,maxShift));
   stats[b].escape=vec4<f32>(shift,old.w);
   stats[b].center.w=stats[b].rot1.w*old.w;
   stats[b].rot2.w=0.;
 }
 @compute @workgroup_size(64) fn recoverPose(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}let b=m[i*8u];dst[i]=src[i];
   if(atomicLoad(&corr[nverts()*4u+b])==0){return;}
   let old=normals[nverts()+b];let correction=stats[b].escape;
   let q=old.xyz+(normals[i].xyz-old.xyz)*correction.w*normals[transport(b)+1u].xyz+correction.xyz;
   dst[i]=vec4<f32>(q,src[i].w);
   let restSlip=src[i].xyz-prev[i].xyz-correction.xyz;
   prev[i]=vec4<f32>(q-correction.xyz-.38*cap(restSlip,.28*dt()),src[i].w);
 }

 // The membrane has excess length only where it loses pressure or its
 // surface edges shorten. Measure directional shortening in material space,
 // so creases move with the actual material during a roll or squeeze.
 // Reconstruct the visible surface from a short, common history.
 // All bodies use identical non-negative weights, including centre and
 // chamber scale. No extrapolation or feedback into the collision solve.
 // The spare ping-pong destination is unused after the last projection.
 fn displaySlot()->u32{return 6u*nverts()+2u*nbodies();}
 @compute @workgroup_size(64) fn presentPose(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;let stride=nverts()+nbodies();if(i>=stride){return;}
   let a=displaySlot()+i;
   let b=a+stride;
   let c=displaySlot()+2u*stride;
   var current=vec4<f32>(0.);
   if(i<nverts()){current=vec4<f32>(src[i].xyz,1.);}
   else{current=stats[i-nverts()].center;}
   // Two cascaded low-pass stages share a midpoint input. The
   // coefficients follow frame time and keep all vertices in phase.
   let ready=normals[a].w>0.;
   if(ready && u.v[46].w==0.){return;}
   let first=8u*nverts()+17u*nbodies()+i;
   let last=select(current,normals[a],ready);
   // Keep at least the 60 Hz rejection of alternating samples when
   // a busy GPU stretches the frame interval. Preserve the same phase
   // for every body, independent of which faces touch this frame.
   let baseMemory=clamp(exp(-u.v[46].w*select(50.,32.,u.v[48].x>1.5)),.43,.56);
   // Give a new stroke a quick attack, then recover full contact
   // filtering even when the mouse stays over the canvas.
   let memory=mix(max(.50,baseMemory),max(.24,baseMemory-.235),u.v[29].w);
   let stage=mix(.5*(current+last),select(current,normals[first],ready),memory);
   let value=mix(stage,select(current,normals[b],ready),memory);
   normals[first]=stage;
   normals[b]=value;
   normals[a]=current;
   if(i<nverts()){dst[i]=value;}else{normals[c+i-nverts()]=value;}
 }
 // Fit shared half-spaces to the displayed cages before subdivision.
 // Both bodies use the same directed support extrema, including when
 // filtered display positions trail the accepted solver positions.
 fn supportPoint(b:u32,axis:vec3<f32>)->f32{
   let h=bh(b);var extent=-1e6;
   for(var k=0u;k<m[h+1u];k++){
     let v=m[h]+k;
     if(m[v*8u+3u]!=0u){extent=max(extent,dot(dst[v].xyz,axis));}
   }
   return extent;
 }
 // A centre-line plane can shear the ends off parallel tubes even when
 // they pass without touching. Measure the displayed second moment once
 // per body in the checkpoint slots released by contact recovery.
 @compute @workgroup_size(64) fn skinMoment(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   let h=bh(b);
   let center=normals[displaySlot()+2u*(nverts()+nbodies())+b].xyz;
   var diag=vec3<f32>(0.);var off=vec3<f32>(0.);var weight=0.;
   for(var k=0u;k<m[h+1u];k++){
     let v=m[h]+k;if(m[8u*v+3u]==0u){continue;}
     let q=dst[v].xyz-center;
     diag+=q*q;off+=q*q.yzx;weight+=length(q);
   }
   normals[m[h]]=vec4<f32>(diag/max(weight,1e-6),0.);
   normals[m[h]+1u]=vec4<f32>(off/max(weight,1e-6),0.);
 }
 fn separationAxis(a:u32,b:u32,axis:vec3<f32>)->vec3<f32>{
   let i=m[bh(a)];let j=m[bh(b)];
   let d=normals[i].xyz+normals[j].xyz;
   let o=normals[i+1u].xyz+normals[j+1u].xyz;
   // Whiten the centre separation by both surfaces' common covariance.
   // Regularise thin vented skins. The determinant cancels in normalisation.
   let trace=max(1e-7,d.x+d.y+d.z);
   let diag=d/trace+vec3<f32>(.009);
   let off=o/trace;
   let x=vec3<f32>(diag.x,off.x,off.z);
   let y=vec3<f32>(off.x,diag.y,off.y);
   let z=vec3<f32>(off.z,off.y,diag.z);
   return normalize(cross(y,z)*axis.x+cross(z,x)*axis.y+cross(x,y)*axis.z);
 }
 @compute @workgroup_size(64) fn skinLimits(@builtin(global_invocation_id) id:vec3<u32>){
   let a=id.x;if(a>=nbodies()){return;}
   let start=8u*nverts()+5u*nbodies()+12u*a;
   let centers=displaySlot()+2u*(nverts()+nbodies());
   // The contact list is dead after the final solve. Reuse it for
   // light occluders, conservatively bounded by the displayed cage.
   let h=bh(a);var low=dst[m[h]].xyz;var high=low;
   for(var i=1u;i<m[h+1u];i++){
     let p=dst[m[h]+i].xyz;low=min(low,p);high=max(high,p);
   }
   var occluders=0u;
   var used=0u;
   var scores:array<f32,12>;
   var planes:array<vec4<f32>,12>;
   // A rounded skin can touch before the physics broad phase includes
   // its cage. Expand only this display query, leaving impulse timing alone.
   let size=bitcast<f32>(m[8u*m[bh(a)]+7u]);
   for(var b=0u;b<nbodies();b++){
     if(a==b){continue;}
     let halfRange=max(vec3<f32>(.002),.5*(stats[b].high.xyz-stats[b].low.xyz));
     let toBox=stats[b].center.xyz-clamp(stats[b].center.xyz,low,high);
     let cutoff=3.*max(halfRange.x,max(halfRange.y,halfRange.z))+.0122;
     if(dot(toBox,toBox)<=cutoff*cutoff){
       occluders++;atomicStore(&corr[list(a)+occluders],i32(b));
     }
     let peerSize=bitcast<f32>(m[8u*m[bh(b)]+7u]);
     let pad=vec3<f32>(.31*(size+peerSize)+u.v[4].w);
     if(any(stats[a].low.xyz>stats[b].high.xyz+pad)||any(stats[b].low.xyz>stats[a].high.xyz+pad)){continue;}
     let delta=normals[centers+b].xyz-normals[centers+a].xyz;
     let distance=length(delta);if(distance<1e-6){continue;}
     var axis=delta/distance;
     var left=supportPoint(a,axis);
     var right=-supportPoint(b,-axis);
     var gap=right-left;
     let radius=min(size*normals[centers+a].w,peerSize*normals[centers+b].w);
     if(gap>.62*max(size,peerSize)){continue;}
     // Choose the least invasive cut. Only a true improvement can
     // rotate the plane and the same scalar is used on both bodies.
     if(gap<0.){
       let n=separationAxis(a,b,axis);
       if(dot(axis,n)<.99995){
         let lo=supportPoint(a,n);let hi=-supportPoint(b,-n);
         let gain=min(-gap,hi-lo-gap);
         if(gain>0.){
           let f=smoothstep(0.,.12*max(.0001,radius),gain);
           axis=normalize(mix(axis,n,f));
           left=lo;right=hi;
           if(f<1.){left=supportPoint(a,axis);right=-supportPoint(b,-axis);}
           gap=right-left;
         }
       }
     }
     // Split deep compression in proportion to each displayed support
     // radius. Both ends compute the same plane with opposite normals.
     // Keeping each centre inside makes the radial intersection feasible.
     let origin=dot(axis,normals[centers+a].xyz);let run=dot(axis,delta);
     let reachA=max(.000001,left-origin);
     let reachB=max(.000001,origin+run-right);
     let share=clamp(reachA/(reachA+reachB),.04,.96);
     let middle=mix((left+right)*.5,origin+run*share,
                    smoothstep(.06,.32,-gap/max(.0001,radius)));
     let bound=clamp(middle,origin+.04*run,origin+.96*run);
     // Keep the tightest clearances, independent of spawn order. A
     // distant candidate cannot evict a compressed contact in a crowd.
     let score=gap/max(.0001,radius);
     var slot=used;
     while(slot>0u){
       if(scores[slot-1u]<=score){break;}
       if(slot<12u){scores[slot]=scores[slot-1u];planes[slot]=planes[slot-1u];}
       slot--;
     }
     if(slot<12u){
       scores[slot]=score;
       planes[slot]=vec4<f32>(axis,bound);
       used=min(12u,used+1u);
     }
   }
   for(var j=0u;j<used;j++){normals[start+j]=planes[j];}
   if(used<12u){normals[start+used]=vec4<f32>(0.);}
   atomicStore(&corr[list(a)],i32(occluders));
 }
 @compute @workgroup_size(64) fn makeNormals(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=nverts()){return;}let h=i*8u;let tail=nverts()+nbodies()+i;
   let display=2u*(nverts()+nbodies())+i;
   let last=normals[display];
   let fresh=select(1.-exp(-dt()*select(32.,60.,u.v[48].x>.5)),1.,last.w==0.);
   let shown=dst[i].xyz;
   // Blend contact curvature independently from bulk movement.
   let loaded=f32(atomicLoad(&corr[patchIndex(i)]))/256.;
   let old=max(0.,last.w-1.);
   let fit=mix(old,loaded,1.-exp(-u.v[46].w*select(10.,32.,loaded>old)));
   normals[display]=vec4<f32>(shown,1.+fit);
   if(m[h+3u]==0u){normals[i]=vec4<f32>(0.);normals[tail]=vec4<f32>(0.);return;}
   let centerScale=normals[displaySlot()+2u*(nverts()+nbodies())+m[h]];
   let sc=centerScale.w;
   let field=u.v[48].x>.5;
   let softness=.13*floppy()+.87*compliance();
   // Estimate the gradient of compression in the one-ring. A crease
   // follows a local maximum of directional shortening, where the two
   // flanks press towards one another. No clock, phase, or body ID.
   let slack=select(0.,1.-smoothstep(.26,.68,sc),field);
   let surfaceStrain=softness>.005||slack>.001;
   let level=u32(u.v[50].w);
   let waveBase=(3u+level)*nverts()+2u*nbodies();
   let oldWave=normals[waveBase+i];
   var around=0.;
   var total=0.;var count=0.;var sumSq=0.;var longest=0.;var shortest=1.;
   var moment=mat3x3<f32>();var sides=vec3<f32>(0.);var crowd=vec3<f32>(0.);
   let radius=sc*bitcast<f32>(m[h+7u]);
   var laplace=vec3<f32>(0.);var ringLength=0.;
   var n=vec3<f32>(0.);
   for(var j=0u;j<cellStart(i);j++){
     let a=m[h+1u]+j*8u;
     if(m[a]==2u){
       let q=dst[m[a+1u]].xyz;let r=dst[m[a+2u]].xyz;let t=dst[m[a+3u]].xyz;
       n+=cross(r-q,t-q);
     }else if(surfaceStrain && m[a]==0u && m[a+7u]==0u){
       let other=select(m[a+2u],m[a+1u],m[a+6u]==1u);
       let len=length(dst[i].xyz-dst[other].xyz);ringLength+=len;around+=normals[waveBase+other].x;let ratio=len/max(1e-8,sc*bitcast<f32>(m[a+5u]));
       // The unpressurised membrane retains more material than the
       // vented core. Measure slack against that longer material length.
       let loss=max(.976-ratio*mix(1.,.56,slack),0.);
       longest=max(longest,ratio);shortest=min(shortest,ratio);
       let dir=(restVector(other)-restVector(i))/max(.00001,bitcast<f32>(m[a+5u]));
       laplace+=dst[other].xyz-dst[i].xyz;
       sides+=dir;crowd+=dir*loss;
       moment+=mat3x3<f32>(dir*dir.x,dir*dir.y,dir*dir.z)*loss;
       sumSq+=loss*loss;total+=loss;count+=1.;
     }
   }
   let nn=n/max(length(n),1e-8);
   let divisor=max(1.,count);
   let rms=sqrt(sumSq/divisor);
   let contrast=smoothstep(.050,.29,longest-shortest);
   let gate=select(softness*smoothstep(.054,.225,rms),slack*(.56+.44*softness)*smoothstep(.028,.185,rms),field);
   // Project shortening onto its high-compression directions. The
   // tensor has no axis sign ambiguity as a folded patch rotates.
   let rawGradient=(crowd-sides*(total/divisor))/max(.0001,total+divisor*.036);
   let tensor=moment*(1./max(total,.0001));
   let energy=dot(tensor[0],tensor[0])+dot(tensor[1],tensor[1])+dot(tensor[2],tensor[2]);
   let focus=smoothstep(.49,.89,energy)*contrast;
   let gradient=mix(rawGradient,tensor*rawGradient*2.6,focus);
   // Geometric displacement is inward. Limit travel by local thickness
   // and couple the release lag to strain, even after contact is gone.
   let span=max(0.,dot(nn,dst[i].xyz-centerScale.xyz));
   let concavity=max(0.,dot(laplace,nn)/divisor);
   var seam=gradient;
   if(field){
     // Track the vented membrane in the same material frame as narrow().
     // Differential compression bends gathers toward the overloaded side.
     let axis=fibre(m[h]);let side=cross(ventNormal(m[h]),axis);
     let local=restVector(i)*sc/max(radius,1e-6);
     let width=select(1.,.51,profile(m[h]).w>.9);
     seam=vec3<f32>(dot(local,side)/width+.38*dot(gradient,side)+.32*(rms-.36),
                    dot(local,axis)+.28*dot(gradient,axis),slack);
   }
   // A travelling compression is driven by changes of directional
   // shortening. Uniform inflation or rolling contributes no impulse.
   // Integrate a damped surface wave on the actual welded edge graph.
   let hdt=u.v[46].w;
   let squeeze=max(0.,rms-.032)*contrast*(1.-slack);
   let onset=select(0.,clamp(squeeze-oldWave.z,-.10,.10),oldWave.w>.5);
   let lap=around/divisor-oldWave.x;
   let velocity=clamp((oldWave.y+hdt*(1120.*lap-260.*oldWave.x)
                  +onset*21.)*exp(-hdt*11.),-3.,3.);
   let wave=clamp(oldWave.x+hdt*velocity,-.075,.075);
   normals[(4u-level)*nverts()+2u*nbodies()+i]=vec4<f32>(wave,velocity,squeeze,1.);
   let localEdge=ringLength/divisor;
   let tuck=min(.132*radius,.30*localEdge);
   let buckle=min(tuck,1.20*concavity+.82*tuck*smoothstep(.025,.16,squeeze));
   // A taut surface must shorten locally before it can buckle.
   let critical=mix(.105,.054,u.v[51].y);
   let pinching=smoothstep(.08,.25,1.-shortest)*smoothstep(.04,.17,longest-shortest);
   let tight=buckle*pinching*softness*contrast*smoothstep(critical,critical+.11,rms)*(1.+.62*focus);
   let relaxed=min(.46*span,.21*radius)*gate*(.65+.35*contrast);
   let previous=normals[tail];
   let limit=mix(tuck,min(.46*span,.21*radius),slack);
   let depth=mix(tight,relaxed,smoothstep(.0,.48,slack));
   let follow=select(1.-exp(-hdt*select(14.,30.,depth>previous.w)),1.,last.w==0.);
   let anchor=select(gradient,vec3<f32>(mix(gradient.xy,seam.xy,smoothstep(.05,.47,slack)),slack),field);
   normals[tail]=vec4<f32>(mix(previous.xyz,anchor,fresh),min(limit,mix(previous.w,depth,follow)));
   var occ=0.;if(m[h+3u]!=0u){let p=dst[i].xyz;let owner=m[h];let count=candidate(owner,0u);for(var k=1u;k<=count;k++){let b=candidate(owner,k);let center=stats[b].center.xyz;let radii=max((stats[b].high.xyz-stats[b].low.xyz)*.5,vec3<f32>(.002));let d=center-p;
     // Reject distant and back-facing occluders before the two length
     // calculations. Every directional radius is bounded by the major axis.
     let cutoff=3.*max(radii.x,max(radii.y,radii.z))+.0121;
     let distance2=dot(d,d);
     if(distance2>cutoff*cutoff||dot(nn,d)<=0.){continue;}
     let dist=max(sqrt(distance2),.001);let facing=max(0.,dot(nn,d/dist));if(facing<.02){continue;}let ray=d/dist;let radius=1./max(length(ray/radii),.001);if(dist>radius*3.+.012){continue;}let gap=max(0.,dist-radius);let influence=radius/(dist+.5*radius);occ+=facing*influence*influence*exp(-gap/max(.008,radius*.6));}}normals[i]=vec4<f32>(nn,clamp(occ*1.55,0.,.8));}
 // Filter normals across the welded physical surface before skinning.
 // Estimate the slope of folds on that surface, never from triangle
 // derivatives. Neighbours read only the completed makeNormals pass.
 @compute @workgroup_size(64) fn shadeSkin(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}
   let h=i*8u;let stride=nverts()+nbodies();
   let outIndex=5u*nverts()+2u*nbodies()+i;
   let base=normals[i];
   if(m[h+3u]==0u){normals[outIndex]=base;return;}
   var avg=vec4<f32>(0.);var slope=vec3<f32>(0.);var total=0.;
   let centre=normals[2u*stride+i].xyz;
   let depth=normals[stride+i].w;
   for(var j=m[h+3u];j<cellStart(i);j++){
     let a=m[h+1u]+8u*j;
     if(m[a]!=0u||m[a+7u]!=0u){continue;}
     let k=select(m[a+2u],m[a+1u],m[a+6u]==1u);
     let peer=normals[k];let weight=smoothstep(.12,.83,dot(base.xyz,peer.xyz));
     let delta=normals[2u*stride+k].xyz-centre;
     let t=delta-base.xyz*dot(delta,base.xyz);
     slope+=t*(weight*(normals[stride+k].w-depth)/max(dot(t,t),1e-9));
     avg+=peer*weight;total+=weight;
   }
   let filtered=mix(base,avg/max(1.,total),.55*smoothstep(.5,2.,total));
   let n=filtered.xyz+cap(slope*(1.65*u.v[51].y/max(1.,total)),.38);
   normals[outIndex]=vec4<f32>(n/max(1e-8,length(n)),filtered.w);
 }
 @compute @workgroup_size(64) fn findEscape(@builtin(global_invocation_id) id:vec3<u32>){
   let a=id.x;if(a>=nbodies()){return;}let p=stats[a].center.xyz;let innerLo=stats[a].low.xyz;let innerHi=stats[a].high.xyz;var shift=vec3<f32>(0.);let radius=length(innerHi-innerLo)*.5;
   for(var b=0u;b<nbodies();b++){if(a==b){continue;}let outerLo=stats[b].low.xyz;let outerHi=stats[b].high.xyz;if(any(innerLo<outerLo-vec3<f32>(.0012))||any(innerHi>outerHi+vec3<f32>(.0012))||radius>length(outerHi-outerLo)*.46){continue;}
     let h=bh(b);let first=m[h+2u];let count=m[h+3u];if(!pointInside(p,first,count,0u)){continue;}var best=1e6;var outward=vec3<f32>(0.);
     for(var j=0u;j<count;j++){let k=first+j*3u;let x=src[m[k]].xyz;let y=src[m[k+1u]].xyz;let z=src[m[k+2u]].xyz;let w=closest(p,x,y,z);let d=x*w.x+y*w.y+z*w.z-p;let d2=dot(d,d);if(d2<best){best=d2;outward=d;}}
     if(best>1e-12){let d=sqrt(best);let escape=outward/d*min(d+radius*.45,max(.003,radius*.55));if(length(escape)>length(shift)){shift=escape;}}
   }stats[a].escape=vec4<f32>(shift,0.);
 }
 @compute @workgroup_size(64) fn applyEscape(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i>=nverts()){return;}let p=src[i];let delta=stats[m[i*8u]].escape.xyz;let next=clamp(p.xyz+delta,-room(),room());prev[i]=vec4<f32>(prev[i].xyz+next-p.xyz,p.w);dst[i]=vec4<f32>(next,p.w);}
 // Save the last accepted mesh before prediction. A body-wide line search checks
 // signed tetrahedral volumes against the proposed mesh and its pressure scale.
 @compute @workgroup_size(64) fn checkpointGel(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}
   let p=src[i];normals[i]=p;
   // Dissipate local stretch rates before prediction. An edge exchanges
   // equal and opposite momentum along its own axis, leaving translation
   // and rigid rotation alone. Read prev before predict overwrites it.
   let h=i*8u;var impulse=vec3<f32>(0.);
   let vi=p.xyz-prev[i].xyz;
   let complianceGain=gelCompliance();
   let available=1.-smoothstep(.9,2.2,normals[transport(m[h])+2u].w);
   let relaxed=normals[incident(i)].w*available*complianceGain;
   for(var j=m[h+3u];j<cellStart(i);j++){
     let a=m[h+1u]+j*8u;if(m[a]!=0u){continue;}
     let k=select(m[a+2u],m[a+1u],m[a+6u]==1u);
     let q=src[k];let d=q.xyz-p.xyz;
     let relative=q.xyz-prev[k].xyz-vi;
     let degree=max(m[h+2u],m[k*8u+2u]);
     let weight=min(.22,6.4/f32(degree))*p.w/max(1e-10,p.w+q.w);
     // Extra axial damping only on the retraced part of a reversal.
     // The paired edge sees the same scalar with opposite orientation.
     let rate=dot(relative,d);
     let past=dot(normals[incident(k)].xyz-normals[incident(i)].xyz,d);
     let reversal=select(0.,min(abs(rate),abs(past))*sign(rate),rate*past<0.);
     // Successive axial steps in the same direction carry a deformation
     // wave. Apply full damping on reversals and under multiple supports.
     let aligned=max(0.,2.*rate*past/max(1e-25,rate*rate+past*past));
     impulse+=d*(weight*(rate*(1.-.80*relaxed*aligned)+select(1.15,1.6,driven()||u.v[48].x>.5)*reversal)/max(1e-12,dot(d,d)));
   }
   // External acceleration inputs already supply node drag. Avoid
   // damping the same rebound twice.
   // Give free shear time to oscillate. Restore dissipation in a
   // compressed patch or near a wall before high frequencies build up.
   let b=m[h];
   let span=(stats[b].high.xyz-stats[b].low.xyz)/(2.*room());
   let packing=smoothstep(.40,.74,max(span.x,max(span.y,span.z)));
   let loaded=max(packing,smoothstep(0.,.75,normals[transport(b)+2u].w));
   // A free cage can ring after an impact. Neighbouring contacts
   // absorb short edge oscillations without applying centre drag.
   let pressure=normals[transport(b)+2u].w;
   let crowd=smoothstep(select(1.,.65,u.v[48].x>1.5),2.25,pressure);
   let gain=1.-select(.84,select(0.,.54,u.v[48].x>1.5),u.v[48].x>.5)*u.v[52].z*(1.-loaded)+.48*crowd;
   let decay=1.-exp(-98.*dt());
   let externalGain=.10-.07*u.v[52].z*(1.-loaded)+.35*crowd;
   // Preserve the integration order of a free external impact. Only
   // redistribute damping once there are multiple supporting patches.
   let steadyField=u.v[48].x>.5&&u.v[48].x<1.5;
   if((driven()||steadyField)&&pressure<=1.){
     dst[i]=vec4<f32>(impulse*decay*select(gain,externalGain,driven()),0.);
     return;
   }
   let factor=decay*select(gain,externalGain,driven());
   // Venting also adds inward velocity. Saturate the strain correction
   // progressively there so the two responses do not reverse one another.
   // The external force stream already provides node drag.
   let budget=select(1.03,.56,driven());
   let bounded=factor*inverseSqrt(sqrt(1.+pow(factor/budget,4.)));
   // Retain full dissipation once a cage spans most of the room.
   // In that state an opposing wall is already limiting the stroke.
   let externalLimit=mix(factor,bounded,crowd);
   let limited=select(mix(bounded,factor,packing),externalLimit,driven());
   dst[i]=vec4<f32>(impulse*select(factor,limited,driven()||u.v[48].x>.5),0.);
 }
 // Repair locally before asking the whole body to shorten its step.
 @compute @workgroup_size(64) fn untangle(@builtin(global_invocation_id) id:vec3<u32>){repairLocal(id.x,false);}
 @compute @workgroup_size(64) fn relieve(@builtin(global_invocation_id) id:vec3<u32>){repairLocal(id.x,true);}
 fn repairLocal(v:u32,extra:bool){
   let i=v;if(i>=nverts()){return;}
   let h=i*8u;let p=src[i];let sc=stats[m[h]].center.w;
   let span=(stats[m[h]].high.xyz-stats[m[h]].low.xyz)/(2.*room());
   // Blend in the tighter floor continuously as the walls close in.
   // The signed-volume safety bound remains independent of this ramp.
   let confined=smoothstep(.72,.98,max(span.z,max(span.x,span.y)));
   if(extra&&confined==0.){dst[i]=p;return;}
   var sum=vec3<f32>(0.);var count=0.;
   for(var j=m[h+3u];j<m[h+2u];j++){
     let a=m[h+1u]+j*8u;
     if(m[a]==0u&&m[a+7u]==0u){
       let other=src[select(m[a+2u],m[a+1u],m[a+6u]==1u)];
       let edge=other.xyz-p.xyz;let len=length(edge);
       let excess=len-1.62*sc*edgeMetric(a,m[h],sc);
       if(excess>0.){
         sum+=edge*(excess/len*p.w/max(1e-8,p.w+other.w));
         count+=1.;
       }
     }
     if(m[a]!=1u){continue;}
     let v0=src[m[a+1u]];let v1=src[m[a+2u]];let v2=src[m[a+3u]];let v3=src[m[a+4u]];
     let x=v1.xyz-v0.xyz;let y=v2.xyz-v0.xyz;let z=v3.xyz-v0.xyz;
     let gz=cross(x,y);let deficit=bitcast<f32>(m[a+5u])*sc*sc*sc*select(1.8,1.8+.48*confined,extra)-dot(gz,z);
     if(deficit<=0.){continue;}
     let gx=cross(y,z);let gy=cross(z,x);let go=-gx-gy-gz;
     // A clamped wall node cannot contribute work along the blocked axis.
     // Redistribute the missing volume over the remaining free coordinates.
     let g0=freeGradient(v0.xyz,go);let g1=freeGradient(v1.xyz,gx);
     let g2=freeGradient(v2.xyz,gy);let g3=freeGradient(v3.xyz,gz);
     let denom=v0.w*dot(g0,g0)+v1.w*dot(g1,g1)+v2.w*dot(g2,g2)+v3.w*dot(g3,g3);
     let slot=m[a+6u];var grad=g0;
     if(slot==1u){grad=g1;}else if(slot==2u){grad=g2;}else if(slot==3u){grad=g3;}
     sum+=grad*(p.w*deficit/max(denom,1e-20));count+=1.;
   }
   let delta=cap(sum/max(count,1.),bitcast<f32>(m[h+7u])*sc*.08);
   dst[i]=vec4<f32>(clamp(p.xyz+delta,-room(),room()),p.w);
 }
 fn trialPos(i:u32,f:f32)->vec3<f32>{return mix(normals[i].xyz,src[i].xyz,f);}
 @compute @workgroup_size(64) fn limitGel(@builtin(global_invocation_id) id:vec3<u32>){checkStrain(id.x,false);}
 @compute @workgroup_size(64) fn localLimit(@builtin(global_invocation_id) id:vec3<u32>){checkStrain(id.x,true);}
 fn checkStrain(vertex:u32,localOnly:bool){
   let v=vertex;if(v>=nverts()){return;}
   let b=m[v*8u];let oldScale=stats[b].rot1.w;let newScale=stats[b].center.w;var accepted=0.;
   var fractions=array<f32,9>(1.,.75,.5,.25,.125,.0625,.03125,.015625,0.);
   for(var trial=0u;trial<9u;trial++){
     let f=fractions[trial];let sc=mix(oldScale,newScale,f);let sc3=sc*sc*sc;var valid=true;
     let vh=v*8u;
       for(var j=m[vh+3u];j<m[vh+2u];j++){let a=m[vh+1u]+j*8u;if(!localOnly&&m[a+6u]!=0u){continue;}
         if(m[a]==0u&&m[a+7u]==0u){
           let edgeVec=trialPos(m[a+2u],f)-trialPos(m[a+1u],f);
           let limit=edgeMetric(a,b,sc)*sc*1.85;
           if(dot(edgeVec,edgeVec)>limit*limit){valid=false;break;}
         }
         if(m[a]!=1u){continue;}
         let p=trialPos(m[a+1u],f);let x=trialPos(m[a+2u],f)-p;let y=trialPos(m[a+3u],f)-p;let z=trialPos(m[a+4u],f)-p;
         let signedVol=dot(x,cross(y,z))/6.;let floorVol=bitcast<f32>(m[a+5u])*sc3*.16;
         if(!(signedVol>=floorVol)){valid=false;break;}
       }

     if(valid){accepted=f;break;}
   }
   if(localOnly){
     let p=src[v];
     // Only the one-ring incident to a failing element gives up motion.
     // Keep translation and contraction, then revalidate the whole mesh.
     let drift=normals[motionSlot(b)].xyz*dt();
     // A clamped drift flattens the wall-facing tets. Defer translation
     // on a vetoed ring to acceptGel, which knows the whole feasible box.
     let base=normals[v].xyz+select(drift,vec3<f32>(0.),stats[b].rot2.w==0.);
     let trial=clamp(mix(base,p.xyz,accepted),-room(),room());
     if(!driven() && accepted<1.){
       // Keep the remaining relative velocity bounded after a local rollback.
       let carry=drift+cap((trial-prev[v].xyz)-drift,dt()*max(.035,bitcast<f32>(m[v*8u+7u])*newScale*3.));
       prev[v]=vec4<f32>(trial-carry,p.w);
     }
     dst[v]=vec4<f32>(trial,p.w);
     return;
   }
   if(accepted<1.){atomicMax(&corr[nverts()*4u+nbodies()+b],i32((1.-accepted)*64.));}
 }
 // Very compressed one-rings can make every fraction of a simultaneous
 // Jacobi step inadmissible. Each affected body owns disjoint vertices.
 // Use its spare output range for a sequential, mass-weighted solve. No
 // extra dispatch, readback, or serial work on normally advancing cages.
 fn freeGradient(x:vec3<f32>,g:vec3<f32>)->vec3<f32>{
   return select(g,vec3<f32>(0.),(abs(x)>=room()-vec3<f32>(1e-6))&(x*g>vec3<f32>(0.)));
 }
 fn moveCell(i:u32,d:vec3<f32>){
   dst[i]=vec4<f32>(clamp(dst[i].xyz+d,-room(),room()),src[i].w);
 }
 fn rescueCage(b:u32,f:f32)->bool{
   let h=bh(b);let start=m[h];let end=start+m[h+1u];
   let sc=mix(stats[b].rot1.w,stats[b].center.w,f);
   for(var i=start;i<end;i++){dst[i]=vec4<f32>(trialPos(i,f),src[i].w);}
   for(var sweep=0u;sweep<9u;sweep++){
     let checking=sweep==8u;
     var changed=false;
     for(var i=start;i<end;i++){
       let v=i*8u;
       for(var j=0u;j<m[v+2u];j++){
         let a=m[v+1u]+j*8u;
         if(m[a+6u]!=0u||m[a]>1u){continue;}
         let ia=m[a+1u];let ib=m[a+2u];
         let p=dst[ia];let q=dst[ib];let x=q.xyz-p.xyz;
         if(m[a]==0u){
           if(m[a+7u]!=0u){continue;}
           let limit=sc*edgeMetric(a,b,sc)*select(1.65,1.85,checking);
           if(dot(x,x)<=limit*limit){continue;}
           if(checking){return false;}
           let g=normalize(x);let ga=freeGradient(p.xyz,g);let gb=freeGradient(q.xyz,-g);
           let l=(length(x)-limit)/max(1e-12,p.w*dot(ga,ga)+q.w*dot(gb,gb));
           moveCell(ia,ga*(l*p.w));moveCell(ib,gb*(l*q.w));changed=true;
           continue;
         }
         let ic=m[a+3u];let id=m[a+4u];let r=dst[ic];let s=dst[id];
         let y=r.xyz-p.xyz;let z=s.xyz-p.xyz;
         let gz=cross(x,y);let vol=dot(gz,z);
         let rest6=6.*bitcast<f32>(m[a+5u])*sc*sc*sc;
         if(vol>=rest6*select(.31,.16,checking)){continue;}
         if(checking){return false;}
         let gx=cross(y,z);let gy=cross(z,x);
         let g0=freeGradient(p.xyz,-gx-gy-gz);
         let g1=freeGradient(q.xyz,gx);let g2=freeGradient(r.xyz,gy);let g3=freeGradient(s.xyz,gz);
         let den=p.w*dot(g0,g0)+q.w*dot(g1,g1)+r.w*dot(g2,g2)+s.w*dot(g3,g3);
         let l=(.32*rest6-vol)/max(den,1e-20);
         moveCell(ia,cap(g0*(p.w*l),.006));moveCell(ib,cap(g1*(q.w*l),.006));
         moveCell(ic,cap(g2*(r.w*l),.006));moveCell(id,cap(g3*(s.w*l),.006));changed=true;
       }
     }
     if(!changed){return true;}
   }
   return false;
 }
 @compute @workgroup_size(64) fn acceptGel(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}let h=bh(b);let first=m[h];let count=m[h+1u];
   let eventBits=u32(atomicLoad(&corr[nverts()*4u+b]));
   let cooldown=max(0.,stats[b].impact.w-dt());
   // Report impacts from either substep to a once-per-frame reader.
   var pulse=select(vec3<f32>(0.),stats[b].impact.xyz,u.v[50].z>.5);var hold=cooldown;
   if(eventBits>0u&&cooldown<=0.){
     let encoded=vec3<u32>((eventBits>>14u)&127u,(eventBits>>7u)&127u,eventBits&127u);
     let normal=normalize(vec3<f32>(encoded)/63.5-vec3<f32>(1.));
     let intensity=f32(eventBits>>21u)/255.;
     let amplitude=select(1.22,.40,driven())*min(2.4,intensity*(.24+u.v[27].z+3.*u.v[27].y))*(.66+.57*compliance());
     pulse=normal*amplitude*smoothstep(.24,1.,u.v[4].y);
     hold=.15;
   }
   stats[b].impact=vec4<f32>(pulse,hold);
   let oldScale=stats[b].rot1.w;let newScale=stats[b].center.w;var accepted=0.;
   accepted=1.-f32(atomicLoad(&corr[nverts()*4u+nbodies()+b]))/64.;
   var repaired=false;
   if(accepted==0.){
     repaired=rescueCage(b,.25);
     if(repaired){accepted=.25;}else{
       repaired=rescueCage(b,.0625);
       if(repaired){accepted=.0625;}
     }
   }
   // Translation does not change signed volumes. Preserve safe centre motion independently.
   var baseline=vec3<f32>(0.);var oldCenter=vec3<f32>(0.);var newCenter=vec3<f32>(0.);var n=0.;var lo=vec3<f32>(1e6);var hi=vec3<f32>(-1e6);
   for(var k=0u;k<count;k++){let i=first+k;var q=trialPos(i,accepted);if(repaired){q=dst[i].xyz;}lo=min(lo,q);hi=max(hi,q);if(m[i*8u+3u]!=0u){oldCenter+=normals[i].xyz;newCenter+=src[i].xyz;baseline+=prev[i].xyz;n+=1.;}}
   let desired=cap((newCenter-oldCenter)/max(n,1.)*(1.-accepted),min(.0025,length(hi-lo)*.045));
   let lower=-room()-lo;let upper=room()-hi;var shift=clamp(desired,min(lower,upper),max(lower,upper));
   // A rejected distortion must never lock a piece at its inflated size.
   // Contract the validated cage and its scale together around the previous
   // centre. This preserves all dimensionless edge and volume bounds.
   var shrink=1.;
   if(accepted<.25){
     // Never deflate a held shape to pay for a rejected distortion.
     shrink=min(1.,newScale/max(.08,mix(oldScale,newScale,accepted)));
   }
   if(!driven()&&u.v[48].x<.5&&accepted<1.&&newScale>oldScale){
     let center=oldCenter/max(n,1.);
     let ratio=mix(1.,newScale/mix(oldScale,newScale,accepted),.32);
     let roomFit=2.*room()/max(hi-lo,vec3<f32>(1e-7));
     shrink=max(1.,min(ratio,min(roomFit.x,min(roomFit.y,roomFit.z))));
     let low=-room()-mix(center,lo,shrink);
     let high=room()-mix(center,hi,shrink);
     shift=clamp(desired,min(low,high),max(low,high));
   }
   normals[transport(b)+1u].w=select(0.,1.,repaired);
   // Compare the accepted velocity with the incoming one. Integrate
   // a damped spring for each loaded axis, using actual centre travel
   // into the contact patch as the compression state. A larger, softer
   // piece has a longer loading interval. Never pull it back to the wall.
   let adr=motionSlot(b);
   let incoming=normals[adr].xy;
   let after=(((newCenter-baseline).xy*accepted/max(n,1.))+shift.xy)*mix(.88,1.,accepted)/dt();
   let previousLoad=normals[adr+1u].zw;
   let inertia=clamp(pow(bodyMass(b),.14)*sqrt(u.v[50].y),.65,1.62);
   // The wall arrests the leading nodes first. Allow the rest of
   // the gel to travel farther before the centre reverses direction.
   let omega=mix(65.,31.,.68*floppy()+.32*compliance())*(1.-.30*deepGel())/inertia;
   let hdt=min(1.1,omega*dt());
   let loss=mix(.86,.00,u.v[50].x);
   var impulse=vec2<f32>(0.);var load=vec2<f32>(0.);
   for(var d=0u;d<2u;d++){
     let code=atomicLoad(&corr[wallIndex(b,d)]);
     var side=select(-1.,1.,code==2);
     if(code==3){continue;}
     if(code==0){
       if(abs(previousLoad[d])<1e-7){continue;}
       side=sign(previousLoad[d]);
       let gap=room()[d]-select(-lo[d],hi[d],side>0.);
       if(gap>abs(previousLoad[d])){continue;}
     }
     let depth=max(0.,side*previousLoad[d]);
     let v=side*incoming[d];
     let observed=side*after[d];
     let speed=max(0.,v);
     if(depth<1e-7&&speed<.005){continue;}
     // Midpoint integration of x'' + 2*zeta*w*x' + w*w*x = 0.
     // Velocity already lost to projection is part of this impulse.
     let delta=-hdt*(omega*depth+(2.*loss+.5*hdt)*v)/(1.+loss*hdt+.25*hdt*hdt);
     let next=min(observed,v+min(0.,delta));
     let strain=clamp(depth+.5*dt()*(v+next),0.,.24*(hi[d]-lo[d]));
     load[d]=side*strain;
     impulse[d]=side*(next-observed);
   }
   // Kinetic friction opposes sliding only while supported. A corner
   // with two loaded axes needs no secondary tangential correction.
   let drag=clamp(u.v[24].x,0.,1.)*.45;
   for(var d=0u;d<2u;d++){
     let t=1u-d;
     if(impulse[t]!=0.){continue;}
     let limit=drag*abs(impulse[d]);
     impulse[t]=-clamp(.25*after[t],-limit,limit);
   }
   normals[adr+1u]=vec4<f32>(impulse*dt(),load);
   if(u.v[48].x>.5){
     let v0=normals[history(b)];
     let v1=cap((newCenter-oldCenter)/(dt()*max(n,1.)),.60);
     normals[history(b)]=vec4<f32>(v0.xy,mix(v0.zw,v1.xy,1.-exp(-dt()*26.)));
   }
   normals[nverts()+b]=vec4<f32>(oldCenter/max(n,1.),min(1.,newScale/max(.08,oldScale)));
   stats[b].escape=vec4<f32>(shift,shrink);
   stats[b].center=vec4<f32>(oldCenter/max(n,1.),mix(oldScale,newScale,accepted)*shrink);
   stats[b].rot2.w=accepted;
 }
 @compute @workgroup_size(64) fn applyGel(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}let p=src[i];let f=stats[m[i*8u]].rot2.w;
   let body=stats[m[i*8u]];
   var trial=trialPos(i,f);
   if(normals[transport(m[i*8u])+1u].w>.5){trial=dst[i].xyz;}
   let q=mix(body.center.xyz,trial,body.escape.w)+body.escape.xyz;
   let r=q-body.center.xyz;
   // Subtract imposed growth even on a shortened step.
   let retained=(trial-mix(normals[i].xyz,prev[i].xyz,f)+body.escape.xyz)*mix(.88,1.,f);
   // Spread the impulse through the impacted side first. The zero-
   // mean displacement about the centre lets the trailing mass catch up.
   let rebound=normals[motionSlot(m[i*8u])+1u].xy;
   let radius=max(vec2<f32>(.0001),.5*(body.high.xy-body.low.xy));
   let bias=clamp(-sign(rebound)*r.xy/radius,vec2<f32>(-1.),vec2<f32>(1.));
   // A sharp impact reaches the wall-facing side first. Scale by the
   // actual impulse per radius, so sustained contact cannot drive a pulse.
   let impact=smoothstep(.35,2.,length(rebound/radius)/dt());
   let response=rebound*(vec2<f32>(1.)+(.04+.12*floppy()+.28*compliance()+.30*u.v[52].z*impact*select(1.,0.,u.v[48].x>.5))*bias);
   prev[i]=vec4<f32>(q-retained-vec3<f32>(response,0.),p.w);
   dst[i]=vec4<f32>(q,p.w);
 }
 // Project relative velocities separately from positional overlap. Pressure
 // work is bounded by the actual radius change. A stationary overlap has
 // no kinetic energy to release. Equal and opposite impulses share a single
 // patch normal even when the two surfaces have very different tessellation.
 fn meanVelocity(b:u32)->vec3<f32>{
   let h=bh(b);var momentum=vec3<f32>(0.);var mass=0.;
   for(var j=0u;j<m[h+1u];j++){
     let i=m[h]+j;let q=src[i];if(q.w<=0.){continue;}
     momentum+=(q.xyz-prev[i].xyz)/q.w;mass+=1./q.w;
   }
   return momentum/max(1e-10,dt()*mass);
 }
 @compute @workgroup_size(64) fn freeMotion(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   normals[transport(b)]=vec4<f32>(meanVelocity(b),0.);
 }
 @compute @workgroup_size(64) fn degree(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   // The guard has finished with the old centre. Reuse its slot for
   // the velocity change that the accepted surface corrections produced.
   let bounds=stats[b];
   let extent=max(.001,length(bounds.high.xyz-bounds.low.xyz));
   normals[nverts()+b]=vec4<f32>(meanVelocity(b),extent);
   // Use growth that survived contact recovery, never the pump request.
   // Feed a restricted stroke back into the inlet. A rejected pose
   // must not keep winding up the next push. Release smoothly, using
   // the accepted change in log radius in the pump's own units.
   if(!driven()&&stats[b].rot2.w<1.){
     let flow=normals[history(b)].x;
     if(flow>0.){
       let actual=log(max(.08,stats[b].center.w)/max(.08,stats[b].rot1.w))/dt();
       normals[history(b)].x=mix(flow,clamp(actual,0.,flow),1.-exp(-24.*dt()));
     }
   }
   let size=bitcast<f32>(m[8u*m[bh(b)]+7u]);
   normals[transport(b)].w=clamp((stats[b].center.w-stats[b].rot1.w)*size/dt(),0.,.65);
   var count=0.;
   for(var j=0u;j<nbodies();j++){
     count+=smoothstep(0.,640.,length(patchVector(b,j)));
   }
   // Measure shortening in the rotating material frame. The guard
   // has consumed the checkpoint, so reuse two slots per cage.
   let h=bh(b);
   var diag=vec3<f32>(0.);var off=vec3<f32>(0.);var weight=0.;
   if(count>0.){
     for(var k=0u;k<m[h+1u];k++){
       let i=m[h]+k;if(m[8u*i+3u]==0u){continue;}
       let r=materialRest(i,b,bounds.center.w)*bounds.center.w;
       let fit=bounds.rot0.xyz*r.x+bounds.rot1.xyz*r.y+bounds.rot2.xyz*r.z;
       let q=src[i].xyz-bounds.center.xyz;
       diag+=fit*fit-q*q;
       off+=fit*fit.yzx-q*q.yzx;
       weight+=length(fit);
     }
   }
   normals[m[h]]=vec4<f32>(diag/max(1e-6,weight),0.);
   normals[m[h]+1u]=vec4<f32>(off/max(1e-6,weight),0.);
   // Rapid cursor inflation can move the support patch to another
   // face on successive steps. Let its damping decay over 45 ms.
   let slot=transport(b)+2u;
   let hold=select(normals[slot].w*exp(-dt()*22.),0.,driven()||u.v[48].x>.5);
   normals[slot].w=max(count,hold);
 }
 fn shortening(b:u32,n:vec3<f32>)->f32{
   let i=m[bh(b)];
   return max(0.,dot(n*n,normals[i].xyz)+2.*dot(n*n.yzx,normals[i+1u].xyz));
 }
 // Project the available travel onto the actual contact normal. A cage
 // resting against a depth plane can still yield to a sideways impact.
 fn unbacked(b:u32,n:vec3<f32>,extent:f32)->f32{
   let gap=select(room()+stats[b].low.xyz,room()-stats[b].high.xyz,n>vec3<f32>(0.));
   let freedom=smoothstep(vec3<f32>(.06*extent),vec3<f32>(.20*extent),gap);
   return dot(n*n,freedom);
 }
 fn exchange(b:u32,phase:u32){
   if(b>=nbodies()){return;}
   let start=normals[transport(b)];
   let v=normals[transport(b)+phase].xyz;
   let mass=bodyMass(b);
   var change=vec3<f32>(0.);
   // Store the symmetric normal impulse tensor separately from the net
   // change in centre velocity. Opposed pushes add here instead of cancelling.
   // Reuse the guard checkpoint after degree's two shortening slots.
   let slot=m[bh(b)]+2u;
   var diag=vec3<f32>(0.);var off=vec3<f32>(0.);
   if(phase==1u){diag=normals[slot].xyz;off=normals[slot+1u].xyz;}
   let relaxation=mix(.88,.75,floppy());
   for(var other=0u;other<nbodies();other++){
     if(b==other){continue;}
     let manifold=patchVector(b,other);let magnitude=length(manifold);
     if(magnitude<1.){continue;}
     let n=manifold/magnitude;
     let peer=normals[transport(other)];
     let dv=v-normals[transport(other)+phase].xyz;
     let rel=dot(dv,n);
     let closing=max(0.,-dot(start.xyz-peer.xyz,n));
     let restitution=min(.85,u.v[27].y+(.56-.14*floppy())*u.v[27].z);
     let separating=closing*restitution*smoothstep(.008,.085,closing)
                   +min(.48,(start.w+peer.w)*(.40+.47*u.v[25].w));
     // The centres can keep approaching while the shared face is
     // already at rest. Transfer only the impulse the cages can carry,
     // transitioning to restitution as relative closing speed vanishes.
     let a=normals[nverts()+b];
     let z=normals[nverts()+other];
     let projected=dot((a.xyz-start.xyz)-(z.xyz-peer.xyz),n);
     // A plane can carry some of the load. Do not send its reaction
     // back as a second impact. Opposed faces share the available yield.
     let degreeMax=max(1.,max(normals[transport(b)+2u].w,normals[transport(other)+2u].w));
     let m2=bodyMass(other);
     let free=(m2*unbacked(b,n,a.w)+mass*unbacked(other,-n,z.w))/(mass+m2);
     // Blend over the full gel range so softer materials spend more
     // of their incident momentum on shared compression before rebound.
     let softness=.42+.22*floppy()+.21*compliance()+.08*u.v[52].z;
     let give=gelCompliance();
     // For very soft gels let the contacting surface stop ahead of
     // the centre of mass. Use the smaller cage to limit joint travel.
     let strain=shortening(b,n)+shortening(other,n);
     let depth=strain/max(.001,min(a.w,z.w));
     // Pair-symmetric stroke. Retain some give with a second contact,
     // then progressively restore the normal impulse in a tight pack.
     let gel=deepGel()*free;
     let cushion=strokeReserve()*u.v[52].z*u.v[52].z*(1.-smoothstep(.047+.052*gel,.108+.085*gel,depth))
                    *(1.-smoothstep(1.,1.8+1.25*gel,degreeMax))
                    *(1.-smoothstep(.28+.27*gel,.41+.46*gel,closing));
     let soft=(softness+.042*give+.024*cushion)*free*inverseSqrt(mix(degreeMax,1.,.115*give));
     let elastic=dot(start.xyz-peer.xyz,n)+clamp(projected,0.,.45)*(.66-.165*give-.27*cushion);
     // During inflation the inlet is already doing work. Recover
     // the stored squeeze progressively as the pump levels off.
     let rested=1.-smoothstep(.002,.035,start.w+peer.w);
     // Stiffer pieces store the same energy in a shorter stroke.
     // Return it sooner, with viscosity opposing the unloading rate.
     let elasticRate=400.+3600.*(1.-u.v[4].y)*(1.-u.v[4].x);
     // Allow a longer stroke at small strain, then unload progressively
     // before the membrane reaches the large-strain safety constraints.
     let unload=mix(1.,.69+.81*smoothstep(.025,.104,depth),give)*(1.-.62*cushion);
     let rebound=min(.16,dt()*elasticRate*strain*unload)*rested;
     let targetSpeed=mix(separating,elastic+rebound,soft);
     let normalStep=max(0.,targetSpeed-rel);
     let tangent=dv-rel*n;
     let impulse=n*normalStep-cap(tangent,u.v[24].x*normalStep);
     let share=(m2/(mass+m2))*smoothstep(0.,640.,magnitude)/degreeMax;
     change+=impulse*share;
     // Only accepted normal impulse contributes. Sliding friction has
     // its own tangential response and must not create axial compression.
     // Slowly advancing contact patches have time to push material
     // laterally. At higher speeds the trailing mass supplies this lag.
     // A mismatch in inertia concentrates existing strain on the
     // lighter side. Limit the shared lateral mode for that pair.
     let balance=smoothstep(.4,.92,min(mass,m2)/max(mass,m2));
     let spread=1.+.86*cushion*balance*(1.-smoothstep(.09,.21,closing+start.w+peer.w));
     let load=min(normalStep,closing+start.w+peer.w)*share*relaxation*spread;
     diag+=load*n*n;off+=load*n*n.yzx;
   }
   normals[slot]=vec4<f32>(diag,0.);normals[slot+1u]=vec4<f32>(off,0.);
   let k=transport(b)+phase+1u;
   normals[k].x=v.x+change.x*relaxation;
   normals[k].y=v.y+change.y*relaxation;
   normals[k].z=v.z+change.z*relaxation;
 }
 @compute @workgroup_size(64) fn transferStart(@builtin(global_invocation_id) id:vec3<u32>){exchange(id.x,0u);}
 @compute @workgroup_size(64) fn transferEnd(@builtin(global_invocation_id) id:vec3<u32>){exchange(id.x,1u);}
 @compute @workgroup_size(64) fn momentum(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   let h=bh(b);let measured=normals[nverts()+b].xyz;
   let next=normals[transport(b)+2u].xyz;
   let wall=normals[motionSlot(b)+1u];
   var delta=next-measured;
   // Cyclic pressure must be able to pull a shape away from its
   // support even while the previous compression is unloading.
   let cyclic=u.v[48].x>1.5;
   if(cyclic){
     for(var d=0u;d<2u;d++){
       // Preserve separation and rolling along a wall. Friction on the
       // tangent is not evidence of a second wall blocking that axis.
       let code=atomicLoad(&corr[wallIndex(b,d)]);
       let side=select(sign(wall[d+2u]),select(-1.,1.,code==2),code!=0);
       if(code==3||side*delta[d]>0.){delta[d]=0.;}
     }
     if((delta.z<0.&&stats[b].low.z<=-room().z+.00001)||(delta.z>0.&&stats[b].high.z>=room().z-.00001)){delta.z=0.;}
   }else{
     for(var d=0u;d<2u;d++){
       if(atomicLoad(&corr[wallIndex(b,d)])!=0||abs(wall[d])+abs(wall[d+2u])>1e-7){delta[d]=0.;}
     }
     if(stats[b].low.z<=-room().z+.00001||stats[b].high.z>=room().z-.00001){delta.z=0.;}
   }
   let adjust=cap(delta,2.5)*dt();
   // The pressure actuator supplies only the prescribed growth. Dissipate
   // residual contact energy in the material frame, not its centre travel.
   let activity=smoothstep(.0,1.,normals[transport(b)+2u].w);
   // Autonomous cycles and external forces supply their own damping.
   let cluster=smoothstep(select(1.,.58,u.v[48].x>1.5),2.2,normals[transport(b)+2u].w);
   let rate=select(16.,0.,driven()||u.v[48].x>1.5)+cluster*select(28.,17.,driven()||u.v[48].x>.5);
   let contactDrag=activity*(1.-exp(-dt()*rate));
   // Incompressible part of the impulse. Displace material sideways
   // along free axes and leave isotropic pressure to the volume solve.
   let stress=normals[m[h]+2u].xyz;let shearLoad=normals[m[h]+3u].xyz;
   let total=stress.x+stress.y+stress.z;
   let dev=stress-vec3<f32>(total/3.);
   let load=mat3x3<f32>(vec3<f32>(dev.x,shearLoad.x,shearLoad.z),
     vec3<f32>(shearLoad.x,dev.y,shearLoad.y),vec3<f32>(shearLoad.z,shearLoad.y,dev.z));
   let span=max(.003,length(stats[b].high.xyz-stats[b].low.xyz)*.58);
   let gain=dt()*gelCompliance()*(.42+.56*u.v[52].z)*smoothstep(.005,.08,total/span);
   // Transfer an impact into a trace-free squeeze about the mass
   // centre. Only accepted impulses can excite it. Limit strain per
   // second and leave room for recovery in crowded contact patches.
   let extra=deepGel()*roomForFlow(b)*(1.-.75*cluster);
   let rateWeight=1.-smoothstep(.45,1.75,total/span);
   let stroke=load*(gain*(1.+(.82+.70*rateWeight)*extra)/max(span,total*(.67+.17*extra)));
   // Fit the angular displacement about the mass centre in one
   // reduction. The covariance is centred before inversion. Only the
   // residual strain velocity should be damped during a rolling contact.
   let origin=stats[b].center.xyz;
   var mean=vec3<f32>(0.);var mass=0.;
   var diag=vec3<f32>(0.);var off=vec3<f32>(0.);var spin=vec3<f32>(0.);
   var rotation=vec3<f32>(0.);var twist=vec3<f32>(0.);
   // Orthogonal velocity modes of the current mass distribution. Preserve
   // coherent squeeze and sideways flow, damp local chatter separately.
   var moment=mat3x3<f32>();
   var affine=mat3x3<f32>();
   var dilation=0.;
   // A fixed-pressure field already preserves the fitted angular step
   // in prediction. It has no extra decay from the automatic cycle.
   let rolling=cyclic||u.v[48].x<.5;
   if(contactDrag>0.||total>0.){
     for(var j=0u;j<m[h+1u];j++){
       let i=m[h]+j;let q=src[i];if(q.w<=0.){continue;}
       let r=q.xyz-origin;let weight=1./q.w;
       mean+=r*weight;mass+=weight;
       diag+=(vec3<f32>(dot(r,r))-r*r)*weight;off-=r.xyz*r.yzx*weight;
       let dv=(q.xyz-prev[i].xyz-measured*dt())*weight;
       spin+=cross(r,dv);
       moment+=mat3x3<f32>(dv*r.x,dv*r.y,dv*r.z);
     }
     mean/=max(mass,1e-10);
     diag-=(vec3<f32>(dot(mean,mean))-mean*mean)*mass;off+=mean.xyz*mean.yzx*mass;
     // I = tr(C) Id - C. Reconstruct C from the inertia tensor, then
     // fit local velocity by least squares. A ridge guards thin shells.
     let trace=max(1e-12,.5*(diag.x+diag.y+diag.z));
     let c=vec3<f32>(trace*1.004)-diag;
     let cx=vec3<f32>(c.x,-off.x,-off.z);
     let cy=vec3<f32>(-off.x,c.y,-off.y);
     let cz=vec3<f32>(-off.z,-off.y,c.z);
     let cof=mat3x3<f32>(cross(cy,cz),cross(cz,cx),cross(cx,cy));
     affine=moment*(cof*(1./max(1e-30,dot(cx,cof[0]))));
     dilation=(moment[0].x+moment[1].y+moment[2].z)/trace;
     diag+=vec3<f32>(max(1e-10,.004*(diag.x+diag.y+diag.z)));
     let x=vec3<f32>(diag.x,off.x,off.z);
     let y=vec3<f32>(off.x,diag.y,off.y);
     let z=vec3<f32>(off.z,off.y,diag.z);
     let inv=mat3x3<f32>(cross(y,z),cross(z,x),cross(x,y));
     let det=max(1e-24,dot(x,inv[0]));
     rotation=cap(inv*spin/det,6.*dt());
     // Remove the angular component of the new strain mode. Even
     // symmetric stress can otherwise spin an asymmetric mass distribution.
     let torque=cross(cx,stroke[0])+cross(cy,stroke[1])+cross(cz,stroke[2]);
     twist=inv*torque/det;
   }

   let retain=gelCompliance()*(.84-.56*cluster)*roomForFlow(b);
   for(var j=0u;j<m[h+1u];j++){
     let i=m[h]+j;
     let residual=src[i].xyz-prev[i].xyz-measured*dt();
     let offset=src[i].xyz-origin-mean;
     let spinStep=cross(rotation,offset);
     // Inflation and spin each have a separate response. Exclude them
     // from the shear term so held pressure cannot drive a new wobble.
     let shear=affine*offset-spinStep-dilation*offset;
     let deformation=residual-spinStep*select(0.,select(.9-.60*cluster,1.,cyclic),rolling)-shear*retain;
     prev[i]=vec4<f32>(prev[i].xyz+contactDrag*deformation-adjust+stroke*offset-cross(twist,offset),prev[i].w);
   }
 }
 @compute @workgroup_size(64) fn transmit(@builtin(global_invocation_id) id:vec3<u32>){
   let b=id.x;if(b>=nbodies()){return;}
   let h=bh(b);var sum=vec3<f32>(0.);var n=0.;
   for(var k=0u;k<m[h+1u];k++){
     let d=contactLoad(m[h]+k);sum+=d;n+=smoothstep(0.,max(.000001,.08*u.v[4].w),length(d));
   }
   let pushOffset=cap(sum/max(3.,n),u.v[4].w)*((.12+.36*u.v[51].w)*u.v[25].w);
   stats[b].escape=vec4<f32>(pushOffset,1.);
 }
 @compute @workgroup_size(64) fn applyContacts(@builtin(global_invocation_id) id:vec3<u32>){
   let i=id.x;if(i>=nverts()){return;}let k=i*4u;let p=src[i];let n=f32(atomicLoad(&corr[k+3u]));
   let d=vec3<f32>(f32(atomicLoad(&corr[k])),f32(atomicLoad(&corr[k+1u])),f32(atomicLoad(&corr[k+2u])))/1000000.;
   dst[i]=vec4<f32>(clamp(p.xyz+stats[m[i*8u]].escape.xyz+cap(d/max(1.,n*(.55/256.)),clamp(length(stats[m[i*8u]].high.xyz-stats[m[i*8u]].low.xyz)*.13,.0004,.026)),-room(),room()),p.w);
 }
 `;
 const renderCode=`
 struct Params{v:array<vec4<f32>,54>};
 @group(0) @binding(0) var<uniform> u:Params;
 @group(0) @binding(1) var<storage,read> pos:array<vec4<f32>>;
 @group(0) @binding(2) var<storage,read> m:array<u32>;
 @group(0) @binding(3) var<storage,read> normals:array<vec4<f32>>;
 struct VOut{@builtin(position) clip:vec4<f32>,@location(0) normal:vec3<f32>,@location(1) rest:vec3<f32>,@location(2) color:vec3<f32>,@location(3) @interpolate(flat) pattern:u32,@location(4) ao:f32,@location(5) accent:vec3<f32>,@location(6) world:vec3<f32>,@location(7) tuck:vec4<f32>};
 // Restrict the pressure-field fold to a narrow range of compression.
 // For other skins the measured local concavity sets the full depth.
 fn foldsAt(t:vec4<f32>)->f32{
   if(u.v[48].x<.5){return t.w/(1.+8.*dot(t.xyz,t.xyz));}
   // A long fold in the slack face, shorter gathers tapering into the rim.
   let x=t.y;let y=t.x;
   let d=y+.12*x*x-.05*x;
   let a=y-.46+.24*x;let b=y+.52+.18*x;
   let l=x-.54;let r=x+.56;
   let g=y-.31-.23*x*x;let h=y+.34+.12*x*x;
   let gather=.48/(1.+132.*g*g+9.*r*r)+.42/(1.+145.*h*h+8.*l*l);
   let vented=gather+.88/(1.+48.*d*d)+.78/(1.+76.*a*a+4.*l*l)+.75/(1.+84.*b*b+4.*r*r);
   return t.w*mix(1./(1.+10.*dot(t.xy,t.xy)),vented,smoothstep(.05,.47,t.z));
 }
 @vertex fn vertexMain(@builtin(vertex_index) i:u32)->VOut{
   let h=m[u32(u.v[0].x)*8u+u32(u.v[0].y)*21u+1u]+i*3u;let body=m[h];let b=u32(u.v[0].x)*8u+body*8u;let start=m[u32(u.v[0].x)*8u+u32(u.v[0].y)*21u+2u]+m[h+1u];let count=m[h+2u];var p=vec3<f32>(0.);var n=vec3<f32>(0.);var rest=vec3<f32>(0.);var ao=0.;
   let tail=u32(u.v[0].x)+u32(u.v[0].y);var tuck=vec4<f32>(0.);var travelling=0.;var plane=0.;var axis=vec3<f32>(0.);var load=0.;
   for(var j=0u;j<count;j++){let k=start+j*2u;let v=m[b]+m[k];let w=bitcast<f32>(m[k+1u]);
     let node=normals[2u*tail+v];
     // Weighted tangent planes recover curvature lost in subdivision.
     // Use the same smooth basis on both sides of every cage edge.
     let vn=normals[v].xyz;
     axis+=vn*w;plane+=dot(vn,node.xyz)*w;
     load+=max(0.,node.w-1.)*w;
     p+=node.xyz*w;let shading=normals[5u*u32(u.v[0].x)+2u*u32(u.v[0].y)+v];n+=shading.xyz*w;ao+=shading.w*w;tuck+=normals[tail+v]*w;
     let wave=normals[(4u-u32(u.v[50].w))*u32(u.v[0].x)+2u*u32(u.v[0].y)+v];
     travelling+=w*wave.x;let mh=m[u32(u.v[0].x)*8u+u32(u.v[0].y)*21u+3u]+v*3u;rest+=vec3<f32>(bitcast<f32>(m[mh]),bitcast<f32>(m[mh+1u]),bitcast<f32>(m[mh+2u]))*w;}
   let contactFit=smoothstep(.03,.7,load);
   let radius=bitcast<f32>(m[m[b]*8u+7u]);
   // Ease the tangent-plane correction through concavities and
   // high curvature without a hard change in slope at either bound.
   let offset=.39*(plane-dot(axis,p));
   let width=max(.018*radius,1e-7);
   let rise=clamp(offset+width,0.,2.*width);
   let positive=max(0.,offset-width)+rise*rise/(4.*width);
   let knee=clamp(positive-.26*radius,0.,.1*radius);
   let extent=min(positive,.36*radius)-knee*knee/max(.2*radius,1e-7);
   let recovery=extent*smoothstep(.33,.76,length(axis))*(.72+.28*contactFit);
   // Ease the curvature offset into wall clearance instead of cutting
   // the recovered surface off at the viewport.
   let shift=axis*(recovery/max(1e-6,length(axis)));
   let space=max(vec3<f32>(0.),u.v[1].xyz-sign(shift)*p);
   let t=abs(shift)/max(space,vec3<f32>(1e-7));
   p+=shift*inverseSqrt(vec3<f32>(1.)+t*t);
   var o:VOut;
   o.normal=n/max(length(n),1e-8);o.rest=rest;o.ao=ao;o.world=p;

   // An impact trough can release an existing fold but cannot push
   // the display skin through the collider. Fade on a slack face.
   let waveDepth=travelling*bitcast<f32>(m[m[b]*8u+7u])*select(.56,.32,u.v[48].x>.5)
                    *(.12*u.v[4].y+.88*u.v[49].x);
   tuck.w=(tuck.w+clamp(waveDepth,-.55*tuck.w,.32*tuck.w))*u.v[51].y*1.16;
   o.tuck=tuck;
   p-=o.normal*foldsAt(tuck)*(1.-.78*contactFit);
   // Round the approach to the common plane so a glancing contact
   // stays continuous. The offset always remains on this body's side.
   var flat=vec3<f32>(0.);
   let limitStart=8u*u32(u.v[0].x)+5u*u32(u.v[0].y)+12u*body;
   let band=max(1e-6,min(.014*radius,.44*u.v[4].w));
   // Blend shading across a wider strip than the geometric clearance.
   // A subpixel clearance would snap an entire row of normals at once.
   let feather=max(band,.044*radius);
   if(u.v[0].y>1.){
     // Intersect the ray from the filtered centre with all half-spaces.
     // Sequential normal projections can undo an earlier correction.
     let centre=normals[8u*u32(u.v[0].x)+4u*u32(u.v[0].y)+body].xyz;
     let ray=p-centre;
     var fraction=0.;
     for(var j=0u;j<12u;j++){
       let limit=normals[limitStart+j];if(dot(limit.xyz,limit.xyz)<.5){break;}
       let over=dot(p,limit.xyz)-limit.w+.04*band;
       if(over<=-feather){continue;}
       flat+=limit.xyz*smoothstep(-feather,feather*2.,over);
       if(over<=-band){continue;}
       let ramp=clamp(over+band,0.,2.*band);
       let inset=max(0.,over-band)+ramp*ramp/(4.*band);
       fraction=max(fraction,inset/max(1e-7,dot(ray,limit.xyz)));
     }
     p-=ray*min(1.,fraction);
   }
   let facing=o.normal+flat*1.6;
   o.normal=facing/max(1e-7,length(facing));p=clamp(p,-u.v[1].xyz,u.v[1].xyz);o.world=p;
   o.clip=vec4<f32>(p.x/u.v[1].x,p.y/u.v[1].y,.5-p.z/(max(.02,u.v[1].z)*2.2),1.);
   o.color=vec3<f32>(bitcast<f32>(m[b+4u]),bitcast<f32>(m[b+5u]),bitcast<f32>(m[b+6u]));o.pattern=m[b+7u];let ah=m[u32(u.v[0].x)*8u+u32(u.v[0].y)*21u+4u]+body*3u;o.accent=vec3<f32>(bitcast<f32>(m[ah]),bitcast<f32>(m[ah+1u]),bitcast<f32>(m[ah+2u]));return o;
 }
 fn hash(p:vec3<f32>)->f32{return fract(sin(dot(p,vec3<f32>(127.1,311.7,74.7)))*43758.5453);}
 fn softbox(r:vec3<f32>,d:vec3<f32>,w:f32,h:f32)->f32{let z=normalize(d);var x=cross(vec3<f32>(0.,1.,0.),z);if(length(x)<.001){x=cross(vec3<f32>(1.,0.,0.),z);}x=normalize(x);let y=cross(z,x);let front=max(.001,dot(r,z));let uv=abs(vec2<f32>(dot(r,x),dot(r,y))/front);return smoothstep(.0,.15,front)*(1.-smoothstep(w,w+.18,uv.x))*(1.-smoothstep(h,h+.15,uv.y));}
 fn fresnelSchlick(cosTheta:f32,f0:vec3<f32>)->vec3<f32>{return f0+(vec3<f32>(1.)-f0)*pow(1.-clamp(cosTheta,0.,1.),5.);}
 fn distributionGGX(nh:f32,rough:f32)->f32{let a=max(.045,rough);let a2=a*a*a*a;let d=nh*nh*(a2-1.)+1.;return a2/max(3.14159265*d*d,.00001);}
 fn geometrySchlick(nv:f32,rough:f32)->f32{let k=(rough+1.)*(rough+1.)/8.;return nv/max(nv*(1.-k)+k,.0001);}
 fn evaluateLight(n:vec3<f32>,v:vec3<f32>,l:vec3<f32>,albedo:vec3<f32>,f0:vec3<f32>,rough:f32,metal:f32,radiance:vec3<f32>)->vec3<f32>{
   let nl=max(dot(n,l),0.);let nv=max(dot(n,v),.001);if(nl<=0.){return vec3<f32>(0.);}
   let h=normalize(v+l);let f=fresnelSchlick(max(dot(h,v),0.),f0);let d=distributionGGX(max(dot(n,h),0.),rough);let g=geometrySchlick(nv,rough)*geometrySchlick(nl,rough);let spec=d*g*f/max(4.*nv*nl,.0001);let kd=(vec3<f32>(1.)-f)*(1.-metal);let diffuse=kd*albedo/3.14159265;return (diffuse+spec)*radiance*nl;
 }
 fn aces(x:vec3<f32>)->vec3<f32>{return clamp((x*(2.51*x+vec3<f32>(.03)))/(x*(2.43*x+vec3<f32>(.59))+vec3<f32>(.14)),vec3<f32>(0.),vec3<f32>(1.));}
 @fragment fn fragmentMain(i:VOut)->@location(0) vec4<f32>{
   let high=u.v[26].y>.5;var n=normalize(i.normal);
   // Compute the continuous height gradient on the undeformed skin
   // instead of faceting the highlight along subdivision triangle edges.
   let height=foldsAt(i.tuck);
   let tuck=smoothstep(.0001,.004,height);
   let pixel=max(.0002,length(fwidth(i.rest)));
   let field=u.v[48].x>.5;
   let creaseFade=1.-smoothstep(.10,.34,pixel);
   // Widen subpixel highlights instead of letting them sparkle.
   let footprint=min(.12,dot(fwidth(n),fwidth(n))*.28);
   let v=normalize(vec3<f32>(0.,0.,2.4)-i.world);let mode=u32(u.v[2].w);
   var keyDir=normalize(vec3<f32>(-.55,.78,1.));var fillDir=normalize(vec3<f32>(.85,.12,.65));var rimDir=normalize(vec3<f32>(.25,-.72,.58));
   var keyColor=vec3<f32>(1.,.91,.82);var fillColor=vec3<f32>(.53,.70,1.);var rimColor=vec3<f32>(1.,.82,.88);
   var keyPower=2.65;var fillPower=.85;var rimPower=.55;var ambientPower=.48;var envPower=.82;var exposure=1.;
   var sky=vec3<f32>(.58,.68,.86);var ground=vec3<f32>(.105,.078,.12);var metallic=.025;
   switch mode{
     case 1u:{keyPower=2.15;fillPower=1.25;rimPower=.48;ambientPower=.68;envPower=.90;sky=vec3<f32>(.76,.79,.86);ground=vec3<f32>(.19,.16,.16);keyColor=vec3<f32>(1.,.96,.89);fillColor=vec3<f32>(.72,.82,1.);}
     case 2u:{keyDir=normalize(vec3<f32>(-.9,.55,.8));keyPower=4.2;fillPower=.24;rimPower=1.45;ambientPower=.18;envPower=.58;sky=vec3<f32>(.34,.40,.55);ground=vec3<f32>(.045,.035,.055);}
     case 3u:{keyDir=normalize(vec3<f32>(-.5,1.,.9));fillDir=normalize(vec3<f32>(1.,.35,.85));keyPower=2.8;fillPower=1.45;rimPower=1.05;ambientPower=.38;envPower=1.35;keyColor=vec3<f32>(1.,.96,.88);fillColor=vec3<f32>(.66,.82,1.);}
     case 4u:{keyDir=normalize(vec3<f32>(-.8,.75,.9));fillDir=normalize(vec3<f32>(.8,.15,.9));rimDir=normalize(vec3<f32>(.95,-.35,.72));keyPower=1.75;fillPower=.38;rimPower=3.0;ambientPower=.25;envPower=1.05;rimColor=vec3<f32>(.86,.92,1.);}
     case 5u:{keyPower=2.35;fillPower=.12;rimPower=.48;ambientPower=.105;envPower=.42;exposure=.90;sky=vec3<f32>(.25,.28,.38);ground=vec3<f32>(.025,.022,.035);keyColor=vec3<f32>(1.,.79,.62);}
     case 6u:{keyPower=3.5;fillPower=1.8;rimPower=2.0;ambientPower=.38;envPower=1.48;metallic=.36;keyColor=vec3<f32>(1.,1.,1.);fillColor=vec3<f32>(.56,.78,1.);rimColor=vec3<f32>(1.,.62,.82);}
     default:{}
   }
   let detail=u.v[26].x;let p=i.rest;var c=i.color;let accent=i.accent;
   // Surface prints use rest-space phases and a pixel footprint. Periodic
   // marks fade before their wavelength falls below two screen pixels.

   let phase=p.y*12.+1.55*sin(3.1*p.x+2.4*p.z)+.48*sin(5.7*p.z-2.*p.x);
   let curl=sin(p.x*4.+p.z*3.)+cos(p.y*5.-p.x*1.7)+.65*sin(p.z*5.6-p.y*2.);
   let waves=sin(phase);
   let silk=sin(phase*4.+curl*2.)*(1.-smoothstep(.025,.083,pixel));
   let edge=clamp(pixel*6.,.018,.82);
   let q=p*5.8;let cell=floor(q);let spot=length(fract(q)-vec3<f32>(.5));
   let dots=(1.-smoothstep(.228-edge*.55,.228+edge*.55,spot))*(1.-smoothstep(.07,.18,pixel));
   let fleck=length(fract(p*14.)-vec3<f32>(.5));
   let sparkle=(1.-smoothstep(.16-edge,.16+edge,fleck))*(1.-smoothstep(.026,.081,pixel));
   let vein=sin(4.2*curl+sin(phase*.7));
   let pearl=.5+.5*cos(4.4*dot(n,v)+1.7*curl);
   let plaid=sin(13.*p.x+4.*p.z)*cos(13.*p.y-5.*p.z);
   let petals=sin(8.*p.x)*cos(8.*p.y)+sin(8.*p.y)*cos(8.*p.z)+sin(8.*p.z)*cos(8.*p.x);
   var finish=.29;var pigment=c;
   switch i.pattern{
     case 0u:{pigment=mix(c,mix(accent,vec3<f32>(1.,.94,.83),.76),dots);}
     case 1u:{pigment=mix(c,accent,smoothstep(-.12-edge,.32+edge,vein)*.8);pigment+=vec3<f32>(.06)*smoothstep(.80,1.,vein);}
     case 3u:{pigment=mix(c,mix(accent,vec3<f32>(1.,.83,.64),.67),sparkle*.95);finish=.24;}
     case 4u:{pigment=mix(c,accent,smoothstep(.12-edge,.12+edge,curl));}
     case 5u:{pigment=c*(.96+.045*silk)+vec3<f32>(.08)*pow(1.-clamp(dot(n,v),0.,1.),2.);finish=.48;}
     case 6u:{pigment=mix(c,accent,smoothstep(-edge,edge,waves));}
     case 7u:{pigment=mix(c,accent,pearl*.62)+vec3<f32>(.055,.045,.08)*pearl;finish=.23;}
     case 8u:{pigment=mix(c,accent,smoothstep(-edge,edge,plaid)*.82);finish=.39;}
     case 9u:{pigment=mix(c,accent,1.-smoothstep(.22-edge,.22+edge,abs(petals)));}
     case 10u:{pigment=mix(c,accent,.5+.48*sin(phase*.39+curl*.5));}
     default:{}
   }
   c=mix(c,pigment,detail)*(1.-select(.065,.11,field)*tuck*creaseFade);
   let grain=.5*sin(dot(p,vec3<f32>(117.,87.,-46.)))*
                     sin(dot(p,vec3<f32>(-72.,128.,81.)))*(1.-smoothstep(.006,.028,pixel));
   let rough=clamp((finish+footprint+grain*u.v[53].w*.12+u.v[49].w+select(.035,.065,field)*tuck)*select(1.,.92,high),.17,.82);
   let metal=mix(select(metallic,.015,i.pattern==5u),1.,u.v[53].x);let f0=mix(vec3<f32>(.04),c,metal);let nv=max(dot(n,v),0.);let reflection=reflect(-v,n);let spread=.035+rough*.34;
   let panelA=softbox(reflection,vec3<f32>(-.55,.65,1.),.11+spread,.045+spread*.42)*vec3<f32>(1.,.92,.83)*1.35;
   let panelB=softbox(reflection,vec3<f32>(.68,.15,1.),.08+spread*.75,.16+spread*.55)*vec3<f32>(.55,.72,1.)*.88;
   let panelC=softbox(reflection,vec3<f32>(-.15,-.8,.48),.32+spread,.05+spread*.35)*vec3<f32>(1.,.72,.78)*.44;
   let fresnel=fresnelSchlick(nv,f0);let envSpec=(panelA+panelB+panelC)*fresnel*envPower*(.30+1.05*(1.-rough));
   let ao=clamp(i.ao+.21*tuck*creaseFade,0.,.85);let ambientOcclusion=1.-ao*.84;let directOcclusion=1.-ao*.16;let hemi=mix(ground,sky,clamp(n.y*.5+.5,0.,1.));let ambient=c*(1.-metal)*hemi*ambientPower*ambientOcclusion;
   let direct=(evaluateLight(n,v,keyDir,c,f0,rough,metal,keyColor*keyPower)+evaluateLight(n,v,fillDir,c,f0,rough,metal,fillColor*fillPower)+evaluateLight(n,v,rimDir,c,f0,rough,metal,rimColor*rimPower))*directOcclusion;
   let backscatter=c*keyColor*pow(max(dot(-n,keyDir),0.),2.)*keyPower*.055;let highDetail=select(0.,(silk*.002)*detail,high);
   // Dielectric topcoat with a separate GGX highlight and Fresnel attenuation.
   let coat=u.v[53].y;let Fc=.04+.96*pow(clamp(1.-nv,0.,1.),5.);
   let coatR=.215+footprint+rough*.12;
   let gloss=evaluateLight(n,v,keyDir,vec3<f32>(0.),vec3<f32>(.04),coatR,0.,keyColor*keyPower);
   let layer=(gloss*directOcclusion+(panelA+panelB+panelC)*Fc*envPower)*coat;
   // Wrapped diffuse transmission approximates the light bleeding through gel.
   let wrap=pow(clamp((.62-dot(n,keyDir))/1.62,0.,1.),1.65);
   let scatter=(backscatter+c*keyColor*wrap*keyPower*.34)*u.v[53].z*(1.-metal)*ambientOcclusion;
   let lit=((ambient+direct+envSpec+scatter+vec3<f32>(highDetail))*(1.-coat*Fc)+layer)*exposure;let mapped=aces(lit);return vec4<f32>(pow(mapped,vec3<f32>(1./2.2)),1.);
 }
 `;

 const module=device.createShaderModule({code:common}),renderModule=device.createShaderModule({code:renderCode});
 for(const mod of [module,renderModule]){const info=await mod.getCompilationInfo();const errors=info.messages.filter(x=>x.type==='error');if(errors.length){throw Error((mod===module?'Compute shader: ':'Render shader: ')+errors.map(x=>x.lineNum+': '+x.message).join('; '));}}
 const layout=device.createBindGroupLayout({entries:[{binding:0,visibility:ST.COMPUTE,buffer:{type:'uniform'}},...[1,2,3,4,5,6,7].map(binding=>({binding,visibility:ST.COMPUTE,buffer:{type:[1,4].includes(binding)?'read-only-storage':'storage'}}))]});
 const pipeLayout=device.createPipelineLayout({bindGroupLayouts:[layout]});
 const pipes={};for(const entryPoint of ['refitBoxes','presentPose','skinMoment','skinLimits','patchCrossings','localLimit','degree','freeMotion','transferStart','transferEnd','momentum','neighbours','transmit','guardEdges','guardRecovery','slideMotion','slidePose','recoverMotion','recoverPose','untangle','relieve','checkpointGel','limitGel','acceptGel','applyGel','rawCharge','budgetCharge','drive','measure','boundsOnly','predict','elastic','contacts','edgeContacts','supportContacts','selfContacts','findEscape','applyEscape','applyContacts','makeNormals','shadeSkin']){try{pipes[entryPoint]=await device.createComputePipelineAsync({layout:pipeLayout,compute:{module,entryPoint}})}catch(e){throw Error('Compute pipeline '+entryPoint+': '+e.message)}}
 const groups=positions.map((p,i)=>device.createBindGroup({layout,entries:[uniform,p,positions[1-i],previous,staticData,stats,corrections,normals].map((buffer,binding)=>({binding,resource:{buffer}}))}));
 let renderPipe,highPipe=null,renderGroups;
 if(!external){
 const rlayout=device.createBindGroupLayout({entries:[{binding:0,visibility:ST.VERTEX|ST.FRAGMENT,buffer:{type:'uniform'}},{binding:1,visibility:ST.VERTEX,buffer:{type:'read-only-storage'}},{binding:2,visibility:ST.VERTEX,buffer:{type:'read-only-storage'}},{binding:3,visibility:ST.VERTEX,buffer:{type:'read-only-storage'}}]});
 renderPipe=await device.createRenderPipelineAsync({layout:device.createPipelineLayout({bindGroupLayouts:[rlayout]}),vertex:{module:renderModule,entryPoint:'vertexMain'},fragment:{module:renderModule,entryPoint:'fragmentMain',targets:[{format}]},primitive:{topology:'triangle-list',cullMode:'none'},depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'}});
 try{highPipe=await device.createRenderPipelineAsync({layout:device.createPipelineLayout({bindGroupLayouts:[rlayout]}),vertex:{module:renderModule,entryPoint:'vertexMain'},fragment:{module:renderModule,entryPoint:'fragmentMain',targets:[{format}]},primitive:{topology:'triangle-list',cullMode:'none'},depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'},multisample:{count:4}})}catch(e){console.warn('Rheon high-quality MSAA unavailable',e)}
 renderGroups=positions.map(p=>device.createBindGroup({layout:rlayout,entries:[uniform,p,staticData,normals].map((buffer,binding)=>({binding,resource:{buffer}}))}));
 }
  // Inspection draws the solver buffers directly. Each instance is a surface
 // triangle (fourth index repeated) or a tetrahedron with four distinct nodes.
 // The cut is relative to the current centre of each body, in camera space.
 const inspectCode=`
 struct Uniforms {v:array<vec4f,54>}
 @group(0) @binding(0) var<uniform> params:Uniforms;
 @group(0) @binding(1) var<storage,read> xyz:array<vec4f>;
 @group(0) @binding(2) var<storage,read> lookup:array<u32>;
 @group(0) @binding(3) var<storage,read> bodies:array<vec4f>;
 struct V { @builtin(position) clip:vec4f, @location(0) bary:vec3f, @location(1) p:vec3f, @location(2) tint:vec3f }
 @vertex fn vert(@builtin(vertex_index) k:u32,@location(0) ids:vec4u)->V{
   var v:V;
   let volume=ids.w!=ids.x;
   var corners=array<u32,12>(0,1,2, 0,3,1, 0,2,3, 1,3,2);
   let pt=xyz[ids[corners[k]]].xyz;
   let room=params.v[1].xyz;
   v.clip=vec4f(pt.xy/room.xy,.5-pt.z/(2.2*max(.02,room.z)),1.);
   v.p=pt;v.bary=vec3f(0.);v.bary[k%3u]=1.;
   v.tint=vec3f(.83,.83,.84);
   if(volume){
     let mid=bodies[9u*lookup[8u*ids.x]].z;
     let z=(xyz[ids.x].z+xyz[ids.y].z+xyz[ids.z].z+xyz[ids.w].z)*.25;
     if(z>mid){v.clip=vec4f(2.,2.,2.,1.);}
     v.tint=vec3f(.50,.77,.91);
   }
   return v;
 }
 @fragment fn frag(v:V)->@location(0) vec4f{
   let n=normalize(cross(dpdx(v.p),dpdy(v.p)));
   let d=v.bary/max(fwidth(v.bary),vec3f(.00001));
   let density=smoothstep(.10,.52,max(fwidth(v.bary.x),max(fwidth(v.bary.y),fwidth(v.bary.z))));
   let face=smoothstep(.015,mix(.89,.47,density),min(d.x,min(d.y,d.z)));
   let shade=.38+.62*abs(dot(n,normalize(vec3f(-.36,.58,1.))));
   return vec4f(v.tint*shade*mix(.29+.30*density,1.,face),1.);
 }`;
 const cageViews=new Map(),cagePipes=new Map();
 function drawCage(p,mode){
   if(!cagePipes.has(samples)){
     const shader=device.createShaderModule({code:inspectCode});
     const pipe=device.createRenderPipeline({layout:'auto',
       vertex:{module:shader,entryPoint:'vert',buffers:[{arrayStride:16,stepMode:'instance',attributes:[{format:'uint32x4',offset:0,shaderLocation:0}]}]},
       fragment:{module:shader,entryPoint:'frag',targets:[{format}]},
       primitive:{topology:'triangle-list'},multisample:{count:samples},
       depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'}});
     const groups=positions.map(pos=>device.createBindGroup({layout:pipe.getBindGroupLayout(0),
       entries:[uniform,pos,staticData,stats].map((buffer,binding)=>({binding,resource:{buffer}}))}));
     cagePipes.set(samples,{pipe,groups});
   }
   const {pipe,groups}=cagePipes.get(samples);
   if(!cageViews.has(mode)){
     const volume=mode===2,step=volume?4:3;
     const sets=objects.map(o=>volume?o.shell.tets:o.shell.surface);
     const count=sets.reduce((s,a)=>s+a.length/step,0);
     const ids=new Uint32Array(4*count);let start=0,next=0;
     for(const [i,list] of sets.entries()){
       for(let k=0;k<list.length;k+=step){
         ids[next++]=start+list[k];ids[next++]=start+list[k+1];
         ids[next++]=start+list[k+2];ids[next++]=start+list[volume?k+3:k];
       }
       start+=objects[i].shell.n;
     }
     cageViews.set(mode,{buffer:make(ids,U.VERTEX),count});
   }
   const {buffer,count}=cageViews.get(mode);
   p.setPipeline(pipe);p.setBindGroup(0,groups[read]);p.setVertexBuffer(0,buffer);
   p.draw(mode===2?12:3,count);
 }
 let lastPoints=new Map(),lastDt=0,lastSteps=1,attack=0;
 const workload={};let hasPose=false,waveRead=0,read=0,busy=false,pending=0,redraw=true;const params=new Float32Array(54*4);
 function resize(w,h,high=false){
   w=Math.max(1,w);h=Math.max(1,h);
   const limit=device.limits.maxTextureDimension2D;
   const dpr=Math.min(limit/w,limit/h,Math.sqrt(9e6/(w*h)),high?Math.min(2.25,Math.max(1.5,(devicePixelRatio||1)*1.2)):Math.min(2,Math.max(1.45,devicePixelRatio||1))),nw=Math.max(1,Math.round(w*dpr)),nh=Math.max(1,Math.round(h*dpr));const nextSamples=high&&highPipe?4:1;if(nw===width&&nh===height&&samples===nextSamples)return;canvas.width=width=nw;canvas.height=height=nh;samples=nextSamples;redraw=true;depth?.destroy();msColor?.destroy();msColor=samples===4?device.createTexture({size:[width,height],format,sampleCount:4,usage:GPUTextureUsage.RENDER_ATTACHMENT}):null;depth=device.createTexture({size:[width,height],format:'depth24plus',sampleCount:samples,usage:GPUTextureUsage.RENDER_ATTACHMENT});}
 function frame(options,points,advance=true){
   if(disposed||busy||pending>=2||(!external&&!depth))return false;if(!advance&&!redraw)return false;redraw=false;
   const o=options;
   const split=o.substeps===2||(!external&&!o.field&&o.strict&&o.pressure>=3);
   const {steps,dt}=stepPlan(o.dt,split,lastSteps);
   params.fill(0);
   params.set([N,B,dt,o.time],0);params.set([o.wx,o.wy,o.wz,edgeOffset],4);params.set([o.packing,o.idle,o.pressure,o.lighting||0],8);
   params.set([o.rate,o.movement,o.field||o.mode==='press'?2:o.mode==='both'?1:0,Math.min(19,points.length)],12);
   // Keep the custom rigid endpoint. Give rubber and silicone enough
   // mobility to store a measurable contact strain at interactive speeds.
   const flex=Math.min(1,.52*Math.min(1,o.soft/.26)+.48*o.soft/2.2);
   params.set([o.viscosity,flex,Math.min(1,Math.max(0,(o.bulk-.16)/.315)),o.margin??.0016],16);
   params.set([o.friction??.6,o.strict?1:0,o.rounding??.55,o.glob??.4],96);params.set([skinHead,skinTerms,o.relaxation??.65,o.transfer??.75],100);params.set([o.detail??1,o.highQuality?1:0,materialHead,accentHead],104);params.set([o.spin??.5,o.restitution??.02,o.rebound??.75,Math.max(2,Math.min(16,o.iterations|0))],108);
   const nextPoints=new Map();let stroke=0;
   points.slice(0,19).forEach((p,i)=>{
     const key=p.key??('pointer'+i), x=p.x*.06, y=p.z*.06;
     const reach=Math.max(.004,o.reach*.06*(.55+.45*(p.r??1)));
     const gain=Math.max(0,o.strength)*(p.crowd?Math.max(.1,p.crowdGain??1):1);
     const prior=lastPoints.get(key);
     // Resample low-rate input at accepted simulation steps. The last
     // delivered position remains the start of the continuous sweep.
     const valid=prior && (p.key==null || Math.hypot(x-prior.rawX,y-prior.rawY)<reach*3);
     if(String(key).startsWith('pointer-')){
       const speed=valid?Math.hypot(x-prior.rawX,y-prior.rawY)/(reach*dt*steps):Infinity;
       stroke=Math.max(stroke,Math.min(1,Math.max(0,(speed-.35)/3)));
     }
     const tau=String(key).startsWith('pointer-')?.005:.031;
     const alpha=valid&&p.key!=null?-Math.expm1(-dt*steps/tau):1;
     const px=valid?prior.x+(x-prior.x)*alpha:x;
     const py=valid?prior.y+(y-prior.y)*alpha:y;
     params.set([px,py,reach,gain],20+i*4);
     params.set(valid?[prior.x,prior.y]:[x,y],112+i*4);
     nextPoints.set(key,{x:px,y:py,rawX:x,rawY:y});
   });
   if(advance){
     lastPoints=nextPoints;
     // One envelope for the whole scene. A discontinuity in the
     // pointer stream must not change the solver's pressure gain.
     attack=stroke>attack?stroke:stroke+(attack-stroke)*Math.exp(-dt*steps/.075);
   }
   params[119]=attack; // spare w of the second sweep origin
   params.set([o.drag??.06,o.release??.55,lastDt?dt/lastDt:1,external?1:0],188);
   // A field with random pressure disabled keeps a fixed base size.
   const field=o.field;
   // Unused fourth component of the first sweep origin. A direct
   // pointing device needs less filtering than intermittent camera data.
   params[115]=points.some(p=>String(p.key).startsWith('pointer-'))?1:0;
   params[114]=field?.inflate?1:0; // spare z component of the first sweep origin
   params.set([field?(field.enabled?2:1):0,field?.clock??0,field?.collapse??.9,field?.seed??1],192);
   params.set([Math.max(0,Math.min(1,(o.soft-2.2)/1.1)),field?.frequency??1,o.jelly??(external?1.15:1.28),o.roughness??0],196);
   params[211]=Math.max(0,Math.min(2,o.flow??(external?0:1)));
   params[201]=Math.min(2,Math.max(.5,o.weight??1));
   params[200]=Math.max(0,Math.min(1,o.wallBounce??.66));
   params[186]=Math.max(-5,Math.min(5,o.gravity??0));
   params[187]=advance?Math.min(.022,dt*steps):0;
   params[203]=waveRead;
   const coefficient=(v,d)=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):d;
   params.set([coefficient(o.hardening,.55),coefficient(o.buckling,.85),
     coefficient(o.redistribution,.75),coefficient(o.coupling,.65),
     coefficient(o.intake,.5),coefficient(o.exhaust,.5),coefficient((o.soft-3.3)/1.2,0)],204);
   params.set([coefficient(o.metallic,0),coefficient(o.clearcoat,.24),
     coefficient(o.scatter,.42),coefficient(o.grain,.26)],212);
   if(advance){lastDt=dt;lastSteps=steps;}
   device.queue.writeBuffer(uniform,0,params);
   const encoder=device.createCommandEncoder();
   // Successive compute dispatches have separate usage scopes in WebGPU.
   // Keep a single pass open until an encoder-level clear, copy or draw.
   let compute=null;
   function finishCompute(){if(compute){compute.end();compute=null}}
   function clear(...args){finishCompute();encoder.clearBuffer(...args)}
   function pass(name,count,swap=false){
     if(diagnostics){const entry=workload[name]??={dispatches:0,lanes:0};entry.dispatches++;entry.lanes+=count;}
     compute??=encoder.beginComputePass();
     compute.setPipeline(pipes[name]);compute.setBindGroup(0,groups[read]);
     compute.dispatchWorkgroups(name==='measure'||name==='boundsOnly'?count:Math.ceil(count/64));
     if(swap)read=1-read;
   }
   if(advance)for(let substep=0;substep<steps;substep++){
     const it=Math.max(2,Math.min(16,Math.ceil((o.iterations|0)/steps)));
     if(substep>0){
       finishCompute();
       encoder.copyBufferToBuffer(unity,0,uniform,190*4,4);
       encoder.copyBufferToBuffer(unity,0,uniform,202*4,4);
     }
     clear(corrections);
     pass('checkpointGel',N);
     if(!external){pass('rawCharge',B);if(!o.field||B>1)pass('budgetCharge',o.field?1:B);pass('drive',B);}
     else pass('drive',B);
     pass('predict',N,true);
     if(B>1)pass('freeMotion',B);
     function resolveContacts(edges,self,support){
       clear(corrections,0,N*16);
       pass('neighbours',B);const boxCount=edges?blocks.length:firstBlock[B];if(boxCount)pass('refitBoxes',boxCount);pass('contacts',N);
       if(edges)pass('edgeContacts',ec);
       if(self)pass('selfContacts',N);
       if(support||(!external&&!o.field&&edges)){
         if(support&&o.strict)pass('supportContacts',B*B);
         pass('patchCrossings',ec);
       }
       pass('transmit',B);pass('applyContacts',N,true);
     }
     for(let i=0;i<it;i++){
       // Measure the compressed pose, not the pose before the contacts.
       pass('measure',B);pass('elastic',N,true);
       if(B===1&&!o.strict)continue;
       if(!o.strict&&i>0&&i%2===1)continue;
       pass('boundsOnly',B);
       resolveContacts(o.strict,o.strict,false);
     }
     if(B>1&&!external){pass('boundsOnly',B);pass('findEscape',B);pass('applyEscape',N,true);}
     for(let j=0;j<2&&B>1;j++){
       pass('boundsOnly',B);resolveContacts(true,o.strict||(j===1&&o.soft>1.05),j===0);
     }
     // Give highly inflated cages more local volume projections before
     // a single flattened tet can limit the whole pressure step.
     pass('untangle',N,true);pass('untangle',N,true);
     if(!external&&!o.field)for(let k=0;k<3;k++)pass('relieve',N,true);
     if(B>1){
       pass('localLimit',N,true);
       pass('untangle',N,true);

     }
     pass('limitGel',N);pass('acceptGel',B);pass('applyGel',N,true);
     if(o.guard!==false&&B>1){
       clear(corrections,N*16,B*4);
       // Recheck neighbouring pairs after recovery and resolve new contacts.
       // Under inflation, try separating the accepted shapes twice before
       // reverting distortion. Only rescan pairs affected by the first slide.
       const slides=external||o.field?1:2;
       for(let i=0;i<slides+2;i++){
         clear(corrections,0,B*20);
         if(i)clear(corrections,N*16,B*4);
         pass('boundsOnly',B);pass('neighbours',B);if(firstBlock[B])pass('refitBoxes',firstBlock[B]);
         pass(i===0?'guardEdges':'guardRecovery',ec);
         pass(i>=slides?'recoverMotion':'slideMotion',B);pass(i>=slides?'recoverPose':'slidePose',N,true);
       }
     }
     if(B>1){
       pass('degree',B);pass('transferStart',B);pass('transferEnd',B);pass('momentum',B);
     }
   }
   pass('boundsOnly',B);
   if(external){
     finishCompute();encoder.copyBufferToBuffer(positions[read],0,stream,0,N*16);
     encoder.copyBufferToBuffer(previous,0,stream,N*16,N*16);
     device.queue.submit([encoder.finish()]);
     return true;
   }
   if(advance||!hasPose){pass('presentPose',N+B);if(B>1){pass('skinMoment',B);pass('skinLimits',B)};pass('makeNormals',N);pass('shadeSkin',N);waveRead=1-waveRead;hasPose=true;}finishCompute();const screenView=context.getCurrentTexture().createView();const p=encoder.beginRenderPass({colorAttachments:[{view:msColor?msColor.createView():screenView,...(msColor?{resolveTarget:screenView}:{}),clearValue:o.lightBg?{r:1,g:1,b:1,a:1}:{r:0,g:0,b:0,a:1},loadOp:'clear',storeOp:'store'}],depthStencilAttachment:{view:depth.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}});
   if(o.cageMode)drawCage(p,o.cageMode);else{p.setPipeline(samples===4?highPipe:renderPipe);p.setBindGroup(0,renderGroups[read]);p.setIndexBuffer(index,'uint32');p.drawIndexed(indices.length);}p.end();
   device.queue.submit([encoder.finish()]);pending++;device.queue.onSubmittedWorkDone().catch(e=>{reportFailure(e.message||String(e))}).finally(()=>pending--);return true;
 }
 async function validateFirstFrame(options,points=[]){
   device.pushErrorScope('validation');let thrown=null,submitted=false;
   try{submitted=frame(options,points,false);if(!submitted)throw Error('Initial GPU render did not submit');await device.queue.onSubmittedWorkDone();busy=false;if(!frame(options,points,true))throw Error('Initial GPU physics did not submit');await device.queue.onSubmittedWorkDone();busy=false;}catch(e){thrown=e;}
   const validation=await device.popErrorScope();if(thrown)throw thrown;if(validation)throw Error(validation.message);
   if(firstFailure)throw Error(firstFailure);if(disposed)throw Error('GPU device was lost during startup');return true;
 }
 function destroy(){if(disposed)return;disposed=true;depth?.destroy();msColor?.destroy();for(const b of [...positions,previous,staticData,stats,index,corrections,uniform,normals,unity])b.destroy();for(const view of cageViews.values())view.buffer.destroy();stream?.destroy();context?.unconfigure();device.destroy();}
 const startupValidation=await device.popErrorScope();scopeOpen=false;
 if(startupValidation)throw Error('WebGPU initialization: '+startupValidation.message);
 if(firstFailure)throw Error(firstFailure);
 initializing=false;
 // The WebGL fur renderer needs both vertex positions and filtered velocity.
 // Reuse a single staging buffer for the complete scene. No per-body submissions.
 async function step(options){
   if(!external||disposed||busy)throw Error('Rheon cannot start this step');
   if(firstFailure)throw Error(firstFailure);

   let off=0;
   if(!lastDt){
     const {dt}=stepPlan(options.dt,options.substeps===2);
     const before=pos.slice();
     for(const {shell,velocity} of objects){
       if(velocity)for(let i=0;i<shell.n;i++)for(let k=0;k<3;k++)before[4*(off+i)+k]-=dt*velocity[3*i+k];
       off+=shell.n;
     }
     device.queue.writeBuffer(previous,0,before);off=0;
   }
   for(const {shell,forces,masses} of objects){
     if(forces)for(let i=0;i<shell.n;i++){
       const inv=1/Math.max(1e-12,masses[i]);
       for(let k=0;k<3;k++)loads[4*(off+i)+k]=forces[i*3+k]*inv;
     }
     off+=shell.n;
   }
   device.queue.writeBuffer(normals,(N+B)*16,loads);
   const o={time:0,idle:0,rate:1,pressure:0,movement:0,packing:1,mode:'press',margin:.0036,transfer:.75,...options};
   if(!frame(o,[]))throw Error('GPU step rejected');
   const dt=lastDt;
   busy=true;
   try{
     await stream.mapAsync(GPUMapMode.READ);
     const raw=new Float32Array(stream.getMappedRange());
     for(let i=0;i<N;i++)for(let k=0;k<3;k++){
       const j=4*i+k;
       state[6*i+k]=raw[j];state[6*i+3+k]=(raw[j]-raw[N*4+j])/dt;
     }
     if(firstFailure)throw Error(firstFailure);
     return state;
   }finally{if(!disposed)stream.unmap();busy=false;}
 }
 async function snapshot(display=false){
   const bytes=N*16+B*144;
   const staging=device.createBuffer({size:bytes,usage:U.MAP_READ|U.COPY_DST});
   try{
     const enc=device.createCommandEncoder();
     enc.copyBufferToBuffer(positions[display&&!external?1-read:read],0,staging,0,N*16);
     enc.copyBufferToBuffer(stats,0,staging,N*16,B*144);
     device.queue.submit([enc.finish()]);
     await staging.mapAsync(GPUMapMode.READ);
     return new Float32Array(staging.getMappedRange().slice(0));
   }finally{staging.destroy();}
 }
 return {...(diagnostics?{snapshot,workload,tableBytes:meta.byteLength}:{}),step,frame,validateFirstFrame,resize,invalidate:()=>{redraw=true},destroy,vertices:N,bodies:B,adapterLabel,backend:'webgpu-jacobi'};
 }catch(error){
   // Preserve the original compilation/validation exception; cleanup must never emit a second loss callback.
   disposed=true;
   if(scopeOpen){try{await device.popErrorScope();}catch{}}
   try{context?.unconfigure();}catch{}
   try{device.destroy();}catch{}
   throw error;
 }
}

// Smooth RAF quantisation without accumulating unbounded catch-up work.
// This function is pure so a rejected submission cannot consume time.
export function pacedStep(sample, previous) {
 const bounded=Math.max(.004,Math.min(.022,sample));
 return previous ? previous+(bounded-previous)*.36 : bounded;
}

// Hysteresis avoids changing constraint counts every frame around 83 Hz.
// Clamp the total interval before splitting so exported velocities agree.
export function stepPlan(interval, split, previous=1) {
 const span=Math.max(.004,Math.min(.022,interval));
 const steps=split&&span>=(previous===2?.010:.013)?2:1;
 return {steps,dt:span/steps};
}
