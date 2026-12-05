import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=48,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>$('status').textContent=s;
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const palette=[[1,.68,.32],[.47,.79,1],[.75,.91,.72],[.83,.65,1],[1,.49,.32],[.59,.87,.99]];
const route=[[3.3,.075,.26],[2.2,.075,.273],[1.2,.08,.283],[.2,.10,.266],[-.8,.19,.25],[-1.8,.25,.23],[-2.8,.40,.25],[-3.8,.45,.244],[-4.8,.48,.245]];
function corridor(z){for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i];if(z>=b[0]){const q=clamp((a[0]-z)/(a[0]-b[0]));return [mix(a[1],b[1],q),mix(a[2],b[2],q)]}}return route.at(-1).slice(1)}
const memories=[{name:'Conversation',start:2,end:11,z:1.7,kind:0,pair:true},{name:'Waiting',start:10,end:18,z:.6,kind:1,pair:false},{name:'A dropped object',start:17,end:26,z:-.5,kind:2,pair:true},{name:'Photograph',start:24,end:33,z:-1.6,kind:3,pair:false},{name:'A dance',start:31,end:40,z:-2.75,kind:4,pair:true},{name:'Farewell',start:39,end:47,z:-3.9,kind:5,pair:true}];
let readings=[];
const particles=Array.from({length:4000},(_,i)=>{const u=hash(i*5),v=hash(i*5+1),w=hash(i*5+2);const z=2*u-1,phi=6.2831853*v,r=Math.sqrt(1-z*z);return {seg:i%15,u:hash(i*5+3),a:[r*Math.cos(phi),z,r*Math.sin(phi)],r:Math.pow(w,.35),seed:hash(i*5+4)}});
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
 readings=memories.map((m,i)=>{const [cx,gy]=corridor(m.z);const near=field.filter(c=>Math.abs(c.p[2]-m.z)<.65&&Math.abs(c.p[0]-cx)<.85);const chosen=[];for(const side of [-1,1]){const g=near.filter(c=>(c.p[0]-cx)*side>.18||c.p[1]>gy-.08).sort((a,b)=>b.weight-a.weight);for(const c of g){if(chosen.length>=4+(side===1?4:0))break;if(chosen.every(d=>Math.hypot(...d.p.map((v,j)=>v-c.p[j]))>.16))chosen.push(c)}}return {m,cells:chosen.length?chosen:near.slice(0,6),count:near.reduce((n,c)=>n+c.n,0),luma:near.reduce((n,c)=>n+c.luma,0)/Math.max(1,near.length)}});Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:edges.length});
}
function figures(time){
 const out=[];for(const m of memories){const age=time-m.start,d=m.end-m.start,opacity=sm(age/1.6)*(1-sm((age-d+1.7)/1.7));if(opacity<.002)continue;
 const [cx,gy]=corridor(m.z);for(let j=0;j<(m.pair?2:1);j++){const side=j?1:-1,phase=age*1.7+j*2.1;
 const dance=m.kind===4,leave=m.kind===5,move=dance?.065*Math.sin(phase):leave?.12*sm((age-4)/3)*side:0;
 const x=cx+side*(m.pair?.125:.19)+move,z=m.z+(j?.025:-.025)+ (dance?.04*Math.cos(phase):leave?.16*sm((age-4)/3)*side:0);
 out.push({x,z,ground:gy,yaw:m.pair?(j?-Math.PI/2:Math.PI/2):.65,opacity,kind:m.kind,age,phase,side,color:palette[m.kind],seed:m.kind*2+j});
 }}return out;
}
function skeleton(f,time){
 const p=f.phase,k=f.kind,age=f.age,beat=.5+.5*Math.sin(p*1.3),turn=f.side===-1?1:0;
 const speech=k===0?Math.pow(.5+.5*Math.sin(p*.75+turn*3),2):0, crouch=k===2&&f.side===-1?sm((age-1)/1.1)*(1-sm((age-6)/1.2)):0;
 const photo=k===3?sm((age-1)/1.4)*(1-sm((age-6)/1.2)):0,dance=k===4?1:0,wave=k===5?sm((age-1)/1.2)*(1-sm((age-5)/1.2)):0;
 const bend=.15*crouch,bob=.009*Math.sin(p)+dance*.013*Math.sin(p*2),lean=k===1?.018:0;
 const P=(x,y,z=0)=>[x+lean*(y/.5),y-bend*(y/.5)+bob,z+.07*crouch*(y/.5)];
 const hip=P(0,.275),chest=P(0,.39),neck=P(0,.446),head=P(0,.486,.01*Math.sin(p*.6));
 const ls=P(-.065,.414),rs=P(.065,.414),le=P(-.088,.33+.055*photo+.04*dance,.04*photo+.045*speech),re=P(.09,.33+.045*speech+.06*photo+.085*wave+.04*dance,.035+.03*speech);
 const lh=P(-.06-.045*dance,.255+.14*photo+.08*dance,.02+.12*photo+.03*crouch),rh=P(.066+.045*dance,.255+.15*photo+.09*speech+.20*wave+.09*dance,.025+.11*photo+.07*speech+.04*Math.sin(p*2)*wave);
 const lp=P(-.033,.26),rp=P(.033,.26),lk=[-.04,.14-.07*crouch,.10*crouch+.025*dance*Math.sin(p)],rk=[.04,.14-.04*crouch,.075*crouch-.025*dance*Math.sin(p)],lf=[-.045,.022,.023*dance*Math.cos(p)],rf=[.045,.022,-.023*dance*Math.cos(p)];
 return [[hip,chest,.066],[chest,neck,.045],[head,head,.038],[ls,rs,.025],[ls,le,.022],[le,lh,.016],[rs,re,.022],[re,rh,.016],[lp,lk,.033],[lk,lf,.022],[rp,rk,.033],[rk,rf,.022],[hip,lp,.034],[hip,rp,.034],[neck,head,.023]];
}
function world(f,x,y,z){return [f.x+Math.cos(f.yaw)*x+Math.sin(f.yaw)*z,f.ground-y,f.z-Math.sin(f.yaw)*x+Math.cos(f.yaw)*z]}
function installLight(){
 mat=app.scene.gsplat.material;
 if(!mat?.getShaderChunks)throw Error('Gaussian light material unavailable');
 const uniforms=Array.from({length:8},(_,i)=>'uniform vec4 uP'+i+'; uniform vec4 uC'+i+';').join('\n');
 const terms=Array.from({length:8},(_,i)=>'light+=lightAt(p,uP'+i+',uC'+i+');').join('\n');
 mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',`
 uniform float uAmbient,uPower;
 ${uniforms}
 void modifySplatCenter(inout vec3 center){}
 void modifySplatRotationScale(vec3 originalCenter,vec3 modifiedCenter,inout vec4 rotation,inout vec3 scale){}
 vec3 lightAt(vec3 p,vec4 e,vec4 c){
 vec3 d=p-e.xyz;float dist=dot(d,d)/(c.w*c.w);
 return c.rgb*e.w*exp(-dist*1.7)/(1.+dist*.45);
 }
 void modifySplatColor(vec3 p,inout vec4 col){
 vec3 albedo=max(col.rgb,vec3(0.0));
 vec3 base=albedo*vec3(.75,.85,.96)*uAmbient;
 vec3 light=vec3(0.);
 ${terms}
 vec3 reflectance=pow(clamp(albedo,0.,1.),vec3(.65));
 col.rgb=clamp(base+uPower*light*(reflectance*1.65+.035),0.,1.);
 }`);
 for(let i=0;i<8;i++){mat.setParameter('uP'+i,new Float32Array(4));mat.setParameter('uC'+i,new Float32Array([0,0,0,1]));}
 mat.setParameter('uAmbient',.19);mat.setParameter('uPower',1.4);mat.update();
 window.spatialResidueState.lightInstalled=true;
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
 const z=3.25-7.65*time/D,reverse=$('reverse').checked,zz=reverse?-1.15-z:z;
 const [cx,gy]=corridor(zz),ahead=zz+(reverse?1.55:-1.55),[tx,ty]=corridor(ahead),x=cx+Number($('offset').value),h=Number($('height').value)+.27;
 cam.setPosition(x,gy-.49+h,zz);cam.lookAt(V(tx+Number($('offset').value),ty-.43+h,ahead),V(0,-1,0));cam.camera.fov=35;
}
function draw(time){
 cameraAt(time);const fs=figures(time),positions=[],colors=[],lines=[],lineColors=[],density=+($('density').value),power=+($('light').value),sources=[];
 const push=(p,c,a)=>{if(a<.013)return;positions.push(...p);colors.push(...c,clamp(a))};
 const line=(p,q,c,a)=>{if(a<.035)return;lines.push(V(...p),V(...q));lineColors.push(C(...c,a),C(...c,a))};
 for(const f of fs){sources.push({p:[f.x,f.ground-.24,f.z],c:f.color,r:.55,k:f.opacity*1.15});}
 const active=readings.filter(({m})=>time>=m.start-1&&time<m.end+1);
 for(const a of active){const age=time-a.m.start,env=sm((age+1)/2)*(1-sm((time-a.m.end+1)/2));for(let i=0;i<a.cells.length;i++){const c=a.cells[i],phase=.35+.65*Math.pow(.5+.5*Math.sin(age*1.7-i*.67),2);sources.push({p:c.p,c:a.m.kind%2?[.46,.73,1]:[.94,.66,.32],r:.32,k:env*phase*.75});}}
 sources.sort((a,b)=>b.k-a.k);const selected=sources.slice(0,8);
 for(let i=0;i<8;i++){const q=selected[i];mat.setParameter('uP'+i,new Float32Array(q?[...q.p,q.k]:[0,0,0,0]));mat.setParameter('uC'+i,new Float32Array(q?[...q.c,q.r]:[0,0,0,1]));}
 mat.setParameter('uAmbient',+($('ambient').value));mat.setParameter('uPower',power);
 const depth=3.0-7.65*time/D;
 for(const c of field){const p=c.p;let e=0,col=[.68,.82,.87];for(const q of selected){const d=Math.hypot(p[0]-q.p[0],p[1]-q.p[1],p[2]-q.p[2]),k=q.k*Math.exp(-1.7*(d/q.r)**2);if(k>e){e=k;col=q.c}}
 const wave=Math.exp(-(((p[2]-depth+1.35)/.55)**2))*.22,phase=.5+.5*Math.sin(time*2.5+p[2]*7+c.weight*3);
 const a=clamp((e*.78+wave*phase)*c.weight);c.active=a;if(a<.045||c.seed>density)continue;
 push(p,col,a*.69);
 if(c.seed<.11&&a>.16){const normal=V(...c.normal),u=V().cross(normal,Math.abs(normal.y)>.9?V(1,0,0):V(0,1,0)).normalize(),v=V().cross(normal,u).normalize(),s=.009+clamp(c.extent,.002,.05)*.9+c.weight*.017,at=(x,y)=>[p[0]+u.x*x+v.x*y,p[1]+u.y*x+v.y*y,p[2]+u.z*x+v.z*y];
 if(c.seed<.038){const rect=[at(-s,-s*.6),at(s,-s*.6),at(s,s*.6),at(-s,s*.6)];for(let j=0;j<4;j++)line(rect[j],rect[(j+1)%4],col,a*.75)}else{line(at(-s,0),at(s,0),col,a*.7);line(at(0,-s*.4),at(0,s*.4),col,a*.5)}
 if(c.seed<.025){const d=((time*.38+c.seed*67)%1)*.07;push([p[0]+normal.x*d,p[1]+normal.y*d,p[2]+normal.z*d],col,a*.55);}
 }
 }
 for(const [a,b] of edges){const k=Math.min(a.active||0,b.active||0);if(k>.21&&a.seed<density*.35)line(a.p,b.p,[.71,.83,.84],k*.35)}
 for(const f of fs){const bones=skeleton(f,time);for(let i=0;i<particles.length*density;i++){const u=particles[i],bone=bones[u.seg],r=bone[2]*(.78+.22*u.r),center=bone[0].map((v,k)=>mix(v,bone[1][k],u.u)),decay=(1-f.opacity)*.075,swirl=.006*Math.sin(time*1.5+i*.13);const x=center[0]+u.a[0]*r+Math.sin(i+time)*decay+swirl,y=center[1]+u.a[1]*r+Math.cos(i*1.3+time)*decay,z=center[2]+u.a[2]*r;
 const fade=f.opacity*(.20+.80*u.seed)*(.76+.24*Math.sin(time*3+i*.3));push(world(f,x,y,z),f.color,fade*.47);if(u.seed>.965)push(world(f,x,y+.025,z-.07*Math.sin(time+i)),f.color,fade*.24);}
 // A few coherent, curved threads trace the performed movement without forming a skeleton overlay.
 for(let j=0;j<4;j++){const bone=bones[[4,6,8,10][j]],a=bone[0],b=bone[1];for(let k=0;k<8;k++){const at=q=>world(f,mix(a[0],b[0],q)+.016*Math.sin(q*5+time+j),mix(a[1],b[1],q),mix(a[2],b[2],q)+.008*Math.cos(q*5+time));line(at(k/8),at((k+1)/8),f.color,f.opacity*.17);}}
 }
 if(!positions.length){positions.push(0,0,0);colors.push(0,0,0,0)}particleMesh.setPositions(new Float32Array(positions));particleMesh.setColors(new Float32Array(colors));particleMesh.update(pc.PRIMITIVE_POINTS);if(lines.length)app.drawLines(lines,lineColors,true,app.scene.layers.getLayerById(pc.LAYERID_IMMEDIATE));
 $('chapter').textContent=active.map(a=>a.m.name).join(' / ')||'Residual field';
 Object.assign(window.spatialResidueState,{time,frames:window.spatialResidueState.frames+1,particles:positions.length/3,lights:selected.length,memories:active.length});
}
function makeAudio(){
 const rate=48000,n=rate*D,l=new Float32Array(n),r=new Float32Array(n),score=readings.map((a,i)=>({time:a.m.start,notes:[0,3,7,10,14].map((v,j)=>55*Math.pow(2,(v+(i%3)*2+12*(j%2))/12)),gain:clamp(Math.log1p(a.count)/14,.3,1),pan:i%2?.48:-.48,d:a.m.end-a.m.start}));
 let seed=3231,low=0,mid=0;
 for(let i=0;i<n;i++){const t=i/rate,env=sm(t/2.2)*(1-sm((t-D+3)/3));seed=(Math.imul(seed,1664525)+1013904223)>>>0;const white=seed/4294967296*2-1;low=.9994*low+.0006*white;mid=.96*mid+.04*white;const bed=.028*Math.sin(t*2*Math.PI*41.203)+.009*Math.sin(t*2*Math.PI*61.735+.3*Math.sin(t*.23))+low*.32+mid*.011;let left=bed,right=bed;for(const e of score){const age=t-e.time;if(age<0||age>e.d+3)continue;const a=sm(age/1.8)*(1-sm((age-e.d+1)/4))*e.gain;let v=0;for(let j=0;j<e.notes.length;j++){const f=e.notes[j];v+=Math.sin(2*Math.PI*f*t+.32*Math.sin(t*.3+j))*.007/(1+j*.27);const dt=age-j*.46;if(dt>0)v+=Math.sin(2*Math.PI*f*2.01*dt)*Math.exp(-dt*1.15)*.008*sm(dt/.08);}left+=v*a*(1-e.pan);right+=v*a*(1+e.pan);}l[i]=env*left;r[i]=env*right;}return {rate,l,r};
}
let audioData;
function stopAudio(){if(source){try{source.stop()}catch{}source=null}}
function audioAt(){stopAudio();if(muted||!audio||!playing)return;audioData??=makeAudio();if(!buffer){buffer=audio.createBuffer(2,audioData.l.length,audioData.rate);buffer.copyToChannel(audioData.l,0);buffer.copyToChannel(audioData.r,1)}source=audio.createBufferSource();source.buffer=buffer;source.connect(audio.destination);source.start(0,Math.min(t,D-.01))}
function seek(x){t=clamp(x,0,D);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 48.00';if(playing){epoch=performance.now()-t*1000;audioAt()}}
function pause(){playing=false;stopAudio();$('play').textContent='Play'}
function play(){if(t>=D)seek(0);playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';audioAt()}
function wav(){audioData??=makeAudio();const {l,r,rate}=audioData,b=new ArrayBuffer(44+l.length*4),v=new DataView(b);const s=(o,x)=>{for(let i=0;i<x.length;i++)v.setUint8(o+i,x.charCodeAt(i))};s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,l.length*4,true);for(let i=0;i<l.length;i++){v.setInt16(44+i*4,clamp(l[i],-1,1)*32767,true);v.setInt16(46+i*4,clamp(r[i],-1,1)*32767,true)}return new Uint8Array(b)}
async function capture(){if(!ready||rendering)return;pause();rendering=true;$('render').disabled=$('play').disabled=$('seek').disabled=true;try{const {Zip,ZipPassThrough}=await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');const chunks=[];const zip=new Zip((err,data,final)=>{if(err)throw err;chunks.push(data)});const add=(name,bytes)=>{const f=new ZipPassThrough(name);zip.add(f);f.push(bytes,true)};app.resizeCanvas(1200,400);for(let i=0;i<D*FPS;i++){seek(i/FPS);await new Promise(resolve=>{let n=0;const cb=()=>{if(++n>=3){app.off('postrender',cb);resolve()}};app.on('postrender',cb)});const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not read canvas');add('frames/'+String(i).padStart(5,'0')+'.png',new Uint8Array(await blob.arrayBuffer()));status('Rendering frame '+(i+1)+' / '+D*FPS)}add('spatial-residue.wav',wav());add('README.txt',new TextEncoder().encode('Spatial Residue v.02 | 1200x400 | 24 fps | 48 seconds. Frames 00000–01151 and matching stereo WAV.'));zip.end();const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));const a=document.createElement('a');a.href=url;a.download='spatial-residue-v02-1200x400.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Frame sequence and WAV exported.')}catch(e){status('Export failed: '+e.message)}finally{rendering=false;$('render').disabled=$('play').disabled=$('seek').disabled=false;seek(0)}}
async function load(file){$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1200,400);device.maxPixelRatio=1;app.resizeCanvas(1200,400);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(cam);cameraAt(0);app.start();status('Loading photographic Gaussian capture…');objectURL=URL.createObjectURL(file);const asset=new pc.Asset('Freeman Alley','gsplat',{url:objectURL,filename:file.name});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});cloud=new pc.Entity('Freeman Alley');cloud.addComponent('gsplat',{asset,unified:true});app.root.addChild(cloud);installLight();setupParticles();app.on('update',()=>{if(!ready)return;if(playing&&!rendering){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 48.00';if(t>=D)pause()}draw(t)});ready=true;window.spatialResidueState.ready=true;$('prompt').hidden=true;for(const k of ['play','sound','seek','render'])$(k).disabled=false;status(window.spatialResidueState.sourceCount.toLocaleString()+' Gaussians / '+field.length.toLocaleString()+' measured cells / '+edges.length.toLocaleString()+' neighbour connections.');seek(0);}catch(e){console.error(e);window.spatialResidueState.error=e.message;status('Load failed: '+e.message);$('file').disabled=false;canvas.hidden=true;app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL)}}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value)};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;audioAt()}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
