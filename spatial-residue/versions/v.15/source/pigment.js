// Chromatic migration: a deterministic, conserved parcel model on measured colour patches.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,sm=x=>{x=clamp(x);return x*x*(3-2*x)},TAU=Math.PI*2;
const rand=n=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,k)=>a.map(x=>x*k),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),len=a=>Math.hypot(...a),unit=a=>mul(a,1/(len(a)||1)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dist=(a,b)=>len(sub(a,b)),lerp=(a,b,t)=>a.map((x,i)=>mix(x,b[i],t)),off=(c,k)=>add(c.p,mul(c.normal,k)),lum=c=>dot(c,[.2126,.7152,.0722]),chroma=c=>Math.max(...c)-Math.min(...c);
const G={min:[-1.16,-1.42,-5.48],size:[2.72,1.84,9.04],n:[64,44,208],tiles:8};G.w=(G.n[0]+2)*G.tiles;G.h=(G.n[1]+2)*Math.ceil(G.n[2]/G.tiles);
const voxel=(x,y,z)=>(((Math.floor(z/G.tiles)*(G.n[1]+2)+y+1)*G.w+(z%G.tiles)*(G.n[0]+2)+x+1)*4);
const grid=p=>p.map((v,i)=>(v-G.min[i])/G.size[i]*(G.n[i]-1));
function average(cells,key){return [0,1,2].map(i=>cells.reduce((sum,c)=>sum+c[key][i],0)/Math.max(1,cells.length));}
function hue(c){const max=Math.max(...c),min=Math.min(...c),d=max-min;if(d<1e-5)return 0;return ((max===c[0]?(c[1]-c[2])/d:max===c[1]?2+(c[2]-c[0])/d:4+(c[0]-c[1])/d)+6)%6/6;}
function colorDistance(a,b){const aa=unit(sub(a,[lum(a),lum(a),lum(a)])),bb=unit(sub(b,[lum(b),lum(b),lum(b)]));return dist(a,b)*.65+(1-dot(aa,bb))*.12;}
function patch(root,blocked,limit,match){
 const queue=[root],seen=new Set([root]),out=[];
 while(queue.length&&out.length<limit){const c=queue.shift();if(blocked.has(c)||!match(c)||dist(c.p,root.p)>.40)continue;out.push(c);
  const next=(c.neighbors||[]).filter(q=>!seen.has(q)&&!blocked.has(q)&&dot(q.normal,root.normal)>.50).sort((a,b)=>dist(a.p,root.p)-dist(b.p,root.p));
  for(const q of next){seen.add(q);queue.push(q);}
 }
 return out;
}
export function buildPigments(field,D,corridor){
 const walls=field.filter(c=>c.rgb?.every(Number.isFinite)&&Math.abs(c.normal[1])<.72&&c.p[1]<corridor(c.p[2])[1]-.055);
 for(const c of walls){const near=(c.neighbors||[]).filter(q=>q.rgb);let delta=0;for(const q of near)delta+=dist(c.rgb,q.rgb);c.pigmentScore=chroma(c.rgb)*.84+delta/Math.max(1,near.length)*.20;}
 // Stratify roots through the camera route; strong chromatic paint, not invented colours.
 const used=new Set(),targets=new Set(),events=[],bands=Array.from({length:24},()=>[]);
 for(const c of walls){const z=c.p[2];if(z<-3.8||z>2.65)continue;bands[clamp(Math.floor((2.65-z)/6.45*24),0,23)].push(c);}
 for(let band=0;band<bands.length;band++){
  const sorted=bands[band].filter(c=>chroma(c.rgb)>.105&&c.pigmentScore>.12).sort((a,b)=>b.pigmentScore-a.pigmentScore);
  let picked=0;
  for(const root of sorted){
   if(picked>=2||used.has(root)||targets.has(root)||events.some(e=>dist(e.root.p,root.p)<.22))continue;
   const source=patch(root,used,105,c=>c.rgb&&!targets.has(c)&&chroma(c.rgb)>.075&&colorDistance(root.rgb,c.rgb)<.24);
   if(source.length<6)continue;
   const pigment=average(source,'rgb'),center=average(source,'p'),[cx,gy]=corridor(center[2]),side=Math.sign(center[0]-cx)||1;
   const candidates=walls.filter(c=>!used.has(c)&&!targets.has(c)&&!source.includes(c)&&Math.sign(c.p[0]-corridor(c.p[2])[0])!==side&&Math.abs(c.p[2]-center[2])<.72&&Math.abs(c.p[1]-center[1])<.30&&dist(c.p,center)>.24);
   candidates.sort((a,b)=>((chroma(a.rgb)*.75+Math.abs(a.p[2]-center[2]-.12)*.4+Math.abs(a.p[1]-center[1])*.35))-((chroma(b.rgb)*.75+Math.abs(b.p[2]-center[2]-.12)*.4+Math.abs(b.p[1]-center[1])*.35)));
   let destination=[],destRoot=null;
   for(const c of candidates.slice(0,45)){destination=patch(c,targets,Math.min(110,Math.max(20,source.length)),q=>q.rgb&&!used.has(q)&&!source.includes(q)&&Math.abs(q.p[1]-c.p[1])<.35);if(destination.length>=6){destRoot=c;break;}}
   if(!destRoot)continue;
   // Infer a plausible underlying surface from nearby less chromatic, similarly oriented samples.
   const substrateCandidates=walls.filter(c=>!source.includes(c)&&dist(c.p,center)<.37&&dot(c.normal,root.normal)>.72&&chroma(c.rgb)<chroma(pigment)*.55&&Math.abs(dot(sub(c.p,center),root.normal))<.085);
   const gray=clamp(lum(pigment)*.65+.15,.16,.65),substrate=substrateCandidates.length>=4?average(substrateCandidates,'rgb'):[gray*.98,gray,gray*1.025];
   source.forEach(c=>used.add(c));destination.forEach(c=>targets.add(c));
   const start=clamp((2.9-center[2]-.95)/5*D+picked*1.25+rand(band*37+picked)*1.6,band*.19,D-9);
   const seed=rand(band*127+picked*71+13),travel=3.5+seed*2.0,release=2.8,arrival=start+travel;
   const targetCenter=average(destination,'p'),targetColor=average(destination,'rgb'),inherited=lerp(pigment,targetColor,.08+.12*seed);
   const parcels=Array.from({length:Math.min(900,Math.max(210,source.length*8))},(_,i)=>{
    const r=rand(i*71+seed*1111),a=source[i%source.length],b=destination[Math.floor(rand(i*31+seed*713)*destination.length)],p0=off(a,.012),p3=off(b,.016);
    const mid=lerp(p0,p3,.5),height=.10+.25*r,along=(r-.5)*.23;
    const p1=add(off(a,.15+.13*r),[(cx-p0[0])*.13,-height,along]);
    const p2=add(off(b,.13+.11*r),[(cx-p3[0])*.11,-height*.72,-along]);
    return {p0,p1,p2,p3,a,b,delay:release*rand(i*47+seed*117),duration:travel*(.85+.15*rand(i*29+seed*111)),color:lerp(a.rgb,pigment,.12),seed:r};
   });
   events.push({root,source,destination,center,targetCenter,pigment,substrate,inherited,start,release,travel,arrival,seed,parcels,mass:source.reduce((n,c)=>n+c.n,0),hue:hue(pigment)});picked++;
  }
 }
 events.sort((a,b)=>a.start-b.start);
 const src=new Uint8Array(G.w*G.h*4),dst=new Uint8Array(src.length),times=new Uint8Array(src.length);
 // Premultiplied colour + smooth mask. Local 3D splats cover measured points, not rectangular screen patches.
 function stamp(c,color,start,mask,arr,channel){
  const q=grid(c.p),v=q.map(Math.round);
  for(let z=Math.max(0,v[2]-2);z<=Math.min(G.n[2]-1,v[2]+2);z++)for(let y=Math.max(0,v[1]-2);y<=Math.min(G.n[1]-1,v[1]+2);y++)for(let x=Math.max(0,v[0]-2);x<=Math.min(G.n[0]-1,v[0]+2);x++){
   const p=[x,y,z].map((n,i)=>G.min[i]+G.size[i]*n/(G.n[i]-1)),d=sub(p,c.p),along=dot(d,c.normal),tangent=Math.max(0,dot(d,d)-along*along);
   const weight=mask*Math.exp(-tangent/(.045*.045)-along*along/(.022*.022)),a=Math.round(clamp(weight)*255),index=voxel(x,y,z);
   if(a<5||a<=arr[index+3])continue;
   for(let k=0;k<3;k++)arr[index+k]=Math.round(clamp(color[k])*a);arr[index+3]=a;times[index+channel]=Math.round(clamp(start/D)*a);
  }
 }
 for(const e of events){for(const c of e.source)stamp(c,e.substrate,e.start,.99,src,0);for(const c of e.destination)stamp(c,e.inherited,e.arrival,.95,dst,1);}
 // Copy border texels into each padded tile so bilinear samples cannot bleed across slices.
 for(let z=0;z<G.n[2];z++)for(let y=-1;y<=G.n[1];y++)for(let x=-1;x<=G.n[0];x++){
  if(x>=0&&x<G.n[0]&&y>=0&&y<G.n[1])continue;
  const from=voxel(clamp(x,0,G.n[0]-1),clamp(y,0,G.n[1]-1),z),to=voxel(x,y,z);
  for(const arr of [src,dst,times])arr.copyWithin(to,from,from+4);
 }
 return {events,src,dst,times,grid:G,D,sourceCells:used.size,destinationCells:targets.size,totalMass:events.reduce((a,e)=>a+e.mass,0)};
}
function trajectory(p,u,t){
 const v=1-u,center=[0,1,2].map(i=>v*v*v*p.p0[i]+3*v*v*u*p.p1[i]+3*v*u*u*p.p2[i]+u*u*u*p.p3[i]);
 const envelope=Math.sin(Math.PI*u),phase=p.seed*TAU+u*7+t*.45,axis=unit(sub(p.p3,p.p0)),side=unit(cross(axis,[0,-1,0]));
 return add(center,add(mul(side,envelope*(.013+.030*p.seed)*Math.sin(phase)),[0,-envelope*.035*Math.cos(phase*1.27),0]));
}
export function drawPigments(scene,time,density,depth,push,line,emit,flags){
 let active=0,air=0,eroded=0,deposited=0,sourceMarks=0,settled=0;
 for(const e of scene.events){
  const release=sm((time-e.start)/e.release),arrive=sm((time-e.arrival)/e.release);eroded+=release*e.mass;deposited+=arrive*e.mass;
  if(time<e.start||time>e.start+e.release+e.travel+2.5)continue;
  const visibility=Math.max(sm((depth(e.center)-.05)/.45)*(1-sm((depth(e.center)-3.4)/1.5)),sm((depth(e.targetCenter)-.05)/.45)*(1-sm((depth(e.targetCenter)-3.4)/1.5)));
  if(visibility<.015)continue;active++;
  const lift=c=>c.map(v=>Math.pow(clamp(v),1.3)*.83+.018);
  // During release, the moving colour starts on exactly the sampled pigment, not an arbitrary emitter.
  if(flags.growth)for(const [i,c] of e.source.entries()){
   const delay=rand(i*37+e.seed*97)*e.release,age=time-e.start-delay,a=sm(age/.20)*(1-sm((age-.38)/.65))*visibility;
   if(a<.02)continue;const color=lift(c.rgb),p=off(c,.019),q=off(c,.019+.048*sm(age/.6));push(p,color,a,.8+c.weight*.9);push(q,color,a*.8,.58);line(p,q,color,a*.25);sourceMarks++;
  }
  if(flags.field)for(const [i,p] of e.parcels.entries()){
   if(rand(i*53+e.seed*191)>density)continue;
   const u=(time-e.start-p.delay)/p.duration;if(u<0||u>1)continue;
   const a=sm(u/.065)*(1-sm((u-.9)/.1))*visibility,color=lift(lerp(p.color,e.inherited,u*.13)),q=trajectory(p,u,time);
   const size=.55+1.45*p.seed*p.seed;push(q,color,a*(.52+.48*p.seed),size);air++;
   if(p.seed>.78&&u>.02){const lag=.012+.032*p.seed;line(trajectory(p,Math.max(0,u-lag),time-.04),q,color,a*.40);}
   if(i%91===0)emit(q,color,a*.34,.115+.055*p.seed);
  }
  if(flags.wave)for(const [i,c] of e.destination.entries()){
   const delay=rand(i*29+e.seed*173)*e.release,age=time-e.arrival-delay,a=sm(age/.10)*(1-sm((age-.7)/.85))*visibility;
   if(a<.015)continue;const color=lift(e.inherited),p=off(c,.022);push(p,color,a,.65+c.weight*1.2);settled++;
   for(let j=0;j<4;j++){const r=rand(i*71+j*37),q=off(c,.015+(1-sm(age/1.4))*(.015+.045*r));q[2]+=(r-.5)*.026;push(q,color,a*.65,.5+r*.6);}
   if(i%16===0)emit(off(c,.04),color,a*.25,.13);
  }
 }
 return {active,air,sourceMarks,settled,eroded,deposited,inTransit:Math.max(0,eroded-deposited),totalMass:scene.totalMass};
}
export function pigmentScore(scene){
 const events=scene.events.map(e=>{
  const degree=[0,2,3,5,7,9,10][Math.min(6,Math.floor(e.hue*7))],mass=clamp(e.source.length/105),sat=chroma(e.pigment),frequency=110*2**(degree/12),pan=Math.sign(e.center[0]-e.targetCenter[0])*.62;
  const notes=[{time:e.start+.12,f:frequency,duration:1.15,pan,strength:.3+.7*mass,seed:e.seed},{time:e.arrival,f:frequency*1.5,duration:1.4,pan:-pan,strength:.42+.45*sat,seed:e.seed*.91}];
  for(let j=0;j<Math.min(5,Math.ceil(mass*6));j++){const c=e.source[Math.floor(j*e.source.length/5)],step=Math.floor(hue(c.rgb)*7),f=frequency*2**([0,2,3,5,7,9,10][Math.min(6,step)]/12);
   notes.push({time:e.start+j*.44+e.seed*.15,f,duration:.35+chroma(c.rgb)*.70,pan:mix(pan,-pan,j/5),strength:.23+.6*chroma(c.rgb),seed:rand(j*71+e.seed*173)});}
  return {time:e.start,duration:e.release+e.travel,kind:Math.floor(e.hue*5)%5,frequency,pan,seed:e.seed,ch:[mass,sat,lum(e.pigment),clamp(dist(e.center,e.targetCenter)/1.1)],notes};
 });
 return {duration:scene.D,events};
}
export function makePigmentTextures(pc,device,scene){
 return [scene.src,scene.dst,scene.times].map((data,i)=>{const t=new pc.Texture(device,{name:'Pigment volume '+i,width:G.w,height:G.h,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});t.lock().set(data);t.unlock();return t;});
}
export const pigmentGLSL=String.raw`
 uniform sampler2D uPigSource,uPigTarget,uPigTime;
 uniform float uPigSeconds,uPigDuration,uPigErase,uPigDeposit;
 vec4 pigSlice(sampler2D tex,vec3 g,float z){
  vec2 tile=vec2(mod(z,8.),floor(z/8.));
  vec2 uv=(tile*vec2(66.,46.)+g.xy+vec2(1.5))/vec2(528.,1196.);
  return textureLod(tex,uv,0.);
 }
 vec4 pigSample(sampler2D tex,vec3 g){
  float z=floor(g.z);return mix(pigSlice(tex,g,z),pigSlice(tex,g,min(207.,z+1.)),fract(g.z));
 }
 vec3 pigmentTransfer(vec3 p,vec3 original){
  vec3 q=(p-vec3(-1.16,-1.42,-5.48))/vec3(2.72,1.84,9.04);
  if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return original;
  vec3 g=q*vec3(63.,43.,207.);
  vec4 a=pigSample(uPigSource,g),b=pigSample(uPigTarget,g),t=pigSample(uPigTime,g);
  float start=t.r/max(a.a,.0001)*uPigDuration,end=t.g/max(b.a,.0001)*uPigDuration;
  float removal=smoothstep(start,start+2.8,uPigSeconds)*smoothstep(.025,.65,a.a)*uPigErase;
  float deposition=smoothstep(end,end+2.8,uPigSeconds)*smoothstep(.025,.65,b.a)*uPigDeposit;
  float l=dot(original,vec3(.2126,.7152,.0722));
  vec3 substrate=a.rgb/max(a.a,.0001),pig=b.rgb/max(b.a,.0001);
  // Preserve small-scale texture, but replace the paint colour and most contrast in the inferred area.
  substrate*=.86+.28*l;
  return mix(mix(original,substrate,removal),pig*(.84+.31*l),deposition);
 }
`;
