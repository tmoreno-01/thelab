import * as THREE from 'three';
import * as GaussianSplats3D from 'gaussian-splats-3d';

const $=id=>document.getElementById(id);
const stage=$('stage'),status=$('status'),fileInput=$('fileInput'),sampleButton=$('sampleButton');
const axisSelect=$('axisSelect'),emptyState=$('emptyState'),modeButtons=[...document.querySelectorAll('[data-mode]')];
const SAMPLE_URL='https://huggingface.co/jayinnn/Skyfall-GS-ply/resolve/main/NYC_004_final.ply';
const worker=new Worker(new URL('./analysis-worker.js',import.meta.url),{type:'module'});
const SVG='http://www.w3.org/2000/svg';
const PALETTE=['#63e4ed','#f5b86c','#a8e68a','#e6a4ff','#ff8f9d','#91b8ff','#e3dc83','#78d7bd'];
let viewer=null,analysis=null,currentFile=null,currentMode='bounds',regions=[],annotationNodes=[],overlaySvg=null,tagRoot=null;
let animationFrame=0,loadToken=0,started=false,selectedRegion=-1,cameraTween=null,lastResize=0;
const modeCopy={
 bounds:'Each box encloses a dense spatial region in the scan. Select a region to inspect its measured extent, sampled Gaussian count and shape.',
 density:'Boxes are ranked and coloured by Gaussian concentration. Density is calculated from the sampled points and their measured spatial volume.',
 structure:'The scan is read through height, footprint and Gaussian anisotropy. Form labels describe geometry only, not assumed object identities.'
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
 const corners=[];
 for(let x=0;x<2;x++)for(let y=0;y<2;y++)for(let z=0;z<2;z++)corners.push(transformPoint([
  bounds.min[0]+(bounds.max[0]-bounds.min[0])*x,
  bounds.min[1]+(bounds.max[1]-bounds.min[1])*y,
  bounds.min[2]+(bounds.max[2]-bounds.min[2])*z
 ],axis));
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const p of corners)for(let a=0;a<3;a++){min[a]=Math.min(min[a],p[a]);max[a]=Math.max(max[a],p[a])}
 return {min,max};
}
function analyseRegions(data,axis,bounds){
 const gx=12,gy=12,gz=3,total=gx*gy*gz;
 const min=bounds.min,max=bounds.max,span=max.map((v,i)=>Math.max(1e-5,v-min[i]));
 const bins=Array.from({length:total},()=>({count:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],opacity:0,anisotropy:0,colour:[0,0,0],direction:[0,0,0],directionCount:0}));
 const idx=(x,y,z)=>(z*gy+y)*gx+x;
 for(let i=0;i<data.sampleCount;i++){
  const o=i*3,q=i*4,alpha=data.opacity[i];
  if(alpha<.075)continue;
  const p=transformPoint([data.positions[o],data.positions[o+1],data.positions[o+2]],axis);
  const x=clamp(Math.floor((p[0]-min[0])/span[0]*gx),0,gx-1);
  const y=clamp(Math.floor((p[1]-min[1])/span[1]*gy),0,gy-1);
  const z=clamp(Math.floor((p[2]-min[2])/span[2]*gz),0,gz-1);
  const b=bins[idx(x,y,z)],s=[data.scales[o],data.scales[o+1],data.scales[o+2]];
  b.count++;b.opacity+=alpha;b.anisotropy+=Math.max(...s)/(Math.min(...s)+1e-8);
  for(let a=0;a<3;a++){b.min[a]=Math.min(b.min[a],p[a]);b.max[a]=Math.max(b.max[a],p[a]);b.colour[a]+=data.colors[o+a]}
  const major=s.indexOf(Math.max(...s)),local=major===0?[1,0,0]:major===1?[0,1,0]:[0,0,1];
  const dir=transformPoint(rotateVector([data.rotations[q],data.rotations[q+1],data.rotations[q+2],data.rotations[q+3]],local),axis);
  const sign=dir[2]<0?-1:1;
  for(let a=0;a<3;a++)b.direction[a]+=dir[a]*sign;
  b.directionCount++;
 }
 const threshold=Math.max(9,data.sampleCount*.000055);
 const candidates=bins.filter(b=>b.count>=threshold).sort((a,b)=>b.count-a.count).slice(0,18);
 if(candidates.length<6){
  const fallback=bins.filter(b=>b.count>0).sort((a,b)=>b.count-a.count).slice(0,Math.min(18,bins.filter(b=>b.count>0).length));
  candidates.splice(0,candidates.length,...fallback);
 }
 const regions=candidates.map((b,i)=>{
  const lo=b.min.map((v,a)=>v-span[a]*.007),hi=b.max.map((v,a)=>v+span[a]*.007);
  const extent=hi.map((v,a)=>Math.max(v-lo[a],span[a]*.008));
  const height=extent[2],footprint=Math.max(extent[0],extent[1]),volume=Math.max(1e-8,extent[0]*extent[1]*extent[2]);
  const direction=b.direction.map(v=>v/(Math.hypot(...b.direction)||1));
  const coherence=Math.hypot(...b.direction)/(b.directionCount||1);
  const ratio=height/(footprint||1e-8);
  const form=ratio>1.35?'VERTICAL':ratio<.32?'LOW / SPREAD':'COMPACT';
  return {
   id:i,index:i,label:'REGION '+String(i+1).padStart(2,'0'),count:b.count,
   min:lo,max:hi,center:lo.map((v,a)=>(v+hi[a])*.5),extent,
   height,footprint,volume,density:b.count/volume,
   opacity:b.opacity/b.count,anisotropy:b.anisotropy/b.count,
   colour:b.colour.map(v=>v/b.count),direction,coherence,form,
   sourceBinCount:b.count
  };
 });
 return regions;
}
function makeSvg(name,attrs,parent){
 const el=document.createElementNS(SVG,name);
 for(const [k,v] of Object.entries(attrs||{}))el.setAttribute(k,String(v));
 if(parent)parent.appendChild(el);
 return el;
}
function buildOverlay(){
 overlaySvg=makeSvg('svg',{class:'box-overlay','aria-hidden':'true',viewBox:'0 0 100 100',preserveAspectRatio:'none'},stage);
 overlaySvg.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:5;overflow:visible;pointer-events:none';
 tagRoot=document.createElement('div');tagRoot.className='region-tags';tagRoot.style.cssText='position:absolute;inset:0;z-index:6;pointer-events:none';stage.appendChild(tagRoot);
}
function clearOverlay(){
 if(overlaySvg)overlaySvg.remove();if(tagRoot)tagRoot.remove();
 overlaySvg=null;tagRoot=null;annotationNodes=[];regions=[];
}
function regionColor(region){
 if(currentMode==='bounds')return PALETTE[region.id%PALETTE.length];
 const values=regions.map(r=>currentMode==='density'?Math.log1p(r.density):r.anisotropy),lo=Math.min(...values),hi=Math.max(...values),value=currentMode==='density'?Math.log1p(region.density):region.anisotropy,t=hi===lo?.5:clamp((value-lo)/(hi-lo),0,1);
 const c=new THREE.Color().setHSL(currentMode==='density'?.54-.48*t:.14-.10*t,.88,.62);return '#'+c.getHexString();
}
function regionMetric(region){
 if(currentMode==='density')return 'DENSITY '+compact(region.density);
 if(currentMode==='structure')return 'H '+region.height.toFixed(1)+' · A '+region.anisotropy.toFixed(1)+'×';
 return fmt(region.count)+' SAMPLES';
}
function compact(v){
 if(v>=1000)return (v/1000).toFixed(v>=10000?0:1)+'K';
 if(v>=100)return Math.round(v).toString();
 return v.toFixed(1);
}
function buildRegionNodes(){
 if(!overlaySvg||!tagRoot)return;
 overlaySvg.innerHTML='';tagRoot.innerHTML='';annotationNodes=[];
 const edgePairs=[[0,1],[1,3],[3,2],[2,0],[4,5],[5,7],[7,6],[6,4],[0,4],[1,5],[2,6],[3,7]];
 for(const region of regions){
  const group=makeSvg('g',{'data-region':region.id},overlaySvg);
  const edges=edgePairs.map(()=>makeSvg('line',{x1:0,y1:0,x2:0,y2:0,stroke:regionColor(region),'stroke-width':region.id===selectedRegion?1.65:1.1,'stroke-opacity':.92,'vector-effect':'non-scaling-stroke'},group));
  const corners=Array.from({length:8},()=>makeSvg('circle',{r:1.4,fill:PALETTE[region.id%PALETTE.length],stroke:'#061015','stroke-width':.5},group));
  const connector=makeSvg('line',{stroke:PALETTE[region.id%PALETTE.length],'stroke-width':.8,'stroke-dasharray':'2 3','stroke-opacity':.9},group);
  const card=document.createElement('button');card.type='button';card.className='region-tag';card.style.setProperty('--region-color',regionColor(region));
  card.innerHTML='<span class="tag-top"><b>'+region.label+'</b><i>SCAN CLUSTER</i></span><strong class="tag-metric">'+regionMetric(region)+'</strong><span class="tag-bottom">OPACITY '+region.opacity.toFixed(2)+' <i>·</i> '+region.form+'</span>';
  card.addEventListener('click',()=>selectRegion(region.id,true));
  tagRoot.appendChild(card);
  annotationNodes.push({region,group,edges,corners,connector,card});
 }
 updateSelectionStyles();
}
function getCorners(region){
 const a=region.min,b=region.max;
 return [[a[0],a[1],a[2]],[b[0],a[1],a[2]],[a[0],b[1],a[2]],[b[0],b[1],a[2]],[a[0],a[1],b[2]],[b[0],a[1],b[2]],[a[0],b[1],b[2]],[b[0],b[1],b[2]]];
}
function projectPoint(p,width,height){
 const v=new THREE.Vector3(p[0],p[1],p[2]).project(viewer.camera);
 return {x:(v.x*.5+.5)*width,y:(-.5*v.y+.5)*height,z:v.z,visible:v.z>-1.2&&v.z<1.2};
}
function updateOverlay(){
 if(!viewer||!overlaySvg||!tagRoot)return;
 const rect=stage.getBoundingClientRect(),w=rect.width,h=rect.height;
 if(!w||!h)return;
 viewer.camera.updateMatrixWorld();
 overlaySvg.setAttribute('viewBox','0 0 '+w+' '+h);
 for(const item of annotationNodes){
  const {region,edges,corners,connector,card}=item,pts=getCorners(region).map(p=>projectPoint(p,w,h));
  const visible=pts.some(p=>p.visible)&&pts.some(p=>p.x>0&&p.x<w&&p.y>0&&p.y<h);
  item.group.style.display=visible?'':'none';card.style.display=visible?'':'none';
  if(!visible)continue;
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),left=clamp(Math.min(...xs),3,w-8),right=clamp(Math.max(...xs),8,w-3),top=clamp(Math.min(...ys),30,h-8),bottom=clamp(Math.max(...ys),8,h-3);
  const edgePairs=[[0,1],[1,3],[3,2],[2,0],[4,5],[5,7],[7,6],[6,4],[0,4],[1,5],[2,6],[3,7]];
  for(let i=0;i<edges.length;i++){
   const a=pts[edgePairs[i][0]],b=pts[edgePairs[i][1]],line=edges[i];
   line.setAttribute('x1',a.x);line.setAttribute('y1',a.y);line.setAttribute('x2',b.x);line.setAttribute('y2',b.y);
   line.setAttribute('stroke-width',region.id===selectedRegion?1.8:1.05);
   line.setAttribute('stroke-opacity',region.id===selectedRegion?1:.72);
  }
  for(let i=0;i<corners.length;i++){corners[i].setAttribute('cx',pts[i].x);corners[i].setAttribute('cy',pts[i].y);corners[i].setAttribute('r',region.id===selectedRegion?2:1.3)}
  const cardWidth=card.offsetWidth||158,cardHeight=card.offsetHeight||45;
  let lx=clamp(left,w-cardWidth-8),ly=top-cardHeight-7;
  if(ly<34)ly=clamp(bottom+8,38,h-cardHeight-8);
  if(lx+cardWidth>w-4)lx=w-cardWidth-4;
  card.style.transform='translate3d('+Math.round(lx)+'px,'+Math.round(ly)+'px,0)';
  const anchorX=clamp(lx+cardWidth*.5,left,right),anchorY=ly<top?ly+cardHeight:ly;
  const target=pts[4];
  connector.setAttribute('x1',target.x);connector.setAttribute('y1',target.y);connector.setAttribute('x2',anchorX);connector.setAttribute('y2',anchorY);
  connector.style.display=region.id===selectedRegion?'':'none';
 }
}
function updateSelectionStyles(){
 for(const item of annotationNodes){
  const selected=item.region.id===selectedRegion;
  item.card.classList.toggle('selected',selected);
  item.group.classList.toggle('selected',selected);
  item.card.querySelector('.tag-metric').textContent=regionMetric(item.region);
  item.card.style.setProperty('--region-color',regionColor(item.region));
  for(const line of item.edges)line.setAttribute('stroke',regionColor(item.region));
  for(const dot of item.corners)dot.setAttribute('fill',regionColor(item.region));
  item.connector.setAttribute('stroke',regionColor(item.region));
 }
 for(const button of document.querySelectorAll('.region-row'))button.classList.toggle('selected',Number(button.dataset.region)===selectedRegion);
}
function renderRegionList(){
 const list=$('regionList');list.innerHTML='';
 regions.slice(0,12).forEach(region=>{
  const button=document.createElement('button');button.type='button';button.className='region-row';button.dataset.region=region.id;
  button.innerHTML='<span class="region-swatch" style="--region-color:'+PALETTE[region.id%PALETTE.length]+'"></span><span class="region-row-name"><b>'+region.label+'</b><small>'+region.form+'</small></span><strong>'+fmt(region.count)+'</strong>';
  button.addEventListener('click',()=>selectRegion(region.id,true));list.appendChild(button);
 });
}
function updateSelectionStylesAfterMode(){
 updateSelectionStyles();for(const item of annotationNodes)item.card.querySelector('.tag-metric').textContent=regionMetric(item.region);
}
function setMode(mode){
 currentMode=mode;
 for(const b of modeButtons){const active=b.dataset.mode===mode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))}
 $('modeName').textContent=mode.toUpperCase();$('modeDescription').textContent=modeCopy[mode];
 updateSelectionStylesAfterMode();
}
function selectRegion(id,focus=false){
 selectedRegion=id;updateSelectionStyles();
 const region=regions.find(r=>r.id===id);if(!region)return;
 $('selectedName').textContent=region.label;$('selectedForm').textContent=region.form;
 $('selectedHeight').textContent=region.height.toFixed(2);
 $('selectedFootprint').textContent=region.extent[0].toFixed(1)+' × '+region.extent[1].toFixed(1);
 $('selectedCount').textContent=fmt(region.count);
 $('selectedOpacity').textContent=region.opacity.toFixed(3);
 $('selectedAnisotropy').textContent=region.anisotropy.toFixed(2)+'×';
 $('selectedDensity').textContent=compact(region.density);
 if(focus&&viewer?.camera&&viewer.controls){
  viewer.controls.autoRotate=false;
  const target=new THREE.Vector3(...region.center),offset=viewer.camera.position.clone().sub(viewer.controls.target);
  const distance=Math.max(offset.length()*.64,Math.max(...region.extent)*2.5);
  offset.setLength(distance);
  cameraTween={fromPosition:viewer.camera.position.clone(),toPosition:target.clone().add(offset),fromTarget:viewer.controls.target.clone(),toTarget:target,start:performance.now(),duration:900};
 }
}
function updateStats(data){
 $('statTotal').textContent=fmt(data.count);$('statSample').textContent=fmt(data.sampleCount);
 $('statRegions').textContent=fmt(regions.length);$('statOpacity').textContent=data.stats.meanOpacity.toFixed(2);
 $('stats').hidden=false;$('regionSection').hidden=false;$('hud').hidden=false;
 $('hudSamples').textContent=fmt(data.sampleCount);$('hudRegions').textContent=String(regions.length).padStart(2,'0');
 $('hudFile').textContent=(data.fileName||'CITY SCAN').toUpperCase();
 $('sceneName').textContent=data.fileName||'CITY PLY';
}
function createViewer(bounds){
 const min=bounds.min,max=bounds.max,center=min.map((v,i)=>(v+max[i])*.5),span=max.map((v,i)=>Math.max(1e-4,v-min[i])),diagonal=Math.hypot(...span),radius=Math.max(diagonal*.5,1);
 viewer=new GaussianSplats3D.Viewer({
  rootElement:stage,cameraUp:[0,0,1],
  initialCameraPosition:[center[0]+radius*1.18,center[1]-radius*1.48,center[2]+radius*.88],
  initialCameraLookAt:center,sharedMemoryForWorkers:false,gpuAcceleratedSort:false,
  integerBasedSort:false,splatSortDistanceMapPrecision:20,sphericalHarmonicsDegree:1,
  halfPrecisionCovariancesOnGPU:true,optimizeSplatData:true,inMemoryCompressionLevel:1,
  freeIntermediateSplatData:true,sceneRevealMode:GaussianSplats3D.SceneRevealMode.Default,
  logLevel:GaussianSplats3D.LogLevel.None
 });
 viewer.camera.near=Math.max(.01,diagonal/100000);viewer.camera.far=Math.max(1000,diagonal*14);viewer.camera.updateProjectionMatrix();
 if(viewer.controls){viewer.controls.target.set(...center);viewer.controls.enableDamping=true;viewer.controls.dampingFactor=.06;viewer.controls.autoRotate=true;viewer.controls.autoRotateSpeed=.12;viewer.controls.update();viewer.renderer.domElement.addEventListener('pointerdown',()=>{if(viewer?.controls)viewer.controls.autoRotate=false},{passive:true})}
 buildOverlay();
}
function updateSelectedDetailsEmpty(){
 $('selectedName').textContent='NO REGION SELECTED';$('selectedForm').textContent='—';
 for(const id of ['selectedHeight','selectedFootprint','selectedCount','selectedOpacity','selectedAnisotropy','selectedDensity'])$(id).textContent='—';
}
async function loadFile(file){
 if(!file||!file.name.toLowerCase().endsWith('.ply')){setStatus('Choose a binary Gaussian PLY file.');return}
 const token=++loadToken;sampleButton.disabled=true;fileInput.disabled=true;
 try{
  setStatus('Reading Gaussian attributes and building spatial index…');
  const data=await parseFile(file);if(token!==loadToken)return;data.fileName=file.name;
  const axis=axisSelect.value,bounds=getTransformedBounds(data.bounds,axis);
  if(!viewer)createViewer(bounds);
  else if(viewer.splatMesh?.scenes?.length)await viewer.removeSplatScenes(viewer.splatMesh.scenes.map((_,i)=>i),false);
  if(token!==loadToken)return;
  clearOverlay();selectedRegion=-1;
  regions=analyseRegions(data,axis,bounds);
  buildOverlay();buildRegionNodes();renderRegionList();
  const url=URL.createObjectURL(file);
  try{
   setStatus('Rendering city scan and registering '+regions.length+' spatial regions…');
   const rotation=axis==='y'?[Math.SQRT1_2,0,0,Math.SQRT1_2]:[0,0,0,1];
   await viewer.addSplatScene(url,{format:GaussianSplats3D.SceneFormat.Ply,showLoadingUI:false,progressiveLoad:false,splatAlphaRemovalThreshold:1,rotation});
  }finally{URL.revokeObjectURL(url)}
  if(token!==loadToken)return;
  const min=bounds.min,max=bounds.max,center=min.map((v,i)=>(v+max[i])*.5),span=max.map((v,i)=>Math.max(1e-4,v-min[i])),diagonal=Math.hypot(...span),radius=Math.max(diagonal*.5,1);
  viewer.camera.far=Math.max(1000,diagonal*14);viewer.camera.near=Math.max(.01,diagonal/100000);viewer.camera.updateProjectionMatrix();
  viewer.camera.position.set(center[0]+radius*1.18,center[1]-radius*1.48,center[2]+radius*.88);viewer.camera.lookAt(...center);
  if(viewer.controls){viewer.controls.target.set(...center);viewer.controls.update();viewer.controls.autoRotate=true}
  if(!started){viewer.start();started=true}
  emptyState.hidden=true;$('stageStatus').hidden=false;
  updateStats(data);updateSelectedDetailsEmpty();
  if(regions.length)selectRegion(0,false);
  $('stageTagLeft').textContent='URBAN SIGNALS / 022';$('stageTagRight').textContent='SPATIAL ANALYSIS / V.02';
  setStatus('SCAN REGISTERED · '+fmt(data.sampleCount)+' SAMPLES · '+regions.length+' REGIONS DETECTED');
  currentFile=file;analysis={data,bounds,axis};if(!animationFrame)animate();
 }catch(error){console.error(error);setStatus(error?.message||'The city scan could not be loaded.')}
 finally{sampleButton.disabled=false;fileInput.disabled=false}
}
function animate(now=0){
 animationFrame=requestAnimationFrame(animate);
 if(!viewer||!regions.length)return;
 if(cameraTween){
  const t=clamp((now-cameraTween.start)/cameraTween.duration,0,1),e=1-Math.pow(1-t,3);
  viewer.camera.position.lerpVectors(cameraTween.fromPosition,cameraTween.toPosition,e);
  viewer.controls.target.lerpVectors(cameraTween.fromTarget,cameraTween.toTarget,e);
  viewer.controls.update();if(t>=1)cameraTween=null;
 }
 updateOverlay();
}
async function loadSample(){
 sampleButton.disabled=true;
 try{
  setStatus('Fetching NYC test scene · 244 MB · from Hugging Face…');
  const response=await fetch(SAMPLE_URL);if(!response.ok)throw new Error('NYC sample could not be fetched. Download the PLY from its source and drop it here.');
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
window.addEventListener('resize',()=>{lastResize=performance.now()});
setMode('bounds');updateSelectedDetailsEmpty();
setStatus('AWAITING CITY SCAN · DROP A BINARY GAUSSIAN PLY OR LOAD THE NYC SAMPLE');
