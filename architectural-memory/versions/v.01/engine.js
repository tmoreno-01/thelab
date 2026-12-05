import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import {clamp,smooth,hash,corridor,regionKey,chooseRegions,transform} from './memory.js';
const $=id=>document.getElementById(id),value=id=>+$ (id).value, V=(x,y,z)=>new pc.Vec3(x,y,z);
const D=54, canvas=$('view');let app,device,cam,parts=[],assets=[],urls=[],ready=false,playing=false,t=0,epoch=0,audio=null,voices=[],master=null,loading=false;
const status=s=>$('status').textContent=s;
window.architecturalMemoryState={ready:false,regions:0,frames:0,error:null};
async function header(file){
 const bytes=new Uint8Array(await file.slice(0,65536).arrayBuffer()),txt=new TextDecoder().decode(bytes),match=/end_header\r?\n/.exec(txt);
 if(!match)throw Error('PLY header not found');const off=match.index+match[0].length,h=txt.slice(0,off);
 if(!/format binary_little_endian 1.0/.test(h))throw Error('Use an uncompressed binary little-endian Gaussian PLY.');
 const vertex=/element vertex (\d+)\r?\n([\s\S]*?)(?=element |end_header)/.exec(h);if(!vertex)throw Error('No vertex element');
 const props=[...vertex[2].matchAll(/^property (\w+) (\w+)\r?$/gm)];if(!props.length||props.some(p=>p[1]!=='float'&&p[1]!=='float32'))throw Error('This version requires float Gaussian PLY properties.');
 if(!['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'].every(k=>props.some(p=>p[2]===k)))throw Error('Not an uncompressed 3D Gaussian splat.');
 if(/element (?!vertex )/.test(h))throw Error('Only vertex-only Gaussian PLYs are supported.');
 const names=props.map(p=>p[2]),stride=names.length*4,count=+vertex[1];if(!count||off+stride*count>file.size)throw Error('Incomplete Gaussian data');
 return {off,count,names,stride,xyz:['x','y','z'].map(k=>names.indexOf(k)*4)};
}
const position=(dv,o,h)=>h.xyz.map(k=>dv.getFloat32(o+k,true));
async function split(file){
 const h=await header(file),quality=+$('quality').value,step=Math.max(1,Math.ceil(h.count/quality)),sample=[],chunks=Math.max(1,Math.floor(8*1024*1024/h.stride));
 // First pass samples the occupied architectural cells. Keep original Gaussian rows, not points or screen crops.
 for(let i=0;i<h.count;i+=chunks){const n=Math.min(chunks,h.count-i),dv=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer()),ss=Math.max(1,Math.floor(h.count/60000));for(let j=(ss-i%ss)%ss;j<n;j+=ss)sample.push(position(dv,j*h.stride,h));status('Measuring scene / '+Math.round((i+n)/h.count*100)+'%');}
 const regions=chooseRegions(sample);if(!regions.length)throw Error('No wall patches detected. v.01 is calibrated to the original Freeman Alley coordinate system.');
 const keyMap=new Map(regions.map(r=>[r.key,r.id])),groups=Array.from({length:regions.length+1},()=>({count:0,parts:[]}));
 // Second pass partitions records. The base and moving regions are mutually exclusive.
 for(let i=0;i<h.count;i+=chunks){const n=Math.min(chunks,h.count-i),raw=new Uint8Array(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer()),dv=new DataView(raw.buffer),ids=new Uint8Array(n),counts=new Uint32Array(groups.length);ids.fill(255);
 for(let j=(step-i%step)%step;j<n;j+=step){const p=position(dv,j*h.stride,h),id=keyMap.get(regionKey(...p))||0;ids[j]=id;counts[id]++}
 const buffers=Array.from(counts,n=>new Uint8Array(n*h.stride)),cursor=new Uint32Array(groups.length);
 for(let j=0;j<n;j++){const id=ids[j];if(id===255)continue;buffers[id].set(raw.subarray(j*h.stride,(j+1)*h.stride),cursor[id]);cursor[id]+=h.stride}
 for(let j=0;j<groups.length;j++){if(counts[j]){groups[j].parts.push(buffers[j]);groups[j].count+=counts[j]}}
 status('Separating captured geometry / '+Math.round((i+n)/h.count*100)+'%');
 }
 const files=groups.map(g=>{if(!g.count)return null;const hdr='ply\nformat binary_little_endian 1.0\nelement vertex '+g.count+'\n'+h.names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return new Blob([hdr,...g.parts],{type:'application/octet-stream'})});
 return {regions,files,count:groups.reduce((a,g)=>a+g.count,0),original:h.count};
}
async function init(){
 device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1440,480);device.maxPixelRatio=1;app.resizeCanvas(1440,480);
 cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:new pc.Color(.035,.035,.04),nearClip:.008,farClip:60,fov:42,gammaCorrection:pc.GAMMA_NONE,toneMapping:pc.TONEMAP_NONE});app.root.addChild(cam);camera(0);app.start();
}
async function assetFor(blob,id){const url=URL.createObjectURL(blob);urls.push(url);const asset=new pc.Asset('Memory '+id,'gsplat',{url,filename:'region-'+id+'.ply'});assets.push(asset);await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',e=>reject(Error(String(e))));app.assets.add(asset);app.assets.load(asset)});return asset}
function entity(asset,p,name){const pivot=new pc.Entity(name),splat=new pc.Entity(name+' Gaussian data');splat.addComponent('gsplat',{asset,unified:true});pivot.addChild(splat);splat.setLocalPosition(-p[0],-p[1],-p[2]);pivot.setPosition(...p);app.root.addChild(pivot);return pivot}
function camera(time){if(!cam)return;const z=2.9-5*time/D,[cx,gy]=corridor(z),[tx]=corridor(z-1.6),x=value('cameraX'),h=value('height'),pan=value('pan')*Math.PI/180,pitch=value('pitch')*Math.PI/180;cam.setPosition(cx+x,gy-h,z);cam.lookAt(V(tx+x+Math.tan(pan)*1.6,gy-h+Math.tan(pitch)*1.6,z-1.6),V(0,-1,0));cam.camera.fov=value('fov')}
function pose(node,r,a){node.setPosition(r.p[0]+a.d[0],r.p[1]+a.d[1],r.p[2]+a.d[2]);node.setEulerAngles(...a.rot);node.setLocalScale(...a.s)}
function frame(time){
 camera(time);const strength=value('strength'),speed=value('speed'),complexity=value('complexity'),echo=value('echo');let active=0,ghosts=0;
 for(const p of parts){const r=p.region,a=transform(r,time,0,strength,speed,complexity);pose(p.main,r,a);if(a.e>.08)active++;
 for(let i=0;i<p.echoes.length;i++){const n=p.echoes[i],lag=(i+1)*(.55+.9*r.seed),b=transform(r,time,lag,strength,speed,complexity);const vis=echo>0.02&&b.e>.12+(i*.10)&&Math.hypot(...a.d.map((v,j)=>v-b.d[j]))>.035; n.enabled=vis;if(vis){const weight=echo*(i? .65:1);b.d=b.d.map((v,j)=>v+(v-a.d[j])*weight*.55);b.rot=b.rot.map((v,j)=>v+(v-a.rot[j])*weight*.35);b.s=b.s.map(v=>v*(1-.08*(i+1)));pose(n,r,b);ghosts++}}
 }
 if(audio&&master){const now=audio.currentTime;master.gain.setTargetAtTime($('sound').dataset.on==='1'&&playing?value('volume')*.18:0,now,.12);for(let i=0;i<voices.length;i++){const p=parts[i],v=voices[i],a=transform(p.region,time,0,strength,speed,complexity);v.g.gain.setTargetAtTime(.005+a.e*.075,now,.18);v.f.frequency.setTargetAtTime(180+a.e*1800,now,.15);v.o.frequency.setTargetAtTime(v.base*(1+.12*a.e),now,.3)}}
 $('readout').textContent=active+' displaced regions / '+ghosts+' temporal copies';$('seek').value=time;$('clock').textContent=time.toFixed(2)+' / 54 s';Object.assign(window.architecturalMemoryState,{time,active,echoes:ghosts,frames:window.architecturalMemoryState.frames+1});
}
async function load(file){
 if(loading||ready)return;loading=true;$('file').disabled=$('demo').disabled=true;try{const data=await split(file);canvas.hidden=false;await init();
 for(let i=0;i<data.files.length;i++){const blob=data.files[i];if(!blob)continue;status('Loading Gaussian region '+(i+1)+' / '+data.files.length);const asset=await assetFor(blob,i);data.files[i]=null;
 if(i===0){entity(asset,[0,0,0],'Intact architecture');continue}const r=data.regions[i-1],main=entity(asset,r.p,'Original '+i),echoes=[entity(asset,r.p,'Echo A '+i),entity(asset,r.p,'Echo B '+i)];echoes.forEach(e=>e.enabled=false);parts.push({region:r,main,echoes});
 }
 if(!parts.length)throw Error('No animated region loaded');ready=true;$('prompt').hidden=true;for(const k of ['play','seek','sound'])$(k).disabled=false;
 Object.assign(window.architecturalMemoryState,{ready:true,regions:parts.length,sourceCount:data.original,renderCount:data.count});status(data.count.toLocaleString()+' captured Gaussians / '+parts.length+' independently moving architectural fragments. Original file untouched.');
 let old='';app.on('update',()=>{if(!ready)return;if(playing){t=Math.min(D,(performance.now()-epoch)/1000);if(t>=D)pause()}const key=[t,...['strength','speed','complexity','echo','cameraX','height','pan','pitch','fov','volume'].map(value)].join('|');if(key!==old){old=key;frame(t)}});frame(0);play();
 }catch(e){window.architecturalMemoryState.error=e.message;status('Load failed: '+e.message);console.error(e);app?.destroy();for(const url of urls)URL.revokeObjectURL(url);urls=[];parts=[];assets=[];canvas.hidden=true;$('file').disabled=$('demo').disabled=false;}finally{loading=false}
}
function pause(){playing=false;$('play').textContent='Play';if(master&&audio)master.gain.setTargetAtTime(0,audio.currentTime,.1)}
function play(){if(t>=D)t=0;epoch=performance.now()-t*1000;playing=true;$('play').textContent='Pause'}
async function sound(){if(!audio){audio=new AudioContext();master=audio.createGain();master.gain.value=0;const delay=audio.createDelay(.8),fb=audio.createGain();delay.delayTime.value=.33;fb.gain.value=.36;master.connect(audio.destination);master.connect(delay);delay.connect(fb);fb.connect(delay);delay.connect(audio.destination);const notes=[36,43,48,51,55,58,60,63,67];for(let i=0;i<parts.length;i++){const o=audio.createOscillator(),g=audio.createGain(),f=audio.createBiquadFilter(),p=audio.createStereoPanner(),base=440*2**((notes[i%notes.length]-69)/12);o.type=i%3?'sine':'triangle';o.frequency.value=base;g.gain.value=0;f.type='lowpass';f.frequency.value=500;p.pan.value=parts[i].region.side*.65;o.connect(f).connect(g).connect(p).connect(master);o.start();voices.push({o,g,f,base})}}await audio.resume();const on=$('sound').dataset.on!=='1';$('sound').dataset.on=on?'1':'0';$('sound').textContent=on?'Sound on':'Sound off';frame(t)}
function demo(){const rows=[],names=['x','y','z','nx','ny','nz','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];function splat(x,y,z,c,scale=.025){rows.push(x,y,z,0,0,0,...c.map(v=>(v-.5)/.2820947918),4,Math.log(scale),Math.log(scale),Math.log(scale),1,0,0,0)}
 for(let iz=0;iz<300;iz++){const z=3.3-iz*.026,[cx,gy]=corridor(z);for(let iy=0;iy<64;iy++)for(const side of [-1,1]){const y=gy-iy*.026,brick=(Math.floor(iz/8+Math.floor(iy/4)%2*.5)+Math.floor(iy/4))%4,grout=iy%4===0||((iz+Math.floor(iy/4)%2*4)%8===0),paint=Math.sin(iz*.085+iy*.17)*Math.cos(iy*.2-iz*.053),c=grout?[.27,.25,.23]:paint>.45?[.16,.48,.54]:paint<-.48?[.64,.28,.18]:[.38+brick*.045,.30+brick*.03,.25+brick*.025];splat(cx+side*(.57+.018*Math.sin(iz*.09)),y,z,c,.025)}for(let ix=0;ix<45;ix++)splat(cx+(ix-22)*.026,gy,z,[.31,.30,.28],.027)}
 const hdr='ply\nformat binary_little_endian 1.0\nelement vertex '+rows.length/names.length+'\n'+names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return new Blob([hdr,new Float32Array(rows)],{type:'application/octet-stream'})}
 $('file').onchange=()=>{if($('file').files[0])load($('file').files[0])};$('demo').onclick=()=>load(demo());$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();t=value('seek');frame(t)};$('sound').onclick=()=>sound().catch(e=>status('Audio: '+e.message));$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('reset').onclick=()=>{for(const el of document.querySelectorAll('input[type=range]:not(#seek)')){el.value=el.defaultValue;el.dispatchEvent(new Event('input'))}if(ready)frame(t)};$('aspect').onchange=()=>{const [w,h]=$('aspect').value.split(':').map(Number);$('stage').style.aspectRatio=w+'/'+h;canvas.style.setProperty('--ratio',String(w/h));if(app)app.resizeCanvas(1440,Math.round(1440*h/w))};$('aspect').dispatchEvent(new Event('change'));for(const el of document.querySelectorAll('input[type=range]:not(#seek)')){const o=el.parentElement.querySelector('output');const update=()=>o.textContent=Number(el.value).toFixed(2);el.addEventListener('input',update);update()}document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});