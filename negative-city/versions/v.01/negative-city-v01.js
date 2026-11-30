
"use strict";
const $=id=>document.getElementById(id),c=$("film"),g=c.getContext("2d",{alpha:false}),audio=$("audio");
const photos=[{"city":"MANHATTAN","url":"https://upload.wikimedia.org/wikipedia/commons/1/13/Lower_Manhattan_Aerial.JPG","credit":"Ibagli · public domain","source":"https://commons.wikimedia.org/wiki/File:Lower_Manhattan_Aerial.JPG"},{"city":"HONG KONG","url":"https://upload.wikimedia.org/wikipedia/commons/e/e9/Gfp-china-hong-kong-city-skyscrapers.jpg","credit":"Yinan Chen · public domain","source":"https://commons.wikimedia.org/wiki/File:Gfp-china-hong-kong-city-skyscrapers.jpg"},{"city":"NEW YORK","url":"https://upload.wikimedia.org/wikipedia/commons/7/76/City_buildings_and_rooftops_viewed_from_above%2C_New_York_City.jpg","credit":"Z3lvs · CC0","source":"https://commons.wikimedia.org/wiki/File:City_buildings_and_rooftops_viewed_from_above,_New_York_City.jpg"},{"city":"MANHATTAN / 1975","url":"https://upload.wikimedia.org/wikipedia/commons/3/3c/Photograph_shows_skyscrapers_of_the_New_York_City_skyline.jpg","credit":"Thomas J. O'Halloran / Library of Congress · public domain","source":"https://commons.wikimedia.org/wiki/File:Photograph_shows_skyscrapers_of_the_New_York_City_skyline.jpg"}],assets=[],cfg={detail:1,cut:1,depth:1,mono:.82,zoom:1};
let ctx,source,analyser,dest,track=null,objectURL=null,token=0,ready=false,raf=0,mode=-1,previewTime=0,last=0,preview=true,running=true,recording=false,rec,ratio="16:9",res=1080,seed=37,dragDepth=0,manualPhotos=[],liveBands=new Float32Array(8),livePeaks=new Float32Array(8).fill(.01),lastBeat=0,beatSerial=0,liveEvents=[],liveSpectrum=null,liveTime=-1;
const status=t=>$("status").textContent=t,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)},hash=(n)=>{let x=Math.imul((n|0)^seed,0x45d9f3b);x=Math.imul(x^(x>>>16),0x45d9f3b);return ((x^(x>>>16))>>>0)/4294967296;};
function fit(){if(recording)return;const a=ratio==="9:16"?9/16:ratio==="1:1"?1:16/9,w=a>=1?res*a:res,h=a>=1?res:res/a,k=Math.min(1,3840/Math.max(w,h));c.width=Math.round(w*k/2)*2;c.height=Math.round(h*k/2)*2;c.style.aspectRatio=c.width+"/"+c.height;$("dimensions").textContent=c.width+" × "+c.height;}
function image(url,anonymous=true){return new Promise((resolve,reject)=>{const im=new Image();if(anonymous)im.crossOrigin="anonymous";im.onload=()=>resolve(im);im.onerror=reject;im.src=url;});}
async function loadPhotos(){await Promise.all(photos.map(async (p,i)=>{try{const im=await image(p.url);assets[i]={...p,im};}catch(e){try{const im=await image(p.url,false);assets[i]={...p,im,unclean:true};}catch(_){assets[i]=null;}}}));ready=assets.some(Boolean);status(ready?"City imagery ready · select Play soundtrack":"Could not load remote photography. Add your own city images.");}
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;}}for(let len=2;len<=n;len<<=1){let a=-2*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a);for(let i=0;i<n;i+=len){let ur=1,ui=0;for(let j=0;j<len/2;j++){let x=i+j,y=x+len/2,r=re[y]*ur-im[y]*ui,v=re[y]*ui+im[y]*ur;re[y]=re[x]-r;im[y]=im[x]-v;re[x]+=r;im[x]+=v;let t=ur*wr-ui*wi;ui=ur*wi+ui*wr;ur=t;}}}}
async function analyse(b,id){
 const sr=b.sampleRate,hop=Math.round(sr/100),rate=sr/hop,N=1024,step=Math.max(1,Math.round(sr/16000)),hz=sr/step/N,n=Math.ceil(b.length/hop),a=b.getChannelData(0),d=b.numberOfChannels>1?b.getChannelData(1):a,re=new Float64Array(N),im=new Float64Array(N),win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(i*2*Math.PI/(N-1))),edges=[30,90,180,400,950,2300,4500,7000,10000],prev=new Float32Array(8),peak=new Float32Array(8).fill(.002),data=new Float32Array(n*8),flux=new Float32Array(n*3);
 for(let f=0;f<n;f++){if(id!==token)throw Error("superseded");for(let j=0;j<N;j++){let k=f*hop+(j-N/2)*step;re[j]=k>=0&&k<a.length?(a[k]+d[k])*.5*win[j]:0;im[j]=0;}fft(re,im);const fl=[];for(let j=0;j<8;j++){let sum=0,count=0;for(let k=Math.max(1,Math.ceil(edges[j]/hz));k<Math.min(N/2,Math.ceil(edges[j+1]/hz));k++){sum+=re[k]*re[k]+im[k]*im[k];count++;}const v=Math.sqrt(sum/Math.max(1,count))/N;peak[j]=Math.max(.002,v,peak[j]*.9996);data[f*8+j]=clamp(Math.sqrt(v/peak[j])*.7+Math.sqrt(v/.04)*.3);const log=Math.log1p(v*2500);fl[j]=Math.max(0,log-prev[j]);prev[j]=log;}
 flux[f*3]=fl[0]*.75+fl[1]*.25;flux[f*3+1]=fl[2]*.2+fl[3]*.3+fl[4]*.32+fl[5]*.18;flux[f*3+2]=fl[5]*.18+fl[6]*.37+fl[7]*.45;
 if(f%250===0){status("Analysing soundtrack "+Math.floor(100*f/n)+"%");await new Promise(r=>setTimeout(r,0));}}
 const events=[],mean=[.035,.035,.035],dev=[.025,.025,.025],last=[-10,-10,-10];let beat=0;
 for(let f=1;f<n-1;f++)for(let k=0;k<3;k++){const v=flux[f*3+k],delta=v-mean[k],th=mean[k]+Math.max(.06,dev[k]*(k===2?1.5:2)),t=f/rate;if(v>th&&v>=flux[(f-1)*3+k]&&v>flux[(f+1)*3+k]&&t-last[k]>(k===0?.20:k===1?.16:.085)){events.push({t,k,amp:clamp(.3+(v-th)*1.7,.2,1),index:k===0?++beat:beat});last[k]=t;}mean[k]+=.015*delta;dev[k]+=.025*(Math.abs(delta)-dev[k]);}
 return {rate,data,events,duration:b.duration};
}
async function setupAudio(){if(ctx)return;ctx=new (window.AudioContext||window.webkitAudioContext)();source=ctx.createMediaElementSource(audio);analyser=ctx.createAnalyser();analyser.fftSize=2048;analyser.smoothingTimeConstant=.45;source.connect(analyser);analyser.connect(ctx.destination);dest=ctx.createMediaStreamDestination();analyser.connect(dest);liveSpectrum=new Float32Array(analyser.frequencyBinCount);}
async function loadAudio(file){
 const id=++token;audio.pause();await setupAudio();await ctx.resume();if(objectURL)URL.revokeObjectURL(objectURL);objectURL=null;track=null;liveEvents=[];liveTime=-1;beatSerial=0;
 try{let bytes;if(file){bytes=await file.arrayBuffer();}else{status("Fetching licensed soundtrack…");const r=await fetch("https://upload.wikimedia.org/wikipedia/commons/a/ab/In_a_Heartbeat_%28ISRC_USUAN1100197%29.mp3");if(!r.ok)throw Error("MP3 server returned "+r.status);bytes=await r.arrayBuffer();}
 if(id!==token)return;objectURL=URL.createObjectURL(file||new Blob([bytes],{type:"audio/mpeg"}));audio.src=objectURL;preview=false;running=false;track=await analyse(await ctx.decodeAudioData(bytes.slice(0)),id);if(id!==token)return;
 $("seek").max=track.duration;status("Ready · "+track.events.length+" detected audio events");$("soundtrack").textContent=file?file.name:"In a Heartbeat — Kevin MacLeod";$("play").textContent="Play";await audio.play().catch(()=>{});running=!audio.paused;
 }catch(e){if(id!==token)return;status("Track unavailable: "+e.message+". Download the track or choose a local MP3.");preview=true;running=true;}
}
function binary(arr,t){let a=0,b=arr.length;while(a<b){let m=(a+b)>>1;if(arr[m].t<=t)a=m+1;else b=m;}return a;}
function score(t){
 let bands=new Float32Array(8),ev=[],beat=0,latest=0;
 if(track&&!preview){let f=Math.min(track.data.length/8-1,t*track.rate),i=Math.max(0,Math.floor(f)),j=Math.min(i+1,track.data.length/8-1);for(let k=0;k<8;k++)bands[k]=track.data[i*8+k]*(1-f+i)+track.data[j*8+k]*(f-i);let end=binary(track.events,t);for(let j=end-1;j>=0;j--){const e=track.events[j];if(!beat&&e.k===0){beat=e.index;latest=e.t;}if(t-e.t<1.5)ev.push(e);if(beat&&t-e.t>=1.5)break;}}
 else if(!preview&&analyser){analyser.getFloatFrequencyData(liveSpectrum);const edges=[30,90,180,400,950,2300,4500,7000,10000],hz=ctx.sampleRate/analyser.fftSize;for(let k=0;k<8;k++){let a=0,n=0;for(let j=Math.max(1,Math.floor(edges[k]/hz));j<Math.min(liveSpectrum.length,Math.ceil(edges[k+1]/hz));j++){a+=Math.pow(10,liveSpectrum[j]/20);n++;}a/=Math.max(1,n);livePeaks[k]=Math.max(.01,a,livePeaks[k]*.999);bands[k]=clamp(a/livePeaks[k]);}if(t!==liveTime){if(bands[0]-liveBands[0]>.12&&t-lastBeat>.22){lastBeat=t;liveEvents.push({t,k:0,amp:bands[0],index:++beatSerial});}liveBands.set(bands);liveTime=t;}liveEvents=liveEvents.filter(e=>t-e.t<1.5);ev=liveEvents;beat=beatSerial;latest=lastBeat;}
 else{const step=.5;beat=Math.floor(t/step)+1;latest=(beat-1)*step;for(let k=0;k<8;k++)bands[k]=.27+.16*Math.sin(t*.81+k);for(let k=0;k<3;k++){let d=k===2?.25:k===1?1:.5,offset=k===1?.5:0,at=Math.floor((t-offset)/d)*d+offset;if(at>=0)ev.push({t:at,k,amp:k===0?.85:.52});}}
 const response=[0,0,0];for(const e of ev){response[e.k]=Math.max(response[e.k],e.amp*Math.exp(-(t-e.t)*[5.5,9,17][e.k]));}return{bands,ev,beat,latest,k:response[0],s:response[1],h:response[2]};
}
function clipPoly(poly){g.beginPath();poly.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.clip();}
function sample(im,sx,sy,sw,sh,dx,dy,dw,dh){const W=im.naturalWidth,H=im.naturalHeight;let x=clamp(sx,0,1),y=clamp(sy,0,1);sw=Math.min(sw,1-x);sh=Math.min(sh,1-y);if(sw>0&&sh>0)g.drawImage(im,x*W,y*H,sw*W,sh*H,dx,dy,dw,dh);}
function cutout(p,asset,x,y,w,h,shape,key,t,S,shift=0){
 if(!asset)return;const im=asset.im,beat=S.k*cfg.cut,sn=S.s*cfg.cut;
 g.save();g.translate(x,y);
 // Every fragment has a hard architectural silhouette rather than a framed rectangle.
 let points;
 if(shape===0)points=[[-.5,-.20],[-.34,-.20],[-.34,-.50],[-.08,-.50],[-.08,-.32],[.12,-.32],[.12,-.45],[.40,-.45],[.40,-.15],[.5,-.15],[.5,.50],[-.5,.50]];
 else if(shape===1)points=[[-.5,-.5],[.23,-.5],[.5,-.23],[.5,.37],[.08,.5],[-.5,.5],[-.5,.14],[-.36,.14],[-.36,-.17],[-.5,-.17]];
 else if(shape===2)points=[[-.5,-.50],[.5,-.50],[.5,-.15],[.23,-.15],[.23,.50],[-.17,.50],[-.17,.15],[-.5,.15]];
 else points=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]];
 clipPoly(points.map(([a,b])=>[a*w,b*h]));
 const cropW=.32+.32*hash(key+31),cropH=Math.min(.94,cropW*im.naturalWidth/im.naturalHeight*h/w);
 const sx=clamp(.08+.39*hash(key+4)+.035*Math.sin(t*.17+key),0,1-cropW),sy=clamp(.16+.22*hash(key+9)+.019*Math.cos(t*.24+key),0,1-cropH);
 g.filter="grayscale("+Math.round(cfg.mono*100)+"%) contrast("+ (1.16+.15*hash(key+8)) +") brightness("+(.69+.18*hash(key+7)+beat*.12)+")";
 sample(im,sx,sy,cropW,cropH,-w*.5,-h*.5,w,h);
 // Discrete strips preserve photographic texture and expose different spatial offsets on percussion.
 const n=Math.max(4,Math.round((8+12*hash(key+1))*cfg.detail));
 for(let j=0;j<n;j++){let yy=-h/2+j*h/n,hh=h/n+.5;const pulse=Math.exp(-Math.pow((j/n)-(.15+(.72*((t-S.latest)*1.8%1))),2)*28)*beat;const dx=(hash(key*83+j*7)-.5)*w*(.026+.16*pulse+sn*.09)*cfg.depth;const black=(hash(key*19+j*23)<.12+sn*.16);
 if(black){g.filter="none";g.fillStyle="#000";g.fillRect(-w*.5,yy,w,hh*.35);continue;}sample(im,clamp(sx+dx/w*cropW,0,1-cropW),sy+j/n*cropH,cropW,cropH/n,-w*.5+dx,yy,w,hh);}
 g.filter="none";if(S.h>.22&&hash(key+77)>.4){g.globalAlpha=S.h*.4;g.fillStyle="#d6e1dd";g.fillRect(-w*.5,h*(hash(key+3)-.5),w*.6,Math.max(1,h*.004));}
 g.restore();
}
function render(t){
 const W=c.width,H=c.height,U=Math.min(W,H),S=score(t),available=manualPhotos.length?manualPhotos:assets.filter(Boolean);g.setTransform(1,0,0,1,0,0);g.fillStyle="#000";g.fillRect(0,0,W,H);
 if(!available.length){g.fillStyle="#888";g.font=Math.max(12,U*.018)+"px Arial";g.textAlign="center";g.fillText("Loading city imagery / add local photographs",W/2,H/2);return;}
 // Deliberate edit grammar: a phrase selects a shot type; kick advances the architectural composition.
 const group=Math.floor(S.beat/8),shot=mode>=0?mode:group%5,beatIndex=Math.floor(S.beat/2),key=group*173+seed;
 const phase=clamp((t-S.latest)*2.2),settle=1-Math.exp(-phase*5),push=S.k*cfg.cut*cfg.depth;
 const cx=W/2,cy=H/2,aspect=W/H,unit=U*cfg.zoom*(aspect<1?.83:1);
 g.save();g.translate(cx,cy);g.scale(1+push*.045,1+push*.045);g.translate(-cx,-cy);
 const A=i=>available[(i+group)%available.length];
 if(shot===0){ // skyline assembled from a few broad, deeply separated buildings
  const count=5;for(let i=0;i<count;i++){const p=i-2,ww=unit*(.23+.13*hash(key+i)),hh=unit*(.40+.30*hash(key+i+90));cutout(0,A(i),cx+p*unit*.26+Math.sin(t*.24+i)*unit*.018+p*push*unit*.025,cy+(hash(key+i*17)-.5)*unit*.16,ww,hh,0,key+i*7,t,S);}
 }else if(shot===1){ // aerial cruciform / plan cuts
  const arr=[[-.38,-.19,.47,.28,1],[-.06,.02,.26,.65,2],[.32,.09,.51,.24,1],[.30,-.24,.25,.29,0],[-.35,.29,.26,.19,3]];
  arr.forEach(([x,y,w,h,s],i)=>cutout(0,A(i),cx+(x+push*x*.12)*unit,cy+(y+push*y*.12)*unit,w*unit,h*unit,s,key+i*19,t,S));
 }else if(shot===2){ // thin tall slits and large gaps: one facade becomes a graphic instrument
  const n=9;for(let i=0;i<n;i++){const x=(i-4)*.135,hh=.30+.49*hash(key+i*11),yy=(hash(key+i*13)-.5)*.22;cutout(0,A(i%2),cx+x*unit*(1+.14*push),cy+yy*unit,.082*unit,hh*unit,0,key+i*37,t,S);}
 }else if(shot===3){ // two dense city fragments counterbalance a tiny peripheral cut
  cutout(0,A(0),cx-unit*.25,cy-unit*.04,unit*.65,unit*.58,1,key,t,S);cutout(0,A(1),cx+unit*.31+push*unit*.08,cy+unit*.12,unit*.42,unit*.40,2,key+29,t,S);cutout(0,A(2),cx+unit*.50,cy-unit*.30,unit*.13,unit*.18,3,key+53,t,S);
 }else{ // discontinuous architectural mosaic with persistent hard black negative space
  for(let i=0;i<14;i++){let x=(i%7-3)*.16,y=(Math.floor(i/7)-.5)*.32;let a=hash(key+i*11);if(a<.16)continue;cutout(0,A(i),cx+(x+push*.025*Math.sign(x))*unit,cy+y*unit+(hash(key+i*21)-.5)*unit*.12,unit*(.115+.035*a),unit*(.23+.15*a),i%3,key+i*53,t,S);}
 }
 g.restore();
 $("shot").textContent=["SKYLINE","SECTION","SLITS","COUNTERPOINT","MOSAIC"][shot];$("clock").textContent=Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");if(!preview)$("seek").value=t;
}
function frame(ms){const dt=Math.min(.05,last?(ms-last)/1000:1/60);last=ms;if(preview&&running)previewTime+=dt;const t=preview?previewTime:audio.currentTime||0;render(t);raf=requestAnimationFrame(frame);}
$("play").onclick=async()=>{if(!track){await loadAudio(null);return;}preview=false;await ctx.resume();await audio.play().catch(e=>status(e.message));running=!audio.paused;};
$("pause").onclick=()=>{audio.pause();running=false;status("Paused");};
$("preview").onclick=()=>{audio.pause();preview=true;running=true;previewTime=0;status("Silent rehearsal — synthetic timing");};
$("file").onchange=e=>{if(e.target.files[0])loadAudio(e.target.files[0]);};
$("photos").onchange=async e=>{manualPhotos=[];for(const file of e.target.files){const url=URL.createObjectURL(file);try{const im=await image(url);manualPhotos.push({im,city:file.name});}catch(_){}URL.revokeObjectURL(url);}status(manualPhotos.length+" local photographs loaded");};
$("seek").oninput=e=>{if(!preview)audio.currentTime=+e.target.value;};
$("mode").onchange=e=>mode=+e.target.value;$("ratio").onchange=e=>{ratio=e.target.value;fit();};$("res").onchange=e=>{res=+e.target.value;fit();};
for(const k of Object.keys(cfg))$(k).oninput=e=>{cfg[k]=+e.target.value;$(k+"Out").textContent=cfg[k].toFixed(2);};
$("seed").onclick=()=>{seed=Math.floor(Math.random()*1e6);};
$("full").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $("stage").requestFullscreen();}catch(_){status("Fullscreen not available");}};
function save(b,n){const a=document.createElement("a"),url=URL.createObjectURL(b);a.href=url;a.download=n;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
$("record").onclick=()=>{if(recording){rec.stop();return;}try{const stream=c.captureStream(60);if(dest&&!preview)dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));const mime=["video/mp4","video/webm;codecs=vp9,opus","video/webm"].find(t=>MediaRecorder.isTypeSupported(t));rec=new MediaRecorder(stream,mime?{mimeType:mime,videoBitsPerSecond:20000000}:{videoBitsPerSecond:20000000});const chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};rec.onstop=()=>{recording=false;$("record").textContent="Record";save(new Blob(chunks,{type:rec.mimeType}),"negative-city-"+Date.now()+(rec.mimeType.includes("mp4")?".mp4":".webm"));stream.getVideoTracks().forEach(t=>t.stop());fit();};rec.start(250);recording=true;$("record").textContent="Stop recording";}catch(e){status("Capture unavailable: "+e.message+" — use local photos if remote images restrict capture.");}};
$("still").onclick=()=>{try{c.toBlob(b=>{if(b)save(b,"negative-city.png");},"image/png");}catch(e){status("Still capture unavailable: "+e.message);}};
audio.addEventListener("ended",()=>{running=false;status("Track ended");});
fit();loadPhotos();raf=requestAnimationFrame(frame);
