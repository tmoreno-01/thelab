"use strict";
const $=id=>document.getElementById(id),root=$("frame"),audio=$("audio"),S=window.CityScore,B=S.B;
const SOURCES=[{"id":"cross","name":"Crossing from above","credit":"Saulo Nulo","page":"https://www.pexels.com/video/34952428/","url":"https://videos.pexels.com/video-files/34952428/14806026_2160_3840_32fps.mp4"},{"id":"street","name":"Street-level crossing","credit":"Yusuf Kılınç","page":"https://www.pexels.com/video/34892787/","url":"https://www.pexels.com/download/video/34892787/"},{"id":"tram","name":"Passing tram","credit":"SHOX ART","page":"https://www.pexels.com/video/36330742/","url":"https://www.pexels.com/download/video/36330742/"},{"id":"rail","name":"Train and pedestrians","credit":"Ivan Chumak","page":"https://www.pexels.com/video/37594797/","url":"https://www.pexels.com/download/video/37594797/"},{"id":"aerial","name":"Crosswalk from above","credit":"Natalia S","page":"https://www.pexels.com/video/28725290/","url":"https://www.pexels.com/download/video/28725290/"},{"id":"traffic","name":"Intersection","credit":"SHOX ART","page":"https://www.pexels.com/video/36330861/","url":"https://www.pexels.com/download/video/36330861/"},{"id":"plan","name":"Urban railway","credit":"Pexels contributor","page":"https://www.pexels.com/video/33327235/","url":"https://www.pexels.com/download/video/33327235/"}],assets=new Map(),active=new Map(),names=["01 / Signal","02 / Crossing","03 / Street","04 / Transit","05 / Stillness","06 / Grid","07 / Convergence","08 / Exit"];
let clock=0,playing=false,started=false,last=0,sceneOverride=-1,format="16:9",grade=.7,scale=1,ctx,wav,blobURL,loading=false,loaded=0,failed=0,version=0,custom=null,preparing=false,needsSync=true,latestTick=0;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),ease=x=>{x=clamp(x);return x*x*(3-2*x)},status=x=>$("status").textContent=x;
// Each cue is an editorial decision, measured in beats. Frames are actual recorded footage.
// Source in-points and crop positions are initial editorial selections, adjustable by replacement footage.
const shapes={
 block:"polygon(0 12%,19% 12%,19% 0,82% 0,82% 8%,100% 8%,100% 83%,86% 83%,86% 100%,0 100%)",
 street:"polygon(0 0,100% 0,100% 69%,77% 69%,77% 100%,16% 100%,16% 83%,0 83%)",
 step:"polygon(0 0,75% 0,75% 15%,100% 15%,100% 100%,0 100%,0 68%,9% 68%,9% 31%,0 31%)",
 split:"polygon(0 0,100% 0,100% 100%,19% 100%,19% 80%,0 80%)",
 diagonal:"polygon(0 12%,100% 0,100% 88%,0 100%)",
 strip:"inset(0)"
};
const cue=(key,id,at,end,x,y,w,h,shape,offset=0,pos="50% 50%",speed=1,enter="cut")=>({key,id,at,end,x,y,w,h,shape,offset,pos,speed,enter});
const Q=[
[cue("a","rail",0,16,15,20,70,55,"block",0,"50% 50%",.85),cue("b","cross",2.75,14.5,43,63,42,19,"diagonal",1,"50% 68%"),cue("c","street",8,16,11,16,19,21,"step",2,"50% 35%")],
[cue("a","cross",0,16,22,8,54,84,"block",0,"50% 50%"),cue("b","street",1,9,8,47,27,29,"street",1,"50% 56%"),cue("c","aerial",6.75,16,68,17,22,41,"step",1,"50% 52%")],
[cue("a","street",0,16,10,22,46,57,"street",3,"50% 54%"),cue("b","traffic",2.75,16,58,12,30,67,"block",1,"50% 60%"),cue("c","cross",8,16,37,69,44,17,"strip",3,"50% 64%")],
[cue("a","rail",0,16,12,24,76,43,"diagonal",3,"50% 38%"),cue("b","tram",2.75,15,18,57,65,22,"step",1,"50% 55%"),cue("c","street",9,16,73,12,19,20,"strip",6,"50% 40%")],
[cue("a","street",0,16,36,40,28,27,"street",8,"50% 65%",.7),cue("b","cross",8,15,30,68,39,12,"strip",5,"50% 62%",.6)],
[cue("a","plan",0,16,14,11,35,39,"block",0,"50% 45%"),cue("b","aerial",1.5,16,51,14,34,41,"step",1,"50% 46%"),cue("c","cross",4,16,25,55,52,29,"diagonal",2,"50% 52%")],
[cue("a","traffic",0,16,9,19,44,65,"step",8,"45% 55%"),cue("b","tram",1.5,16,55,28,35,38,"street",4,"50% 52%"),cue("c","aerial",7,16,37,13,27,24,"split",3,"50% 50%")],
[cue("a","rail",0,12,15,23,34,45,"step",6,"50% 55%"),cue("b","street",1.5,14,51,30,34,41,"block",8,"50% 62%"),cue("c","cross",8,16,33,64,34,20,"strip",8,"50% 58%",.75)]
];
function media(src){const v=document.createElement("video");v.muted=true;v.defaultMuted=true;v.playsInline=true;v.preload="metadata";v.disablePictureInPicture=true;v.setAttribute("playsinline","");v.src=src;return v;}
function register(s){const v=media(s.url);const a={...s,v,state:"loading",local:null};assets.set(s.id,a);const report=()=>{$("assets").textContent=[...assets.values()].filter(x=>x.state==="ready").length+" / "+SOURCES.length+" video sources available";};v.addEventListener("loadedmetadata",()=>{a.state="ready";report();if(!started&&a.id==="rail")render(0,true);});v.addEventListener("error",()=>{a.state="error";report();});v.load();}
function getTime(t){
 if(custom){let i=0;while(i+1<custom.starts.length&&custom.starts[i+1]<=t)i++;let start=custom.starts[i],end=custom.starts[i+1]||custom.duration;return {i:i%8,b:16*(t-start)/Math.max(.01,end-start),seconds:t-start,unit:(end-start)/16,start};}
 const i=Math.min(7,Math.floor(t/(16*B)));return{i,b:(t-i*16*B)/B,seconds:t-i*16*B,unit:B,start:i*16*B};
}
function fit(){const stage=$("stage"),r=format==="9:16"?9/16:format==="1:1"?1:16/9,w=Math.min(stage.clientWidth,stage.clientHeight*r),h=w/r;root.style.width=Math.floor(w)+"px";root.style.height=Math.floor(h)+"px";}
function create(c,key,a){let el=document.createElement("div");el.className="fragment";let v=a.v;el.append(v);root.append(el);const item={el,v,id:a.id,key};active.set(key,item);return item;}
function release(k,item){item.v.pause();item.el.remove();active.delete(k);}
function render(t,force=false){
 const ts=getTime(Math.max(0,t)),i=sceneOverride>=0?sceneOverride:ts.i,b=ts.b;let list=Q[i].filter(q=>b>=q.at&&b<q.end),wanted=new Set(list.map(q=>i+":"+q.key));
 for(const [k,item] of active)if(!wanted.has(k))release(k,item);
 for(const q of list){
  let a=assets.get(q.id),key=i+":"+q.key;if(!a||a.state==="error"){if(active.has(key))release(key,active.get(key));continue;}let item=active.get(key);if(!item){item=create(q,key,a);force=true;}
  const v=item.v,e=item.el,age=(b-q.at)*ts.unit;let speed=q.speed;
  // Playback begins at each cue, then runs naturally. No amplitude-based zoom or flashing.
  let length=Number.isFinite(v.duration)?v.duration:0,offset=length?Math.min(q.offset,Math.max(0,length-1)):q.offset,target=length?Math.min(length-.08,offset+age*speed):offset;
  if(v.readyState>=1&&(force||needsSync||Math.abs(v.currentTime-target)>.30)){try{v.currentTime=Math.max(0,target);}catch(_){}}
  v.playbackRate=speed;v.style.objectPosition=q.pos;v.style.filter="grayscale("+grade+") contrast(1.10) brightness(.91)";
  if(playing&&v.readyState>=2&&target<length-.11){if(v.paused)v.play().catch(()=>{});}else if(!v.paused)v.pause();
  let alpha=i===7?1-ease((b-14.8)/1.2):1; // the final section disappears into black
  // Portrait framing deliberately keeps the same editorial architecture inside frame.
  let portrait=format==="9:16",x=q.x,y=q.y,w=q.w,h=q.h;if(portrait){x=50+(x-50)*.78;w*=.8;y=14+y*.72;h*=.72;}
  Object.assign(e.style,{left:(50+(x-50)*scale)+"%",top:(50+(y-50)*scale)+"%",width:w*scale+"%",height:h*scale+"%",clipPath:shapes[q.shape],opacity:String(v.readyState>=2?alpha:0)});
 }
 needsSync=false;
 if(Math.floor(t*10)!==latestTick||force){latestTick=Math.floor(t*10);$("clock").textContent=Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");$("shot").textContent=names[i];$("seek").value=t;const absent=list.filter(q=>assets.get(q.id)?.state!=="ready").length;$("warning").hidden=absent===0;$("warning").textContent=absent?"Some footage unavailable or buffering. Replace clips in the source panel if necessary.":"";}
}
function duration(){return custom?custom.duration:S.duration;}
function frame(ms){let dt=Math.min(.1,last?(ms-last)/1000:0);last=ms;if(playing){clock=audio.src&&!audio.paused?audio.currentTime:clock+dt;if(clock>=duration()){clock=duration()-.001;pause();status("Film ended");}}render(clock);requestAnimationFrame(frame);}
function setup(){if(!ctx)ctx=new(window.AudioContext||window.webkitAudioContext)();}
function setAudio(b){if(blobURL)URL.revokeObjectURL(blobURL);blobURL=URL.createObjectURL(b);audio.src=blobURL;}
async function play(){
 if(loading)return;loading=true;
 try{setup();await ctx.resume();if(!custom&&!wav){status("Preparing original soundtrack…");await new Promise(r=>setTimeout(r,15));wav=S.wav();}
 if(!audio.src)setAudio(custom?custom.file:wav);
 if(clock>=duration()-.05)clock=0;
 audio.currentTime=clock;await audio.play();started=true;playing=true;needsSync=true;status("Playing · "+(custom?"audio-indexed edit":"authored score"));
 }catch(e){status("Playback unavailable: "+e.message);}finally{loading=false;}
}
function pause(){playing=false;audio.pause();for(const item of active.values())item.v.pause();}
function seek(t){clock=clamp(t,0,duration()-.001);if(audio.src)audio.currentTime=clock;needsSync=true;render(clock,true);}
async function upload(file){if(!file||loading)return;pause();loading=true;try{setup();await ctx.resume();const b=await ctx.decodeAudioData(await file.arrayBuffer()),a=b.getChannelData(0),hop=Math.max(1,Math.round(b.sampleRate*.02));let prev=0,mean=.01,lo=0,last=-1,hits=[];for(let i=0;i<a.length;i+=hop){let sum=0,n=0;for(let j=i;j<Math.min(a.length,i+hop);j+=4){lo+=.05*(a[j]-lo);sum+=lo*lo;n++;}let rms=Math.sqrt(sum/Math.max(1,n)),rise=Math.max(0,rms-prev),time=i/b.sampleRate;if(rise>Math.max(.009,mean*2.5)&&time-last>.20){hits.push(time);last=time;}mean=mean*.98+rise*.02;prev=rms;if(i%(hop*500)===0)await new Promise(r=>setTimeout(r,0));}
 const starts=[0];for(let t=8.5;t<b.duration-2;t+=8.5){let hit=hits.find(h=>h>=t&&h<t+1);starts.push(hit??t);}custom={duration:b.duration,starts,file};setAudio(file);clock=0;$("seek").max=b.duration;$("track").textContent=file.name;status("Custom audio ready · phrase cuts aligned to detected bass onsets");needsSync=true;
 }catch(e){status(e.message);}finally{loading=false;}}
$("play").onclick=play;$("pause").onclick=pause;$("restart").onclick=()=>seek(0);$("original").onclick=()=>{pause();custom=null;clock=0;if(blobURL)URL.revokeObjectURL(blobURL);blobURL=null;audio.removeAttribute("src");audio.load();$("seek").max=S.duration;$("track").textContent="Intersections · original score";needsSync=true;};$("file").onchange=e=>upload(e.target.files[0]);$("seek").oninput=e=>seek(+e.target.value);
$("mode").onchange=e=>{sceneOverride=+e.target.value;if(sceneOverride>=0&&!custom)seek(sceneOverride*16*B);needsSync=true;};$("ratio").onchange=e=>{format=e.target.value;fit();};$("grade").oninput=e=>grade=+e.target.value;$("scale").oninput=e=>scale=+e.target.value;
$("full").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $("workspace").requestFullscreen();}catch(e){status(e.message);}};
$("replace").onchange=e=>{const f=e.target.files[0],id=$("source").value,a=assets.get(id);if(!f||!a)return;pause();for(const [k,item] of active)if(item.id===id)release(k,item);if(a.local)URL.revokeObjectURL(a.local);a.local=URL.createObjectURL(f);a.state="loading";a.v.src=a.local;a.v.load();needsSync=true;status("Local replacement selected");};
SOURCES.forEach(register);$("seek").max=S.duration;new ResizeObserver(fit).observe($("stage"));fit();status("Loading original video sources · press Play");requestAnimationFrame(frame);
