import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';

const $=id=>document.getElementById(id);
const stage=$('stage'),status=$('status'),stageStatus=$('stageStatus');
const fileInput=$('fileInput'),sampleButton=$('sampleButton');
const SAMPLE_URL='https://huggingface.co/jayinnn/Skyfall-GS-ply/resolve/main/NYC_004_final.ply';
const worker=new Worker(new URL('./spatial-worker.js',import.meta.url),{type:'module'});
const PALETTE=['#75e7e4','#f4bd79','#c2e58d','#d5a4ff','#f18d9d','#8eb8ff','#e3dc83','#78d7bd'];
const EDGE_PAIRS=[[0,1],[1,3],[3,2],[2,0],[4,5],[5,7],[7,6],[6,4],[0,4],[1,5],[2,6],[3,7]];
const modeCopy={
 capture:'Photographic reconstruction of the urban scene. The original Gaussian colour and view-dependent appearance remain untouched.',
 structures:'Spatial clusters are isolated from the Gaussian field. Bounding volumes follow the measured extents of each detected region.',
 density:'Regions are coloured by the concentration of sampled Gaussians per unit of reconstructed scene volume.',
 height:'Regions are coloured by their vertical extent. Measurements use the reconstruction’s native scene units, not assumed metres.'
};
let renderer=null,scene=null,camera=null,controls=null,spark=null,splatMesh=null;
let currentMode='structures',regions=[],regionObjects=[],tagNodes=[],overlaySvg=null,tagRoot=null;
let currentAxis='z',loadToken=0,selectedRegion=-1,cameraTween=null,loadedName='',loadedSource='',sceneBounds=null;
let lastStats=null,loading=false;

function setStatus(message){status.textContent=message;stageStatus.textContent=message}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function fmt(v){return Math.round(v).toLocaleString('en-GB')}
function compact(v){
 if(!Number.isFinite(v))return '—';
 if(Math.abs(v)>=100000)return (v/1000).toFixed(0)+'K';
 if(Math.abs(v)>=1000)return (v/1000).toFixed(1)+'K';
 if(Math.abs(v)>=100)return Math.round(v).toString();
 return v.toFixed(1);
}
function formatBytes(bytes){
 if(!Number.isFinite(bytes)||bytes<=0)return '';
 const mb=bytes/1048576;
 return mb>=1024?(mb/1024).toFixed(1)+' GB':mb.toFixed(0)+' MB';
}
function transformPoint(p,axis){return axis==='y'?[p[0],-p[2],p[1]]:p}
function makeSvg(name,attrs,parent){
 const el=document.createElementNS('http://www.w3.org/2000/svg',name);
 for(const [key,value] of Object.entries(attrs||{}))el.setAttribute(key,String(value));
 if(parent)parent.appendChild(el);
 return el;
}
function initRenderer(){
 if(renderer)return;
 const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
 scene=new THREE.Scene();scene.background=new THREE.Color('#050b10');
 camera=new THREE.PerspectiveCamera(52,w/h,.01,100000);
 camera.up.set(0,0,1);camera.position.set(90,-120,85);
 renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
 renderer.setSize(w,h,false);
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.NoToneMapping;
 renderer.domElement.className='city-canvas';
 renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;touch-action:none';
 stage.insertBefore(renderer.domElement,stage.firstChild);
 controls=new OrbitControls(camera,renderer.domElement);
 controls.enableDamping=true;controls.dampingFactor=.065;controls.screenSpacePanning=true;
 controls.enablePan=true;controls.enableZoom=true;controls.autoRotate=false;
 controls.minPolarAngle=.08;controls.maxPolarAngle=Math.PI-.08;
 spark=new SparkRenderer({renderer,lodSplatCount:2200000,lodRenderScale:1.15,sortRadial:true,maxStdDev:Math.sqrt(8)});
 scene.add(spark);
 buildOverlay();
 renderer.setAnimationLoop(animate);
}
function buildOverlay(){
 if(overlaySvg)overlaySvg.remove();if(tagRoot)tagRoot.remove();
 overlaySvg=makeSvg('svg',{class:'annotation-connectors','aria-hidden':'true',viewBox:'0 0 100 100','preserveAspectRatio':'none'},stage);
 overlaySvg.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:5;overflow:visible;pointer-events:none';
 tagRoot=document.createElement('div');tagRoot.className='annotation-tags';tagRoot.style.cssText='position:absolute;inset:0;z-index:6;pointer-events:none';
 stage.appendChild(tagRoot);
}
function clearRegionVisuals(){
 for(const item of regionObjects){
  scene?.remove(item.lines);item.lines.geometry.dispose();item.lines.material.dispose();
 }
 regionObjects=[];tagNodes=[];
 if(overlaySvg)overlaySvg.innerHTML='';
 if(tagRoot)tagRoot.innerHTML='';
}
function clearRegions(){clearRegionVisuals();regions=[];}
function fitCamera(box){
 cameraTween=null;
 const bounds=box.clone();
 const center=bounds.getCenter(new THREE.Vector3());
 const size=bounds.getSize(new THREE.Vector3());
 const radius=Math.max(size.x,size.y,size.z,1)*.68;
 camera.near=Math.max(.005,radius/15000);camera.far=Math.max(1000,radius*80);
 camera.updateProjectionMatrix();
 const offset=new THREE.Vector3(radius*1.12,-radius*1.38,radius*.92);
 camera.position.copy(center).add(offset);
 camera.up.set(0,0,1);camera.lookAt(center);
 controls.target.copy(center);controls.minDistance=radius*.035;controls.maxDistance=radius*8;
 controls.update();sceneBounds=bounds;
}
function sampleMesh(mesh){
 const source=mesh.packedSplats||mesh.extSplats;
 const total=source?.getNumSplats?.()||mesh.numSplats||0;
 if(!total)throw new Error('The Gaussian file loaded, but it contains no splats.');
 const step=Math.max(1,Math.ceil(total/145000)),expected=Math.ceil(total/step);
 const positions=new Float32Array(expected*3),scales=new Float32Array(expected*3);
 const rotations=new Float32Array(expected*4),colors=new Float32Array(expected*3),opacity=new Float32Array(expected);
 let write=0;
 mesh.forEachSplat((index,center,size,quaternion,alpha,color)=>{
  if(index%step!==0)return;
  const o=write*3,q=write*4;
  positions[o]=center.x;positions[o+1]=center.y;positions[o+2]=center.z;
  scales[o]=size.x;scales[o+1]=size.y;scales[o+2]=size.z;
  rotations[q]=quaternion.w;rotations[q+1]=quaternion.x;rotations[q+2]=quaternion.y;rotations[q+3]=quaternion.z;
  colors[o]=color.r;colors[o+1]=color.g;colors[o+2]=color.b;opacity[write]=alpha;
  write++;
 });
 return {
  positions:positions.subarray(0,write*3),scales:scales.subarray(0,write*3),
  rotations:rotations.subarray(0,write*4),colors:colors.subarray(0,write*3),
  opacity:opacity.subarray(0,write),sampleCount:write,totalSplats:total,axis:currentAxis
 };
}
function analyseSample(sample){
 return new Promise((resolve,reject)=>{
  worker.onmessage=e=>e.data?.error?reject(new Error(e.data.error)):resolve(e.data);
  worker.onerror=e=>reject(new Error(e.message||'Spatial analysis worker failed.'));
  const transfer=[sample.positions.buffer,sample.scales.buffer,sample.rotations.buffer,sample.colors.buffer,sample.opacity.buffer];
  worker.postMessage(sample,transfer);
 });
}
function regionColor(region){
 if(currentMode==='structures')return PALETTE[region.id%PALETTE.length];
 const values=regions.map(r=>currentMode==='density'?Math.log1p(r.density):r.height);
 const low=Math.min(...values),high=Math.max(...values);
 const value=currentMode==='density'?Math.log1p(region.density):region.height;
 const t=high===low?.5:clamp((value-low)/(high-low),0,1);
 const colour=new THREE.Color().setHSL(currentMode==='density'?.55-.49*t:.14-.10*t,.9,.62);
 return '#'+colour.getHexString();
}
function regionMetric(region){
 if(currentMode==='density')return 'DENSITY '+compact(region.density);
 if(currentMode==='height')return 'HEIGHT '+region.height.toFixed(1)+' SU';
 return fmt(region.count)+' SPLATS';
}
function getCorners(region){
 const a=region.min,b=region.max;
 return [[a[0],a[1],a[2]],[b[0],a[1],a[2]],[a[0],b[1],a[2]],[b[0],b[1],a[2]],[a[0],a[1],b[2]],[b[0],a[1],b[2]],[a[0],b[1],b[2]],[b[0],b[1],b[2]]];
}
function buildRegionNodes(){
 clearRegionVisuals();
 if(!scene||!regions.length)return;
 regions.forEach(region=>{
  const corners=getCorners(region),vertices=new Float32Array(EDGE_PAIRS.length*6);
  EDGE_PAIRS.forEach((edge,i)=>{
   const a=corners[edge[0]],b=corners[edge[1]],o=i*6;
   vertices.set(a,o);vertices.set(b,o+3);
  });
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
  const material=new THREE.LineBasicMaterial({color:regionColor(region),transparent:true,opacity:.76,depthTest:false,depthWrite:false,toneMapped:false});
  const lines=new THREE.LineSegments(geometry,material);lines.renderOrder=50;lines.visible=currentMode!=='capture';scene.add(lines);
  const card=document.createElement('button');card.type='button';card.className='annotation-card';
  card.style.setProperty('--region-colour',regionColor(region));
  const top=document.createElement('span');top.className='annotation-top';
  const id=document.createElement('b');id.textContent=region.label;
  const kind=document.createElement('i');kind.textContent='SPATIAL REGION';
  top.append(id,kind);
  const metric=document.createElement('strong');metric.className='annotation-metric';metric.textContent=regionMetric(region);
  const foot=document.createElement('small');foot.textContent='OPACITY '+region.opacity.toFixed(2)+' · '+region.form;
  card.append(top,metric,foot);
  card.addEventListener('click',()=>selectRegion(region.id,true));
  tagRoot.appendChild(card);
  regionObjects.push({region,lines,card});
  tagNodes.push({region,card,connector:makeSvg('line',{stroke:regionColor(region),'stroke-width':.8,'stroke-dasharray':'2 3','stroke-opacity':.55},overlaySvg)});
 });
 updateSelectionStyles();renderRegionList();
}
function updateSelectionStyles(){
 for(const item of regionObjects){
  const selected=item.region.id===selectedRegion;
  item.card.classList.toggle('selected',selected);
  item.card.style.setProperty('--region-colour',regionColor(item.region));
  item.lines.material.color.set(regionColor(item.region));
  item.lines.material.opacity=selected?.98:.58;
  item.card.querySelector('.annotation-metric').textContent=regionMetric(item.region);
 }
 for(const row of document.querySelectorAll('.region-row')){
  row.classList.toggle('selected',Number(row.dataset.region)===selectedRegion);
  const region=regions[Number(row.dataset.region)];if(region)row.querySelector('.region-swatch')?.style.setProperty('--region-colour',regionColor(region));
 }
}
function projectPoint(point,w,h){
 const v=new THREE.Vector3(point[0],point[1],point[2]).project(camera);
 return {x:(v.x*.5+.5)*w,y:(-.5*v.y+.5)*h,z:v.z,visible:v.z>-1&&v.z<1};
}
function updateOverlay(){
 if(!camera||!overlaySvg||!tagRoot)return;
 const rect=stage.getBoundingClientRect(),w=rect.width,h=rect.height;
 if(!w||!h)return;
 camera.updateMatrixWorld();
 overlaySvg.setAttribute('viewBox','0 0 '+w+' '+h);
 const placed=[];
 for(const item of tagNodes){
  const {region,card,connector}=item;
  const point=projectPoint([region.center[0],region.center[1],region.max[2]],w,h);
  const visible=currentMode!=='capture'&&point.visible&&point.x>0&&point.x<w&&point.y>0&&point.y<h;
  card.style.display=visible?'':'none';connector.style.display=visible?'':'none';
  if(!visible)continue;
  const cw=card.offsetWidth||160,ch=card.offsetHeight||46;
  let x=clamp(point.x-cw*.5,8,w-cw-8),y=point.y-ch-17;
  if(y<34)y=clamp(point.y+15,36,h-ch-10);
  for(let attempt=0;attempt<6;attempt++){
   const hit=placed.some(p=>x<p.x+p.w+7&&x+cw+7>p.x&&y<p.y+p.h+7&&y+ch+7>p.y);
   if(!hit)break;
   const next=y+ch+9;
   y=next+ch<h-32?next:clamp(point.y-ch-17-(attempt+1)*(ch+5),34,h-ch-8);
  }
  placed.push({x,y,w:cw,h:ch});
  card.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0)';
  connector.setAttribute('x1',point.x);connector.setAttribute('y1',point.y);
  connector.setAttribute('x2',x+cw*.5);connector.setAttribute('y2',y<point.y?y+ch:y);
 }
}
function renderRegionList(){
 const list=$('regionList');list.innerHTML='';
 regions.slice(0,9).forEach(region=>{
  const row=document.createElement('button');row.type='button';row.className='region-row';row.dataset.region=region.id;
  const swatch=document.createElement('span');swatch.className='region-swatch';swatch.style.setProperty('--region-colour',regionColor(region));
  const name=document.createElement('span');name.className='region-row-name';
  const title=document.createElement('b');title.textContent=region.label;
  const type=document.createElement('small');type.textContent=region.form;
  name.append(title,type);
  const count=document.createElement('strong');count.textContent=compact(region.count);
  row.append(swatch,name,count);row.addEventListener('click',()=>selectRegion(region.id,true));list.appendChild(row);
 });
}
function updateStats(stats){
 $('statTotal').textContent=fmt(stats.totalSplats);
 $('statSample').textContent=fmt(stats.sampleCount);
 $('statRegions').textContent=String(regions.length).padStart(2,'0');
 $('statOpacity').textContent=stats.meanOpacity.toFixed(2);
 $('hudTotal').textContent=fmt(stats.totalSplats);
 $('hudRegions').textContent=String(regions.length).padStart(2,'0');
 $('stats').hidden=false;$('hud').hidden=false;$('regionListPanel').hidden=false;
 $('regionListPanel').hidden=false;
}
function clearSelection(){
 selectedRegion=-1;
 $('selectedName').textContent='SELECT A REGION';
 $('selectedForm').textContent='—';
 for(const id of ['selectedHeight','selectedCentre','selectedFootprint','selectedVolume','selectedCount','selectedOpacity','selectedAnisotropy','selectedDensity'])$(id).textContent='—';
 $('inspector').hidden=true;
}
function selectRegion(id,focus=false){
 selectedRegion=id;updateSelectionStyles();
 const region=regions.find(r=>r.id===id);if(!region)return;
 $('inspector').hidden=false;
 $('selectedName').textContent=region.label;
 $('selectedForm').textContent=region.form;
 $('selectedHeight').textContent=region.height.toFixed(2)+' SU';
 $('selectedCentre').textContent=region.center.map(v=>v.toFixed(1)).join(' / ');
 $('selectedFootprint').textContent=region.extent[0].toFixed(1)+' × '+region.extent[1].toFixed(1);
 $('selectedVolume').textContent=compact(region.volume)+' SU³';
 $('selectedCount').textContent=fmt(region.count);
 $('selectedOpacity').textContent=region.opacity.toFixed(3);
 $('selectedAnisotropy').textContent=region.anisotropy.toFixed(2)+'×';
 $('selectedDensity').textContent=compact(region.density);
 if(focus&&camera&&controls){
  const target=new THREE.Vector3(...region.center);
  const offset=camera.position.clone().sub(controls.target);
  const distance=Math.max(offset.length()*.62,Math.max(...region.extent)*2.7);
  offset.setLength(distance);
  cameraTween={fromPosition:camera.position.clone(),toPosition:target.clone().add(offset),fromTarget:controls.target.clone(),toTarget:target,start:performance.now(),duration:850};
 }
}
function setMode(mode){
 currentMode=mode;
 for(const button of document.querySelectorAll('[data-mode]')){
  const active=button.dataset.mode===mode;
  button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
 }
 $('modeName').textContent=mode.toUpperCase();
 $('modeDescription').textContent=modeCopy[mode];
 for(const item of regionObjects)item.lines.visible=mode!=='capture';
 updateSelectionStyles();updateOverlay();
}
function animate(time){
 if(!renderer||!scene||!camera)return;
 if(cameraTween){
  const t=clamp((time-cameraTween.start)/cameraTween.duration,0,1),e=1-Math.pow(1-t,3);
  camera.position.lerpVectors(cameraTween.fromPosition,cameraTween.toPosition,e);
  controls.target.lerpVectors(cameraTween.fromTarget,cameraTween.toTarget,e);
  if(t>=1)cameraTween=null;
 }
 controls.update();
 renderer.render(scene,camera);
 updateOverlay();
}
function resize(){
 if(!renderer||!camera)return;
 const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
 renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
}
function updateLoadProgress(event){
 const bar=$('loadProgress'),label=$('loadProgressLabel');
 if(event?.lengthComputable&&event.total>0){
  const percent=clamp(event.loaded/event.total*100,0,100);
  bar.style.width=percent.toFixed(1)+'%';
  if(percent>=99.9){label.textContent='FILE RECEIVED · BUILDING SCENE';setStatus('FILE RECEIVED · DECODING GAUSSIANS AND BUILDING LEVEL OF DETAIL…')}
  else{label.textContent=percent.toFixed(0)+'% · '+formatBytes(event.loaded)+' / '+formatBytes(event.total);setStatus('LOADING CITY SPLAT · '+percent.toFixed(0)+'%')}
 }else if(event?.loaded){
  label.textContent=formatBytes(event.loaded)+' RECEIVED';
  setStatus('LOADING CITY SPLAT · '+formatBytes(event.loaded)+' RECEIVED');
 }
}
function updateSceneName(name,source){
 loadedName=name;loadedSource=source;
 $('sceneTitle').textContent=name;
 $('sceneSource').textContent=source;
 $('hudSource').textContent=name.toUpperCase();
}
async function loadSource({url=null,file=null,name='CITY SCAN',source='LOCAL PLY'}){
 if(loading)return;
 const token=++loadToken;loading=true;let sceneLoaded=false;
 sampleButton.disabled=true;fileInput.disabled=true;$('reloadSample').disabled=true;$('chooseFile').disabled=true;$('chooseFileLoaded').disabled=true;
 $('loadError').hidden=true;$('emptyState').hidden=false;
 $('loadTitle').textContent='LOADING CITY RECONSTRUCTION';
 $('loadDescription').textContent='Streaming Gaussian data and building the spatial view';
 $('loadProgress').style.width='0%';$('loadProgressLabel').textContent='PREPARING SCENE';
 setStatus('PREPARING CITY SPLAT…');
 try{
  initRenderer();
  if(splatMesh){
   scene.remove(splatMesh);
   splatMesh.dispose();
   splatMesh=null;
  }
  clearRegions();clearSelection();$('stats').hidden=true;$('hud').hidden=true;$('regionListPanel').hidden=true;
  const options={
   lod:true,lodAbove:500000,nonLod:false,
   onProgress:updateLoadProgress
  };
  if(url)options.url=url;
  else if(file){options.stream=file.stream();options.streamLength=file.size;options.fileName=file.name}
  else throw new Error('No city scene or PLY file was supplied.');
  const mesh=new SplatMesh(options);
  splatMesh=mesh;scene.add(mesh);
  await mesh.initialized;
  if(token!==loadToken)return;
  sceneLoaded=true;$('emptyState').hidden=true;$('stageStatus').hidden=false;
  $('loadProgress').style.width='100%';$('loadProgressLabel').textContent='SCENE DECODED';
  setStatus('CITY SPLAT RENDERED · EXTRACTING SPATIAL DATA…');
  mesh.quaternion.identity();
  if(currentAxis==='y')mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
  mesh.updateMatrixWorld(true);
  const sample=sampleMesh(mesh);
  const analysis=await analyseSample(sample);
  const worldBounds=new THREE.Box3(new THREE.Vector3(...analysis.bounds.min),new THREE.Vector3(...analysis.bounds.max));
  fitCamera(worldBounds);
  if(token!==loadToken)return;
  regions=analysis.regions||[];lastStats=analysis.stats;
  updateSceneName(name,source);
  updateStats(analysis.stats);
  buildRegionNodes();
  $('sourceNote').textContent=source;
  if(regions.length)selectRegion(0,false);
  $('stageTagRight').textContent='SPATIAL INVENTORY / V.03';
  setStatus('SCAN READY · '+fmt(analysis.stats.totalSplats)+' GAUSSIANS · '+regions.length+' SPATIAL REGIONS');
  loading=false;
 }catch(error){
  console.error(error);
  if(sceneLoaded){
   $('loadError').hidden=true;
   setStatus('CITY RENDERED · SPATIAL ANALYSIS FAILED · '+(error?.message||'UNKNOWN ERROR'));
  }else{
   $('emptyState').hidden=false;
   $('loadTitle').textContent='CITY SCAN COULD NOT LOAD';
   $('loadDescription').textContent=error?.message||'The Gaussian scene could not be decoded.';
   $('loadError').hidden=false;
   $('loadError').textContent='Try the local PLY upload if the remote dataset cannot be reached.';
   setStatus('LOAD FAILED · '+(error?.message||'UNKNOWN ERROR'));
  }
  loading=false;
 }finally{
  loading=false;sampleButton.disabled=false;fileInput.disabled=false;
  $('reloadSample').disabled=false;$('chooseFile').disabled=false;$('chooseFileLoaded').disabled=false;
 }
}
function loadSample(){
 loadSource({url:SAMPLE_URL,name:'WORLD FINANCIAL CENTER',source:'SKYFALL-GS · NYC_004 · SATELLITE-DERIVED RECONSTRUCTION'});
}
fileInput.addEventListener('change',()=>{
 const file=fileInput.files?.[0];if(file)loadSource({file,name:file.name.replace(/\.ply$/i,''),source:'LOCAL GAUSSIAN PLY'});
 fileInput.value='';
});
sampleButton.addEventListener('click',loadSample);
$('chooseFile').addEventListener('click',()=>fileInput.click());
$('chooseFileLoaded').addEventListener('click',()=>fileInput.click());
$('reloadSample').addEventListener('click',loadSample);
$('resetView').addEventListener('click',()=>{
 if(sceneBounds)fitCamera(sceneBounds);
});
document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.mode)));
$('axisSelect').addEventListener('change',()=>{
 currentAxis=$('axisSelect').value;
 if(splatMesh?.isInitialized){
  splatMesh.quaternion.identity();
  if(currentAxis==='y')splatMesh.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
  splatMesh.updateMatrixWorld(true);
  const sample=sampleMesh(splatMesh);
  analyseSample(sample).then(result=>{
   const bounds=new THREE.Box3(new THREE.Vector3(...result.bounds.min),new THREE.Vector3(...result.bounds.max));
   fitCamera(bounds);
   regions=result.regions||[];lastStats=result.stats;updateStats(result.stats);buildRegionNodes();
   if(regions.length)selectRegion(0,false);
   setStatus('AXIS UPDATED · '+regions.length+' SPATIAL REGIONS');
  }).catch(error=>setStatus('ANALYSIS FAILED · '+error.message));
 }
});
stage.addEventListener('dragover',e=>{e.preventDefault();stage.classList.add('drag')});
stage.addEventListener('dragleave',()=>stage.classList.remove('drag'));
stage.addEventListener('drop',e=>{
 e.preventDefault();stage.classList.remove('drag');
 const file=e.dataTransfer?.files?.[0];if(file)loadSource({file,name:file.name.replace(/\.ply$/i,''),source:'LOCAL GAUSSIAN PLY'});
});
window.addEventListener('resize',resize);
setMode('structures');
clearSelection();
if(window.matchMedia('(min-width: 760px)').matches){
 loadSample();
}else{
 $('loadTitle').textContent='A CITY, READ AS DATA';
 $('loadDescription').textContent='Load the World Financial Center reconstruction or drop in your own Gaussian PLY.';
 setStatus('READY · LOAD A CITY GAUSSIAN SPLAT');
}