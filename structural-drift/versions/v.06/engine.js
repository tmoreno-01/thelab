import {clamp,hash,bounds} from './core.js';
import {vertex,fragment} from './render.js';
function gcd(a,b){while(b){let c=a%b;a=b;b=c}return a}
function permutation(seed,count){const n=Math.max(1,count);let a=1+((seed>>>0)%127);while(gcd(a,n)!==1)a=a%127+1;return [a,((Math.imul(seed,1664525)+1013904223)>>>0)%n]}
function zoomAround(cx,cy,z,next,x,y){const a=.5/next;return [Math.max(a,Math.min(1-a,cx+(x-.5)*(1/z-1/next))),Math.max(a,Math.min(1-a,cy+(y-.5)*(1/z-1/next)))]}
function partition(data,grid=64,maxMembers=48){
 const n=data.length/14,keys=new Uint32Array(n),order=new Uint32Array(n);
 for(let i=0;i<n;i++){const k=i*14;let key=0;for(let j=0;j<3;j++)key=key*grid+Math.max(0,Math.min(grid-1,Math.floor((data[k+j]+1.12)/2.24*grid)));keys[i]=key;order[i]=i;}
 order.sort((a,b)=>keys[a]-keys[b]||a-b);
 const groups=[];
 for(let i=0;i<n;){let end=i+1;while(end<n&&keys[order[end]]===keys[order[i]]&&end-i<maxMembers)end++;
 const p=[0,0,0];let radius=0;
 for(let j=i;j<end;j++)for(let a=0;a<3;a++)p[a]+=data[order[j]*14+a]/(end-i);
 for(let j=i;j<end;j++){const k=order[j]*14,dx=data[k]-p[0],dy=data[k+1]-p[1],dz=data[k+2]-p[2],sc=Math.min(.04,Math.max(data[k+7],data[k+8],data[k+9]));radius=Math.max(radius,Math.hypot(dx,dy,dz)+sc*1.8);}
 groups.push({start:i,end,p,radius:Math.max(radius,1e-6),key:keys[order[i]]});i=end;}
 // Shuffle whole coherent fragments, not individual Gaussian records.
 let x=0x36a1f923;for(let j=groups.length-1;j>0;j--){x^=x<<13;x^=x>>>17;x^=x<<5;const k=(x>>>0)%(j+1);[groups[j],groups[k]]=[groups[k],groups[j]];}
 const out=new Float32Array(n*20);let kOut=0;
 for(let id=0;id<groups.length;id++){const g=groups[id];for(let i=g.start;i<g.end;i++){const k=order[i]*14;out.set(data.subarray(k,k+14),kOut);out.set([...g.p,g.radius,id,g.end-g.start],kOut+14);kOut+=20;}}
 return {data:out,groups:groups.length,count:n,maxMembers};
}
const $=id=>document.getElementById(id),v=id=>+$(id).value,canvas=$('view'),state=window.structuralDriftState={ready:false,frames:0,error:null};
let gl,program,vao,buffer,uniforms={},count=0,groupCount=0,sourceCount=0,fill=1,coverageCheck=0,ready=false,loading=false,playing=false,time=16,seed=73,lastFile,az=.66,el=.22,zoom=4.6,panX=0,panY=0,drag=null,original=false,last=0,dirty=true,viewZoom=1,viewX=.5,viewY=.5,perm=[1,0],pointers=new Map(),pinch=null;
const status=s=>$('status').textContent=s;
async function header(file){
 const bytes=new Uint8Array(await file.slice(0,65536).arrayBuffer()),txt=new TextDecoder().decode(bytes),m=/end_header\r?\n/.exec(txt);
 if(!m)throw Error('PLY header missing');const off=m.index+m[0].length,h=txt.slice(0,off);
 if(!/format binary_little_endian 1.0/.test(h))throw Error('Use an uncompressed binary little-endian Gaussian PLY, not a compressed PLY or point-cloud-only file.');
 const vertex=/element vertex (\d+)\r?\n([\s\S]*?)(?=element |end_header)/.exec(h);
 if(!vertex||/element (?!vertex )/.test(h))throw Error('Expected vertex-only Gaussian PLY');
 const props=[...vertex[2].matchAll(/^property (\w+) (\w+)\r?$/gm)];if(!props.length||props.some(p=>!['float','float32'].includes(p[1])))throw Error('Expected float Gaussian properties');
 const names=props.map(p=>p[2]),required=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 if(!required.every(n=>names.includes(n)))throw Error('This PLY does not contain Gaussian colour, opacity, scale and rotation.');
 const count=+vertex[1],stride=names.length*4;if(!count||off+count*stride>file.size)throw Error('Incomplete PLY');
 const offsets=Object.fromEntries(names.map((n,i)=>[n,i*4]));return {count,stride,off,names,offsets};
}

async function readFile(file){
 const h=await header(file),o=h.offsets,chunk=Math.max(1,Math.floor(8*1024*1024/h.stride)),sample=[],ss=Math.max(1,Math.floor(h.count/65000)),pAt=(d,k)=>[d.getFloat32(k+o.x,true),d.getFloat32(k+o.y,true),d.getFloat32(k+o.z,true)];
 for(let i=0;i<h.count;i+=chunk){const n=Math.min(chunk,h.count-i),d=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer());for(let j=(ss-i%ss)%ss;j<n;j+=ss){const p=pAt(d,j*h.stride);if(p.every(Number.isFinite))sample.push(p)}status('Measuring source '+Math.round(100*(i+n)/h.count)+'%')}
 const b=bounds(sample),step=Math.max(1,Math.ceil(h.count/v('quality'))),out=new Float32Array(Math.ceil(h.count/step)*14);let kOut=0,rejected=0;
 for(let i=0;i<h.count;i+=chunk){const n=Math.min(chunk,h.count-i),d=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer());
 for(let j=(step-i%step)%step;j<n;j+=step){const k=j*h.stride,p=pAt(d,k),get=n=>d.getFloat32(k+o[n],true),rgb=[0,1,2].map(a=>get('f_dc_'+a)),sc=[0,1,2].map(a=>get('scale_'+a)),q=[1,2,3,0].map(a=>get('rot_'+a)),opacity=get('opacity');if(![...p,...rgb,...sc,...q,opacity].every(Number.isFinite)||!p.every((x,a)=>x>=b.lo[a]&&x<=b.hi[a])){rejected++;continue}
 const norm=Math.hypot(...q);out.set([...p.map((x,a)=>(x-b.c[a])/b.r),...rgb.map(x=>clamp(.5+.2820947918*x)),1/(1+Math.exp(-clamp(opacity,-30,30))),...sc.map(x=>clamp(Math.exp(clamp(x,-40,40))/b.r,1e-6,.3)),...(norm>1e-8?q.map(x=>x/norm):[0,0,0,1])],kOut);kOut+=14;}
 status('Reading original Gaussian records '+Math.round(100*(i+n)/h.count)+'%');}
 if(!kOut)throw Error('No valid records');return {data:out.subarray(0,kOut),source:h.count,count:kOut/14,rejected};
}
function compile(kind,src){const s=gl.createShader(kind);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error('Shader compilation: '+log)}return s}
function setup(data){
 gl??=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});if(!gl)throw Error('WebGL2 unavailable');
 if(!program){const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment);program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Shader link: '+gl.getProgramInfoLog(program));gl.deleteShader(vs);gl.deleteShader(fs);for(const n of ['Eye','Right','Up','Forward','Resolution','Fov','Time','Seed','Grid','Spread','Cohesion','Memory','Rotation','Scale','Stretch','Lift','Echo','Chaos','Size','Opacity','Mode','Original','Pulse','Coverage','Layer','Count','Smear','GroupCount','Fill','Sharpness','ViewCenter','ViewZoom','Permutation','Randomness','Extremes','Regions'])uniforms[n]=gl.getUniformLocation(program,'u'+n);}
 if(buffer)gl.deleteBuffer(buffer);if(vao)gl.deleteVertexArray(vao);vao=gl.createVertexArray();buffer=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);if(gl.getError()!==gl.NO_ERROR)throw Error('GPU buffer allocation failed; try lower density.');
 for(const [loc,n,offset] of [[0,3,0],[1,4,12],[2,3,28],[3,4,40],[4,4,56],[5,2,72]]){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,80,offset);gl.vertexAttribDivisor(loc,1)}gl.bindVertexArray(null);
 gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);resize();
}
function grade(){const mode=v('grade'),looks=['','saturate(.65) sepia(.10) hue-rotate(12deg)','saturate(.20) sepia(.18)','grayscale(1)','saturate(1.35)'];return looks[mode]+' contrast('+v('contrast')+') brightness('+v('brightness')+') saturate('+v('saturation')+')'}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
function norm(a){const d=Math.hypot(...a)||1;return a.map(x=>x/d)}
function cameraBasis(){const a=az+(v('autoOrbit')?time*.016:0),y=clamp(el,-1.48,1.48),target=[panX,panY,0],eye=[panX+zoom*Math.cos(y)*Math.sin(a),panY-zoom*Math.sin(y),zoom*Math.cos(y)*Math.cos(a)],forward=norm(target.map((x,i)=>x-eye[i])),right=norm(cross(forward,[0,-1,0])),up=norm(cross(right,forward));return {eye,right,up,forward}}
function frame(){if(!ready||!gl||gl.isContextLost())return;const bg=v('background');gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(original?bg:0.,original?bg:0.,original?bg*1.06:0.,original?1.:0.);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);gl.bindVertexArray(vao);const cam=cameraBasis();for(const [k,a] of Object.entries(cam))gl.uniform3fv(uniforms[k[0].toUpperCase()+k.slice(1)],a);gl.uniform2f(uniforms.Resolution,canvas.width,canvas.height);gl.uniform2f(uniforms.ViewCenter,viewX,viewY);gl.uniform2f(uniforms.Permutation,perm[0],perm[1]);
 const vals={Fov:v('fov')*Math.PI/180,Time:time,Seed:seed%10000,Grid:v('grid'),Spread:v('spread'),Cohesion:v('cohesion'),Memory:v('memory'),Rotation:v('rotation'),Scale:v('scale'),Stretch:v('stretch'),Lift:v('lift'),Echo:v('echo'),Chaos:v('chaos'),Size:v('size'),Opacity:v('opacity'),Mode:v('mode'),Original:original?1:0,Pulse:v('pulse'),Coverage:v('coverage'),Layer:0,Count:count,Smear:v('smear'),GroupCount:groupCount,Fill:fill,Sharpness:v('sharpness'),ViewZoom:viewZoom,Randomness:v('randomness'),Extremes:v('extremes'),Regions:v('regions')};for(const [k,x] of Object.entries(vals))gl.uniform1f(uniforms[k],x);
 gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);gl.bindVertexArray(null);canvas.style.filter=grade();$('clock').textContent=time.toFixed(2)+' s · seed '+seed;dirty=false;if(!original&&performance.now()-coverageCheck>1800){coverageCheck=performance.now();measureCoverage();}state.frames++;state.time=time;state.seed=seed;state.fullFrame=!original;state.view={zoom:viewZoom,x:viewX,y:viewY};}
function measureCoverage(){
 // Sparse sampling of the alpha channel, not colour: black source fragments count as material.
 // No fill texture: increase actual fragment overlap if gaps remain.
 let filled=0,total=0;const px=new Uint8Array(4);
 for(let y=1;y<9;y++)for(let x=1;x<13;x++){gl.readPixels(Math.floor(canvas.width*x/13),Math.floor(canvas.height*y/9),1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);filled+=px[3]>=245?1:0;total++;}
 const ratio=filled/total;state.coverage=ratio;state.groups=groupCount;
 if(viewZoom===1&&v('coverage')>.5&&ratio<.94&&fill<1.45){fill=Math.min(1.45,fill*1.07);dirty=true;}
 $('coverageReadout').textContent=Math.round(ratio*100)+'% dense alpha coverage · '+fill.toFixed(2)+'× overlap';
}
function tick(now){const dt=Math.min(.05,(now-last)/1000||0);last=now;if(ready){if(playing&&!original){time+=dt*v('speed');dirty=true}if(dirty)frame()}requestAnimationFrame(tick)}
async function load(file){if(loading)return;loading=true;ready=false;playing=false;lastFile=file;state.ready=false;state.error=null;canvas.hidden=true;$('prompt').hidden=false;$('file').disabled=$('demo').disabled=$('rebuild').disabled=true;for(const k of ['play','save','random','original'])$(k).disabled=true;
 try{const d=await readFile(file);status('Grouping adjacent source Gaussians…');await new Promise(r=>requestAnimationFrame(r));const grouped=partition(d.data,v('grid'),v('members'));count=grouped.count;groupCount=grouped.groups;perm=permutation(seed,groupCount);resetView();sourceCount=d.source;fill=1;coverageCheck=0;canvas.hidden=false;setup(grouped.data);ready=true;original=false;playing=true;time=16;az=.66;el=.22;zoom=4.6;panX=panY=0;$('prompt').hidden=true;$('play').textContent='Pause';$('original').textContent='Original layout';for(const k of ['play','save','random','original','rebuild'])$(k).disabled=false;Object.assign(state,{ready:true,count,source:sourceCount,rejected:d.rejected});status(count.toLocaleString()+' real Gaussians / '+groupCount.toLocaleString()+' source fragments · evolving scale and regional drift · no generated background · '+d.rejected.toLocaleString()+' sampled outliers omitted');frame()}
 catch(e){ready=false;state.error=e.message;canvas.hidden=true;$('prompt').hidden=false;status('Load failed: '+e.message);console.error(e)}finally{loading=false;$('file').disabled=$('demo').disabled=false;$('rebuild').disabled=!lastFile}}
function resize(){const [w,h]=document.fullscreenElement===$('stage')?[window.innerWidth,window.innerHeight]:$('aspect').value.split(':').map(Number),width=v('resolution');$('stage').style.aspectRatio=w+'/'+h;canvas.style.setProperty('--ratio',w/h);canvas.width=width;canvas.height=Math.round(width*h/w);dirty=true}
function toggle(){playing=!playing;$('play').textContent=playing?'Pause':'Play';dirty=true}
function still(){if(!ready)return;playing=false;$('play').textContent='Play';frame();const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext('2d');if('filter' in ctx)ctx.filter=grade();ctx.drawImage(canvas,0,0);out.toBlob(blob=>{if(!blob){status('PNG export failed');return}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='structural-drift-v06-'+seed+'-'+time.toFixed(2)+'s.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)},'image/png')}
function diagnostic(){
 const names=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'],rows=[];
 for(let k=0;k<32000;k++){const a=hash(k*3+2)*Math.PI*2,b=hash(k*3+3)*2-1,r=.65+.24*Math.cos(a*4+b*7),x=Math.cos(a)*r,y=b*.9,z=Math.sin(a)*r;const tint=[.42+.35*Math.sin(a*2),.37+.30*Math.cos(a+b*4),.46+.31*Math.sin(a*3+b)];rows.push(x,y,z,...tint.map(c=>(c-.5)/.2820947918),3.2,Math.log(.018),Math.log(.011),Math.log(.021),1,0,0,0)}
 const h='ply\nformat binary_little_endian 1.0\nelement vertex '+rows.length/names.length+'\n'+names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return new File([h,new Float32Array(rows)],'synthetic-diagnostic.ply');
}

$('file').onchange=()=>{if($('file').files[0])load($('file').files[0])};$('demo').onclick=()=>load(diagnostic());$('rebuild').onclick=()=>{if(lastFile)load(lastFile)};$('play').onclick=toggle;$('save').onclick=still;$('random').onclick=newSeed;$('resetView').onclick=()=>{resetView();az=.66;el=.22;zoom=4.6;panX=panY=0;dirty=true};$('viewZoom').addEventListener('input',()=>setViewZoom(v('viewZoom'),.5,.5));$('original').onclick=()=>{original=!original;$('original').textContent=original?'Abstract layout':'Original layout';dirty=true};$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();
$('reset').onclick=()=>{for(const el of document.querySelectorAll('input[type=range]')){el.value=el.defaultValue;el.dispatchEvent(new Event('input'))}$('mode').value='0';$('grade').value='0';$('grid').value='64';az=.66;el=.22;zoom=4.6;panX=panY=0;time=16;seed=73;perm=permutation(seed,groupCount);resetView();original=false;fill=1;coverageCheck=0;$('original').textContent='Original layout';dirty=true};
$('aspect').onchange=$('resolution').onchange=resize;document.addEventListener('fullscreenchange',resize);window.addEventListener('resize',()=>{if(document.fullscreenElement===$('stage'))resize()});resize();
function syncView(){const a=.5/viewZoom;viewX=clamp(viewX,a,1-a);viewY=clamp(viewY,a,1-a);$('viewZoom').value=String(viewZoom);$('zoomReadout').textContent=viewZoom.toFixed(2)+'×';dirty=true}
function resetView(){viewZoom=1;viewX=viewY=.5;syncView()}
function setViewZoom(next,x,y){next=clamp(next,1,16);[viewX,viewY]=zoomAround(viewX,viewY,viewZoom,next,x,y);viewZoom=next;syncView()}
function canvasPoint(x,y){const r=canvas.getBoundingClientRect();return [clamp((x-r.left)/Math.max(1,r.width)),clamp(1-(y-r.top)/Math.max(1,r.height))]}
function newSeed(){let next;do{next=crypto.getRandomValues(new Uint32Array(1))[0]%1000000}while(next===seed);seed=next;perm=permutation(seed,groupCount);time=16+hash(seed)*90;original=false;fill=1;coverageCheck=0;$('original').textContent='Original layout';dirty=true}
canvas.addEventListener('pointerdown',e=>{pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2};if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),x:(a.x+b.x)/2,y:(a.y+b.y)/2}}});
canvas.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const r=canvas.getBoundingClientRect();
 if(pointers.size===2&&pinch&&!original){const [a,b]=[...pointers.values()],d=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),x=(a.x+b.x)/2,y=(a.y+b.y)/2;const [px,py]=canvasPoint(pinch.x,pinch.y);setViewZoom(viewZoom*d/pinch.dist,px,py);viewX-=(x-pinch.x)/Math.max(1,r.width)/viewZoom;viewY+=(y-pinch.y)/Math.max(1,r.height)/viewZoom;syncView();pinch={dist:d,x,y};return}
 if(!drag||pointers.size!==1)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(!original){viewX-=dx/Math.max(1,r.width)/viewZoom;viewY+=dy/Math.max(1,r.height)/viewZoom;syncView()}else if(drag.pan){panX-=dx*.003*zoom;panY-=dy*.003*zoom}else{az-=dx*.008;el=clamp(el+dy*.008,-1.48,1.48)}dirty=true});
for(const n of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(n,e=>{pointers.delete(e.pointerId);pinch=null;const a=[...pointers.values()][0];drag=a?{...a,pan:false}:null});
canvas.addEventListener('contextmenu',e=>e.preventDefault());canvas.addEventListener('wheel',e=>{e.preventDefault();if(original){zoom=clamp(zoom*Math.exp(e.deltaY*.001),.5,18);dirty=true}else{const [x,y]=canvasPoint(e.clientX,e.clientY);setViewZoom(viewZoom*Math.exp(-e.deltaY*.0015),x,y)}},{passive:false});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;playing=false;status('GPU context lost. Reload with lower Gaussian density.');state.error='context lost'});document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){playing=false;$('play').textContent='Play'}});window.addEventListener('keydown',e=>{if(!ready||['INPUT','SELECT','BUTTON','TEXTAREA'].includes(document.activeElement?.tagName))return;if(e.code==='Space'){e.preventDefault();toggle()}if(e.key.toLowerCase()==='s')still()});
for(const el of document.querySelectorAll('input[type=range],select')){const out=el.parentElement.querySelector('output'),update=()=>{if(out)out.textContent=Number(el.value).toFixed(2);dirty=true};el.addEventListener('input',update);el.addEventListener('change',update);update()}requestAnimationFrame(tick);
