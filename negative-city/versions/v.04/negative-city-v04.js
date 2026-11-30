"use strict";
const DATA=window.NegativeCityV4,$=id=>document.getElementById(id),frame=$("frame"),audio=$("audio");
let assets=new Map(),layers=new Map(),sourceFiles=new Map(),clock=0,playing=false,silent=false,loadedAudio=false,loading=false,ctx=null,analyser=null,mediaNode=null,decoded=null,localAudio=null,last=0,lastDraw=-1,format="16:9",grade=.12,scale=1,custom=false,plan=[],length=DATA.defaultDuration,blackout=false,analysisMode="Editorial timing",dragging=false;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),ease=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,fmt=t=>Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0"),status=t=>$("status").textContent=t;
function fit(){let r=format==="9:16"?9/16:format==="1:1"?1:16/9,stage=$("stage"),w=Math.min(stage.clientWidth,stage.clientHeight*r);frame.style.width=Math.floor(w)+"px";frame.style.height=Math.floor(w/r)+"px";}
function urls(s){return [s.url, ...(s.file?["https://commons.wikimedia.org/wiki/Special:FilePath/"+encodeURIComponent(s.file)]:[])];}
function makeVideo(s){const v=document.createElement("video");v.muted=true;v.defaultMuted=true;v.playsInline=true;v.preload="auto";v.setAttribute("playsinline","");v.disablePictureInPicture=true;return v;}
function report(){let a=[...assets.values()];$("assets").textContent=a.filter(x=>x.state==="ready").length+" / "+a.length+" source videos ready";$("sourceStatus").textContent=a.filter(x=>x.state==="error").map(x=>x.s.name).join(", ")||"No reported source errors";}
function attach(s){let a={s,state:"loading",instances:[],u:0};assets.set(s.id,a);const v=makeVideo(s);a.probe=v;let options=urls(s);v.onloadedmetadata=()=>{a.state="ready";report();};v.onerror=()=>{if(++a.u<options.length){v.src=options[a.u];v.load();}else{a.state="error";report();}};v.src=options[0];v.load();return a;}
function getSource(id){return sourceFiles.get(id)||urls(assets.get(id).s)[assets.get(id).u]||assets.get(id).s.url;}
function setup(){if(ctx)return;ctx=new(window.AudioContext||window.webkitAudioContext)();}
// Offline band-energy onset detector. Select attacks near intended edit marks, not every beat.
async function analyse(buffer){const sr=buffer.sampleRate,a=buffer.getChannelData(0),b=buffer.numberOfChannels>1?buffer.getChannelData(1):a,hop=Math.max(1,Math.round(sr*.01));let slow=0,fast=0,prev=[0,0,0],mean=[.004,.004,.004],last=[-1,-1,-1],hits=[];
for(let i=0;i<Math.min(a.length,sr*(length+6));i+=hop){let e=[0,0,0],n=0;for(let j=i;j<Math.min(i+hop,a.length);j+=3){let x=(a[j]+b[j])*.5;slow+=.045*(x-slow);fast+=.31*(x-fast);e[0]+=slow*slow;e[1]+=(fast-slow)**2;e[2]+=(x-fast)**2;n++;}for(let k=0;k<3;k++){let v=Math.sqrt(e[k]/Math.max(1,n)),d=Math.max(0,v-prev[k]),t=i/sr;if(d>Math.max(.005,mean[k]*2.4)&&v>.008&&t-last[k]>(k===0?.15:.09)){hits.push({t,k,a:Math.min(3,d/(mean[k]+.003))});last[k]=t;}mean[k]=mean[k]*.985+d*.015;prev[k]=v;}if(i%(hop*600)===0)await new Promise(r=>setTimeout(r,0));}
return hits.sort((a,b)=>a.t-b.t);}
function buildPlan(hits=[],maxLength=DATA.defaultDuration){
 let factor=Math.min(1,maxLength/DATA.defaultDuration),t=0;const snap=(target,k,min,max)=>{let chosen=null,best=-Infinity;for(const h of hits){if(h.t<min||h.t>max||h.k!==k)continue;let merit=h.a*.14-Math.abs(h.t-target);if(merit>best){best=merit;chosen=h.t;}}return chosen??target;};
 plan=DATA.scenes.map((s,i)=>{let nominal=t+s.seconds*factor,start=t,end=i===DATA.scenes.length-1?maxLength:snap(nominal,0,nominal-.38,nominal+.38);t=end;let span=end-start,rate=span/s.seconds;let layers=s.layers.map((q,j)=>{let ideal=start+q.at*rate,min=Math.max(start,ideal-.40),max=Math.min(end-.12,ideal+.40),at=j===0?start:snap(ideal,j%3,min,max);let stop=Math.min(end,start+q.end*rate);return {...q,at,end:Math.max(at+.10,stop),key:i+":"+j};});return{name:s.name,start,end,layers};});length=maxLength;$("seek").max=length;return plan;
}
// Homography from a unit square to the destination quadrilateral; no fake perspective from stretching rectangles.
function matrix(q,w,h){let [a,b,c,d]=q.map(([x,y])=>[x*w,y*h]),dx1=b[0]-c[0],dx2=d[0]-c[0],dx3=a[0]-b[0]+c[0]-d[0],dy1=b[1]-c[1],dy2=d[1]-c[1],dy3=a[1]-b[1]+c[1]-d[1],det=dx1*dy2-dx2*dy1,g=0,k=0;if(Math.abs(det)>1e-8){g=(dx3*dy2-dx2*dy3)/det;k=(dx1*dy3-dx3*dy1)/det;}let A=b[0]-a[0]+g*b[0],C=d[0]-a[0]+k*d[0],B=b[1]-a[1]+g*b[1],D=d[1]-a[1]+k*d[1];return [A,B,0,g,C,D,0,k,0,0,1,0,a[0],a[1],0,1];}
function project(q){let portrait=format==="9:16";return q.map(([x,y])=>[.5+(x-.5)*scale*(portrait?1.18:1),.5+(y-.5)*scale*(portrait?.66:1)]);}
function mount(q){const a=assets.get(q.id);if(!a)return null;let el=document.createElement("div"),inner=document.createElement("div"),v=makeVideo(a.s);el.className="plane";inner.className="crop";v.className="footage";inner.append(v);el.append(inner);frame.append(el);let item={q,el,inner,v,source:getSource(q.id),synced:false,failed:false};v.onerror=()=>{item.failed=true;el.style.visibility="hidden";};v.src=item.source;v.load();layers.set(q.key,item);return item;}
function remove(key,item){item.v.pause();item.v.removeAttribute("src");item.v.load();item.el.remove();layers.delete(key);}
function scene(t){return plan.find(s=>t>=s.start&&t<s.end)||plan[plan.length-1];}
function render(t,force=false){if(!plan.length)return;const s=scene(t),wanted=s.layers.filter(q=>t>=q.at&&t<q.end),keys=new Set(wanted.map(q=>q.key));for(const [k,item] of layers)if(!keys.has(k))remove(k,item);
 let visible=0;for(const q of wanted){let a=assets.get(q.id);if(a.state==="error"&&!sourceFiles.has(q.id))continue;let item=layers.get(q.key)||mount(q);if(!item)continue;const {v,el}=item,age=t-q.at;let dur=v.duration||0,offset=dur?Math.min(q.offset,Math.max(0,dur-.7)):q.offset,target=dur?Math.min(dur-.06,offset+age*q.rate):offset;
 if(v.readyState>=1&&(force||!item.synced||Math.abs(v.currentTime-target)>.30)){try{v.currentTime=Math.max(0,target);item.synced=true;}catch(_){}}
 v.playbackRate=q.rate;if(playing&&v.readyState>=2&&target<dur-.10){if(v.paused)v.play().catch(()=>{});}else if(!v.paused)v.pause();
 let quad=project(q.quad),u=ease(age/(q.entry==="fold"?.68:.4));
 if(q.entry==="fold"){let x=(quad[0][0]+quad[3][0])/2;quad=quad.map(([a,b],i)=>[i===1||i===2?mix(x,a,.03+.97*u):a,b]);}
 if(q.entry==="unfold"){let top=[quad[0],quad[1]];quad=quad.map(([x,y],i)=>i===2?[mix(top[1][0],x,.02+.98*u),mix(top[1][1],y,.02+.98*u)]:i===3?[mix(top[0][0],x,.02+.98*u),mix(top[0][1],y,.02+.98*u)]:[x,y]);}
 let w=frame.clientWidth,h=frame.clientHeight;if(!w||!h)continue;let m=matrix(quad,w,h);
 // Use a 1px coordinate basis and scale the actual 1000px texture plane to it.
 m[0]/=1000;m[1]/=1000;m[3]/=1000;m[4]/=1000;m[5]/=1000;m[7]/=1000;
 el.style.transform="matrix3d("+m.join(",")+")";const [sx,sy,sw,sh]=q.src;
 v.style.width=100/sw+"%";v.style.height=100/sh+"%";v.style.left=-100*sx/sw+"%";v.style.top=-100*sy/sh+"%";v.style.transform=q.mirror?"scaleX(-1)":"none";
 v.style.filter="grayscale("+grade+") contrast(1.10) saturate(1.12) brightness(.97)";
 let fade=s===plan[plan.length-1]?1-ease((t-(length-1.4))/1.4):1;el.style.opacity=String(fade);el.style.visibility=v.readyState>=2&&item.synced&&!item.failed?"visible":"hidden";if(el.style.visibility==="visible")visible++;
 }
 if(Math.floor(t*8)!==lastDraw||force){lastDraw=Math.floor(t*8);$("clock").textContent=fmt(t)+" / "+fmt(length);$("shot").textContent=s.name;if(!dragging)$("seek").value=t;$("missing").hidden=visible>0||wanted.length===0;$("missing").textContent="Footage buffering or unavailable. Check the source panel.";}
}
function pause(){playing=false;audio.pause();for(const a of layers.values())a.v.pause();}
function seek(t){clock=clamp(t,0,length-.001);if(audio.src&&loadedAudio)try{audio.currentTime=clock;}catch(_){}render(clock,true);}
function tick(ms){let dt=Math.min(.1,last?(ms-last)/1000:0);last=ms;if(playing){clock=silent?clock+dt:audio.currentTime;if(clock>=length-.015){clock=length-.001;pause();status("Film ended");}}render(clock);requestAnimationFrame(tick);}
async function prepare(file){if(loading)return;loading=true;pause();loadedAudio=false;custom=!!file;try{setup();await ctx.resume();let bytes=null,blob=null;if(file){bytes=await file.arrayBuffer();blob=file;}else{for(let u of [DATA.music.url,DATA.music.alt]){try{let r=await fetch(u,{signal:AbortSignal.timeout(16000)});if(!r.ok)throw Error(r.status);bytes=await r.arrayBuffer();blob=new Blob([bytes],{type:u.endsWith(".oga")?"audio/ogg":"audio/mpeg"});break;}catch(_){} }}
 if(bytes){status("Analysing soundtrack for selected edit points…");let b=await ctx.decodeAudioData(bytes.slice(0));length=Math.min(DATA.defaultDuration,b.duration);let hits=await analyse(b);buildPlan(hits,length);analysisMode=hits.length?"Audio-indexed cuts":"Editorial timing (no clear onsets)";if(localAudio)URL.revokeObjectURL(localAudio);localAudio=URL.createObjectURL(blob);audio.src=localAudio;loadedAudio=true;}
 else if(!file){audio.src=DATA.music.url;buildPlan([],DATA.defaultDuration);analysisMode="Editorial timing · streamed audio";loadedAudio=true;}
 else throw Error("Could not decode soundtrack");$("analysis").textContent=analysisMode;$("track").textContent=file?file.name:"Machina — Scott Buckley";clock=0;render(0,true);status("Ready · press Play");}catch(e){status("Audio preparation failed: "+e.message+". Upload an MP3 or use silent preview.");}finally{loading=false;}}
async function play(){if(loading)return;if(!loadedAudio){await prepare(null);if(!loadedAudio)return;}try{silent=false;audio.currentTime=clock;await audio.play();playing=true;status("Playing · "+analysisMode);render(clock,true);}catch(e){status("Soundtrack unavailable: "+e.message+". Try the alternate source or upload the MP3.");}}
$("play").onclick=play;$("pause").onclick=pause;$("restart").onclick=()=>seek(0);$("silent").onclick=()=>{pause();silent=true;playing=true;status("Silent editorial preview");};$("file").onchange=e=>{if(e.target.files[0])prepare(e.target.files[0]);};$("default").onclick=()=>prepare(null);
$("seek").onpointerdown=()=>dragging=true;$("seek").onpointerup=()=>dragging=false;$("seek").oninput=e=>seek(+e.target.value);
$("grade").oninput=e=>grade=+e.target.value;$("scale").oninput=e=>scale=+e.target.value;$("ratio").onchange=e=>{format=e.target.value;fit();};$("chapters").onchange=e=>{let i=+e.target.value;if(i>=0&&plan[i])seek(plan[i].start);};
$("full").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $("workspace").requestFullscreen();}catch(e){status("Fullscreen unavailable");}};
$("replace").onchange=e=>{let f=e.target.files[0],id=$("source").value,a=assets.get(id);if(!f||!a)return;pause();if(sourceFiles.has(id))URL.revokeObjectURL(sourceFiles.get(id));const u=URL.createObjectURL(f);sourceFiles.set(id,u);a.probe.src=u;a.probe.load();a.state="loading";for(const [k,x] of layers)if(x.q.id===id)remove(k,x);render(clock,true);status("Local replacement · not uploaded");};
audio.addEventListener("ended",()=>{pause();status("Film ended");});
DATA.sources.forEach(attach);buildPlan();new ResizeObserver(fit).observe($("stage"));fit();render(0,true);status("Select Play to prepare soundtrack and begin");requestAnimationFrame(tick);
