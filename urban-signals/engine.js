import * as THREE from 'three';
import * as GaussianSplats3D from 'gaussian-splats-3d';

const $=id=>document.getElementById(id);
const stage=$('stage'),status=$('status'),fileInput=$('fileInput'),sampleButton=$('sampleButton');
const axisSelect=$('axisSelect'),emptyState=$('emptyState'),modeButtons=[...document.querySelectorAll('[data-mode]')];
const SAMPLE_URL='https://huggingface.co/jayinnn/Skyfall-GS-ply/resolve/main/NYC_004_final.ply';
const worker=new Worker(new URL('./analysis-worker.js',import.meta.url),{type:'module'});
let viewer=null,overlayScene=null,fieldRoot=null,fieldGroups=null,analysis=null,currentFile=null,currentMode='density',animationFrame=0,loadToken=0,started=false;
const modeCopy={
 density:'Occupancy is accumulated into vertical slices. Contour paths expose where the reconstructed city becomes dense, sparse, continuous or fractured.',
 orientation:'Each Gaussian contributes its principal axis and anisotropy. The field reveals the directions and scales hidden inside the reconstruction.',
 radiance:'The original Gaussian colour coefficients and opacity are sampled as a spatial colour field. The city is re-read as radiance rather than geometry.'
};
function setStatus(message){status.textContent=message;$('stageStatus').textContent=message}
function fmt(n){return Math.round(n).toLocaleString('en-GB')}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function transformPoint(p,axis){return axis==='y'?[p[0],-p[2],p[1]]:p}
function rotateVector(q,v){
 const x=q[1],y=q[2],z=q[3],w=q[0];
 const uv=[y*v[2]-z*v[1],z*v[0]-x*v[2],x*v[1]-y*v[0]];
 const uuv=[y*uv[2]-z*uv[1],z*uv[0]-x*uv[2],x*uv[1]-y*uv[0]];
 return [v[0]+2*(w*uv[0]+uuv[0]),v[1]+2*(w*uv[1]+uuv[1]),v[2]+2*(w*uv[2]+uuv[2])];
}
function parseFile(file){
 return new Promise((resolve,reject)=>{
  worker.onmessage=e=>e.data?.error?reject(new Error(e.data.error)):resolve(e.data);
  worker.onerror=e=>reject(new Error(e.message||'The PLY analysis worker failed.'));
  worker.postMessage({file});
 });
}
function getTransformedBounds(bounds,axis){
 const corners=[];for(let x=0;x<2;x++)for(let y=0;y<2;y++)for(let z=0;z<2;z++)corners.push(transformPoint([bounds.min[0]+(bounds.max[0]-bounds.min[0])*x,bounds.min[1]+(bounds.max[1]-bounds.min[1])*y,bounds.min[2]+(bounds.max[2]-bounds.min[2])*z],axis));
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const p of corners)for(let a=0;a<3;a++){min[a]=Math.min(min[a],p[a]);max[a]=Math.max(max[a],p[a])}
 return {min,max};
}
function colourForHeight(t,level=0){
 const c=new THREE.Color();c.setHSL(.53-.46*clamp(t,0,1)-level*.035,.92,.57);return c;
}
function lineObject(segments){
 const positions=new Float32Array(segments.length*6),colours=new Float32Array(segments.length*6);
 for(let i=0;i<segments.length;i++){
  const s=segments[i],o=i*6;positions.set(s.a,o);positions.set(s.b,o+3);colours.set(s.colour,o);colours.set(s.colour,o+3);
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(colours,3));
 const material=new THREE.LineBasicMaterial({vertexColors:true,transparent:false,depthTest:true,depthWrite:true,toneMapped:false});
 return new THREE.LineSegments(geometry,material);
}
function pulseObject(segments,count=760){
 if(!segments.length)return null;
 count=Math.min(count,segments.length*3);
 const chosen=[],pos=new Float32Array(count*3),col=new Float32Array(count*3),phases=new Float32Array(count),speeds=new Float32Array(count);
 for(let i=0;i<count;i++){const s=segments[Math.floor(Math.random()*segments.length)];chosen.push(s);phases[i]=Math.random();speeds[i]=.035+Math.random()*.075;col.set(s.colour,i*3)}
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(pos,3).setUsage(THREE.DynamicDrawUsage));geometry.setAttribute('color',new THREE.BufferAttribute(col,3));
 const material=new THREE.PointsMaterial({size:3.1,sizeAttenuation:false,vertexColors:true,transparent:false,depthTest:true,depthWrite:true,toneMapped:false});
 const object=new THREE.Points(geometry,material);
 return {object,update(time){const a=geometry.attributes.position.array;for(let i=0;i<count;i++){const s=chosen[i],t=(phases[i]+time*speeds[i])%1,o=i*3;a[o]=s.a[0]+(s.b[0]-s.a[0])*t;a[o+1]=s.a[1]+(s.b[1]-s.a[1])*t;a[o+2]=s.a[2]+(s.b[2]-s.a[2])*t}geometry.attributes.position.needsUpdate=true}};
}
function densitySegments(data,axis,bounds){
 const up=2,u=0,v=1,nx=54,ny=54,nz=24,total=nx*ny*nz,counts=new Float32Array(total);
 const min=bounds.min,max=bounds.max,span=max.map((m,i)=>Math.max(1e-6,m-min[i]));
 const index=(x,y,z)=>(z*ny+y)*nx+x;
 for(let i=0;i<data.sampleCount;i++){
  if(data.opacity[i]<.055)continue;
  const p=transformPoint([data.positions[i*3],data.positions[i*3+1],data.positions[i*3+2]],axis);
  const x=clamp(Math.floor((p[u]-min[u])/span[u]*(nx-1)),0,nx-1),y=clamp(Math.floor((p[v]-min[v])/span[v]*(ny-1)),0,ny-1),z=clamp(Math.floor((p[up]-min[up])/span[up]*(nz-1)),0,nz-1);
  counts[index(x,y,z)]+=1;
 }
 let occupied=0;for(const n of counts)if(n>0)occupied++;
 const segments=[],levels=[.13,.24,.38,.55,.73];
 for(let z=0;z<nz;z++){
  const smooth=new Float32Array(nx*ny);let peak=0;
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
   let sum=0,weight=0;
   for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++){const xx=x+ox,yy=y+oy;if(xx<0||yy<0||xx>=nx||yy>=ny)continue;const w=(ox===0?2:1)*(oy===0?2:1);sum+=counts[index(xx,yy,z)]*w;weight+=w}
   const value=sum/weight;smooth[y*nx+x]=value;peak=Math.max(peak,value);
  }
  if(peak<1.15)continue;
  for(let li=0;li<levels.length;li++){
   const iso=Math.max(1.05,peak*levels[li]);
   for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
    const values=[smooth[y*nx+x],smooth[y*nx+x+1],smooth[(y+1)*nx+x+1],smooth[(y+1)*nx+x]];
    if(iso<Math.min(...values)||iso>Math.max(...values))continue;
    const xy=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]],hits=[];
    for(let e=0;e<4;e++){const j=(e+1)%4,a=values[e],b=values[j];if((a<iso&&b>=iso)||(b<iso&&a>=iso)){const t=(iso-a)/(b-a);hits.push([xy[e][0]+(xy[j][0]-xy[e][0])*t,xy[e][1]+(xy[j][1]-xy[e][1])*t])}}
    if(hits.length<2)continue;
    const h=min[up]+(z/(nz-1))*span[up],colour=colourForHeight(z/(nz-1),li/levels.length),rgb=[colour.r,colour.g,colour.b];
    const point=q=>{const p=[0,0,0];p[u]=min[u]+q[0]/(nx-1)*span[u];p[v]=min[v]+q[1]/(ny-1)*span[v];p[up]=h;return p};
    const pairs=hits.length===4?[[hits[0],hits[1]],[hits[2],hits[3]]]:[[hits[0],hits[1]]];
    for(const pair of pairs)segments.push({a:point(pair[0]),b:point(pair[1]),colour:rgb});
   }
  }
 }
 return {segments,occupied,gridCells:total};
}
function orientationSegments(data,axis,bounds){
 const segments=[],n=data.sampleCount,step=Math.max(1,Math.ceil(n/39000)),diag=Math.hypot(...bounds.max.map((v,i)=>v-bounds.min[i]));
 for(let i=0;i<n;i+=step){
  if(data.opacity[i]<.18)continue;
  const o=i*3,q=i*4,s=[data.scales[o],data.scales[o+1],data.scales[o+2]],maxS=Math.max(...s),minS=Math.min(...s),anis=maxS/(minS+1e-8);
  if(anis<1.55)continue;
  const major=s.indexOf(maxS),local=major===0?[1,0,0]:major===1?[0,1,0]:[0,0,1];
  let dir=transformPoint(rotateVector([data.rotations[q],data.rotations[q+1],data.rotations[q+2],data.rotations[q+3]],local),axis);
  const len=diag*.0024*clamp(Math.log(anis),.22,1.35),p=transformPoint([data.positions[o],data.positions[o+1],data.positions[o+2]],axis),half=len*.5;
  const colour=new THREE.Color().setHSL(.50-.40*clamp((anis-1.5)/7,0,1),.96,.60);
  segments.push({a:[p[0]-dir[0]*half,p[1]-dir[1]*half,p[2]-dir[2]*half],b:[p[0]+dir[0]*half,p[1]+dir[1]*half,p[2]+dir[2]*half],colour:[colour.r,colour.g,colour.b]});
 }
 return segments;
}
function radianceObject(data,axis){
 const step=Math.max(1,Math.ceil(data.sampleCount/92000)),count=Math.ceil(data.sampleCount/step),positions=new Float32Array(count*3),colours=new Float32Array(count*3);let j=0;
 for(let i=0;i<data.sampleCount;i+=step){
  const p=transformPoint([data.positions[i*3],data.positions[i*3+1],data.positions[i*3+2]],axis),a=data.opacity[i],o=j*3,boost=.24+.76*a;
  positions.set(p,o);colours[o]=clamp(data.colors[i*3]*boost,0,1);colours[o+1]=clamp(data.colors[i*3+1]*boost,0,1);colours[o+2]=clamp(data.colors[i*3+2]*boost,0,1);j++;
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(colours,3));
 const material=new THREE.PointsMaterial({size:2.2,sizeAttenuation:false,vertexColors:true,transparent:false,depthTest:true,depthWrite:true,toneMapped:false});
 return new THREE.Points(geometry,material);
}
function disposeGroup(group){if(!group)return;group.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose()}})}
function buildFields(data,axis,bounds){
 const density=densitySegments(data,axis,bounds),orient=orientationSegments(data,axis,bounds);
 fieldRoot=new THREE.Group();overlayScene.add(fieldRoot);
 fieldGroups={density:new THREE.Group(),orientation:new THREE.Group(),radiance:new THREE.Group()};
 fieldRoot.add(fieldGroups.density,fieldGroups.orientation,fieldGroups.radiance);
 fieldGroups.density.add(lineObject(density.segments));
 const densityPulse=pulseObject(density.segments,1050);if(densityPulse)fieldGroups.density.add(densityPulse.object);
 fieldGroups.orientation.add(lineObject(orient));
 const orientPulse=pulseObject(orient,950);if(orientPulse)fieldGroups.orientation.add(orientPulse.object);
 fieldGroups.radiance.add(radianceObject(data,axis));
 const radPulseSegments=[],stride=Math.max(1,Math.ceil(data.sampleCount/1600)),diag=Math.hypot(...bounds.max.map((v,k)=>v-bounds.min[k]));
 for(let i=0;i<data.sampleCount;i+=stride){
  const o=i*3,q=i*4,s=[data.scales[o],data.scales[o+1],data.scales[o+2]],major=s.indexOf(Math.max(...s)),local=major===0?[1,0,0]:major===1?[0,1,0]:[0,0,1];
  const d=transformPoint(rotateVector([data.rotations[q],data.rotations[q+1],data.rotations[q+2],data.rotations[q+3]],local),axis),p=transformPoint([data.positions[o],data.positions[o+1],data.positions[o+2]],axis),len=diag*.0014,c=new THREE.Color(data.colors[o],data.colors[o+1],data.colors[o+2]);
  radPulseSegments.push({a:[p[0]-d[0]*len,p[1]-d[1]*len,p[2]-d[2]*len],b:[p[0]+d[0]*len,p[1]+d[1]*len,p[2]+d[2]*len],colour:[c.r,c.g,c.b]});
 }
 const radPulse=pulseObject(radPulseSegments,650);if(radPulse)fieldGroups.radiance.add(radPulse.object);
 fieldGroups.density.userData.pulse=densityPulse;fieldGroups.orientation.userData.pulse=orientPulse;fieldGroups.radiance.userData.pulse=radPulse;
 setMode(currentMode);
 return {occupied:density.occupied,gridCells:density.gridCells,contours:density.segments.length,orientationCount:orient.length};
}
function setMode(mode){
 currentMode=mode;if(fieldGroups)for(const [key,group] of Object.entries(fieldGroups))group.visible=key===mode;
 for(const b of modeButtons){const active=b.dataset.mode===mode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))}
 $('modeDescription').textContent=modeCopy[mode];$('modeName').textContent=mode.toUpperCase();
}
function updateStats(data,field){
 $('statTotal').textContent=fmt(data.count);$('statSample').textContent=fmt(data.sampleCount);$('statCells').textContent=fmt(field.occupied);$('statAnisotropy').textContent=data.stats.meanAnisotropy.toFixed(2)+'×';$('stats').hidden=false;$('sceneName').textContent=data.fileName||'CITY PLY';
}
function createViewer(bounds){
 const min=bounds.min,max=bounds.max,center=min.map((v,i)=>(v+max[i])*.5),span=max.map((v,i)=>Math.max(1e-4,v-min[i])),diagonal=Math.hypot(...span),radius=Math.max(diagonal*.5,1);
 overlayScene=new THREE.Scene();
 viewer=new GaussianSplats3D.Viewer({
  rootElement:stage,threeScene:overlayScene,cameraUp:[0,0,1],
  initialCameraPosition:[center[0]+radius*1.22,center[1]-radius*1.58,center[2]+radius*.92],initialCameraLookAt:center,
  sharedMemoryForWorkers:false,gpuAcceleratedSort:false,integerBasedSort:false,splatSortDistanceMapPrecision:20,
  sphericalHarmonicsDegree:1,halfPrecisionCovariancesOnGPU:true,optimizeSplatData:true,
  inMemoryCompressionLevel:1,freeIntermediateSplatData:true,
  sceneRevealMode:GaussianSplats3D.SceneRevealMode.Default,logLevel:GaussianSplats3D.LogLevel.None
 });
 viewer.camera.near=Math.max(.01,diagonal/100000);viewer.camera.far=Math.max(1000,diagonal*12);viewer.camera.updateProjectionMatrix();
 if(viewer.controls){viewer.controls.target.set(...center);viewer.controls.autoRotate=true;viewer.controls.autoRotateSpeed=.16;viewer.controls.enableDamping=true;viewer.controls.update();viewer.renderer.domElement.addEventListener('pointerdown',()=>{if(viewer?.controls)viewer.controls.autoRotate=false},{passive:true})}
}
async function loadFile(file){
 if(!file||!file.name.toLowerCase().endsWith('.ply')){setStatus('Choose a binary Gaussian PLY file.');return}
 const token=++loadToken;sampleButton.disabled=true;fileInput.disabled=true;
 try{
  setStatus('Reading Gaussian positions, scale, rotation, opacity and colour…');
  const data=await parseFile(file);if(token!==loadToken)return;data.fileName=file.name;
  const axis=axisSelect.value,bounds=getTransformedBounds(data.bounds,axis);
  if(!viewer)createViewer(bounds);
  else if(viewer.splatMesh?.scenes?.length)await viewer.removeSplatScenes(viewer.splatMesh.scenes.map((_,i)=>i),false);
  if(token!==loadToken)return;
  if(fieldRoot){overlayScene.remove(fieldRoot);disposeGroup(fieldRoot);fieldRoot=null;fieldGroups=null}
  const field=buildFields(data,axis,bounds);
  const url=URL.createObjectURL(file);
  try{
   setStatus('Rendering '+fmt(data.count)+' Gaussian splats…');
   const rotation=axis==='y'?[Math.SQRT1_2,Math.SQRT1_2,0,0]:[0,0,0,1];
   await viewer.addSplatScene(url,{format:GaussianSplats3D.SceneFormat.Ply,showLoadingUI:false,progressiveLoad:false,splatAlphaRemovalThreshold:1,rotation});
  }finally{URL.revokeObjectURL(url)}
  if(token!==loadToken)return;
  const min=bounds.min,max=bounds.max,center=min.map((v,i)=>(v+max[i])*.5),span=max.map((v,i)=>Math.max(1e-4,v-min[i])),diagonal=Math.hypot(...span),radius=Math.max(diagonal*.5,1);
  viewer.camera.far=Math.max(1000,diagonal*12);viewer.camera.near=Math.max(.01,diagonal/100000);viewer.camera.updateProjectionMatrix();
  viewer.camera.position.set(center[0]+radius*1.22,center[1]-radius*1.58,center[2]+radius*.92);viewer.camera.lookAt(...center);
  if(viewer.controls){viewer.controls.target.set(...center);viewer.controls.update()}
  if(!started){viewer.start();started=true}
  emptyState.hidden=true;$('stageStatus').hidden=false;updateStats(data,field);setStatus('CITY FIELD ACTIVE · '+fmt(data.sampleCount)+' GAUSSIANS ANALYSED LOCALLY');
  $('stageTag').textContent='LIVE RECONSTRUCTION / '+file.name.toUpperCase();analysis={data,field};currentFile=file;
  if(!animationFrame)animate();
 }catch(error){console.error(error);setStatus(error?.message||'The city scan could not be loaded.')}
 finally{sampleButton.disabled=false;fileInput.disabled=false}
}
function animate(now=0){
 animationFrame=requestAnimationFrame(animate);if(!fieldGroups)return;const time=now*.001;
 for(const group of Object.values(fieldGroups)){const pulse=group.userData.pulse;if(pulse)pulse.update(time)}
}
async function loadSample(){
 sampleButton.disabled=true;
 try{
  setStatus('Fetching NYC test scene · 244 MB · from Hugging Face…');
  const response=await fetch(SAMPLE_URL);if(!response.ok)throw new Error('The NYC sample could not be fetched. Download it from the source link and drop the PLY here.');
  const blob=await response.blob(),file=new File([blob],'NYC_004_final.ply',{type:'application/octet-stream'});await loadFile(file);
 }catch(error){setStatus(error?.message||'Sample download failed. Use the local PLY upload instead.')}
 finally{sampleButton.disabled=false}
}
fileInput.addEventListener('change',()=>{if(fileInput.files?.[0])loadFile(fileInput.files[0])});
sampleButton.addEventListener('click',loadSample);
modeButtons.forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
stage.addEventListener('dragover',e=>{e.preventDefault();stage.classList.add('drag')});
stage.addEventListener('dragleave',()=>stage.classList.remove('drag'));
stage.addEventListener('drop',e=>{e.preventDefault();stage.classList.remove('drag');const file=e.dataTransfer?.files?.[0];if(file)loadFile(file)});
axisSelect.addEventListener('change',()=>{if(currentFile)loadFile(currentFile)});
setMode('density');
setStatus('AWAITING CITY SPLAT · DROP A BINARY GAUSSIAN PLY OR LOAD THE NYC SAMPLE');
