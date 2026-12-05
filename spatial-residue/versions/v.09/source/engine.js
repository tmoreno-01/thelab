import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs';
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=54,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>$('status').textContent=s;
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const palette=[[1,.68,.32],[.47,.79,1],[.75,.91,.72],[.83,.65,1],[1,.49,.32],[.59,.87,.99]];
const route=[[3.3,.075,.26],[2.2,.075,.273],[1.2,.08,.283],[.2,.10,.266],[-.8,.19,.25],[-1.8,.25,.23],[-2.8,.40,.25],[-3.8,.45,.244],[-4.8,.48,.245]];
function corridor(z){for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i];if(z>=b[0]){const q=clamp((a[0]-z)/(a[0]-b[0]));return [mix(a[1],b[1],q),mix(a[2],b[2],q)]}}return route.at(-1).slice(1)}
let readings=[],network=[],links=[],lightTex,lineMesh,lineInstance,lineMat; const LIGHTS=16;let features=[],measurements=[[],[]],scores=[[],[]]; let dataLayer, depthMask, bloomEffect; const MW=300,MH=100; const depths=new Float32Array(MW*MH);
const grid={nx:48,ny:32,nz:128,tiles:8,min:[-1.1,-1.35,-5.4],max:[1.5,.35,3.4]};
grid.w=grid.nx*grid.tiles;grid.h=grid.ny*Math.ceil(grid.nz/grid.tiles);
grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
const volume=new Float32Array(grid.w*grid.h*3);
const palette3=[[.75,.94,1],[.94,.91,.60],[.78,1,.60],[.65,.88,.97],[1,.80,.60]];
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function deriveNetwork(){
 const groups=new Map(),size=.16;
 for(const c of field){const key=c.p.map(v=>Math.floor(v/size)).join(',');let g=groups.get(key);if(!g){g={p:[0,0,0],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],normal:[0,0,0],n:0,weight:0,luma:0,cells:[]};groups.set(key,g)}
 g.cells.push(c);g.n+=c.n;g.weight+=c.weight;g.luma+=c.luma;for(let j=0;j<3;j++){g.p[j]+=c.p[j]*c.n;g.lo[j]=Math.min(g.lo[j],c.p[j]-c.extent);g.hi[j]=Math.max(g.hi[j],c.p[j]+c.extent);g.normal[j]+=c.normal[j]*c.n;}}
 const candidates=[...groups.values()].filter(g=>g.cells.length>=3).map(g=>{g.p=g.p.map(v=>v/g.n);g.normal=g.normal.map(v=>v/(Math.hypot(...g.normal)||1));g.luma/=g.cells.length;g.extent=g.hi.map((v,i)=>clamp(v-g.lo[i],.035,.28));g.energy=clamp(Math.log1p(g.n)/7,.20,1);g.detail=1-Math.hypot(...g.normal);return g});
 // Stratify by depth and surface side, rather than using random floating control points.
 const bins=Array.from({length:36},()=>[[],[],[]]);for(const g of candidates){const [cx,gy]=corridor(g.p[2]),k=clamp(Math.floor((3.4-g.p[2])/8.8*36),0,35),side=g.p[1]>gy-.08?2:g.p[0]<cx?0:1;g.side=side;bins[k][side].push(g)}
 network=bins.flatMap((b,i)=>b.flatMap((g,side)=>g.sort((a,b)=>b.n-a.n).filter((v,j,arr)=>!arr.slice(0,j).some(p=>dist(p.p,v.p)<.12)).slice(0,6))).map((g,i)=>({...g,id:i,seed:hash(i+331),adj:[],band:clamp(Math.floor((3.4-g.p[2])/8.8*36),0,35)}));
 links=[];for(const a of network){const possible=network.filter(b=>b.id!==a.id&&a.side===b.side&&dist(a.p,b.p)<.48&&Math.abs(a.normal.reduce((v,n,i)=>v+n*b.normal[i],0))>.25).sort((b,c)=>dist(a.p,b.p)-dist(a.p,c.p)).slice(0,3);for(const b of possible){if(a.adj.some(q=>q.id===b.id))continue;a.adj.push(b);b.adj.push(a);links.push({a,b,len:dist(a.p,b.p)})}}
 // Shortest-path distance provides actual network propagation delay.
 const roots=Array.from({length:9},(_,i)=>{const z=1.9-i*.66;const side=i%3;const near=network.filter(n=>Math.abs(n.p[2]-z)<.48);return near.filter(n=>n.side===side).sort((a,b)=>b.n-a.n)[0]||near.sort((a,b)=>b.n-a.n)[0]}).filter(Boolean);
 readings=roots.map((root,i)=>{const distances=new Float32Array(network.length).fill(Infinity),used=new Uint8Array(network.length);distances[root.id]=0;for(let k=0;k<network.length;k++){let u=-1,best=Infinity;for(let j=0;j<network.length;j++)if(!used[j]&&distances[j]<best){best=distances[j];u=j}if(u<0)break;used[u]=1;for(const b of network[u].adj){const d=best+dist(network[u].p,b.p);if(d<distances[b.id])distances[b.id]=d;}}return {root,distances,start:1.0+i*5.4,color:palette3[i%palette3.length],count:root.n};});
 if(!network.length||!links.length||!readings.length)throw Error('No connected measured surface network found');
 Object.assign(window.spatialResidueState,{clusters:network.length,connections:links.length,events:readings.length});
}
function sampleNode(n,time){
 const z=$('reverse').checked?-2.1+5*time/D:2.9-5*time/D;
 const depth=(z-n.p[2])*($('reverse').checked?-1:1);
 const view=sm((depth-.08)/.25)*(1-sm((depth-3.1)/1.45));
 const phase=1.4*time+n.p[2]*4.3+n.seed*2.0;
 const persistent=(.27+.24*Math.pow(.5+.5*Math.sin(phase*.43),2))*view*n.energy;
 let power=persistent,color=[persistent*.72,persistent*.88,persistent];
 for(const e of readings){const path=e.distances[n.id];if(!Number.isFinite(path))continue;
 const age=time-e.start-path/.32;if(age<0||age>13)continue;
 const k=sm(age/.7)*(1-sm((age-6)/7))*(.43+.57*Math.pow(.5+.5*Math.cos(age*2.1-path*3),3))*n.energy*view;
 power+=k;for(let j=0;j<3;j++)color[j]+=e.color[j]*k;}
 return {p:clamp(power,0,1.2),c:color.map(v=>v/Math.max(power,.0001))};
}

const plus=(a,b)=>a.map((v,i)=>v+b[i]),minus=(a,b)=>a.map((v,i)=>v-b[i]),scale=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((v,n,i)=>v+n*b[i],0),unit=a=>scale(a,1/(Math.hypot(...a)||1)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function deriveFeatures(){
 const map=new Map(field.map(c=>[c.ijk.join(','),c]));
 for(const c of field){c.neighbors=[];let contrast=0,rough=0,count=0;for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){if(!x&&!y&&!z)continue;const q=map.get([c.ijk[0]+x,c.ijk[1]+y,c.ijk[2]+z].join(','));if(!q||dist(c.p,q.p)>.078)continue;const align=Math.abs(dot(c.normal,q.normal));contrast+=Math.abs(c.luma-q.luma);rough+=1-align;count++;if(align>.48)c.neighbors.push(q);}
 c.salience=clamp((contrast*2.8+rough*.7)/Math.max(1,count)+.18*c.weight);}
 const ranked=network.map(n=>{
 const normal=unit(n.normal),side=Math.abs(normal[1])>.68?2:n.side,u0=unit(cross(normal,Math.abs(normal[1])>.85?[0,0,1]:[0,1,0])),v0=unit(cross(normal,u0));
 const patch=[...new Set([...n.cells,...n.cells.flatMap(c=>c.neighbors).filter(c=>dist(c.p,n.p)<.23&&Math.abs(dot(c.normal,normal))>.55)])];
 let xx=0,xy=0,yy=0;for(const c of patch){const d=minus(c.p,n.p),x=dot(d,u0),y=dot(d,v0);xx+=x*x;xy+=x*y;yy+=y*y;}
 const angle=.5*Math.atan2(2*xy,xx-yy),u=plus(scale(u0,Math.cos(angle)),scale(v0,Math.sin(angle))),v=unit(cross(normal,u)),axes=[u,v,normal],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const c of patch)for(let j=0;j<3;j++){const q=dot(minus(c.p,n.p),axes[j]);lo[j]=Math.min(lo[j],q-c.extent);hi[j]=Math.max(hi[j],q+c.extent);}
 const strength=patch.reduce((a,c)=>a+c.salience,0)/patch.length;
 return {n,normal,u,v,lo,hi,patch,side,strength,score:.48*strength+.30*n.energy+.22*clamp(patch.length/65),seed:n.seed};
 }).filter(f=>f.patch.length>=4&&Math.hypot(...f.normal)>.5);
 const bands=Array.from({length:20},()=>[[],[],[]]);for(const f of ranked)bands[clamp(Math.floor((3.4-f.n.p[2])/8.8*20),0,19)][f.side].push(f);
 features=[];for(const b of bands)for(const g of b){g.sort((a,b)=>b.score-a.score);for(const f of g)if(features.every(q=>dist(f.n.p,q.n.p)>.24)){features.push(f);break;}}
 for(const f of features){f.paths=[];const occupied=new Set(),roots=f.patch.slice().sort((a,b)=>b.salience-a.salience).slice(0,10);
 for(const root of roots){if(occupied.has(root)||f.paths.length>=4)continue;const chain=[root];let prev=null,current=root;
 for(let i=0;i<18;i++){const direction=prev?unit(minus(current.p,prev.p)):f.u;const choices=current.neighbors.filter(c=>!chain.includes(c)&&dist(c.p,f.n.p)<.45&&Math.abs(dot(c.normal,f.normal))>.45).sort((a,b)=>(b.salience*.7+dot(unit(minus(b.p,current.p)),direction)*.3-(occupied.has(b)?.6:0))-(a.salience*.7+dot(unit(minus(a.p,current.p)),direction)*.3-(occupied.has(a)?.6:0)));if(!choices.length)break;prev=current;current=choices[0];chain.push(current);occupied.add(current);}
 if(chain.length>=4)f.paths.push(chain);}
 f.kind=f.side===2?'pavement':f.strength>.28?'texture':'surface';}
 if(!features.length)throw Error('No measured features found');Object.assign(window.spatialResidueState,{features:features.length,surfacePaths:features.reduce((a,f)=>a+f.paths.length,0)});
}

const lerp3=(a,b,f)=>a.map((v,i)=>mix(v,b[i],f)),off3=(p,n,d)=>plus(p,scale(n,d));
function pathSample(path,f){
 const d=clamp(f)*path.length;let lo=0,hi=path.arc.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(path.arc[mid]<d)lo=mid;else hi=mid;}
 const u=(d-path.arc[lo])/Math.max(.00001,path.arc[hi]-path.arc[lo]),p=lerp3(path.vertices[lo],path.vertices[hi],u);
 return {p,n:unit(lerp3(path.normals[lo],path.normals[hi],u)),t:unit(minus(path.vertices[hi],path.vertices[lo]))};
}
function prepareCurrents(){
 for(const f of features){
  f.currents=[];f.motes=[];
  // Keep the measured paths of v06, interpolating their corners only within the scale of a sample.
  for(const chain of f.paths){
   const raw=chain.map(c=>off3(c.p,c.normal,.025)),vertices=[raw[0]],normals=[chain[0].normal],arc=[0];
   for(let i=1;i<raw.length;i++){
    for(let j=1;j<=3;j++){const u=j/3,p=lerp3(raw[i-1],raw[i],u),n=unit(lerp3(chain[i-1].normal,chain[i].normal,u));arc.push(arc.at(-1)+dist(p,vertices.at(-1)));vertices.push(p);normals.push(n);}
   }
   if(arc.at(-1)>.09)f.currents.push({vertices,normals,arc,length:arc.at(-1)});
  }
  // Additional short trajectories are seeded on actual, compatible neighbouring Gaussians.
  // They fan out through their captured local tangent plane; no random positions in the corridor.
  const cells=f.patch.slice().sort((a,b)=>b.salience-a.salience).slice(0,105);
  for(const [i,c] of cells.entries()){
   const choices=c.neighbors.filter(q=>Math.abs(dot(c.normal,q.normal))>.65&&dist(c.p,q.p)>.008).sort((a,b)=>b.salience-a.salience);
   if(!choices.length)continue;
   const q=choices[Math.floor(hash(i+f.n.id*37)*Math.min(3,choices.length))],tangent=unit(minus(q.p,c.p));
   f.motes.push({p:c.p,q:q.p,n:c.normal,qn:q.normal,t:tangent,size:clamp(c.extent,.002,.025),weight:c.weight,detail:c.salience,seed:hash(i*57+f.n.id*913)});
  }
 }
 // At most five brief, non-overlapping measurement events per direction.
 // Only compact, textured wall features with enough samples qualify.
 measurements=[false,true].map(reverse=>{
  const used=new Set(),schedule=[];
  for(const target of [7,17,27,37,47]){
   const z=reverse?-2.1+5*target/D:2.9-5*target/D,dir=reverse?-1:1;
   const options=features.filter(f=>{
    const d=(z-f.n.p[2])*dir,e=f.hi.map((v,i)=>v-f.lo[i]);
    return !used.has(f)&&f.side!==2&&f.patch.length>=12&&f.currents.length>0&&d>.65&&d<2.6&&e[0]>.07&&e[1]>.055&&e[0]<.55&&e[1]<.55&&e[2]<.20&&f.strength>.13;
   }).sort((a,b)=>b.score-a.score);
   if(options.length){const f=options[0];used.add(f);schedule.push({f,time:target,duration:2.8+f.seed*.9});}
  }
  return schedule;
 });
 Object.assign(window.spatialResidueState,{currents:features.reduce((a,f)=>a+f.currents.length,0),moteSites:features.reduce((a,f)=>a+f.motes.length,0),measurementEvents:measurements[0].length});
}


const VOICES=[
 {name:'density',color:[.45,.83,1],beats:4,duration:3.1},
 {name:'contrast',color:[1,.53,.22],beats:2,duration:1.8},
 {name:'orientation',color:[.75,.48,1],beats:3,duration:2.3},
 {name:'scale',color:[.62,1,.50],beats:2,duration:1.5}
];
const BEAT=.625,NOTES=[0,2,3,7,9,10];
function envelope(e,t){const age=t-e.time;if(age<0||age>=e.duration)return 0;return sm(age/e.attack)*(1-sm((age-e.duration*.48)/(e.duration*.52)));}
function prepareScore(){
 // Build measured channels. Distances are geodesic on the captured point neighbourhood.
 for(const f of features){
  const patch=f.patch,root=patch.slice().sort((a,b)=>b.salience-a.salience)[0];
  const map=new Map(patch.map((c,i)=>[c,i])),distances=new Float32Array(patch.length).fill(Infinity),used=new Uint8Array(patch.length);
  distances[map.get(root)]=0;
  for(let step=0;step<patch.length;step++){
   let k=-1,best=Infinity;for(let j=0;j<patch.length;j++)if(!used[j]&&distances[j]<best){best=distances[j];k=j;}
   if(k<0)break;used[k]=1;
   for(const q of patch[k].neighbors){const j=map.get(q);if(j===undefined)continue;const cost=dist(patch[k].p,q.p)*(1+.45*Math.abs(patch[k].luma-q.luma));if(best+cost<distances[j])distances[j]=best+cost;}
  }
  const reach=Math.max(.08,...Array.from(distances).filter(Number.isFinite));
  f.trace=patch.map((c,i)=>({c,g:distances[i]/reach})).filter(q=>Number.isFinite(q.g));
  f.traceRoot=root;
  const avg=k=>patch.reduce((a,c)=>a+c[k],0)/patch.length;
  f.channels=[clamp(Math.log1p(f.n.n)/8),clamp(avg('salience')*1.7),clamp(1-Math.abs(f.normal[1])*.55),clamp(avg('extent')/.045)];
  f.chEdges=[];for(const q of f.trace)for(const b of q.c.neighbors){const i=map.get(b);if(i===undefined||!Number.isFinite(distances[i])||map.get(q.c)>=i)continue;f.chEdges.push({a:q.c,b,g0:q.g,g1:distances[i]/reach});}
  f.chEdges=f.chEdges.sort((a,b)=>(b.a.salience+b.b.salience)-(a.a.salience+a.b.salience)).slice(0,160);
 }
 scores=[false,true].map(reverse=>{
  const result=[],used=new Map();
  for(let v=0;v<4;v++){
   const voice=VOICES[v];for(let beat=v;beat*BEAT<D-1;beat+=voice.beats){
    const time=beat*BEAT,cz=reverse?-2.1+5*time/D:2.9-5*time/D,dir=reverse?-1:1;
    const candidates=features.filter(f=>{
     const dep=(cz-f.n.p[2])*dir,[cx,gy]=corridor(cz),vertical=f.n.p[1]-(gy-.30);
     return dep>.65&&dep<3.1&&Math.abs(f.n.p[0]-cx)<dep*.72&&Math.abs(vertical-.12*dep)<dep*.32+.05&&f.trace.length>=4&&(v!==0||f.side===2||f.channels[0]>.65);
    }).sort((a,b)=>{
     const rank=f=>f.channels[v]*.65+f.score*.28+hash(beat*71+f.n.id*193+v)*.20-(time-(used.get(f)??-100)<3.5?.65:0);
     return rank(b)-rank(a);
    });
    if(!candidates.length)continue;
    const f=candidates[0],value=f.channels[v],root=f.traceRoot;
    used.set(f,time);
    const degree=NOTES[Math.min(NOTES.length-1,Math.floor(clamp(f.channels[1]*.55+f.channels[3]*.45)*NOTES.length))],base=[36,60,48,72][v];
    const chord=[0,3,5,7][Math.floor(time/13.5)%4],pitch=base+degree+chord+(f.side===1?2:0);
    result.push({f,v,time,duration:voice.duration*(.82+.28*value),attack:[.15,.035,.11,.018][v],value,frequency:440*2**((pitch-69)/12),pan:clamp((root.p[0]-corridor(root.p[2])[0])*1.4,-.75,.75),seed:hash(beat*31+v*171),path:f.currents.length?f.currents[Math.floor(hash(beat*7+v)*f.currents.length)]:null});
   }
  }
  return result.sort((a,b)=>a.time-b.time);
 });
 Object.assign(window.spatialResidueState,{scoreEvents:scores[0].length,voices:VOICES.map(x=>x.name)});
}


/* Spatial CHOP network: a measured cross-section is a multi-channel signal source.
   Filter, slope, delay, trigger, envelope and resampling operators share one time base
   between spatial geometry, illumination and the score. All geometry starts at measured cells. */
let sections=[],spaceScores=[[],[]],channels=[[],[]];
const CHRATE=60,TAU=Math.PI*2,spaceColors=[[.32,.83,1],[1,.48,.19],[.72,.38,1],[.62,1,.51]];
function prepareSpace(){
 const bins=Array.from({length:37},()=>[]);
 for(const c of field){const i=Math.round((3.2-c.p[2])/.23);if(i>=0&&i<bins.length)bins[i].push(c);}
 sections=[];
 for(const [i,cells] of bins.entries()){
  if(cells.length<15)continue;
  const z=3.2-i*.23,[cx,gy]=corridor(z);
  const floor=cells.filter(c=>Math.abs(c.p[1]-gy)<.10&&Math.abs(c.p[0]-cx)<.45&&Math.abs(c.normal[1])>.38);
  const left=cells.filter(c=>c.p[0]<cx-.17&&Math.abs(c.p[1]-(gy-.25))<.35);
  const right=cells.filter(c=>c.p[0]>cx+.17&&Math.abs(c.p[1]-(gy-.25))<.35);
  const rank=(a,b)=>b.weight*.35+b.salience*.65-a.weight*.35-a.salience*.65;
  const take=(pool,n)=>pool.slice().sort(rank).slice(0,n);
  const ground=take(floor,48),L=take(left,40),R=take(right,40);
  if(!ground.length&&!L.length&&!R.length)continue;
  // Local free passage is inferred from nearest opposing surfaces, not a fixed screen overlay.
  const innerL=L.length?Math.max(...L.map(c=>c.p[0])):cx-.42,innerR=R.length?Math.min(...R.map(c=>c.p[0])):cx+.42;
  const center=clamp((innerL+innerR)*.5,cx-.18,cx+.18),width=clamp(innerR-innerL,.22,1.35);
  const anchors=[...ground,...L,...R],avg=k=>anchors.reduce((a,c)=>a+c[k],0)/anchors.length;
  const density=clamp(Math.log1p(cells.reduce((a,c)=>a+c.n,0))/10),detail=clamp(avg('salience')*1.8),scaleValue=clamp(avg('extent')/.038);
  const orientation=clamp(anchors.reduce((a,c)=>a+Math.abs(c.normal[1]),0)/anchors.length);
  const rough=anchors.reduce((a,c)=>a+c.rough||a,0)/anchors.length;
  sections.push({id:i,z,cx:center,gy,width,ground,L,R,anchors,density,detail,scaleValue,orientation,rough});
 }
 if(!sections.length)throw Error('No measured cross-sections for volumetric currents');
 const nearest=z=>sections.reduce((best,c)=>Math.abs(c.z-z)<Math.abs(best.z-z)?c:best,sections[0]);
 // Deterministic channel operators: sampled spatial profile -> low pass -> derivative -> delayed echo.
 channels=[false,true].map(reverse=>{
  const frames=[];let prev=[0,0,0,0],last=[0,0,0,0];
  for(let i=0;i<=D*CHRATE;i++){
   const t=i/CHRATE,z=(reverse?-2.1+5*t/D:2.9-5*t/D)+(reverse?1:-1)*1.35;
   const a=nearest(z),b=nearest(z+(reverse?.23:-.23)),fraction=clamp(Math.abs(z-a.z)/.23);
   const raw=[mix(a.density,b.density,fraction),mix(a.detail,b.detail,fraction),mix(a.orientation,b.orientation,fraction),mix(a.scaleValue,b.scaleValue,fraction)];
   if(i===0)prev=raw.slice();const low=raw.map((v,j)=>mix(prev[j],v,1-Math.exp(-1/(CHRATE*[.26,.13,.38,.09][j]))));
   const slope=low.map((v,j)=>clamp(Math.abs(v-prev[j])*CHRATE*2.8));
   const delayed=frames[Math.max(0,i-27)]?.low||low;
   const signal=low.map((v,j)=>clamp(v*.66+delayed[j]*.20+slope[j]*.14));frames.push({low,signal,slope,section:a});prev=low;last=signal;
  }
  return frames;
 });
 spaceScores=[false,true].map((reverse,dir)=>{
  const result=[];let count=0;
  // Overlapping, longer envelopes maintain activity ahead of the travelling camera.
  for(let t=-.85;t<D;t+=1.35){
   const k=clamp(Math.round(t*CHRATE),0,D*CHRATE),ch=channels[dir][k],z=(reverse?-2.1+5*t/D:2.9-5*t/D);
   const direction=reverse?1:-1,desired=z+direction*(1.45+.52*Math.sin(count*1.17));
   const pool=sections.filter(q=>(q.z-z)*direction>.85&&(q.z-z)*direction<2.8).sort((a,b)=>Math.abs(a.z-desired)-Math.abs(b.z-desired));
   const section=pool[0]||nearest(desired),kind=count%4,value=ch.signal[kind],attack=[.48,.19,.35,.26][kind],duration=[5.3,3.8,4.8,4.2][kind]*(.87+.25*value);
   const base=[43,55,48,67][kind],scaleNotes=[0,2,3,5,7,9,10],degree=scaleNotes[Math.min(6,Math.floor((section.detail*.55+section.scaleValue*.45)*7))],root=[0,3,5,7][Math.floor(Math.max(0,t)/13.5)%4];
   const pitch=base+degree+root;
   result.push({section,time:t,duration,attack,kind,value,frequency:440*2**((pitch-69)/12),seed:hash(count*117+section.id*23),pan:Math.sin(section.cx*2+count*.71)*.5,signal:ch.signal.slice(),slope:ch.slope.slice()});
   count++;
  }
  return result;
 });
 Object.assign(window.spatialResidueState,{sections:sections.length,spatialEvents:spaceScores[0].length,channelSamples:channels[0].length});
}
function spaceEnv(e,t){const a=t-e.time;return a<0||a>=e.duration?0:sm(a/e.attack)*(1-sm((a-e.duration*.57)/(e.duration*.43)));}
function cubic(a,b,c,d,t){const u=1-t;return a.map((v,i)=>v*u*u*u+3*b[i]*u*u*t+3*c[i]*u*t*t+d[i]*t*t*t);}
function spatialGeometry(time,dir,density,depth,push,line,emit,expanded){
 let marks=0,central=0,active=0;
 if(!expanded)return {marks,central,active};
 const stream=spaceScores[dir],frame=channels[dir][clamp(Math.round(time*CHRATE),0,D*CHRATE)];
 for(const e of stream){
  const env=spaceEnv(e,time);if(env<.012)continue;
  const section=e.section,dep=depth([section.cx,section.gy-.28,section.z]);
  const vis=sm((dep-.25)/.38)*(1-sm((dep-3.25)/1.05)),gain=env*vis;if(gain<.025)continue;
  const age=time-e.time,u=age/e.duration,ch=frame.signal,kind=e.kind,tint=spaceColors[kind],white=lerp3(tint,[1,1,1],.72);
  const center=section.cx,ground=section.gy,width=section.width,z=section.z,spread=clamp(width*.30,.12,.36);
  const endLift=clamp(.27+.23*ch[0]+.13*e.value,.27,.64),activeAnchors=kind===0||kind===3?(section.ground.length?section.ground:section.anchors):kind===1?(section.L.length?section.L:section.anchors):(section.R.length?section.R:section.anchors);
  const count=Math.min(activeAnchors.length,Math.round(12+15*density));if(!count)continue;active++;
  // Each path begins on a measured sample. Curves rise towards a cross-section's measured
  // void centre, bend through the passage and, where available, return to another sample.
  for(let j=0;j<count;j++){
   const c=activeAnchors[j],seed=hash(e.seed*997+j*63.1),otherPool=kind===1?section.R:kind===2?section.L:section.ground;
   const other=otherPool.length?otherPool[Math.floor(seed*otherPool.length)]:c;
   const start=off3(c.p,c.normal,.014),finish=off3(other.p,other.normal,.014);
   const lift=endLift*(.56+.44*seed),phase=age*.64+seed*TAU;
   const drift=(seed-.5)*spread,span=(.10+.24*ch[2])*(seed-.5);
   const middle=[center+drift*.65,ground-lift,z+span];
   const p1=lerp3(start,middle,.68),p2=lerp3(middle,finish,.42);
   let end=finish;
   if(kind===0){ // vertical plumes from the pavement; slow rise and decay
    end=[center+drift,ground-lift,z+span+.18*(seed-.5)];
    p1[1]=mix(start[1],end[1],.18);p2[0]=center+drift*.35;p2[1]=end[1]+.025;p2[2]=z+span;
   }else if(kind===1||kind===2){ // opposing wall currents meet across the passage
    p1[0]=center+(start[0]-center)*.12;p2[0]=center+(finish[0]-center)*.15;
    p1[1]=ground-lift;p2[1]=ground-lift*(.75+.18*Math.sin(phase));
   }else{ // lifted scan-profile ribbon, staggered by measured sample density
    end=[center+drift,ground-lift*.63,z+span-.22];
    p1[1]=ground-lift*.38;p2[0]=center-drift*.28;p2[1]=ground-lift;
   }
   const curve=t=>{const p=cubic(start,p1,p2,end,clamp(t));const bend=Math.sin(Math.PI*clamp(t)),wave=Math.sin(t*TAU*1.4+phase);p[0]+=bend*wave*.028*(.4+.6*ch[1]);p[2]+=bend*Math.cos(t*TAU+phase)*.022;return p;};
   const flow=(age*(.17+.08*ch[3])+seed*.20)%1,front=sm(u*1.9),fade=1-sm((u-.78)/.22);
   const power=gain*(.35+.65*seed)*fade,steps=20;
   // Broken filaments build from the source; avoid a full cage of static wires.
   for(let k=1;k<=steps;k++){
    const q=k/steps;if(q>front)break;
    const band=.18+.82*Math.exp(-Math.pow((q-flow)/.20,2));
    if(j%3===0||band>.55)line(curve((k-1)/steps),curve(q),tint,power*band*.50);
   }
   const particles=Math.round(12+17*density+ch[0]*12);
   for(let k=0;k<particles;k++){
    const pseed=hash(j*79+k*157+e.seed*1391),lag=hash(k*59+j*13)*.65,q=(flow-lag+1)%1;
    if(q>front)continue;
    const p=curve(q),life=sm(q/.08)*(1-sm((q-.90)/.10)),swell=Math.sin(q*Math.PI),fan=(.006+.020*ch[1])*swell;
    p[0]+=fan*Math.sin(pseed*TAU+phase);p[1]+=fan*Math.cos(pseed*TAU+phase*.7);
    const a=power*life*(.24+.76*pseed),col=lerp3(tint,white,Math.pow(pseed,3));
    push(p,col,a,.60+pseed*1.55);
    if(pseed>.73&&q>.025)line(curve(q-.022),p,col,a*.68);
    if(Math.abs(p[0]-center)<width*.24&&p[1]<ground-.10)central++;
    marks++;
   }
   if(j%7===0&&front>flow&&flow>.12){const head=curve(flow);push(head,white,power,1.8);emit(head,tint,power*.20,.18);}
  }
  // Short vertical launch traces remain tied to sampled ground geometry and create subtle spill.
  for(const c of activeAnchors.slice(0,5)){const p=off3(c.p,c.normal,.045);emit(p,tint,gain*.19,.14);}
 }
 return {marks,central,active};
}

async function measure(file){
 const head=await file.slice(0,65536).text(),end=head.indexOf('end_header');if(end<0)throw Error('Invalid PLY header');
 const nl=head.indexOf('\n',end);if(nl<0)throw Error('Incomplete PLY header');
 const h=head.slice(0,nl+1),count=+h.match(/element vertex (\d+)/)?.[1],props=[...h.matchAll(/^property float (\w+)\r?$/gm)].map(m=>m[1]);
 if(!h.includes('binary_little_endian')||!count||props.length<14||!['x','y','z','opacity','scale_0','scale_1','scale_2'].every(p=>props.includes(p)))throw Error('Expected original binary Gaussian PLY, not compressed PLY');
 const stride=props.length*4,offset=nl+1,ix=Object.fromEntries(props.map((p,i)=>[p,i*4])),map=new Map(),voxel=.04,step=Math.max(1,Math.floor(count/650000));
 for(let start=0;start<count;start+=30000){const n=Math.min(30000,count-start),dv=new DataView(await file.slice(offset+start*stride,offset+(start+n)*stride).arrayBuffer());for(let i=0;i<n;i++){if((start+i)%step)continue;const o=i*stride,get=k=>dv.getFloat32(o+ix[k],true),x=get('x'),y=get('y'),z=get('z'),alpha=1/(1+Math.exp(-get('opacity')));if(!Number.isFinite(x+y+z)||alpha<.3||z<-5.4||z>3.4||x<-1.1||x>1.5||y< -1.35||y>.35)continue;const size=Math.exp(Math.max(get('scale_0'),get('scale_1'),get('scale_2')));if(size>.12||size<.0004)continue;const sc=[get('scale_0'),get('scale_1'),get('scale_2')],minor=sc.indexOf(Math.min(...sc)),qw=get('rot_0'),qx=get('rot_1'),qy=get('rot_2'),qz=get('rot_3'),ql=Math.hypot(qw,qx,qy,qz)||1, q=new pc.Quat(qx/ql,qy/ql,qz/ql,qw/ql),v=q.transformVector(V(minor===0?1:0,minor===1?1:0,minor===2?1:0)),normal=[v.x,v.y,v.z];const [cx,gy]=corridor(z);const inward=[cx-x,gy-.24-y,0];if(normal.reduce((a,v,j)=>a+v*inward[j],0)<0)normal.forEach((_,j)=>normal[j]*=-1);const ijk=[Math.floor(x/voxel),Math.floor(y/voxel),Math.floor(z/voxel)],key=ijk.join(',');let c=map.get(key);if(!c){c={ijk,p:[0,0,0],n:0,alpha:0,normal:[0,0,0],luma:0,extent:0};map.set(key,c)}c.p[0]+=x;c.p[1]+=y;c.p[2]+=z;c.n++;c.alpha+=alpha;for(let j=0;j<3;j++)c.normal[j]+=normal[j];c.extent+=size;c.luma+=clamp(.5+.282095*(get('f_dc_0')*.2126+get('f_dc_1')*.7152+get('f_dc_2')*.0722));}if(start%150000===0)status('Reading measured geometry… '+Math.round(start/count*100)+'%')}
 field=[...map.values()].filter(c=>c.n>=2).map((c,i)=>({...c,p:c.p.map(v=>v/c.n),weight:clamp(Math.log1p(c.n)/3.3,.25,1),seed:hash(i*7+3),normal:c.normal.map(v=>v/(Math.hypot(...c.normal)||1)),luma:c.luma/c.n,extent:c.extent/c.n}));
 const bands=Array.from({length:40},()=>[]);for(const c of field)bands[clamp(Math.floor((3.4-c.p[2])/8.8*40),0,39)].push(c);field=bands.flatMap(g=>g.sort((a,b)=>b.n-a.n).slice(0,850));const lookup=new Map(field.map(c=>[c.ijk.join(','),c]));edges=[];
 for(const c of field){if(c.seed<.35)continue;for(let axis=0;axis<3;axis++){const k=c.ijk.slice();k[axis]++;const other=lookup.get(k.join(','));if(other&&Math.abs(c.normal.reduce((a,v,j)=>a+v*other.normal[j],0))>.5)edges.push([c,other])}}
 if(field.length<100)throw Error('Insufficient measured surface cells');
 deriveNetwork();deriveFeatures();prepareCurrents();prepareScore();prepareSpace();Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:edges.length});
}
function installLight(){
 // Non-unified splats are shaded on each render, not cached in a unified work buffer.
 mat=cloud.gsplat.material;if(!mat?.getShaderChunks)throw Error('Gaussian material unavailable');
 // Conservative occupied-cell atlas for approximate shadow transmission.
 lightTex=new pc.Texture(device,{name:'Scan occupancy',width:grid.w,height:grid.h,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
 const data=lightTex.lock();data.fill(0);
 for(const c of field){const ij=c.p.map((v,i)=>Math.round((v-grid.min[i])/grid.step[i]));if(ij.some((v,i)=>v<0||v>=[grid.nx,grid.ny,grid.nz][i]))continue;const [x,y,z]=ij,idx=((Math.floor(z/8)*32+y)*384+(z%8)*48+x)*4;data[idx]=Math.max(data[idx],Math.round(clamp(c.alpha/c.n)*255));data[idx+3]=255;}
 lightTex.unlock();
 const declarations=Array.from({length:LIGHTS},(_,i)=>'uniform vec4 uP'+i+';uniform vec4 uC'+i+';').join('\n');
 const calls=Array.from({length:LIGHTS},(_,i)=>'lit+=resLight(p,resNormal,uP'+i+',uC'+i+','+(i<4?'true':'false')+');').join('\n');
 mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',`
 uniform float uAmbient,uPower;uniform sampler2D uOcc;
 ${declarations}
 vec3 resNormal=vec3(0.,-1.,0.);
 void modifySplatCenter(inout vec3 center){}
 void modifySplatRotationScale(vec3 originalCenter,vec3 modifiedCenter,inout vec4 rotation,inout vec3 scale){
 vec3 a=scale.x<scale.y?(scale.x<scale.z?vec3(1.,0.,0.):vec3(0.,0.,1.)):(scale.y<scale.z?vec3(0.,1.,0.):vec3(0.,0.,1.));
 vec3 q=2.*cross(rotation.xyz,a);resNormal=normalize(a+rotation.w*q+cross(rotation.xyz,q));
 }
 float occ(vec3 p){
 vec3 q=(p-vec3(-1.1,-1.35,-5.4))/vec3(2.6,1.7,8.8);
 if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 0.;
 vec3 g=q*vec3(47.,31.,127.);float z=floor(g.z+.5);
 vec2 uv=(vec2(mod(z,8.),floor(z/8.))*vec2(48.,32.)+g.xy+.5)/vec2(384.,512.);
 return texture2D(uOcc,uv).r;
 }
 vec3 resLight(vec3 p,vec3 n,vec4 pos,vec4 c,bool shadow){
 if(pos.w<.0001)return vec3(0.);
 vec3 d=pos.xyz-p;float d2=dot(d,d),r=c.w,relative=d2/(r*r);
 if(relative>6.)return vec3(0.);
 vec3 l=d*inversesqrt(max(d2,.00001));
 float cosine=abs(dot(n,l));float diffuse=.16+.84*cosine;
 float visibility=1.;
 if(shadow&&d2>.035){
 float block=occ(p+d*.27)+occ(p+d*.52)+occ(p+d*.76);
 visibility=exp(-1.7*block);
 }
 float attenuation=1./(1.+relative*2.0)*exp(-relative*1.5);
 return c.rgb*pos.w*attenuation*diffuse*visibility;
 }
 void modifySplatColor(vec3 p,inout vec4 col){
 vec3 base=pow(clamp(col.rgb,0.,1.),vec3(2.2));
 vec3 lit=vec3(0.);
 ${calls}
 vec3 radiance=base*(uAmbient*vec3(.84,.93,1.)+lit*uPower);
 // Preserve photographic surface colour; a soft shoulder keeps hot spots luminous, not clipped.
 vec3 mapped=1.-exp(-radiance*1.35);
 col.rgb=pow(clamp(mapped,0.,1.),vec3(1./2.2));
 }`);
 for(let i=0;i<LIGHTS;i++){mat.setParameter('uP'+i,new Float32Array(4));mat.setParameter('uC'+i,new Float32Array([0,0,0,1]));}
 mat.setParameter('uOcc',lightTex);mat.setParameter('uAmbient',.16);mat.setParameter('uPower',1.05);mat.update();
 window.spatialResidueState.lightInstalled=true;
}
function setLights(list){
 for(let i=0;i<LIGHTS;i++){const e=list[i];mat.setParameter('uP'+i,new Float32Array(e?[...e.p,e.k]:[0,0,0,0]));mat.setParameter('uC'+i,new Float32Array(e?[...e.c,e.r]:[0,0,0,1]));}
}
function setupParticles(){
 // Render after the photographic pass, with a projected scan-depth test rather than relying on transparent sort order.
 dataLayer=new pc.Layer({name:'Scan-derived emitters',transparentSortMode:pc.SORTMODE_NONE});
 app.scene.layers.pushTransparent(dataLayer);cam.camera.layers=[...cam.camera.layers,dataLayer.id];cam.camera.disablePostEffectsLayer=undefined;
 const vertex=`attribute vec3 aPosition;attribute vec4 aColor;uniform mat4 matrix_viewProjection;uniform mat4 matrix_view;varying vec4 vColor;varying float vDepth;void main(){vec4 p=vec4(aPosition,1.);gl_Position=matrix_viewProjection*p;vDepth=-(matrix_view*p).z;gl_PointSize=clamp(1.15+1.8/max(gl_Position.w,.3),1.15,4.2);vColor=aColor;}`;
 const attrs={aPosition:pc.SEMANTIC_POSITION,aColor:pc.SEMANTIC_COLOR};
 depthMask=new pc.Texture(device,{name:'Measured occlusion',width:MW,height:MH,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_NEAREST,magFilter:pc.FILTER_NEAREST,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
 const depthCode=`varying vec4 vColor;varying float vDepth;uniform sampler2D uScanDepth;uniform vec2 uRaster;float visibility(){vec2 d=texture2D(uScanDepth,gl_FragCoord.xy/uRaster).rg;float z=(d.r*255.*256.+d.g*255.)/4096.;return 1.-smoothstep(.095,.19,vDepth-z);}`;
 const build=(name,fragment,primitive)=>{const isPoint=primitive===pc.PRIMITIVE_POINTS;const pv=isPoint?vertex.replace('attribute vec4 aColor;','attribute vec4 aColor;attribute vec2 aSize;').replace('gl_PointSize=clamp(1.15+1.8/max(gl_Position.w,.3),1.15,4.2);','gl_PointSize=clamp(aSize.x*(.95+1.45/max(gl_Position.w,.38)),1.05,12.);'):vertex;const m=new pc.ShaderMaterial({uniqueName:name,attributes:isPoint?{...attrs,aSize:pc.SEMANTIC_TEXCOORD0}:attrs,vertexGLSL:pv,fragmentGLSL:depthCode+fragment});m.blendType=pc.BLEND_ADDITIVEALPHA;m.depthWrite=false;m.depthTest=false;m.cull=pc.CULLFACE_NONE;m.setParameter('uScanDepth',depthMask);m.setParameter('uRaster',new Float32Array([1200,400]));m.update();const mesh=new pc.Mesh(device);mesh.setPositions(new Float32Array([0,0,0,0,0,0]));mesh.setColors(new Float32Array(8));if(isPoint)mesh.setUvs(0,new Float32Array([1,0,1,0]));mesh.update(primitive);const e=new pc.Entity(name),mi=new pc.MeshInstance(mesh,m,e);mi.cull=false;e.addComponent('render',{meshInstances:[mi],layers:[dataLayer.id]});app.root.addChild(e);return [mesh,mi,m]};
 [particleMesh,particleInstance,particleMat]=build('ResidueV09Particles',`void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float a=(.84*exp(-r*r*11.)+.16*exp(-r*r*3.0))*(1.-smoothstep(.72,1.,r));gl_FragColor=vec4(vColor.rgb,vColor.a*a*visibility());}`,pc.PRIMITIVE_POINTS);
 [lineMesh,lineInstance,lineMat]=build('ResidueV09Bounds',`void main(){gl_FragColor=vec4(vColor.rgb,vColor.a*visibility());}`,pc.PRIMITIVE_LINES);
}
function updateDepthMask(){
 depths.fill(15.99);const camera=cam.camera,eye=cam.getPosition(),f=cam.forward,r=cam.right,u=cam.up,tan=Math.tan(camera.fov*Math.PI/360),aspect=3;
 for(const c of field){const x=c.p[0]-eye.x,y=c.p[1]-eye.y,z=c.p[2]-eye.z,d=x*f.x+y*f.y+z*f.z;if(d<.03||d>15)continue;
 const sx=(.5+(x*r.x+y*r.y+z*r.z)/(d*tan*aspect)*.5)*MW,sy=(.5+(x*u.x+y*u.y+z*u.z)/(d*tan)*.5)*MH;
 const px=Math.floor(sx),py=Math.floor(sy),radius=clamp(Math.ceil(.032/d/tan*MH*.5),1,4);if(px<-radius||px>=MW+radius||py<-radius||py>=MH+radius)continue;
 for(let iy=Math.max(0,py-radius);iy<=Math.min(MH-1,py+radius);iy++)for(let ix=Math.max(0,px-radius);ix<=Math.min(MW-1,px+radius);ix++){const j=iy*MW+ix;depths[j]=Math.min(depths[j],d);}
 }
 const bytes=depthMask.lock();for(let i=0;i<depths.length;i++){const z=Math.round(depths[i]*4096);bytes[i*4]=z>>8;bytes[i*4+1]=z&255;bytes[i*4+2]=0;bytes[i*4+3]=255;}depthMask.unlock();
}
class ResidueBloom extends pc.PostEffect {
 constructor(device){super(device);this.targets=[];const make=(name,fragment)=>pc.ShaderUtils.createShader(device,{uniqueName:name,attributes:{aPosition:pc.SEMANTIC_POSITION},vertexGLSL:pc.PostEffect.quadVertexShader,fragmentGLSL:fragment});
 this.extract=make('ResidueBloomExtract',`varying vec2 vUv0;uniform sampler2D uImage;void main(){vec3 c=texture2D(uImage,vUv0).rgb;float v=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(.31,.78,v),1.);}`);
 this.blur=make('ResidueBloomGaussian',`varying vec2 vUv0;uniform sampler2D uImage;uniform vec2 uStep;void main(){vec3 c=texture2D(uImage,vUv0).rgb*.227027;for(int i=1;i<=2;i++){float d=i==1?1.384615:3.230769;float w=i==1?.316216:.070270;c+=(texture2D(uImage,vUv0+uStep*d).rgb+texture2D(uImage,vUv0-uStep*d).rgb)*w;}gl_FragColor=vec4(c,1.);}`);
 this.combine=make('ResidueBloomCombine',`varying vec2 vUv0;uniform sampler2D uBase,uImage;uniform float uBloom;void main(){vec3 base=texture2D(uBase,vUv0).rgb;vec3 glow=texture2D(uImage,vUv0).rgb*uBloom;gl_FragColor=vec4(base+glow*(1.-base*.28),1.);}`);
 }
 resize(input){const w=Math.max(1,input.width>>1),h=Math.max(1,input.height>>1);if(this.w===w&&this.h===h)return;for(const t of this.targets){t.destroyTextureBuffers();t.destroy();}this.w=w;this.h=h;this.targets=Array.from({length:2},()=>new pc.RenderTarget({colorBuffer:new pc.Texture(this.device,{width:w,height:h,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE}),depth:false}));}
 render(input,output,rect){this.resize(input);const [a,b]=this.targets,scope=this.device.scope,set=(k,v)=>scope.resolve(k).setValue(v);set('uImage',input.colorBuffer);this.drawQuad(a,this.extract);set('uImage',a.colorBuffer);set('uStep',new Float32Array([2.2/this.w,0]));this.drawQuad(b,this.blur);set('uImage',b.colorBuffer);set('uStep',new Float32Array([0,2.2/this.h]));this.drawQuad(a,this.blur);set('uBase',input.colorBuffer);set('uImage',a.colorBuffer);set('uBloom',Number($('bloom').value));this.drawQuad(output,this.combine,rect);window.spatialResidueState.bloomFrames=(window.spatialResidueState.bloomFrames||0)+1;window.spatialResidueState.bloomValue=Number($('bloom').value);}
}
function installBloom(){bloomEffect=new ResidueBloom(device);cam.camera.disablePostEffectsLayer=undefined;cam.camera.postEffects.addEffect(bloomEffect);}
function updateMesh(mesh,p,c,primitive,sizes){if(!p.length){p.push(0,0,0,0,0,0);c.push(0,0,0,0,0,0,0,0);if(sizes)sizes.push(1,0,1,0)}mesh.setPositions(new Float32Array(p));mesh.setColors(new Float32Array(c));if(sizes)mesh.setUvs(0,new Float32Array(sizes));mesh.update(primitive);}

function cameraAt(time){
 const z=2.9-5*time/D,reverse=$('reverse').checked,zz=reverse?.8-z:z;
 const [cx,gy]=corridor(zz),ahead=zz+(reverse?1.6:-1.6),[tx]=corridor(ahead),offset=Number($('offset').value),height=Number($('height').value),pitch=Number($('pitch').value)*Math.PI/180;
 cam.setPosition(cx+offset,gy-height,zz);cam.lookAt(V(tx+offset,gy-height+Math.tan(pitch)*1.6,ahead),V(0,-1,0));cam.camera.fov=29;
}
function draw(time){
 cameraAt(time);updateDepthMask();
 const points=[],pointColors=[],sizes=[],lines=[],lineColors=[],sources=[],density=+($('density').value),show=$('graphics').checked,spill=$('spill').checked;
 const white=[.96,.99,1],warm=[1,.76,.48],cyan=[.49,.83,.98],lime=[.76,.96,.55],rose=[1,.52,.40];
 const push=(p,c,a,size=1)=>{if(a<.018)return;points.push(...p);pointColors.push(...c,clamp(a));sizes.push(size,0)};
 const line=(p,q,c,a)=>{if(a<.018)return;lines.push(...p,...q);lineColors.push(...c,clamp(a),...c,clamp(a))};
 const emit=(p,c,k,r)=>{if(k>.012)sources.push({p,c,k,r})};
 const eye=cam.getPosition(),forward=cam.forward,depth=p=>(p[0]-eye.x)*forward.x+(p[1]-eye.y)*forward.y+(p[2]-eye.z)*forward.z;
 const reverse=$('reverse').checked?1:0,events=measurements[reverse],activeScore=scores[reverse].filter(e=>time>=e.time&&time<e.time+e.duration);let boxes=0,packets=0,activeSites=0,streaks=0,signalMarks=0;
 for(const n of network)n.signal=sampleNode(n,time);
 for(const f of features){
 const d=depth(f.n.p),visible=sm((d-.20)/.55)*(1-sm((d-3.0)/1.8));
 if(visible<.025||f.seed>density+.16)continue;
 const breath=.5+.5*Math.sin(time*.47+f.seed*18),burst=Math.pow(.5+.5*Math.sin(time*.29-f.n.p[2]*2.8+f.seed*4),5);
 const activity=clamp((.18+.40*breath+.35*f.n.signal.p+.38*burst)*visible,0,.96);
 if(activity<.03)continue;activeSites++;
 const note=activeScore.filter(e=>e.f===f).sort((a,b)=>envelope(b,time)-envelope(a,time))[0];const original=f.kind==='pavement'?warm:f.kind==='texture'?lime:cyan;const color=note?lerp3(original,VOICES[note.v].color,.78*envelope(note,time)):original,accent=f.kind==='texture'?warm:rose;
 // Fine surface motes have correlated local drift, seeded by measured point positions.
 // Strong local contrast gives brighter, more directional streaks rather than evenly scattered dust.
 for(const m of f.motes){
 if(m.seed>density)continue;
 const phase=(time*(.14+.12*m.weight)+m.seed*13)%1,gate=sm(phase/.17)*(1-sm((phase-.80)/.20));
 const normal=unit(lerp3(m.n,m.qn,phase)),tangent=m.t,b=unit(cross(normal,tangent));
 const local=.5+.5*Math.sin(time*.94+dot(m.p,f.u)*12+dot(m.p,f.v)*7);
 const amplitude=activity*gate*(.16+.84*m.detail)*(.4+.6*local);
 const pathAt=q=>{q=clamp(q);const p=lerp3(m.p,m.q,q),n=unit(lerp3(m.n,m.qn,q)),curl=Math.sin(q*Math.PI);
 return plus(off3(p,n,.016+curl*(.012+m.size*.55)),scale(b,curl*Math.sin(time*.66+m.seed*13)*.008));};
 const p=pathAt(phase),tint=lerp3(color,accent,m.detail*.24);
 push(p,tint,amplitude*.92,.55+m.weight*.53);
 if(m.detail>.20&&m.seed<.59&&phase>.12){const tail=pathAt(phase-.11);line(tail,p,tint,amplitude*.58);streaks++;}
 if(m.seed<.23){push(off3(m.p,m.n,.016),color,activity*(.11+.26*local),.62);}
 }
 // Preserve v06 surface currents, but carry dense, layered schools of particles along each path.
 for(const [i,path] of f.currents.entries()){
 const a=activity*(.48+.52*Math.pow(.5+.5*Math.sin(time*.64+i*.9+f.seed*8),2));
 if(a<.035)continue;
 const k=(time*(.065+.019*i)/Math.max(.22,path.length)+f.seed*3+i*.19)%1;
 const envelope=sm(k/.14)*(1-sm((k-.86)/.14)),head=pathSample(path,k);
 for(let j=1;j<path.vertices.length;j++){
 const u=path.arc[j]/path.length,along=Math.exp(-Math.pow((u-k)/.23,2));
 line(path.vertices[j-1],path.vertices[j],color,a*(.12+.35*along)*(.45+.55*envelope));
 }
 const count=Math.round(17+40*density+f.strength*35);
 for(let j=0;j<count;j++){
 const seed=hash(f.n.id*173+i*113+j*31),age=(time*(.22+seed*.08)+hash(j*53+i*71))%1;
 const lag=hash(j*29+f.n.id)*.30,q=clamp(k-lag+Math.sin(age*Math.PI*2+seed*12)*.014);
 const sample=pathSample(path,q),normal=sample.n,binormal=unit(cross(sample.t,normal));
 const fan=Math.sin(Math.PI*age)*(.008+.029*burst)*(.4+.6*lag/.30);
 const p=plus(off3(sample.p,normal,fan*(.3+seed)),scale(binormal,fan*Math.sin(seed*36+time*.55)));
 const life=sm(age/.16)*(1-sm((age-.78)/.22)),intensity=a*envelope*life*(.36+.64*seed)*(1-lag*.9);
 const tint=lerp3(color,white,Math.pow(seed,3)*.75);
 push(p,tint,intensity,.52+seed*.95);
 if(seed>.69&&intensity>.065){const past=pathSample(path,Math.max(0,q-.012-seed*.012));const delta=minus(sample.p,past.p);line(minus(p,delta),p,tint,intensity*.62);streaks++;}
 }
 if(envelope>.05){push(head.p,white,a*envelope,.95+burst*.65);packets++;if(i===0||i===2)emit(off3(head.p,head.n,.035),color,a*envelope*(.23+.15*burst),.11+.025*burst);}
 }
 // A local concentration gathers and disperses along the measured patch, not a floating sphere.
 if(burst>.10&&f.motes.length){
 const m=f.motes[Math.floor(f.motes.length*.35)],center=m.p,energy=activity*burst;
 for(let j=0;j<Math.min(80,f.motes.length*2);j++){
 const q=f.motes[j%f.motes.length],seed=hash(j*39+f.n.id*79),age=(time*.16+seed)%1;
 const wave=Math.sin(Math.PI*age),radius=dist(q.p,center),converge=(1-burst)*.25;
 const p=off3(lerp3(q.p,center,converge),q.n,.018+wave*(.014+.035*seed));
 push(p,lerp3(color,white,seed*.55),energy*wave*Math.exp(-radius*3.3)*(.36+.64*seed),.63+seed*1.35);
 }
 emit(off3(center,m.n,.055),color,energy*.46,.15);
 }
 // A brief measurement frame only for a selected high-detail, compact surface patch.
 const event=events.find(e=>e.f===f&&Math.abs(time-e.time)<e.duration/2);
 if(event&&$('bounds').checked){
 const age=(time-event.time)/event.duration+.5,a=sm(age/.22)*(1-sm((age-.70)/.30))*visible*.76;
 if(a>.035){boxes++;const lo=f.lo,hi=f.hi,xyz=(x,y,z)=>off3(plus(f.n.p,plus(scale(f.u,x),plus(scale(f.v,y),scale(f.normal,z)))),f.normal,.028);
 const corners=Array.from({length:8},(_,i)=>xyz(...lo.map((v,j)=>i&(1<<j)?hi[j]:v)));
 for(let i=0;i<8;i++)for(let j=0;j<3;j++){if(i&(1<<j))continue;const p=corners[i],q=corners[i|(1<<j)];line(p,lerp3(p,q,.18),white,a*.72);line(q,lerp3(q,p,.18),white,a*.72);if(j!==2)line(p,q,color,a*.18);}
 const y=mix(lo[1],hi[1],sm(age)),p=xyz(lo[0],y,hi[2]),q=xyz(hi[0],y,hi[2]);line(p,q,color,a*.46);push(p,white,a,.85);push(q,white,a,.85);}
 }
 }

 // The four CHOP-like channels produce separate geometry operators using the same timed
 // control envelopes and data-derived pitches as the synthesizer. These marks are anchored to samples.
 for(const e of activeScore){
  const f=e.f,age=time-e.time,u=age/e.duration,env=envelope(e,time),dep=depth(f.n.p);
  const a=env*sm((dep-.18)/.4)*(1-sm((dep-3.1)/1.4))*(.70+.30*e.value);
  if(a<.015)continue;
  const tint=VOICES[e.v].color,headColor=lerp3(tint,white,.52),root=f.traceRoot;
  let sum=[0,0,0],weight=0;
  const addLight=(p,k)=>{sum=plus(sum,scale(p,k));weight+=k;};
  if(e.v===0){
   // Density: travelling geodesic wavefronts across contiguous scan cells.
   for(const q of f.trace){
    const c=q.c,phase=q.g-u*1.35,band=Math.exp(-Math.pow(phase/.085,2))+.38*Math.exp(-Math.pow((phase+.18)/.07,2));
    if(band<.045)continue;
    const p=off3(c.p,c.normal,.017+.025*band),k=a*band;
    push(p,tint,k,.8+1.0*band);addLight(off3(p,c.normal,.03),k);signalMarks++;
    const tangent=unit(cross(c.normal,[0,0,1]));line(off3(p,tangent,-.014*band),off3(p,tangent,.014*band),headColor,k*.65);
   }
   // Isofront intersections are extracted on actual neighbour edges, not a floating ring.
   for(const edge of f.chEdges){const x=edge.g0-u*1.35,y=edge.g1-u*1.35;if(x*y>0||Math.abs(x-y)<.00001)continue;
    const f0=clamp(x/(x-y)),p=off3(lerp3(edge.a.p,edge.b.p,f0),edge.a.normal,.027);push(p,headColor,a,1.35);signalMarks++;
   }
  }else if(e.v===1){
   // Contrast: bright granular streams ride a measured surface path, with note-synchronous tails.
   if(e.path){const k=sm(u),head=pathSample(e.path,k);
    for(let j=0;j<Math.round(100*density+36);j++){
     const seed=hash(j*97+f.n.id*71+e.seed*400),lag=hash(j*53+e.seed*91)*.32;
     if(k<lag)continue;const q=pathSample(e.path,k-lag),b=unit(cross(q.t,q.n)),curl=Math.sin(Math.PI*lag/.32)*(.012+.025*e.value);
     const p=plus(off3(q.p,q.n,.014+curl*seed),scale(b,curl*Math.sin(seed*35+age*3)));
     const alpha=a*(1-lag/.36)*(.35+.65*seed);push(p,lerp3(tint,white,seed*.6),alpha,.6+seed*1.25);
     if(seed>.66){const tail=pathSample(e.path,Math.max(0,k-lag-.022));line(minus(p,minus(q.p,tail.p)),p,tint,alpha*.74);}
     signalMarks++;
    }
    push(head.p,headColor,a,2.3);emit(off3(head.p,head.n,.035),tint,a*.48,.14);
   }
  }else if(e.v===2){
   // Orientation: short projected vectors reveal changes in measured surface normals.
   const cells=f.trace.filter(q=>q.c.salience>.13);
   for(const [j,q] of cells.entries()){
    if(hash(j*39+f.n.id)>density)continue;
    const c=q.c,travel=sm(u*1.8-q.g*.9),fade=1-sm((u-.58)/.42),k=a*travel*fade*(.4+.6*c.salience);
    const p=off3(c.p,c.normal,.015),len=(.015+.045*c.salience)*Math.sin(travel*Math.PI*.75),tip=off3(p,c.normal,len);
    line(p,tip,tint,k*.65);push(tip,headColor,k,.8+1.2*c.salience);addLight(off3(tip,c.normal,.035),k);signalMarks++;
   }
  }else{
   // Scale: intermittent micro-streaks travel along Gaussian neighbour axes;
   // the measured footprint controls the length, and the same note gates the burst.
   for(const [j,m] of f.motes.entries()){
    if(m.seed>density||u<m.seed*.22)continue;
    const q=clamp((u-m.seed*.22)/.78),p=off3(lerp3(m.p,m.q,q),m.n,.019+Math.sin(q*Math.PI)*m.size);
    const k=a*Math.sin(q*Math.PI)*(.3+.7*m.weight),len=.008+m.size*1.9;
    line(off3(p,m.t,-len),p,tint,k*.8);push(p,headColor,k,.65+m.size*45);addLight(off3(p,m.n,.035),k);signalMarks++;
   }
  }
  if(weight>.01)emit(scale(sum,1/weight),tint,Math.min(.38,a*.48),.12+.025*e.value);
 }

 const spatial=spatialGeometry(time,reverse,density,depth,push,line,emit,$('spatial').checked);
 // Illumination follows the particle heads and concentrations. Measurement brackets emit nothing.
 sources.sort((a,b)=>b.k-a.k);const lights=[];for(const e of sources){if(lights.length>=LIGHTS)break;if(lights.every(q=>dist(e.p,q.p)>.13))lights.push(e);}
 setLights(spill?lights:[]);mat.setParameter('uAmbient',+($('ambient').value));mat.setParameter('uPower',+($('light').value));
 updateMesh(particleMesh,points,pointColors,pc.PRIMITIVE_POINTS,sizes);updateMesh(lineMesh,lines,lineColors,pc.PRIMITIVE_LINES);particleInstance.visible=show;lineInstance.visible=show;
 $('chapter').textContent=points.length/3+' particles / '+streaks+' streaks / '+packets+' currents / '+boxes+' active measurements / '+signalMarks+' signal marks / '+spatial.central+' suspended particles';
 Object.assign(window.spatialResidueState,{time,frames:window.spatialResidueState.frames+1,activeSites,boxes,particles:points.length/3,packets,streaks,signalMarks,centralParticles:spatial.central,spatialMarks:spatial.marks,spatialEventsActive:spatial.active,lines:lines.length/6,lights:lights.length});
}
function makeSurfaceAudio(){
 const rate=48000,n=rate*D,l=new Float32Array(n),r=new Float32Array(n),events=scores[$('reverse').checked?1:0],tau=Math.PI*2;
 // Event-wise synthesis: the visual operators use these exact onset times, envelopes and channels.
 for(const e of events){
  const start=Math.round(e.time*rate),end=Math.min(n,start+Math.ceil((e.duration+.8)*rate)),f=e.frequency,pan=e.pan;
  let noiseSeed=Math.floor(e.seed*4294967295)>>>0,lp=0,previous=0;
  const left=Math.sqrt((1-pan)*.5),right=Math.sqrt((1+pan)*.5);
  for(let i=start;i<end;i++){
   const t=(i-start)/rate,env=envelope(e,e.time+t),tail=t>e.duration?Math.exp(-(t-e.duration)*9)*.008:0;
   noiseSeed=(Math.imul(noiseSeed,1664525)+1013904223)>>>0;const noise=noiseSeed/4294967296*2-1;lp=.90*lp+.10*noise;
   let sig=0;
   if(e.v===0){const phase=tau*f*t;sig=(Math.sin(phase)*.8+Math.sin(phase*2+.16*Math.sin(tau*.8*t))*.15+Math.sin(phase*.5)*.28)*(.09*env);}
   if(e.v===1){const phase=tau*f*t,pluck=Math.exp(-t*2.5),fm=Math.sin(phase+Math.sin(phase*2.01)*(1.8*pluck+.12));sig=(fm*.66+Math.sin(phase*1.997)*.16+lp*.12)*(.058*env);}
   if(e.v===2){const phase=tau*f*t,slow=.5+.5*Math.sin(tau*.9*t);sig=(Math.sin(phase+.7*Math.sin(phase*.5))*.48+Math.sin(phase*1.502)*.30+Math.sin(phase*2.003)*.17)*(.045*env*(.65+.35*slow));}
   if(e.v===3){const phase=tau*f*t,gate=Math.exp(-((t*7)%1)*7);sig=(Math.sin(phase)*.46+Math.sin(phase*2.76)*.12+(noise-lp)*.24)*(.045*env*gate);}
   sig=(sig+tail*Math.sin(tau*f*t))*(.65+.35*e.value);previous=sig;const k=i+Math.round((.115+.05*e.seed)*rate);
   l[i]+=sig*left;r[i]+=sig*right;if(k<n){l[k]+=sig*right*.20;r[k]+=sig*left*.20;}
  }
 }
 // A quiet tonal bed ties together the four voices. Final saturation is gentle and deterministic.
 for(let i=0;i<n;i++){const t=i/rate,fade=sm(t/1.1)*(1-sm((t-D+2)/2)),root=55*2**([0,3,5,7][Math.floor(t/13.5)%4]/12),bed=.010*Math.sin(tau*root*t)+.005*Math.sin(tau*root*1.5*t+.25*Math.sin(t*.7));l[i]=Math.tanh((l[i]+bed)*1.6)*fade;r[i]=Math.tanh((r[i]+bed)*1.6)*fade;}
 return {rate,l,r};
}

function makeAudio(){
 const {rate,l,r}=makeSurfaceAudio(),n=l.length,events=spaceScores[$('reverse').checked?1:0];
 // Surface voices become a quieter bed; central currents have their own spatial resonators.
 for(let i=0;i<n;i++){l[i]*=.64;r[i]*=.64;}
 for(const e of events){
  const start=Math.max(0,Math.floor(e.time*rate)),end=Math.min(n,Math.ceil((e.time+e.duration+1.1)*rate));
  const f=e.frequency,section=e.section,kind=e.kind;
  // Modal ratios reflect measured width, surface roughness and scale; no external samples.
  const ratio=1.45+section.scaleValue*.42,inharm=2.03+section.detail*.28;
  const left=Math.sqrt((1-e.pan)*.5),right=Math.sqrt((1+e.pan)*.5);
  let rng=Math.floor(e.seed*4294967295)>>>0,lp=0,slow=0,phase=0,phase2=0;
  const beat=.29+.15*e.signal[3],detune=.003+e.signal[1]*.008;
  for(let i=start;i<end;i++){
   const t=i/rate-e.time,env=spaceEnv(e,i/rate),release=t>e.duration?Math.exp(-(t-e.duration)*5.4)*.009:0;
   rng=(Math.imul(rng,1664525)+1013904223)>>>0;const noise=rng/4294967296*2-1;lp+=.12*(noise-lp);slow+=.005*(noise-slow);
   const bend=(kind===0?-.07:kind===2?.055:0)*Math.exp(-t*1.3)+.006*Math.sin(TAU*.65*t);
   phase+=TAU*f*(1+bend)/rate;phase2+=TAU*f*(1+detune)/rate;
   const flutter=.72+.28*Math.sin(TAU*(.35+e.signal[2]) *t+e.seed*TAU),pulse=Math.exp(-((t/beat)%1)*5.5);
   let sig=0;
   if(kind===0){ // deep physical swell with beating harmonics and lightly driven sub
    sig=(Math.sin(phase*.5)*.36+Math.sin(phase)*.52+Math.sin(phase2)*.22+Math.sin(phase*ratio)*.13)*(.105*env*flutter);
   }else if(kind===1){ // struck, evolving metallic resonators with echoing grains
    const hit=Math.exp(-t*2.6),fm=Math.sin(phase+Math.sin(phase*ratio)*(1.9*hit+.18));
    sig=(fm*.53+Math.sin(phase*inharm)*.23+Math.sin(phase*3.71)*.09+lp*.16)*(.092*env*(.24+.76*pulse));
   }else if(kind===2){ // drifting bowed texture and spectral chords
    const bow=.5+.5*Math.sin(TAU*.31*t+e.seed*6);sig=(Math.sin(phase+.35*Math.sin(phase*.501))*.34+Math.sin(phase2*1.498)*.26+Math.sin(phase*2.003)*.16+Math.sin(phase*ratio)*.10+slow*.12)*(.079*env*(.45+.55*bow));
   }else{ // granular glass, note clusters with spatially varying rhythmic gaps
    const g=Math.sin(Math.PI*((t/beat)%1));sig=(Math.sin(phase)*.36+Math.sin(phase*inharm)*.21+Math.sin(phase*4.19)*.10+(noise-lp)*.25)*(.066*env*g*g*(.45+.55*pulse));
   }
   sig=(sig+release*Math.sin(phase))*(.60+.40*e.value);
   l[i]+=sig*left;r[i]+=sig*right;
   const d1=i+Math.round((.17+section.width*.08)*rate),d2=i+Math.round((.37+section.detail*.11)*rate);
   if(d1<n){l[d1]+=sig*right*.25;r[d1]+=sig*left*.25;}
   if(d2<n){l[d2]+=sig*left*.12;r[d2]+=sig*right*.12;}
  }
 }
 // Small diffuse stereo reflections, smooth dynamics. No clipping or abrupt reset at a frame boundary.
 const dL=Math.round(rate*.083),dR=Math.round(rate*.127),d2=Math.round(rate*.231);
 let lpL=0,lpR=0;
 for(let i=0;i<n;i++){
  const a=l[i],b=r[i],reflectionL=i>dL?r[i-dL]*.095:0,reflectionR=i>dR?l[i-dR]*.095:0;
  lpL=lpL*.83+(a+reflectionL)*.17;lpR=lpR*.83+(b+reflectionR)*.17;
  const echoL=i>d2?l[i-d2]*.065:0,echoR=i>d2?r[i-d2]*.065:0,fade=sm(i/rate/.6)*(1-sm((i/rate-D+2)/2));
  l[i]=Math.tanh((a*.82+lpL*.18+reflectionL+echoL)*1.65)*fade;
  r[i]=Math.tanh((b*.82+lpR*.18+reflectionR+echoR)*1.65)*fade;
 }
 return {rate,l,r};
}

let audioData,audioDirection=null;function ensureAudio(){const direction=$('reverse').checked;if(audioDirection!==direction){audioDirection=direction;audioData=null;buffer=null;}audioData??=makeAudio();}
function stopAudio(){if(source){try{source.stop()}catch{}source=null}}
function audioAt(){stopAudio();if(muted||!audio||!playing)return;ensureAudio();if(!buffer){buffer=audio.createBuffer(2,audioData.l.length,audioData.rate);buffer.copyToChannel(audioData.l,0);buffer.copyToChannel(audioData.r,1)}source=audio.createBufferSource();source.buffer=buffer;source.connect(audio.destination);source.start(0,Math.min(t,D-.01));epoch=performance.now()-t*1000}
function seek(x){t=clamp(x,0,D);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 54.00';if(playing){epoch=performance.now()-t*1000;audioAt()}}
function pause(){playing=false;stopAudio();$('play').textContent='Play'}
function play(){if(t>=D)seek(0);playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';audioAt()}
function wav(){ensureAudio();const {l,r,rate}=audioData,b=new ArrayBuffer(44+l.length*4),v=new DataView(b);const s=(o,x)=>{for(let i=0;i<x.length;i++)v.setUint8(o+i,x.charCodeAt(i))};s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,l.length*4,true);for(let i=0;i<l.length;i++){v.setInt16(44+i*4,clamp(l[i],-1,1)*32767,true);v.setInt16(46+i*4,clamp(r[i],-1,1)*32767,true)}return new Uint8Array(b)}
async function capture(){if(!ready||rendering)return;pause();rendering=true;$('render').disabled=$('play').disabled=$('seek').disabled=true;try{const {Zip,ZipPassThrough}=await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');const chunks=[];const zip=new Zip((err,data,final)=>{if(err)throw err;chunks.push(data)});const add=(name,bytes)=>{const f=new ZipPassThrough(name);zip.add(f);f.push(bytes,true)};app.resizeCanvas(1200,400);for(let i=0;i<D*FPS;i++){seek(i/FPS);await new Promise(resolve=>{let n=0;const cb=()=>{if(++n>=3){app.off('postrender',cb);resolve()}};app.on('postrender',cb)});const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Could not read canvas');add('frames/'+String(i).padStart(5,'0')+'.png',new Uint8Array(await blob.arrayBuffer()));status('Rendering frame '+(i+1)+' / '+D*FPS)}add('spatial-residue.wav',wav());add('README.txt',new TextEncoder().encode('Spatial Residue v.09 | 1200x400 | 24 fps | 54 seconds. Frames 00000–01295 and matching stereo WAV.'));zip.end();const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));const a=document.createElement('a');a.href=url;a.download='spatial-residue-v09-1200x400.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Frame sequence and WAV exported.')}catch(e){status('Export failed: '+e.message)}finally{rendering=false;$('render').disabled=$('play').disabled=$('seek').disabled=false;seek(0)}}
async function load(file){$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.setCanvasFillMode(pc.FILLMODE_NONE);app.setCanvasResolution(pc.RESOLUTION_FIXED,1200,400);device.maxPixelRatio=1;app.resizeCanvas(1200,400);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_NONE});app.root.addChild(cam);cameraAt(0);app.start();status('Loading photographic Gaussian capture…');objectURL=URL.createObjectURL(file);const asset=new pc.Asset('Freeman Alley','gsplat',{url:objectURL,filename:file.name});await new Promise((resolve,reject)=>{asset.once('load',resolve);asset.once('error',reject);app.assets.add(asset);app.assets.load(asset)});cloud=new pc.Entity('Freeman Alley');cloud.addComponent('gsplat',{asset,unified:false});app.root.addChild(cloud);installLight();setupParticles();installBloom();let previousFrame='';app.on('update',()=>{if(!ready)return;if(playing&&!rendering){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 54.00';if(t>=D)pause()}const key=[t,...['ambient','light','density','offset','height','pitch','bloom'].map(k=>$(k).value),$('reverse').checked,$('graphics').checked,$('spill').checked,$('bounds').checked,$('spatial').checked].join('|');if(key!==previousFrame){previousFrame=key;draw(t)}});ready=true;window.spatialResidueState.ready=true;$('prompt').hidden=true;for(const k of ['play','sound','seek','render'])$(k).disabled=false;status(window.spatialResidueState.sourceCount.toLocaleString()+' Gaussians / '+field.length.toLocaleString()+' measured cells / '+network.length+' measured regions / '+links.length+' graph connections.');seek(0);draw(0);}catch(e){console.error(e);window.spatialResidueState.error=e.message;status('Load failed: '+e.message);$('file').disabled=false;canvas.hidden=true;app?.destroy();if(objectURL)URL.revokeObjectURL(objectURL)}}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value)};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;audioAt()}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('reverse').onchange=()=>{if(playing)audioAt();};$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
