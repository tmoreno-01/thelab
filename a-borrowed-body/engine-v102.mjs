import {classify,steerAxis,setZoom,clamp,mean,median,eyeGeometry,faceMetrics,fitRecord,planSequence,gazeBank,chooseGaze,gazeCoverage,gazeRegions,gazeZone,matchesGaze,continuousGazeEligible,continuousGazeMatch} from './composition-v102.mjs';
import {directionalSources,selectSource,COVERAGE_GOAL} from '../portrait-studies/gaze-collection-v67.mjs';
const $=id=>document.getElementById(id),canvas=$('c'),ctx=canvas.getContext('2d',{alpha:false});
const mode=window.ART_MODE||'portrait', MAX_SCAN=5000, MAX_RECORDS=5000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const status=s=>{$('status').textContent=s};
const stage=canvas.parentElement, controls=$('start').parentElement;
let records=[],collectionActive=false,stopping=false,abort=null,analysed=0,checked=0,sessionSeen=new Set(),revision=0,building=null,scanLabel='',lastBuildAt=0,requestedBuild=false;
let sequence=[],bank=[],playing=false,frame=0,lastDraw=null,lastTick=0,elapsed=0,index=0,hold=0,raf=0,drawToken=0,transitioning=false,recent=[],lookX=0,lookY=0,lastCut=0;
let coverage=Array(9).fill(0),activeGazeRegion=-1;
const regionHistory=Array.from({length:9},()=>[]);
let displayedRegion=-1,entryPending=true,nextVariation=0,lastAttempt=0,lastGoal=null;
function highlightGazeRegion(i){
 if(i===activeGazeRegion)return;const panel=$('gazeCoverage');
 if(panel){panel.querySelector('[data-region="'+activeGazeRegion+'"]')?.removeAttribute('data-active');const cell=panel.querySelector('[data-region="'+i+'"]');if(cell)cell.dataset.active='true';}
 activeGazeRegion=i;
}
function updateCoverage(){
 coverage=gazeCoverage(bank);
 const panel=$('gazeCoverage');if(!panel)return;
 for(let i=0;i<9;i++){const cell=panel.querySelector('[data-region="'+i+'"]');if(!cell)continue;cell.querySelector('strong').textContent=coverage[i];cell.dataset.level=coverage[i]===0?'empty':coverage[i]<COVERAGE_GOAL?'low':'ready';}
 $('coverageSummary').textContent=coverage.filter(n=>n>0).length+'/9 regions covered · '+bank.length+' compatible paintings';
}
function cropKey(fit,w,h){return ['v102',w,h,fit.scale,fit.mid[0],fit.mid[1],fit.angle].join(':')}
let pointer={x:0,y:0,active:false},cameraLook={x:0,y:0,active:false},camera=null,cameraModel=null,cameraRAF=0,model=null,poseModel=null,modelPromise=null;
const visionURL='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const faceAsset='https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const cats=['Profile portrait paintings of women, facing left','Profile portrait paintings of women, facing right','Three-quarter view portrait paintings of women, facing right and looking at viewer','Three-quarter view portrait paintings of women','Women looking down in art','Portrait paintings of women','Paintings by John William Godward','Paintings by William-Adolphe Bouguereau','Paintings by Franz Xaver Winterhalter','Paintings by Joseph Karl Stieler','Portrait paintings by Jean-Auguste-Dominique Ingres'];
if(mode==='borrowed')cats.unshift('People looking up in art','People looking down in art','Women looking up in art','Men looking up in art','Men looking down in art');if(mode==='expression')cats.unshift('Paintings of smiling people','Paintings of crying people','Portrait paintings of men');if(mode==='history')cats.unshift('15th-century portrait paintings','16th-century portrait paintings','17th-century portrait paintings','18th-century portrait paintings','19th-century portrait paintings');if(mode==='memory')cats.unshift('Portrait paintings of unidentified people');if(mode==='figure')cats.splice(0,cats.length,'Full-length portrait paintings of women','Full-length portrait paintings of men','Paintings of dancers','Paintings of standing women','Paintings of sitting women');if(mode==='group')cats.splice(0,cats.length,'Group portrait paintings','Conversation pieces','Paintings of groups of people','Paintings of families','Paintings of banquets','Paintings of people sitting at tables','Paintings of crowds');if(mode==='figure')cats.push('Full-length portrait paintings','Paintings of ballet dancers','Paintings of walking people');else if(mode==='group')cats.push('Family portrait paintings','Group portraits in art','Paintings of parties');else {cats.push('Profile portrait paintings','Three-quarter view portrait paintings','Portrait paintings of men');if(mode==='history')cats.push('20th-century portrait paintings');}if(mode==='figure')cats.push('Paintings of athletes','Paintings of musicians','Paintings of people dancing','Paintings of people walking','Paintings of people working','Paintings of reclining people','Paintings of soldiers','Paintings of children playing','Paintings of standing men','Paintings of sitting men','Paintings of ballet','Genre paintings');else if(mode==='group')cats.push('Paintings of weddings','Paintings of musicians','Paintings of markets','Paintings of taverns','Paintings of schools','Paintings of religious gatherings','Paintings of dances','Paintings of feasts','Paintings of street scenes','Paintings of children','Genre paintings','Dutch Golden Age paintings','Paintings of concerts');else cats.push('Self-portrait paintings','Portrait paintings of children','Portrait paintings of elderly people','Portrait paintings of artists','Portrait paintings of musicians','Portrait paintings of African people','Portrait paintings of Asian people','Portrait paintings of soldiers','Portrait paintings of royalty','Portrait paintings of unidentified men','Portrait paintings of unidentified women','Renaissance portraits','Baroque portrait paintings','Rococo portrait paintings','Romantic portrait paintings','Realist portrait paintings','Impressionist portrait paintings','Paintings by Rembrandt','Paintings by Diego Velázquez','Paintings by Francisco de Goya','Paintings by Élisabeth Vigée Le Brun','Paintings by John Singer Sargent','Paintings by Mary Cassatt','Paintings by Édouard Manet','Paintings by Amedeo Modigliani','Paintings by Thomas Gainsborough','Paintings by Frans Hals','Paintings by Anthony van Dyck','Paintings by Titian','Paintings by Hans Holbein the Younger','Paintings by Jean-Baptiste Greuze','Paintings by Joaquín Sorolla','Paintings by Osman Hamdi Bey','Paintings by Raja Ravi Varma','Paintings by Henry Ossawa Tanner','Paintings by Ivan Kramskoi','Paintings by Ilya Repin');const searches={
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
const imgCache=new Map(), IMAGE_CACHE=20;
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
const storeKey=mode==='group'?'group-v30':mode==='figure'?'body-v30':(mode==='borrowed'?'borrowed-gaze-v89':'face-classical-v43');
const dbPromise=new Promise(resolve=>{try{let q=indexedDB.open('lal-portrait-studies',1);q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains('collections'))q.result.createObjectStore('collections')};q.onsuccess=()=>resolve(q.result);q.onerror=()=>resolve(null);q.onblocked=()=>resolve(null)}catch{resolve(null)}});
async function restore(){const db=await dbPromise;if(!db)return;await new Promise(resolve=>{try{let q=db.transaction('collections').objectStore('collections').get(storeKey);q.onsuccess=()=>{const saved=q.result;if(saved?.records){records=saved.records.filter(x=>x.width&&x.height&&x.preview&&x.hash&&(mode!=='borrowed'||x.date>=1400&&x.date<=1900)).map(x=>x.verticalEvidenceVersion!==101&&x.p?.length>=478?{...x,...faceMetrics(x.p)}:x).filter(x=>mode==='group'?x.people?.length>=2:mode==='figure'?x.body?.length:mode==='borrowed'?x.irisReliable:true);sessionSeen=new Set(saved.scanVersion===102?saved.seen||[]:records.map(x=>x.id));revision++}resolve()};q.onerror=()=>resolve()}catch{resolve()}})}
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
async function uniquePaintings(items){const out=[];for(const x of [...items].sort((a,b)=>b.width*b.height-a.width*a.height)){if(mode==='borrowed'&&!x.faceSig){try{x.faceSig=faceSignature(x,await imageFor(x))}catch{}}if(!out.some(y=>duplicatePair(x,y)))out.push(x)}return out;}
function renderInput(im,rect,max=640){
 const [x,y,w,h]=rect,k=Math.min(max/w,max/h,1.6);
 measurement.width=Math.max(1,Math.round(w*k));measurement.height=Math.max(1,Math.round(h*k));mg.drawImage(im,x,y,w,h,0,0,measurement.width,measurement.height);
 return p=>p.map(v=>[x+v.x*w,y+v.y*h]);
}
async function detectFaces(im,rect,max){
 const coord=renderInput(im,rect,max),r=await model.detect(measurement);
 return r.faceLandmarks.map((p,i)=>{
  const pts=coord(p),b=Object.fromEntries((r.faceBlendshapes?.[i]?.categories||[]).map(x=>[x.categoryName,x.score])),e=eyeGeometry(pts),f=faceMetrics(pts,b);
  const mat=r.facialTransformationMatrixes?.[i]?.data;
  return {p:pts,...f,verticalModelEyes:['Left','Right'].map(side=>(b['eyeLookDown'+side]??0)-(b['eyeLookUp'+side]??0)),mid:e.mid,distance:e.distance,headPitch:mat?Math.atan2(mat[9],Math.hypot(mat[8],mat[10]))*180/Math.PI:null,yaw:mat?Math.atan2(mat[8],mat[10])*180/Math.PI:f.direction*40,outline:[10,152,234,454,127,356,172,397].map(k=>pts[k])};
 }).filter(p=>p.distance>=Math.max(8,Math.min(im.width,im.height)*.022)&&p.outline.every(q=>q.every(Number.isFinite)));
}
async function measureFace(im){
 // Painted portraits often contain incidental background faces. Keep the dominant
 // sitter only when clearly larger; otherwise reject genuine multi-person scenes.
 let got=await detectFaces(im,[0,0,im.width,im.height],768);
 const usable=a=>a.filter(x=>x.irisReliable&&x.eyeOpen>=.065&&x.distance>=Math.min(im.width,im.height)*.045);
 let good=usable(got);
 if(!good.length){
  const retry=await detectFaces(im,[im.width*.14,0,im.width*.72,im.height*.66],640);
  const retryGood=usable(retry);
  if(retryGood.length)good=retryGood;
 }
 if(!good.length&&got.some(p=>p.distance>im.width*.09)){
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
  const rects=horizontal?[[0,0,im.width*.63,im.height],[im.width*.37,0,im.width*.63,im.height]]:[[0,0,im.width,im.height*.66],[0,im.height*.34,im.width,im.height*.66]];
  for(let rect of rects){
   for(let p of await detectFaces(im,rect,640)){
    let near=got.findIndex(q=>Math.hypot(q.mid[0]-p.mid[0],q.mid[1]-p.mid[1])<Math.max(q.distance,p.distance)*.60);
    if(near<0)got.push(p);
   }
  }
 }
 if(got.length<2)return null;
 const biggest=Math.max(...got.map(p=>p.distance));
 const people=got.filter(p=>p.distance>=Math.max(biggest*.30,Math.min(im.width,im.height)*.031)&&p.chin>.38&&p.chin<2.8);
 if(people.length<2||people.length>7)return null;
 const hSpread=Math.max(...people.map(p=>p.mid[0]))-Math.min(...people.map(p=>p.mid[0]));
 const vSpread=Math.max(...people.map(p=>p.mid[1]))-Math.min(...people.map(p=>p.mid[1]));
 if(Math.hypot(hSpread,vSpread)<biggest*1.1)return null;
 return {people:people.map(({mid,distance,direction,vertical,outline})=>({mid,distance,direction,vertical,outline})),direction:mean(people.map(p=>p.direction)),vertical:mean(people.map(p=>p.vertical)),yaw:mean(people.map(p=>p.yaw)),quality:clamp(.65+median(people.map(p=>p.distance))/Math.min(im.width,im.height)*2,0,1)};
}
async function measureBody(im){
 const coord=renderInput(im,[0,0,im.width,im.height],768),r=(await poseModel.detect(measurement)).landmarks||[];
 if(r.length!==1)return null;const z=r[0],idx=[0,11,12,13,14,15,16,23,24,25,26,27,28,31,32];
 if([0,11,12,23,24,25,26,27,28].some(i=>(z[i].visibility??0)<.48))return null;
 let p=coord(z),body=idx.map(i=>p[i]);
 const heightBody=Math.max(p[27][1],p[28][1],p[31][1],p[32][1])-p[0][1];
 if(heightBody<im.height*.38||heightBody<=0)return null;
 // Include the head above the nose so crops cannot slice it.
 body.push([p[0][0],p[0][1]-heightBody*.095]);
 const g=(a,b)=>clamp((p[a][1]-p[b][1])/heightBody,-1,1);
 return {body,heightBody,gestureX:g(15,11),gestureY:g(16,12),direction:clamp((p[0][0]-(p[11][0]+p[12][0])/2)/heightBody*4,-1,1),vertical:0,quality:mean(idx.map(i=>z[i].visibility??.5))};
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
  const options=mode==='figure'?{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},runningMode:'IMAGE',numPoses:2,minPoseDetectionConfidence:.42,minPosePresenceConfidence:.45}:{baseOptions:{modelAssetPath:faceAsset},runningMode:'IMAGE',numFaces:mode==='group'?8:2,outputFaceBlendshapes:mode==='expression'||mode==='borrowed',outputFacialTransformationMatrixes:true,minFaceDetectionConfidence:mode==='group'?.35:mode==='borrowed'?.32:.48,minFacePresenceConfidence:mode==='group'?.40:mode==='borrowed'?.36:.48};
  let instance;
  try{instance=await task.createFromOptions(vision,{...options,baseOptions:{...options.baseOptions,delegate:'GPU'}});analysisBackend='GPU';}
  catch(e){console.warn('GPU unavailable; using CPU',e);instance=await task.createFromOptions(vision,{...options,baseOptions:{...options.baseOptions,delegate:'CPU'}});analysisBackend='CPU';}
  if(mode==='figure')poseModel=instance;else model=instance;
 })().catch(e=>{modelPromise=null;throw e});return modelPromise;
}
const api='https://commons.wikimedia.org/w/api.php?',requestSpacing=250;let lastRequest=0,requestGate=Promise.resolve();
async function jsonRequest(url,signal){
 for(let i=0;i<1;i++){
  if(signal.aborted)throw new DOMException('Stopped','AbortError');
  const slot=requestGate.then(async()=>{await sleep(Math.max(0,requestSpacing-(Date.now()-lastRequest)));lastRequest=Date.now();});requestGate=slot.catch(()=>{});await slot;if(signal.aborted)throw new DOMException('Stopped','AbortError');
  try{
   const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(8500)])});
   if(r.status===429||r.status===503){await sleep(Math.min(12000,1000*(Number(r.headers.get('Retry-After'))||2**i)));continue}
   if(!r.ok)throw Error('HTTP '+r.status);let data=await r.json();if(data.error)throw Error(data.error.info||data.error.code);return data;
  }catch(e){if(signal.aborted)throw e;throw e}
 }throw Error('Source temporarily rate limited');
}
function dateOf(text){const m=String(text||'').match(/(?:^|\D)(1[2-9]\d\d|20[0-2]\d)(?!\d)/);return m?Number(m[1]):0}
function candidate(page){
 const i=page.imageinfo?.[0],m=i?.extmetadata||{},lic=clean(m.LicenseShortName?.value);
 if(!i?.thumburl||!/^(public domain|cc0|pdm)/i.test(lic)||i.width<1000||i.height<1000||!/^image\/(jpeg|png|webp)$/i.test(i.mime||''))return null;
 const ratio=i.width/i.height;if(mode==='group'&&ratio<.83||mode==='figure'&&ratio>1.45)return null;
 if(/\b(detail|signature|verso|frame|framed|trompe l'oeil|engraving|etching|charcoal|graphite|pencil|monochrome|photograph|drawing|sketch|lithograph|print|poster|map|facsimile|study of hands)\b/i.test(page.title||''))return null;
 const year=clean(m.DateTimeOriginal?.value),date=dateOf(year);if(mode==='history'&&!date)return null;
 if(mode==='borrowed'&&(ratio<.48||ratio>1.18))return null;
 if(mode==='borrowed'){const medium=clean(m.Medium?.value),desc=clean(m.ImageDescription?.value),label=[page.title,medium,desc].join(' ');if(/\b(watercolou?r|gouache|illustration|cartoon|caricature|digital art|pastel|fan art|halftone|reproduction print|book illustration|chromolithograph|scan of print)\b/i.test(label))return null;if(!date||date<1400||date>1900)return null;}
 return {portraitScore:(/portrait|ritratto|bildnis|head of|buste|tête|tron[iy]e/i.test(page.title)?1:0)+(ratio>.60&&ratio<.93?.6:0),id:'commons:'+page.pageid,pageid:page.pageid,preview:i.thumburl,url:i.url,source:i.descriptionurl,title:clean(m.ObjectName?.value)||page.title.replace(/^File:/,'').replace(/\.[a-z]+$/i,''),artist:clean(m.Artist?.value),year,license:lic,date};
}
function usefulSubcat(n){return !/\b(photographs?|drawings?|engravings?|prints?|posters?|sculptures?|photography|frames|details|stamps|coins|by location|by museum|by collection|by inventory|animals?|dogs?|cats?|horses?|birds?|pets?|still life|landscapes?)\b/i.test(n)}
function queueSources(){
 const historical=['15th-century portrait paintings','16th-century portrait paintings','17th-century portrait paintings','18th-century portrait paintings','19th-century portrait paintings','Renaissance portrait paintings','Baroque portrait paintings','Dutch Golden Age portrait paintings','Portrait paintings by Rembrandt','Portrait paintings by Frans Hals','Portrait paintings by Anthony van Dyck','Portrait paintings by Diego Velázquez','Portrait paintings by Francisco de Goya','Portrait paintings by John Singer Sargent','Portrait paintings by Thomas Gainsborough','Portrait paintings by Joshua Reynolds','Portrait paintings by Titian','Portrait paintings by Élisabeth Vigée Le Brun','Portrait paintings by Jean-Auguste-Dominique Ingres','Portrait paintings by Peter Paul Rubens','Portrait paintings by Hans Holbein the Younger','Portrait paintings by Albrecht Dürer','Portrait paintings by Jean-Baptiste Greuze','Portrait paintings by Édouard Manet','Portrait paintings by Mary Cassatt','Portrait paintings by Giovanni Boldini','Portrait paintings by Anton Raphael Mengs','Portrait paintings by Angelica Kauffman'];
 const catQ=shuffle([...new Set([...(mode==='group'?[]:historical),...priority,...cats])].filter(usefulSubcat)).map(cat=>({cat,depth:0,cont:{}}));
 const queryQ=shuffle([...new Set([...searches,...(mode==='group'?['family group oil painting','conversation piece painting','group portrait painting','Dutch regents group portrait','banquet painting','musical gathering painting']:historical.map(x=>x.replace('Portrait paintings by ','')+' oil portrait'))])].filter(usefulSubcat)).map(search=>({search,cont:{}}));
 const q=[];while(catQ.length||queryQ.length){if(catQ.length)q.push(catQ.shift());if(queryQ.length)q.push(queryQ.shift())}
 if(mode!=='borrowed')return q;
 const byKey=new Map(q.map(x=>[x.cat?'cat:'+x.cat:'search:'+x.search,x]));
 const extraUp=['Saint Sebastian looking up painting','Saint Peter repentant painting','Mary Magdalene looking heavenward painting','Saint Francis ecstasy painting','Guido Reni saint looking up','El Greco saints looking up','Guercino saint in prayer'];
 const extraDown=['paintings woman reading','reading girl portrait','woman sewing painting','woman reading a letter','woman at embroidery','young woman reading portrait','head of a girl looking down','head of the virgin painting','Madonna praying portrait','Vierge en prière','young woman knitting','woman writing painting','girl reading Fragonard','woman reading fantasy portrait','girl at prayer painting','woman embroidering painting','woman winding yarn painting','girl peeling apples painting','woman at her toilette painting','Schalcken candlelight','woman reading Cassatt','Mary Magdalene reading Correggio','girl sewing Bouguereau','woman sewing Millet','woman reading Renoir','woman reading Corot','Die Briefleserin','La liseuse','La couturière peinture','La ricamatrice','La lectora pintura','Madonna del libro','Virgin in prayer Sassoferrato','woman playing the virginal','lady writing Vermeer'];
 for(const target of [...directionalSources(),...extraUp.map(search=>({search,zones:[0,1,2],cont:{},depth:0})),...extraDown.map(search=>({search,zones:[6,7,8],cont:{},depth:0}))])byKey.set(target.cat?'cat:'+target.cat:'search:'+target.search,target);
 return shuffle([...byKey.values()]);
}
const sourceStatsKey='lal-'+mode+'-source-yield-v1';
let sourceStats={};
try{sourceStats=JSON.parse(localStorage.getItem(sourceStatsKey)||'{}')||{}}catch{}
function sourceKey(s){return s.cat?'cat:'+s.cat:'search:'+s.search}
function sourceStat(s){return sourceStats[sourceKey(s)]||={n:0,hits:Array(9).fill(0)}}
function sourcePenalty(stat){if(!stat)return 0;return Math.min(8,(stat.empty||0)*1.5+(stat.requests>=3?3*(1-(stat.unseen||0)/Math.max(1,stat.candidates||0)):0));}
function persistSourceStats(){try{localStorage.setItem(sourceStatsKey,JSON.stringify(sourceStats))}catch{}}
function rankedSource(queue,counts,turn){
 if(turn%4===0){
  const i=queue.findIndex(s=>s.cat&&/portrait paintings/i.test(s.cat)&&!s.pages);
  if(i>=0)return queue.splice(i,1)[0];
 }
 // Reserve alternate source requests for the least populated row.
 const totals=[0,3,6].map(i=>counts.slice(i,i+3).reduce((s,n)=>s+Math.min(COVERAGE_GOAL,n),0));
 const row=totals[2]<=totals[0]?6:0;
 if(turn%2===0&&totals[row/3]<3*COVERAGE_GOAL){
  const i=queue.findIndex(s=>s.zones?.some(z=>z>=row&&z<row+3)&&!s.pages&&s.zones.every(z=>z>=row&&z<row+3));
  if(i>=0)return queue.splice(i,1)[0];
 }
 if(turn%9===8){const targeted=mode==='borrowed'&&turn%2===0;const pool=queue.map((s,i)=>({s,i})).filter(({s})=>!s.pages&&(!targeted||s.zones?.some(z=>counts[z]<COVERAGE_GOAL)));const choices=pool.length?pool:queue.map((s,i)=>({s,i}));return queue.splice(choices[Math.floor(Math.random()*choices.length)].i,1)[0];}
 if(mode!=='borrowed'){
  if(turn%5===4)return queue.shift();
  let best=-Infinity,index=0;
  for(let i=0;i<queue.length;i++){const source=queue[i],stat=sourceStats[sourceKey(source)];const n=stat?.n||0,hits=stat?.hits?.[0]||0;const score=(hits+1)/(n+20)*12+0.4/Math.sqrt(n+1)-(source.pages||0)*.12-sourcePenalty(stat)*.3+Math.random()*.15;if(score>best){best=score;index=i;}}
  return queue.splice(index,1)[0];
 }
 
 const deficit=counts.map(n=>n===0?4:Math.max(0,(COVERAGE_GOAL-n)/COVERAGE_GOAL));
 // Bias existing deficit-aware selector using observed useful yield, with smoothing.
 const ranked=queue.map(s=>{const stat=sourceStats[sourceKey(s)];const reward=stat?stat.hits.reduce((a,h,i)=>a+h*deficit[i],0)/Math.max(20,(stat.seconds||0)+(stat.n||0)*.1):0;return {...s,pages:(s.pages||0)+sourcePenalty(stat)-Math.min(5,reward*12)+Math.random()*2,original:s}});
 if(turn%11===10){const broad=queue.findIndex(x=>!x.zones?.length&&x.cat&&/portrait paintings/i.test(x.cat));if(broad>=0)return queue.splice(broad,1)[0];}
 const chosen=selectSource(ranked,counts,turn).original;
 return queue.splice(queue.indexOf(chosen),1)[0];
}
let discoveryCounts={pages:0,candidates:0,queued:0};
let scanStarted=0,scanTimer=null,scanTimes=[],pipelinePhase='',timings={};
function sampleTiming(key,ms){const a=timings[key]||=([]);a.push(ms);if(a.length>50)a.shift();}
function timingLabel(key){const a=timings[key];return a?.length?(a.reduce((x,y)=>x+y,0)/a.length/1000).toFixed(2)+'s':'—';}
function rollingRate(){const now=performance.now();while(scanTimes.length&&scanTimes[0]<now-30000)scanTimes.shift();return Math.round(scanTimes.length*60000/Math.max(1000,Math.min(30000,now-scanStarted)));}
async function collect(){
 if(collectionActive||building)return;
 collectionActive=true;stopping=false;abort=new AbortController();analysed=0;checked=0;discoveryCounts={pages:0,candidates:0,queued:0};rejectionCounts={download:0,duplicate:0,landmarks:0,quality:0,gaze:0};$('start').disabled=true;$('finish').disabled=false;rebuild.disabled=true;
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
   const state=rankedSource(queue,coverage,fetches);if(state.reverse===undefined)state.reverse=Math.random()<.5;const label=(state.zones?.length?'Targeting '+state.zones.map(i=>gazeRegions[i].label).join(', ')+' · ':'Exploring · ')+(state.cat||state.search);fetches++;
   let q=new URLSearchParams({action:'query',prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiextmetadatafilter:'LicenseShortName|ObjectName|Artist|DateTimeOriginal|Medium|ImageDescription',iiurlwidth:'1600',format:'json',origin:'*',...state.cont});
   if(state.cat){Object.entries({generator:'categorymembers',gcmtitle:'Category:'+state.cat,gcmtype:'file|subcat',gcmlimit:'48',gcmdir:state.reverse?'desc':'asc'}).forEach(([k,v])=>q.set(k,v))}
   else Object.entries({generator:'search',gsrsearch:state.search,gsrnamespace:'6',gsrlimit:'48'}).forEach(([k,v])=>q.set(k,v));
   const started=performance.now();return {state,label,response:jsonRequest(api+q,signal).catch(()=>null).finally(()=>{const ms=performance.now()-started;sampleTiming('source',ms);const stat=sourceStat(state);stat.seconds=(stat.seconds||0)+ms/1000;})};
  }
  while(analysed<MAX_SCAN&&records.length<MAX_RECORDS&&!signal.aborted){
   while(sources.size<3&&backlog.length<85&&queue.length&&fetches<900){
    const {state,label,response}=requestPage();
    schedule(sources,response,{state,label});
   }
   while(downloads.size<12&&backlog.length&&downloads.size+analysed<MAX_SCAN){
    // Prioritise scarce directions at download time too. Keep every fifth slot FIFO.
    let slot=0,best=-Infinity;
    if((analysed+downloads.size)%5)backlog.forEach(({state,item},i)=>{
     const score=Math.max(0,...(state.zones||[]).map(z=>1/(1+coverage[z])+(coverage[z]===0?.75:0)))+item.portraitScore*.46+Math.random()*.12-i*.003;
     if(score>best){best=score;slot=i}
    });
    const next=backlog.splice(slot,1)[0],started=performance.now();
    schedule(downloads,(async()=>{
      const thumb=await loadImage(next.item.preview,signal);
      // The 1600px Commons thumbnail is the working master: large enough for
      // face landmarks and display, without paying for a second original-file transfer.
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
   if(mode==='borrowed'&&state.zones?.length){const vertical=state.zones.every(z=>z<3||z>5);if(vertical){const pattern=state.zones[0]<3?/ascension|assumption|ecstasy|vision|heaven|prayer|adoration|looking up/i:/reading|letter|book|downcast|looking down|penitent|mourning/i;items.sort((a,b)=>Number(pattern.test(b.title))-Number(pattern.test(a.title)));}}
   if(data.continue)queue.push({...state,cont:data.continue,pages:(state.pages||0)+(items.length?1:0)});
   const stat=sourceStat(state);stat.requests=(stat.requests||0)+1;stat.candidates=(stat.candidates||0)+pages.filter(x=>x.ns===6).length;stat.unseen=(stat.unseen||0)+items.length;stat.empty=items.length?Math.max(0,(stat.empty||0)-1):(stat.empty||0)+1;
   if(stat.requests%3===0)persistSourceStats();
    for(const candidate of items){
     if(sourceSeen.has(candidate.id))continue;
     sourceSeen.add(candidate.id);
     backlog.push({item:candidate,state,label});discoveryCounts.queued++;
    }
    if(mode==='borrowed')backlog.sort((a,b)=>Number(b.state.zones?.some(z=>coverage[z]===0)||false)-Number(a.state.zones?.some(z=>coverage[z]===0)||false));
    continue;
   }
   const im=value;
   {
    if(!im){rejectionCounts.download++;collectionStatus();continue;}
    if(im.screened){analysed++;scanTimes.push(performance.now());sessionSeen.add(item.id);if(analysed%10===0)scheduleSave();rejectionCounts.landmarks++;collectionStatus();continue;}
    analysed++;scanTimes.push(performance.now());pipelinePhase='Analysing';sourceSeen.add(item.id);sourceStat(state).n++;
    try{
     const full=im;
     sessionSeen.add(item.id);if(analysed%10===0)scheduleSave();
     const fp=fingerprint(full);if(isDuplicate(fp.hash)){rejectionCounts.duplicate++;continue;}
     const inferenceStart=performance.now();let info;try{info=mode==='figure'?await measureBody(full):mode==='group'?await measureGroup(full):await measureFace(full);}finally{sampleTiming('inference',performance.now()-inferenceStart)}
     faults=0;
     if(!info){rejectionCounts.landmarks++;continue;}
     const record={...item,...fp,...info,width:full.naturalWidth,height:full.naturalHeight};if(mode==='borrowed')record.faceSig=faceSignature(record,full);if(records.some(x=>duplicatePair(x,record))){rejectionCounts.duplicate++;continue;}
     // Store only usable measurements; keep enough metadata to test other aspect ratios.
     const fit=fitRecord(record,canvas.width,canvas.height,mode);if(Math.min(record.width,record.height)<800||!fit||fit.scale>(mode==='borrowed'?1.48:1.15)||!safePainting(record,full,fit,canvas.width,canvas.height)){rejectionCounts[record.eyeRejected?'gaze':'quality']++;continue;}
     record.verifiedCrop=cropKey(fit,canvas.width,canvas.height);
     if(mode==='borrowed'&&!continuousGazeEligible(record)){rejectionCounts.gaze++;continue;}
     records.push(record);if(mode!=='borrowed')sourceStat(state).hits[0]++;revision++;rememberImage(record.preview,full);checked++;
     if(mode==='borrowed'){
      const fresh=gazeBank([record],canvas.width,canvas.height).filter(x=>continuousGazeEligible(x));
      if(fresh.length){const before=gazeCoverage(bank);bank.push(...fresh);updateCoverage();const stat=sourceStat(state);coverage.forEach((n,i)=>{stat.hits[i]+=Math.max(0,n-before[i])});if(!sequence.length)await compose(false);}
     }
     if(records.length%10===0)scheduleSave();
     const enough=mode==='group'?5:10;
     if(mode!=='borrowed'&&((!sequence.length&&records.length>=enough)||(sequence.length&&records.length-lastBuildAt>=30&&Date.now()-lastAutoBuild>10000)))await compose(false);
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
  if(mode==='borrowed')status(bank.length+' compatible paintings · '+records.length+' saved · '+analysed+' newly analysed. '+(sourceFailures?'Some sources were unavailable.':'Collect again to fill missing regions.'));
  else if(!sequence.length)status('No compatible sequence yet · '+analysed+' analysed. Collect more paintings or choose another aspect ratio.');
  else status(sequence.length+' paintings in the loop · '+records.length+' saved · '+analysed+' newly analysed. '+(sourceFailures?'Some sources were unavailable.':'Ready.'));
 }
}
let rejectionCounts={download:0,duplicate:0,landmarks:0,quality:0,gaze:0};
function collectionStatus(){status('Collecting · '+(analysisBackend+' · ')+analysed+' / '+MAX_SCAN+' analysed · '+Math.round(analysed*60000/Math.max(1000,performance.now()-scanStarted))+'/min avg · '+rollingRate()+'/min recent · '+records.length+' saved'+(mode==='borrowed'?' · '+bank.length+' gaze-ready':sequence.length?' · '+sequence.length+' playing':'')+' · '+scanLabel+' · '+pipelinePhase+' · Discovery '+discoveryCounts.pages+' pages / '+discoveryCounts.candidates+' files / '+discoveryCounts.queued+' queued · Mean source '+timingLabel('source')+' / image '+timingLabel('download')+' / inference '+timingLabel('inference')+(mode==='borrowed'?' · Skipped: '+Object.entries(rejectionCounts).map(([k,v])=>k+' '+v).join(', '):''))}
let lastAutoBuild=0,buildSerial=0;
async function compose(finalBuild){
 if(building){requestedBuild=true;return building}
 let serial=++buildSerial,rev=revision,w=canvas.width,h=canvas.height,zoomAtBuild=slider.value;
 building=(async()=>{
  await sleep(0);
  const unique=await uniquePaintings(records);
  if(mode==='borrowed'){
   // Recheck older cached paintings and new crop settings; never count a bad border as coverage.
   const eligible=gazeBank(unique,w,h);
   const verified=[];
   const originals=new Map(records.map(x=>[x.id,x]));
   for(const [i,x] of eligible.entries()){
    const upcoming=eligible[i+3];
    if(upcoming&&upcoming.verifiedCrop!==cropKey(upcoming.fit,w,h))imageFor(upcoming).catch(()=>{});
    if(serial!==buildSerial||w!==canvas.width||h!==canvas.height||zoomAtBuild!==slider.value)return;
    const key=cropKey(x.fit,w,h),original=originals.get(x.id);
    if(original.verifiedCrop!==key){
     try{const im=await imageFor(x);if(!safePainting(x,im,x.fit,w,h))continue;Object.assign(original,{verifiedCrop:key,region:x.region,direction:x.direction,vertical:x.vertical,verticalConfirmed:x.verticalConfirmed,verticalEvidenceVersion:x.verticalEvidenceVersion});}catch{continue}
    }
    if(continuousGazeEligible(x)){
     x.verifiedCrop=key;
     verified.push(x);
     if(!sequence.length){
      bank=verified.slice();updateCoverage();if(!playing)startPlayback();
     }
    }
   }
   if(serial!==buildSerial||w!==canvas.width||h!==canvas.height||zoomAtBuild!==slider.value)return;
   const hadSequence=sequence.length>0,wasPlaying=playing;
   bank=verified;updateCoverage();
   // Keep a representative contact sheet, not a costly non-interactive loop optimisation.
   const sample=new Map();
   for(const {x,y} of gazeRegions)for(const item of bank.filter(p=>matchesGaze(p,x,y)).slice(0,6))sample.set(item.id,item);
   sequence=[...sample.values()];lastBuildAt=records.length;lastAutoBuild=Date.now();
   for(const id of ['play','sources','sheet'])$(id).disabled=!bank.length;
   if(bank.length&&(!hadSequence||wasPlaying))startPlayback();
   if(!bank.length)stopPlayback();
   if(collectionActive)collectionStatus();else status(bank.length+' gaze-ready paintings · '+records.length+' saved');
   scheduleSave();return;
  }
  let path=planSequence(unique,w,h,mode);
  if(path.length<2){if(!sequence.length&&!collectionActive)status('No compatible sequence at this aspect ratio. Collect more paintings.');return}
  let newBank=mode==='borrowed'?gazeBank(unique,w,h):[];
  // First images are decoded before swapping the running film.
  const usable=(await Promise.all(path.slice(0,5).map(async x=>{try{await imageFor(x);return x}catch{return null}}))).filter(Boolean);
  if(serial!==buildSerial||w!==canvas.width||h!==canvas.height)return;
  if(!usable.length)return;
  const wasPlaying=playing,hadSequence=sequence.length>0;
  sequence=path;bank=newBank;lastBuildAt=records.length;lastAutoBuild=Date.now();index=Math.max(0,sequence.indexOf(usable[0]));elapsed=0;hold=0;
  if(!hadSequence||!lastDraw||!fitRecord(lastDraw.original||lastDraw,w,h,mode)){await show(usable[0],true)}
  for(let id of ['play','sources','sheet'])$(id).disabled=false;
  if(mode==='borrowed'&&!bank.length)status('More paintings with visible eyes are needed for responsive gaze.');
  if(!hadSequence||wasPlaying)startPlayback();else stopPlayback();
  if(collectionActive)collectionStatus();else if(finalBuild)status(sequence.length+' compatible paintings · '+records.length+' saved');
 })().finally(()=>{building=null;if(requestedBuild){requestedBuild=false;compose(finalBuild).catch(console.warn)}});
 return building;
}
function credit(x){if($('credit'))$('credit').textContent=[x.artist,x.title,String(x.year||'').split(/date QS:|QS:P/i)[0].trim(),x.mirrored?'mirrored':''].filter(Boolean).join(' · ')}
const borderProbe=document.createElement('canvas');borderProbe.width=borderProbe.height=384;const borderCtx=borderProbe.getContext('2d',{willReadFrequently:true});
const borderCache=new WeakMap();
function clearEyes(x,im){
 if(!x.p||x.p.length<478)return false;
 if(x.verticalEvidenceVersion===101)return continuousGazeEligible(x);
 const pixelEyes=[];
 const p=x.p,c=document.createElement('canvas');c.width=96;c.height=64;const g=c.getContext('2d',{willReadFrequently:true});
 for(const [a,b,u,l,i] of [[33,133,159,145,468],[362,263,386,374,473]]){
 const A=p[a],B=p[b],width=Math.hypot(B[0]-A[0],B[1]-A[1]),angle=Math.atan2(B[1]-A[1],B[0]-A[0]),co=Math.cos(angle),si=Math.sin(angle);
 const project=q=>[(q[0]-A[0])*co+(q[1]-A[1])*si,-(q[0]-A[0])*si+(q[1]-A[1])*co];
 const top=project(p[u])[1],bottom=project(p[l])[1],height=bottom-top,iris=project(p[i]);
 if(width<24||height/width<.07||iris[1]<top||iris[1]>bottom)return false;
 g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,96,64);g.scale(96/width,64/height);g.translate(0,-top);g.rotate(-angle);g.translate(-A[0],-A[1]);g.drawImage(im,0,0);
 const d=g.getImageData(0,0,96,64).data,L=(xx,yy)=>{let j=(yy*96+xx)*4;return d[j]*.299+d[j+1]*.587+d[j+2]*.114};
 const ix=iris[0]/width*96,iy=(iris[1]-top)/height*64;
 let samples=[];for(let yy=10;yy<54;yy++)for(let xx=18;xx<78;xx++)if(((xx-48)/32)**2+((yy-32)/24)**2<1)samples.push(L(xx,yy));
 samples.sort((a,b)=>a-b);const dark=samples[Math.floor(samples.length*.18)],bright=samples[Math.floor(samples.length*.85)];
 if(bright-dark<20)return false;
 // Require a locally distinct pupil against its surrounding iris/sclera.
 let core=0,ring=0,nc=0,nr=0;
 for(let yy=8;yy<56;yy++)for(let xx=8;xx<88;xx++){
 const rr=((xx-ix)/12)**2+((yy-iy)/15)**2;
 if(rr<.36){core+=L(xx,yy);nc++}else if(rr>1&&rr<2.2){ring+=L(xx,yy);nr++}
 }
 if(!nc||!nr||ring/nr-core/nc< -4)return false;
 // Estimate the dark pupil locally around the landmark rather than averaging
 // the entire eye (eyelashes and upper lid bias the old centroid).
 let sx=0,sy=0,sw=0;
 for(let yy=6;yy<58;yy++)for(let xx=8;xx<88;xx++){
 const dist=((xx-ix)/19)**2+((yy-iy)/19)**2;
 if(dist>1)continue;
 const weight=Math.max(0,dark+12-L(xx,yy))*(1-dist*.5);
 sx+=xx*weight;sy+=yy*weight;sw+=weight;
 }
 if(!sw||Math.abs(sx/sw-ix)>15||Math.abs(sy/sw-iy)>15)return false;
 // Search within the actual eyelid polygon, not the rectangular crop.
 const lidIds=a===33?[33,160,159,158,133,153,145,144]:[362,385,386,387,263,373,374,380];
 const poly=lidIds.map(id=>{const z=project(p[id]);return [z[0]/width*96,(z[1]-top)/height*64]});
 const inside=(xx,yy)=>{let yes=false;for(let j=0,k=poly.length-1;j<poly.length;k=j++){const A=poly[j],B=poly[k];if((A[1]>yy)!==(B[1]>yy)&&xx<(B[0]-A[0])*(yy-A[1])/(B[1]-A[1])+A[0])yes=!yes}return yes};
 let best=null;
 const ry=Math.min(18,Math.max(7,7*64*width/(96*height)));
 for(let cy=10;cy<=54;cy+=2)for(let cx=16;cx<=80;cx+=2){
 if(!inside(cx,cy))continue;
 let core=0,ring=0,nc=0,nr=0;
 for(let dy=-18;dy<=18;dy+=2)for(let dx=-12;dx<=12;dx+=2){
 const xx=cx+dx,yy=cy+dy;if(xx<0||xx>=96||yy<0||yy>=64||!inside(xx,yy))continue;
 const rr=(dx/7)**2+(dy/ry)**2;
 if(rr<=.45){core+=L(xx,yy);nc++}else if(rr>=1.2&&rr<=2.8){ring+=L(xx,yy);nr++}
 }
 if(nc<5||nr<12)continue;
 const contrast=ring/nr-core/nc;
 const score=contrast-.055*(bright-dark)*(((cx-ix)/9)**2+((cy-iy)/10)**2);
 if(!best||score>best.score)best={cx,cy,score};
 }
 if(!best||best.score<Math.max(8,(bright-dark)*.09))return false;
 pixelEyes.push({x:(best.cx-48)/96,y:(best.cy-32)/64,
  corner:(top+best.cy/64*height)/width,irisCorner:iris[1]/width,opening:height/width});
 }
 const result=classify(x,pixelEyes);
 if(!result)return false;
 Object.assign(x,result);
 return true;
}
function safePainting(x,im,fit,w,h){
 let key=[w,h,fit.scale,fit.mid[0],fit.mid[1],fit.angle].join(':');let cache=borderCache.get(im);if(!cache){cache=new Map();borderCache.set(im,cache)}if(cache.has(key))return cache.get(key);
 let g=borderCtx;g.setTransform(384/w,0,0,384/h,0,0);g.clearRect(0,0,w,h);g.translate(fit.ax,fit.ay);g.rotate(-fit.angle);g.scale(fit.scale,fit.scale);g.translate(-fit.mid[0],-fit.mid[1]);g.drawImage(im,0,0,x.width,x.height);
 let d=g.getImageData(0,0,384,384).data,ok=true;
 if(mode==='borrowed'){
 if(!clearEyes(x,im)){x.eyeRejected=true;cache.set(key,false);return false;}
 let colored=0,total=0;
 for(let i=0;i<d.length;i+=16){let r=d[i],g=d[i+1],b=d[i+2];if(d[i+3]<250)continue;total++;if(Math.max(r,g,b)-Math.min(r,g,b)>22)colored++;}
 if(!total||colored/total<.10){cache.set(key,false);return false;}
 }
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
 const src=x.original||x,fit=fitRecord(src,w,h,mode);if(!fit||fit.scale>1.48||(src.verifiedCrop!==cropKey(fit,w,h)&&!safePainting(src,im,fit,w,h)))return false;
 g.save();g.beginPath();g.rect(0,0,w,h);g.clip();
 
 g.translate(fit.ax,fit.ay);g.rotate(-fit.angle);g.scale(fit.scale,fit.scale);g.translate(-fit.mid[0],-fit.mid[1]);
 // No aggressive colour grading: preserve the brushwork and palette of the source.
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.drawImage(im,0,0,src.width,src.height);g.restore();return true;
}
// Only whole paintings enter playback. Empty cells do not count substitutes.
function selectPortrait(bank,goal,region,missing,previous,recent,move){
 const pool=missing?bank:bank.filter(x=>x.region===region);
 let best=null,min=Infinity;
 for(const x of pool){
  const yaw=clamp(x.nose*2.8,-1,1);
  const d=Math.hypot(x.direction-goal.x,(x.vertical-goal.y)*1.16,(yaw-goal.x*.8)*.56);
  const opposite=(x.direction*goal.x<-.06?1:0)+(x.vertical*goal.y<-.07?1:0);
  const reuse=move?(x.hash===previous?.hash?0.32:recent.includes(x.hash)?.085:0):0;
  const score=d+opposite+reuse+(1-(x.quality??1))*.12;
  if(score<min){min=score;best=x}
 }
 return best;
}
function gazeGoal(){return {x:lookX,y:lookY}}
async function show(x,force=false){
 if(!x||(!force&&lastDraw&&x.hash===lastDraw.hash&&!!x.mirrored===!!lastDraw.mirrored))return false;
 let token=++drawToken,w=canvas.width,h=canvas.height;transitioning=true;
 try{
  let im=await imageFor(x);if(token!==drawToken||w!==canvas.width||h!==canvas.height)return false;
  if(mode==='borrowed'&&!force){const goal=gazeGoal();if(!playing||!continuousGazeMatch(x,goal.x,goal.y))return false;}
  if(!drawPainting(x,im,ctx,w,h)){if(mode==='borrowed')bank=bank.filter(z=>z.hash!==x.hash);updateCoverage();return false;}
  lastDraw=x;credit(x);lastCut=performance.now();recent.push(x.hash);if(recent.length>10)recent.shift();return true;
 }catch(e){console.warn('Painted frame unavailable',e);if(mode==='borrowed'&&token===drawToken){bank=bank.filter(z=>z.hash!==x.hash);updateCoverage()}return false}
 finally{if(token===drawToken)transitioning=false}
}
function duration(i){
 if(sequence.length<2)return 600;
 const phase=i/sequence.length*Math.PI*2;
 if(mode==='group')return 360+140*(1+Math.cos(phase))/2;
 if(mode==='figure')return 210+100*(1+Math.cos(phase*2))/2;
 if(mode==='expression')return 230+140*Math.abs(Math.cos(phase));
 if(mode==='history')return 290+100*Math.abs(Math.cos(phase));
 return 200+120*Math.abs(Math.cos(phase));
}
function preloadAround(i){
 if(mode==='borrowed'){
  const warmed=new Set();
  for(const item of bank)if(!warmed.has(item.region)){
   warmed.add(item.region);imageFor(item).catch(()=>{});
  }
  return;
 }
 for(let j=1;j<=4;j++)if(sequence.length)imageFor(sequence[(i+j)%sequence.length]).catch(()=>{})}
const gazeError=document.createElement('div');gazeError.textContent='Error';gazeError.setAttribute('role','status');gazeError.style.cssText='position:absolute;bottom:8px;left:8px;background:#1119;padding:4px;color:#ddd;font:12px system-ui;visibility:hidden;pointer-events:none;z-index:4';stage.append(gazeError);
function tick(t){
 if(!playing)return;const dt=Math.min(100,Math.max(0,t-lastTick));lastTick=t;const rate=Number(speed.value)||1;elapsed+=dt*rate;
 if(mode==='borrowed'){
  const input=cameraLook.active?cameraLook:pointer.active?pointer:{x:0,y:0};
  const alpha=1-Math.exp(-dt/(cameraLook.active?45:21)),band=cameraLook.active?.045:.018;
  lookX=steerAxis(lookX+(input.x-lookX)*alpha,lookX,band);
  lookY=steerAxis(lookY+(input.y-lookY)*alpha,lookY,band);

  const goal=gazeGoal();
  const zx=gazeZone(goal.x),zy=gazeZone(goal.y),region=(zy+1)*3+zx+1;
  const entered=region!==activeGazeRegion;
  if(entered){
   // Invalidate slow downloads from a region we have already left.
   if(transitioning){drawToken++;transitioning=false;}
   entryPending=true;lastAttempt=0;lastGoal=null;
  }
  highlightGazeRegion(region);
  const missing=!coverage[region];
  const moved=!lastGoal||Math.hypot(goal.x-lastGoal.x,goal.y-lastGoal.y)>(cameraLook.active?.135:.086);
  const stale=!missing&&lastDraw?.region!==region;
  const errorText='Nearest portrait · '+gazeRegions[region].label+' unavailable';
  if(gazeError.textContent!==errorText)gazeError.textContent=errorText;
  gazeError.style.visibility=missing?'visible':'hidden';
  if(bank.length&&!transitioning&&(entryPending||moved||stale||!lastDraw||lastGoal?.size!==bank.length)
    &&(entryPending||t-lastCut>clamp(78/rate,38,200))){
   const best=selectPortrait(bank,goal,region,missing,lastDraw,recent,moved||entryPending);
   const commit=()=>{
    if(!playing||activeGazeRegion!==region)return;
    lastGoal={...goal,size:bank.length};entryPending=false;
   };
   if(best.hash===lastDraw?.hash)commit();
   else show(best,missing).then(ok=>{if(ok)commit()});
  }
 }else{
  hold+=dt*rate;
  if(!transitioning&&sequence.length&&hold>=duration(index)){
   hold=0;index=(index+1)%sequence.length;show(sequence[index]).then(ok=>{if(!ok)hold=duration(index)});preloadAround(index);
  }
 }
 raf=requestAnimationFrame(tick);
}
function startPlayback(){if(playing)return;playing=true;$('play').textContent='Pause';lastTick=performance.now();preloadAround(index);raf=requestAnimationFrame(tick)}
function stopPlayback(){if(mode==='borrowed'){if(transitioning){drawToken++;transitioning=false;}entryPending=true;}highlightGazeRegion(-1);gazeError.style.visibility='hidden';playing=false;cancelAnimationFrame(raf);$('play').textContent='Play loop'}
$('play').onclick=()=>playing?stopPlayback():startPlayback();
$('start').onclick=collect;
$('finish').onclick=()=>{if(!collectionActive)return;stopping=true;$('finish').disabled=true;status('Finishing collection and composing…');abort?.abort()};
const rebuild=document.createElement('button');rebuild.textContent='Build from saved paintings';controls.append(rebuild);rebuild.onclick=async()=>{await ready;if(!records.length)return status('No high-resolution paintings saved yet. Collect paintings first.');rebuild.disabled=true;try{await compose(true)}finally{rebuild.disabled=collectionActive}};
const clearSources=document.createElement('button');clearSources.textContent='Delete source cache';controls.append(clearSources);
clearSources.onclick=async()=>{
 if(collectionActive||building||transitioning){status('Stop collection or pause playback before deleting the cache.');return;}
 if(!confirm('Delete saved paintings and source history for A Borrowed Body?'))return;
 clearSources.disabled=true;
 try{await ready;stopPlayback();drawToken++;clearTimeout(cacheTimer);
 const db=await dbPromise;if(!db)throw Error('Saved cache unavailable');
 await new Promise((resolve,reject)=>{const tx=db.transaction('collections','readwrite');tx.objectStore('collections').delete(storeKey);tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('Cache deletion failed'))});
 records=[];sessionSeen.clear();imgCache.clear();sequence=[];bank=[];updateCoverage();recent=[];for(const history of regionHistory)history.length=0;displayedRegion=-1;entryPending=true;lastDraw=null;revision++;lastBuildAt=0;analysed=checked=0;index=frame=0;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);status('Source cache deleted. Collect paintings to start fresh.');
 }catch(e){status(e.message)}finally{clearSources.disabled=false}
};
const speed=document.createElement('select');speed.setAttribute('aria-label','Playback speed');for(let n of [.25,.5,.75,1,1.25,1.5,2,3,4,6,8,12,16])speed.add(new Option(n+'× speed',n,n===1,n===1));controls.append(speed);
const ratio=document.createElement('select');ratio.setAttribute('aria-label','Artwork aspect ratio');for(const [label,w,h] of [['3:4 Portrait',1080,1440],['4:5 Portrait',1080,1350],['9:16 Vertical',1080,1920],['1:1 Square',1080,1080],['4:3 Landscape',1440,1080],['16:9 Landscape',1920,1080],['21:9 Wide',2520,1080],['4:1 Panoramic',3840,960]])ratio.add(new Option(label,w+'x'+h));controls.append(ratio);
ratio.value=mode==='group'?'1920x1080':'1080x1440';try{let v=localStorage.getItem('lal-ratio-'+mode);if(v&&[...ratio.options].some(o=>o.value===v))ratio.value=v}catch{}
function resize(){const [w,h]=ratio.value.split('x').map(Number);canvas.width=w;canvas.height=h;canvas.style.width='auto';canvas.style.height='auto';canvas.style.maxWidth='100%';canvas.style.maxHeight='100%';canvas.style.aspectRatio=w+'/'+h;ctx.fillStyle='#080808';ctx.fillRect(0,0,w,h);drawToken++;transitioning=false;try{localStorage.setItem('lal-ratio-'+mode,ratio.value)}catch{}}
resize();ratio.onchange=async()=>{resize();sequence=[];bank=[];updateCoverage();lastDraw=null;stopPlayback();await compose(true)};
window.addEventListener('pointermove',e=>{const r=canvas.getBoundingClientRect();
 const y=(e.clientY-r.top)/Math.max(1,r.height),x=(e.clientX-r.left)/Math.max(1,r.width);
 pointer={x:clamp((x-.5)*2,-1,1),y:clamp((y-.39)/(y<.39?.39:.61),-1,1),active:true};},{capture:true,passive:true});
document.addEventListener('pointerout',e=>{if(!e.relatedTarget)pointer.active=false});window.addEventListener('blur',()=>pointer.active=false);window.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')pointer.active=false});window.addEventListener('pointercancel',()=>pointer.active=false);
const cameraButton=$('camera'),video=document.createElement('video');video.muted=true;video.playsInline=true;
const monitor=document.createElement('div');monitor.style.cssText='position:absolute;bottom:14px;right:14px;width:min(180px,25%);background:#111;color:white;border:1px solid #777;display:none;z-index:5';
const cameraPreview=document.createElement('canvas');cameraPreview.width=240;cameraPreview.height=180;cameraPreview.style.cssText='width:100%;height:auto;display:block';const pg=cameraPreview.getContext('2d');
const trackLabel=document.createElement('div');trackLabel.style.cssText='font:10px system-ui;padding:6px';monitor.append(cameraPreview,trackLabel);stage.append(monitor);
let lastTracked=-Infinity,prevVideo=-1,trackTime=0,neutral=null,lastEye=null;
const calibrate=document.createElement('button');calibrate.textContent='Calibrate eye contact';calibrate.style.display='none';controls.append(calibrate);calibrate.onclick=()=>{if(lastEye){neutral={...lastEye};trackLabel.textContent='Eye contact calibrated';}};
async function initCamera(){const {FaceLandmarker,FilesetResolver}=await import(visionURL+'/vision_bundle.mjs');let v=await FilesetResolver.forVisionTasks(visionURL+'/wasm');return FaceLandmarker.createFromOptions(v,{baseOptions:{modelAssetPath:faceAsset},runningMode:'VIDEO',numFaces:1,minFaceDetectionConfidence:.4,minTrackingConfidence:.4})}
function track(t){if(!camera)return;cameraRAF=requestAnimationFrame(track);if(!cameraModel||video.readyState<2||t-trackTime<33||video.currentTime===prevVideo)return;prevVideo=video.currentTime;trackTime=t;
 try{pg.save();pg.translate(240,0);pg.scale(-1,1);pg.drawImage(video,0,0,240,180);pg.restore();const p=cameraModel.detectForVideo(video,t).faceLandmarks[0];if(p){pg.fillStyle='#72ffb5';for(const q of p){pg.beginPath();pg.arc((1-q.x)*240,q.y*180,0.9,0,Math.PI*2);pg.fill()}const points=p.map(q=>[q.x*video.videoWidth,q.y*video.videoHeight]);const eye=eyeGeometry(points);const px=1-eye.mid[0]/video.videoWidth,py=eye.mid[1]/video.videoHeight;
 lastTracked=t;const span=eye.distance/video.videoWidth;lastEye={x:px,y:py,span};if(!neutral)neutral={...lastEye};
 const depth=clamp(span/Math.max(.025,neutral.span),.45,2.5);
 const tx=clamp((px-neutral.x)*3.8,-1,1),ty=clamp(((py-neutral.y)+(depth-1)*.035)*4.6,-1,1);
 cameraLook={x:cameraLook.active?cameraLook.x*.25+tx*.75:tx,y:cameraLook.active?cameraLook.y*.25+ty*.75:ty,active:true};
 pg.strokeStyle='#72ffb5';pg.lineWidth=1.5;pg.beginPath();pg.arc(px*240,py*180,5,0,Math.PI*2);pg.stroke();trackLabel.textContent='Following your eyes · calibrate while centred'}else if(t-lastTracked>220){cameraLook.active=false;trackLabel.textContent='Looking for a face'}}catch(e){cameraLook.active=false;trackLabel.textContent='Tracker error: '+e.message}}
function stopCamera(){camera?.getTracks().forEach(t=>t.stop());camera=null;cameraLook.active=false;cancelAnimationFrame(cameraRAF);video.srcObject=null;monitor.style.display='none';calibrate.style.display='none';neutral=null;lastEye=null;cameraButton.textContent='Enable camera'}
cameraButton.onclick=async()=>{if(camera)return stopCamera();cameraButton.disabled=true;try{camera=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480,facingMode:'user'},audio:false});video.srcObject=camera;await video.play();monitor.style.display='block';calibrate.style.display='';neutral=null;lastEye=null;trackLabel.textContent='Loading tracker…';cameraModel=cameraModel||await initCamera();prevVideo=-1;cameraRAF=requestAnimationFrame(track);cameraButton.textContent='Disable camera'}catch(e){stopCamera();status('Camera unavailable · '+e.message)}finally{cameraButton.disabled=false}};
const creditToggle=$('creditToggle');let showCredits=false;try{showCredits=localStorage.getItem('lal-portrait-credits')==='true'}catch{}
function updateCredits(){creditToggle.checked=showCredits;$('credit').style.display=showCredits?'':'none'}creditToggle.onchange=()=>{showCredits=creditToggle.checked;try{localStorage.setItem('lal-portrait-credits',String(showCredits))}catch{}updateCredits()};updateCredits();
function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
$('sources').onclick=()=>{const all=mode==='borrowed'&&bank.length?[...new Map(bank.map(x=>[x.id,x])).values()]:sequence;download(new Blob([JSON.stringify(all.map(({artist,title,year,license,source,mirrored})=>({artist,title,year,license,source,mirrored:!!mirrored})),null,2)],{type:'application/json'}),'portrait-studies-'+mode+'-sources.json')};
$('sheet').onclick=async()=>{let button=$('sheet');button.disabled=true;try{let s=document.createElement('canvas'),tw=160,th=Math.round(tw*canvas.height/canvas.width),cols=Math.min(8,sequence.length);s.width=tw*cols;s.height=Math.ceil(sequence.length/cols)*th;let g=s.getContext('2d');g.fillStyle='#080808';g.fillRect(0,0,s.width,s.height);for(let [i,x] of sequence.entries()){try{let im=await imageFor(x);g.save();g.translate(i%cols*tw,Math.floor(i/cols)*th);drawPainting(x,im,g,tw,th);g.restore()}catch{}}s.toBlob(b=>b&&download(b,'portrait-studies-'+mode+'-contact-sheet.jpg'),'image/jpeg',.91)}finally{button.disabled=false}};
$('full').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else (mode==='borrowed'?stage:canvas).requestFullscreen?.().catch(()=>status('Fullscreen not available on this device'))};
window.addEventListener('pagehide',()=>{abort?.abort();stopCamera();saveCache()});
updateCoverage();
const ready=restore().then(async()=>{if(records.length){status(records.length+' saved paintings · composing…');await compose(false)}else status('Ready · collect paintings to begin');}).catch(e=>status('Ready · '+e.message));
const framing=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
slider.type='range';slider.min=80;slider.max=112;slider.step=1;slider.value=92;
const zoomKey='lal-framing-'+mode;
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
  sequence=[];bank=[];updateCoverage();const resume=playing;stopPlayback();
  await compose(true);
  if(!resume)stopPlayback();
  if(!sequence.length){status('No safe crops at this zoom. Adjust zoom or collect more paintings.');$('play').disabled=true}
 },200);
};



