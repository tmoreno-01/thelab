let pc; const nextFrame=()=>new Promise(r=>setTimeout(r,0));
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=60,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>{$('status').textContent=s;$('loadMessage').textContent=s;};
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const palette=[[1,.68,.32],[.47,.79,1],[.75,.91,.72],[.83,.65,1],[1,.49,.32],[.59,.87,.99]];
let score=[],scoreReady=false,glowFrame=0,raySeed=1,master=null,emitters=[],rayStats={},collisionField=[];const BPM=96,PPQ=480,BEAT=.625,scale=[0,2,3,6,7,9,10],hues=[[.48,.76,1],[1,.70,.32],[.83,.91,1],[.95,.43,.19]];
let readings=[],network=[],links=[],lightTex,lineMesh,lineInstance,lineMat;
const grid={nx:48,ny:32,nz:128,tiles:8,min:[-1,-1,-1],max:[1,1,1]};
let unit=1, bounds, axis=2, up=-1, floorNodes=[], skatePaths=[], viewAxis=2;
grid.w=grid.nx*grid.tiles;grid.h=grid.ny*Math.ceil(grid.nz/grid.tiles);
grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
const volume=new Float32Array(grid.w*grid.h*3);
const palette3=[[.47,.83,.98],[.97,.72,.39],[.70,.92,.83],[.66,.75,1]];
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function rotateAxis(x,y,z,w,i){return i===0?[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)]:i===1?[2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)]:[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)];}
const add3=(a,b)=>a.map((v,j)=>v+b[j]),sub3=(a,b)=>a.map((v,j)=>v-b[j]),mul3=(a,k)=>a.map(v=>v*k),dot3=(a,b)=>a.reduce((v,x,j)=>v+x*b[j],0),norm3=a=>mul3(a,1/(Math.hypot(...a)||1)),cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
let spatialIndex,cellSize,traceMin,traceMax;
function deriveNetwork(){
 // Collision proxies are local tangent discs derived from measured Gaussian cells, not decorative graph edges.
 network=collisionField.filter(c=>c.n>=1&&Math.hypot(...c.normal)>.5).map((c,i)=>({...c,id:i,adj:[],cells:[c],energy:clamp(Math.log1p(c.n)/5,.12,1)}));
 if(network.length<30)throw Error('Not enough measured surface cells to trace light');
 cellSize=unit*.032;traceMin=grid.min.slice();traceMax=grid.max.slice();spatialIndex=new Map();
 for(const n of network){n.radius=clamp(unit*.010+Math.min(n.extent,unit*.012),unit*.008,unit*.022);const k=n.p.map(v=>Math.floor(v/cellSize)).join(',');let a=spatialIndex.get(k);if(!a)spatialIndex.set(k,a=[]);a.push(n);}
 // Emitter origins are chosen from relatively empty positions just off measured surface patches.
 const ranked=field.slice().sort((a,b)=>b.n-a.n),pool=ranked.slice(0,Math.min(ranked.length,4000)),anchors=[];
 for(let k=0;k<8;k++){let best=null,bs=-Infinity;for(let i=0;i<pool.length;i+=3){const n=pool[i],spread=anchors.length?Math.min(...anchors.map(a=>dist(a.p,n.p)))/unit:1;const val=spread*2+.18*hash(i+k*97)+.10*Math.log1p(n.n);if(val>bs){best=n;bs=val;}}if(best&&anchors.every(a=>dist(a.p,best.p)>unit*.06))anchors.push(best);}
 emitters=anchors.map((a,i)=>{let normal=a.normal.slice();if(dot3(normal,sub3(bounds.mid,a.p))<0)normal=mul3(normal,-1);return {p:add3(a.p,mul3(normal,unit*.045)),anchor:a,normal,id:i};});
 if(!emitters.length)throw Error('No emitter anchors');floorNodes=network.filter(n=>Math.abs(n.normal[1])>.5);links=[];buildScore();
 Object.assign(window.spatialResidueState,{clusters:network.length,connections:0,emitters:emitters.length});
}
function rayHit(origin,direction,ignore=-1){
 // Traverse the spatial hash in small increments; test actual tangent-disc intersections along the ray.
 const d=norm3(direction),maxT=unit*2.5,step=cellSize*.48,visited=new Set();let best=null,bt=maxT;
 for(let t=unit*.002;t<bt&&t<maxT;t+=step){
 const p=add3(origin,mul3(d,t));if(p.some((v,j)=>v<traceMin[j]-cellSize*2||v>traceMax[j]+cellSize*2))break;
 const k=p.map(v=>Math.floor(v/cellSize));
 for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
 const list=spatialIndex.get([k[0]+x,k[1]+y,k[2]+z].join(','));if(!list)continue;
 for(const n of list){if(n.id===ignore||visited.has(n.id))continue;visited.add(n.id);const den=dot3(d,n.normal);if(Math.abs(den)<.055)continue;const tt=dot3(sub3(n.p,origin),n.normal)/den;if(tt<unit*.002||tt>=bt)continue;const hit=add3(origin,mul3(d,tt));if(dist(hit,n.p)>n.radius)continue;bt=tt;best={p:hit,node:n,distance:tt,normal:den>0?mul3(n.normal,-1):n.normal,incidence:Math.abs(den)};}
 }}
 return best;
}
function buildScore(){
 score=[];let launched=0,hits=0,reflections=0;const duration=D,limit=360,seed=raySeed*103;
 const norm=(v,j)=>clamp((v-bounds.lo[j])/Math.max(bounds.hi[j]-bounds.lo[j],unit*.001));
 const pitchOf=(degree,base)=>base+scale[((degree%7)+7)%7]+12*Math.floor(degree/7);
 const clocks=[.625,.9375,1.09375,1.5625],offsets=[.25,.46,.72,1.13],palette=[[.65,.84,1],[1,.57,.25],[.73,.95,.92],[.76,.69,1]];
 for(let voice=0;voice<4;voice++){
 for(let k=0;k<Math.ceil(duration/clocks[voice]);k++){
 const start=offsets[voice]+k*clocks[voice];if(start>duration-2)break;
 const phase=start/duration,activity=.25+.75*Math.sin(Math.PI*phase);if(hash(seed+voice*73+k*13)>.40+.55*activity)continue;
 const emitter=emitters[(k+voice*3)%emitters.length],origin=emitter.p.slice();
 // Scan direction evolves smoothly; aim at a measured target but the first real hit determines the sound.
 const target=field[Math.floor(hash(seed+voice*271+k*71)*field.length)],dir=norm3(sub3(target.p,origin));if(Math.hypot(...dir)<.5)continue;
 let d=dir,p=origin,previous=-1,time=start,energy=.95;launched++;
 for(let bounce=0;bounce<5&&energy>.16;bounce++){
 const hit=rayHit(p,d,previous);if(!hit)break;hits++;if(bounce)reflections++;
 const flight=clamp(hit.distance/unit*1.8,.065,1.2);time+=flight;if(time>duration-1.1)break;
 const n=hit.node,curv=1-hit.incidence,depth=norm(hit.p[1],1),mass=clamp(Math.log1p(n.n)/6),length=hit.distance/unit;
 const degree=Math.round(depth*10+length*13+curv*3),ch=bounce===0?voice:(voice+1+bounce)%4;
 const pitch=ch===0?pitchOf(Math.floor(degree/3),33):ch===3?pitchOf(Math.round(curv*5+length*7),35):pitchOf(degree+(ch===2?3:0),ch===1?45:55);
 const dur=ch===0?.65+mass*.9:ch===1?.18+curv*.52:ch===2?.08+length*.3:.12+mass*.14;
 const velocity=clamp(Math.round((36+mass*45+hit.incidence*27)*energy),18,115);
 if(score.length<limit)score.push({time,duration:Math.min(dur,duration-time),pitch:clamp(pitch,0,127),velocity,channel:ch,a:{p:p.slice()},b:{...n,p:hit.p.slice()},kind:bounce?'reflection':'laser strike',bounce,flight,incidence:hit.incidence,distance:hit.distance,energy,color:palette[voice],pan:clamp((norm(hit.p[0],0)-.5)*1.6,-.8,.8)});
 // Specular reflection about the measured tangent normal. No synthetic bounce if it escapes.
 d=norm3(sub3(d,mul3(hit.normal,2*dot3(d,hit.normal))));p=add3(hit.p,mul3(d,unit*.003));previous=n.id;energy*=.64+.15*hit.incidence;
 }
 }}
 score.sort((a,b)=>a.time-b.time||a.channel-b.channel);
 // Remove same-pitch overlaps on a MIDI track so external synths receive clean note-offs.
 const last=new Map();for(const e of score){const key=e.channel+':'+e.pitch,prev=last.get(key);if(prev&&prev.time+prev.duration>e.time)prev.duration=Math.max(.025,e.time-prev.time-.005);last.set(key,e);}
 if(!score.length)throw Error('No laser intersections found in the sampled geometry');
 rayStats={launched,hits,reflections,notes:score.length};Object.assign(window.spatialResidueState,rayStats);
}

function vlq(n){n=Math.max(0,Math.round(n));const out=[n&127];while(n>>=7)out.unshift((n&127)|128);return out;}
function midiBytes(){
 const bytes=[],u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255],ascii=s=>Array.from(s,c=>c.charCodeAt(0)),chunk=(tag,data)=>bytes.push(...ascii(tag),...u32(data.length),...data);
 chunk('MThd',[0,1,0,5,PPQ>>8,PPQ&255]);const tempo=Math.round(60000000/BPM);
 chunk('MTrk',[0,255,81,3,(tempo>>16)&255,(tempo>>8)&255,tempo&255,0,255,88,4,4,2,24,8,...vlq(D/BEAT*PPQ),255,47,0]);
 const names=['Subharmonic resonance','FM glass','Metallic reflections','Impact percussion'],program=[38,89,10,115];
 for(let ch=0;ch<4;ch++){const data=[0,255,3,names[ch].length,...ascii(names[ch]),0,192|ch,program[ch]],ev=[];
 for(const n of score.filter(n=>n.channel===ch)){ev.push([Math.round(n.time/BEAT*PPQ),1,n.pitch,n.velocity],[Math.round((n.time+n.duration)/BEAT*PPQ),0,n.pitch,0]);}
 ev.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let last=0;for(const e of ev){data.push(...vlq(e[0]-last),(e[1]?144:128)|ch,e[2],e[3]);last=e[0];}data.push(...vlq(Math.max(0,D/BEAT*PPQ-last)),255,47,0);chunk('MTrk',data);}
 return new Uint8Array(bytes);
}
function download(data,type,name){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),15000);}
function paintScore(){const c=$('roll'),ctx=c.getContext('2d');ctx.fillStyle='#090b0e';ctx.fillRect(0,0,c.width,c.height);
 for(let k=0;k<=24;k++){ctx.fillStyle='#25282c';ctx.fillRect(k*c.width/24,0,1,c.height);}
 for(const n of score){ctx.fillStyle=['#699ed4','#e6b26b','#d6e6f4','#df733b'][n.channel];ctx.fillRect(n.time/D*c.width,c.height-(n.pitch-28)/62*c.height,Math.max(2,n.duration/D*c.width),3);}
 ctx.fillStyle='#fff';ctx.fillRect(t/D*c.width,0,1,c.height);}

const PLY_TYPES={char:[1,'getInt8'],int8:[1,'getInt8'],uchar:[1,'getUint8'],uint8:[1,'getUint8'],short:[2,'getInt16'],int16:[2,'getInt16'],ushort:[2,'getUint16'],uint16:[2,'getUint16'],int:[4,'getInt32'],int32:[4,'getInt32'],uint:[4,'getUint32'],uint32:[4,'getUint32'],float:[4,'getFloat32'],float32:[4,'getFloat32'],double:[8,'getFloat64'],float64:[8,'getFloat64']};
let parsedFile=null,parsedLayout=null;
async function parsePly(file){
 const bytes=new Uint8Array(await file.slice(0,262144).arrayBuffer()),marker=[101,110,100,95,104,101,97,100,101,114];
 let offset=-1;for(let i=0;i<bytes.length-marker.length;i++){if((i===0||bytes[i-1]===10)&&marker.every((v,j)=>bytes[i+j]===v)){let k=i+marker.length;while(k<bytes.length&&bytes[k]!==10)k++;if(k<bytes.length){offset=k+1;break;}}}
 if(offset<0)throw Error('PLY header has no end_header marker');
 const header=new TextDecoder().decode(bytes.subarray(0,offset)),lines=header.trim().split(/\r?\n/).map(l=>l.trim().split(/\s+/));
 if(lines[0][0]!=='ply')throw Error('Not a PLY file');
 const format=lines.find(l=>l[0]==='format')?.[1],little=format==='binary_little_endian';
 if(!little&&format!=='binary_big_endian')throw Error('Unsupported PLY encoding: '+format+'; export binary PLY in SuperSplat');
 const elements=[];let el;
 for(const l of lines){if(l[0]==='element'){el={name:l[1],count:Number(l[2]),stride:0,props:{},list:false};elements.push(el);}else if(l[0]==='property'&&el){if(l[1]==='list'){el.list=true;continue;}const type=PLY_TYPES[l[1]];if(!type)throw Error('Unknown PLY property type '+l[1]);el.props[l[2]]={offset:el.stride,size:type[0],method:type[1]};el.stride+=type[0];}}
 let pos=offset;const vertex=elements.find(e=>e.name==='vertex'),chunk=elements.find(e=>e.name==='chunk');
 if(!vertex?.count)throw Error('PLY has no vertices');
 for(const e of elements){if(e.list){if(e===vertex||e===chunk||pos<=offset)throw Error('Variable-length properties before Gaussian data are unsupported');break;}e.offset=pos;pos+=e.count*e.stride;if(e===vertex&&pos>file.size)throw Error('Truncated vertex data');}
 const read=(view,base,e,key,fallback=0)=>{const p=e.props[key];return p?view[p.method](base+p.offset,little):fallback;};
 const packed=['packed_position','packed_rotation','packed_scale','packed_color'].every(k=>vertex.props[k]);
 if(!packed&&!['x','y','z'].every(k=>vertex.props[k]))throw Error('Unknown vertex layout: '+Object.keys(vertex.props).slice(0,16).join(', '));
 if(packed&&(!chunk||chunk.offset===undefined))throw Error('Compressed PLY missing chunk bounds');
 let chunkView=null;if(packed){if(chunk.offset+chunk.count*chunk.stride>file.size)throw Error('Truncated chunk data');chunkView=new DataView(await file.slice(chunk.offset,chunk.offset+chunk.count*chunk.stride).arrayBuffer());}
 const standard=!!vertex.props.scale_0,hasColor=!!vertex.props.f_dc_0;
 const unpack=n=>[(n>>>21)/2047,((n>>>11)&1023)/1023,(n&2047)/2047];
 const decode=(dv,o,index)=>{
 if(packed){const g=k=>read(dv,o,vertex,k)>>>0,cb=Math.floor(index/256)*chunk.stride,c=k=>read(chunkView,cb,chunk,k),p=unpack(g('packed_position')).map((v,j)=>mix(c('min_'+'xyz'[j]),c('max_'+'xyz'[j]),v)),sc=unpack(g('packed_scale')).map((v,j)=>mix(c(chunk.props['min_scale_'+j]?'min_scale_'+j:'min_scale_'+'xyz'[j]),c(chunk.props['max_scale_'+j]?'max_scale_'+j:'max_scale_'+'xyz'[j]),v));
 const q=g('packed_rotation'),largest=q>>>30,vals=[(q>>>20)&1023,(q>>>10)&1023,q&1023].map(v=>(v/1023-.5)*Math.SQRT2),quat=[];let k=0;const mag=Math.sqrt(Math.max(0,1-vals.reduce((a,v)=>a+v*v,0)));for(let j=0;j<4;j++)quat.push(j===largest?mag:vals[k++]);
 const col=g('packed_color'),rgb=[col>>>24,(col>>>16)&255,(col>>>8)&255].map((v,j)=>{const a='rgb'[j];return chunk.props['min_'+a]?mix(c('min_'+a),c('max_'+a),v/255):v/255;});
 return {p,sc,quat:[quat[3],quat[0],quat[1],quat[2]],alpha:(col&255)/255,rgb};}
 const g=(k,d=0)=>read(dv,o,vertex,k,d),p=['x','y','z'].map(k=>g(k)),sc=standard?[g('scale_0'),g('scale_1'),g('scale_2',Math.min(g('scale_0'),g('scale_1'))-2)]:null;
 const quat=[g('rot_0',1),g('rot_1'),g('rot_2'),g('rot_3')],alpha=vertex.props.opacity?1/(1+Math.exp(-g('opacity'))):1;
 const rgb=hasColor?[0,1,2].map(j=>clamp(.5+.2820947918*g('f_dc_'+j))):['red','green','blue'].map(k=>{const v=g(k,180);return clamp(vertex.props[k]?.size===1?v/255:v>1?v/255:v);});
 return {p,sc,quat,alpha,rgb};};
 return {vertex,packed,standard,format,decode};
}
async function layout(file){if(parsedFile!==file){parsedLayout=await parsePly(file);parsedFile=file;}return parsedLayout;}
async function scan(file,l,limit,fn,label){const {vertex,decode}=l,count=vertex.count,stride=vertex.stride,step=Math.max(1,Math.ceil(count/limit)),block=40000;for(let start=0;start<count;start+=block){const n=Math.min(block,count-start),dv=new DataView(await file.slice(vertex.offset+start*stride,vertex.offset+(start+n)*stride).arrayBuffer());for(let k=(step-start%step)%step;k<n;k+=step)fn(decode(dv,k*stride,start+k));if(start%200000===0||start+n===count){status(label+' '+Math.round((start+n)/count*100)+'%');await nextFrame();}}}
async function measure(file){
 const l=await layout(file),count=l.vertex.count;status('Detected '+(l.packed?'compressed Gaussian':l.standard?'standard Gaussian':'XYZ point-cloud')+' PLY / '+count.toLocaleString()+' vertices');
 const samples=[[],[],[]],records=[];
 await scan(file,l,320000,r=>{if(r.p.every(Number.isFinite)&&Number.isFinite(r.alpha)&&r.alpha>.05){records.push(r);for(let j=0;j<3;j++)samples[j].push(r.p[j]);}},'1/3 — Reading spatial samples:');
 if(records.length<100)throw Error('Only '+records.length+' valid points found');
 for(const a of samples)a.sort((a,b)=>a-b);const q=(a,f)=>a[Math.floor((a.length-1)*f)],lo=samples.map(a=>q(a,.025)),hi=samples.map(a=>q(a,.975)),mid=lo.map((v,j)=>(v+hi[j])/2);
 axis=hi[0]-lo[0]>hi[2]-lo[2]?0:2;unit=Math.max(hi[0]-lo[0],hi[2]-lo[2],hi[1]-lo[1],1e-5);bounds={lo,hi,mid};grid.min=lo.map(v=>v-unit*.06);grid.max=hi.map(v=>v+unit*.06);grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
 const map=new Map(),voxel=unit*.010;
 for(let k=0;k<records.length;k++){const {p,sc,quat,alpha,rgb}=records[k];if(alpha<.12||p.some((v,j)=>v<grid.min[j]||v>grid.max[j]))continue;const size=sc?Math.exp(Math.max(...sc)):voxel*.35;if(!Number.isFinite(size)||size>unit*.15||size<unit*.0000001)continue;const minor=sc?sc.indexOf(Math.min(...sc)):1,ql=Math.hypot(...quat)||1,normal=rotateAxis(quat[1]/ql,quat[2]/ql,quat[3]/ql,quat[0]/ql,minor);if(normal[1]<0)normal.forEach((_,j)=>normal[j]*=-1);const ijk=p.map(v=>Math.floor(v/voxel)),key=ijk.join(',');let c=map.get(key);if(!c){c={ijk,p:[0,0,0],n:0,alpha:0,normal:[0,0,0],luma:0,extent:0};map.set(key,c);}c.n++;c.alpha+=alpha;for(let j=0;j<3;j++){c.p[j]+=p[j];c.normal[j]+=normal[j];}c.extent+=size;c.luma+=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;if(k%20000===0){status('2/3 — Measuring surfaces: '+Math.round(k/records.length*100)+'%');await nextFrame();}}
 field=[...map.values()].filter(c=>c.n>=1).map((c,i)=>({...c,p:c.p.map(v=>v/c.n),weight:clamp(Math.log1p(c.n)/3.3,.25,1),seed:hash(i*7+3),normal:c.normal.map(v=>v/(Math.hypot(...c.normal)||1)),luma:c.luma/c.n,extent:c.extent/c.n}));
 collisionField=field;const bins=Array.from({length:40},()=>[]);for(const c of field)bins[clamp(Math.floor((c.p[axis]-lo[axis])/Math.max(hi[axis]-lo[axis],unit*.001)*40),0,39)].push(c);field=bins.flatMap(g=>g.sort((a,b)=>b.n-a.n).slice(0,600));if(field.length<30)throw Error('Only '+field.length+' valid spatial cells');status('3/3 — Building spatial connections and MIDI score…');await nextFrame();deriveNetwork();Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:links.length,bounds,unit,format:l.packed?'compressed':l.standard?'standard':'points'});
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
 [particleMesh,particleInstance,particleMat]=build('AftercurrentV02Particles',`varying vec4 vColor;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float a=(.68*exp(-r*r*18.)+.32*exp(-r*r*3.))*(1.-smoothstep(.75,1.,r));gl_FragColor=vec4(vColor.rgb,vColor.a*a);}`,pc.PRIMITIVE_POINTS);
 [lineMesh,lineInstance,lineMat]=build('AftercurrentV02Filaments',`varying vec4 vColor;void main(){gl_FragColor=vColor;}`,pc.PRIMITIVE_LINES);
}
function updateMesh(mesh,p,c,primitive){if(!p.length){p.push(0,0,0,0,0,0);c.push(0,0,0,0,0,0,0,0)}mesh.setPositions(new Float32Array(p));mesh.setColors(new Float32Array(c));mesh.update(primitive);}

function cameraAt(){
 const up=$('flip').checked?1:-1,az=(Number($('offset').value)+45+($('reverse').checked?180:0)+($('side').checked?90:0))*Math.PI/180;
 const radius=unit*Number($('height').value),target=bounds.mid.slice(),horizontal=radius/Math.sqrt(2);
 const p=[target[0]+Math.cos(az)*horizontal,target[1]+up*horizontal,target[2]+Math.sin(az)*horizontal];
 cam.setPosition(...p);cam.lookAt(V(...target),V(0,up,0));cam.camera.fov=43;cam.camera.nearClip=unit*.001;cam.camera.farClip=unit*15;
}
function draw(time){
 cameraAt();const points=[],pointColors=[],lines=[],lineColors=[],sources=[],density=+($('density').value),show=$('graphics').checked,spill=$('spill').checked;
 const push=(p,c,a)=>{if(a<.012)return;points.push(...p);pointColors.push(...c,clamp(a));};
 const line=(p,q,c,a)=>{if(a<.012)return;lines.push(...p,...q);lineColors.push(...c,clamp(a),...c,clamp(a));};
 const emit=(p,c,k,r)=>{if(k>.014)sources.push({p,c,k,r});};
 let active=0;
 for(const e of score){const age=time-e.time;if(age< -e.flight||age>1.25+e.duration)continue;active++;
 const p=e.a.p,q=e.b.p,c=e.color,arrival=clamp((age+e.flight)/e.flight),fade=age<0?1:Math.exp(-age*3.0),power=e.energy*(.45+.55*e.velocity/115)*fade,tip=add3(p,mul3(sub3(q,p),arrival));
 // Thin moving beams and their optical paths; the hit position is precisely the note's onset.
 line(p,tip,c,power*.85);line(p,tip,[.9,.96,1],power*.33);push(tip,c,power);
 for(let k=1;k<=9;k++){const x=add3(p,mul3(sub3(tip,p),k/9));emit(x,c,power*.055,unit*.024);}
 if(age<0)continue;
 const impact=power*Math.exp(-age*2),n=e.b.normal,u=norm3(cross3(n,Math.abs(n[1])>.8?[1,0,0]:[0,1,0])),v=norm3(cross3(n,u)),rad=unit*(.007+.028*clamp(age/.65));
 emit(q,c,impact*1.25,unit*.056);push(q,[1,.97,.91],impact);
 // Expanding tangent-plane wavefront; particles follow the measured surface cell.
 const count=Math.round(18+38*density);
 for(let k=0;k<count;k++){const a=k/count*Math.PI*2,b=(k+1)/count*Math.PI*2,x=add3(q,add3(mul3(u,Math.cos(a)*rad),mul3(v,Math.sin(a)*rad))),y=add3(q,add3(mul3(u,Math.cos(b)*rad),mul3(v,Math.sin(b)*rad)));line(x,y,c,impact*.46);if(k%6===0){push(x,c,impact*.7);emit(x,c,impact*.08,unit*.022);}}
 }
 const peak=lightTex?bakeLight(spill?sources.sort((a,b)=>b.k-a.k).slice(0,140):[]):0;
 if(mat){mat.setParameter('uAmbient',+($('ambient').value));mat.setParameter('uPower',+($('light').value));}
 updateMesh(particleMesh,points,pointColors,pc.PRIMITIVE_POINTS);updateMesh(lineMesh,lines,lineColors,pc.PRIMITIVE_LINES);particleInstance.visible=show;lineInstance.visible=show;
 $('chapter').textContent=rayStats.hits+' strikes / '+rayStats.reflections+' reflected strikes / '+score.length+' notes / '+active+' active beams';Object.assign(window.spatialResidueState,{time,frames:window.spatialResidueState.frames+1,lights:sources.length,fieldPeak:peak});
}

function glow(){const g=$('glow');g.style.opacity=$('bloom').value;if(+$('bloom').value===0)return;const ctx=g.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,0,0,g.width,g.height);const d=ctx.getImageData(0,0,g.width,g.height);for(let i=0;i<d.data.length;i+=4){const m=Math.max(d.data[i],d.data[i+1],d.data[i+2]),f=clamp((m-110)/145);d.data[i]*=f;d.data[i+1]*=f;d.data[i+2]*=f;}ctx.putImageData(d,0,0);}

function makeAudio(){
 const rate=32000,n=rate*D,l=new Float32Array(n),r=new Float32Array(n);
 for(const e of score){const f=440*Math.pow(2,(e.pitch-69)/12),start=Math.round(e.time*rate),dur=e.duration,tail=[1.1,.85,.55,.35][e.channel],limit=Math.min(n-start,Math.ceil((dur+tail)*rate)),gain=e.velocity/127*[.27,.19,.15,.23][e.channel],rough=1-e.incidence;
 for(let i=0;i<limit;i++){const t=i/rate,ph=2*Math.PI*f*t,attack=sm(t/(e.channel===0?.065:.007)),env=attack*Math.exp(-Math.max(0,t-dur)/(tail*.32));let v;
 if(e.channel===0)v=(Math.sin(ph)+.34*Math.sin(ph*1.005)+.22*Math.sin(ph*2+.5*Math.sin(ph*.503)))*Math.exp(-t*.38);
 else if(e.channel===1)v=(Math.sin(ph+(.7+rough*2.1)*Math.sin(ph*(1.41+rough*.8))*Math.exp(-t*2.7))+.22*Math.sin(ph*2.003))*Math.exp(-t*1.8);
 else if(e.channel===2)v=(Math.sin(ph+2.1*Math.sin(ph*2.76)*Math.exp(-t*9))+.25*Math.sin(ph*4.13))*Math.exp(-t*5.2);
 else {const z=Math.sin((i+1)*(e.pitch+1)*78.233)*43758.5453,noise=(z-Math.floor(z))*2-1;v=(Math.sin(2*Math.PI*(f*t+65*(1-Math.exp(-t*30))/30))*.75+noise*.25*Math.exp(-t*36))*Math.exp(-t*13);}
 const x=v*env*gain,j=start+i;l[j]+=x*Math.sqrt((1-e.pan)/2);r[j]+=x*Math.sqrt((1+e.pan)/2);}}
 let peak=0,energy=0;for(let i=0;i<n;i++){if(i>Math.round(rate*.3125))l[i]+=r[i-Math.round(rate*.3125)]*.22;if(i>Math.round(rate*.46875))r[i]+=l[i-Math.round(rate*.46875)]*.20;const end=sm((D-i/rate)/.6);l[i]*=end;r[i]*=end;peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));}
 const level=Math.min(8,.82/Math.max(peak,.001));for(let i=0;i<n;i++){l[i]=Math.tanh(l[i]*level);r[i]=Math.tanh(r[i]*level);energy+=l[i]*l[i]+r[i]*r[i];}
 Object.assign(window.spatialResidueState,{audioPeak:peak,audioRMS:Math.sqrt(energy/(2*n))});return {rate,l,r};
}

let audioData;
function stopAudio(){if(source){try{source.stop()}catch{}source=null}}
function audioAt(){stopAudio();if(muted||!audio||!playing)return;audioData??=makeAudio();if(!buffer){buffer=audio.createBuffer(2,audioData.l.length,audioData.rate);buffer.copyToChannel(audioData.l,0);buffer.copyToChannel(audioData.r,1)}source=audio.createBufferSource();source.buffer=buffer;if(!master){master=audio.createGain();master.connect(audio.destination);}master.gain.value=+$('volume').value;source.connect(master);source.start(0,Math.min(t,D-.01))}
function seek(x){t=clamp(x,0,D);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 60.00';if(playing){epoch=performance.now()-t*1000;audioAt()}}
function pause(){playing=false;stopAudio();$('play').textContent='Play with sound';$('audioState').textContent='Audio paused';}
async function play(){try{audio??=new (window.AudioContext||window.webkitAudioContext)();await audio.resume();if(audio.state!=='running')throw Error('Audio context is '+audio.state);muted=false;$('sound').textContent='Sound on';if(t>=D)seek(0);audioData??=makeAudio();playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';audioAt();$('audioState').textContent='Audio playing · '+audio.state+' · '+Math.round(window.spatialResidueState.audioRMS*1000)/1000+' RMS';}catch(e){pause();$('audioState').textContent='Audio error: '+e.message;}}
function wav(){audioData??=makeAudio();const {l,r,rate}=audioData,b=new ArrayBuffer(44+l.length*4),v=new DataView(b);const s=(o,x)=>{for(let i=0;i<x.length;i++)v.setUint8(o+i,x.charCodeAt(i))};s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,l.length*4,true);for(let i=0;i<l.length;i++){v.setInt16(44+i*4,clamp(l[i],-1,1)*32767,true);v.setInt16(46+i*4,clamp(r[i],-1,1)*32767,true)}return new Uint8Array(b)}
function capture(){if(scoreReady)download(wav(),'audio/wav','aftercurrent-v02.wav');}
function enableScore(){scoreReady=true;for(const k of ['play','sound','seek','render','midi','events','regen'])$(k).disabled=false;paintScore();}
function clockLoop(){requestAnimationFrame(clockLoop);if(playing){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 60.00';paintScore();if(t>=D)pause();}}
requestAnimationFrame(clockLoop);

async function previewFile(file){
 const l=await layout(file),props=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'],max=1100000,rows=[];let batch=new Float32Array(10000*14),used=0,count=0;
 await scan(file,l,max,r=>{if(!r.p.every(Number.isFinite)||!Number.isFinite(r.alpha)||r.alpha<=.005)return;const sc=r.sc||Array(3).fill(Math.log(unit*.0025)),alpha=clamp(r.alpha,.00001,.99999),rgb=r.rgb.map(v=>(v-.5)/.2820947918),quat=r.quat;if(![...sc,...rgb,...quat].every(Number.isFinite))return;batch.set([...r.p,...rgb,Math.log(alpha/(1-alpha)),...sc,...quat],used);used+=14;count++;if(used===batch.length){rows.push(batch);batch=new Float32Array(10000*14);used=0;}},'Preparing compatible Gaussian preview:');
 if(used)rows.push(batch.slice(0,used));if(!count)throw Error('No valid preview vertices');
 const header='ply\nformat binary_little_endian 1.0\nelement vertex '+count+'\n'+props.map(p=>'property float '+p+'\n').join('')+'end_header\n';return new Blob([header,...rows],{type:'application/octet-stream'});
}
let selectedFile=null;
async function load(file){selectedFile=file;pause();audioData=undefined;buffer=undefined;scoreReady=false;t=0;for(const k of ['play','sound','seek','render','midi','events'])$(k).disabled=true;$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);enableScore();status('Ray score ready: '+rayStats.hits+' strikes / '+rayStats.reflections+' reflections. Preparing visuals…');$('visuals').disabled=false;$('file').disabled=false;await loadVisuals();}catch(e){console.error(e);status('Analysis failed: '+e.message);$('file').disabled=false;}}
async function loadVisuals(){if(!selectedFile||!scoreReady)return;const file=selectedFile;$('visuals').disabled=true;$('file').disabled=true;try{status('Loading 3D rendering engine…');await nextFrame();pc=await import('https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs').catch(()=>import('https://unpkg.com/playcanvas@2.23.3/build/playcanvas.mjs'));status('Preparing lightweight Gaussian preview…');const preview=await previewFile(file);canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1200,400);device.maxPixelRatio=1;app.resizeCanvas(1200,400);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(cam);cameraAt(0);app.start();app.on('postrender',()=>{if(ready&&++glowFrame%2===0)glow()});status('Loading photographic preview into GPU…');objectURL=URL.createObjectURL(preview);const asset=new pc.Asset('Aftercurrent','gsplat',{url:objectURL,filename:'preview.ply'});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});cloud=new pc.Entity('Aftercurrent');cloud.addComponent('gsplat',{asset,unified:true});app.root.addChild(cloud);try{installLight();}catch(e){console.error(e);mat=null;lightTex=null;window.spatialResidueState.lightError=e.message;}setupParticles();let previousFrame='';app.on('update',()=>{if(!ready)return;const key=[t,...['ambient','light','density','offset','height'].map(k=>$(k).value),$('reverse').checked,$('graphics').checked,$('spill').checked,$('flip').checked,$('side').checked,$('bloom').value].join('|');if(key!==previousFrame){previousFrame=key;draw(t)}});ready=true;$('glow').hidden=false;window.spatialResidueState.ready=true;$('prompt').hidden=true;for(const k of ['play','sound','seek','render'])$(k).disabled=false;status(window.spatialResidueState.sourceCount.toLocaleString()+' Gaussians / '+rayStats.hits+' measured ray strikes / '+rayStats.reflections+' reflections'+(lightTex?' / relighting active':' / relighting unavailable: '+window.spatialResidueState.lightError));seek(0);}catch(e){console.error(e);window.spatialResidueState.error=e.message;status((scoreReady?'Score ready. Visual renderer failed: ':'Load failed: ')+e.message);$('file').disabled=false;canvas.hidden=true;$('glow').hidden=true;ready=false;app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL);$('visuals').disabled=false;}}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};$('visuals').onclick=loadVisuals;
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value);paintScore()};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;audioData??=makeAudio();if(playing){epoch=performance.now()-t*1000;audioAt()}}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});

$('midi').onclick=()=>{if(scoreReady)download(midiBytes(),'audio/midi','aftercurrent-v02.mid')};$('events').onclick=()=>{if(scoreReady)download(JSON.stringify({bpm:BPM,duration:D,events:score.map(e=>({time:e.time,duration:e.duration,pitch:e.pitch,velocity:e.velocity,channel:e.channel,kind:e.kind,from:e.a.p,to:e.b.p,density:e.b.n,normal:e.b.normal}))},null,2),'application/json','aftercurrent-v02-events.json')};

$('volume').oninput=()=>{if(master)master.gain.value=+$('volume').value;};$('regen').onclick=async()=>{if(!scoreReady)return;pause();raySeed++;status('Tracing new laser paths…');await nextFrame();try{buildScore();audioData=undefined;buffer=undefined;seek(0);paintScore();status(rayStats.hits+' strikes / '+rayStats.reflections+' reflections / seed '+raySeed);}catch(e){status(e.message);}};
