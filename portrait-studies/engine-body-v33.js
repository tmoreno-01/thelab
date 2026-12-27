import {setZoom,clamp,mean,median,eyeGeometry,faceMetrics,fitRecord,planSequence,gazeBank,chooseGaze} from './composition-body-v29.mjs';
const $=id=>document.getElementById(id),canvas=$('c'),ctx=canvas.getContext('2d',{alpha:false});
const mode=window.ART_MODE||'portrait', MAX_SCAN=5000, MAX_RECORDS=5000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const status=s=>{$('status').textContent=s};
const stage=canvas.parentElement, controls=$('start').parentElement;
let records=[],collectionActive=false,stopping=false,abort=null,analysed=0,checked=0,sessionSeen=new Set(),revision=0,building=null,scanLabel='',lastBuildAt=0,requestedBuild=false;
let sequence=[],bank=[],playing=false,frame=0,lastDraw=null,lastTick=0,elapsed=0,index=0,hold=0,raf=0,drawToken=0,transitioning=false,recent=[],lookX=0,lookY=0,lastCut=0;
let pointer={x:0,y:0,active:false},cameraLook={x:0,y:0,active:false},camera=null,cameraModel=null,cameraRAF=0,model=null,poseModel=null,modelPromise=null;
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
const priority=mode==='group'?['Group portrait paintings','Conversation pieces','Family portrait paintings','Paintings of groups of people','Paintings of families','Paintings of banquets','Paintings of musicians','Paintings of weddings']:mode==='figure'?['Full-length portrait paintings','Full-length portrait paintings of women','Full-length portrait paintings of men','Paintings of dancers']:mode==='borrowed'?['Portrait paintings of men','Portrait paintings of women','Self-portrait paintings','Three-quarter view portrait paintings']:cats.slice(0,5);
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
const storeKey=mode==='group'?'group-v30':mode==='figure'?'body-v30':'face-v30';
const dbPromise=new Promise(resolve=>{try{let q=indexedDB.open('lal-portrait-studies',1);q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains('collections'))q.result.createObjectStore('collections')};q.onsuccess=()=>resolve(q.result);q.onerror=()=>resolve(null);q.onblocked=()=>resolve(null)}catch{resolve(null)}});
async function restore(){const db=await dbPromise;if(!db)return;await new Promise(resolve=>{try{let q=db.transaction('collections').objectStore('collections').get(storeKey);q.onsuccess=()=>{const saved=q.result;if(saved?.records){records=saved.records.filter(x=>x.width&&x.height&&x.preview&&x.hash);sessionSeen=new Set(saved.seen||[]);revision++}resolve()};q.onerror=()=>resolve()}catch{resolve()}})}
let cacheTimer=0;
async function saveCache(){clearTimeout(cacheTimer);const db=await dbPromise;if(!db)return;await new Promise(resolve=>{try{let tx=db.transaction('collections','readwrite');tx.objectStore('collections').put({records:records.slice(-MAX_RECORDS),seen:[...sessionSeen].slice(-20000)},storeKey);tx.oncomplete=tx.onerror=tx.onabort=()=>resolve()}catch{resolve()}})}
function scheduleSave(){clearTimeout(cacheTimer);cacheTimer=setTimeout(saveCache,1200)}
const measurement=document.createElement('canvas'),mg=measurement.getContext('2d',{willReadFrequently:true});
const fingerprintCanvas=document.createElement('canvas');fingerprintCanvas.width=12;fingerprintCanvas.height=8;const fg=fingerprintCanvas.getContext('2d',{willReadFrequently:true});
function visibleBorder(im){
 const c=document.createElement('canvas');c.width=c.height=96;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0,96,96);const d=g.getImageData(0,0,96,96).data;
 const pixel=(x,y)=>{let i=(y*96+x)*4;return [d[i],d[i+1],d[i+2]]};
 for(let side=0;side<4;side++)for(let k=2;k<16;k++){let hits=0;for(let j=8;j<88;j++){let a=side<2?pixel(side===0?k:95-k,j):pixel(j,side===2?k:95-k),b=side<2?pixel(side===0?k+2:93-k,j):pixel(j,side===2?k+2:93-k);if(Math.hypot(...a.map((v,i)=>v-b[i]))>65)hits++}if(hits>70)return true}
 return false;
}
function fingerprint(im){
 fg.drawImage(im,0,0,12,8);let d=fg.getImageData(0,0,12,8).data,g=i=>d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114,hash='';
 for(let y=0;y<8;y++)for(let x=0;x<11;x++)hash+=g(y*12+x)>g(y*12+x+1)?'1':'0';
 const palette=[0,1,2].map(k=>mean(Array.from({length:96},(_,i)=>d[i*4+k])));
 return {hash,light:mean(Array.from({length:96},(_,i)=>g(i))),palette};
}
const isDuplicate=h=>records.some(f=>{if(f.hash.length!==h.length)return false;let n=0;for(let i=0;i<h.length;i++){if(f.hash[i]!==h[i]&&++n>=7)return false}return true});
function renderInput(im,rect,max=640){
 const [x,y,w,h]=rect,k=Math.min(max/w,max/h,1.6);
 measurement.width=Math.max(1,Math.round(w*k));measurement.height=Math.max(1,Math.round(h*k));mg.drawImage(im,x,y,w,h,0,0,measurement.width,measurement.height);
 return p=>p.map(v=>[x+v.x*w,y+v.y*h]);
}
function detectFaces(im,rect,max){
 const coord=renderInput(im,rect,max),r=model.detect(measurement);
 return r.faceLandmarks.map((p,i)=>{
  const pts=coord(p),b=Object.fromEntries((r.faceBlendshapes?.[i]?.categories||[]).map(x=>[x.categoryName,x.score])),e=eyeGeometry(pts),f=faceMetrics(pts,b);
  const mat=r.facialTransformationMatrixes?.[i]?.data;
  return {p:pts,...f,mid:e.mid,distance:e.distance,yaw:mat?Math.atan2(mat[8],mat[10])*180/Math.PI:f.direction*40,outline:[10,152,234,454,127,356,172,397].map(k=>pts[k])};
 }).filter(p=>p.distance>=Math.max(8,Math.min(im.width,im.height)*.022)&&p.outline.every(q=>q.every(Number.isFinite)));
}
function measureFace(im){
 const regions=[[0,0,im.width,im.height]];
 // Only retry ambiguous detections; avoid the old five inferences per painting.
 let got=detectFaces(im,regions[0],640);
 if(!got.length)got=detectFaces(im,[im.width*.06,im.height*.025,im.width*.88,im.height*.87],640);
 if(got.length!==1)return null;
 const x=got[0];
 if(x.distance<Math.min(im.width,im.height)*.062||Math.abs(x.roll)>.45||x.chin<.45||x.chin>2.3||x.mouth<.18||x.mouth>1.7)return null;
 return {...x,outline:undefined,mid:undefined,distance:undefined,quality:clamp(.65+x.eyeOpen*.9,0,1)};
}
function measureGroup(im){
 if(im.width/im.height<.83)return null;
 let got=detectFaces(im,[0,0,im.width,im.height],768);
 // Overlapping tiles find small faces in larger group scenes; deduplicate spatially.
 if(got.length<4||im.width/im.height>1.65){
  const horizontal=im.width>=im.height;
  const rects=horizontal?[[0,0,im.width*.63,im.height],[im.width*.37,0,im.width*.63,im.height]]:[[0,0,im.width,im.height*.66],[0,im.height*.34,im.width,im.height*.66]];
  for(let rect of rects){
   for(let p of detectFaces(im,rect,640)){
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
function measureBody(im){
 const coord=renderInput(im,[0,0,im.width,im.height],768),r=poseModel.detect(measurement).landmarks||[];
 if(r.length!==1)return null;const z=r[0],idx=[0,11,12,13,14,15,16,23,24,25,26,27,28,31,32];
 if([0,11,12,23,24,25,26,27,28].some(i=>(z[i].visibility??0)<.48)||mean(idx.map(i=>z[i].visibility??0))<.58)return null;
 if(visibleBorder(im))return null;
 let p=coord(z),body=idx.map(i=>p[i]);
 const heightBody=Math.max(p[27][1],p[28][1],p[31][1],p[32][1])-p[0][1];
 if(body.some(p=>p[0]<im.width*.035||p[0]>im.width*.965||p[1]<im.height*.035||p[1]>im.height*.965))return null;
 if(heightBody<im.height*.38||heightBody<=0)return null;
 // Include the head above the nose so crops cannot slice it.
 body.push([p[0][0],p[0][1]-heightBody*.095]);
 const g=(a,b)=>clamp((p[a][1]-p[b][1])/heightBody,-1,1);
 return {body,heightBody,gestureX:g(15,11),gestureY:g(16,12),direction:clamp((p[0][0]-(p[11][0]+p[12][0])/2)/heightBody*4,-1,1),vertical:0,quality:mean(idx.map(i=>z[i].visibility??.5))};
}
let analysisBackend='CPU';
async function ensureModels(){
 if(modelPromise)return modelPromise;
 modelPromise=(async()=>{
  status('Loading painting analysis…');
  const {FaceLandmarker,PoseLandmarker,FilesetResolver}=await import(visionURL+'/vision_bundle.mjs');
  const vision=await FilesetResolver.forVisionTasks(visionURL+'/wasm');
  const task=mode==='figure'?PoseLandmarker:FaceLandmarker,options=mode==='figure'?{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'},runningMode:'IMAGE',numPoses:2,minPoseDetectionConfidence:.42,minPosePresenceConfidence:.45}:{baseOptions:{modelAssetPath:faceAsset},runningMode:'IMAGE',numFaces:mode==='group'?8:2,outputFaceBlendshapes:mode!=='group',outputFacialTransformationMatrixes:true,minFaceDetectionConfidence:mode==='group'?.35:.48,minFacePresenceConfidence:mode==='group'?.40:.48};let instance;try{instance=await task.createFromOptions(vision,{...options,baseOptions:{...options.baseOptions,delegate:'GPU'}});analysisBackend='GPU'}catch(e){instance=await task.createFromOptions(vision,{...options,baseOptions:{...options.baseOptions,delegate:'CPU'}});analysisBackend='CPU'}if(mode==='figure')poseModel=instance;else model=instance;
 })().catch(e=>{modelPromise=null;throw e});return modelPromise;
}
const api='https://commons.wikimedia.org/w/api.php?',requestSpacing=850;let lastRequest=0,requestGate=Promise.resolve();
async function jsonRequest(url,signal){
 for(let i=0;i<3;i++){
  if(signal.aborted)throw new DOMException('Stopped','AbortError');
  const slot=requestGate.then(async()=>{await sleep(Math.max(0,requestSpacing-(Date.now()-lastRequest)));lastRequest=Date.now();});requestGate=slot.catch(()=>{});await slot;if(signal.aborted)throw new DOMException('Stopped','AbortError');
  try{
   const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(22000)])});
   if(r.status===429||r.status===503){await sleep(Math.min(12000,1000*(Number(r.headers.get('Retry-After'))||2**i)));continue}
   if(!r.ok)throw Error('HTTP '+r.status);let data=await r.json();if(data.error)throw Error(data.error.info||data.error.code);return data;
  }catch(e){if(signal.aborted)throw e;if(i===2)throw e;await sleep(800*(i+1))}
 }throw Error('Source temporarily rate limited');
}
function dateOf(text){const m=String(text||'').match(/(?:^|\D)(1[2-9]\d\d|20[0-2]\d)(?!\d)/);return m?Number(m[1]):0}
function candidate(page){
 const i=page.imageinfo?.[0],m=i?.extmetadata||{},lic=clean(m.LicenseShortName?.value);
 if(!i?.thumburl||!/^(public domain|cc0|pdm)/i.test(lic)||i.width<1400||i.height<1400||!/^image\/(jpeg|png|webp)$/i.test(i.mime||''))return null;
 const ratio=i.width/i.height;if(mode==='group'&&ratio<.83||mode==='figure'&&ratio>1.45)return null;
 if(/\b(detail|signature|verso|frame|framed|with frame|in frame|installation view|gallery view|engraving|photograph|drawing|sketch|lithograph|print|poster|map|facsimile|study of hands)\b/i.test(page.title||''))return null;
 const year=clean(m.DateTimeOriginal?.value),date=dateOf(year);if(mode==='history'&&!date)return null;
 return {id:'commons:'+page.pageid,preview:i.thumburl,url:i.url,source:i.descriptionurl,title:clean(m.ObjectName?.value)||page.title.replace(/^File:/,'').replace(/\.[a-z]+$/i,''),artist:clean(m.Artist?.value),year,license:lic,date};
}
function usefulSubcat(n){return !/\b(photographs?|drawings?|engravings?|prints?|posters?|sculptures?|photography|frames|details|stamps|coins|by location|by museum|by collection|by inventory)\b/i.test(n)}
function queueSources(){
 const catQ=priority.map(cat=>({cat,depth:0,cont:{}}));
 const remaining=shuffle([...new Set(cats)].filter(x=>!priority.includes(x))).map(cat=>({cat,depth:0,cont:{}}));
 const queryQ=shuffle(searches).map(search=>({search,cont:{}}));
 const q=[];while(catQ.length||queryQ.length){if(catQ.length)q.push(catQ.shift());if(queryQ.length)q.push(queryQ.shift())}
 q.push(...remaining);return q;
}
const sourceStatsKey='lal-'+mode+'-source-yield-v1';
let sourceStats={};
try{sourceStats=JSON.parse(localStorage.getItem(sourceStatsKey)||'{}')||{}}catch{}
function sourceKey(s){return s.cat?'cat:'+s.cat:'search:'+s.search}
function sourceStat(s){return sourceStats[sourceKey(s)]||={n:0,hits:Array(9).fill(0)}}
function sourcePenalty(stat){if(!stat)return 0;return Math.min(8,(stat.empty||0)*1.5+(stat.requests>=3?3*(1-(stat.unseen||0)/Math.max(1,stat.candidates||0)):0));}
function persistSourceStats(){try{localStorage.setItem(sourceStatsKey,JSON.stringify(sourceStats))}catch{}}
function rankedSource(queue,counts,turn){
 if(mode!=='borrowed'){
  if(turn%5===4)return queue.shift();
  let best=-Infinity,index=0;
  for(let i=0;i<queue.length;i++){const source=queue[i],stat=sourceStats[sourceKey(source)];const n=stat?.n||0,hits=stat?.hits?.[0]||0;const score=(hits+1)/(n+20)*12+0.4/Math.sqrt(n+1)-(source.pages||0)*.12-sourcePenalty(stat)*.3+Math.random()*.15;if(score>best){best=score;index=i;}}
  return queue.splice(index,1)[0];
 }
 
 const deficit=counts.map(n=>n===0?4:Math.max(0,(COVERAGE_GOAL-n)/COVERAGE_GOAL));
 // Bias existing deficit-aware selector using observed useful yield, with smoothing.
 const ranked=queue.map(s=>{const stat=sourceStats[sourceKey(s)];const reward=stat?stat.hits.reduce((a,h,i)=>a+h*deficit[i],0)/Math.max(20,(stat.seconds||0)+(stat.n||0)*.1):0;return {...s,pages:(s.pages||0)+sourcePenalty(stat)-Math.min(5,reward*12),original:s}});
 const chosen=selectSource(ranked,counts,turn).original;
 return queue.splice(queue.indexOf(chosen),1)[0];
}
let scanStarted=0,scanTimer=null,scanTimes=[],pipelinePhase='',timings={};
function sampleTiming(key,ms){const a=timings[key]||=([]);a.push(ms);if(a.length>50)a.shift();}
function timingLabel(key){const a=timings[key];return a?.length?(a.reduce((x,y)=>x+y,0)/a.length/1000).toFixed(2)+'s':'—';}
function rollingRate(){const now=performance.now();while(scanTimes.length&&scanTimes[0]<now-30000)scanTimes.shift();return Math.round(scanTimes.length*60000/Math.max(1000,Math.min(30000,now-scanStarted)));}
async function collect(){
 if(collectionActive||building)return;
 collectionActive=true;stopping=false;abort=new AbortController();analysed=0;checked=0;rejectionCounts={download:0,duplicate:0,landmarks:0,quality:0,gaze:0};$('start').disabled=true;$('finish').disabled=false;rebuild.disabled=true;
 let sourceFailures=0,goodSources=0;const signal=abort.signal;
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
   const state=rankedSource(queue,[],fetches);if(state.reverse===undefined)state.reverse=Math.random()<.5;const label=(state.zones?.length?'Targeting '+state.zones.map(i=>gazeRegions[i].label).join(', ')+' · ':'Exploring · ')+(state.cat||state.search);fetches++;
   let q=new URLSearchParams({action:'query',prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiextmetadatafilter:'LicenseShortName|ObjectName|Artist|DateTimeOriginal|Medium|ImageDescription',iiurlwidth:'1600',format:'json',origin:'*',...state.cont});
   if(state.cat){Object.entries({generator:'categorymembers',gcmtitle:'Category:'+state.cat,gcmtype:'file|subcat',gcmlimit:'100',gcmdir:state.reverse?'desc':'asc'}).forEach(([k,v])=>q.set(k,v))}
   else Object.entries({generator:'search',gsrsearch:state.search,gsrnamespace:'6',gsrlimit:'100'}).forEach(([k,v])=>q.set(k,v));
   const started=performance.now();return {state,label,response:jsonRequest(api+q,signal).catch(()=>null).finally(()=>{const ms=performance.now()-started;sampleTiming('source',ms);const stat=sourceStat(state);stat.seconds=(stat.seconds||0)+ms/1000;})};
  }
  while(analysed<MAX_SCAN&&records.length<MAX_RECORDS&&!signal.aborted){
   while(sources.size<3&&backlog.length<24&&queue.length&&fetches<900){
    const {state,label,response}=requestPage();
    schedule(sources,response,{state,label});
   }
   while(downloads.size<12&&backlog.length&&downloads.size+analysed<MAX_SCAN){
    const next=backlog.shift(),started=performance.now();
    schedule(downloads,loadImage(next.item.preview,signal).catch(()=>null).finally(()=>{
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
   if(!result){sourceFailures++;if(sourceFailures>=8&&goodSources===0)throw Error('Wikimedia is not responding. Try again later.');continue}
   const data=result;goodSources++;
   const pages=Object.values(data.query?.pages||{});
   if(state.cat&&state.depth<2){
    const children=shuffle(pages.filter(x=>x.ns===14).map(x=>x.title.replace(/^Category:/,''))).filter(x=>!visited.has(x)&&usefulSubcat(x)).slice(0,state.depth===0?12:4);
    for(let cat of children){visited.add(cat);queue.splice(Math.floor(Math.random()*Math.min(queue.length+1,12)),0,{cat,depth:state.depth+1,cont:{},zones:state.zones,pages:(state.pages||0)+1})}
   }
   let items=shuffle(pages.filter(x=>x.ns===6)).map(candidate).filter(x=>x&&!sourceSeen.has(x.id)&&!sessionSeen.has(x.id));
   if(mode==='borrowed'&&state.zones?.length){const vertical=state.zones.every(z=>z<3||z>5);if(vertical){const pattern=state.zones[0]<3?/ascension|assumption|ecstasy|vision|heaven|prayer|adoration|looking up/i:/reading|letter|book|downcast|looking down|penitent|mourning/i;items.sort((a,b)=>Number(pattern.test(b.title))-Number(pattern.test(a.title)));}}
   if(data.continue)queue.push({...state,cont:data.continue,pages:(state.pages||0)+1});
   const stat=sourceStat(state);stat.requests=(stat.requests||0)+1;stat.candidates=(stat.candidates||0)+pages.filter(x=>x.ns===6).length;stat.unseen=(stat.unseen||0)+items.length;stat.empty=items.length?Math.max(0,(stat.empty||0)-1):(stat.empty||0)+1;
   if(stat.requests%3===0)persistSourceStats();
    for(const candidate of items){
     if(sourceSeen.has(candidate.id))continue;
     sourceSeen.add(candidate.id);
     backlog.push({item:candidate,state,label});
    }
    continue;
   }
   const im=value;
   {
    if(!im){sourceSeen.delete(item.id);rejectionCounts.download++;collectionStatus();continue;}
    analysed++;scanTimes.push(performance.now());pipelinePhase='Analysing';sourceSeen.add(item.id);sourceStat(state).n++;
    try{
     const full=im;
     sessionSeen.add(item.id);
     const fp=fingerprint(full);if(isDuplicate(fp.hash)){rejectionCounts.duplicate++;continue;}
     const inferenceStart=performance.now();let info;try{info=mode==='figure'?measureBody(full):mode==='group'?measureGroup(full):measureFace(full);}finally{sampleTiming('inference',performance.now()-inferenceStart)}
     if(!info){rejectionCounts.landmarks++;continue;}
     const record={...item,...fp,...info,width:full.naturalWidth,height:full.naturalHeight};
     // Store only usable measurements; keep enough metadata to test other aspect ratios.
     const fit=fitRecord(record,canvas.width,canvas.height,mode);if(Math.min(record.width,record.height)<1200||!fit||fit.scale>1.15||!safePainting(record,full,fit,canvas.width,canvas.height)){rejectionCounts.quality++;continue;}
     
     if(mode==='borrowed'&&!gazeRegions.some(({x:zx,y:zy})=>matchesGaze(record,zx,zy))){rejectionCounts.gaze++;continue;}
     records.push(record);if(mode!=='borrowed')sourceStat(state).hits[0]++;revision++;rememberImage(record.preview,full);checked++;
     if(mode==='borrowed'){
      const fresh=gazeBank([record],canvas.width,canvas.height).filter(x=>gazeRegions.some(({x:zx,y:zy})=>matchesGaze(x,zx,zy)));
      if(fresh.length){const before=gazeCoverage(bank);bank.push(...fresh);updateCoverage();const stat=sourceStat(state);coverage.forEach((n,i)=>{stat.hits[i]+=Math.max(0,n-before[i])});if(!sequence.length)await compose(false);}
     }
     if(records.length%10===0)scheduleSave();
     const enough=mode==='group'?5:10;
     if(mode!=='borrowed'&&((!sequence.length&&records.length>=enough)||(sequence.length&&records.length-lastBuildAt>=30&&Date.now()-lastAutoBuild>10000)))await compose(false);
    }catch(e){console.warn('Skipped painting',e)}
    finally{if(analysed%3===0||!sequence.length)collectionStatus();if(analysed%50===0)persistSourceStats();if(analysed%3===0)await sleep(0)}
   }
  }
 }catch(e){if(!signal.aborted){console.warn(e);scanLabel=e.message;status('Collection interrupted · '+e.message)}}
 finally{
  abort.abort();clearInterval(scanTimer);scanTimer=null;persistSourceStats();collectionActive=false;stopping=false;$('finish').disabled=true;scanLabel='';await saveCache();
  try{await compose(true);await saveCache()}catch(e){status(e.message)}
  $('start').disabled=false;rebuild.disabled=false;
  if(mode==='borrowed')status(bank.length+' compatible paintings · '+records.length+' saved · '+analysed+' newly analysed. '+(sourceFailures?'Some sources were unavailable.':'Collect again to fill missing regions.'));
  else if(!sequence.length)status('No compatible sequence yet · '+analysed+' analysed. Collect more paintings or choose another aspect ratio.');
  else status(sequence.length+' paintings in the loop · '+records.length+' saved · '+analysed+' newly analysed. '+(sourceFailures?'Some sources were unavailable.':'Ready.'));
 }
}
let rejectionCounts={download:0,duplicate:0,landmarks:0,quality:0,gaze:0};
function collectionStatus(){status('Collecting · '+(analysisBackend+' · ')+analysed+' / '+MAX_SCAN+' analysed · '+Math.round(analysed*60000/Math.max(1000,performance.now()-scanStarted))+'/min avg · '+rollingRate()+'/min recent · '+records.length+' saved'+(mode==='borrowed'?' · '+bank.length+' gaze-ready':sequence.length?' · '+sequence.length+' playing':'')+' · '+scanLabel+' · '+pipelinePhase+' · Mean source '+timingLabel('source')+' / image '+timingLabel('download')+' / inference '+timingLabel('inference')+(mode==='borrowed'?' · Skipped: '+Object.entries(rejectionCounts).map(([k,v])=>k+' '+v).join(', '):''))}
let lastAutoBuild=0,buildSerial=0;
async function compose(finalBuild){
 if(building){requestedBuild=true;return building}
 let serial=++buildSerial,rev=revision,w=canvas.width,h=canvas.height;
 building=(async()=>{
  await sleep(0);
  let path=planSequence(records,w,h,mode);
  if(path.length<2){if(!sequence.length&&!collectionActive)status('No compatible sequence at this aspect ratio. Collect more paintings.');return}
  let newBank=mode==='borrowed'?gazeBank(records,w,h):[];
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
function safePainting(x,im,fit,w,h){
 let key=[w,h,fit.scale,fit.mid[0],fit.mid[1],fit.angle].join(':');let cache=borderCache.get(im);if(!cache){cache=new Map();borderCache.set(im,cache)}if(cache.has(key))return cache.get(key);
 let g=borderCtx;g.setTransform(384/w,0,0,384/h,0,0);g.clearRect(0,0,w,h);g.translate(fit.ax,fit.ay);g.rotate(-fit.angle);g.scale(fit.scale,fit.scale);g.translate(-fit.mid[0],-fit.mid[1]);g.drawImage(im,0,0,x.width,x.height);
 let d=g.getImageData(0,0,384,384).data,ok=true;
 for(let side=0;side<4;side++)for(let k=0;k<12;k++){let white=0,blank=0;for(let j=0;j<384;j++){let a=side<2?(j*384+(side===0?k:383-k))*4:((side===2?k:383-k)*384+j)*4;if(Math.min(d[a],d[a+1],d[a+2])>235)white++;if(d[a+3]<250)blank++}if(white>340||blank>3)ok=false}
 cache.set(key,ok);return ok;
}
function drawPainting(x,im,g,w,h){
 const src=x.original||x,fit=fitRecord(src,w,h,mode);if(!fit||fit.scale>1.15||!safePainting(src,im,fit,w,h))return false;
 g.save();g.beginPath();g.rect(0,0,w,h);g.clip();
 if(x.mirrored){g.translate(w,0);g.scale(-1,1)}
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
function duration(i){
 if(sequence.length<2)return 600;
 const phase=i/sequence.length*Math.PI*2;
 if(mode==='group')return 360+140*(1+Math.cos(phase))/2;
 if(mode==='figure')return 110;
 if(mode==='expression')return 230+140*Math.abs(Math.cos(phase));
 if(mode==='history')return 290+100*Math.abs(Math.cos(phase));
 return 200+120*Math.abs(Math.cos(phase));
}
function preloadAround(i){for(let j=1;j<=4;j++)if(sequence.length)imageFor(sequence[(i+j)%sequence.length]).catch(()=>{})}
function tick(t){
 if(!playing)return;const dt=Math.min(100,Math.max(0,t-lastTick));lastTick=t;const rate=Number(speed.value)||1;elapsed+=dt*rate;
 if(mode==='borrowed'&&bank.length){
  let goal=pointer.active?pointer:cameraLook.active?cameraLook:{x:0,y:0};
  let a=1-Math.exp(-dt/85);lookX+=(goal.x-lookX)*a;lookY+=(goal.y-lookY)*a;
  const moved=Math.hypot(goal.x-lookX,goal.y-lookY),period=(moved>.12?100:220)/Math.sqrt(rate);
  if(!transitioning&&t-lastCut>period){
   const pick=chooseGaze(bank,lookX,lookY,lastDraw,recent);
   if(pick){
    const immediate=pick.previousError>pick.minimum+.09,renew=t-lastCut>clamp(950/rate,140,2200);
    if(immediate||renew||!lastDraw){let best=pick.best;show(best).then(ok=>{if(!ok)lastCut=performance.now()});}
   }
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
function stopPlayback(){playing=false;cancelAnimationFrame(raf);$('play').textContent='Play loop'}
$('play').onclick=()=>playing?stopPlayback():startPlayback();
$('start').onclick=collect;
$('finish').onclick=()=>{if(!collectionActive)return;stopping=true;$('finish').disabled=true;status('Finishing collection and composing…');abort?.abort()};
const rebuild=document.createElement('button');rebuild.textContent='Build from saved paintings';controls.append(rebuild);rebuild.onclick=async()=>{await ready;if(!records.length)return status('No high-resolution paintings saved yet. Collect paintings first.');rebuild.disabled=true;try{await compose(true)}finally{rebuild.disabled=collectionActive}};
const speed=document.createElement('select');speed.setAttribute('aria-label','Playback speed');for(let n of [.25,.5,.75,1,1.25,1.5,2,3,4,6,8,12,16])speed.add(new Option(n+'× speed',n,n===1,n===1));controls.append(speed);
const ratio=document.createElement('select');ratio.setAttribute('aria-label','Artwork aspect ratio');for(const [label,w,h] of [['3:4 Portrait',1080,1440],['4:5 Portrait',1080,1350],['9:16 Vertical',1080,1920],['1:1 Square',1080,1080],['4:3 Landscape',1440,1080],['16:9 Landscape',1920,1080],['21:9 Wide',2520,1080],['4:1 Panoramic',3840,960]])ratio.add(new Option(label,w+'x'+h));controls.append(ratio);
ratio.value=mode==='group'?'1920x1080':'1080x1440';try{let v=localStorage.getItem('lal-ratio-'+mode);if(v&&[...ratio.options].some(o=>o.value===v))ratio.value=v}catch{}
function resize(){const [w,h]=ratio.value.split('x').map(Number);canvas.width=w;canvas.height=h;canvas.style.width='auto';canvas.style.height='auto';canvas.style.maxWidth='100%';canvas.style.maxHeight='100%';canvas.style.aspectRatio=w+'/'+h;ctx.fillStyle='#080808';ctx.fillRect(0,0,w,h);drawToken++;transitioning=false;try{localStorage.setItem('lal-ratio-'+mode,ratio.value)}catch{}}
resize();ratio.onchange=async()=>{resize();sequence=[];bank=[];lastDraw=null;stopPlayback();await compose(true)};
window.addEventListener('pointermove',e=>{const b=canvas.getBoundingClientRect();pointer={x:clamp((e.clientX-b.left)/b.width*2-1,-1,1),y:clamp((e.clientY-b.top)/b.height*2-1,-1,1),active:true}});
document.addEventListener('pointerout',e=>{if(!e.relatedTarget)pointer.active=false});window.addEventListener('blur',()=>pointer.active=false);window.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')pointer.active=false});window.addEventListener('pointercancel',()=>pointer.active=false);
const cameraButton=$('camera'),video=document.createElement('video');video.muted=true;video.playsInline=true;
const monitor=document.createElement('div');monitor.style.cssText='position:absolute;bottom:14px;right:14px;width:min(180px,25%);background:#111;color:white;border:1px solid #777;display:none;z-index:5';
const cameraPreview=document.createElement('canvas');cameraPreview.width=240;cameraPreview.height=180;cameraPreview.style.cssText='width:100%;height:auto;display:block';const pg=cameraPreview.getContext('2d');
const trackLabel=document.createElement('div');trackLabel.style.cssText='font:10px system-ui;padding:6px';monitor.append(cameraPreview,trackLabel);stage.append(monitor);
let prevVideo=-1,trackTime=0;
async function initCamera(){const {FaceLandmarker,FilesetResolver}=await import(visionURL+'/vision_bundle.mjs');let v=await FilesetResolver.forVisionTasks(visionURL+'/wasm');return FaceLandmarker.createFromOptions(v,{baseOptions:{modelAssetPath:faceAsset},runningMode:'VIDEO',numFaces:1,minFaceDetectionConfidence:.4,minTrackingConfidence:.4})}
function track(t){if(!camera)return;cameraRAF=requestAnimationFrame(track);if(!cameraModel||video.readyState<2||t-trackTime<65||video.currentTime===prevVideo)return;prevVideo=video.currentTime;trackTime=t;
 try{pg.save();pg.translate(240,0);pg.scale(-1,1);pg.drawImage(video,0,0,240,180);pg.restore();const p=cameraModel.detectForVideo(video,t).faceLandmarks[0];if(p){cameraLook={x:clamp((.5-p[1].x)*4,-1,1),y:clamp((p[1].y-.5)*4,-1,1),active:true};trackLabel.textContent='Tracking your position'}else{cameraLook.active=false;trackLabel.textContent='Looking for a face'}}catch{cameraLook.active=false}}
function stopCamera(){camera?.getTracks().forEach(t=>t.stop());camera=null;cameraLook.active=false;cancelAnimationFrame(cameraRAF);video.srcObject=null;monitor.style.display='none';cameraButton.textContent='Enable camera'}
cameraButton.onclick=async()=>{if(camera)return stopCamera();cameraButton.disabled=true;try{camera=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480,facingMode:'user'},audio:false});video.srcObject=camera;await video.play();monitor.style.display='block';trackLabel.textContent='Loading tracker…';cameraModel=cameraModel||await initCamera();prevVideo=-1;cameraRAF=requestAnimationFrame(track);cameraButton.textContent='Disable camera'}catch(e){stopCamera();status('Camera unavailable · '+e.message)}finally{cameraButton.disabled=false}};
const creditToggle=$('creditToggle');let showCredits=false;try{showCredits=localStorage.getItem('lal-portrait-credits')==='true'}catch{}
function updateCredits(){creditToggle.checked=showCredits;$('credit').style.display=showCredits?'':'none'}creditToggle.onchange=()=>{showCredits=creditToggle.checked;try{localStorage.setItem('lal-portrait-credits',String(showCredits))}catch{}updateCredits()};updateCredits();
function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
$('sources').onclick=()=>{const all=mode==='borrowed'&&bank.length?[...new Map(bank.map(x=>[x.id,x])).values()]:sequence;download(new Blob([JSON.stringify(all.map(({artist,title,year,license,source,mirrored})=>({artist,title,year,license,source,mirrored:!!mirrored})),null,2)],{type:'application/json'}),'portrait-studies-'+mode+'-sources.json')};
$('sheet').onclick=async()=>{let button=$('sheet');button.disabled=true;try{let s=document.createElement('canvas'),tw=160,th=Math.round(tw*canvas.height/canvas.width),cols=Math.min(8,sequence.length);s.width=tw*cols;s.height=Math.ceil(sequence.length/cols)*th;let g=s.getContext('2d');g.fillStyle='#080808';g.fillRect(0,0,s.width,s.height);for(let [i,x] of sequence.entries()){try{let im=await imageFor(x);g.save();g.translate(i%cols*tw,Math.floor(i/cols)*th);drawPainting(x,im,g,tw,th);g.restore()}catch{}}s.toBlob(b=>b&&download(b,'portrait-studies-'+mode+'-contact-sheet.jpg'),'image/jpeg',.91)}finally{button.disabled=false}};
$('full').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else canvas.requestFullscreen?.().catch(()=>status('Fullscreen not available on this device'))};
window.addEventListener('pagehide',()=>{abort?.abort();stopCamera();saveCache()});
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
  sequence=[];bank=[];const resume=playing;stopPlayback();
  await compose(true);
  if(!resume)stopPlayback();
  if(!sequence.length){status('No safe crops at this zoom. Adjust zoom or collect more paintings.');$('play').disabled=true}
 },200);
};
