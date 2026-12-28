import {clamp,mean,median,eyeGeometry,faceMetrics,fitRecord,planSequence,setZoom} from './score.mjs';
const $=id=>document.getElementById(id),canvas=$('c'),ctx=canvas.getContext('2d',{alpha:false});
const mode=window.ART_MODE||'portrait', MAX_SCAN=5000, MAX_RECORDS=5000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const status=s=>{$('status').textContent=s};
const stage=canvas.parentElement, controls=$('start').parentElement;
let records=[],collectionActive=false,stopping=false,abort=null,analysed=0,checked=0,sessionSeen=new Set(),revision=0,building=null,scanLabel='',lastBuildAt=0,requestedBuild=false;
let sequence=[],bank=[],playing=false,frame=0,lastDraw=null,lastTick=0,elapsed=0,index=0,hold=0,raf=0,drawToken=0,transitioning=false,recent=[],lookX=0,lookY=0,lastCut=0;
function cropKey(fit,w,h){return ['anatomy102',w,h,fit.scale,fit.mid[0],fit.mid[1],fit.angle,fit.ax,fit.ay].join(':')}
let model=null,poseModel=null,modelPromise=null;
const visionURL='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const faceAsset='https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const cats=['Profile portrait paintings of women, facing left','Profile portrait paintings of women, facing right','Three-quarter view portrait paintings of women, facing right and looking at viewer','Three-quarter view portrait paintings of women','Women looking down in art','Portrait paintings of women','Paintings by John William Godward','Paintings by William-Adolphe Bouguereau','Paintings by Franz Xaver Winterhalter','Paintings by Joseph Karl Stieler','Portrait paintings by Jean-Auguste-Dominique Ingres'];
if(mode==='expression')cats.unshift('Paintings of smiling people','Paintings of crying people','Portrait paintings of men');if(mode==='history')cats.unshift('15th-century portrait paintings','16th-century portrait paintings','17th-century portrait paintings','18th-century portrait paintings','19th-century portrait paintings');if(mode==='memory')cats.unshift('Portrait paintings of unidentified people');if(mode==='figure')cats.splice(0,cats.length,'Full-length portrait paintings of women','Full-length portrait paintings of men','Paintings of dancers','Paintings of standing women','Paintings of sitting women');if(mode==='group')cats.splice(0,cats.length,'Group portrait paintings','Conversation pieces','Paintings of groups of people','Paintings of families','Paintings of banquets','Paintings of people sitting at tables','Paintings of crowds');if(mode==='figure')cats.push('Full-length portrait paintings','Paintings of ballet dancers','Paintings of walking people');else if(mode==='group')cats.push('Family portrait paintings','Group portraits in art','Paintings of parties');else {cats.push('Profile portrait paintings','Three-quarter view portrait paintings','Portrait paintings of men');if(mode==='history')cats.push('20th-century portrait paintings');}if(mode==='figure')cats.push('Paintings of athletes','Paintings of musicians','Paintings of people dancing','Paintings of people walking','Paintings of people working','Paintings of reclining people','Paintings of soldiers','Paintings of children playing','Paintings of standing men','Paintings of sitting men','Paintings of ballet','Genre paintings');else if(mode==='group')cats.push('Paintings of weddings','Paintings of musicians','Paintings of markets','Paintings of taverns','Paintings of schools','Paintings of religious gatherings','Paintings of dances','Paintings of feasts','Paintings of street scenes','Paintings of children','Genre paintings','Dutch Golden Age paintings','Paintings of concerts');else cats.push('Self-portrait paintings','Portrait paintings of children','Portrait paintings of elderly people','Portrait paintings of artists','Portrait paintings of musicians','Portrait paintings of African people','Portrait paintings of Asian people','Portrait paintings of soldiers','Portrait paintings of royalty','Portrait paintings of unidentified men','Portrait paintings of unidentified women','Renaissance portraits','Baroque portrait paintings','Rococo portrait paintings','Romantic portrait paintings','Realist portrait paintings','Impressionist portrait paintings','Paintings by Rembrandt','Paintings by Diego Velázquez','Paintings by Francisco de Goya','Paintings by Élisabeth Vigée Le Brun','Paintings by John Singer Sargent','Paintings by Mary Cassatt','Paintings by Édouard Manet','Paintings by Amedeo Modigliani','Paintings by Thomas Gainsborough','Paintings by Frans Hals','Paintings by Anthony van Dyck','Paintings by Titian','Paintings by Hans Holbein the Younger','Paintings by Jean-Baptiste Greuze','Paintings by Joaquín Sorolla','Paintings by Osman Hamdi Bey','Paintings by Raja Ravi Varma','Paintings by Henry Ossawa Tanner','Paintings by Ivan Kramskoi','Paintings by Ilya Repin');const searches={
 group:['group portrait oil painting','family portrait painting','conversation piece painting','banquet painting people','wedding painting group','musicians group painting','genre painting people around table','painted group portrait','Dutch group portrait','people gathering painting'],
 figure:['full length portrait painting','standing person oil painting','dancer painting full body','seated figure painting','people working oil painting','ballet dancer painting','figure study oil painting'],
 expression:['laughing portrait painting','smiling portrait painting','portrait of a laughing man','portrait painting expression','weeping woman painting','portrait of child painting','self portrait oil painting'],
 history:['Renaissance portrait painting','Baroque portrait painting','18th century portrait painting','19th century portrait painting','early 20th century portrait painting','portrait painting Asia','portrait painting Ottoman'],
 borrowed:['portrait painting looking at viewer','front facing portrait painting','portrait painting three quarter view','portrait painting head turned','self portrait painting','portrait of a man painting','portrait of a woman painting'],
 portrait:['portrait painting looking away','portrait painting facing left','portrait painting facing right','three quarter portrait painting','portrait painting head and shoulders','portrait painting by old masters','portrait painting child','portrait painting elderly']
}[mode]||[];
const priority=mode==='group'?['Group portrait paintings','Conversation pieces','Family portrait paintings','Paintings of groups of people','Paintings of families','Paintings of banquets','Paintings of musicians','Paintings of weddings']:mode==='figure'?['Full-length portrait paintings','Full-length portrait paintings of women','Full-length portrait paintings of men','Paintings of dancers']:mode==='borrowed'?['Women looking down in art','People looking down in art','People looking up in art','Women looking up in art','Men looking up in art','Men looking down in art','Portrait paintings of men','Portrait paintings of women','Self-portrait paintings','Three-quarter view portrait paintings']:cats.slice(0,5);
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const clean=x=>{let e=document.createElement('div');e.innerHTML=x||'';return e.textContent.trim()};
const imgCache=new Map(), IMAGE_CACHE=12;
function loadImage(url,signal){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(new DOMException('Stopped','AbortError'));
    const im=new Image();im.crossOrigin='anonymous';let finished=false;
    const done=(err)=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',onAbort);im.onload=im.onerror=null;if(err){im.src='';reject(err)}else resolve(im)};
    const onAbort=()=>done(new DOMException('Stopped','AbortError'));
    const timer=setTimeout(()=>done(Error('Image timed out')),14000);
    signal?.addEventListener('abort',onAbort,{once:true});im.onload=()=>done();im.onerror=()=>done(Error('Image unavailable'));im.src=url;
  });
}
function rememberImage(url,im){if(imgCache.has(url))imgCache.delete(url);imgCache.set(url,Promise.resolve(im));while(imgCache.size>IMAGE_CACHE)imgCache.delete(imgCache.keys().next().value)}
function imageFor(x){const key=x.preview||x.url;if(imgCache.has(key)){let p=imgCache.get(key);imgCache.delete(key);imgCache.set(key,p);return p}let p=loadImage(key).catch(e=>{if(imgCache.get(key)===p)imgCache.delete(key);throw e});imgCache.set(key,p);while(imgCache.size>IMAGE_CACHE)imgCache.delete(imgCache.keys().next().value);return p}
const storeKey=mode==='group'?'group-v30':mode==='figure'?'classical-dancing-v1':'loop-'+mode+'-v100';
const dbPromise=new Promise(resolve=>{try{let q=indexedDB.open('lal-portrait-studies',1);q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains('collections'))q.result.createObjectStore('collections')};q.onsuccess=()=>resolve(q.result);q.onerror=()=>resolve(null);q.onblocked=()=>resolve(null)}catch{resolve(null)}});
async function restore(){const db=await dbPromise;if(!db)return;await new Promise(resolve=>{try{const store=db.transaction('collections').objectStore('collections');
 const read=key=>{const q=store.get(key);q.onsuccess=()=>{const saved=q.result;
 if(!saved&&key===storeKey&&mode==='figure'){read('body-v30');return}
 if(saved?.records){records=saved.records.filter(x=>x.width&&x.height&&x.preview&&x.hash&&(mode!=='borrowed'||x.date>=1400&&x.date<=1900)).map(x=>x.p?.length>=478?{...x,...faceMetrics(x.p),emotion:x.emotion??0}:x).filter(x=>mode==='group'?x.people?.length>=2:mode==='figure'?x.body?.length:mode==='borrowed'?x.irisReliable:true);sessionSeen=new Set(key===storeKey&&saved.scanVersion===102?saved.seen||[]:records.map(x=>x.id));revision++}resolve()};q.onerror=()=>resolve()};read(storeKey)}catch{resolve()}})}
let cacheTimer=0;
async function saveCache(){clearTimeout(cacheTimer);const db=await dbPromise;if(!db)return;await new Promise(resolve=>{try{let tx=db.transaction('collections','readwrite');tx.objectStore('collections').put({scanVersion:102,records:records.slice(-MAX_RECORDS),seen:[...sessionSeen].slice(-20000)},storeKey);tx.oncomplete=tx.onerror=tx.onabort=()=>resolve()}catch{resolve()}})}
function scheduleSave(){clearTimeout(cacheTimer);cacheTimer=setTimeout(saveCache,1200)}
const measurement=document.createElement('canvas'),mg=measurement.getContext('2d',{willReadFrequently:true});
const fingerprintCanvas=document.createElement('canvas');fingerprintCanvas.width=12;fingerprintCanvas.height=8;const fg=fingerprintCanvas.getContext('2d',{willReadFrequently:true});
function fingerprint(im){
 fg.drawImage(im,0,0,12,8);let d=fg.getImageData(0,0,12,8).data,g=i=>d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114,hash='';
 for(let y=0;y<8;y++)for(let x=0;x<11;x++)hash+=g(y*12+x)>g(y*12+x+1)?'1':'0';
 const palette=[0,1,2].map(k=>mean(Array.from({length:96},(_,i)=>d[i*4+k])));
 return {hash,light:mean(Array.from({length:96},(_,i)=>g(i))),palette};
}
const titleKey=x=>String(x.title||'').toLowerCase().replace(/\.[a-z]{3,4}$/,'').replace(/\b(copy|detail|crop|restored|restoration|version|retouched|edited|scan|high resolution)\b/g,'').replace(/[^\p{L}]+/gu,' ').trim();
function faceSignature(x,im){
 if(!x.p||x.p.length<468)return null;
 const p=x.p,a=p[33],b=p[263],dx=b[0]-a[0],dy=b[1]-a[1],s=Math.hypot(dx,dy);if(s<10)return null;
 const c=document.createElement('canvas');c.width=c.height=24;const g=c.getContext('2d',{willReadFrequently:true});
 const k=9/s,angle=Math.atan2(dy,dx);g.translate(12,9);g.rotate(-angle);g.scale(k,k);g.translate(-(a[0]+b[0])/2,-(a[1]+b[1])/2);g.drawImage(im,0,0);
 const d=g.getImageData(0,0,24,24).data;return Array.from({length:576},(_,i)=>Math.round(d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114));
}
function correlation(a,b){if(!a||!b||a.length!==b.length)return 0;const ma=mean(a),mb=mean(b);let ab=0,aa=0,bb=0;for(let i=0;i<a.length;i++){const x=a[i]-ma,y=b[i]-mb;ab+=x*y;aa+=x*x;bb+=y*y}return ab/Math.max(1,Math.sqrt(aa*bb))}
function duplicatePair(a,b){const h=a.hash,k=b.hash;if(!h||!k||h.length!==k.length)return false;let n=0;for(let i=0;i<h.length;i++)if(h[i]!==k[i])n++;const t=titleKey(a),u=titleKey(b);return n<=12||(n<=24&&t.length>12&&t===u)||(n<=32&&correlation(a.faceSig,b.faceSig)>.94)||correlation(a.faceSig,b.faceSig)>.975;}
const isDuplicate=h=>records.some(f=>{const k=f.hash;if(!k||k.length!==h.length)return false;let n=0;for(let i=0;i<h.length;i++)if(h[i]!==k[i]&&++n>12)return false;return true;});
async function uniquePaintings(items){const out=[];for(const x of [...items].sort((a,b)=>b.width*b.height-a.width*a.height)){if(!out.some(y=>duplicatePair(x,y)))out.push(x)}return out;}
function renderInput(im,rect,max=640){
 const [x,y,w,h]=rect,k=Math.min(max/w,max/h,1.6);
 measurement.width=Math.max(1,Math.round(w*k));measurement.height=Math.max(1,Math.round(h*k));mg.drawImage(im,x,y,w,h,0,0,measurement.width,measurement.height);
 return p=>p.map(v=>[x+v.x*w,y+v.y*h]);
}
async function detectFaces(im,rect,max){
 const coord=renderInput(im,rect,max),r=await model.detect(measurement);
 return r.faceLandmarks.map((p,i)=>{
  const pts=coord(p),b=Object.fromEntries((r.faceBlendshapes?.[i]?.categories||[]).map(x=>[x.categoryName,x.score])),e=eyeGeometry(pts),f=faceMetrics(pts,b);
  if(analysisBackend==='WASM'){
    const corners=(pts[61][1]+pts[291][1])/2,centre=(pts[13][1]+pts[14][1])/2;
    f.emotion=clamp((centre-corners)/e.distance*7,-1,1);
  }
  const mat=r.facialTransformationMatrixes?.[i]?.data;
  return {p:pts,...f,verticalModelEyes:['Left','Right'].map(side=>(b['eyeLookDown'+side]??0)-(b['eyeLookUp'+side]??0)),mid:e.mid,distance:e.distance,headPitch:mat?Math.atan2(mat[9],Math.hypot(mat[8],mat[10]))*180/Math.PI:null,yaw:mat?Math.atan2(mat[8],mat[10])*180/Math.PI:f.direction*40,outline:[10,152,234,454,127,356,172,397].map(k=>pts[k])};
 }).filter(p=>p.distance>=Math.max(8,Math.min(im.width,im.height)*.022)&&p.outline.every(q=>q.every(Number.isFinite)));
}
async function measureFace(im){
 // Painted portraits often contain incidental background faces. Keep the dominant
 // sitter only when clearly larger; otherwise reject genuine multi-person scenes.
 let got=await detectFaces(im,[0,0,im.width,im.height],768);
 const usable=a=>a.filter(x=>x.eyeOpen>=.055&&x.distance>=Math.min(im.width,im.height)*.045);
 let good=usable(got);
 if(!good.length){
  const retry=await detectFaces(im,[im.width*.12,0,im.width*.76,im.height*.68],960);
  const retryGood=usable(retry);
  if(retryGood.length)good=retryGood;
 }
 if(!good.length){
  const upper=await detectFaces(im,[im.width*.10,0,im.width*.80,im.height*.78],960);
  good=usable(upper);
 }
 if(!good.length)return null;
 good.sort((a,b)=>b.distance-a.distance);
 let x=good[0];
 if(good.length>1){
  const second=good[1];
  const dominant=x.distance/Math.max(1,second.distance)>=1.38&&second.distance<=x.distance*.74;
  const central=x.mid[0]>im.width*.22&&x.mid[0]<im.width*.78&&x.mid[1]>im.height*.12&&x.mid[1]<im.height*.86;
  if(!dominant||!central)return null;
 }
 if(x.distance<Math.min(im.width,im.height)*.045||Math.abs(x.roll)>.50||x.chin<.35||x.chin>2.7||x.mouth<.08||x.mouth>2.0)return null;
 return {...x,outline:undefined,mid:undefined,distance:undefined,quality:clamp(.65+x.eyeOpen*.9,0,1)};
}
async function measureGroup(im){
 if(im.width/im.height<.83)return null;
 let got=await detectFaces(im,[0,0,im.width,im.height],768);
 // Overlapping tiles find small faces in larger group scenes; deduplicate spatially.
 if(got.length<4||im.width/im.height>1.65){
  const horizontal=im.width>=im.height;
  const rects=horizontal?[[0,0,im.width*.63,im.height*.82],[im.width*.37,0,im.width*.63,im.height*.82]]:[[0,0,im.width,im.height*.66],[0,im.height*.34,im.width,im.height*.66]];
  for(let rect of rects){
   for(let p of await detectFaces(im,rect,640)){
    let near=got.findIndex(q=>Math.hypot(q.mid[0]-p.mid[0],q.mid[1]-p.mid[1])<Math.max(q.distance,p.distance)*.60);
    if(near<0)got.push(p);else if(p.irisReliable&&!got[near].irisReliable)got[near]=p;
   }
  }
 }
 if(got.length<2)return null;
 const biggest=Math.max(...got.map(p=>p.distance));
 const people=got.filter(p=>p.distance>=Math.max(biggest*.30,Math.min(im.width,im.height)*.031)&&p.chin>.38&&p.chin<2.8);
 if(people.length<2||people.length>7)return null;
 for(const [i,p] of people.entries())if(people.slice(i+1).some(q=>Math.hypot(p.mid[0]-q.mid[0],p.mid[1]-q.mid[1])<Math.max(p.distance,q.distance)*1.05))return null;
 const hSpread=Math.max(...people.map(p=>p.mid[0]))-Math.min(...people.map(p=>p.mid[0]));
 const vSpread=Math.max(...people.map(p=>p.mid[1]))-Math.min(...people.map(p=>p.mid[1]));
 if(Math.hypot(hSpread,vSpread)<biggest*1.1)return null;
 return {people:people.map(({mid,distance,direction,vertical,outline})=>({mid,distance,direction,vertical,outline})),direction:mean(people.map(p=>p.direction)),vertical:mean(people.map(p=>p.vertical)),yaw:mean(people.map(p=>p.yaw)),quality:clamp(.65+median(people.map(p=>p.distance))/Math.min(im.width,im.height)*2,0,1)};
}

async function measureBody(im){
 const poses=[];
 async function inspect(rect){
  const toImage=renderInput(im,rect,896);
  for(const z of (await poseModel.detect(measurement)).landmarks||[]){
   if(z.length<33)continue;
   const seen=i=>Math.min(z[i].visibility??1,z[i].presence??1);
   const core=[0,11,12,23,24,25,26,27,28];
   if(core.some(i=>seen(i)<.30)||mean(core.map(seen))<.57)continue;
   const p=toImage(z);
   const heightBody=Math.max(p[27][1],p[28][1])-p[0][1];
   if(heightBody<im.height*.37)continue;
   const ids=[0,11,12,13,14,15,16,23,24,25,26,27,28,31,32];
   const body=ids.map(i=>p[i].slice());
   for(const [foot,ankle] of [[13,11],[14,12]])if(seen(ids[foot])<.35)
     body[foot]=[body[ankle][0],body[ankle][1]+heightBody*.043];
   body.push([p[0][0],p[0][1]-heightBody*.10]);
   if(body.some(([x,y])=>!(x>0&&x<im.width&&y>0&&y<im.height)))continue;
   const gesture=(a,b)=>clamp((p[a][1]-p[b][1])/heightBody,-1,1);
   poses.push({body,heightBody,gestureX:gesture(15,11),gestureY:gesture(16,12),
    direction:clamp((p[0][0]-(p[11][0]+p[12][0])/2)/heightBody*4,-1,1),
    vertical:0,quality:mean(ids.map(seen))});
  }
 }
 await inspect([0,0,im.width,im.height]);
 if(!poses.length)await inspect([im.width*.11,0,im.width*.78,im.height]);
 poses.sort((a,b)=>b.heightBody-a.heightBody);
 if(poses.length>1&&poses[1].heightBody>poses[0].heightBody*.72)return null;
 return poses[0]||null;
}

let analysisBackend='CPU';
async function useSoftware(){
  status('Loading software analysis…');
  const {softwareDetector}=await import('../portrait-studies/fallback-v101.mjs');
  const detector=await softwareDetector(mode);
  if(mode==='figure')poseModel=detector;else model=detector;
  analysisBackend='WASM';
}
async function ensureModels(){
 if(modelPromise)return modelPromise;
 modelPromise=(async()=>{
  status('Loading painting analysis…');
  if(!document.createElement('canvas').getContext('webgl2'))return useSoftware();
  const {FaceLandmarker,PoseLandmarker,FilesetResolver}=await import(visionURL+'/vision_bundle.mjs');
  const vision=await FilesetResolver.forVisionTasks(visionURL+'/wasm');
  const task=mode==='figure'?PoseLandmarker:FaceLandmarker;
  const options=mode==='figure'?{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},runningMode:'IMAGE',numPoses:2,minPoseDetectionConfidence:.42,minPosePresenceConfidence:.45}:{baseOptions:{modelAssetPath:faceAsset},runningMode:'IMAGE',numFaces:mode==='group'?8:2,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true,minFaceDetectionConfidence:mode==='group'?.30:.37,minFacePresenceConfidence:mode==='group'?.35:.40};
  let instance;
  try{instance=await task.createFromOptions(vision,{...options,baseOptions:{...options.baseOptions,delegate:'GPU'}});analysisBackend='GPU';}
  catch(e){console.warn('GPU unavailable; using CPU',e);instance=await task.createFromOptions(vision,{...options,baseOptions:{...options.baseOptions,delegate:'CPU'}});analysisBackend='CPU';}
  if(mode==='figure')poseModel=instance;else model=instance;
 })().catch(e=>{modelPromise=null;throw e});return modelPromise;
}
const api='https://commons.wikimedia.org/w/api.php?',requestSpacing=250;let lastRequest=0,requestGate=Promise.resolve();
async function jsonRequest(url,signal){
 for(let i=0;i<3;i++){
  if(signal.aborted)throw new DOMException('Stopped','AbortError');
  const slot=requestGate.then(async()=>{await sleep(Math.max(0,requestSpacing-(Date.now()-lastRequest)));lastRequest=Date.now();});requestGate=slot.catch(()=>{});await slot;if(signal.aborted)throw new DOMException('Stopped','AbortError');
  try{
   const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
   if(r.status===429||r.status===503){await sleep(Math.min(12000,1000*(Number(r.headers.get('Retry-After'))||2**i)));continue}
   if(!r.ok)throw Error('HTTP '+r.status);let data=await r.json();if(data.error)throw Error(data.error.info||data.error.code);return data;
  }catch(e){if(signal.aborted)throw e;if(i===2)throw e;await sleep(800*(i+1))}
 }throw Error('Source temporarily rate limited');
}
function dateOf(text){const m=String(text||'').match(/(?:^|\D)(1[2-9]\d\d|20[0-2]\d)(?!\d)/);return m?Number(m[1]):0}
function candidate(page){
 const i=page.imageinfo?.[0],m=i?.extmetadata||{},lic=clean(m.LicenseShortName?.value);
 if(!i?.thumburl||!/^(public domain|cc0|pdm)/i.test(lic)||i.width<1000||i.height<1000||!/^image\/(jpeg|png|webp)$/i.test(i.mime||''))return null;
 const ratio=i.width/i.height;if(mode==='group'&&(ratio<.83||ratio>2.65)||mode==='figure'&&ratio>1.18)return null;
 if(/\b(detail|signature|verso|frame|framed|trompe l'oeil|engraving|etching|charcoal|graphite|pencil|monochrome|photograph|drawing|sketch|lithograph|print|poster|map|facsimile|study of hands)\b/i.test(page.title||''))return null;
 const year=clean(m.DateTimeOriginal?.value),date=dateOf(year);if(mode==='history'&&!date)return null;

 return {id:'commons:'+page.pageid,pageid:page.pageid,preview:i.thumburl,url:i.url,source:i.descriptionurl,title:clean(m.ObjectName?.value)||page.title.replace(/^File:/,'').replace(/\.[a-z]+$/i,''),artist:clean(m.Artist?.value),year,license:lic,date};
}
function usefulSubcat(n){return !/\b(photographs?|drawings?|engravings?|prints?|posters?|sculptures?|photography|frames|details|stamps|coins|by location|by museum|by collection|by inventory|animals?|dogs?|cats?|horses?|birds?|pets?|still life|landscapes?)\b/i.test(n)}
function queueSources(){
 const historical=['15th-century portrait paintings','16th-century portrait paintings','17th-century portrait paintings','18th-century portrait paintings','19th-century portrait paintings','Renaissance portrait paintings','Baroque portrait paintings','Dutch Golden Age portrait paintings','Portrait paintings by Rembrandt','Portrait paintings by Frans Hals','Portrait paintings by Anthony van Dyck','Portrait paintings by Diego Velázquez','Portrait paintings by Francisco de Goya','Portrait paintings by John Singer Sargent','Portrait paintings by Thomas Gainsborough','Portrait paintings by Joshua Reynolds','Portrait paintings by Titian','Portrait paintings by Élisabeth Vigée Le Brun','Portrait paintings by Jean-Auguste-Dominique Ingres','Portrait paintings by Peter Paul Rubens','Portrait paintings by Hans Holbein the Younger','Portrait paintings by Albrecht Dürer','Portrait paintings by Jean-Baptiste Greuze','Portrait paintings by Édouard Manet','Portrait paintings by Mary Cassatt','Portrait paintings by Giovanni Boldini','Portrait paintings by Anton Raphael Mengs','Portrait paintings by Angelica Kauffman'];
 const catQ=shuffle([...new Set([...(['group','figure'].includes(mode)?[]:historical),...priority,...cats])].filter(usefulSubcat)).map(cat=>({cat,depth:0,cont:{}}));
 const queryQ=shuffle([...new Set([...searches,...(mode==='group'?['family group oil painting','conversation piece painting','group portrait painting','Dutch regents group portrait','banquet painting','musical gathering painting']:mode==='figure'?['full length standing portrait oil on canvas','portrait en pied peinture','standing dancer painting','full length court portrait']:historical.map(x=>x.replace('Portrait paintings by ','')+' oil portrait'))])].filter(usefulSubcat)).map(search=>({search,cont:{}}));
 const q=[];while(catQ.length||queryQ.length){if(catQ.length)q.push(catQ.shift());if(queryQ.length)q.push(queryQ.shift())}
 return [
 ...['Paintings of solo dancers','Paintings of ballet dancers','Paintings of ballerinas','Paintings of dancers by Edgar Degas','Paintings of dancing women','Paintings of flamenco dancers'].map(cat=>({cat,depth:0,cont:{}})),
 ...['danseuse Degas','dancer painting full length','ballet dancer painting','dancing nymph painting','Spanish dancer painting','dancer portrait painting','Isadora Duncan painting','Anna Pavlova painting','danseuse peinture','dancer oil painting','maenad painting','ballet costume painting'].map(search=>({search,depth:0,cont:{}})),
 ...q
 ];
}
const sourceStatsKey='lal-dance-yield-v1';
let sourceStats={};
try{sourceStats=JSON.parse(localStorage.getItem(sourceStatsKey)||'{}')||{}}catch{}
function sourceKey(s){return s.cat?'cat:'+s.cat:'search:'+s.search}
function sourceStat(s){return sourceStats[sourceKey(s)]||={n:0,hits:Array(9).fill(0)}}
function sourcePenalty(stat){if(!stat)return 0;return Math.min(8,(stat.empty||0)*1.5+(stat.requests>=3?3*(1-(stat.unseen||0)/Math.max(1,stat.candidates||0)):0));}
function persistSourceStats(){try{localStorage.setItem(sourceStatsKey,JSON.stringify(sourceStats))}catch{}}
function rankedSource(queue,counts,turn){
  if(turn<18||turn%5===4){
   const focus=queue.findIndex(x=>!x.pages&&(mode==='figure'?/danc|danseuse|ballerina|ballet/i:mode==='group'?/family|group portrait|conversation piece|double portrait/i:mode==='expression'?/laugh|smil|weep|cry/i:/three.quarter|portrait painting/i).test(x.cat||x.search));
   return queue.splice(Math.max(0,focus),1)[0];
  }
  let best=-Infinity,index=0;
  for(let i=0;i<queue.length;i++){const source=queue[i],stat=sourceStats[sourceKey(source)];const n=stat?.n||0,hits=stat?.hits?.[0]||0;const score=(hits+1)/(n+20)*12+0.4/Math.sqrt(n+1)-(source.pages||0)*.12-sourcePenalty(stat)*.3+Math.random()*.15;if(score>best){best=score;index=i;}}
  return queue.splice(index,1)[0];
 }
let discoveryCounts={pages:0,candidates:0,queued:0};
let scanStarted=0,scanTimer=null,scanTimes=[],pipelinePhase='',timings={};
function sampleTiming(key,ms){const a=timings[key]||=([]);a.push(ms);if(a.length>50)a.shift();}
function timingLabel(key){const a=timings[key];return a?.length?(a.reduce((x,y)=>x+y,0)/a.length/1000).toFixed(2)+'s':'—';}
function rollingRate(){const now=performance.now();while(scanTimes.length&&scanTimes[0]<now-30000)scanTimes.shift();return Math.round(scanTimes.length*60000/Math.max(1000,Math.min(30000,now-scanStarted)));}
async function collect(){
 if(collectionActive||building)return;
 collectionActive=true;stopping=false;abort=new AbortController();analysed=0;checked=0;discoveryCounts={pages:0,candidates:0,queued:0};rejectionCounts={download:0,duplicate:0,landmarks:0,quality:0,framing:0};$('start').disabled=true;$('finish').disabled=false;rebuild.disabled=true;
 let scanError='',faults=0,sourceFailures=0,goodSources=0;const signal=abort.signal;
 try{
  await ready;await ensureModels();scanStarted=performance.now();scanTimes=[];timings={};pipelinePhase='Searching';scanTimer=setInterval(collectionStatus,1000);
  const queue=queueSources(),visited=new Set(queue.filter(x=>x.cat).map(x=>x.cat)),sourceSeen=new Set(records.map(x=>x.id));let fetches=0;
  // Keep source requests paced, but share download slots across pages.
  const sources=new Set(), downloads=new Set(), backlog=[];
  function schedule(pool,task,context){
   const event=task.then(value=>({pool,event,value,...context}));
   pool.add(event);
  }
  function requestPage(){
   const state=rankedSource(queue,null,fetches++);if(state.reverse===undefined)state.reverse=Math.random()<.5;const label=state.cat||state.search;
   let q=new URLSearchParams({action:'query',prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiextmetadatafilter:'LicenseShortName|ObjectName|Artist|DateTimeOriginal|Medium|ImageDescription',iiurlwidth:String(Math.max(mode==='group'?1920:mode==='figure'?1200:1440,Math.min(3840,canvas.width))),format:'json',origin:'*',...state.cont});
   if(state.cat){Object.entries({generator:'categorymembers',gcmtitle:'Category:'+state.cat,gcmtype:'file|subcat',gcmlimit:'100',gcmdir:state.reverse?'desc':'asc'}).forEach(([k,v])=>q.set(k,v))}
   else Object.entries({generator:'search',gsrsearch:state.search,gsrnamespace:'6',gsrlimit:'100'}).forEach(([k,v])=>q.set(k,v));
   const started=performance.now();return {state,label,response:jsonRequest(api+q,signal).catch(()=>null).finally(()=>{const ms=performance.now()-started;sampleTiming('source',ms);const stat=sourceStat(state);stat.seconds=(stat.seconds||0)+ms/1000;})};
  }
  while(analysed<MAX_SCAN&&records.length<MAX_RECORDS&&!signal.aborted){
   while(sources.size<5&&backlog.length<160&&queue.length&&fetches<900){
    const {state,label,response}=requestPage();
    schedule(sources,response,{state,label});
   }
   while(downloads.size<12&&backlog.length&&downloads.size+analysed<MAX_SCAN){
    const next=backlog.splice(Math.floor(Math.random()*Math.min(24,backlog.length)),1)[0],started=performance.now();
    schedule(downloads,(async()=>{
      const thumb=await loadImage(next.item.preview,signal);
      next.item.preview=thumb.src;next.item.fullPreview=thumb.src;return thumb;
     })().catch(()=>null).finally(()=>{
     sampleTiming('download',performance.now()-started);
    }),next);
   }
   if(!sources.size&&!downloads.size)break;
   pipelinePhase=downloads.size?'Waiting for images':'Waiting for source';
   const {pool,event,value,state,label,item}=await Promise.race([...downloads,...sources]);
   pool.delete(event);
   if(signal.aborted)break;
   scanLabel=label;
   if(pool===sources){
    const result=value;
    collectionStatus();
   if(!result){const stat=sourceStat(state);stat.empty=(stat.empty||0)+2;sourceFailures++;if(sourceFailures>=8&&goodSources===0)throw Error('Wikimedia is not responding. Try again later.');continue}
   const data=result;goodSources++;
   const pages=Object.values(data.query?.pages||{});discoveryCounts.pages++;discoveryCounts.candidates+=pages.filter(x=>x.ns===6).length;
   if(state.cat&&state.depth<2){
    const children=shuffle(pages.filter(x=>x.ns===14).map(x=>x.title.replace(/^Category:/,''))).filter(x=>!visited.has(x)&&usefulSubcat(x)).slice(0,state.depth===0?12:4);
    for(let cat of children){visited.add(cat);queue.splice(Math.floor(Math.random()*Math.min(queue.length+1,12)),0,{cat,depth:state.depth+1,cont:{},zones:state.zones,pages:(state.pages||0)+1})}
   }
   let items=shuffle(pages.filter(x=>x.ns===6)).map(candidate).filter(x=>x&&!sourceSeen.has(x.id)&&!sessionSeen.has(x.id));

   if(data.continue)queue.push({...state,cont:data.continue,pages:(state.pages||0)+(items.length?1:0)});
   const stat=sourceStat(state);stat.requests=(stat.requests||0)+1;stat.candidates=(stat.candidates||0)+pages.filter(x=>x.ns===6).length;stat.unseen=(stat.unseen||0)+items.length;stat.empty=items.length?Math.max(0,(stat.empty||0)-1):(stat.empty||0)+1;
   if(stat.requests%3===0)persistSourceStats();
    for(const candidate of items){
     if(sourceSeen.has(candidate.id))continue;
     sourceSeen.add(candidate.id);
     backlog.push({item:candidate,state,label});discoveryCounts.queued++;
    }

    continue;
   }
   const im=value;
   {
    if(!im){rejectionCounts.download++;collectionStatus();continue;}
    analysed++;scanTimes.push(performance.now());pipelinePhase='Analysing';sourceSeen.add(item.id);sourceStat(state).n++;
    try{
     const full=im;
     sessionSeen.add(item.id);if(analysed%10===0)scheduleSave();
     const fp=fingerprint(full);if(isDuplicate(fp.hash)){rejectionCounts.duplicate++;continue;}
     const inferenceStart=performance.now();let info;try{info=mode==='figure'?await measureBody(full):mode==='group'?await measureGroup(full):await measureFace(full);}finally{sampleTiming('inference',performance.now()-inferenceStart)}
     faults=0;
     if(!info){rejectionCounts.landmarks++;continue;}
     const record={...item,...fp,...info,width:full.naturalWidth,height:full.naturalHeight};if(record.p)record.faceSig=faceSignature(record,full);if(records.some(x=>duplicatePair(x,record))){rejectionCounts.duplicate++;continue;}
     // Store only usable measurements; keep enough metadata to test other aspect ratios.
     const fit=fitRecord(record,canvas.width,canvas.height,mode);if(!fit){rejectionCounts.framing++;continue}if(Math.min(record.width,record.height)<800||!safePainting(record,full,fit,canvas.width,canvas.height)){rejectionCounts.quality++;continue;}
     record.verifiedCrop=cropKey(fit,canvas.width,canvas.height);
     records.push(record);sourceStat(state).hits[0]++;revision++;rememberImage(record.preview,full);checked++;
     if(records.length%10===0)scheduleSave();
     const enough=2;
     if(((!sequence.length&&records.length>=enough&&(records.length<12||records.length%4===0))||(sequence.length&&records.length-lastBuildAt>=(sequence.length<10?2:12)&&Date.now()-lastAutoBuild>2200)))await compose(false);
    }catch(e){
     console.warn('Skipped painting',e);
     if(signal.aborted)break;
     sessionSeen.delete(item.id);
     if(analysisBackend!=='WASM'&&/activeTexture|WebGL|GL context|texture/i.test(e.message)){
       await useSoftware();backlog.unshift({item,state,label});continue;
     }
     if(++faults>=3)throw e;
    }
    finally{if(analysed%3===0||!sequence.length)collectionStatus();if(analysed%50===0)persistSourceStats();if(playing||analysed%3===0)await sleep(0)}
   }
  }
 }catch(e){if(!signal.aborted){scanError=e.message||String(e);console.warn(e);scanLabel=e.message;status('Collection interrupted · '+e.message)}}
 finally{
  abort.abort();clearInterval(scanTimer);scanTimer=null;persistSourceStats();collectionActive=false;stopping=false;$('finish').disabled=true;scanLabel='';await saveCache();
  try{await compose(true);await saveCache()}catch(e){status(e.message)}
  $('start').disabled=false;rebuild.disabled=false;
  if(scanError){modelPromise=null;status('Analysis stopped · '+scanError+' · '+records.length+' saved');return}
  if(!sequence.length&&sourceFailures&&!goodSources)status('Could not reach Wikimedia Commons. Saved paintings are still available.');
  else if(!sequence.length)status('Waiting for matching full-body poses · '+analysed+' analysed. Collect more paintings or choose another aspect ratio.');
  else status(prepared.size+' paintings in the loop · '+records.length+' saved · '+analysed+' newly analysed. '+(sourceFailures?'Some sources were unavailable.':'Ready.'));
 }
}
let rejectionCounts={download:0,duplicate:0,landmarks:0,quality:0,framing:0};
function collectionStatus(){
 const counts=mode==='group'?records.reduce((m,r)=>{const n=r.people.length;m[n]=(m[n]||0)+1;return m},{}):{};
 const detail=mode==='group'&&records.length?' · '+Object.entries(counts).map(([n,k])=>n+' faces × '+k).join(' / '):'';
 status('Collecting · '+analysisBackend+' · '+analysed+' / '+MAX_SCAN+' analysed · '+rollingRate()+'/min · '+records.length+' saved'+detail+' · '+prepared.size+' in loop · '+scanLabel+' · '+pipelinePhase+' · Skipped '+Object.entries(rejectionCounts).map(([k,v])=>k+' '+v).join(', '));
}
let prepared=new Map();
let lastAutoBuild=0,buildSerial=0;
async function compose(finalBuild){
 if(building){requestedBuild=true;return building}
 let serial=++buildSerial,rev=revision,w=canvas.width,h=canvas.height,zoomAtBuild=slider.value;
 building=(async()=>{
  await sleep(0);
  const unique=await uniquePaintings(records);
  const frames=new Map(),failed=new Set();
  let path=[];
  const stale=()=>serial!==buildSerial||w!==canvas.width||h!==canvas.height||zoomAtBuild!==slider.value;
  for(let attempt=0;attempt<3;attempt++){
   path=planSequence(unique.filter(x=>!failed.has(x.id)),w,h);
   if(path.length<2)break;
   const needed=new Map(path.map(x=>[x.id,x]));
   for(const id of frames.keys())if(!needed.has(id))frames.delete(id);
   for(const x of needed.values()){
    if(stale())return;
    if(frames.has(x.id))continue;
    try{
     const im=await imageFor(x);
     if(stale())return;
     const surface=document.createElement('canvas');
     surface.width=w;surface.height=h;
     if(!drawPainting(x,im,surface.getContext('2d'),w,h))throw Error('unsafe crop');
     frames.set(x.id,surface);
    }catch{failed.add(x.id)}
    await sleep(0);
   }
   if(path.every(x=>frames.has(x.id)))break;
  }
  if(stale())return;
  if(path.length<2||path.some(x=>!frames.has(x.id))){
   if(!sequence.length)status('Waiting for compatible full-body poses · '+records.length+' saved');
   return;
  }
  const wasPlaying=playing,hadSequence=sequence.length>0;
  const current=path.findIndex(x=>x.id===lastDraw?.id);
  if(hadSequence&&playing&&current<0&&!finalBuild&&frames.size<=prepared.size)return;
  drawToken++;transitioning=false;
  sequence=path;prepared=frames;lastBuildAt=records.length;lastAutoBuild=Date.now();
  index=Math.max(0,current);hold=0;present(index);
  for(let id of ['play','sources','sheet'])$(id).disabled=false;

  if(!hadSequence||wasPlaying)startPlayback();else stopPlayback();
  if(collectionActive)collectionStatus();else status(prepared.size+' compatible paintings · '+records.length+' saved');
 })().finally(()=>{building=null;if(requestedBuild){requestedBuild=false;compose(finalBuild).catch(console.warn)}});
 return building;
}
function credit(x){if($('credit'))$('credit').textContent=[x.artist,x.title,String(x.year||'').split(/date QS:|QS:P/i)[0].trim(),x.mirrored?'mirrored':''].filter(Boolean).join(' · ')}
const borderProbe=document.createElement('canvas');borderProbe.width=borderProbe.height=384;const borderCtx=borderProbe.getContext('2d',{willReadFrequently:true});
const borderCache=new WeakMap();
function safePainting(x,im,fit,w,h){
 let key=[w,h,fit.scale,fit.mid[0],fit.mid[1],fit.angle,fit.ax,fit.ay].join(':');let cache=borderCache.get(im);if(!cache){cache=new Map();borderCache.set(im,cache)}if(cache.has(key))return cache.get(key);
 let g=borderCtx;g.setTransform(384/w,0,0,384/h,0,0);g.clearRect(0,0,w,h);g.translate(fit.ax,fit.ay);g.rotate(-fit.angle);g.scale(fit.scale,fit.scale);g.translate(-fit.mid[0],-fit.mid[1]);g.drawImage(im,0,0,x.width,x.height);
 let d=g.getImageData(0,0,384,384).data,ok=true;
 for(let side=0;side<4;side++)for(let k=0;k<12;k++){let white=0,blank=0;for(let j=0;j<384;j++){let a=side<2?(j*384+(side===0?k:383-k))*4:((side===2?k:383-k)*384+j)*4;if(Math.min(d[a],d[a+1],d[a+2])>235)white++;if(d[a+3]<250)blank++}if(white>340||blank>3)ok=false}
 // Detect long, slightly slanted frame rails, including gold and dark wood.
 const light=new Float64Array(384*384);
 for(let i=0;i<light.length;i++)light[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114;
 const lum=(x,y)=>light[y*384+x];
 for(let side=0;side<4&&ok;side++)for(let k=3;k<(mode==='borrowed'&&side===3?150:115)&&ok;k+=2)for(let slope=-140;slope<=140&&ok;slope+=4){
 let hits=0,positive=0,negative=0,n=0;
 for(let j=20;j<364;j+=2){let z=Math.round(k+slope*(j-192)/384);if(z<3||z>(mode==='borrowed'&&side===3?190:150))continue;
 let a=side===0?lum(z-2,j):side===1?lum(383-z+2,j):side===2?lum(j,z-2):lum(j,383-z+2);
 let b=side===0?lum(z+2,j):side===1?lum(383-z-2,j):side===2?lum(j,z+2):lum(j,383-z-2);
 let delta=b-a;n++;if(delta>22)positive++;if(delta<-22)negative++;
 }if(n>65&&Math.max(positive,negative)/n>.76)ok=false;
 }
 cache.set(key,ok);return ok;
}
function drawPainting(x,im,g,w,h){
 const src=x.original||x,fit=fitRecord(src,w,h,mode);if(!fit||(src.verifiedCrop!==cropKey(fit,w,h)&&!safePainting(src,im,fit,w,h)))return false;
 g.save();g.beginPath();g.rect(0,0,w,h);g.clip();
 
 g.translate(fit.ax,fit.ay);g.rotate(-fit.angle);g.scale(fit.scale,fit.scale);g.translate(-fit.mid[0],-fit.mid[1]);
 // No aggressive colour grading: preserve the brushwork and palette of the source.
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.drawImage(im,0,0,src.width,src.height);g.restore();return true;
}
async function show(x,force=false){
 if(!x||(!force&&lastDraw&&x.hash===lastDraw.hash&&!!x.mirrored===!!lastDraw.mirrored))return false;
 let token=++drawToken,w=canvas.width,h=canvas.height;transitioning=true;
 try{
  let im=await imageFor(x);if(token!==drawToken||w!==canvas.width||h!==canvas.height)return false;
  if(!drawPainting(x,im,ctx,w,h))return false;
  lastDraw=x;credit(x);lastCut=performance.now();recent.push(x.hash);if(recent.length>10)recent.shift();return true;
 }catch(e){console.warn('Painted frame unavailable',e);return false}
 finally{if(token===drawToken)transitioning=false}
}
function present(i){
 const x=sequence[i];
 ctx.drawImage(prepared.get(x.id),0,0);
 lastDraw=x;credit(x);
}
function tick(t){
 if(!playing)return;
 hold+=Math.min(120,Math.max(0,t-lastTick))*(Number(speed.value)||1);
 lastTick=t;
 // Four cuts per three beats, with room to hold the final pose.
 const interval=prepared.size<4?320:[2,1,1,2][index%4]*30000/(Number(tempo.value)||120);
 if(sequence.length&&hold>=interval){
  hold=Math.min(hold-interval,interval*.5);
  index=(index+1)%sequence.length;
  present(index);
 }
 raf=requestAnimationFrame(tick);
}
function startPlayback(){
 if(playing||!sequence.length)return;
 playing=true;$('play').textContent='Pause';lastTick=performance.now();raf=requestAnimationFrame(tick);
}
function stopPlayback(){drawToken++;transitioning=false;playing=false;cancelAnimationFrame(raf);$('play').textContent='Play loop'}
$('play').onclick=()=>playing?stopPlayback():startPlayback();
$('start').onclick=collect;
$('finish').onclick=()=>{if(!collectionActive)return;stopping=true;$('finish').disabled=true;status('Finishing collection and composing…');abort?.abort()};
const rebuild=document.createElement('button');rebuild.textContent='Build from saved paintings';controls.append(rebuild);rebuild.onclick=async()=>{await ready;if(!records.length)return status('No high-resolution paintings saved yet. Collect paintings first.');rebuild.disabled=true;try{await compose(true)}finally{rebuild.disabled=collectionActive}};
const clearSources=document.createElement('button');clearSources.textContent='Delete source cache';controls.append(clearSources);
clearSources.onclick=async()=>{
 if(collectionActive||building||transitioning){status('Stop collection or pause playback before deleting the cache.');return;}
 if(!confirm('Delete saved paintings and source history for this study?'))return;
 clearSources.disabled=true;
 try{await ready;stopPlayback();drawToken++;clearTimeout(cacheTimer);
 const db=await dbPromise;if(!db)throw Error('Saved cache unavailable');
 await new Promise((resolve,reject)=>{const tx=db.transaction('collections','readwrite');tx.objectStore('collections').put({records:[],seen:[]},storeKey);tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('Cache deletion failed'))});
 records=[];sessionSeen.clear();imgCache.clear();sequence=[];prepared.clear();bank=[];recent=[];lastDraw=null;revision++;lastBuildAt=0;analysed=checked=0;index=frame=0;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);status('Source cache deleted. Collect paintings to start fresh.');
 }catch(e){status(e.message)}finally{clearSources.disabled=false}
};
const tempo=document.createElement('select');
tempo.setAttribute('aria-label','Dance tempo');
for(const bpm of [80,100,120,144,168])tempo.add(new Option(bpm+' BPM',bpm,bpm===120,bpm===120));
controls.append(tempo);
const speed=document.createElement('select');speed.setAttribute('aria-label','Playback speed');for(let n of [.25,.5,.75,1,1.25,1.5,2,3,4,6,8,12,16])speed.add(new Option(n+'× speed',n,n===1,n===1));controls.append(speed);
const ratio=document.createElement('select');ratio.setAttribute('aria-label','Artwork aspect ratio');for(const [label,w,h] of [['3:4 Portrait',1080,1440],['2:3 Figure',960,1440],['4:5 Portrait',1080,1350],['9:16 Vertical',1080,1920],['1:1 Square',1080,1080],['4:3 Landscape',1440,1080],['16:9 Landscape',1920,1080],['21:9 Wide',2520,1080],['4:1 Panoramic',3840,960]])ratio.add(new Option(label,w+'x'+h));controls.append(ratio);
ratio.value=mode==='group'?'1920x1080':mode==='figure'?'960x1440':'1080x1440';try{let v=localStorage.getItem('lal-ratio-dance');if(v&&[...ratio.options].some(o=>o.value===v))ratio.value=v}catch{}
function resize(){const [w,h]=ratio.value.split('x').map(Number);canvas.width=w;canvas.height=h;canvas.style.width='auto';canvas.style.height='auto';canvas.style.maxWidth='100%';canvas.style.maxHeight='100%';canvas.style.aspectRatio=w+'/'+h;ctx.fillStyle='#080808';ctx.fillRect(0,0,w,h);drawToken++;transitioning=false;try{localStorage.setItem('lal-ratio-dance',ratio.value)}catch{}}
resize();ratio.onchange=async()=>{resize();sequence=[];prepared.clear();bank=[];lastDraw=null;stopPlayback();await compose(true)};
const creditToggle=$('creditToggle');let showCredits=false;try{showCredits=localStorage.getItem('lal-portrait-credits')==='true'}catch{}
function updateCredits(){creditToggle.checked=showCredits;$('credit').style.display=showCredits?'':'none'}creditToggle.onchange=()=>{showCredits=creditToggle.checked;try{localStorage.setItem('lal-portrait-credits',String(showCredits))}catch{}updateCredits()};updateCredits();
function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
$('sources').onclick=()=>{const all=[...new Map(sequence.map(x=>[x.id,x])).values()];download(new Blob([JSON.stringify(all.map(({artist,title,year,license,source,mirrored})=>({artist,title,year,license,source,mirrored:!!mirrored})),null,2)],{type:'application/json'}),'classical-dancing'+'-sources.json')};
$('sheet').onclick=async()=>{let button=$('sheet');button.disabled=true;try{let s=document.createElement('canvas'),tw=160,th=Math.round(tw*canvas.height/canvas.width),cols=Math.min(8,sequence.length);s.width=tw*cols;s.height=Math.ceil(sequence.length/cols)*th;let g=s.getContext('2d');g.fillStyle='#080808';g.fillRect(0,0,s.width,s.height);for(let [i,x] of sequence.entries()){try{let im=await imageFor(x);g.save();g.translate(i%cols*tw,Math.floor(i/cols)*th);drawPainting(x,im,g,tw,th);g.restore()}catch{}}s.toBlob(b=>b&&download(b,'classical-dancing'+'-contact-sheet.jpg'),'image/jpeg',.91)}finally{button.disabled=false}};
$('full').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else canvas.requestFullscreen?.().catch(()=>status('Fullscreen not available on this device'))};
window.addEventListener('pagehide',()=>{abort?.abort();saveCache()});
const ready=restore().then(async()=>{if(records.length){status(records.length+' saved paintings · composing…');await compose(false)}else status('Ready · collect paintings to begin');}).catch(e=>status('Ready · '+e.message));
const framing=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
slider.type='range';slider.min=80;slider.max=112;slider.step=1;slider.value=92;
const zoomKey='lal-framing-dance';
try{slider.value=localStorage.getItem(zoomKey)||92}catch{}
framing.style.cssText='display:flex;align-items:center;gap:8px;font-size:12px;min-height:40px';
slider.style.cssText='width:116px;accent-color:currentColor';slider.setAttribute('aria-label','Portrait zoom');
framing.append('Zoom',slider,value);controls.append(framing);
let zoomTimer;
function updateZoom(){
 value.textContent=slider.value+'%';setZoom(Number(slider.value)/100);
 try{localStorage.setItem(zoomKey,slider.value)}catch{}
}
updateZoom();
slider.oninput=()=>{
 updateZoom();clearTimeout(zoomTimer);
 if(lastDraw&&fitRecord(lastDraw.original||lastDraw,canvas.width,canvas.height,mode))show(lastDraw,true);
 zoomTimer=setTimeout(async()=>{
  if(!records.length)return;
  sequence=[];prepared.clear();bank=[];lastDraw=null;const resume=playing;stopPlayback();
  await compose(true);
  if(!resume)stopPlayback();
  if(!sequence.length){status('No safe crops at this zoom. Adjust zoom or collect more paintings.');$('play').disabled=true}
 },200);
};



