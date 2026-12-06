import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import {clamp,hash,bounds,cellKey,pose} from './core.js';
const $=id=>document.getElementById(id),v=id=>+$(id).value;
const canvas=$('view'),state=window.structuralDriftState={ready:false,frames:0,error:null};
let app,device,camera,parts=[],assets=[],urls=[],ready=false,loading=false,playing=false,time=0,seed=73,sourceName='',lastFile=null,az=.66,el=.22,zoom=4.6,panX=0,panY=0,drag=null,original=false;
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
async function split(file){
 const h=await header(file),o=h.offsets,chunk=Math.max(1,Math.floor(8*1024*1024/h.stride)),sampleStep=Math.max(1,Math.floor(h.count/65000)),sample=[];
 const read=(dv,k)=>[dv.getFloat32(k+o.x,true),dv.getFloat32(k+o.y,true),dv.getFloat32(k+o.z,true)];
 for(let i=0;i<h.count;i+=chunk){const n=Math.min(chunk,h.count-i),d=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer());for(let j=(sampleStep-i%sampleStep)%sampleStep;j<n;j+=sampleStep){const p=read(d,j*h.stride);if(p.every(Number.isFinite))sample.push(p)}status('Measuring capture '+Math.round(100*(i+n)/h.count)+'%')}
 const b=bounds(sample),grid=v('grid'),limit=v('quality'),step=Math.max(1,Math.ceil(h.count/limit)),groups=new Map(),logR=Math.log(b.r);
 // Retain original binary records, including spherical harmonics and quaternion data.
 // Only centres and log-scales are normalized to a common artistic coordinate system.
 let kept=0,rejected=0;
 for(let i=0;i<h.count;i+=chunk){
 const n=Math.min(chunk,h.count-i),raw=new Uint8Array(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer()),d=new DataView(raw.buffer),local=new Map();
 for(let j=(step-i%step)%step;j<n;j+=step){const k=j*h.stride,p=read(d,k);if(!p.every((x,a)=>Number.isFinite(x)&&x>=b.lo[a]&&x<=b.hi[a])){rejected++;continue}
 const key=cellKey(p,b,grid);let g=groups.get(key);if(!g){g={key,n:0,sum:[0,0,0],rgb:[0,0,0],chunks:[]};groups.set(key,g)}
 const q=p.map((x,a)=>(x-b.c[a])/b.r);for(let a=0;a<3;a++){g.sum[a]+=q[a];g.rgb[a]+=clamp(.5+.2820947918*d.getFloat32(k+o['f_dc_'+a],true));d.setFloat32(k+o[['x','y','z'][a]],q[a],true);const sc=k+o['scale_'+a];d.setFloat32(sc,clamp(d.getFloat32(sc,true)-logR,-18,2),true)}
 g.n++;kept++;let list=local.get(key);if(!list){list=[];local.set(key,list)}list.push(j);
 }
 for(const [key,indices] of local){const out=new Uint8Array(indices.length*h.stride);for(let j=0;j<indices.length;j++)out.set(raw.subarray(indices[j]*h.stride,(indices[j]+1)*h.stride),j*h.stride);groups.get(key).chunks.push(out)}
 status('Separating real Gaussian cells '+Math.round(100*(i+n)/h.count)+'%');
 }
 if(!kept||!groups.size)throw Error('No usable Gaussian cells');
 // Very small cells remain with their nearest populated neighbour, avoiding tiny GPU assets.
 const all=[...groups.values()];let large=all.filter(g=>g.n>=24);if(!large.length)large=[all.sort((a,b)=>b.n-a.n)[0]];
 for(const g of all){if(large.includes(g))continue;const p=g.sum.map(x=>x/g.n);let near=large[0],best=Infinity;for(const a of large){const d=Math.hypot(...a.sum.map((x,j)=>x/a.n-p[j]));if(d<best){best=d;near=a}}near.chunks.push(...g.chunks);for(let j=0;j<3;j++){near.sum[j]+=g.sum[j];near.rgb[j]+=g.rgb[j]}near.n+=g.n}
 const max=Math.max(...large.map(g=>g.n));large.sort((a,b)=>a.key.localeCompare(b.key));
 const result=large.map((g,id)=>{const p=g.sum.map(x=>x/g.n),tint=g.rgb.map(x=>x/g.n),hdr='ply\nformat binary_little_endian 1.0\nelement vertex '+g.n+'\n'+h.names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return {p,tint,id,mass:g.n/max,n:g.n,blob:new Blob([hdr,...g.chunks],{type:'application/octet-stream'})}});
 return {cells:result,source:h.count,kept,rejected,grid};
}
function dispose(){ready=false;playing=false;state.ready=false;app?.destroy();app=null;parts=[];assets=[];for(const url of urls)URL.revokeObjectURL(url);urls=[];device=null;camera=null;}
async function init(){
 device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1440,960);device.maxPixelRatio=1;
 camera=new pc.Entity('Orbit camera');camera.addComponent('camera',{clearColor:new pc.Color(.018,.019,.024),nearClip:.01,farClip:80,fov:39,gammaCorrection:pc.GAMMA_NONE,toneMapping:pc.TONEMAP_NONE});app.root.addChild(camera);resize();viewCamera();app.start();
}
async function assetFor(c){const url=URL.createObjectURL(c.blob);urls.push(url);const asset=new pc.Asset('Structural cell '+c.id,'gsplat',{url,filename:'cell-'+c.id+'.ply'});assets.push(asset);await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',e=>reject(Error(String(e))));app.assets.add(asset);app.assets.load(asset)});c.blob=null;return asset}
function entityFor(asset,c,name){const pivot=new pc.Entity(name),child=new pc.Entity(name+' data');child.addComponent('gsplat',{asset,unified:true});pivot.addChild(child);child.setLocalPosition(-c.p[0],-c.p[1],-c.p[2]);pivot.setPosition(...c.p);app.root.addChild(pivot);return pivot}
function viewCamera(){if(!camera)return;const fov=v('fov'),r=zoom*(v('autoOrbit')?1:1),a=az+(v('autoOrbit')?time*.016:0),y=clamp(el,-1.48,1.48);const target=new pc.Vec3(panX,panY,0);camera.setPosition(panX+r*Math.cos(y)*Math.sin(a),panY-r*Math.sin(y),r*Math.cos(y)*Math.cos(a));camera.lookAt(target,new pc.Vec3(0,-1,0));camera.camera.fov=fov;const bg=v('background');camera.camera.clearColor=new pc.Color(bg,bg,bg*1.06)}
function options(){return {seed,mode:v('mode'),spread:v('spread'),cohesion:v('cohesion'),memory:v('memory'),rotation:v('rotation'),scale:v('scale'),stretch:v('stretch'),lift:v('lift')}}
function apply(node,a){node.setPosition(...a.pos);node.setEulerAngles(...a.rot);node.setLocalScale(...a.scale)}
function grade(){const mode=v('grade'),contrast=v('contrast'),brightness=v('brightness'),sat=v('saturation'),looks=['','saturate(.65) sepia(.10) hue-rotate(12deg)','saturate(.20) sepia(.18)','grayscale(1)','saturate(1.35)'];return looks[mode]+' contrast('+contrast+') brightness('+brightness+') saturate('+sat+')'}
function frame(){if(!ready)return;const o=options(),e=v('echo');for(const p of parts){const a=original?{pos:p.p,rot:[0,0,0],scale:[1,1,1]}:pose(p,time,o);apply(p.node,a);if(p.echo){p.echo.enabled=!original&&e>.01;if(p.echo.enabled){const b=pose(p,time-1.8-e*4,o);b.pos=b.pos.map((q,j)=>a.pos[j]+(q-a.pos[j])*e);b.scale=b.scale.map(s=>s*(.65+.30*e));apply(p.echo,b)}}}viewCamera();canvas.style.filter=grade();$('clock').textContent=time.toFixed(2)+' s · seed '+seed;state.frames++;state.time=time;state.seed=seed;}
async function load(file){
 if(loading)return;loading=true;lastFile=file;sourceName=file.name||'diagnostic';$('file').disabled=$('demo').disabled=$('rebuild').disabled=true;for(const k of ['play','save','random','original'])$(k).disabled=true;
 try{dispose();$('prompt').hidden=false;canvas.hidden=true;const data=await split(file);status('Creating GPU renderer…');canvas.hidden=false;await init();
 for(const c of data.cells){const asset=await assetFor(c),node=entityFor(asset,c,'Cell '+c.id);const part={...c,node,echo:null};if(hash(c.id+41)<.20){part.echo=entityFor(asset,c,'Delayed cell '+c.id);part.echo.enabled=false}parts.push(part);status('Loading structural cells '+parts.length+' / '+data.cells.length)}
 if(!parts.length)throw Error('No renderable Gaussian data');ready=true;original=false;playing=true;time=16;az=.66;el=.22;zoom=4.6;panX=panY=0;$('prompt').hidden=true;$('play').textContent='Pause';$('original').textContent='Original layout';for(const k of ['play','save','random','original','rebuild'])$(k).disabled=false;Object.assign(state,{ready:true,source:data.source,kept:data.kept,rejected:data.rejected,cells:parts.length});status(data.kept.toLocaleString()+' retained Gaussians / '+parts.length+' independently moving cells · local processing. '+data.rejected.toLocaleString()+' sampled outliers omitted.');
 app.on('update',dt=>{if(ready){if(playing&&!original)time+=Math.min(.05,dt)*v('speed');frame()}});frame();
 }catch(e){dispose();state.error=e.message;status('Load failed: '+e.message);console.error(e);canvas.hidden=true;$('prompt').hidden=false}finally{loading=false;$('file').disabled=$('demo').disabled=false;$('rebuild').disabled=!lastFile}
}
function resize(){const [w,h]=$('aspect').value.split(':').map(Number),width=v('resolution');$('stage').style.aspectRatio=w+'/'+h;canvas.style.setProperty('--ratio',w/h);if(app)app.resizeCanvas(width,Math.round(width*h/w))}
function toggle(){playing=!playing;$('play').textContent=playing?'Pause':'Play'}
function still(){if(!ready)return;playing=false;$('play').textContent='Play';frame();const done=()=>{app.off('postrender',done);const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const ctx=out.getContext('2d');if('filter' in ctx)ctx.filter=grade();ctx.drawImage(canvas,0,0);out.toBlob(blob=>{if(!blob){status('PNG export failed');return}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='structural-drift-'+seed+'-'+time.toFixed(2)+'s.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)},'image/png')};app.on('postrender',done)}
function diagnostic(){
 const names=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'],rows=[];
 for(let k=0;k<32000;k++){const a=hash(k*3+2)*Math.PI*2,b=hash(k*3+3)*2-1,r=.65+.24*Math.cos(a*4+b*7),x=Math.cos(a)*r,y=b*.9,z=Math.sin(a)*r;const tint=[.42+.35*Math.sin(a*2),.37+.30*Math.cos(a+b*4),.46+.31*Math.sin(a*3+b)];rows.push(x,y,z,...tint.map(c=>(c-.5)/.2820947918),3.2,Math.log(.018),Math.log(.011),Math.log(.021),1,0,0,0)}
 const h='ply\nformat binary_little_endian 1.0\nelement vertex '+rows.length/names.length+'\n'+names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return new File([h,new Float32Array(rows)],'synthetic-diagnostic.ply');
}
$('file').onchange=()=>{if($('file').files[0])load($('file').files[0])};$('demo').onclick=()=>load(diagnostic());$('rebuild').onclick=()=>{if(lastFile)load(lastFile)};$('play').onclick=toggle;$('save').onclick=still;$('random').onclick=()=>{seed=Math.floor(Math.random()*1000000);time=16+hash(seed)*90;original=false;$('original').textContent='Original layout';frame()};$('original').onclick=()=>{original=!original;$('original').textContent=original?'Abstract layout':'Original layout';frame()};$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();
$('reset').onclick=()=>{for(const el of document.querySelectorAll('input[type=range]')){el.value=el.defaultValue;el.dispatchEvent(new Event('input'))}$('mode').value='0';$('grade').value='0';az=.66;el=.22;zoom=4.6;panX=panY=0;time=16;seed=73;original=false;$('original').textContent='Original layout';frame()};
$('aspect').onchange=$('resolution').onchange=resize;resize();
canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2};canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(drag.pan){panX-=dx*.003*zoom;panY-=dy*.003*zoom}else{az-=dx*.008;el=clamp(el+dy*.008,-1.48,1.48)}viewCamera()});for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>drag=null);canvas.addEventListener('contextmenu',e=>e.preventDefault());canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(e.deltaY*.001),.5,18);viewCamera()},{passive:false});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();playing=false;status('GPU context lost. Reload with fewer cells or lower Gaussian limit.');state.error='context lost'});document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){playing=false;$('play').textContent='Play'}});
window.addEventListener('keydown',e=>{if(!ready||['INPUT','SELECT','BUTTON','TEXTAREA'].includes(document.activeElement?.tagName))return;if(e.code==='Space'){e.preventDefault();toggle()}if(e.key.toLowerCase()==='s')still()});
for(const el of document.querySelectorAll('input[type=range]')){const out=el.parentElement.querySelector('output'),update=()=>{if(out)out.textContent=Number(el.value).toFixed(2)};el.addEventListener('input',update);update()}
