/* LifeAfterLogic / Aiming to Present — Presence tracking v1.0
   Camera ownership stays with the host artwork. No image recording or uploads. */
(()=>{"use strict";
const modes=[["hands","Hands"],["body","Full body"],["combined","Hands + body"],["presence","Presence"]];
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
 label.append(title,select);cam.after(label);
 const update=()=>{const t=cam.textContent;select.disabled=/cancel|disable|stop|starting|loading/i.test(t);if(!select.disabled&&/enable hand tracking/i.test(t))cam.textContent="Enable tracking";};
 select.addEventListener("change",()=>{try{sessionStorage.setItem("lal-tracking-mode",select.value)}catch{}});
 new MutationObserver(update).observe(cam,{childList:true,characterData:true,subtree:true,attributes:true});update();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install,{once:true});else install();
class PresenceTracking{
 constructor(config){this.config=config;this.mode=document.getElementById("lal-tracking-mode")?.value||"hands";this.options={};this.closed=false;this.slots=[];this.poses=[];this.bodyPoints=[];this.lastPose=-Infinity;this.oldContacts=new Map();this.lastMirror=null;this.lastHands=[];this.lastHandedness=[];this.poseHz=0;this.count=0;this.start=now();}
 setOptions(o){this.options=o}
 onResults(cb){this.cb=cb}
 async initialize(){
  const handEnabled=this.mode==="hands"||this.mode==="combined",bodyEnabled=this.mode!=="hands";
  if(handEnabled){const h=new window.Hands(this.config);this.hands=h;h.setOptions({...this.options,maxNumHands:this.mode==="combined"?6:8});h.onResults(r=>{this.lastHands=r.multiHandLandmarks||[];this.lastHandedness=r.multiHandedness||[]});await h.initialize();if(this.closed){await h.close();return}}
  if(bodyEnabled){
   const cdn="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
   const {FilesetResolver,PoseLandmarker}=await import(cdn+"/vision_bundle.mjs");
   if(this.closed)return;
   const files=await FilesetResolver.forVisionTasks(cdn+"/wasm");
   const modelAssetPath="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
   const options={baseOptions:{modelAssetPath,delegate:"GPU"},runningMode:"VIDEO",numPoses:6,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5,outputSegmentationMasks:false};
   let pose;try{pose=await PoseLandmarker.createFromOptions(files,options)}catch(e){pose=await PoseLandmarker.createFromOptions(files,{...options,baseOptions:{modelAssetPath,delegate:"CPU"}})}
   if(this.closed){pose.close();return}this.pose=pose;
  }
 }
 assign(landmarks,t){
  const detections=landmarks.map(points=>{const core=[11,12,23,24].map(i=>points[i]).filter(valid);if(core.length<2)return null;return {points,x:core.reduce((s,p)=>s+p.x,0)/core.length,y:core.reduce((s,p)=>s+p.y,0)/core.length}}).filter(Boolean).slice(0,6);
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
   for(const [k,r] of [[0,.7],[13,.68],[14,.68],[15,.72],[16,.72],[25,.75],[26,.75],[27,.7],[28,.7]])if(valid(p[k])){if(this.mode==="combined"&&(k===15||k===16)&&this.lastHands.some(h=>h[0]&&Math.hypot(h[0].x-p[k].x,h[0].y-p[k].y)<.10))continue;put(k,p[k],r)}
   if(valid(p[11])&&valid(p[12]))put("chest",mid(p[11],p[12]),1.1);
   if(valid(p[23])&&valid(p[24]))put("hips",mid(p[23],p[24]),1.1);
  }this.bodyPoints=contacts;
 }
 async send({image}){
  if(this.closed)return;if(this.hands)await this.hands.send({image});if(this.closed)return;
  const t=now();if(this.pose&&t-this.lastPose>=(this.mode==="combined"?100:67)){
   const prev=this.lastPose;this.lastPose=t;const result=this.pose.detectForVideo(image,t);this.assign(result.landmarks||[],t);if(Number.isFinite(prev))this.poseHz=this.poseHz*.8+1000/Math.max(1,t-prev)*.2;
  }
  if(this.closed)return;this.cb?.({multiHandLandmarks:this.lastHands,multiHandedness:this.lastHandedness});
  if(this.pose){this.draw();const state=document.getElementById("trackingState"),stats=document.getElementById("trackingStats");const n=this.poses.length,h=this.lastHands.length;const label=n+" "+(n===1?"person":"people")+(this.hands?" · "+h+" hands":"");if(state){state.textContent=n||h?label+" tracked":"Camera active — enter the frame";state.dataset.active=String(!!(n||h))}if(stats)stats.textContent="Up to 6 people · "+Math.round(this.poseHz)+" body fps · local processing";}
  else{const stats=document.getElementById("trackingStats");if(stats)stats.textContent=stats.textContent.replace("/ 2 hands","/ 8 hands")}
 }
 mapBody(builder,mirror,stamp){
  if(this.lastMirror!==mirror){this.oldContacts.clear();this.lastMirror=mirror}
  if(!this.pose||now()-this.lastPose>300){this.oldContacts.clear();return []}
  const next=new Map();for(const q of this.bodyPoints){const old=this.oldContacts.get(q.key);const p=builder(mirror?1-q.x:q.x,q.y,old&&stamp-(old.time??old.stamp)<250?old:null,stamp,q.r,q);if(!p)continue;p.body=true;next.set(q.key,p)}this.oldContacts=next;return [...next.values()];
 }
 draw(){
  const canvas=document.getElementById("landmarks"),video=document.getElementById("camera");if(!canvas||!video)return;const ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;if(!w||!h)return;
  const mirror=!video.classList.contains("unmirrored"),x=p=>(mirror?1-p.x:p.x)*w,y=p=>p.y*h;
  ctx.save();ctx.strokeStyle="#39ff88";ctx.fillStyle="#b2ffb9";ctx.lineWidth=Math.max(1.4,w/280);ctx.lineCap="round";ctx.shadowBlur=0;
  for(const s of this.poses){const p=s.points;ctx.beginPath();for(const [a,b] of links)if(valid(p[a])&&valid(p[b])){ctx.moveTo(x(p[a]),y(p[a]));ctx.lineTo(x(p[b]),y(p[b]))}ctx.stroke();for(const q of p)if(valid(q)){ctx.beginPath();ctx.arc(x(q),y(q),Math.max(1.8,w/240),0,Math.PI*2);ctx.fill()}ctx.font=Math.max(9,w/45)+"px monospace";ctx.fillText("P"+String(s.id+1).padStart(2,"0"),x(s),y(s)-10)}
  ctx.restore();
 }
 async close(){if(this.closed)return;this.closed=true;this.oldContacts.clear();this.bodyPoints=[];this.poses=[];const h=this.hands,p=this.pose;this.hands=null;this.pose=null;if(p)p.close();if(h)await h.close()}
}
window.LALTracking=PresenceTracking;
})();