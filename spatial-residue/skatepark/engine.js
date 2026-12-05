import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=48,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>$('status').textContent=s;
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const palette=[[1,.68,.32],[.47,.79,1],[.75,.91,.72],[.83,.65,1],[1,.49,.32],[.59,.87,.99]];
const oldRoute=[[3.3,.075,.26],[2.2,.075,.273],[1.2,.08,.283],[.2,.10,.266],[-.8,.19,.25],[-1.8,.25,.23],[-2.8,.40,.25],[-3.8,.45,.244],[-4.8,.48,.245]];
let route=oldRoute;function corridor(z){for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i];if(z>=b[0]){const q=clamp((a[0]-z)/(a[0]-b[0]));return [mix(a[1],b[1],q),mix(a[2],b[2],q)]}}return route.at(-1).slice(1)}
let readings=[],network=[],links=[],lightTex,lineMesh,lineInstance,lineMat;
const grid={nx:48,ny:32,nz:128,tiles:8,min:[-1,-1,-1],max:[1,1,1]};
let unit=1, bounds, axis=2, up=-1, floorNodes=[], skatePaths=[], viewAxis=2;
grid.w=grid.nx*grid.tiles;grid.h=grid.ny*Math.ceil(grid.nz/grid.tiles);
grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
const volume=new Float32Array(grid.w*grid.h*3);
const palette3=[[.47,.83,.98],[.97,.72,.39],[.70,.92,.83],[.66,.75,1]];
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function deriveNetwork(){
 const groups=new Map(),size=unit*.043;
 for(const c of field){const key=c.p.map(v=>Math.floor(v/size)).join(',');let g=groups.get(key);if(!g){g={p:[0,0,0],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],normal:[0,0,0],n:0,weight:0,luma:0,cells:[]};groups.set(key,g)}g.cells.push(c);g.n+=c.n;g.weight+=c.weight;g.luma+=c.luma;for(let j=0;j<3;j++){g.p[j]+=c.p[j]*c.n;g.lo[j]=Math.min(g.lo[j],c.p[j]-c.extent);g.hi[j]=Math.max(g.hi[j],c.p[j]+c.extent);g.normal[j]+=c.normal[j]*c.n;}}
 const candidates=[...groups.values()].map(g=>{g.p=g.p.map(v=>v/g.n);g.normal=g.normal.map(v=>v/(Math.hypot(...g.normal)||1));g.luma/=g.cells.length;g.extent=g.hi.map((v,i)=>clamp(v-g.lo[i],unit*.003,unit*.10));g.energy=clamp(Math.log1p(g.n)/6,.25,1);return g});
 const bins=Array.from({length:28},()=>[]);for(const g of candidates)bins[clamp(Math.floor((g.p[axis]-bounds.lo[axis])/(bounds.hi[axis]-bounds.lo[axis])*28),0,27)].push(g);
 network=bins.flatMap(b=>b.sort((a,b)=>b.n-a.n).slice(0,65)).map((g,i)=>({...g,id:i,seed:hash(i+331),adj:[],side:g.p[0]<bounds.mid[0]?0:1}));
 links=[];for(const a of network){const possible=network.filter(b=>b.id!==a.id&&dist(a.p,b.p)<unit*.095&&Math.abs(a.normal.reduce((v,n,i)=>v+n*b.normal[i],0))>.22).sort((b,c)=>dist(a.p,b.p)-dist(a.p,c.p)).slice(0,5);for(const b of possible){if(a.adj.some(q=>q.id===b.id))continue;a.adj.push(b);b.adj.push(a);links.push({a,b,len:dist(a.p,b.p)})}}
 floorNodes=network.filter(n=>Math.abs(n.normal[1])>.43&&n.adj.length>=2);
 if(floorNodes.length<12)floorNodes=network.filter(n=>n.adj.length>=2);
 const candidatesRoots=floorNodes.slice().sort((a,b)=>b.n-a.n), roots=[];
 for(const n of candidatesRoots){if(roots.every(r=>dist(r.p,n.p)>unit*.17))roots.push(n);if(roots.length>=8)break;}
 readings=roots.map((root,i)=>{const distances=new Float32Array(network.length).fill(Infinity),used=new Uint8Array(network.length);distances[root.id]=0;for(let k=0;k<network.length;k++){let u=-1,best=Infinity;for(let j=0;j<network.length;j++)if(!used[j]&&distances[j]<best){best=distances[j];u=j}if(u<0)break;used[u]=1;for(const b of network[u].adj){const d=best+dist(network[u].p,b.p);if(d<distances[b.id])distances[b.id]=d;}}return {root,distances,start:1.0+i*5.5,color:palette3[i%palette3.length],count:root.n};});
 // Synthetic skate trajectories: walk connected measured surfaces, prefer horizontal continuity.
 skatePaths=roots.map((root,i)=>{let path=[root],prev=null,current=root;for(let k=0;k<45;k++){const choices=current.adj.filter(n=>n!==prev&&Math.abs(n.normal[1])>.36&&Math.abs(n.p[1]-current.p[1])<unit*.043);if(!choices.length)break;const direction=prev?current.p.map((v,j)=>v-prev.p[j]):[Math.cos(i*2),0,Math.sin(i*2)];choices.sort((a,b)=>{const score=n=>{const d=n.p.map((v,j)=>v-current.p[j]);return d.reduce((z,v,j)=>z+v*direction[j],0)/(Math.hypot(...d)*Math.hypot(...direction)||1)-.7*path.slice(-8).filter(q=>q===n).length};return score(b)-score(a)});prev=current;current=choices[0];path.push(current)}const length=[0];for(let j=1;j<path.length;j++)length.push(length[j-1]+dist(path[j].p,path[j-1].p));return {path,length,total:length.at(-1),start:i*5.5+1,color:palette3[i%palette3.length]}}).filter(p=>p.total>unit*.13);
 if(!network.length||!links.length||!readings.length)throw Error('No connected measured surface network found');
 Object.assign(window.spatialResidueState,{clusters:network.length,connections:links.length,events:readings.length,skatePaths:skatePaths.length});
}
function sampleNode(n,time){let power=0,color=[0,0,0];const camDepth=mix(bounds.lo[axis],bounds.hi[axis],time/D);
 const baseline=.028*Math.exp(-(((n.p[axis]-camDepth)/(unit*.22))**2));power=baseline;color=[baseline*.5,baseline*.75,baseline];
 for(const e of readings){const distance=e.distances[n.id];if(!Number.isFinite(distance))continue;const age=time-e.start-distance/(unit*.065);
 if(age<0||age>12)continue;const attack=sm(age/.6),decay=Math.exp(-age*.29),packet=.28+.72*Math.pow(.5+.5*Math.cos(age*3.7-distance/unit*12),3);const k=attack*decay*packet*n.energy;
 power+=k;for(let j=0;j<3;j++)color[j]+=e.color[j]*k;}
 const p=clamp(power,0,1.5);return {p,c:color.map(v=>v/Math.max(power,.0001))};
}
async function measure(file){
 const head=await file.slice(0,65536).text(),end=head.indexOf('end_header');if(end<0)throw Error('Invalid PLY header');
 const nl=head.indexOf('\n',end);if(nl<0)throw Error('Incomplete PLY header');const h=head.slice(0,nl+1),vertex=h.split(/element vertex \d+\r?\n/)[1]?.split(/\r?\n(?:element |end_header)/)[0]||'',count=+h.match(/element vertex (\d+)/)?.[1],props=[...vertex.matchAll(/^property (?:float|float32) (\w+)\r?$/gm)].map(m=>m[1]);
 if(!h.includes('binary_little_endian')||!count||props.length!==vertex.split(/\r?\n/).filter(l=>l.startsWith('property ')).length||!['x','y','z','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3','f_dc_0','f_dc_1','f_dc_2'].every(p=>props.includes(p)))throw Error('Expected original uncompressed binary Gaussian PLY with float properties');
 const stride=props.length*4,offset=nl+1,ix=Object.fromEntries(props.map((p,i)=>[p,i*4]));if(offset+count*stride>file.size)throw Error('Incomplete PLY file');
 // First pass: robust scene extent estimated from spatially distributed records, not hard-coded alley coordinates.
 const samples=[[],[],[]];for(let start=0;start<count;start+=40000){const n=Math.min(40000,count-start),dv=new DataView(await file.slice(offset+start*stride,offset+(start+n)*stride).arrayBuffer());for(let i=0;i<n;i+=Math.max(1,Math.ceil(count/45000))){const o=i*stride,p=['x','y','z'].map(k=>dv.getFloat32(o+ix[k],true)),alpha=dv.getFloat32(o+ix.opacity,true);if(p.every(Number.isFinite)&&alpha>-1)for(let j=0;j<3;j++)samples[j].push(p[j]);}}
 if(samples[0].length<100)throw Error('Insufficient valid Gaussian samples');
 for(const a of samples)a.sort((a,b)=>a-b);const q=(a,f)=>a[Math.floor((a.length-1)*f)];
 const lo=samples.map(a=>q(a,.025)),hi=samples.map(a=>q(a,.975)),mid=lo.map((v,j)=>(v+hi[j])/2);axis=hi[0]-lo[0]>hi[2]-lo[2]?0:2;unit=Math.max(hi[0]-lo[0],hi[2]-lo[2],1e-5);bounds={lo,hi,mid};grid.min=lo.map(v=>v-unit*.06);grid.max=hi.map(v=>v+unit*.06);grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
 const map=new Map(),voxel=unit*.010,step=Math.max(1,Math.ceil(count/650000));
 for(let start=0;start<count;start+=30000){const n=Math.min(30000,count-start),dv=new DataView(await file.slice(offset+start*stride,offset+(start+n)*stride).arrayBuffer());for(let i=0;i<n;i++){if((start+i)%step)continue;const o=i*stride,get=k=>dv.getFloat32(o+ix[k],true),p=['x','y','z'].map(get),alpha=1/(1+Math.exp(-get('opacity')));if(!p.every(Number.isFinite)||alpha<.3||p.some((v,j)=>v<grid.min[j]||v>grid.max[j]))continue;const size=Math.exp(Math.max(get('scale_0'),get('scale_1'),get('scale_2')));if(size>unit*.055||size<unit*.000035)continue;const sc=[get('scale_0'),get('scale_1'),get('scale_2')],minor=sc.indexOf(Math.min(...sc)),qw=get('rot_0'),qx=get('rot_1'),qy=get('rot_2'),qz=get('rot_3'),ql=Math.hypot(qw,qx,qy,qz)||1,rot=new pc.Quat(qx/ql,qy/ql,qz/ql,qw/ql),v=rot.transformVector(V(minor===0?1:0,minor===1?1:0,minor===2?1:0)),normal=[v.x,v.y,v.z];if(normal[1]<0)normal.forEach((_,j)=>normal[j]*=-1);const ijk=p.map(x=>Math.floor(x/voxel)),key=ijk.join(',');let c=map.get(key);if(!c){c={ijk,p:[0,0,0],n:0,alpha:0,normal:[0,0,0],luma:0,extent:0};map.set(key,c)}c.n++;c.alpha+=alpha;for(let j=0;j<3;j++){c.p[j]+=p[j];c.normal[j]+=normal[j];}c.extent+=size;c.luma+=clamp(.5+.282095*(get('f_dc_0')*.2126+get('f_dc_1')*.7152+get('f_dc_2')*.0722));}if(start%150000===0)status('Measuring Gaussian positions, normals and density… '+Math.round(start/count*100)+'%');}
 field=[...map.values()].filter(c=>c.n>=2).map((c,i)=>({...c,p:c.p.map(v=>v/c.n),weight:clamp(Math.log1p(c.n)/3.3,.25,1),seed:hash(i*7+3),normal:c.normal.map(v=>v/(Math.hypot(...c.normal)||1)),luma:c.luma/c.n,extent:c.extent/c.n}));
 const bins=Array.from({length:40},()=>[]);for(const c of field)bins[clamp(Math.floor((c.p[axis]-lo[axis])/(hi[axis]-lo[axis])*40),0,39)].push(c);field=bins.flatMap(g=>g.sort((a,b)=>b.n-a.n).slice(0,600));if(field.length<100)throw Error('Insufficient measured surface cells');deriveNetwork();
 Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:links.length,bounds,unit});
}
function installLight(){
 mat=app.scene.gsplat.material;
 if(!mat?.getShaderChunks)throw Error('Gaussian light material unavailable');
 lightTex=new pc.Texture(device,{name:'Measured emissive network volume',width:grid.w,height:grid.h,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
 mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',`
 uniform float uAmbient,uPower;
 uniform vec3 uFieldMin,uFieldSize;
 uniform sampler2D uResidueField;
 void modifySplatCenter(inout vec3 center){}
 void modifySplatRotationScale(vec3 originalCenter,vec3 modifiedCenter,inout vec4 rotation,inout vec3 scale){}
 vec3 sliceLight(vec3 g,float z){
 vec2 tile=vec2(mod(z,8.),floor(z/8.));
 vec2 uv=(tile*vec2(48.,32.)+g.xy+vec2(.5))/vec2(384.,512.);
 return texture2D(uResidueField,uv).rgb*3.;
 }
 vec3 irradiance(vec3 p){
 vec3 q=(p-uFieldMin)/uFieldSize;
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
 mat.setParameter('uResidueField',lightTex);mat.setParameter('uFieldMin',new Float32Array(grid.min));mat.setParameter('uFieldSize',new Float32Array(grid.max.map((v,i)=>v-grid.min[i])));mat.setParameter('uAmbient',.025);mat.setParameter('uPower',2.4);mat.update();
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
 const reverse=$('reverse').checked,flip=$('flip').checked,side=$('side').checked,up=flip?1:-1,travel=side?(axis===0?2:0):axis,cross=travel===0?2:0,sign=reverse?-1:1;
 const p=bounds.mid.slice(),target=bounds.mid.slice(),span=bounds.hi[travel]-bounds.lo[travel],width=bounds.hi[cross]-bounds.lo[cross],f=clamp(time/D);
 p[travel]=bounds.mid[travel]+sign*mix(-.52,.10,f)*span;p[cross]+=Number($('offset').value)*width*3;
 const horizontal=floorNodes.filter(n=>Math.abs(n.p[travel]-p[travel])<span*.18&&Math.abs(n.p[cross]-p[cross])<width*.35).map(n=>n.p[1]).sort((a,b)=>a-b);
 const ground=horizontal.length?horizontal[Math.floor((horizontal.length-1)*(up<0?.80:.20))]:bounds.mid[1]-up*(bounds.hi[1]-bounds.lo[1])*.25;
 p[1]=ground+up*unit*(.10+Number($('height').value)*.20);target[travel]=p[travel]+sign*unit*.30;target[cross]=p[cross];target[1]=ground+up*unit*.025;
 cam.setPosition(...p);cam.lookAt(V(...target),V(0,up,0));cam.camera.fov=46;cam.camera.nearClip=unit*.001;cam.camera.farClip=unit*12;
}
function draw(time){
 cameraAt(time);const points=[],pointColors=[],lines=[],lineColors=[],sources=[],density=+($('density').value),show=$('graphics').checked,spill=$('spill').checked;
 const push=(p,c,a)=>{if(a<.015)return;points.push(...p);pointColors.push(...c,clamp(a))};
 const line=(p,q,c,a)=>{if(a<.025)return;lines.push(...p,...q);lineColors.push(...c,clamp(a),...c,clamp(a))};
 const emit=(p,c,k,r)=>{if(k>.014)sources.push({p,c,k,r})};
 for(const n of network)n.signal=sampleNode(n,time);
 for(const n of network){const {p:a,c}=n.signal;if(a<.03)continue;
 // The measured AABB is the actual emitter: its corner/edge samples are deposited into the light field.
 const pad=unit*.0016,lo=n.lo.map(v=>v-pad),hi=n.hi.map(v=>v+pad),corners=Array.from({length:8},(_,i)=>lo.map((v,j)=>i&(1<<j)?hi[j]:v));
 const box= n.seed<density*.38 && a>.12,soft=unit*(.032+n.energy*.035);
 if(box){for(let i=0;i<8;i++){for(let j=0;j<3;j++){if(i&(1<<j))continue;const q=corners[i|(1<<j)],p=corners[i];line(p,q,c,a*.64);emit(p.map((v,k)=>(v+q[k])*.5),c,a*.085,soft);}push(corners[i],c,a*.8);}
 const axis=n.extent.indexOf(Math.max(...n.extent)),p=n.p.slice(),q=n.p.slice();p[axis]=lo[axis]-.02;q[axis]=hi[axis]+.02;line(p,q,c,a*.28);
 }else{push(n.p,c,a*.55);emit(n.p,c,a*.20,soft);}
 for(let k=0;k<Math.min(24,n.cells.length);k++){const cell=n.cells[Math.floor(k*n.cells.length/Math.min(24,n.cells.length))];if(cell.seed>density)continue;const v=cell.p,phase=.45+.55*Math.pow(.5+.5*Math.sin(time*2.1+cell.seed*24),2);push(v,c,a*phase*.65);
 if(cell.seed<.16&&a>.12){const age=(time*.42+cell.seed*17)%1,p=v.map((x,i)=>x+cell.normal[i]*age*unit*.014);push(p,c,a*(1-age)*.55);}}
 }
 for(const e of links){const A=e.a.signal,B=e.b.signal,a=Math.max(A.p,B.p)*.73;if(a<.055||e.a.seed>density)continue;const c=A.p>B.p?A.c:B.c,p=e.a.p,q=e.b.p;
 // Connections follow measured neighbour positions. Moving packets emit light at their current world coordinates.
 const pointsOnEdge=Array.from({length:6},(_,i)=>p.map((v,j)=>mix(v,q[j],i/5)));
 for(let i=0;i<5;i++){const strength=a*(.35+.65*Math.pow(.5+.5*Math.sin(time*2.6-i*.8+e.a.seed*12),2));line(pointsOnEdge[i],pointsOnEdge[i+1],c,strength*.72);if(i===1||i===3)emit(pointsOnEdge[i],c,strength*.075,unit*.046);}
 const f=(time*.65+e.a.seed*7)%1,packet=p.map((v,i)=>mix(v,q[i],f));push(packet,c,a);emit(packet,c,a*.36,unit*.043);
 for(let k=1;k<=5;k++){const t=Math.max(0,f-k*.027),trail=p.map((v,i)=>mix(v,q[i],t));push(trail,c,a*(1-k/6)*.75);}
 }
 // Simulated skate traces travel on connected measured surfaces, depositing light at their actual coordinates.
 if($('traces').checked){const up=$('flip').checked?1:-1;for(const sk of skatePaths){const age=time-sk.start;if(age<0||age>13)continue;const speed=unit*.09,travel=age*speed;if(travel>sk.total)continue;
 const positionAt=d=>{let i=1;while(i<sk.length.length-1&&sk.length[i]<d)i++;const a=sk.path[i-1].p,b=sk.path[i].p,f=clamp((d-sk.length[i-1])/(sk.length[i]-sk.length[i-1]||1));return a.map((v,j)=>mix(v,b[j],f));};
 const p=positionAt(travel),q=positionAt(Math.max(0,travel-unit*.016)),v=p.map((x,j)=>x-q[j]),fade=sm(age/.4)*sm((sk.total-travel)/(unit*.05));
 for(let k=0;k<44;k++){const d=travel-k*unit*.0028;if(d<0)break;const a=positionAt(d),b=positionAt(Math.max(0,d-unit*.0028));a[1]+=up*unit*.004;b[1]+=up*unit*.004;const power=fade*Math.exp(-k*.072);line(a,b,sk.color,power*.88);if(k%3===0)emit(a,sk.color,power*.14,unit*.045);}
 // A sparse ghost skeleton, not recorded human motion: body orientation follows the surface tangent.
 const len=Math.hypot(v[0],v[2])||1,forward=[v[0]/len,0,v[2]/len],across=[-forward[2],0,forward[0]],h=unit*.061;
 const body=(f,y,w=0)=>p.map((x,j)=>x+forward[j]*f*h+across[j]*w*h+(j===1?up*y*h:0));
 const ankleA=body(.18,.04,-.13),ankleB=body(-.19,.04,.13),hip=body(-.04,.43),neck=body(.08,.77),head=body(.13,.94),kneeA=body(.27,.24,-.10),kneeB=body(.04,.22,.13),handA=body(.28,.48,-.43),handB=body(-.20,.53,.43);
 const ghost=fade*.24;for(const [a,b] of [[ankleA,kneeA],[kneeA,hip],[ankleB,kneeB],[kneeB,hip],[hip,neck],[neck,head],[neck,handA],[neck,handB],[body(-.34,.015),body(.34,.015)]])line(a,b,sk.color,ghost);push(head,sk.color,ghost*.8);emit(p,sk.color,fade*.20,unit*.052);
 }}
 // Bounded, deterministic light deposition, not a screen overlay or ghost-centred point lights.
 sources.sort((a,b)=>b.k-a.k);const chosen=sources.slice(0,380);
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
async function capture(){if(!ready||rendering)return;pause();rendering=true;$('render').disabled=$('play').disabled=$('seek').disabled=true;try{const {Zip,ZipPassThrough}=await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');const chunks=[];const zip=new Zip((err,data,final)=>{if(err)throw err;chunks.push(data)});const add=(name,bytes)=>{const f=new ZipPassThrough(name);zip.add(f);f.push(bytes,true)};app.resizeCanvas(1200,400);for(let i=0;i<D*FPS;i++){seek(i/FPS);await new Promise(resolve=>{let n=0;const cb=()=>{if(++n>=3){app.off('postrender',cb);resolve()}};app.on('postrender',cb)});const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not read canvas');add('frames/'+String(i).padStart(5,'0')+'.png',new Uint8Array(await blob.arrayBuffer()));status('Rendering frame '+(i+1)+' / '+D*FPS)}add('spatial-residue.wav',wav());add('README.txt',new TextEncoder().encode('Spatial Residue Skatepark v.01 | 1200x400 | 24 fps | 48 seconds. Frames 00000–01151 and matching stereo WAV.'));zip.end();const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));const a=document.createElement('a');a.href=url;a.download='spatial-residue-skatepark-v01-1200x400.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Frame sequence and WAV exported.')}catch(e){status('Export failed: '+e.message)}finally{rendering=false;$('render').disabled=$('play').disabled=$('seek').disabled=false;seek(0)}}
async function load(file){$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1200,400);device.maxPixelRatio=1;app.resizeCanvas(1200,400);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(cam);cameraAt(0);app.start();status('Loading photographic Gaussian capture…');objectURL=URL.createObjectURL(file);const asset=new pc.Asset('Skatepark','gsplat',{url:objectURL,filename:file.name});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});cloud=new pc.Entity('Skatepark');cloud.addComponent('gsplat',{asset,unified:true});app.root.addChild(cloud);installLight();setupParticles();let previousFrame='';app.on('update',()=>{if(!ready)return;if(playing&&!rendering){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 48.00';if(t>=D)pause()}const key=[t,...['ambient','light','density','offset','height'].map(k=>$(k).value),$('reverse').checked,$('graphics').checked,$('spill').checked,$('flip').checked,$('side').checked,$('traces').checked].join('|');if(key!==previousFrame){previousFrame=key;draw(t)}});ready=true;window.spatialResidueState.ready=true;$('prompt').hidden=true;for(const k of ['play','sound','seek','render'])$(k).disabled=false;status(window.spatialResidueState.sourceCount.toLocaleString()+' Gaussians / '+field.length.toLocaleString()+' measured cells / '+network.length+' measured regions / '+links.length+' graph connections.');seek(0);}catch(e){console.error(e);window.spatialResidueState.error=e.message;status('Load failed: '+e.message);$('file').disabled=false;canvas.hidden=true;app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL)}}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value)};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;audioAt()}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
