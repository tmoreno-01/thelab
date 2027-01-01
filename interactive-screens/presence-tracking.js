/* LifeAfterLogic / Aiming to Present — Presence tracking v2.1
   Camera ownership stays with the host artwork. No image recording or uploads. */
(()=>{"use strict";
function warmTrackingResource(rel,href,as){if(document.querySelector('link[data-lal-warm="'+href+'"]'))return;const l=document.createElement("link");l.rel=rel;l.href=href;l.crossOrigin="anonymous";l.dataset.lalWarm=href;if(as)l.as=as;document.head.append(l)}
warmTrackingResource("preconnect","https://cdn.jsdelivr.net");warmTrackingResource("preconnect","https://storage.googleapis.com");
warmTrackingResource("preload","https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/hands.js","script");
warmTrackingResource("modulepreload","https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
warmTrackingResource("prefetch","https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task","fetch");

const modes=[["hands","Hands"],["body","Full body"],["combined","Hands + body"],["presence","Presence"],["silhouette","Silhouette"],["motion","Motion"],["crowd","Crowd"]];
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const links=[[0,7],[0,8],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]];
const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.visibility??1)>.52&&(p.presence??1)>.45&&p.x>-.08&&p.x<1.08&&p.y>-.08&&p.y<1.08;
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const now=()=>performance.now();
function install(){
 if(document.getElementById("lal-tracking-mode"))return;
 const cam=document.getElementById("cam");if(!cam)return;
 const style=document.createElement("style");style.textContent=".lal-tracking-mode{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;font:inherit;color:inherit}.lal-tracking-mode select{min-height:34px;max-width:100%;background:#1c1c1f;color:#eee;border:1px solid #ffffff35;padding:6px 10px;border-radius:4px;font:inherit}.lal-tracking-mode span{font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.72}.lal-tracking-mode select:focus-visible{outline:2px solid #aaffbb;outline-offset:2px}.lal-tracking-mode select:disabled{opacity:.5}.tracking-panel .camera-box{border:1px solid #ffffff2b;border-radius:6px;overflow:hidden}.tracking-panel .tracking-info{line-height:1.5}";document.head.append(style);
 const label=document.createElement("label");label.className="lal-tracking-mode";const title=document.createElement("span");title.textContent="Tracking";const select=document.createElement("select");select.id="lal-tracking-mode";select.setAttribute("aria-label","Tracking mode");
 for(const [value,text] of modes){const o=document.createElement("option");o.value=value;o.textContent=text;select.append(o)}
 try{select.value=sessionStorage.getItem("lal-tracking-mode")||"hands"}catch{}if(!select.value)select.value="hands";
 label.append(title,select);cam.after(label);window.LALCrowd?.settings(label,select);if(window.self===window.top){const panel=document.getElementById("trackingPanel")||document.querySelector(".tracking-panel"),stage=document.getElementById("stage");if(panel&&stage){const previewStyle=document.createElement("style");previewStyle.textContent="#stage>.lal-camera-overlay{position:absolute!important;top:12px;left:12px;z-index:30;width:min(220px,28%);margin:0!important;padding:8px!important;display:flex;flex-direction:column;gap:6px;background:#111d;color:#eee;border:1px solid #ffffff35;border-radius:5px;pointer-events:none;box-sizing:border-box}#stage>.lal-camera-overlay[hidden]{display:none!important}#stage>.lal-camera-overlay .camera-box{width:100%!important;flex:none}#stage>.lal-camera-overlay .tracking-info{font-size:10px;line-height:1.3}";document.head.append(previewStyle);panel.classList.add("lal-camera-overlay");stage.append(panel);}}
 const update=()=>{const t=cam.textContent;select.disabled=/cancel|disable|stop|starting|loading/i.test(t);if(!select.disabled&&/enable hand tracking/i.test(t))cam.textContent="Enable tracking";};
 select.addEventListener("change",()=>{try{sessionStorage.setItem("lal-tracking-mode",select.value)}catch{}});
 new MutationObserver(update).observe(cam,{childList:true,characterData:true,subtree:true,attributes:true});update();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install,{once:true});else install();
class PresenceTracking{
 constructor(config){this.config=config;this.mode=window.__lalRequestedTrackingMode||document.getElementById("lal-tracking-mode")?.value||"hands";this.options={};this.closed=false;this.slots=[];this.poses=[];this.bodyPoints=[];this.lastPose=-Infinity;this.oldContacts=new Map();this.lastMirror=null;this.lastMappedPose=-Infinity;this.motionFrame=null;this.lastHands=[];this.lastHandedness=[];this.handSlots=[];this.handIds=[];this.initializing=false;this.poseHz=0;this.count=0;this.start=now();}
 setOptions(o){this.options=o}
 onResults(cb){this.cb=cb}
 async initialize(){
  this.initializing=true;try{
  if(this.mode==='crowd'){if(!window.LALCrowd)throw Error('Crowd module unavailable');this.crowd=new window.LALCrowd.Crowd();await this.crowd.initialize();return}
  const handEnabled=this.mode==="hands"||this.mode==="combined",bodyEnabled=this.mode!=="hands"&&this.mode!=="motion";
  if(handEnabled){const h=new window.Hands(this.config);this.hands=h;h.setOptions({...this.options,maxNumHands:this.mode==="combined"?6:8});h.onResults(r=>{if(!this.closed)this.assignHands(r,now())});await h.initialize();if(this.closed)return}
  if(bodyEnabled){
   const cdn="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
   const {FilesetResolver,PoseLandmarker,FaceLandmarker}=await import(cdn+"/vision_bundle.mjs").catch(()=>import("https://unpkg.com/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs"));
   if(this.closed)return;
   const files=await FilesetResolver.forVisionTasks(cdn+"/wasm");
   const modelAssetPath="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
   const options={baseOptions:{modelAssetPath,delegate:"CPU"},runningMode:"VIDEO",numPoses:this.mode==="body"?1:6,minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45,minTrackingConfidence:.45,outputSegmentationMasks:this.mode==="silhouette"};
   let pose;try{pose=await PoseLandmarker.createFromOptions(files,options)}catch(e){pose=await PoseLandmarker.createFromOptions(files,{...options,baseOptions:{modelAssetPath,delegate:"GPU"}})}
   if(this.closed){pose.close();return}this.pose=pose;
   if(this.mode==="body"){this.facePoints=[];this.lastFace=-Infinity;this.startFace=()=>FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:"https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",delegate:"CPU"},runningMode:"VIDEO",numFaces:1}).then(face=>{if(this.closed){face.close();return}this.face=face;this.faceEdges=FaceLandmarker.FACE_LANDMARKS_TESSELATION;}).catch(()=>{});}
  }
  }finally{this.initializing=false;if(this.closed)await this.release()}
 }
 assignHands(result,t){
  const hands=[],labels=[];for(let i=0;i<(result.multiHandLandmarks||[]).length&&hands.length<8;i++){const h=result.multiHandLandmarks[i];if(h.length<21||!h.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))continue;hands.push(h);labels.push(result.multiHandedness?.[i])}
  const old=this.handSlots.filter(s=>t-s.time<250),used=new Set(),ids=new Map(),pairs=[];
  const centers=hands.map(h=>({x:h[9].x,y:h[9].y}));
  for(let i=0;i<centers.length;i++)for(const s of old){const d=centers[i],dt=Math.min(100,t-s.time);pairs.push({i,s,d:Math.hypot(d.x-s.x-s.vx*dt,d.y-s.y-s.vy*dt)})}
  pairs.sort((a,b)=>a.d-b.d);for(const p of pairs)if(p.d<.22&&!ids.has(p.i)&&!used.has(p.s.id)){ids.set(p.i,p.s.id);used.add(p.s.id)}
  const slots=centers.slice(0,8).map((q,i)=>{let id=ids.get(i);if(id===undefined){id=[0,1,2,3,4,5,6,7].find(k=>!used.has(k)&&!old.some(s=>s.id===k));if(id===undefined)id=[0,1,2,3,4,5,6,7].find(k=>!used.has(k));used.add(id)}const prev=old.find(s=>s.id===id),dt=Math.max(16,t-(prev?.time??t));return {...q,id,time:t,vx:prev?clamp((q.x-prev.x)/dt,-.004,.004):0,vy:prev?clamp((q.y-prev.y)/dt,-.004,.004):0}});
  this.handSlots=slots.concat(old.filter(s=>!used.has(s.id)));this.handIds=slots.map(s=>s.id);this.lastHands=hands.slice(0,8);this.lastHandedness=labels.slice(0,8);
 }
 assign(landmarks,t,masks=[]){
  const detections=landmarks.map((points,index)=>{const core=[11,12,23,24].map(i=>points[i]).filter(valid);if(core.length<2)return null;return {points,index,x:core.reduce((s,p)=>s+p.x,0)/core.length,y:core.reduce((s,p)=>s+p.y,0)/core.length}}).filter(Boolean).slice(0,6);
  const old=this.slots.filter(s=>t-s.time<500),pairs=[];
  for(let i=0;i<detections.length;i++)for(const s of old){const d=detections[i],dt=Math.min(160,t-s.time);pairs.push({i,s,d:Math.hypot(d.x-s.x-s.vx*dt,d.y-s.y-s.vy*dt)})}
  pairs.sort((a,b)=>a.d-b.d);const ids=new Map(),used=new Set();
  for(const p of pairs)if(p.d<.25&&!ids.has(p.i)&&!used.has(p.s.id)){ids.set(p.i,p.s.id);used.add(p.s.id)}
  const slots=detections.map((d,i)=>{let id=ids.get(i);if(id===undefined){id=[0,1,2,3,4,5].find(n=>!used.has(n)&&!old.some(s=>s.id===n));if(id===undefined)id=[0,1,2,3,4,5].find(n=>!used.has(n));used.add(id)}
   const prev=old.find(s=>s.id===id),dt=Math.max(16,t-(prev?.time??t));return {...d,id,time:t,vx:prev?clamp((d.x-prev.x)/dt,-.003,.003):0,vy:prev?clamp((d.y-prev.y)/dt,-.003,.003):0}});
  this.slots=slots.concat(old.filter(s=>!used.has(s.id)));this.poses=slots;
  const contacts=[];
  for(const s of slots){const p=s.points,shoulders=valid(p[11])&&valid(p[12])?Math.hypot(p[11].x-p[12].x,p[11].y-p[12].y):.16;const size=clamp(shoulders/.16,.65,1.8);
   const put=(k,q,r)=>{if(!q||!Number.isFinite(q.x)||!Number.isFinite(q.y))return;contacts.push({key:"body:"+s.id+":"+k,person:s.id,x:clamp(q.x,0,1),y:clamp(q.y,0,1),r:r*size})};
   const core=[11,12,23,24].map(i=>p[i]).filter(valid);put("core",{x:core.reduce((a,q)=>a+q.x,0)/core.length,y:core.reduce((a,q)=>a+q.y,0)/core.length},1.5);
   if(this.mode==="presence")continue;
   if(this.mode==="silhouette"&&masks[s.index]){
    const m=masks[s.index],data=m.getAsFloat32Array(),mw=m.width,mh=m.height;
    // A fixed camera-space lattice keeps contact keys stable as a silhouette moves.
    const occupied=[];for(let row=0;row<10;row++)for(let col=0;col<16;col++){let x=(col+.5)/16,y=(row+.5)/10,ix=Math.min(mw-1,Math.floor(x*mw)),iy=Math.min(mh-1,Math.floor(y*mh));if(data[iy*mw+ix]>.58)occupied.push({x,y,k:row*16+col})}
    // Prefer a spread of samples rather than flooding the simulation with contacts.
    const stride=Math.max(1,Math.ceil(occupied.length/10));for(let i=0;i<occupied.length;i+=stride){const q=occupied[i];put("mask"+q.k,q,.95)}
    if(occupied.length)continue;
   }
   for(const [k,r] of [[0,.7],[13,.68],[14,.68],[15,.72],[16,.72],[25,.75],[26,.75],[27,.7],[28,.7]])if(valid(p[k])){if(this.mode==="combined"&&(k===15||k===16)&&this.lastHands.some(h=>h[0]&&Math.hypot(h[0].x-p[k].x,h[0].y-p[k].y)<.10))continue;put(k,p[k],r)}
   if(valid(p[11])&&valid(p[12]))put("chest",mid(p[11],p[12]),1.1);
   if(valid(p[23])&&valid(p[24]))put("hips",mid(p[23],p[24]),1.1);
  }this.bodyPoints=contacts;
 }
 motion(image,t){
  if(!this.motionCanvas){this.motionCanvas=document.createElement("canvas");this.motionCanvas.width=64;this.motionCanvas.height=40;this.motionContext=this.motionCanvas.getContext("2d",{willReadFrequently:true})}
  const ctx=this.motionContext,w=64,h=40;ctx.drawImage(image,0,0,w,h);const pix=ctx.getImageData(0,0,w,h).data,gray=new Float32Array(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=pix[i*4]*.299+pix[i*4+1]*.587+pix[i*4+2]*.114;
  const old=this.motionFrame;this.motionFrame=gray;if(!old){this.bodyPoints=[];return}
  let drift=0;for(let i=0;i<gray.length;i++)drift+=gray[i]-old[i];drift/=gray.length;
  const cells=[];for(let by=0;by<5;by++)for(let bx=0;bx<8;bx++){let e=0,sx=0,sy=0,n=0;for(let y=by*8;y<(by+1)*8;y++)for(let x=bx*8;x<(bx+1)*8;x++){const d=Math.max(0,Math.abs(gray[y*w+x]-old[y*w+x]-drift)-13);e+=d;sx+=d*(x+.5)/w;sy+=d*(y+.5)/h;if(d>0)n++}if(n>=7&&e>210)cells.push({key:"motion:"+by+":"+bx,x:sx/e,y:sy/e,r:clamp(.7+e/1800,.7,1.8),e})}
  this.bodyPoints=cells.sort((a,b)=>b.e-a.e).slice(0,6).map((p,person)=>({...p,person}));
 }
 async send({image}){
  if(this.closed)return;if(this.hands)await this.hands.send({image});if(this.closed)return;
  const t=now();if(this.crowd){this.crowd.tick(image,t);if(this.crowdRevision!==this.crowd.revision){this.crowdRevision=this.crowd.revision;this.oldContacts.clear();this.lastMappedPose=-Infinity}this.bodyPoints=this.crowd.contacts;this.lastPose=this.crowd.stamp;this.poseHz=this.crowd.hz;}if(this.pose&&t-this.lastPose>=(this.mode==="combined"?100:this.mode==="body"?50:67)){
   const prev=this.lastPose;this.lastPose=t;const result=this.pose.detectForVideo(image,t);try{this.assign(result.landmarks||[],t,result.segmentationMasks||[])}finally{for(const m of result.segmentationMasks||[])m.close()}if(Number.isFinite(prev))this.poseHz=this.poseHz*.8+1000/Math.max(1,t-prev)*.2;
  }
  if(this.startFace&&this.poses.length&&t-this.start>1800){const startFace=this.startFace;this.startFace=null;this.faceLoading=startFace();}
  if(this.face&&t-this.lastFace>=200&&this.poses.length){this.lastFace=t;try{this.facePoints=this.face.detectForVideo(image,t).faceLandmarks||[]}catch{this.facePoints=[]}}
  if(this.mode==="motion"&&t-this.lastPose>=67){const prev=this.lastPose;this.lastPose=t;this.motion(image,t);if(Number.isFinite(prev))this.poseHz=this.poseHz*.8+1000/Math.max(1,t-prev)*.2;}if(this.closed)return;this.cb?.({multiHandLandmarks:this.lastHands,multiHandedness:this.lastHandedness,handIds:this.handIds});
  if(this.crowd){this.draw();const s=document.getElementById("trackingState"),stats=document.getElementById("trackingStats"),n=this.crowd.visible.length;if(s){s.textContent=this.crowd.error?"Crowd tracking error: "+this.crowd.error:(this.crowd.source==="simulation"?"SIMULATED · ":"")+n+" / "+window.LALCrowd.limit()+" visitors · "+this.crowd.detail+" poses";s.dataset.active=String(n>0)}if(stats)stats.textContent=this.crowd.backend+" · "+Math.round(this.crowd.hz)+" updates/s";}else if(this.pose||this.mode==="motion"){this.draw();const state=document.getElementById("trackingState"),stats=document.getElementById("trackingStats");const n=this.poses.length,h=this.lastHands.length;const label=n+" "+(n===1?"person":"people")+(this.hands?" · "+h+" hands":"");if(state){state.textContent=this.mode==="motion"?(this.bodyPoints.length?this.bodyPoints.length+" motion zones active":"Camera active — waiting for movement"):n||h?label+" tracked":"Camera active — enter the frame";state.dataset.active=String(!!(n||h||this.bodyPoints.length))}if(stats)stats.textContent=(this.mode==="motion"?"Motion field":(this.mode==="body"?"Single-person pose":"Up to 6 people"))+" · "+Math.round(this.poseHz)+" tracking fps · local processing";}
  else{const stats=document.getElementById("trackingStats");if(stats)stats.textContent=stats.textContent.replace("/ 2 hands","/ 8 hands")}
 }
 mapBody(builder,mirror,stamp){
  if(this.lastMirror!==mirror){this.oldContacts.clear();this.lastMappedPose=-Infinity;this.lastMirror=mirror}
  if((!this.pose&&this.mode!=="motion"&&!this.crowd)||now()-this.lastPose>(this.crowd?950:300)){this.oldContacts.clear();return []}if(this.lastMappedPose===this.lastPose)return [...this.oldContacts.values()];this.lastMappedPose=this.lastPose;
  const next=new Map();for(const q of this.bodyPoints){const old=this.oldContacts.get(q.key),x=mirror?1-q.x:q.x,y=q.y,continuous=old&&stamp-(old.time??old.stamp)<(this.crowd?950:250)&&(!this.crowd||Math.hypot(x-old.crowdX,y-old.crowdY)<.13);const p=builder(x,y,continuous?old:null,stamp,q.r,q);if(!p)continue;p.body=true;if(this.crowd){p.crowd=true;p.crowdGain=q.gain;p.crowdX=x;p.crowdY=y;p.person=q.person;p.power=q.gain;const g=.65+.35*q.gain;for(const k of ["vx","vy","vz","turn"])if(Number.isFinite(p[k]))p[k]*=g}next.set(q.key,p)}this.oldContacts=next;return [...next.values()];
 }
 draw(){
  const canvas=document.getElementById("landmarks"),video=document.getElementById("camera");if(!canvas||!video)return;const ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;if(!w||!h)return;
  const mirror=!video.classList.contains("unmirrored");if(this.crowd){ctx.clearRect(0,0,w,h);this.crowd.draw(ctx,w,h,mirror);return}const x=p=>(mirror?1-p.x:p.x)*w,y=p=>p.y*h;
  ctx.save();ctx.strokeStyle="#39ff88";ctx.fillStyle="#b2ffb9";ctx.lineWidth=Math.max(1.4,w/280);ctx.lineCap="round";ctx.shadowBlur=0;
  for(const s of this.poses){const p=s.points;ctx.beginPath();for(const [a,b] of links)if(valid(p[a])&&valid(p[b])){ctx.moveTo(x(p[a]),y(p[a]));ctx.lineTo(x(p[b]),y(p[b]))}ctx.stroke();for(const [index,q] of p.entries())if(valid(q)&&(!(this.facePoints?.length)||index>10)){ctx.beginPath();ctx.arc(x(q),y(q),Math.max(1.8,w/240),0,Math.PI*2);ctx.fill()}ctx.font=Math.max(9,w/45)+"px monospace";ctx.fillText("P"+String(s.id+1).padStart(2,"0"),x(s),y(s)-10)}
  if(this.facePoints?.length&&this.faceEdges){ctx.lineWidth=Math.max(.55,w/700);ctx.strokeStyle="#39ff88aa";for(const face of this.facePoints){ctx.beginPath();for(const edge of this.faceEdges){const a=face[edge.start],b=face[edge.end];if(a&&b){ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b));}}ctx.stroke();}}
  if(this.mode==="motion"||this.mode==="silhouette"){ctx.strokeStyle="#39ff88";ctx.fillStyle="#39ff8833";for(const q of this.bodyPoints){const r=clamp(q.r*9,5,20);ctx.beginPath();ctx.arc(x(q),y(q),r,0,Math.PI*2);ctx.fill();ctx.stroke()}}
  ctx.restore();
 }
 async release(){if(this.face){this.face.close();this.face=null;}const crowd=this.crowd;this.crowd=null;if(crowd)await crowd.close();const h=this.hands,p=this.pose;this.hands=null;this.pose=null;try{if(p)p.close()}finally{if(h)await h.close()}}
 async close(){if(this.closed)return;this.closed=true;this.oldContacts.clear();this.bodyPoints=[];this.poses=[];this.handSlots=[];this.lastHands=[];this.motionFrame=null;if(!this.initializing)await this.release()}
}
window.LALTracking=PresenceTracking;
window.LALTracking.acquireCamera=constraints=>window.LALCrowd?window.LALCrowd.acquire(constraints):navigator.mediaDevices.getUserMedia(constraints);
})();