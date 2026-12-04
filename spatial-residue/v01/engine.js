import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=12,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>$('status').textContent=s;
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const floor=.28, palette=[[.54,.91,.76],[1,.53,.22],[.74,.55,1],[.79,.94,.36]];
const particles=Array.from({length:4000},(_,i)=>{const u=hash(i*5),v=hash(i*5+1),w=hash(i*5+2);const z=2*u-1,phi=6.2831853*v,r=Math.sqrt(1-z*z);return {seg:i%15,u:hash(i*5+3),a:[r*Math.cos(phi),z,r*Math.sin(phi)],r:Math.pow(w,.35),seed:hash(i*5+4)}});
async function measure(file){
 const head=await file.slice(0,65536).text(),end=head.indexOf('end_header');if(end<0)throw Error('Invalid PLY header');
 const nl=head.indexOf('\n',end);if(nl<0)throw Error('Incomplete PLY header');
 const h=head.slice(0,nl+1),count=+h.match(/element vertex (\d+)/)?.[1],props=[...h.matchAll(/^property float (\w+)\r?$/gm)].map(m=>m[1]);
 if(!h.includes('binary_little_endian')||!count||props.length<14||!['x','y','z','opacity','scale_0','scale_1','scale_2'].every(p=>props.includes(p)))throw Error('Expected original binary Gaussian PLY, not compressed PLY');
 const stride=props.length*4,offset=nl+1,ix=Object.fromEntries(props.map((p,i)=>[p,i*4])),map=new Map(),voxel=.035,step=Math.max(1,Math.floor(count/135000));
 for(let start=0;start<count;start+=30000){const n=Math.min(30000,count-start),dv=new DataView(await file.slice(offset+start*stride,offset+(start+n)*stride).arrayBuffer());for(let i=0;i<n;i++){if((start+i)%step)continue;const o=i*stride,get=k=>dv.getFloat32(o+ix[k],true),x=get('x'),y=get('y'),z=get('z'),alpha=1/(1+Math.exp(-get('opacity')));if(!Number.isFinite(x+y+z)||alpha<.3||z<-5.4||z>3.4||x<-1.1||x>1.5||y< -1.35||y>.35)continue;const size=Math.exp(Math.max(get('scale_0'),get('scale_1'),get('scale_2')));if(size>.12||size<.0004)continue;const ijk=[Math.floor(x/voxel),Math.floor(y/voxel),Math.floor(z/voxel)],key=ijk.join(',');let c=map.get(key);if(!c){c={ijk,p:[0,0,0],n:0,alpha:0};map.set(key,c)}c.p[0]+=x;c.p[1]+=y;c.p[2]+=z;c.n++;c.alpha+=alpha;}if(start%150000===0)status('Reading measured geometry… '+Math.round(start/count*100)+'%')}
 field=[...map.values()].filter(c=>c.n>=2).map((c,i)=>({...c,p:c.p.map(v=>v/c.n),weight:clamp(Math.log1p(c.n)/3.3,.25,1),seed:hash(i*7+3)}));
 field.sort((a,b)=>b.n-a.n);field=field.slice(0,8500);const lookup=new Map(field.map(c=>[c.ijk.join(','),c]));edges=[];
 for(const c of field){if(c.seed<.45)continue;for(let axis=0;axis<3;axis++){const k=c.ijk.slice();k[axis]++;const other=lookup.get(k.join(','));if(other)edges.push([c,other])}}
 if(field.length<100)throw Error('Insufficient measured surface cells');Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:edges.length});
}
function figures(t){
 const a=sm((t-2.1)/1.4)*(1-sm((t-10.0)/1.65)),b=sm((t-3.3)/1.3)*(1-sm((t-9.7)/1.8));
 return [{x:.075,z:.25-.91*sm((t-2.4)/3.7)-.82*sm((t-8.1)/3.4),yaw:Math.PI,walk:1-sm((t-5.4)/.8)+sm((t-8.4)/.7),opacity:a,color:palette[0],phase:t*8.2},
 {x:.24,z:-1.27+.55*sm((t-3.1)/2.8),yaw:0,walk:1-sm((t-5.6)/.8),opacity:b,color:palette[1],phase:t*8.2+2.4}];
}
function skeleton(f,t){
 const h=.52, walk=clamp(f.walk),s=Math.sin(f.phase)*walk, k=Math.cos(f.phase)*walk,reach=sm((t-5.65)/.8)*(1-sm((t-7.5)/.7)), bob=.008*Math.abs(k);
 const p=(x,y,z=0)=>[x,y+bob,z],hip=p(0,.275),chest=p(0,.385),neck=p(0,.445),head=p(0,.485);
 const ls=p(-.067,.411),rs=p(.067,.411),le=p(-.085,.326,.045*s),re=p(.082,.326,-.045*s+.045*reach),lh=p(-.075,.255,.075*s),rh=p(.066,.267,-.075*s+.12*reach);
 const lp=p(-.033,.26),rp=p(.033,.26),lk=p(-.033,.145,.045*s),rk=p(.033,.145,-.045*s),lf=p(-.033,.018,-.06*s),rf=p(.033,.018,.06*s);
 return [[hip,chest,.059],[chest,neck,.047],[head,head,.039],[ls,rs,.025],[ls,le,.020],[le,lh,.014],[rs,re,.020],[re,rh,.014],[lp,lk,.029],[lk,lf,.019],[rp,rk,.029],[rk,rf,.019],[hip,lp,.033],[hip,rp,.033],[neck,head,.022]];
}
function world(f,x,y,z){return [f.x+Math.cos(f.yaw)*x+Math.sin(f.yaw)*z,floor-y,f.z-Math.sin(f.yaw)*x+Math.cos(f.yaw)*z]}
function installLight(){
 mat=app.scene.gsplat.material;mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',`
 uniform float uTime,uAmbient,uPower;
 uniform vec4 uGhostA,uGhostB,uCellA,uCellB;
 void modifySplatCenter(inout vec3 center){}
 void modifySplatRotationScale(vec3 originalCenter,vec3 modifiedCenter,inout vec4 rotation,inout vec3 scale){}
 float localPulse(vec3 p,vec4 e,float radius){vec3 d=p-e.xyz;return e.w*exp(-dot(d,d)/(radius*radius));}
 void modifySplatColor(vec3 p,inout vec4 col){
 vec3 base=max(col.rgb,vec3(0.0));
 vec3 dark=base*vec3(.72,.84,.92)*uAmbient;
 float a=localPulse(p,uGhostA,.24),b=localPulse(p,uGhostB,.24);
 float c=localPulse(p,uCellA,.15),d=localPulse(p,uCellB,.19);
 vec3 light=vec3(.34,.87,.73)*a+vec3(1.,.45,.18)*b+vec3(.76,.41,1.)*c+vec3(.72,.95,.32)*d;
 float delta=(p.z-(2.4-uTime*.44))/.085; float wave=exp(-delta*delta)*.10;
 light+=vec3(.70,.80,.74)*wave;
 vec3 response=pow(clamp(base,0.0,1.0),vec3(.57));
 col.rgb=clamp(dark+uPower*light*(.025+response*1.15),0.,1.);
 }`);
 for(const k of ['uGhostA','uGhostB','uCellA','uCellB'])mat.setParameter(k,new Float32Array(4));mat.setParameter('uTime',0);mat.setParameter('uAmbient',.24);mat.setParameter('uPower',1);mat.update();
}
function setupParticles(){
 particleMat=new pc.ShaderMaterial({uniqueName:'ResiduePoints',attributes:{aPosition:pc.SEMANTIC_POSITION,aColor:pc.SEMANTIC_COLOR},vertexGLSL:`
 attribute vec3 aPosition;attribute vec4 aColor;uniform mat4 matrix_viewProjection;varying vec4 vColor;void main(){gl_Position=matrix_viewProjection*vec4(aPosition,1.);gl_PointSize=clamp(1.4+4.6/max(gl_Position.w,.25),1.2,7.);vColor=aColor;}`,fragmentGLSL:`
 varying vec4 vColor;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float a=exp(-r*r*5.)*(1.-smoothstep(.65,1.,r));gl_FragColor=vec4(vColor.rgb,vColor.a*a);}`});
 particleMat.blendType=pc.BLEND_ADDITIVEALPHA;particleMat.depthWrite=false;particleMat.depthTest=true;particleMat.update();
 particleMesh=new pc.Mesh(device);particleMesh.setPositions(new Float32Array([0,0,0]));particleMesh.setColors(new Float32Array([0,0,0,0]));particleMesh.update(pc.PRIMITIVE_POINTS);
 const e=new pc.Entity('3D residue particles');particleInstance=new pc.MeshInstance(particleMesh,particleMat,e);particleInstance.cull=false;e.addComponent('render',{meshInstances:[particleInstance],layers:[pc.LAYERID_IMMEDIATE]});app.root.addChild(e);
}
function cameraAt(time){
 const z=2.85-1.25*sm(time/D),x=.075+Number($('offset').value),y=Number($('height').value),reverse=$('reverse').checked;
 cam.setPosition(x,y,reverse?-2.85+1.25*sm(time/D):z);cam.lookAt(V(x+.012,-.205,reverse?3:-4.5),V(0,-1,0));cam.camera.fov=39;
}
function draw(time){
 cameraAt(time);const fs=figures(time),positions=[],colors=[],lines=[],lineColors=[],density=+($('density').value),power=+($('light').value),scan=2.4-time*.44;
 const push=(p,c,a)=>{if(a<.015)return;positions.push(...p);colors.push(c[0],c[1],c[2],clamp(a))};
 const line=(p,q,c,a)=>{if(a<.03)return;lines.push(V(...p),V(...q));lineColors.push(C(...c,a),C(...c,a))};
 const strongest=[null,null];
 for(let i=0;i<field.length;i++){const c=field[i],p=c.p;let d=100,best=0;for(let j=0;j<2;j++){const f=fs[j],k=Math.hypot(p[0]-f.x,(p[1]+.02)*.8,p[2]-f.z);const e=Math.exp(-k*k/.085)*f.opacity;if(e>best){best=e;d=k}}
 const front=Math.exp(-(((p[2]-scan)/.105)**2)),tail=Math.exp(-(((p[2]-scan-.28)/.34)**2))*.34;const a=clamp((front*.68+tail*.4+best*.86)*c.weight);c.active=a;
 if(a<.045||c.seed>density)continue;const color=best>front?palette[2]:palette[3];push(p,color,a*.86);
 if(c.seed<.13&&a>.25){const s=.012+c.weight*.022,x=p[0],y=p[1],z=p[2];line([x,y-s,z],[x,y+s,z],color,a*.8);line([x,y,z-s],[x,y,z+s],color,a*.65);if(c.seed<.028){const v=[[x,y-s,z-s],[x,y+s,z-s],[x,y+s,z+s],[x,y-s,z+s]];for(let j=0;j<4;j++)line(v[j],v[(j+1)%4],color,a*.65)}}
 const side=p[0]>.14?1:0,weight=a*(.5+.5*c.weight);if(!strongest[side]||weight>strongest[side].weight)strongest[side]={p,weight};
 if(c.seed<.05&&a>.3){const age=((time*.7+c.seed*31)%1),rise=.06*age;push([p[0]+.018*Math.sin(age*7+i),p[1]-rise,p[2]+.025*Math.sin(i+age*5)],color,a*(1-age)*.75)}
 }
 for(const [a,b] of edges){const k=Math.min(a.active||0,b.active||0);if(k>.2&&a.seed<density*.5)line(a.p,b.p,palette[2],k*.45)}
 for(let j=0;j<2;j++){const f=fs[j];if(f.opacity<.01)continue;const bones=skeleton(f,time);for(let i=0;i<particles.length*density;i++){const u=particles[i],bone=bones[u.seg],r=bone[2]*u.r,center=bone[0].map((v,k)=>mix(v,bone[1][k],u.u)),decay=(1-f.opacity)*.07;const x=center[0]+u.a[0]*r+Math.sin(i+time*.8)*decay,y=center[1]+u.a[1]*r+Math.cos(i*1.3+time)*decay,z=center[2]+u.a[2]*r;const fade=f.opacity*(.25+.75*u.seed)*(.7+.3*Math.sin(time*4+i));push(world(f,x,y,z),f.color,fade*.72);if(u.seed>.97)push(world(f,x,y+.015,z-.06*Math.sin(time+i)),palette[2],fade*.24)}
 const hist=Math.max(0,time-.32);const older=figures(hist)[j];for(let k=0;k<48;k++){const q=hash(k*17+j*421),y=.02+q*.48;push(world(older,(hash(k*31)-.5)*.1,y,(hash(k*19)-.5)*.12),f.color,f.opacity*.16*(1-q))}
 }
 if(!positions.length){positions.push(0,0,0);colors.push(0,0,0,0)}particleMesh.setPositions(new Float32Array(positions));particleMesh.setColors(new Float32Array(colors));particleMesh.update(pc.PRIMITIVE_POINTS);if(lines.length)app.drawLines(lines,lineColors,true,app.scene.layers.getLayerById(pc.LAYERID_IMMEDIATE));
 mat.setParameter('uTime',time);mat.setParameter('uAmbient',+($('ambient').value));mat.setParameter('uPower',power);fs.forEach((f,i)=>mat.setParameter(i?'uGhostB':'uGhostA',new Float32Array([f.x,floor-.28,f.z,f.opacity*.9])));strongest.forEach((c,i)=>mat.setParameter(i?'uCellB':'uCellA',new Float32Array(c?[...c.p,c.weight*.64]:[0,0,0,0])));
 window.spatialResidueState.time=time;window.spatialResidueState.frames++;window.spatialResidueState.particles=positions.length/3;
}
function makeAudio(){const score=Array.from({length:18},(_,i)=>{const z=2.4-i*.29;const cells=field.filter(c=>Math.abs(c.p[2]-z)<.14);const n=cells.reduce((a,c)=>a+c.n,0);return {time:i*.29/.44,amp:clamp(Math.log1p(n)/12,0,1),note:[0,3,7,10,14][Math.floor(Math.log2(n+1))%5]}});const rate=48000,n=rate*D;const l=new Float32Array(n),r=new Float32Array(n);let noise=0,lp=0,seed=3231;for(let i=0;i<n;i++){const time=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const white=seed/4294967296*2-1;noise=noise*.9992+white*.0008;lp=lp*.91+white*.09;const env=sm(time/.9)*(1-sm((time-10.8)/1.2)),f=figures(time),a=f[0].opacity,b=f[1].opacity;const drone=(Math.sin(2*Math.PI*48*time)+.35*Math.sin(2*Math.PI*72.1*time)+.22*Math.sin(2*Math.PI*96.3*time))*.035;const texture=noise*.5+lp*.009;const pulse=(Math.sin(2*Math.PI*193.7*time+.4*Math.sin(time*1.2))*.014+Math.sin(2*Math.PI*290.5*time)*.008)*a;const other=(Math.sin(2*Math.PI*128.4*time)*.018+Math.sin(2*Math.PI*385.2*time)*.005)*b;let surface=0;for(const e of score){const age=time-e.time;if(age>=0&&age<1.5){const env2=sm(age/.08)*Math.exp(-age*3.4);surface+=Math.sin(2*Math.PI*146.83*Math.pow(2,e.note/12)*age)*env2*e.amp*.009;}}const contact=Math.exp(-(((time-6.8)/.36)**2))*Math.sin(2*Math.PI*326*time)*.016;const foot=Math.pow(Math.max(0,Math.sin(time*8.2)),16)*Math.sin(2*Math.PI*65*time)*.016*(a*f[0].walk+b*f[1].walk);l[i]=env*(drone+texture+pulse+other*.35+contact+foot+surface);r[i]=env*(drone+texture*.8+pulse*.35+other+contact+foot+surface*.83)}return {rate,l,r}}
let audioData;
function stopAudio(){if(source){try{source.stop()}catch{}source=null}}
function audioAt(){stopAudio();if(muted||!audio||!playing)return;audioData??=makeAudio();if(!buffer){buffer=audio.createBuffer(2,audioData.l.length,audioData.rate);buffer.copyToChannel(audioData.l,0);buffer.copyToChannel(audioData.r,1)}source=audio.createBufferSource();source.buffer=buffer;source.connect(audio.destination);source.start(0,Math.min(t,D-.01))}
function seek(x){t=clamp(x,0,D);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 12.00';if(playing){epoch=performance.now()-t*1000;audioAt()}}
function pause(){playing=false;stopAudio();$('play').textContent='Play'}
function play(){if(t>=D)seek(0);playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';audioAt()}
function wav(){audioData??=makeAudio();const {l,r,rate}=audioData,b=new ArrayBuffer(44+l.length*4),v=new DataView(b);const s=(o,x)=>{for(let i=0;i<x.length;i++)v.setUint8(o+i,x.charCodeAt(i))};s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,l.length*4,true);for(let i=0;i<l.length;i++){v.setInt16(44+i*4,clamp(l[i],-1,1)*32767,true);v.setInt16(46+i*4,clamp(r[i],-1,1)*32767,true)}return new Uint8Array(b)}
async function capture(){if(!ready||rendering)return;pause();rendering=true;$('render').disabled=$('play').disabled=$('seek').disabled=true;try{const {Zip,ZipPassThrough}=await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');const chunks=[];const zip=new Zip((err,data,final)=>{if(err)throw err;chunks.push(data)});const add=(name,bytes)=>{const f=new ZipPassThrough(name);zip.add(f);f.push(bytes,true)};app.resizeCanvas(1200,400);for(let i=0;i<D*FPS;i++){seek(i/FPS);await new Promise(resolve=>{let n=0;const cb=()=>{if(++n>=3){app.off('postrender',cb);resolve()}};app.on('postrender',cb)});const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not read canvas');add('frames/'+String(i).padStart(5,'0')+'.png',new Uint8Array(await blob.arrayBuffer()));status('Rendering frame '+(i+1)+' / '+D*FPS)}add('spatial-residue.wav',wav());add('README.txt',new TextEncoder().encode('Spatial Residue v.01 | 1200x400 | 24 fps | 12 seconds. Frames 00000–00287 and matching stereo WAV.'));zip.end();const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));const a=document.createElement('a');a.href=url;a.download='spatial-residue-v01-1200x400.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Frame sequence and WAV exported.')}catch(e){status('Export failed: '+e.message)}finally{rendering=false;$('render').disabled=$('play').disabled=$('seek').disabled=false;seek(0)}}
async function load(file){$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1200,400);device.maxPixelRatio=1;app.resizeCanvas(1200,400);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(cam);cameraAt(0);app.start();status('Loading photographic Gaussian capture…');objectURL=URL.createObjectURL(file);const asset=new pc.Asset('Freeman Alley','gsplat',{url:objectURL,filename:file.name});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});cloud=new pc.Entity('Freeman Alley');cloud.addComponent('gsplat',{asset,unified:true});app.root.addChild(cloud);installLight();setupParticles();app.on('update',()=>{if(!ready)return;if(playing&&!rendering){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 12.00';if(t>=D)pause()}draw(t)});ready=true;window.spatialResidueState.ready=true;$('prompt').hidden=true;for(const k of ['play','sound','seek','render'])$(k).disabled=false;status(window.spatialResidueState.sourceCount.toLocaleString()+' Gaussians / '+field.length.toLocaleString()+' measured cells / '+edges.length.toLocaleString()+' neighbour connections.');seek(0);}catch(e){console.error(e);window.spatialResidueState.error=e.message;status('Load failed: '+e.message);$('file').disabled=false;canvas.hidden=true;app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL)}}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value)};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;audioAt()}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
