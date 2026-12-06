import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
import {clamp,smooth,hash,corridor,measureAnchors,composition} from './memory.js';
import {shader} from './deform.js';
const $=id=>document.getElementById(id),value=id=>+$(id).value,V=(x,y,z)=>new pc.Vec3(x,y,z);
const D=54,canvas=$('view'),names=['Helical folding','Vortex collapse','Stratigraphic shear','Recursive shells','Architectural inversion','Temporal reassembly'];
let app,device,cam,cloud,material,asset,url,measured,ready=false,loading=false,playing=false,t=0,epoch=0,audio=null,master=null,voices=[];
const status=s=>$('status').textContent=s;window.architecturalMemoryState={ready:false,frames:0,error:null};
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

async function inspect(file){const h=await header(file),samples=[],fields=['x','y','z','f_dc_0','f_dc_1','f_dc_2','scale_0'].map(k=>h.names.indexOf(k)*4),stride=Math.max(1,Math.floor(h.count/95000)),chunk=Math.max(1,Math.floor(8*1024*1024/h.stride));
 for(let i=0;i<h.count;i+=chunk){const n=Math.min(chunk,h.count-i),dv=new DataView(await file.slice(h.off+i*h.stride,h.off+(i+n)*h.stride).arrayBuffer());for(let j=(stride-i%stride)%stride;j<n;j+=stride){const a=fields.map(k=>dv.getFloat32(j*h.stride+k,true));for(let k=3;k<6;k++)a[k]=clamp(.5+.2820947918*a[k]);samples.push(a)}status('Measuring captured architecture / '+Math.round((i+n)/h.count*100)+'%')}
 return {...measureAnchors(samples),sourceCount:h.count};}
async function init(){
 device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];
 app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1440,480);device.maxPixelRatio=1;app.resizeCanvas(1440,480);
 cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:new pc.Color(.035,.035,.04),nearClip:.008,farClip:60,fov:42,gammaCorrection:pc.GAMMA_NONE,toneMapping:pc.TONEMAP_NONE});app.root.addChild(cam);camera(0);app.start();$('aspect').dispatchEvent(new Event('change'));
}

function camera(time){if(!cam)return;const c=composition(time,value('mode')),z=2.9-5*c.travel*value('travel'),[cx,gy]=corridor(z),[tx]=corridor(z-1.6),x=value('cameraX')+c.drift,h=value('height')+.035*c.weights[3],pan=value('pan')*Math.PI/180,pitch=value('pitch')*Math.PI/180;cam.setPosition(cx+x,gy-h,z);cam.lookAt(V(tx+x+Math.tan(pan)*1.6,gy-h+Math.tan(pitch)*1.6,z-1.6),V(0,-1,0));cam.camera.fov=clamp(value('fov')+c.lens,24,75)}

const passThrough=`void modifySplatCenter(inout vec3 p){} void modifySplatRotationScale(vec3 a,vec3 b,inout vec4 rotation,inout vec3 scale){} void modifySplatColor(vec3 p,inout vec4 col){}`;
let raw=true,baseline=null,probeSerial=0;
function install(){material=cloud.gsplat.material;if(!material?.getShaderChunks)throw Error('Gaussian material hooks unavailable');
 for(let i=0;i<12;i++){const a=measured.anchors[i];material.setParameter('am4_uAnchor'+i,new Float32Array(a?[...a.p,a.radius]:[0,0,0,0]));material.setParameter('am4_uMaterial'+i,new Float32Array(a?[...a.rgb,a.energy]:[0,0,0,0]));}uniforms(0);}
function renderMode(useRaw){
 raw=useRaw;probeSerial++;const chunks=material.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
 if(useRaw&&typeof chunks.delete==='function')chunks.delete('gsplatModifyVS');else chunks.set('gsplatModifyVS',useRaw?passThrough:shader(12));
 material.update();$('safe').textContent=raw?'Enable deformation':'Original splat';$('stage').classList.toggle('raw',raw);window.architecturalMemoryState.renderMode=raw?'original':'direct shader';
}
// Read the default framebuffer once after a completed frame. Null means the renderer
// did not expose a readable default framebuffer; never treat that as a blank image.
function sampleFrame(){
 const gl=device?.gl;if(!gl||gl.isContextLost()||gl.getParameter(gl.FRAMEBUFFER_BINDING)!==null)return null;
 const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;if(w<8||h<8)return null;
 const bytes=new Uint8Array(w*h*4);
 try{gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)}catch{return null}
 let min=255,max=0,mean=0,n=0;
 for(let y=1;y<15;y++)for(let x=1;x<25;x++){const k=(Math.floor(y*h/15)*w+Math.floor(x*w/25))*4;const l=.2126*bytes[k]+.7152*bytes[k+1]+.0722*bytes[k+2];min=Math.min(min,l);max=Math.max(max,l);mean+=l;n++;}
 return {spread:max-min,mean:mean/n};
}
function afterFrame(ms,cb){
 const serial=probeSerial;setTimeout(()=>{if(!ready||serial!==probeSerial)return;const run=()=>{app.off('postrender',run);if(ready&&serial===probeSerial)cb(sampleFrame())};app.on('postrender',run)},ms);
}
function activate(){try{renderMode(false);frame(t);status('Direct Gaussian deformation — checking output…');afterFrame(1800,check=>{
 window.architecturalMemoryState.frameProbe=check;
 if(baseline&&baseline.spread>10&&check&&check.spread<2.5){pause();renderMode(true);status('Deformation output was blank. Original splat restored; click Enable deformation to retry.');return}
 status(measured.sourceCount.toLocaleString()+' original Gaussians / '+measured.count+' measured cells / direct rendering (no post-process).');if(!playing)play();
 })}catch(e){renderMode(true);status('Deformation unavailable; original splat restored: '+e.message);console.error(e)}}
function uniforms(time){const a=composition(time,value('mode')),eye=cam.getPosition();const data={am4_uTime:time,am4_uStrength:value('strength'),am4_uComplexity:value('complexity'),am4_uSeed:value('seed')*.173,am4_uSpeed:value('speed'),am4_uLayer:value('echo'),am4_uLatent:a.weights[0],am4_uActs:new Float32Array(a.weights.slice(1,4)),am4_uReturn:a.weights[4],am4_uLook:value('look'),am4_uLight:value('light'),am4_uHaze:value('haze'),am4_uGrade:value('grade'),am4_uGlow:value('bloom'),am4_uEye:new Float32Array([eye.x,eye.y,eye.z])};
 for(const [k,v] of Object.entries(data))material.setParameter(k,v);return a}
function frame(time){if(!ready)return;camera(time);$('stage').style.setProperty('--edge',String(value('vignette')));const a=uniforms(time);$('readout').textContent=a.name+' / '+Math.round(a.energy*100)+'% activity / '+measured.anchors.length+' measured centres';$('seek').value=time;$('clock').textContent=time.toFixed(2)+' / 54 s';
 const marks=[0,10,21,33,45];for(let i=0;i<5;i++)$('chapter'+i).classList.toggle('active',i===a.kind);
 if(audio&&master){const now=audio.currentTime;master.gain.setTargetAtTime($('sound').dataset.on==='1'&&playing?value('volume')*.15:0,now,.12);for(let i=0;i<voices.length;i++){const v=voices[i],q=measured.anchors[i],pulse=.5+.5*Math.sin(time*(.24+i*.037)+q.p[2]*2.1),e=a.weights[1]*.58+a.weights[2]*.85+a.weights[3]+a.weights[4]*.22;v.g.gain.setTargetAtTime((.004+.055*e*q.energy*Math.pow(pulse,1+3*(1-value('soundDensity'))))*value('soundDensity'),now,.3);v.f.frequency.setTargetAtTime(140+1800*value('tone')*(.12+e*pulse),now,.25);v.o.frequency.setTargetAtTime(v.base*(1+.035*a.weights[2]*Math.sin(time*.7+i))*Math.pow(2,a.weights[3]*(i%3===0?5:0)/12),now,.4)}}
 Object.assign(window.architecturalMemoryState,{time,act:a.kind,envelope:a.energy,frames:window.architecturalMemoryState.frames+1});}
async function load(file){if(loading||ready)return;loading=true;$('file').disabled=$('demo').disabled=true;
 try{measured=await inspect(file);canvas.hidden=false;await init();status('Loading full photographic Gaussian capture…');url=URL.createObjectURL(file);asset=new pc.Asset('Architectural Memory','gsplat',{url,filename:'scene.ply'});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',e=>reject(Error(String(e))));app.assets.add(asset);app.assets.load(asset)});
 cloud=new pc.Entity('Deforming original capture');cloud.addComponent('gsplat',{asset,unified:false});app.root.addChild(cloud);install();
 ready=true;$('prompt').hidden=true;for(const k of ['play','seek','sound','safe'])$(k).disabled=false;Object.assign(window.architecturalMemoryState,{ready:true,sourceCount:measured.sourceCount,anchors:measured.anchors.length,cells:measured.count});status('Showing original capture first; preparing direct deformation…');
 let last='';app.on('update',()=>{if(!ready)return;if(playing){t=Math.min(D,(performance.now()-epoch)/1000);if(t>=D)pause()}const key=[t,...['strength','complexity','speed','echo','seed','grade','mode','cameraX','height','pan','pitch','fov','volume','travel','look','light','haze','bloom','vignette','soundDensity','tone'].map(value)].join('|');if(key!==last){last=key;frame(t)}});frame(0);$('stage').classList.add('raw');afterFrame(1100,check=>{baseline=check;window.architecturalMemoryState.originalProbe=check;activate()});
 }catch(e){ready=false;window.architecturalMemoryState.error=e.message;status('Load failed: '+e.message);console.error(e);app?.destroy();app=null;if(url)URL.revokeObjectURL(url);canvas.hidden=true;$('prompt').hidden=false;$('file').disabled=$('demo').disabled=false;}finally{loading=false}}
function pause(){playing=false;$('play').textContent='Play';if(master&&audio)master.gain.setTargetAtTime(0,audio.currentTime,.1)}
function play(){if(t>=D)t=0;epoch=performance.now()-t*1000;playing=true;$('play').textContent='Pause'}
async function sound(){if(!audio){audio=new AudioContext();master=audio.createGain();master.gain.value=0;const delay=audio.createDelay(.8),fb=audio.createGain();delay.delayTime.value=.37;fb.gain.value=.4;master.connect(audio.destination);master.connect(delay);delay.connect(fb);fb.connect(delay);delay.connect(audio.destination);const notes=[36,43,48,51,55,58,60,63,67];for(let i=0;i<measured.anchors.length;i++){const q=measured.anchors[i],o=audio.createOscillator(),g=audio.createGain(),f=audio.createBiquadFilter(),p=audio.createStereoPanner(),n=notes[Math.min(8,Math.floor(clamp(q.rgb[0]*.4+q.rgb[1]*.4+q.rgb[2]*.2)*9))],base=440*2**((n-69)/12);o.type=i%3?'sine':'triangle';o.frequency.value=base;g.gain.value=0;f.type='lowpass';f.frequency.value=500;p.pan.value=clamp(q.p[0],-.8,.8);o.connect(f).connect(g).connect(p).connect(master);o.start();voices.push({o,g,f,base})}}await audio.resume();const on=$('sound').dataset.on!=='1';$('sound').dataset.on=on?'1':'0';$('sound').textContent=on?'Sound on':'Sound off';frame(t)}
function demo(){const rows=[],names=['x','y','z','nx','ny','nz','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];function splat(x,y,z,c,scale=.025){rows.push(x,y,z,0,0,0,...c.map(v=>(v-.5)/.2820947918),4,Math.log(scale),Math.log(scale),Math.log(scale),1,0,0,0)}
 for(let iz=0;iz<300;iz++){const z=3.3-iz*.026,[cx,gy]=corridor(z);for(let iy=0;iy<64;iy++)for(const side of [-1,1]){const y=gy-iy*.026,brick=(Math.floor(iz/8+Math.floor(iy/4)%2*.5)+Math.floor(iy/4))%4,grout=iy%4===0||((iz+Math.floor(iy/4)%2*4)%8===0),paint=Math.sin(iz*.085+iy*.17)*Math.cos(iy*.2-iz*.053),c=grout?[.27,.25,.23]:paint>.45?[.16,.48,.54]:paint<-.48?[.64,.28,.18]:[.38+brick*.045,.30+brick*.03,.25+brick*.025];splat(cx+side*(.57+.018*Math.sin(iz*.09)),y,z,c,.025)}for(let ix=0;ix<45;ix++)splat(cx+(ix-22)*.026,gy,z,[.31,.30,.28],.027)}
 const hdr='ply\nformat binary_little_endian 1.0\nelement vertex '+rows.length/names.length+'\n'+names.map(n=>'property float '+n).join('\n')+'\nend_header\n';return new Blob([hdr,new Float32Array(rows)],{type:'application/octet-stream'})}

$('safe').onclick=()=>{if(!ready)return;pause();if(raw)activate();else{renderMode(true);status('Original Gaussian capture — deformation bypassed.')}};canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();pause();status('WebGL context lost. Reload the page and close other GPU-heavy tabs.');window.architecturalMemoryState.error='WebGL context lost'});$('file').onchange=()=>{if($('file').files[0])load($('file').files[0])};$('demo').onclick=()=>load(demo());$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();t=value('seek');frame(t)};$('sound').onclick=()=>sound().catch(e=>status('Audio: '+e.message));$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();
$('reset').onclick=()=>{for(const el of document.querySelectorAll('input[type=range]:not(#seek)')){el.value=el.defaultValue;el.dispatchEvent(new Event('input'))}$('mode').value='0';$('look').value='0';$('preset').value='0';if(ready)frame(t)};
$('random').onclick=()=>{ $('seed').value=Math.floor(Math.random()*1000);$('seed').dispatchEvent(new Event('input'));if(ready)frame(t)};
$('aspect').onchange=()=>{const [w,h]=$('aspect').value.split(':').map(Number);$('stage').style.aspectRatio=w+'/'+h;canvas.style.setProperty('--ratio',String(w/h));if(app)app.resizeCanvas(1440,Math.round(1440*h/w))};$('aspect').dispatchEvent(new Event('change'));
for(const el of document.querySelectorAll('input[type=range]:not(#seek)')){const o=el.parentElement.querySelector('output');const update=()=>o.textContent=Number(el.value).toFixed(2);el.addEventListener('input',update);update()}document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});

$('preset').onchange=()=>{const p=[[1.55,.72,.72,0,1.2,.28,.68,.23,1],[1.95,.92,.82,2,1.35,.16,.48,.15,1],[1.1,.52,.62,1,.70,.12,.25,.10,.6]][value('preset')];['strength','complexity','speed','look','light','haze','bloom','vignette','grade'].forEach((k,i)=>{$(k).value=p[i];$(k).dispatchEvent(new Event('input'))});if(ready)frame(t)};[0,10,21,33,45].forEach((s,i)=>$('chapter'+i).onclick=()=>{if(!ready)return;pause();t=s;frame(t)});
