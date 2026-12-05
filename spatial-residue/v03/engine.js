import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=48,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>$('status').textContent=s;
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const palette=[[1,.68,.32],[.47,.79,1],[.75,.91,.72],[.83,.65,1],[1,.49,.32],[.59,.87,.99]];
const route=[[3.3,.075,.26],[2.2,.075,.273],[1.2,.08,.283],[.2,.10,.266],[-.8,.19,.25],[-1.8,.25,.23],[-2.8,.40,.25],[-3.8,.45,.244],[-4.8,.48,.245]];
function corridor(z){for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i];if(z>=b[0]){const q=clamp((a[0]-z)/(a[0]-b[0]));return [mix(a[1],b[1],q),mix(a[2],b[2],q)]}}return route.at(-1).slice(1)}
let readings=[],network=[],links=[],lightTex,lineMesh,lineInstance,lineMat;
const grid={nx:48,ny:32,nz:128,tiles:8,min:[-1.1,-1.35,-5.4],max:[1.5,.35,3.4]};
grid.w=grid.nx*grid.tiles;grid.h=grid.ny*Math.ceil(grid.nz/grid.tiles);
grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
const volume=new Float32Array(grid.w*grid.h*3);
const palette3=[[.47,.83,.98],[.97,.72,.39],[.70,.92,.83],[.66,.75,1]];
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function deriveNetwork(){
 const groups=new Map(),size=.16;
 for(const c of field){const key=c.p.map(v=>Math.floor(v/size)).join(',');let g=groups.get(key);if(!g){g={p:[0,0,0],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],normal:[0,0,0],n:0,weight:0,luma:0,cells:[]};groups.set(key,g)}
 g.cells.push(c);g.n+=c.n;g.weight+=c.weight;g.luma+=c.luma;for(let j=0;j<3;j++){g.p[j]+=c.p[j]*c.n;g.lo[j]=Math.min(g.lo[j],c.p[j]-c.extent);g.hi[j]=Math.max(g.hi[j],c.p[j]+c.extent);g.normal[j]+=c.normal[j]*c.n;}}
 const candidates=[...groups.values()].filter(g=>g.cells.length>=3).map(g=>{g.p=g.p.map(v=>v/g.n);g.normal=g.normal.map(v=>v/(Math.hypot(...g.normal)||1));g.luma/=g.cells.length;g.extent=g.hi.map((v,i)=>clamp(v-g.lo[i],.035,.28));g.energy=clamp(Math.log1p(g.n)/7,.20,1);return g});
 // Stratify by depth and surface side, rather than using random floating control points.
 const bins=Array.from({length:36},()=>[[],[],[]]);for(const g of candidates){const [cx,gy]=corridor(g.p[2]),k=clamp(Math.floor((3.4-g.p[2])/8.8*36),0,35),side=g.p[1]>gy-.08?2:g.p[0]<cx?0:1;g.side=side;bins[k][side].push(g)}
 network=bins.flatMap((b,i)=>b.flatMap((g,side)=>g.sort((a,b)=>b.n-a.n).filter((v,j,arr)=>!arr.slice(0,j).some(p=>dist(p.p,v.p)<.12)).slice(0,6))).map((g,i)=>({...g,id:i,seed:hash(i+331),adj:[],band:clamp(Math.floor((3.4-g.p[2])/8.8*36),0,35)}));
 links=[];for(const a of network){const possible=network.filter(b=>b.id!==a.id&&a.side===b.side&&dist(a.p,b.p)<.48&&Math.abs(a.normal.reduce((v,n,i)=>v+n*b.normal[i],0))>.25).sort((b,c)=>dist(a.p,b.p)-dist(a.p,c.p)).slice(0,3);for(const b of possible){if(a.adj.some(q=>q.id===b.id))continue;a.adj.push(b);b.adj.push(a);links.push({a,b,len:dist(a.p,b.p)})}}
 // Shortest-path distance provides actual network propagation delay.
 const roots=Array.from({length:7},(_,i)=>{const z=2.75-i*1.12;return network.filter(n=>Math.abs(n.p[2]-z)<.5).sort((a,b)=>b.n-a.n)[0]}).filter(Boolean);
 readings=roots.map((root,i)=>{const distances=new Float32Array(network.length).fill(Infinity),used=new Uint8Array(network.length);distances[root.id]=0;for(let k=0;k<network.length;k++){let u=-1,best=Infinity;for(let j=0;j<network.length;j++)if(!used[j]&&distances[j]<best){best=distances[j];u=j}if(u<0)break;used[u]=1;for(const b of network[u].adj){const d=best+dist(network[u].p,b.p);if(d<distances[b.id])distances[b.id]=d;}}return {root,distances,start:1.1+i*6.6,color:palette3[i%palette3.length],count:root.n};});
 if(!network.length||!links.length||!readings.length)throw Error('No connected measured surface network found');
 Object.assign(window.spatialResidueState,{clusters:network.length,connections:links.length,events:readings.length});
}
function sampleNode(n,time){let power=0,color=[0,0,0];const camDepth=3.25-7.65*time/D;
 const baseline=.055*Math.exp(-(((n.p[2]-camDepth+1.0)/.85)**2));power=baseline;color=[baseline*.5,baseline*.75,baseline];
 for(const e of readings){const distance=e.distances[n.id];if(!Number.isFinite(distance))continue;const age=time-e.start-distance/.36;
 if(age<0||age>12)continue;const attack=sm(age/.6),decay=Math.exp(-age*.29),packet=.28+.72*Math.pow(.5+.5*Math.cos(age*3.7-distance*2),3);const k=attack*decay*packet*n.energy;
 power+=k;for(let j=0;j<3;j++)color[j]+=e.color[j]*k;}
 const p=clamp(power,0,1.5);return {p,c:color.map(v=>v/Math.max(power,.0001))};
}
async function measure(file){
 const head=await file.slice(0,65536).text(),end=head.indexOf('end_header');if(end<0)throw Error('Invalid PLY header');
 const nl=head.indexOf('\n',end);if(nl<0)throw Error('Incomplete PLY header');
 const h=head.slice(0,nl+1),count=+h.match(/element vertex (\d+)/)?.[1],props=[...h.matchAll(/^property float (\w+)\r?$/gm)].map(m=>m[1]);
 if(!h.includes('binary_little_endian')||!count||props.length<14||!['x','y','z','opacity','scale_0','scale_1','scale_2'].every(p=>props.includes(p)))throw Error('Expected original binary Gaussian PLY, not compressed PLY');
 const stride=props.length*4,offset=nl+1,ix=Object.fromEntries(props.map((p,i)=>[p,i*4])),map=new Map(),voxel=.04,step=Math.max(1,Math.floor(count/380000));
 for(let start=0;start<count;start+=30000){const n=Math.min(30000,count-start),dv=new DataView(await file.slice(offset+start*stride,offset+(start+n)*stride).arrayBuffer());for(let i=0;i<n;i++){if((start+i)%step)continue;const o=i*stride,get=k=>dv.getFloat32(o+ix[k],true),x=get('x'),y=get('y'),z=get('z'),alpha=1/(1+Math.exp(-get('opacity')));if(!Number.isFinite(x+y+z)||alpha<.3||z<-5.4||z>3.4||x<-1.1||x>1.5||y< -1.35||y>.35)continue;const size=Math.exp(Math.max(get('scale_0'),get('scale_1'),get('scale_2')));if(size>.12||size<.0004)continue;const sc=[get('scale_0'),get('scale_1'),get('scale_2')],minor=sc.indexOf(Math.min(...sc)),qw=get('rot_0'),qx=get('rot_1'),qy=get('rot_2'),qz=get('rot_3'),ql=Math.hypot(qw,qx,qy,qz)||1, q=new pc.Quat(qx/ql,qy/ql,qz/ql,qw/ql),v=q.transformVector(V(minor===0?1:0,minor===1?1:0,minor===2?1:0)),normal=[v.x,v.y,v.z];if(normal[2]<0)normal.forEach((_,j)=>normal[j]*=-1);const ijk=[Math.floor(x/voxel),Math.floor(y/voxel),Math.floor(z/voxel)],key=ijk.join(',');let c=map.get(key);if(!c){c={ijk,p:[0,0,0],n:0,alpha:0,normal:[0,0,0],luma:0,extent:0};map.set(key,c)}c.p[0]+=x;c.p[1]+=y;c.p[2]+=z;c.n++;c.alpha+=alpha;for(let j=0;j<3;j++)c.normal[j]+=normal[j];c.extent+=size;c.luma+=clamp(.5+.282095*(get('f_dc_0')*.2126+get('f_dc_1')*.7152+get('f_dc_2')*.0722));}if(start%150000===0)status('Reading measured geometry… '+Math.round(start/count*100)+'%')}
 field=[...map.values()].filter(c=>c.n>=2).map((c,i)=>({...c,p:c.p.map(v=>v/c.n),weight:clamp(Math.log1p(c.n)/3.3,.25,1),seed:hash(i*7+3),normal:c.normal.map(v=>v/(Math.hypot(...c.normal)||1)),luma:c.luma/c.n,extent:c.extent/c.n}));
 const bands=Array.from({length:40},()=>[]);for(const c of field)bands[clamp(Math.floor((3.4-c.p[2])/8.8*40),0,39)].push(c);field=bands.flatMap(g=>g.sort((a,b)=>b.n-a.n).slice(0,450));const lookup=new Map(field.map(c=>[c.ijk.join(','),c]));edges=[];
 for(const c of field){if(c.seed<.35)continue;for(let axis=0;axis<3;axis++){const k=c.ijk.slice();k[axis]++;const other=lookup.get(k.join(','));if(other&&Math.abs(c.normal.reduce((a,v,j)=>a+v*other.normal[j],0))>.5)edges.push([c,other])}}
 if(field.length<100)throw Error('Insufficient measured surface cells');
 deriveNetwork();Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:edges.length});
}
function installLight(){
 mat=app.scene.gsplat.material;
 if(!mat?.getShaderChunks)throw Error('Gaussian light material unavailable');
 lightTex=new pc.Texture(device,{name:'Measured emissive network volume',width:grid.w,height:grid.h,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
 mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',`
 uniform float uAmbient,uPower;
 uniform sampler2D uResidueField;
 void modifySplatCenter(inout vec3 center){}
 void modifySplatRotationScale(vec3 originalCenter,vec3 modifiedCenter,inout vec4 rotation,inout vec3 scale){}
 vec3 sliceLight(vec3 g,float z){
 vec2 tile=vec2(mod(z,8.),floor(z/8.));
 vec2 uv=(tile*vec2(48.,32.)+g.xy+vec2(.5))/vec2(384.,512.);
 return texture2D(uResidueField,uv).rgb*3.;
 }
 vec3 irradiance(vec3 p){
 vec3 q=(p-vec3(-1.1,-1.35,-5.4))/vec3(2.6,1.7,8.8);
 if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return vec3(0.);
 vec3 g=q*vec3(47.,31.,127.);
 float z=floor(g.z);
 return mix(sliceLight(g,z),sliceLight(g,min(z+1.,127.)),fract(g.z));
 }
 void modifySplatColor(vec3 p,inout vec4 col){
 vec3 albedo=clamp(col.rgb,0.,1.);
 vec3 diffuse=pow(albedo,vec3(2.2));
 vec3 light=irradiance(p)*uPower;
 vec3 reflected=diffuse*vec3(.76,.86,1.)*uAmbient+light*(diffuse*.83+vec3(.018));
 vec3 mapped=reflected/(vec3(1.)+reflected*.52);
 col.rgb=pow(clamp(mapped,0.,1.),vec3(1./2.2));
 }`);
 mat.setParameter('uResidueField',lightTex);mat.setParameter('uAmbient',.025);mat.setParameter('uPower',2.4);mat.update();
 window.spatialResidueState.lightInstalled=true;
}
function bakeLight(sources){
 volume.fill(0);
 const {nx,ny,nz,w,tiles,min,step}=grid;
 for(const e of sources){if(e.k<.014)continue;const radius=e.r,cut=radius*1.6,center=e.p.map((v,i)=>(v-min[i])/step[i]);
 const lo=center.map((v,i)=>Math.max(0,Math.floor(v-cut/step[i]))),hi=center.map((v,i)=>Math.min([nx,ny,nz][i]-1,Math.ceil(v+cut/step[i])));
 for(let z=lo[2];z<=hi[2];z++){const dz=(z-center[2])*step[2],tileX=(z%tiles)*nx,tileY=Math.floor(z/tiles)*ny;
 for(let y=lo[1];y<=hi[1];y++){const dy=(y-center[1])*step[1],row=((tileY+y)*w+tileX)*3;for(let x=lo[0];x<=hi[0];x++){const dx=(x-center[0])*step[0],d=(dx*dx+dy*dy+dz*dz)/(radius*radius);if(d>2.56)continue;const k=e.k*Math.exp(-d*2.2)/(1.+d*.6),o=row+x*3;volume[o]+=k*e.c[0];volume[o+1]+=k*e.c[1];volume[o+2]+=k*e.c[2];}}}}
 const bytes=lightTex.lock();let peak=0;for(let i=0,j=0;i<volume.length;i+=3,j+=4){peak=Math.max(peak,volume[i],volume[i+1],volume[i+2]);bytes[j]=Math.round(clamp(volume[i]/3)*255);bytes[j+1]=Math.round(clamp(volume[i+1]/3)*255);bytes[j+2]=Math.round(clamp(volume[i+2]/3)*255);bytes[j+3]=255;}lightTex.unlock();return peak;
}
function setupParticles(){
 const vertex=`attribute vec3 aPosition;attribute vec4 aColor;uniform mat4 matrix_viewProjection;varying vec4 vColor;void main(){gl_Position=matrix_viewProjection*vec4(aPosition,1.);gl_PointSize=clamp(2.0+4.8/max(gl_Position.w,.25),2.,10.);vColor=aColor;}`;
 const attrs={aPosition:pc.SEMANTIC_POSITION,aColor:pc.SEMANTIC_COLOR};
 const build=(name,fragment,primitive)=>{const m=new pc.ShaderMaterial({uniqueName:name,attributes:attrs,vertexGLSL:vertex,fragmentGLSL:fragment});m.blendType=pc.BLEND_ADDITIVEALPHA;m.depthWrite=false;m.depthTest=true;m.cull=pc.CULLFACE_NONE;m.update();const mesh=new pc.Mesh(device);mesh.setPositions(new Float32Array([0,0,0,0,0,0]));mesh.setColors(new Float32Array(8));mesh.update(primitive);const e=new pc.Entity(name),mi=new pc.MeshInstance(mesh,m,e);mi.cull=false;e.addComponent('render',{meshInstances:[mi],layers:[pc.LAYERID_WORLD]});app.root.addChild(e);return [mesh,mi,m]};
 [particleMesh,particleInstance,particleMat]=build('ResidueV03Particles',`varying vec4 vColor;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float a=(.68*exp(-r*r*18.)+.32*exp(-r*r*3.))*(1.-smoothstep(.75,1.,r));gl_FragColor=vec4(vColor.rgb,vColor.a*a);}`,pc.PRIMITIVE_POINTS);
 [lineMesh,lineInstance,lineMat]=build('ResidueV03Filaments',`varying vec4 vColor;void main(){gl_FragColor=vColor;}`,pc.PRIMITIVE_LINES);
}
function updateMesh(mesh,p,c,primitive){if(!p.length){p.push(0,0,0,0,0,0);c.push(0,0,0,0,0,0,0,0)}mesh.setPositions(new Float32Array(p));mesh.setColors(new Float32Array(c));mesh.update(primitive);}

function cameraAt(time){
 const z=3.25-7.65*time/D,reverse=$('reverse').checked,zz=reverse?-1.15-z:z;
 const [cx,gy]=corridor(zz),ahead=zz+(reverse?1.55:-1.55),[tx,ty]=corridor(ahead),x=cx+Number($('offset').value),h=Number($('height').value)+.27;
 cam.setPosition(x,gy-.49+h,zz);cam.lookAt(V(tx+Number($('offset').value),ty-.43+h,ahead),V(0,-1,0));cam.camera.fov=35;
}
function draw(time){
 cameraAt(time);const points=[],pointColors=[],lines=[],lineColors=[],sources=[],density=+($('density').value),show=$('graphics').checked,spill=$('spill').checked;
 const push=(p,c,a)=>{if(a<.015)return;points.push(...p);pointColors.push(...c,clamp(a))};
 const line=(p,q,c,a)=>{if(a<.025)return;lines.push(...p,...q);lineColors.push(...c,clamp(a),...c,clamp(a))};
 const emit=(p,c,k,r)=>{if(k>.014)sources.push({p,c,k,r})};
 for(const n of network)n.signal=sampleNode(n,time);
 for(const n of network){const {p:a,c}=n.signal;if(a<.03)continue;
 // The measured AABB is the actual emitter: its corner/edge samples are deposited into the light field.
 const pad=.008,lo=n.lo.map(v=>v-pad),hi=n.hi.map(v=>v+pad),corners=Array.from({length:8},(_,i)=>lo.map((v,j)=>i&(1<<j)?hi[j]:v));
 const box= n.seed<density*.38 && a>.12,soft=clamp(.13+n.energy*.13,.13,.26);
 if(box){for(let i=0;i<8;i++){for(let j=0;j<3;j++){if(i&(1<<j))continue;const q=corners[i|(1<<j)],p=corners[i];line(p,q,c,a*.64);emit(p.map((v,k)=>(v+q[k])*.5),c,a*.085,soft);}push(corners[i],c,a*.8);}
 const axis=n.extent.indexOf(Math.max(...n.extent)),p=n.p.slice(),q=n.p.slice();p[axis]=lo[axis]-.02;q[axis]=hi[axis]+.02;line(p,q,c,a*.28);
 }else{push(n.p,c,a*.55);emit(n.p,c,a*.20,soft);}
 for(let k=0;k<Math.min(24,n.cells.length);k++){const cell=n.cells[Math.floor(k*n.cells.length/Math.min(24,n.cells.length))];if(cell.seed>density)continue;const v=cell.p,phase=.45+.55*Math.pow(.5+.5*Math.sin(time*2.1+cell.seed*24),2);push(v,c,a*phase*.65);
 if(cell.seed<.16&&a>.12){const age=(time*.42+cell.seed*17)%1,p=v.map((x,i)=>x+cell.normal[i]*age*.065);push(p,c,a*(1-age)*.55);}}
 }
 for(const e of links){const A=e.a.signal,B=e.b.signal,a=Math.max(A.p,B.p)*.73;if(a<.055||e.a.seed>density)continue;const c=A.p>B.p?A.c:B.c,p=e.a.p,q=e.b.p;
 // Connections follow measured neighbour positions. Moving packets emit light at their current world coordinates.
 const pointsOnEdge=Array.from({length:6},(_,i)=>p.map((v,j)=>mix(v,q[j],i/5)));
 for(let i=0;i<5;i++){const strength=a*(.35+.65*Math.pow(.5+.5*Math.sin(time*2.6-i*.8+e.a.seed*12),2));line(pointsOnEdge[i],pointsOnEdge[i+1],c,strength*.72);if(i===1||i===3)emit(pointsOnEdge[i],c,strength*.075,.19);}
 const f=(time*.65+e.a.seed*7)%1,packet=p.map((v,i)=>mix(v,q[i],f));push(packet,c,a);emit(packet,c,a*.36,.16);
 for(let k=1;k<=5;k++){const t=Math.max(0,f-k*.027),trail=p.map((v,i)=>mix(v,q[i],t));push(trail,c,a*(1-k/6)*.75);}
 }
 // Bounded, deterministic light deposition, not a screen overlay or ghost-centred point lights.
 sources.sort((a,b)=>b.k-a.k);const chosen=sources.slice(0,420);
 const peak=bakeLight(spill?chosen:[]);
 mat.setParameter('uAmbient',+($('ambient').value));mat.setParameter('uPower',+($('light').value));mat.update();
 updateMesh(particleMesh,points,pointColors,pc.PRIMITIVE_POINTS);updateMesh(lineMesh,lines,lineColors,pc.PRIMITIVE_LINES);particleInstance.visible=show;lineInstance.visible=show;
 $('chapter').textContent='Measured field / '+network.length+' regions / '+chosen.length+' active emission samples';
 Object.assign(window.spatialResidueState,{time,frames:window.spatialResidueState.frames+1,particles:points.length/3,lines:lines.length/6,lights:chosen.length,fieldPeak:peak});
}
function makeAudio(){
 const rate=48000,n=rate*D,l=new Float32Array(n),r=new Float32Array(n),score=readings.map((e,i)=>({time:e.start,notes:[0,3,7,10,14].map((v,j)=>55*Math.pow(2,(v+(i%3)*2+12*(j%2))/12)),gain:clamp(Math.log1p(e.count)/10,.25,.85),pan:e.root.side===0?-.55:e.root.side===1?.55:0,d:12}));
 let seed=3231,low=0,mid=0;
 for(let i=0;i<n;i++){const t=i/rate,env=sm(t/2.2)*(1-sm((t-D+3)/3));seed=(Math.imul(seed,1664525)+1013904223)>>>0;const white=seed/4294967296*2-1;low=.9994*low+.0006*white;mid=.96*mid+.04*white;const bed=.018*Math.sin(t*2*Math.PI*41.203)+low*.25+mid*.007;let left=bed,right=bed;for(const e of score){const age=t-e.time;if(age<0||age>e.d)continue;const a=sm(age/.8)*Math.exp(-age*.22)*e.gain;let v=0;for(let j=0;j<e.notes.length;j++){const f=e.notes[j],dt=age-j*.38;if(dt>0)v+=Math.sin(2*Math.PI*f*dt+.18*Math.sin(t*.3+j))*.009*sm(dt/.06)*Math.exp(-dt*.45);}left+=v*a*(1-e.pan);right+=v*a*(1+e.pan);}l[i]=env*left;r[i]=env*right;}return {rate,l,r};
}
let audioData;
function stopAudio(){if(source){try{source.stop()}catch{}source=null}}
function audioAt(){stopAudio();if(muted||!audio||!playing)return;audioData??=makeAudio();if(!buffer){buffer=audio.createBuffer(2,audioData.l.length,audioData.rate);buffer.copyToChannel(audioData.l,0);buffer.copyToChannel(audioData.r,1)}source=audio.createBufferSource();source.buffer=buffer;source.connect(audio.destination);source.start(0,Math.min(t,D-.01))}
function seek(x){t=clamp(x,0,D);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 48.00';if(playing){epoch=performance.now()-t*1000;audioAt()}}
function pause(){playing=false;stopAudio();$('play').textContent='Play'}
function play(){if(t>=D)seek(0);playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';audioAt()}
function wav(){audioData??=makeAudio();const {l,r,rate}=audioData,b=new ArrayBuffer(44+l.length*4),v=new DataView(b);const s=(o,x)=>{for(let i=0;i<x.length;i++)v.setUint8(o+i,x.charCodeAt(i))};s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,l.length*4,true);for(let i=0;i<l.length;i++){v.setInt16(44+i*4,clamp(l[i],-1,1)*32767,true);v.setInt16(46+i*4,clamp(r[i],-1,1)*32767,true)}return new Uint8Array(b)}
async function capture(){if(!ready||rendering)return;pause();rendering=true;$('render').disabled=$('play').disabled=$('seek').disabled=true;try{const {Zip,ZipPassThrough}=await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');const chunks=[];const zip=new Zip((err,data,final)=>{if(err)throw err;chunks.push(data)});const add=(name,bytes)=>{const f=new ZipPassThrough(name);zip.add(f);f.push(bytes,true)};app.resizeCanvas(1200,400);for(let i=0;i<D*FPS;i++){seek(i/FPS);await new Promise(resolve=>{let n=0;const cb=()=>{if(++n>=3){app.off('postrender',cb);resolve()}};app.on('postrender',cb)});const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not read canvas');add('frames/'+String(i).padStart(5,'0')+'.png',new Uint8Array(await blob.arrayBuffer()));status('Rendering frame '+(i+1)+' / '+D*FPS)}add('spatial-residue.wav',wav());add('README.txt',new TextEncoder().encode('Spatial Residue v.03 | 1200x400 | 24 fps | 48 seconds. Frames 00000–01151 and matching stereo WAV.'));zip.end();const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));const a=document.createElement('a');a.href=url;a.download='spatial-residue-v03-1200x400.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Frame sequence and WAV exported.')}catch(e){status('Export failed: '+e.message)}finally{rendering=false;$('render').disabled=$('play').disabled=$('seek').disabled=false;seek(0)}}
async function load(file){$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1200,400);device.maxPixelRatio=1;app.resizeCanvas(1200,400);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(cam);cameraAt(0);app.start();status('Loading photographic Gaussian capture…');objectURL=URL.createObjectURL(file);const asset=new pc.Asset('Freeman Alley','gsplat',{url:objectURL,filename:file.name});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});cloud=new pc.Entity('Freeman Alley');cloud.addComponent('gsplat',{asset,unified:true});app.root.addChild(cloud);installLight();setupParticles();let previousFrame='';app.on('update',()=>{if(!ready)return;if(playing&&!rendering){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 48.00';if(t>=D)pause()}const key=[t,...['ambient','light','density','offset','height'].map(k=>$(k).value),$('reverse').checked,$('graphics').checked,$('spill').checked].join('|');if(key!==previousFrame){previousFrame=key;draw(t)}});ready=true;window.spatialResidueState.ready=true;$('prompt').hidden=true;for(const k of ['play','sound','seek','render'])$(k).disabled=false;status(window.spatialResidueState.sourceCount.toLocaleString()+' Gaussians / '+field.length.toLocaleString()+' measured cells / '+network.length+' measured regions / '+links.length+' graph connections.');seek(0);}catch(e){console.error(e);window.spatialResidueState.error=e.message;status('Load failed: '+e.message);$('file').disabled=false;canvas.hidden=true;app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL)}}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value)};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;audioAt()}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
