
"use strict";
const $=id=>document.getElementById(id),canvas=$("art"),stage=$("stage"),audio=$("audio");
const cfg={density:86,scale:1,depth:1,brightness:1,glow:.85,kickGain:1.15,snareGain:1.05,hatGain:.85,sensitivity:1,orbitX:0,orbitY:0,safe:1};
let gl,program,vao,loc={},raf=0,ctx,source,dest,track=null,fileURL=null,loadToken=0,preview=true,paused=false,seed=41,previewTime=0,last=0,frameCount=0,rec=null,chunks=[],ratio="viewport",res=1440,selected=-1,recording=false;
const events=new Float32Array(48),spectrum=new Float32Array(8);
function status(t){$("status").textContent=t;}
function compile(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
function init(){
 gl=canvas.getContext("webgl2",{alpha:false,antialias:false,preserveDrawingBuffer:true,powerPreference:"high-performance"});
 if(!gl)throw Error("WebGL2 is unavailable in this browser.");
 program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,LightScoreShaders.vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,LightScoreShaders.fragment));gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 vao=gl.createVertexArray();gl.bindVertexArray(vao);gl.useProgram(program);
 for(const key of ["resolution","orbit","time","seed","scale","depth","density","glow","brightness","mode","nextMode","transition","phrase","kickGain","snareGain","hatGain","safe","events[0]","spectrum[0]"])loc[key]=gl.getUniformLocation(program,key);
 gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.disable(gl.DEPTH_TEST);gl.clearColor(.0015,.002,.004,1);
 resize();canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();cancelAnimationFrame(raf);status("Graphics context lost. Reload the page.");});
 raf=requestAnimationFrame(frame);
}
function resize(){
 if(recording)return;
 const w=Math.max(2,stage.clientWidth),h=Math.max(2,stage.clientHeight),a=ratio==="viewport"?w/h:ratio==="portrait"?9/16:ratio==="square"?1:16/9;
 let rw=a>=1?res*a:res,rh=a>=1?res:res/a;
 const dims=gl?gl.getParameter(gl.MAX_VIEWPORT_DIMS):[4096,4096];const k=Math.min(1,4096/Math.max(rw,rh),dims[0]/rw,dims[1]/rh);
 rw=Math.max(2,Math.round(rw*k/2)*2);rh=Math.max(2,Math.round(rh*k/2)*2);
 canvas.width=rw;canvas.height=rh;const fit=Math.min(w/rw,h/rh);canvas.style.width=rw*fit+"px";canvas.style.height=rh*fit+"px";$("resolution").textContent=rw+" × "+rh;
}
function fft(re,im){
 const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let a=re[i];re[i]=re[j];re[j]=a;a=im[i];im[i]=im[j];im[j]=a;}}
 for(let len=2;len<=n;len<<=1){const angle=-2*Math.PI/len,wr=Math.cos(angle),wi=Math.sin(angle);for(let i=0;i<n;i+=len){let ur=1,ui=0;for(let j=0;j<len/2;j++){const a=i+j,b=a+len/2,br=re[b]*ur-im[b]*ui,bi=re[b]*ui+im[b]*ur;re[b]=re[a]-br;im[b]=im[a]-bi;re[a]+=br;im[a]+=bi;const t=ur*wr-ui*wi;ui=ur*wi+ui*wr;ur=t;}}}
}
async function analyse(buffer,token){
 // Band energy + adaptive spectral flux; time-indexed events, not true isolated stems.
 const sr=buffer.sampleRate,hop=Math.max(1,Math.round(sr/100)),rate=sr/hop,N=1024,step=Math.max(1,Math.round(sr/16000)),hz=sr/step/N;
 const ch=buffer.getChannelData(0),ch2=buffer.numberOfChannels>1?buffer.getChannelData(1):ch;
 const count=Math.ceil(buffer.length/hop),data=new Float32Array(count*8),re=new Float64Array(N),im=new Float64Array(N),window=new Float64Array(N);
 const edges=[32,85,180,420,1000,2400,4700,7200,10000],prev=new Float32Array(8),peaks=new Float32Array(8).fill(.002),avg=new Float32Array(3).fill(.03),dev=new Float32Array(3).fill(.025),lastHit=[-10,-10,-10],hits=[],raw=new Float32Array(count*3);
 for(let i=0;i<N;i++)window[i]=.5-.5*Math.cos(2*Math.PI*i/(N-1));
 for(let f=0;f<count;f++){
  if(token!==loadToken)throw Error("superseded");
  const center=f*hop;for(let j=0;j<N;j++){const k=center+(j-N/2)*step;re[j]=k>=0&&k<ch.length?(ch[k]+ch2[k])*.5*window[j]:0;im[j]=0;}fft(re,im);
  const b=new Float32Array(8),flux=new Float32Array(8);
  for(let k=0;k<8;k++){let sum=0,n=0;for(let j=Math.max(1,Math.ceil(edges[k]/hz));j<Math.min(N/2,Math.ceil(edges[k+1]/hz));j++){sum+=re[j]*re[j]+im[j]*im[j];n++;}const val=Math.sqrt(sum/Math.max(1,n))/N;peaks[k]=Math.max(.002,val,peaks[k]*.9997);b[k]=Math.min(1,Math.sqrt(val/peaks[k])*.75+Math.sqrt(val/.035)*.25);const log=Math.log1p(val*2500);flux[k]=Math.max(0,log-prev[k]);prev[k]=log;data[f*8+k]=b[k];}
  raw[f*3]=flux[0]*.76+flux[1]*.24;
  raw[f*3+1]=flux[2]*.20+flux[3]*.35+flux[4]*.29+flux[5]*.16;
  raw[f*3+2]=flux[5]*.16+flux[6]*.38+flux[7]*.46;
  if(f%250===0){status("Analysing track · "+Math.floor(f/count*100)+"%");await new Promise(r=>setTimeout(r,0));}
 }
 for(let f=1;f<count-1;f++){const t=f/rate;for(let k=0;k<3;k++){
  const v=raw[f*3+k],delta=v-avg[k],threshold=avg[k]+Math.max(.055,dev[k]*(k===2?1.5:2.0));
  if(v>threshold&&v>=raw[(f-1)*3+k]&&v>raw[(f+1)*3+k]&&t-lastHit[k]>(k===0?.145:k===1?.12:.075)){
   // Reject weak high-band events that are simply the tail of a previous onset.
   const amp=Math.min(1.25,Math.max(.22,(v-threshold)*1.5+.32));hits.push({t,k,amp,dir:(hits.length%2?1:-1)});lastHit[k]=t;
  }avg[k]+=.015*delta;dev[k]+=.025*(Math.abs(delta)-dev[k]);
 }}
 const sections=[{t:0,mode:0}];let boundary=0,previousMode=0;
 for(let target=10;target<buffer.duration-3;target+=10){
  let best=null,score=-1;for(const e of hits){if(e.t<target-1.5)continue;if(e.t>target+1.5)break;if(e.k!==0||e.t-boundary<6)continue;const s=e.amp-.13*Math.abs(e.t-target);if(s>score){score=s;best=e;}}
  boundary=best?best.t:target;let lo=0,hi=0,mid=0,n=0;
  for(let f=Math.floor(boundary*rate);f<Math.min(count,Math.floor((boundary+2)*rate));f+=8){lo+=data[f*8];mid+=data[f*8+3];hi+=data[f*8+6];n++;}
  const choices=lo>hi*1.15?[0,1,3]:hi>lo*1.15?[2,5,4]:[1,2,3,5];let mode=choices[(sections.length+Math.floor(mid/Math.max(1,n)*5))%choices.length];if(mode===previousMode)mode=(mode+1)%6;sections.push({t:boundary,mode});previousMode=mode;
 }
 return{rate,data,hits,sections,duration:buffer.duration};
}
async function load(file){
 if(!file)return;const token=++loadToken;audio.pause();preview=false;paused=false;track=null;$("play").disabled=true;$("fileName").textContent=file.name;
 try{
  if(!ctx){ctx=new (window.AudioContext||window.webkitAudioContext)();source=ctx.createMediaElementSource(audio);dest=ctx.createMediaStreamDestination();source.connect(ctx.destination);source.connect(dest);}
  if(fileURL)URL.revokeObjectURL(fileURL);fileURL=URL.createObjectURL(file);audio.src=fileURL;
  const bytes=await file.arrayBuffer(),buffer=await ctx.decodeAudioData(bytes);const result=await analyse(buffer,token);if(token!==loadToken)return;
  track=result;$("play").disabled=false;status("Ready · "+track.hits.length+" detected events");$("seek").max=track.duration;
 }catch(e){if(token===loadToken){status("Audio analysis failed: "+e.message);$("play").disabled=true;}}
}
function binary(h,t){let a=0,b=h.length;while(a<b){let m=(a+b)>>1;if(h[m].t<t)a=m+1;else b=m;}return a;}
function readScore(t){
 events.fill(0);spectrum.fill(0);
 if(track&&!preview){
  const f=Math.min(track.data.length/8-1,Math.max(0,t*track.rate)),i=Math.floor(f),j=Math.min(i+1,track.data.length/8-1);
  for(let k=0;k<8;k++)spectrum[k]=track.data[i*8+k]*(1-(f-i))+track.data[j*8+k]*(f-i);
  const h=track.hits,end=binary(h,t+.0001);let n=0;
  for(let j=end-1;j>=0&&n<12;j--){const e=h[j],age=t-e.t;if(age>1.5)break;events.set([Math.max(0,age),e.k,e.dir,Math.min(1.5,e.amp*cfg.sensitivity)],n++*4);}
 }else if(preview){
  // Silent rehearsal score; not presented as real music analysis.
  const beat=.47;for(let k=0;k<8;k++)spectrum[k]=.27+.13*Math.sin(t*.7+k*.9);
  let n=0;for(let k=0;k<3;k++){const d=k===2?beat*.5:beat*2,offset=k===1?beat:0;let e=Math.floor((t-offset)/d)*d+offset;for(let j=0;j<4&&n<12;j++,e-=d){if(e<0||t-e>1.5)break;events.set([t-e,k,Math.floor(e/beat)%2?1:-1,k===2?.38:.85],n++*4);}}
 }
 let phrase=0;for(let k=0;k<8;k++)phrase+=spectrum[k]/8;return phrase;
}
function frame(ms){
 const dt=Math.min(.05,Math.max(0,last?(ms-last)/1000:1/60));last=ms;
 if(!paused&&preview)previewTime+=dt;const t=preview?previewTime:audio.currentTime||0;
 const phrase=readScore(t),cycle=12,section=Math.floor(t/cycle);let m=section%6,next=(section+1)%6,blend=Math.min(1,Math.max(0,(t%cycle-(cycle-1.8))/1.8));
 if(track&&!preview&&track.sections.length){const idx=Math.max(0,binary(track.sections,t+.00001)-1),a=track.sections[idx],b=track.sections[idx+1];m=a.mode;next=b?b.mode:m;blend=b?Math.min(1,Math.max(0,(t-b.t+1.4)/1.4)):0;}
 if(selected>=0){m=next=selected;blend=0;}
 gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);gl.bindVertexArray(vao);
 const values={...cfg,time:t,seed,mode:m,nextMode:next,transition:blend*blend*(3-2*blend),phrase,density:Math.round(cfg.density)};
 for(const [k,v] of Object.entries(values))if(loc[k]!=null)gl.uniform1f(loc[k],v);
 gl.uniform2f(loc.resolution,canvas.width,canvas.height);gl.uniform2f(loc.orbit,cfg.orbitX,cfg.orbitY);gl.uniform4fv(loc["events[0]"],events);gl.uniform4fv(loc["spectrum[0]"],spectrum);
 gl.drawArraysInstanced(gl.TRIANGLES,0,6,Math.round(cfg.density)*100*6);
 if(frameCount++%12===0){$("clock").textContent=fmt(t);$("scoreName").textContent=["Aperture","Interference","Weave","Tomography","Sequence","Moiré"][m];if(track&&!preview)$("seek").value=t;$("count").textContent=(Math.round(cfg.density)*600).toLocaleString("en-GB")+" emitters";$("fps").textContent=Math.round(1/Math.max(dt,.001))+" fps";for(let k=0;k<3;k++){let x=0;for(let i=0;i<12;i++)if(events[i*4+1]===k)x=Math.max(x,events[i*4+3]*Math.exp(-events[i*4]*8));$("meter"+k).style.width=Math.min(100,x*100)+"%";}}
 raf=requestAnimationFrame(frame);
}
function fmt(t){return Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");}
for(const k of Object.keys(cfg)){const el=$(k);if(!el)continue;el.addEventListener("input",()=>{cfg[k]=+el.value;$(k+"Out").textContent=Number(cfg[k]).toFixed(k==="density"?0:2);});}
$("file").addEventListener("change",e=>load(e.target.files[0]));
$("play").onclick=async()=>{if(!track)return;preview=false;paused=false;try{await ctx.resume();await audio.play();status("Playing · time-indexed score");}catch(e){status(e.message);}};
$("pause").onclick=()=>{audio.pause();paused=true;status("Paused");};
$("preview").onclick=()=>{audio.pause();preview=true;paused=false;previewTime=0;status("Silent rehearsal · synthetic rhythm");};
$("seek").oninput=e=>{if(track)audio.currentTime=+e.target.value;};
$("mode").onchange=e=>selected=+e.target.value;
$("ratio").onchange=e=>{ratio=e.target.value;resize();};$("res").onchange=e=>{res=+e.target.value;resize();};
$("safeToggle").onchange=e=>cfg.safe=e.target.checked?1:0;
$("seed").onclick=()=>{seed=Math.floor(Math.random()*100000);};
$("fullscreen").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $("workspace").requestFullscreen();}catch(e){status("Fullscreen unavailable on this browser");}};
$("still").onclick=()=>canvas.toBlob(b=>{if(b)save(b,"light-score-"+Date.now()+".png");},"image/png");
function save(blob,name){const a=document.createElement("a"),u=URL.createObjectURL(blob);a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),3000);}
$("record").onclick=()=>{
 if(recording){rec.stop();return;}
 try{const stream=canvas.captureStream(60);if(dest&&!preview)for(const tr of dest.stream.getAudioTracks())stream.addTrack(tr);const mime=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/mp4"].find(x=>MediaRecorder.isTypeSupported(x));rec=new MediaRecorder(stream,mime?{mimeType:mime,videoBitsPerSecond:16000000}:{videoBitsPerSecond:16000000});chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};rec.onstop=()=>{recording=false;$("record").textContent="Record";save(new Blob(chunks,{type:rec.mimeType}),"light-score-"+Date.now()+(rec.mimeType.includes("mp4")?".mp4":".webm"));for(const tr of stream.getVideoTracks())tr.stop();resize();};rec.start(250);recording=true;$("record").textContent="Stop recording";status("Recording · actual frame rate device dependent");}catch(e){status("Capture unavailable: "+e.message);}
};
let drag=null;canvas.addEventListener("pointerdown",e=>{drag=[e.clientX,e.clientY,cfg.orbitX,cfg.orbitY];canvas.setPointerCapture(e.pointerId);});canvas.addEventListener("pointermove",e=>{if(!drag)return;cfg.orbitX=Math.max(-.8,Math.min(.8,drag[2]+(e.clientX-drag[0])*.003));cfg.orbitY=Math.max(-.55,Math.min(.55,drag[3]+(e.clientY-drag[1])*.003));});for(const ev of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(ev,()=>drag=null);
$("front").onclick=()=>{cfg.orbitX=cfg.orbitY=0;};
new ResizeObserver(resize).observe(stage);
audio.addEventListener("ended",()=>{paused=true;status("Track ended");});
try{init();status("Silent rehearsal · upload your music");}catch(e){status("Renderer error: "+e.message);$("error").textContent=e.message;$("error").hidden=false;}
