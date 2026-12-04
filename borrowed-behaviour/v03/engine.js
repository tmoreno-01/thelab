(()=>{"use strict";
const $=id=>document.getElementById(id),canvas=$("film"),stage=$("stage"),status=$("status"),video=document.createElement("video");
video.muted=true;video.playsInline=true;video.loop=true;video.preload="auto";video.crossOrigin="anonymous";
const base=new URL(".",document.currentScript.src),sources=[new URL("media/crossing.mp4",base).href,"https://upload.wikimedia.org/wikipedia/commons/5/53/Shibuya_Crossing%2C_Tokyo%2C_Japan_%28video%29.webm"];
const gl=canvas.getContext("webgl2",{alpha:false,antialias:false,powerPreference:"high-performance"});
if(!gl){status.textContent="WebGL2 is required for this study.";return;}
const mobile=matchMedia("(pointer:coarse)").matches,W=mobile?640:960,H=W*9/16,N=mobile?40:56,HZ=16,GX=14,GY=9,G=GX*GY;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),smooth=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x);};
let seed=0;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const grab=document.createElement("canvas");grab.width=W;grab.height=H;const gc=grab.getContext("2d",{alpha:false});
const probe=document.createElement("canvas");probe.width=GX*4;probe.height=GY*4;const pc=probe.getContext("2d",{alpha:false,willReadFrequently:true});
let previous=null,energy=new Float32Array(G),cells=[],field=new Uint8Array(G*4),head=-1,filled=0,elapsed=0,last=0,lastCapture=-Infinity,acc=0,paused=false,original=false,ready=false,failed=false,sourceIndex=0,lastVideoTime=-1,strength=1;
const V=["#version 300 es","out vec2 uv;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}"].join("\n");
const F=[
"#version 300 es",
"precision highp float;precision highp sampler2DArray;in vec2 uv;out vec4 frag;uniform sampler2DArray history;uniform sampler2D state;uniform sampler2D live;uniform float head,count,capacity,amount,original;uniform vec2 grid;",
"float hash(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453123);}",
"vec3 past(float age,vec2 p){age=clamp(age,0.,count-1.);float a=floor(age);float u=fract(age);float l0=mod(head-a+capacity,capacity),l1=mod(head-min(a+1.,count-1.)+capacity,capacity);return mix(texture(history,vec3(p,l0)).rgb,texture(history,vec3(p,l1)).rgb,u);}",
"void main(){vec2 p=clamp(uv,0.,1.);vec3 now=texture(live,p).rgb;if(original>.5||count<5.||amount<.01){frag=vec4(now,1.);return;}",
"vec2 q=p*grid,base=floor(q);float d0=99.,d1=99.;vec2 id=base,id2=base;",
"for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 c=base+vec2(float(x),float(y));if(any(lessThan(c,vec2(0.)))||any(greaterThanEqual(c,grid)))continue;vec2 site=c+.5+.35*vec2(hash(c+17.)-.5,hash(c+51.)-.5);float d=length(q-site);if(d<d0){d1=d0;id2=id;d0=d;id=c;}else if(d<d1){d1=d;id2=c;}}",
"vec4 s=texelFetch(state,ivec2(id),0),s2=texelFetch(state,ivec2(id2),0);float mode=floor(s.r*255.+.5),age=s.g*255.,weight=s.b;",
"vec3 old=past(age,p);float a=weight*amount;vec3 col=mix(now,old,a);",
"float edge=1.-smoothstep(0.,.13,d1-d0);if(edge>.001){vec3 other=mix(now,past(s2.g*255.,p),s2.b*amount);col=mix(col,other,.5*edge);}",
"frag=vec4(col,1.);}"
].join("\n");
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
let prog;try{prog=gl.createProgram();gl.attachShader(prog,shader(gl.VERTEX_SHADER,V));gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,F));gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));}catch(e){status.textContent="Compositor unavailable: "+e.message;return;}
gl.bindVertexArray(gl.createVertexArray());gl.useProgram(prog);const loc={};for(const k of ["history","state","live","head","count","capacity","amount","original","grid"])loc[k]=gl.getUniformLocation(prog,k);
const history=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,history);gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.RGBA8,W,H,N);
for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D_ARRAY,k,v);
function tex(unit,w,h){const a=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,a);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,unit===1?gl.NEAREST:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,unit===1?gl.NEAREST:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);return a;}
const state=tex(1,GX,GY),live=tex(2,1,1);gl.uniform1i(loc.history,0);gl.uniform1i(loc.state,1);gl.uniform1i(loc.live,2);gl.uniform1f(loc.capacity,N);gl.uniform2f(loc.grid,GX,GY);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
function reset(){seed=(Math.random()*4294967296)>>>0;elapsed=0;acc=0;head=-1;filled=0;lastCapture=-Infinity;previous=null;energy.fill(0);field.fill(0);cells=Array.from({length:G},()=>({mode:0,age:0,alpha:0,life:0,origin:0,period:1.4,phase:0,lineage:0,start:0}));gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,state);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,GX,GY,gl.RGBA,gl.UNSIGNED_BYTE,field);}
reset();
function activate(c,mode,from){c.mode=mode;c.life=3+7*rnd();c.origin=8+rnd()*Math.max(1,N-32);c.period=1.1+1.1*rnd();c.phase=rnd();c.lineage=1+Math.floor(rnd()*250);c.start=elapsed;if(from){c.origin=clamp(from.origin+(rnd()-.5)*3,5,N-10);c.period=from.period;c.phase=from.phase;c.lineage=from.lineage;c.start=from.start;}}
const near=Array.from({length:G},(_,i)=>{const x=i%GX,y=Math.floor(i/GX),out=[];if(x)out.push(i-1);if(x<GX-1)out.push(i+1);if(y)out.push(i-GX);if(y<GY-1)out.push(i+GX);return out;});
function observe(){pc.drawImage(video,0,0,probe.width,probe.height);const data=pc.getImageData(0,0,probe.width,probe.height).data;if(previous){for(let y=0;y<GY;y++)for(let x=0;x<GX;x++){let e=0;for(let j=0;j<4;j++)for(let i=0;i<4;i++){const p=((y*4+j)*probe.width+x*4+i)*4;e+=(Math.abs(data[p]-previous[p])+Math.abs(data[p+1]-previous[p+1])+Math.abs(data[p+2]-previous[p+2]))/765;}const k=y*GX+x;energy[k]=energy[k]*.66+clamp(e/16*8,0,1)*.34;}}previous=new Uint8ClampedArray(data);}
function evolve(dt){const growth=smooth(1.5,7,elapsed),pressure=.5+.5*growth,snapshot=cells.map(c=>({...c}));for(let i=0;i<G;i++){const c=cells[i],motion=energy[i],active=near[i].filter(j=>snapshot[j].mode&&snapshot[j].life>.6);if(c.mode===0&&filled>12){if(active.length&&rnd()<dt*(.26+motion*2.3)*pressure*active.length*.75){const a=snapshot[active[Math.floor(rnd()*active.length)]];activate(c,rnd()<.12?1+Math.floor(rnd()*3):a.mode,a);}else if(rnd()<dt*(.012+motion*.22)*pressure){activate(c,1+Math.floor(rnd()*3));}}else if(c.mode){c.life-=dt*(.85+motion*.15);if(active.some(j=>snapshot[j].lineage===c.lineage))c.life+=dt*.12;if(c.life<=0)c.mode=0;}c.alpha+=((c.mode?1:0)-c.alpha)*Math.min(1,dt*4);const wave=((elapsed-c.start)/c.period+c.phase)%1;let desired=c.age;if(c.mode===1)desired=c.origin+wave*17;if(c.mode===2)desired=c.origin+(wave<.85?wave*c.period*HZ:0);if(c.mode===3)desired=c.origin+(wave<.5?wave*2:2-wave*2)*22;desired=clamp(desired,0,Math.max(0,filled-1));c.age+=(desired-c.age)*Math.min(1,dt*(c.mode===2?20:12));const z=i*4;field[z]=c.mode;field[z+1]=Math.round(clamp(c.age,0,255));field[z+2]=Math.round(clamp(c.alpha*growth,0,1)*255);field[z+3]=c.lineage;}gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,state);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,GX,GY,gl.RGBA,gl.UNSIGNED_BYTE,field);}
function capture(now){if(video.readyState<2||video.paused||video.currentTime===lastVideoTime)return;lastVideoTime=video.currentTime;try{gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,live);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);if(now-lastCapture>=1000/HZ-2){gc.drawImage(video,0,0,W,H);head=(head+1)%N;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,history);gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,head,W,H,1,gl.RGBA,gl.UNSIGNED_BYTE,grab);filled=Math.min(N,filled+1);lastCapture=now;observe();}if(!ready){ready=true;status.hidden=true;$("play").disabled=false;}}catch(e){failed=true;status.hidden=false;status.textContent="Video sampling is blocked. Choose a local crossing clip below.";video.pause();}}
function resize(){const r=stage.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,mobile?1.25:1.6),w=Math.min(mobile?960:1920,Math.round(r.width*d));canvas.width=Math.max(2,w);canvas.height=Math.max(2,Math.round(w*9/16));gl.viewport(0,0,canvas.width,canvas.height);}
new ResizeObserver(resize).observe(stage);resize();
function frame(now){requestAnimationFrame(frame);if(document.hidden||failed)return;const dt=last?Math.min(.075,(now-last)/1000):0;last=now;if(!paused&&video.readyState>=2){capture(now);if(ready&&!video.paused){elapsed+=dt;acc+=dt;while(acc>=.1){evolve(.1);acc-=.1;}}}if(!ready)return;gl.useProgram(prog);gl.uniform1f(loc.head,Math.max(0,head));gl.uniform1f(loc.count,filled);gl.uniform1f(loc.amount,strength);gl.uniform1f(loc.original,original?1:0);gl.drawArrays(gl.TRIANGLES,0,3);}
function play(){video.play().catch(()=>{if(!ready&&!failed){status.hidden=false;status.textContent="Tap Play to begin.";}$("play").disabled=false;});}
function loadSource(){video.src=sources[sourceIndex];video.load();play();}
video.addEventListener("error",()=>{if(sourceIndex+1<sources.length){sourceIndex++;loadSource();}else{failed=true;status.hidden=false;status.textContent="Crossing footage unavailable. Choose a local video below.";}});
video.addEventListener("playing",()=>{paused=false;$("play").textContent="Pause";});
$("play").onclick=()=>{if(paused||video.paused){paused=false;play();}else{paused=true;video.pause();$("play").textContent="Play";}};
$("reset").onclick=()=>{reset();lastVideoTime=-1;};
$("compare").onclick=()=>{original=!original;$("compare").textContent=original?"Show experiment":"Original footage";};
$("strength").oninput=e=>strength=Number(e.target.value);
$("full").onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else if(stage.requestFullscreen)stage.requestFullscreen();else stage.webkitRequestFullscreen?.();};
let objectUrl=null;$("file").onchange=e=>{const f=e.target.files[0];if(!f)return;if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(f);failed=false;ready=false;sourceIndex=sources.length;video.src=objectUrl;reset();lastVideoTime=-1;status.hidden=false;status.textContent="Reading local footage";video.load();play();};
document.addEventListener("visibilitychange",()=>{last=0;if(document.hidden)video.pause();else if(!paused&&!failed)play();});
canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();failed=true;video.pause();status.hidden=false;status.textContent="Graphics context lost. Refresh to restart.";});
loadSource();requestAnimationFrame(frame);
})();