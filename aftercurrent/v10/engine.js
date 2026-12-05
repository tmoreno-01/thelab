let pc; const nextFrame=()=>new Promise(r=>setTimeout(r,0));
const $=x=>document.getElementById(x),V=(x=0,y=0,z=0)=>new pc.Vec3(x,y,z),C=(r,g,b,a=1)=>new pc.Color(r,g,b,a);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),sm=x=>{x=clamp(x);return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t,hash=(n)=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const D=96,FPS=24,canvas=$('city');let app,device,cam,mat,cloud,particleMesh,particleMat,particleInstance,ready=false,playing=false,rendering=false,t=0,epoch=0,objectURL,field=[],edges=[],audio,source,buffer,muted=true;
const status=s=>{$('status').textContent=s;$('loadMessage').textContent=s;};
window.spatialResidueState={ready:false,frames:0,time:0,error:null};
const palette=[[1,.68,.32],[.47,.79,1],[.75,.91,.72],[.83,.65,1],[1,.49,.32],[.59,.87,.99]];
let score=[],scoreReady=false,glowFrame=0,raySeed=1,master=null,emitters=[],rayStats={},collisionField=[];const BPM=120,PPQ=480,BEAT=60/120,scale=[0,2,3,5,7,9,10],hues=[[.48,.76,1],[1,.70,.32],[.83,.91,1],[.95,.43,.19]];
let readings=[],network=[],links=[],lightTex,lineMesh,lineInstance,lineMat,regions=[],harmonies=[],layersStats={},view={yaw:45,pitch:45,dist:1.65,target:null,rev:0},pressed=new Set();const colors=[[.48,.80,1],[1,.56,.24],[.59,.88,.75],[.96,.67,.88],[.73,.65,1],[.95,.91,.53],[.35,.86,.92],[1,.38,.34]];const voiceNames=['Sub / pressure','Glass / optical','Metal / reflection','Impact / transient','Harmonic field','Surface transport','Cross sections','Curvature / grains'];
const grid={nx:48,ny:32,nz:128,tiles:8,min:[-1,-1,-1],max:[1,1,1]};
let unit=1, bounds, axis=2, up=-1, floorNodes=[], skatePaths=[], viewAxis=2;
grid.w=grid.nx*grid.tiles;grid.h=grid.ny*Math.ceil(grid.nz/grid.tiles);
grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
const volume=new Float32Array(grid.w*grid.h*3);
const palette3=[[.47,.83,.98],[.97,.72,.39],[.70,.92,.83],[.66,.75,1]];
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function rotateAxis(x,y,z,w,i){return i===0?[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)]:i===1?[2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)]:[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)];}
const add3=(a,b)=>a.map((v,j)=>v+b[j]),sub3=(a,b)=>a.map((v,j)=>v-b[j]),mul3=(a,k)=>a.map(v=>v*k),dot3=(a,b)=>a.reduce((v,x,j)=>v+x*b[j],0),norm3=a=>mul3(a,1/(Math.hypot(...a)||1)),cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
let lastProxySources=[];let spatialIndex,cellSize,traceMin,traceMax,automation=[],streams=[],waveTrees=[],lastLightSettings='',scoreRevision=0,visualScore=[],ribbons=[],sectionCells=[],spatialFields=[],composition=[],particleFlows=[],proxy=null,relightCam=null,relightTarget=null,relightLayer=null,proxyMaterial=null,lamps=[],proxyTriangles=0,signalField=null,braids=[],opticalFans=[],resonantMaps=[],lampState=[],coverageMode=0,episodes=[],pointSamples=[],volumeTex=null,proxyCoverage=0,fogMesh=null,fogInstance=null,resonantFronts=[],frontStats={},frontModes=[];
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
 if(!emitters.length)throw Error('No emitter anchors');floorNodes=network.filter(n=>Math.abs(n.normal[1])>.5);links=[];buildRegions();buildScore();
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
function buildRegions(){
 // Coarser spatial cells provide measured centroids, density, covariance proxy and connected surface graph.
 const groups=new Map(),size=unit*.038;
 for(const c of network){const key=c.p.map(v=>Math.floor(v/size)).join(',');let g=groups.get(key);if(!g){g={key,p:[0,0,0],normal:[0,0,0],n:0,cells:[],adj:[],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]};groups.set(key,g);}
 g.cells.push(c);g.n+=c.n;for(let j=0;j<3;j++){g.p[j]+=c.p[j]*c.n;g.normal[j]+=c.normal[j]*c.n;g.lo[j]=Math.min(g.lo[j],c.p[j]);g.hi[j]=Math.max(g.hi[j],c.p[j]);}}
 regions=[...groups.values()].filter(g=>g.cells.length>=2).map(g=>{g.p=mul3(g.p,1/g.n);g.normal=norm3(g.normal);g.curvature=g.cells.reduce((a,c)=>a+(1-Math.abs(dot3(c.normal,g.normal))),0)/g.cells.length;g.mass=clamp(Math.log1p(g.n)/8);g.extent=dist(g.lo,g.hi);return g;});
 const lookup=new Map(regions.map(g=>[g.key,g]));for(const g of regions){const ij=g.key.split(',').map(Number);for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){if(!x&&!y&&!z)continue;const q=lookup.get([ij[0]+x,ij[1]+y,ij[2]+z].join(','));if(q&&dist(g.p,q.p)<unit*.075&&Math.abs(dot3(g.normal,q.normal))>.35)g.adj.push(q);}}
 regions.sort((a,b)=>b.n-a.n);
}
function buildScore(){
 score=[];let launched=0,hits=0,reflections=0;const seed=raySeed*103,duration=D;
 const norm=(v,j)=>clamp((v-bounds.lo[j])/Math.max(bounds.hi[j]-bounds.lo[j],unit*.001));
 const area=regions.length?regions:field.map(c=>({...c,cells:[c],mass:.4,curvature:0,adj:[],lo:c.p,hi:c.p}));
 const choose=(pool,k)=>pool[Math.min(pool.length-1,Math.floor(hash(seed+k)*pool.length))];
 const phrase=8*BEAT,groups=Array.from({length:Math.ceil(D/phrase)},()=>[]);
 for(const g of area)groups[Math.min(groups.length-1,Math.floor(norm(g.p[axis],axis)*groups.length))].push(g);
 // Derive a slow-changing harmonic framework from the geometry of consecutive sections.
 // Voice-leading favours small changes; pitches stay in a common Dorian pitch collection.
 const degreeToMidi=(d,base=38)=>base+scale[((d%7)+7)%7]+12*Math.floor(d/7);
 harmonies=groups.map((g,i)=>{const p=g.length?g:area,top=p.slice(0,Math.min(p.length,16)),height=top.reduce((a,n)=>a+norm(n.p[1],1),0)/top.length,rough=top.reduce((a,n)=>a+(n.curvature||0),0)/top.length;const roots=[0,3,5,4],raw=roots[Math.min(3,Math.floor(clamp(height*.75+rough*.25)*4))];return {root:i===0||i===groups.length-1?0:raw,region:top[0],rough};});
 const chordAt=t=>harmonies[Math.min(harmonies.length-1,Math.floor(Math.max(0,t)/phrase))];
 const note=(t,degree,base,consonant=false)=>{const root=chordAt(t).root;const d=consonant?root+[0,2,4,6][((degree%4)+4)%4]+7*Math.floor(degree/4):root+degree;return degreeToMidi(d,38+12*Math.round((base-38)/12));};
 const add=(e)=>{if(e.time<0||e.time>D-.12)return;e.duration=Math.min(e.duration,D-e.time);e.pitch=clamp(Math.round(e.pitch),24,96);e.velocity=clamp(Math.round(e.velocity),12,115);e.color=colors[e.channel];e.pan=clamp((norm(e.b.p[0],0)-.5)*1.5,-.75,.75);score.push(e);};
 // Optical voices: real specular strikes, with independent pulse trains and a changing activity envelope.
 for(let voice=0;voice<4;voice++){const clock=BEAT*[1.5,2.5,3.5,3][voice];for(let k=0;k<Math.ceil(D/clock);k++){const start=.18+voice*.19+k*clock;if(start>D-2)break;const activity=.22+.78*Math.pow(Math.sin(Math.PI*start/D),.7);if(hash(seed+voice*73+k*13)>.48+.48*activity)continue;
 const emitter=emitters[(k+voice*3)%emitters.length],target=choose(field,voice*271+k*71);let p=emitter.p.slice(),d=norm3(sub3(target.p,p)),prev=-1,time=start,energy=.95;launched++;
 for(let bounce=0;bounce<5&&energy>.15;bounce++){const hit=rayHit(p,d,prev);if(!hit)break;const flight=clamp(hit.distance/unit*1.35,.06,.95);time+=flight;if(time>D-1)break;hits++;if(bounce)reflections++;
 const n=hit.node,rough=1-hit.incidence,mass=clamp(Math.log1p(n.n)/6),len=hit.distance/unit,ch=bounce?(voice+bounce)%4:voice,deg=Math.round(norm(hit.p[1],1)*6+len*5+rough*2);
 const motif=[0,1,2,1,3,2,0,1,4,2,1,0];const pitch=ch===0?note(time,deg%2,26,true):ch===3?36+Math.round(rough*7):note(time,(motif[(k+bounce*2)%motif.length]+deg%3)%6,ch===1?43:50,true);
 add({time,duration:[.70+mass*.9,.18+rough*.45,.09+len*.18,.12][ch],pitch,velocity:(45+mass*32+hit.incidence*24)*energy,channel:ch,a:{p:p.slice()},b:{...n,p:hit.p.slice()},kind:bounce?'reflection':'laser',bounce,flight,incidence:hit.incidence,distance:hit.distance,energy});
 d=norm3(sub3(d,mul3(hit.normal,2*dot3(d,hit.normal))));p=add3(hit.p,mul3(d,unit*.003));prev=n.id;energy*=.64+.15*hit.incidence;}
 }}
 // Pressure/harmonic fields: geometry chooses a chord and spatial distribution, not an arbitrary backing track.
 for(let i=0;i<harmonies.length;i++){const time=i*phrase+.12,g=harmonies[i].region,root=harmonies[i].root,near=groups[i].slice(0,12);
 for(let j=0;j<3;j++){const n=near[j*3]||g,pitch=degreeToMidi(root+[0,2,4][j]+(j===2?7:0),38);add({time:time+j*.14,duration:phrase*.88,pitch,velocity:40+32*(n.mass||.45),channel:4,a:g,b:n,kind:'harmonic field',flight:0,energy:.65,incidence:1-(n.curvature||0)});}}
 // Surface transport: independent packets move only along connected measured cells, emitting at arrivals.
 const connected=area.filter(g=>g.adj.length);for(let k=0;k<40&&connected.length;k++){const start=.55+k*BEAT*4.5;if(start>D-3)break;let a=choose(connected,700+k*29),prev=null,tt=start;
 for(let j=0;j<9;j++){const choices=a.adj.filter(b=>b!==prev);if(!choices.length)break;const b=choose(choices,910+k*43+j*5),len=dist(a.p,b.p),flight=clamp(len/unit*5,.12,.48);tt+=flight;add({time:tt,duration:.22+(b.curvature||0)*.35,pitch:note(tt,Math.round(norm(b.p[1],1)*7+(b.curvature||0)*5),43,true),velocity:43+35*b.mass,channel:5,a,b,kind:'surface transport',flight,energy:.7,incidence:Math.abs(dot3(a.normal,b.normal))});prev=a;a=b;}}
 // Cross-section intersections: scan plane crosses real occupied regions, triggering sectional contours.
 for(let k=0;k<Math.floor(D/(BEAT*1.5));k++){const time=.4+k*BEAT*1.5,position=(k%Math.max(1,Math.floor(D/(BEAT*1.5))))/Math.max(1,Math.floor(D/(BEAT*1.5))-1),bin=area.filter(g=>Math.abs(norm(g.p[axis],axis)-position)<.028);if(!bin.length)continue;const n=choose(bin.slice(0,40),1900+k*23);add({time,duration:.42+(n.mass||.5)*.5,pitch:note(time,Math.round(norm(n.p[1],1)*5),50,true),velocity:45+28*(n.mass||.5),channel:6,a:n,b:n,kind:'section',flight:0,energy:.8,incidence:1-(n.curvature||0),sectionAxis:axis});}
 // Curvature transients: irregular clusters of small notes at measured normal discontinuities.
 const rough=area.slice().sort((a,b)=>(b.curvature||0)-(a.curvature||0)).slice(0,Math.max(1,Math.ceil(area.length*.18)));
 for(let k=0;k<Math.floor(D/(BEAT*2));k++){const time=.3+k*BEAT*2;if(hash(seed+k*27)<.28)continue;const g=choose(rough,2700+k*19),count=2+Math.floor((g.curvature||0)*5);
 for(let j=0;j<count;j++){const c=g.cells[Math.floor(hash(seed+k*11+j*29)*g.cells.length)]||g;add({time:time+j*(.095+.05*hash(seed+j*17+k)),duration:.10+.18*(g.curvature||0),pitch:note(time,Math.round(norm(c.p[1],1)*5)+j%3,55,true),velocity:35+30*(g.mass||.5),channel:7,a:g,b:{...g,p:c.p,normal:c.normal},kind:'curvature',flight:0,energy:.55,incidence:1-(g.curvature||0)});}}
 buildCurrents(area,connected,add,note,choose,norm,seed);
 buildSpatialFields(area,connected,add,note,choose,norm,seed);
 simulateParticleTransport(connected,add,note,seed,norm);
 simulateSignalField(connected,add,note,seed,norm);
 buildInterference(connected,add,note,seed,norm);
 buildEpisodes(area,connected,add,note,seed,norm);
 buildResonantFronts(area,connected,add,note,seed,norm);
 visualScore=score.slice().sort((a,b)=>a.time-b.time);score=orchestrateFronts(visualScore);
 score.sort((a,b)=>a.time-b.time||a.channel-b.channel);const last=new Map();score=score.filter(e=>{const key=e.channel+':'+e.pitch,prev=last.get(key);if(prev&&e.time-prev.time<.012)return false;if(prev&&prev.time+prev.duration>e.time)prev.duration=Math.max(.004,e.time-prev.time-.004);last.set(key,e);return true;});
 if(!score.length)throw Error('No spatial events found');scoreRevision++;buildAutomation();layersStats=Object.fromEntries(voiceNames.map((n,i)=>[n,score.filter(e=>e.channel===i).length]));rayStats={launched,hits,reflections,notes:score.length,regions:regions.length};Object.assign(window.spatialResidueState,rayStats,{layers:layersStats});
}

function buildCurrents(area,connected,add,note,choose,norm,seed){
 streams=[];waveTrees=[];if(!connected.length)return;
 const palette=[[.29,.95,.83],[.38,.63,1],[1,.56,.27],[.84,.37,.98],[.92,.91,.60]],motif=[0,2,4,2,1,3,2,0];
 for(let k=0;k<54;k++){
 const start=.2+k*D/55,root=choose(connected,4100+k*47);let a=root,prev=null,tt=start,path=[{p:a.p,time:tt,node:a}],used=new Set([a]);
 for(let j=0;j<22;j++){
 const choices=a.adj.filter(b=>b!==prev&&!used.has(b));if(!choices.length)break;const flow=prev?norm3(sub3(a.p,prev.p)):norm3(sub3(bounds.mid,a.p));
 choices.sort((b,c)=>{const rank=n=>.55*dot3(norm3(sub3(n.p,a.p)),flow)+.34*(n.curvature||0)+.35*hash(seed+k*133+j*11+Math.floor(n.p[0]/unit*999));return rank(c)-rank(b);});
 const b=choices[Math.min(choices.length-1,hash(seed+k*23+j*47)>.83?1:0)],len=dist(a.p,b.p);tt+=clamp(len/unit*5.7,.095,.32);if(tt>D-.6)break;used.add(b);path.push({p:b.p,time:tt,node:b});
 if(j%3===0||b.adj.length>=7&&j%2===0){const ch=j%7===0?7:5,degree=(motif[(k+j)%motif.length]+Math.round(norm(b.p[1],1)*3))%8;add({time:tt,duration:.14+.23*(b.mass||.4),pitch:note(tt,degree,ch===5?43:55,true),velocity:34+29*(b.mass||.4)+12*(b.curvature||0),channel:ch,a,b,kind:'current junction',flight:0,energy:.48,incidence:Math.abs(dot3(a.normal,b.normal))});}
 prev=a;a=b;
 }
 if(path.length>2)streams.push({path,start,end:tt,color:palette[k%palette.length],seed:k});
 if(k%3===0){const frontier=[{n:root,depth:0,parent:null}],seen=new Set([root]),tree=[];for(let i=0;i<frontier.length&&tree.length<95;i++){const v=frontier[i];tree.push(v);if(v.depth>=8)continue;const children=v.n.adj.filter(q=>!seen.has(q)).sort((a,b)=>(b.curvature||0)-(a.curvature||0)).slice(0,3);for(const n of children){seen.add(n);frontier.push({n,depth:v.depth+1,parent:v.n});}}
 const begin=start+.3;waveTrees.push({tree,start:begin,color:palette[(k+2)%palette.length]});for(const v of tree.filter((v,i)=>v.depth>0&&i%12===0)){const time=begin+v.depth*.26;add({time,duration:.25+(v.n.mass||.4)*.25,pitch:note(time,(v.depth+Math.round(norm(v.n.p[1],1)*3))%7,50,true),velocity:39+24*(v.n.mass||.4),channel:6,a:v.parent,b:v.n,kind:'branch arrival',flight:0,energy:.5,incidence:Math.abs(dot3(v.n.normal,v.parent.normal))});}}
 }}
function movementAt(time){
 const p=clamp(time/D),a=[{n:'I / Dormancy',flow:.85,laser:.35,section:.16,wave:.45,mist:.95},{n:'II / Transmission',flow:1,laser:.72,section:.5,wave:.65,mist:.62},{n:'III / Interference',flow:.9,laser:1,section:.92,wave:1,mist:.65},{n:'IV / Dissipation',flow:.95,laser:.35,section:.4,wave:.7,mist:1}];const x=p*3,i=Math.min(2,Math.floor(x)),f=sm(x-i),out={n:a[Math.min(3,Math.floor(p*4))].n};for(const k of ['flow','laser','section','wave','mist'])out[k]=mix(a[i][k],a[i+1][k],f);return out;}
function curateScore(events){
 const phrase=8*BEAT,range=[[31,48],[55,77],[60,86],[33,45],[50,74],[48,79],[55,81],[67,91]];
 const pool=Array.from({length:8},()=>[]);for(const e of events)pool[e.channel].push(e);
 const result=[],limits=[1,1,1,2,4,2,1,2],steps=[BEAT*2,BEAT*.5,BEAT,BEAT*.5,phrase,BEAT*.5,BEAT,BEAT*.5],weights=[.85,.65,.45,.77,1,.62,.52,.42];
 const tonal=(m,root,lo,hi,prefer)=>{const pcs=[0,2,4,6].map(d=>(38+scale[(root+d)%7]+12*Math.floor((root+d)/7))%12);let best=lo,cost=Infinity;for(let x=lo;x<=hi;x++){if(!pcs.includes(x%12))continue;const v=Math.abs(x-m)+.33*Math.abs(x-prefer);if(v<cost){best=x;cost=v;}}return best;};
 for(let ch=0;ch<8;ch++){const bins=new Map(),step=steps[ch];for(const e of pool[ch]){const key=Math.floor(e.time/step);let b=bins.get(key);if(!b)bins.set(key,b=[]);b.push(e);}
 let prev=[43,62,73,36,57,65,70,77][ch];
 for(const [k,b] of [...bins].sort((a,b)=>a[0]-b[0])){
 const t=k*step,part=Math.min(3,Math.floor(t/D*4)),density=[.48,.83,1,.60][part],gate=ch===4?1:weights[ch]*density*(.45+.55*Math.sin(k*.61+ch)**2);if(hash(k*37+ch*173+raySeed*13)>gate)continue;
 b.sort((a,b)=>{const f=e=>e.velocity*.42+e.energy*22+(e.kind==='current junction'?10:0)+(e.kind==='branch arrival'?8:0)+(e.kind==='particle flux'?12:0)+(e.kind==='field threshold'?25:0)+(e.kind==='counterflow interference'?20:0)+(e.kind==='geodesic resonance'?18:0)+(e.kind==='optical fan resonance'?14:0)+(e.kind.startsWith('episode ')?34:0)-Math.abs(e.time-(t+step*.25))*8;return f(b)-f(a);});
 const chosen=[];for(const raw of b){if(chosen.length>=limits[ch])break;const h=harmonies[Math.min(harmonies.length-1,Math.floor(raw.time/phrase))],lo=range[ch][0],hi=range[ch][1];
 let pitch=ch===3?(k%4===0?36:43):tonal(raw.pitch,h.root,lo,hi,prev);if(ch===4){const degree=[0,2,4,6][chosen.length];pitch=50+scale[(h.root+degree)%7]+12*Math.floor((h.root+degree)/7);while(pitch>69)pitch-=12;while(pitch<50)pitch+=12;}
 if(chosen.some(e=>e.pitch===pitch))continue;
 const velocity=clamp(Math.round(raw.velocity*[.85,.75,.62,.74,.90,.66,.64,.57][ch]+(k%4===0?6:0)),24,100);
 const duration=ch===4?Math.min(phrase*.91,D-raw.time,(Math.floor(raw.time/phrase)+1)*phrase-raw.time+.16):Math.min(raw.duration*[1.5,1.3,1.2,1,1,1.25,1.7,1][ch],D-raw.time);
 const pulse=ch===3||ch===5||ch===7,step=BEAT/4,near=Math.round(raw.time/step)*step,time=pulse?clamp(mix(raw.time,near,.68)+(k%2?step*.12:0),0,D-.025):raw.time;const event={...raw,time,pitch,velocity,duration:Math.max(.02,Math.min(duration,D-time))};chosen.push(event);result.push(event);prev=pitch;}
 }}
 composition=[0,1,2,3].map(i=>({start:i*D/4,name:movementAt((i+.5)*D/4).n,notes:result.filter(e=>Math.floor(e.time/D*4)===i).length}));return result;
}
function buildSpatialFields(area,connected,add,note,choose,norm,seed){
 ribbons=[];spatialFields=[];sectionCells=[];const colorsF=[[.30,.93,.78],[.39,.63,1],[1,.66,.32],[.76,.48,1],[.90,.86,.63]];
 for(let a=0;a<3;a++){const bins=Array.from({length:96},()=>[]);for(const c of field){const idx=clamp(Math.floor(norm(c.p[a],a)*95),0,95);bins[idx].push(c);}for(const b of bins)b.sort((a,b)=>b.n-a.n);sectionCells.push(bins);}
 for(let k=0;k<36;k++){const root=choose(connected.length?connected:area,6200+k*83),todo=[root],seen=new Set(todo),cells=[];
 for(let j=0;j<todo.length&&j<34;j++){const n=todo[j];for(const c of n.cells.slice(0,8))cells.push(c);for(const q of n.adj.slice(0,5)){if(!seen.has(q)&&todo.length<34){seen.add(q);todo.push(q);}}}
 if(cells.length>4)spatialFields.push({root,cells,color:colorsF[k%5],phase:hash(seed+k*21)*6.28,period:7+hash(seed+k*53)*11});}
 for(let k=0;k<72&&connected.length;k++){const root=choose(connected,7700+k*71),nodes=[root],seen=new Set(nodes);let prev=null,a=root;
 for(let j=0;j<29;j++){const opts=a.adj.filter(q=>q!==prev&&!seen.has(q));if(!opts.length)break;const dir=prev?norm3(sub3(a.p,prev.p)):norm3(sub3(bounds.mid,a.p));opts.sort((b,c)=>dot3(norm3(sub3(c.p,a.p)),dir)-dot3(norm3(sub3(b.p,a.p)),dir)+.12*((c.curvature||0)-(b.curvature||0)));const b=opts[Math.min(opts.length-1,hash(seed+k*11+j*37)>.88?1:0)];nodes.push(b);seen.add(b);prev=a;a=b;}
 if(nodes.length<4)continue;const length=[0];for(let j=1;j<nodes.length;j++)length.push(length[j-1]+dist(nodes[j-1].p,nodes[j].p));const total=length.at(-1);if(total<unit*.055)continue;const start=hash(seed+k*41)*D*.88,speed=unit*(.045+.035*hash(seed+k*41+3)),duration=total/speed;
 ribbons.push({nodes,length,total,start,duration,speed,color:colorsF[k%5],seed:k});
 for(let j=2;j<nodes.length;j+=5){const b=nodes[j],time=start+length[j]/speed;add({time,duration:.28+(b.curvature||0)*.5,pitch:note(time,(j+k)%7,50,true),velocity:38+26*(b.mass||.4),channel:j%3===0?6:5,a:nodes[j-1],b,kind:'ribbon arrival',flight:0,energy:.55,incidence:Math.abs(dot3(nodes[j-1].normal,b.normal))});}
 }}
function ribbonAt(r,d){d=clamp(d,0,r.total);let i=1;while(i<r.length.length-1&&r.length[i]<d)i++;const a=r.nodes[i-1],b=r.nodes[i],f=clamp((d-r.length[i-1])/Math.max(1e-8,r.length[i]-r.length[i-1])),before=r.nodes[Math.max(0,i-2)],after=r.nodes[Math.min(r.nodes.length-1,i+1)],m0=mul3(sub3(b.p,before.p),.36),m1=mul3(sub3(after.p,a.p),.36),linear=add3(a.p,mul3(sub3(b.p,a.p),f)),f2=f*f,f3=f2*f,p=a.p.map((v,j)=>(2*f3-3*f2+1)*v+(f3-2*f2+f)*m0[j]+(-2*f3+3*f2)*b.p[j]+(f3-f2)*m1[j]),delta=sub3(p,linear),len=Math.hypot(...delta),bound=unit*.005;return {p:add3(linear,mul3(delta,len>bound?bound/len:1)),n:norm3(add3(mul3(a.normal,1-f),mul3(b.normal,f))),tangent:norm3(sub3(b.p,a.p))};}
// A Lagrangian surface-particle simulation. Each packet advects through the measured
// graph, follows local tangent direction and splits at changes in curvature/density.
function simulateParticleTransport(connected,add,note,seed,norm){
 particleFlows=[];if(!connected.length)return;
 const palette=[[.16,.84,.91],[.94,.47,.24],[.62,.78,.98],[.54,1,.59],[.82,.50,1]];
 for(let k=0;k<156;k++){let n=connected[Math.floor(hash(seed+k*37)*connected.length)],prev=null;const start=.1+k*D/158,phase=hash(k*83+seed),path=[{p:n.p,n:n.normal,t:start}],visited=new Set([n]);let time=start,energy=.8;
 for(let j=0;j<32;j++){const opts=n.adj.filter(q=>q!==prev&&!visited.has(q));if(!opts.length||time>D-.25)break;
 const tangent=prev?norm3(sub3(n.p,prev.p)):norm3(cross3(n.normal,[.29,.72,.51]));
 const cost=q=>.60*dot3(tangent,norm3(sub3(q.p,n.p)))+.24*(q.curvature||0)+.15*hash(seed+k*73+j*13+Math.floor(q.p[axis]/unit*1131));
 opts.sort((a,b)=>cost(b)-cost(a));const q=opts[Math.min(opts.length-1,hash(seed+k*19+j*31)>.90?1:0)];
 const speed=unit*(.07+.10*(1-(q.curvature||0))+.04*phase),dt=clamp(dist(n.p,q.p)/speed,.09,.42);
 time+=dt;visited.add(q);path.push({p:q.p,n:q.normal,t:time});const turn=1-Math.abs(dot3(n.normal,q.normal)),densityChange=Math.abs(Math.log1p(q.n)-Math.log1p(n.n));
 if(j%5===0||turn>.19&&j%2===0||densityChange>1.2&&j%3===0){const ch=turn>.19?7:j%3===0?6:5;add({time,duration:.24+.5*(q.mass||.4),pitch:note(time,Math.round(norm(q.p[1],1)*5+turn*4+j%4),50,true),velocity:35+33*clamp(densityChange/2+.25)+20*turn,channel:ch,a:n,b:q,kind:'particle flux',flight:dt,energy,incidence:1-turn});}
 prev=n;n=q;energy*=.985;}
 if(path.length>3)particleFlows.push({start,end:time,path,phase,color:palette[k%5],seed:k});
 }
}
// Coupled excitable fields on the measured surface graph. Energy and recovery
// propagate along neighbouring Gaussian-derived regions, with flux-driven stimulation.
// The saved channels are the same signals used for graphics, MIDI and granular synthesis.
function simulateSignalField(connected,add,note,seed,norm){
 signalField=null;if(!connected.length)return;
 const nodes=connected.slice(0,4800),lookup=new Map(nodes.map((n,i)=>[n,i])),N=nodes.length,H=10,frames=Math.ceil(D*H)+1;
 const adj=nodes.map(n=>n.adj.map(q=>lookup.get(q)).filter(i=>i!==undefined)),u=new Float32Array(N),v=new Float32Array(N),next=new Float32Array(N),rec=new Float32Array(N),values=new Float32Array(N*frames),recovery=new Float32Array(N*frames),last=new Float32Array(N).fill(-99),metrics=[];
 const stimuli=Array.from({length:frames},()=>[]);for(const path of particleFlows){for(let j=0;j<path.path.length;j+=5){const q=path.path[j],i=Math.round(q.t*H);if(i<0||i>=frames)continue;let best=-1,bd=unit*.065;for(let k=0;k<N;k++){const d=dist(q.p,nodes[k].p);if(d<bd){bd=d;best=k;}}if(best>=0)stimuli[i].push(best);}}
 for(let k=0;k<frames;k++){const time=k/H;for(const j of stimuli[k])u[j]=Math.min(1,u[j]+.72);
 if(k%8===0){const j=Math.floor(hash(seed+k*31)*N);u[j]=Math.max(u[j],.85);}
 const sums=Array.from({length:8},()=>[0,0,0,0]);for(let i=0;i<N;i++){const n=nodes[i],neighbors=adj[i];let avg=0;for(const j of neighbors)avg+=u[j];avg=neighbors.length?avg/neighbors.length:u[i];
 const x=u[i],y=v[i],coupling=.25+.12*(n.mass||.4),drive=(avg-x)*coupling,excite=x*(1-x)*(x-.13)*.78;
 next[i]=clamp(x+drive+excite-y*.085-.018*x);rec[i]=clamp(y+.043*(x-y)-.006*y);
 values[k*N+i]=x;recovery[k*N+i]=y;
 const sector=Math.min(7,Math.floor(norm(n.p[axis],axis)*8)),a=sums[sector];a[0]+=x;a[1]+=Math.abs(avg-x);a[2]+=y;a[3]++;
 if(x>.30&&next[i]>.52&&x<.52&&time-last[i]>3.2&&hash(seed+i*97+k*7)>.80){last[i]=time;const ch=next[i]>.75?5:6,degree=Math.round(norm(n.p[1],1)*5+(n.curvature||0)*5);add({time:time+.1,duration:.36+y*.65,pitch:note(time,degree,50,true),velocity:39+42*next[i],channel:ch,a:n,b:n,kind:'field threshold',flight:0,energy:.65,incidence:1-(n.curvature||0)});}
 }u.set(next);v.set(rec);metrics.push(sums.map(a=>({energy:a[0]/Math.max(1,a[3]),flux:a[1]/Math.max(1,a[3]),recovery:a[2]/Math.max(1,a[3])}))); }
 signalField={nodes,adj,N,H,frames,values,recovery,metrics};
}
function fieldMetric(ch,t){if(!signalField)return {energy:0,flux:0,recovery:0};const f=clamp(t*signalField.H,0,signalField.frames-1),i=Math.floor(f),j=Math.min(signalField.frames-1,i+1),a=signalField.metrics[i][ch],b=signalField.metrics[j][ch];return {energy:mix(a.energy,b.energy,f-i),flux:mix(a.flux,b.flux,f-i),recovery:mix(a.recovery,b.recovery,f-i)};}
// Interacting multiscale geometry signals: optical fans, travelling phase fronts,
 // and counter-propagating packets share the actual surface graph.
function buildInterference(connected,add,note,seed,norm){
 braids=[];opticalFans=[];resonantMaps=[];if(!connected.length)return;
 const f=signalField,pal=[[.24,.87,1],[.98,.54,.19],[.70,.42,1],[.45,.95,.66],[1,.79,.49]];
 const index=f?new Map(f.nodes.map((n,i)=>[n,i])):new Map();
 const energy=(n,t)=>{const i=index.get(n);return i===undefined?0:f.values[clamp(Math.round(t*f.H),0,f.frames-1)*f.N+i];};
 for(let k=0;k<84;k++){
 const start=k*D/84+.15,root=connected[Math.floor(hash(seed+18000+k*137)*connected.length)],nodes=[root],used=new Set(nodes);let n=root,prev=null;
 for(let j=0;j<48;j++){const opts=n.adj.filter(q=>q!==prev&&!used.has(q));if(!opts.length)break;const dir=prev?norm3(sub3(n.p,prev.p)):norm3(cross3(n.normal,[.63,.21,.47]));
 const rank=q=>.48*dot3(dir,norm3(sub3(q.p,n.p)))+.30*energy(q,start+j*.18)+.12*(q.curvature||0)+.16*hash(seed+k*97+j*71+Math.floor(q.p[0]/unit*1371));
 opts.sort((a,b)=>rank(b)-rank(a));const q=opts[0];nodes.push(q);used.add(q);prev=n;n=q;}
 if(nodes.length<5)continue;const length=[0];for(let j=1;j<nodes.length;j++)length.push(length[j-1]+dist(nodes[j-1].p,nodes[j].p));const total=length.at(-1),speed=unit*(.075+.04*hash(k*41+seed)),duration=total/speed;
 const b={nodes,length,total,start,duration,speed,color:pal[k%5],seed:k};braids.push(b);
 for(let j=4;j<nodes.length-3;j+=7){const q=nodes[j],time=start+length[j]/speed,opposite=start+(total-length[j])/speed;if(Math.abs(time-opposite)<duration*.30||energy(q,time)>.22){const ch=j%2?2:5;add({time,duration:.30+.55*energy(q,time),pitch:note(time,Math.round(norm(q.p[1],1)*4+j%5),50,true),velocity:43+35*energy(q,time)+18*(q.curvature||0),channel:ch,a:nodes[j-1],b:q,kind:'counterflow interference',flight:0,energy:.8,incidence:Math.abs(dot3(q.normal,nodes[j-1].normal))});}}
 }
 // Optical fans are time-sequenced real ray intersections, not free-floating laser geometry.
 for(let k=0;k<40;k++){const start=.8+k*(D-4)/40,em=emitters[k%emitters.length],target=field[Math.floor(hash(seed+k*197+32000)*field.length)],base=norm3(sub3(target.p,em.p)),side=norm3(cross3(base,Math.abs(base[1])>.85?[1,0,0]:[0,1,0])),rays=[];
 for(let j=0;j<9;j++){let p=em.p,d=norm3(add3(base,mul3(side,(j-4)*.052))),prev=-1,at=start+j*.052,chain=[{p,t:at}],e=.9;
 for(let b=0;b<3;b++){const hit=rayHit(p,d,prev);if(!hit)break;at+=clamp(hit.distance/unit*.95,.05,.63);if(at>D-.2)break;chain.push({p:hit.p,t:at,n:hit.normal});if((j===2||j===6)&&b===1){add({time:at,duration:.24+hit.incidence*.38,pitch:note(at,Math.round(norm(hit.p[1],1)*5+j%3),55,true),velocity:43+36*hit.incidence,channel:2,a:{p},b:{...hit.node,p:hit.p},kind:'optical fan resonance',flight:0,energy:e,incidence:hit.incidence});}
 d=norm3(sub3(d,mul3(hit.normal,2*dot3(d,hit.normal))));p=add3(hit.p,mul3(d,unit*.003));prev=hit.node.id;e*=.7;}
 if(chain.length>1)rays.push(chain);}
 if(rays.length)opticalFans.push({start,rays,color:pal[(k+1)%5]});}
 // Distance fields grown along the measured graph provide radial interference rings.
 for(let k=0;k<22;k++){const root=connected[Math.floor(hash(seed+k*317+19000)*connected.length)],queue=[{n:root,d:0}],seen=new Map([[root,0]]),edges=[];
 for(let j=0;j<queue.length&&j<160;j++){const a=queue[j];for(const q of a.n.adj){if(seen.has(q)||queue.length>=160)continue;const d=a.d+dist(a.n.p,q.p);seen.set(q,d);queue.push({n:q,d});edges.push({a:a.n,b:q,d0:a.d,d1:d});}}
 const start=k*D/22+.3,max=Math.max(unit*.01,...queue.map(q=>q.d));resonantMaps.push({start,edges,max,color:pal[(k+2)%5]});
 for(let j=12;j<queue.length;j+=27){const q=queue[j],time=start+q.d/max*3.5;add({time,duration:.7+energy(q.n,time)*.7,pitch:note(time,Math.round(norm(q.n.p[1],1)*5),50,true),velocity:43+30*energy(q.n,time),channel:6,a:root,b:q.n,kind:'geodesic resonance',flight:0,energy:.65,incidence:1-(q.n.curvature||0)});}
 }
}
function buildEpisodes(area,connected,add,note,seed,norm){
 episodes=[];const pool=connected.length?connected:area,lookup=new Map(),size=unit*.055,samples=pointSamples.length?pointSamples:collisionField;
 for(const c of samples){const key=c.p.map(v=>Math.floor(v/size)).join(',');let a=lookup.get(key);if(!a)lookup.set(key,a=[]);a.push(c);}
 const types=['sweep','bloom','cascade','tide','interference','pulse'],pal=[[.35,.84,1],[1,.72,.36],[.65,.91,.85],[.81,.73,1],[.98,.96,.84],[.32,.95,.71]];
 for(let k=0;k<110;k++){const root=pool[Math.floor(hash(seed+43000+k*73)*pool.length)],type=types[k%6],p=root.p,ix=p.map(v=>Math.floor(v/size)),radius=unit*(.04+.11*hash(seed+k*151)),members=[];
 for(let x=-3;x<=3;x++)for(let y=-3;y<=3;y++)for(let z=-3;z<=3;z++)for(const c of lookup.get([ix[0]+x,ix[1]+y,ix[2]+z].join(','))||[]){const d=dist(c.p,p);if(d<radius)members.push({c,d});}
 if(members.length<8)continue;const normal=root.normal,tangent=norm3(cross3(normal,Math.abs(normal[1])>.8?[1,0,0]:[0,1,0])),binormal=norm3(cross3(normal,tangent));
 const dur=[1.2,5.5,2.4,10,.7,4][k%6]*(.65+.85*hash(seed+k*97+12)),start=clamp(k*D/110+(hash(seed+k*19)-.5)*3,0,D-.5);
 members.sort((a,b)=>a.d-b.d);const stride=Math.max(1,Math.ceil(members.length/1700)),cells=members.filter((_,i)=>i%stride===0).map(({c,d},i)=>({p:c.p,n:c.normal||normal,d:d/radius,u:dot3(sub3(c.p,p),tangent)/radius,v:dot3(sub3(c.p,p),binormal)/radius,weight:c.weight||.6,seed:hash(i*17+k*71)}));
 episodes.push({root,type,start,dur,radius,cells,tangent,binormal,color:pal[k%6],seed:k});
 const count=Math.min(12,Math.max(3,Math.floor(dur*2)));for(let j=0;j<count;j++){const q=cells[Math.min(cells.length-1,Math.floor((j+.5)/count*cells.length))],t=start+dur*q.d*.82,ch=[6,4,3,0,2,7][k%6];add({time:t,duration:[.32,2.4,.11,1.8,.6,.075][k%6]*(.7+q.weight),pitch:note(t,Math.round(norm(q.p[1],1)*7+q.d*4),ch===0?38:55,true),velocity:42+38*q.weight,channel:ch,a:root,b:{...root,p:q.p,normal:q.n},kind:'episode '+type,flight:0,energy:.65+q.weight*.25,incidence:Math.abs(dot3(normal,q.n))});}
 }}
// Arrival-time fields over the measured surface graph. Each front traverses only
// graph edges, with curvature, local orientation and density controlling velocity.
// The front arrivals are the source of both spatial traces and musical events.
const actNames=['Excitation','Lamination','Acceleration','Fracture','Resonance','Afterimage'];
function actAt(t){return Math.min(5,Math.floor(clamp(t/D)*6));}
function buildResonantFronts(area,connected,add,note,seed,norm){
 resonantFronts=[];frontModes=['creep','filament','sheet','avalanche','counterwave','afterglow'];if(!connected.length)return;
 const nodes=connected.slice(0,9500),index=new Map(nodes.map((n,i)=>[n,i])),N=nodes.length,adj=nodes.map(n=>n.adj.map(q=>index.get(q)).filter(j=>j!==undefined));
 const pal=[[.27,.76,1],[.43,.95,.82],[1,.79,.42],[1,.33,.25],[.77,.63,1],[.85,.96,1]],maxVisits=[220,310,650,430,510,350],speed=[.035,.12,.20,.52,.085,.052],count=[22,29,38,45,34,24];
 let serial=0,totalArrivals=0;
 for(let act=0;act<6;act++)for(let k=0;k<count[act];k++){
 const id=serial++,start=(act+(k+.35)/count[act])*D/6+(hash(seed+id*71)-.5)*.65,root=Math.floor(hash(seed+id*511+331)*N),mode=frontModes[act],duration=[12,6,4.2,1.6,7.5,10][act]*(.7+.6*hash(id*19+seed));
 if(start>D-.2)continue;
 const times=new Float32Array(N).fill(Infinity),parents=new Int32Array(N).fill(-1),heap=[],arrivals=[];
 const push=(i,t)=>{let k=heap.length;heap.push([i,t]);while(k){const j=(k-1)>>1;if(heap[j][1]<=t)break;heap[k]=heap[j];k=j;}heap[k]=[i,t];};
 const pop=()=>{const a=heap[0],b=heap.pop();if(heap.length){let k=0;while(k*2+1<heap.length){let j=k*2+1;if(j+1<heap.length&&heap[j+1][1]<heap[j][1])j++;if(heap[j][1]>=b[1])break;heap[k]=heap[j];k=j;}heap[k]=b;}return a;};
 times[root]=0;push(root,0);const done=new Uint8Array(N);
 while(heap.length&&arrivals.length<maxVisits[act]){const [i,t]=pop();if(done[i]||t>duration||start+t>D-.05)continue;done[i]=1;const n=nodes[i],parent=parents[i]<0?null:nodes[parents[i]],slope=parent?1-Math.abs(dot3(n.normal,parent.normal)):0;
 arrivals.push({node:n,parent,t,energy:clamp(Math.exp(-t/duration*.65)*(.45+.55*(n.mass||.4)),.15,1),slope});
 for(const j of adj[i]){if(done[j])continue;const q=nodes[j],delta=dist(n.p,q.p),bend=1-Math.abs(dot3(n.normal,q.normal)),density=Math.abs(Math.log1p(n.n)-Math.log1p(q.n)),velocity=unit*speed[act]*(.55+.9*(q.mass||.4))*(1+.25*hash(seed+id*13+j*71));const next=t+clamp(delta/velocity*(1+bend*1.3+density*.10),.018,2);if(next<times[j]){times[j]=next;parents[j]=i;push(j,next);}}
 }
 if(arrivals.length<3)continue;const end=arrivals.at(-1).t,front={id,start,end,mode,act,arrivals,color:pal[act],duration,seed:hash(id+seed)};resonantFronts.push(front);totalArrivals+=arrivals.length;
 const stride=Math.max(2,Math.floor(arrivals.length/20));for(let k=0;k<arrivals.length;k+=stride){const a=arrivals[k],n=a.node,time=start+a.t,ch=act===0?(k%3===0?4:6):act===1?(k%4===0?0:5):act===2?(k%3===0?3:1):act===3?(k%3===0?7:3):act===4?(k%3===0?4:2):(k%3===0?4:6);
 add({time,duration:[1.4,.22,.4,.11,3.2,.24,1.0,.08][ch]*(.75+.5*a.energy),pitch:note(time,Math.round(norm(n.p[1],1)*8+(n.curvature||0)*4+a.slope*3),ch===0?38:55,true),velocity:38+54*a.energy+15*a.slope,channel:ch,a:a.parent||n,b:n,kind:'front '+mode,flight:0,energy:a.energy,incidence:1-a.slope,frontId:id});}
 }
 frontStats={fronts:resonantFronts.length,arrivals:totalArrivals,modes:[...new Set(resonantFronts.map(f=>f.mode))]};
}
function orchestrateFronts(events){
 const source=events.filter(e=>e.kind.startsWith('front ')||e.kind==='laser'||e.kind==='reflection'||e.kind==='optical fan resonance'||e.kind==='harmonic field'||e.kind==='field threshold');
 const phrase=8*BEAT,output=[],pool=Array.from({length:8},()=>[]);for(const e of source)pool[e.channel].push(e);
 const range=[[31,48],[55,81],[60,86],[33,45],[48,76],[48,79],[55,84],[60,91]],levels=[[.30,.15,.05,.03,.95,.12,.78,.02],[.80,.30,.10,.16,.85,.95,.45,.10],[.85,.78,.45,.90,.55,.84,.25,.55],[.55,.72,.80,.98,.20,.45,.30,.96],[.80,.30,.92,.30,.98,.58,.74,.15],[.20,.05,.25,.02,.75,.12,.85,.05]];
 const steps=[1,.25,.375,.25,phrase,.25,.5,.125],lastPitch=[38,62,69,36,57,60,67,74],melody=[0,2,4,1,2,6,4,2,0,4,3,1,5,2,4,1];
 for(let ch=0;ch<8;ch++){const bins=new Map(),step=steps[ch];for(const e of pool[ch]){const k=Math.floor(e.time/step);let b=bins.get(k);if(!b)bins.set(k,b=[]);b.push(e);}
 for(const [k,b] of [...bins].sort((a,b)=>a[0]-b[0])){const t=k*step,act=actAt(t),level=levels[act][ch],pulse=k%8,pattern=ch===3?[1,.1,.6,.2,1,.25,.65,.3][pulse]:ch===7?[.18,.9,.2,.75,.1,.8,.4,.9][pulse]:1;
 if(ch!==4&&hash(raySeed*89+k*31+ch*79)>level*pattern)continue;
 b.sort((a,b)=>(b.energy*40+b.velocity+(b.kind.startsWith('front ')?22:0))-(a.energy*40+a.velocity+(a.kind.startsWith('front ')?22:0)));
 const h=harmonies[Math.min(harmonies.length-1,Math.floor(t/phrase))],root=h.root,pc=d=>(38+scale[(root+d)%7]+12*Math.floor((root+d)/7))%12,limit=ch===4?4:(ch===7&&act===3?2:1),used=new Set();
 for(let j=0;j<Math.min(limit,b.length);j++){const e=b[j],degree=ch===4?[0,2,4,6][j]:ch===0?(pulse<4?0:4):melody[((k+Math.floor(e.b.p[axis]/unit*17)+ch*3)%16+16)%16],target=pc(degree),preferred=ch===4?range[ch][0]+j*7:clamp(e.pitch*.45+lastPitch[ch]*.55,range[ch][0],range[ch][1]);let pitch=range[ch][0],cost=Infinity;
 if(ch===3)pitch=pulse===0||pulse===4?36:pulse%2===0?42:39;
 else for(let x=range[ch][0];x<=range[ch][1];x++){if(x%12!==target||used.has(x))continue;const z=Math.abs(x-preferred)+.2*Math.abs(x-lastPitch[ch]);if(z<cost){cost=z;pitch=x;}}
 if(used.has(pitch))continue;used.add(pitch);lastPitch[ch]=pitch;
 const grid=ch===7?.125:ch===1||ch===3||ch===5?.25:.5,time=ch===4?e.time:clamp(mix(e.time,Math.round(e.time/grid)*grid,act===3?.90:.64)+(k%2?grid*.09:0),0,D-.025);
 const dur=ch===4?Math.min(phrase*.93,(Math.floor(time/phrase)+1)*phrase-time+.15):e.duration*[1.1,.8,.9,.72,1,1.1,1.2,.75][ch];
 output.push({...e,time,pitch,duration:Math.max(.02,Math.min(D-time,dur)),velocity:clamp(Math.round(e.velocity*(.70+.27*level)+(pulse===0?8:0)),20,115)});
 }}
 }
 composition=actNames.map((name,i)=>({start:i*D/6,name,notes:output.filter(e=>actAt(e.time)===i).length}));return output.length?output:curateScore(events);
}
// CHOP-like channel processing: measure -> resample -> low-pass -> envelope -> MIDI CC.
function buildAutomation(){
 automation=Array.from({length:8},()=>[]);const dt=.125;
 for(let ch=0;ch<8;ch++){const events=score.filter(e=>e.channel===ch);let density=0,edge=0,pan=0;
 for(let time=0;time<=D;time+=dt){let w=0,d=0,k=0,p=0;for(const e of events){const age=time-e.time;if(age<0||age>e.duration+1.3)continue;const a=(e.velocity/115)*Math.exp(-Math.max(0,age-e.duration)*2.5);w+=a;d+=a*clamp(Math.log1p(e.b.n||1)/8);k+=a*(1-clamp(e.incidence??.5));p+=a*e.pan;}
 const m=fieldMetric(ch,time),strength=clamp(1-Math.exp(-w*.65)+m.energy*.65);density=mix(density,w?d/w:0,.17);edge=mix(edge,w?k/w:0,.25);pan=mix(pan,w?p/w:0,.19);
 automation[ch].push({time,expression:clamp(.35+.65*strength),modulation:clamp(.08+.48*edge+3.5*m.flux+.30*m.recovery),brightness:clamp(.20+.48*density+.60*m.energy),pan:clamp(.5+pan*.5)});}
 }
}
function signalAt(ch,t){const a=automation[ch];if(!a?.length)return {expression:.7,modulation:.2,brightness:.5,pan:.5};const i=clamp(Math.floor(t/.125),0,a.length-1),j=Math.min(i+1,a.length-1),f=clamp(t/.125-i),p=a[i],q=a[j];return {expression:mix(p.expression,q.expression,f),modulation:mix(p.modulation,q.modulation,f),brightness:mix(p.brightness,q.brightness,f),pan:mix(p.pan,q.pan,f)};}
function vlq(n){n=Math.max(0,Math.round(n));const out=[n&127];while(n>>=7)out.unshift((n&127)|128);return out;}
function midiBytes(){
 const bytes=[],u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255],ascii=s=>Array.from(s,c=>c.charCodeAt(0)),chunk=(tag,data)=>bytes.push(...ascii(tag),...u32(data.length),...data);
 chunk('MThd',[0,1,0,9,PPQ>>8,PPQ&255]);const tempo=Math.round(60000000/BPM);
 chunk('MTrk',[0,255,81,3,(tempo>>16)&255,(tempo>>8)&255,tempo&255,0,255,88,4,4,2,24,8,...vlq(D/BEAT*PPQ),255,47,0]);
 const names=voiceNames,program=[38,89,10,115,91,11,88,98];
 for(let ch=0;ch<8;ch++){const data=[0,255,3,names[ch].length,...ascii(names[ch]),0,192|ch,program[ch]],ev=[];
 for(const n of score.filter(n=>n.channel===ch)){ev.push([Math.round(n.time/BEAT*PPQ),1,n.pitch,n.velocity],[Math.round((n.time+n.duration)/BEAT*PPQ),0,n.pitch,0]);}
 let previous={};for(const a of automation[ch]||[]){for(const [cc,value] of [[1,a.modulation],[74,a.brightness],[11,a.expression],[10,a.pan]]){const v=Math.round(value*127);if(previous[cc]!==undefined&&Math.abs(previous[cc]-v)<3)continue;previous[cc]=v;ev.push([Math.round(a.time/BEAT*PPQ),2,cc,v]);}}
 ev.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let last=0;for(const e of ev){data.push(...vlq(e[0]-last),(e[1]===2?176:e[1]===1?144:128)|ch,e[2],e[3]);last=e[0];}data.push(...vlq(Math.max(0,D/BEAT*PPQ-last)),255,47,0);chunk('MTrk',data);}
 return new Uint8Array(bytes);
}
function download(data,type,name){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),15000);}
function paintScore(){const c=$('roll'),ctx=c.getContext('2d');ctx.fillStyle='#090b0e';ctx.fillRect(0,0,c.width,c.height);
 for(let k=0;k<=24;k++){ctx.fillStyle='#25282c';ctx.fillRect(k*c.width/24,0,1,c.height);}
 for(const n of score){ctx.fillStyle='rgb('+colors[n.channel].map(x=>Math.round(x*255)).join(',')+')';ctx.fillRect(n.time/D*c.width,c.height-4-clamp((n.pitch-28)/70)*(c.height-8),Math.max(2,n.duration/D*c.width),3);}
 ctx.fillStyle='#fff';ctx.fillRect(t/D*c.width,0,1,c.height);const a=$('signals'),ac=a.getContext('2d');ac.fillStyle='#090b0e';ac.fillRect(0,0,a.width,a.height);for(let ch=0;ch<8;ch++){const v=automation[ch]||[];ac.strokeStyle='rgb('+colors[ch].map(x=>Math.round(x*255)).join(',')+')';ac.beginPath();for(let i=0;i<v.length;i++){const x=v[i].time/D*a.width,y=(ch+.95-v[i].expression*.8)/8*a.height;if(i===0)ac.moveTo(x,y);else ac.lineTo(x,y);}ac.stroke();}ac.fillStyle='#fff';ac.fillRect(t/D*a.width,0,1,a.height);}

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
 return {vertex,packed,standard,format,decode,readVertex:(dv,o,key,fallback=0)=>read(dv,o,vertex,key,fallback)};
}
async function layout(file){if(parsedFile!==file){parsedLayout=await parsePly(file);parsedFile=file;}return parsedLayout;}
async function scan(file,l,limit,fn,label){const {vertex,decode}=l,count=vertex.count,stride=vertex.stride,step=Math.max(1,Math.ceil(count/limit)),block=40000;for(let start=0;start<count;start+=block){const n=Math.min(block,count-start),dv=new DataView(await file.slice(vertex.offset+start*stride,vertex.offset+(start+n)*stride).arrayBuffer());for(let k=(step-start%step)%step;k<n;k+=step)fn(decode(dv,k*stride,start+k),dv,k*stride,start+k);if(start%200000===0||start+n===count){status(label+' '+Math.round((start+n)/count*100)+'%');await nextFrame();}}}
async function measure(file){
 const l=await layout(file),count=l.vertex.count;status('Detected '+(l.packed?'compressed Gaussian':l.standard?'standard Gaussian':'XYZ point-cloud')+' PLY / '+count.toLocaleString()+' vertices');
 const samples=[[],[],[]],records=[];
 await scan(file,l,320000,r=>{if(r.p.every(Number.isFinite)&&Number.isFinite(r.alpha)&&r.alpha>.05){records.push(r);for(let j=0;j<3;j++)samples[j].push(r.p[j]);}},'1/3 — Reading spatial samples:');
 if(records.length<100)throw Error('Only '+records.length+' valid points found');
 for(const a of samples)a.sort((a,b)=>a-b);const q=(a,f)=>a[Math.floor((a.length-1)*f)],lo=samples.map(a=>q(a,.025)),hi=samples.map(a=>q(a,.975)),mid=lo.map((v,j)=>(v+hi[j])/2);
 axis=hi[0]-lo[0]>hi[2]-lo[2]?0:2;unit=Math.max(hi[0]-lo[0],hi[2]-lo[2],hi[1]-lo[1],1e-5);bounds={lo,hi,mid};grid.min=lo.map(v=>v-unit*.06);grid.max=hi.map(v=>v+unit*.06);grid.step=grid.max.map((v,i)=>(v-grid.min[i])/([grid.nx,grid.ny,grid.nz][i]-1));
 pointSamples=[];const map=new Map(),voxel=unit*.010;
 for(let k=0;k<records.length;k++){const {p,sc,quat,alpha,rgb}=records[k];if(alpha<.12||p.some((v,j)=>v<grid.min[j]||v>grid.max[j]))continue;const size=sc?Math.exp(Math.max(...sc)):voxel*.35;if(!Number.isFinite(size)||size>unit*.15||size<unit*.0000001)continue;const minor=sc?sc.indexOf(Math.min(...sc)):1,ql=Math.hypot(...quat)||1,normal=rotateAxis(quat[1]/ql,quat[2]/ql,quat[3]/ql,quat[0]/ql,minor);if(normal[1]<0)normal.forEach((_,j)=>normal[j]*=-1);if(k%2===0)pointSamples.push({p:p.slice(),normal:normal.slice(),weight:alpha});const ijk=p.map(v=>Math.floor(v/voxel)),key=ijk.join(',');let c=map.get(key);if(!c){c={ijk,p:[0,0,0],n:0,alpha:0,normal:[0,0,0],luma:0,extent:0};map.set(key,c);}c.n++;c.alpha+=alpha;for(let j=0;j<3;j++){c.p[j]+=p[j];c.normal[j]+=normal[j];}c.extent+=size;c.luma+=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;if(k%20000===0){status('2/3 — Measuring surfaces: '+Math.round(k/records.length*100)+'%');await nextFrame();}}
 field=[...map.values()].filter(c=>c.n>=1).map((c,i)=>({...c,p:c.p.map(v=>v/c.n),weight:clamp(Math.log1p(c.n)/3.3,.25,1),seed:hash(i*7+3),normal:c.normal.map(v=>v/(Math.hypot(...c.normal)||1)),luma:c.luma/c.n,extent:c.extent/c.n}));
 collisionField=field;const bins=Array.from({length:40},()=>[]);for(const c of field)bins[clamp(Math.floor((c.p[axis]-lo[axis])/Math.max(hi[axis]-lo[axis],unit*.001)*40),0,39)].push(c);field=bins.flatMap(g=>g.sort((a,b)=>b.n-a.n).slice(0,600));if(field.length<30)throw Error('Only '+field.length+' valid spatial cells');status('3/3 — Building surface networks and eight-channel score…');await nextFrame();deriveNetwork();Object.assign(window.spatialResidueState,{sourceCount:count,cells:field.length,edges:links.length,bounds,unit,format:l.packed?'compressed':l.standard?'standard':'points'});
}
// PlayCanvas proxy-mesh lighting pass, adapted from the documented GSplatRelighting
// technique. A separate camera renders standard light/shadow results to an HDR texture.
function proxySurface(){
 const cells=collisionField.filter(c=>c.normal.every(Number.isFinite)&&Math.hypot(...c.normal)>.5),cell=unit*.010,lookup=new Map();
 for(let i=0;i<cells.length;i++){const key=cells[i].p.map(v=>Math.floor(v/cell)).join(',');let a=lookup.get(key);if(!a)lookup.set(key,a=[]);a.push(i);}
 const positions=cells.flatMap(c=>c.p),normals=cells.flatMap(c=>c.normal),indices=[],seen=new Set(),used=new Set(),edges=new Map();
 for(let i=0;i<cells.length;i++){const a=cells[i],key=a.p.map(v=>Math.floor(v/cell)),n=norm3(a.normal),u=norm3(cross3(n,Math.abs(n[1])>.8?[1,0,0]:[0,1,0])),v=norm3(cross3(n,u)),near=[];
 for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++)for(let z=-2;z<=2;z++)for(const j of lookup.get([key[0]+x,key[1]+y,key[2]+z].join(','))||[]){if(i===j)continue;const b=cells[j],d=sub3(b.p,a.p),len=Math.hypot(...d);if(len<cell*.18||len>cell*2.8||Math.abs(dot3(d,n))>cell*.55||Math.abs(dot3(n,b.normal))<.80)continue;near.push({j,len,angle:Math.atan2(dot3(d,v),dot3(d,u))});}
 near.sort((a,b)=>a.len-b.len);const maxEdge=clamp((near[0]?.len||cell)*1.65,cell*1.55,cell*2.8),ring=near.filter(q=>q.len<=maxEdge).slice(0,8).sort((a,b)=>a.angle-b.angle);
 for(let k=0;k<ring.length;k++){const b=ring[k],c=ring[(k+1)%ring.length];if(!b||!c||b.j===c.j)continue;let angle=c.angle-b.angle;if(angle<0)angle+=Math.PI*2;if(angle>2.1||angle<.25)continue;const bp=cells[b.j],cp=cells[c.j];if(dist(bp.p,cp.p)>maxEdge*1.10||Math.abs(dot3(bp.normal,cp.normal))<.76)continue;
 const f=cross3(sub3(bp.p,a.p),sub3(cp.p,a.p)),area=Math.hypot(...f);if(area<cell*cell*.10||Math.abs(dot3(norm3(f),n))<.78)continue;const key=[i,b.j,c.j].sort((a,b)=>a-b).join(',');if(seen.has(key))continue;const es=[[i,b.j],[b.j,c.j],[c.j,i]].map(e=>e.sort((a,b)=>a-b).join(','));if(es.some(e=>(edges.get(e)||0)>=2))continue;for(const e of es)edges.set(e,(edges.get(e)||0)+1);seen.add(key);used.add(i);used.add(b.j);used.add(c.j);indices.push(i,...(dot3(f,n)>0?[b.j,c.j]:[c.j,b.j]));}
 }return {positions,normals,indices,coverage:used.size/Math.max(1,cells.length)};
}
function makeProxyMesh(){const p=proxySurface();if(!p.indices.length)throw Error('No connected proxy triangles');const mesh=new pc.Mesh(device);mesh.setPositions(p.positions);mesh.setNormals(p.normals);mesh.setIndices(p.indices);mesh.update(pc.PRIMITIVE_TRIANGLES);proxyTriangles=p.indices.length/3;proxyCoverage=p.coverage;return mesh;}
function installLight(){
 mat=app.scene.gsplat.material;if(!mat?.getShaderChunks)throw Error('Unified Gaussian material unavailable');
 relightLayer=new pc.Layer({name:'Aftercurrent OFFSCREEN ONLY'});app.scene.layers.push(relightLayer);cam.camera.layers=[pc.LAYERID_WORLD];
 let mesh;try{mesh=makeProxyMesh();}catch(e){window.spatialResidueState.proxyError=e.message;mesh=new pc.Mesh(device);mesh.setPositions([0,0,0,0,0,0,0,0,0]);mesh.setNormals([0,1,0,0,1,0,0,1,0]);mesh.update(pc.PRIMITIVE_TRIANGLES);proxyTriangles=0;}proxyMaterial=new pc.StandardMaterial();proxyMaterial.diffuse=C(.5,.5,.5);proxyMaterial.emissive=C(0,0,0);proxyMaterial.cull=pc.CULLFACE_NONE;proxyMaterial.twoSidedLighting=true;proxyMaterial.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('outputPS','gl_FragColor.a = 1.0;');proxyMaterial.update();
 proxy=new pc.Entity('Gaussian-derived tangent proxy');proxy.addComponent('render',{meshInstances:[new pc.MeshInstance(mesh,proxyMaterial,proxy)],layers:[relightLayer.id],castShadows:true,receiveShadows:true});app.root.addChild(proxy);proxy.render.layers=[relightLayer.id];app.scene.layers.getLayerById(pc.LAYERID_WORLD)?.removeMeshInstances(proxy.render.meshInstances);
 const format=device.getRenderableHdrFormat?.([pc.PIXELFORMAT_RGBA16F],true)??pc.PIXELFORMAT_RGBA8;
 lightTex=new pc.Texture(device,{name:'Proxy illumination RGB and coverage',width:720,height:405,format,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
 relightTarget=new pc.RenderTarget({name:'Aftercurrent light buffer',colorBuffer:lightTex,depth:true});
 relightCam=new pc.Entity('Proxy lighting camera');relightCam.addComponent('camera',{layers:[relightLayer.id],priority:-1,clearColor:C(0,0,0,0),fov:cam.camera.fov,nearClip:cam.camera.nearClip,farClip:cam.camera.farClip,toneMapping:pc.TONEMAP_NONE,gammaCorrection:pc.GAMMA_NONE,renderTarget:relightTarget});cam.addChild(relightCam);relightCam.camera.renderTarget=relightTarget;relightCam.camera.layers=[relightLayer.id];cam.camera.layers=[pc.LAYERID_WORLD];
 volumeTex=new pc.Texture(device,{name:'Gaussian-space irradiance',width:grid.w,height:grid.h,format:pc.PIXELFORMAT_RGBA8,mipmaps:false,minFilter:pc.FILTER_LINEAR,magFilter:pc.FILTER_LINEAR,addressU:pc.ADDRESS_CLAMP_TO_EDGE,addressV:pc.ADDRESS_CLAMP_TO_EDGE});
 mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyVS',`uniform highp sampler2D uPointField;uniform vec3 uFieldMin,uFieldSize;uniform float uFieldPower,uBaseAmbient;void modifySplatCenter(inout vec3 center){}void modifySplatRotationScale(vec3 originalCenter,vec3 modifiedCenter,inout vec4 rotation,inout vec3 scale){} vec3 sliceField(vec3 g,float z){vec2 tile=vec2(mod(z,8.),floor(z/8.));return textureLod(uPointField,(tile*vec2(48.,32.)+g.xy+vec2(.5))/vec2(384.,512.),0.).rgb;}void modifySplatColor(vec3 p,inout vec4 col){vec3 q=(p-uFieldMin)/uFieldSize;vec3 l=vec3(0.);if(!any(lessThan(q,vec3(0.)))&&!any(greaterThan(q,vec3(1.)))){vec3 g=q*vec3(47.,31.,127.);float z=floor(g.z);l=mix(sliceField(g,z),sliceField(g,min(z+1.,127.)),fract(g.z))*uFieldPower;}vec3 linear=col.rgb*max(.02,uBaseAmbient)+sqrt(max(l,vec3(0.)))*(.18+.85*col.rgb);col.rgb=clamp(linear,0.,1.);}`);mat.setParameter('uPointField',volumeTex);mat.setParameter('uFieldMin',new Float32Array(grid.min));mat.setParameter('uFieldSize',new Float32Array(grid.max.map((v,i)=>v-grid.min[i])));mat.setParameter('uFieldPower',1.0);mat.setParameter('uBaseAmbient',.48);
 mat.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('gsplatModifyPS',`
 uniform sampler2D uRelightMap;
 uniform vec4 screen_size;
 uniform float uRelightAmbient,uRelightBlend,uRelightSoftness;
 uniform vec2 uRelightTexel;
 void modifySplatColor(vec2 gaussianUV,inout vec4 color){
 if(uRelightBlend<.001)return;vec2 uv=gl_FragCoord.xy*screen_size.zw;
 vec3 sum=vec3(0.);float coverage=0.;float weights=0.;
 for(int y=-1;y<=1;y++){for(int x=-1;x<=1;x++){vec2 d=vec2(float(x),float(y));float w=exp(-dot(d,d)*.55);vec4 lit=textureLod(uRelightMap,uv+d*uRelightTexel*uRelightSoftness,0.);sum+=lit.rgb*w;coverage+=lit.a*w;weights+=w;}}
 vec3 light=sum/max(coverage,.001);float soft=smoothstep(.04,.58,coverage/weights);
 vec3 illumination=max(vec3(0.),light-vec3(uRelightAmbient*.13));illumination=illumination/(vec3(1.)+illumination*.65);vec3 gain=vec3(1.)+illumination*soft*.75;
 color.rgb=mix(color.rgb,color.rgb*gain,uRelightBlend);
 }`);
 mat.setParameter('uRelightMap',lightTex);mat.setParameter('uRelightTexel',new Float32Array([1/720,1/405]));mat.setParameter('uRelightAmbient',.12);mat.setParameter('uRelightBlend',0);mat.setParameter('uRelightSoftness',5.5);mat.update();
 lamps=[];lampState=[];for(let i=0;i<8;i++){const light=new pc.Entity('Spatial light '+i);light.addComponent('light',{type:'omni',color:C(1,1,1),intensity:0,range:unit*.24,castShadows:i<2,shadowResolution:512,shadowBias:.12,normalOffsetBias:.018,layers:[relightLayer.id]});app.root.addChild(light);lamps.push(light);lampState.push({p:null,c:[1,1,1],k:0,r:unit*.18});}
 window.spatialResidueState.lightInstalled=true;
}
function updateProxyLighting(sources){
 if(!mat||!proxyMaterial||!relightCam)return 0;
 const ambient=+$('ambient').value,power=+$('light').value,spill=$('spill').checked;mat.setParameter('uFieldPower',spill?power*.7*+$('pointlight').value:0);mat.setParameter('uBaseAmbient',ambient);
 const settings=[ambient,power,$('relightmix').value,$('softness').value,$('proxyshadow').checked].join('|');if(settings!==lastLightSettings){proxyMaterial.emissive=C(ambient*.12,ambient*.12,ambient*.12);proxyMaterial.update();mat.setParameter('uRelightAmbient',ambient);mat.setParameter('uRelightBlend',$('proxyshadow').checked&&proxyTriangles>0?+$('relightmix').value:0);mat.setParameter('uRelightSoftness',+$('softness').value);mat.setParameter('uRelightMap',lightTex);mat.update();lastLightSettings=settings;}
 relightCam.camera.fov=cam.camera.fov;relightCam.camera.nearClip=cam.camera.nearClip;relightCam.camera.farClip=cam.camera.farClip;
 // Spatially diverse, high-energy sources drive the real lights. No arbitrary camera lights.
 const selected=[];if(spill&&power>0){for(const e of sources.slice().sort((a,b)=>b.k-a.k)){if(selected.every(q=>dist(q.p,e.p)>unit*.075)){selected.push(e);if(selected.length===lamps.length)break;}}}
 const remaining=selected.slice();for(let i=0;i<lamps.length;i++){const l=lamps[i],a=lampState[i];let e=null;if(remaining.length){let idx=0;if(a.p){for(let j=1;j<remaining.length;j++)if(dist(a.p,remaining[j].p)<dist(a.p,remaining[idx].p))idx=j;}e=remaining.splice(idx,1)[0];}const target=e?clamp(e.k*power*.85,0,9):0;if(e){const far=!a.p||dist(a.p,e.p)>unit*.13;if(far){a.p=e.p.slice();a.k=0;}else a.p=a.p.map((v,j)=>mix(v,e.p[j],.24));a.c=a.c.map((v,j)=>mix(v,e.c[j],.32));a.r=mix(a.r,clamp(e.r*4.8,unit*.16,unit*.38),.22);}a.k=spill&&power>0?mix(a.k,target,.25):0;l.enabled=a.k>.015;if(l.enabled&&a.p){l.setPosition(...a.p);l.light.color=C(...a.c);l.light.range=a.r;l.light.intensity=a.k;}}
 const debug=$('proxyview').checked&&proxyTriangles>0;relightCam.enabled=proxyTriangles>0&&(debug||$('proxyshadow').checked);cloud.enabled=!debug;const layers=debug?[relightLayer.id,pc.LAYERID_WORLD]:[pc.LAYERID_WORLD];if(cam.camera.layers.join(',')!==layers.join(','))cam.camera.layers=layers;
 return selected.reduce((a,e)=>a+e.k,0);
}

function bakeLight(sources){
 volume.fill(0);
 const {nx,ny,nz,w,tiles,min,step}=grid;
 for(const e of sources){if(e.k<.014)continue;const radius=e.r,cut=radius*1.6,center=e.p.map((v,i)=>(v-min[i])/step[i]);
 const lo=center.map((v,i)=>Math.max(0,Math.floor(v-cut/step[i]))),hi=center.map((v,i)=>Math.min([nx,ny,nz][i]-1,Math.ceil(v+cut/step[i])));
 for(let z=lo[2];z<=hi[2];z++){const dz=(z-center[2])*step[2],tileX=(z%tiles)*nx,tileY=Math.floor(z/tiles)*ny;
 for(let y=lo[1];y<=hi[1];y++){const dy=(y-center[1])*step[1],row=((tileY+y)*w+tileX)*3;for(let x=lo[0];x<=hi[0];x++){const dx=(x-center[0])*step[0],d=(dx*dx+dy*dy+dz*dz)/(radius*radius);if(d>2.56)continue;const k=e.k*Math.exp(-d*2.2)/(1.+d*.6),o=row+x*3;volume[o]+=k*e.c[0];volume[o+1]+=k*e.c[1];volume[o+2]+=k*e.c[2];}}}}
 const bytes=volumeTex.lock();let peak=0;for(let i=0,j=0;i<volume.length;i+=3,j+=4){peak=Math.max(peak,volume[i],volume[i+1],volume[i+2]);bytes[j]=Math.round(clamp(volume[i]/3)*255);bytes[j+1]=Math.round(clamp(volume[i+1]/3)*255);bytes[j+2]=Math.round(clamp(volume[i+2]/3)*255);bytes[j+3]=255;}volumeTex.unlock();return peak;
}
function setupParticles(){
 const vertex=`attribute vec3 aPosition;attribute vec4 aColor;uniform mat4 matrix_viewProjection;varying vec4 vColor;void main(){gl_Position=matrix_viewProjection*vec4(aPosition,1.);gl_PointSize=clamp(3.0+5.0/max(gl_Position.w,.25),2.5,12.);vColor=aColor;}`;
 const attrs={aPosition:pc.SEMANTIC_POSITION,aColor:pc.SEMANTIC_COLOR};
 const build=(name,fragment,primitive)=>{const m=new pc.ShaderMaterial({uniqueName:name,attributes:attrs,vertexGLSL:vertex,fragmentGLSL:fragment});m.blendType=pc.BLEND_ADDITIVEALPHA;m.depthWrite=false;m.depthTest=true;m.cull=pc.CULLFACE_NONE;m.update();const mesh=new pc.Mesh(device);mesh.setPositions(new Float32Array([0,0,0,0,0,0]));mesh.setColors(new Float32Array(8));mesh.update(primitive);const e=new pc.Entity(name),mi=new pc.MeshInstance(mesh,m,e);mi.cull=false;e.addComponent('render',{meshInstances:[mi],layers:[pc.LAYERID_WORLD]});app.root.addChild(e);return [mesh,mi,m]};
 [particleMesh,particleInstance,particleMat]=build('AftercurrentV10Particles',`varying vec4 vColor;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float a=(.68*exp(-r*r*18.)+.32*exp(-r*r*3.))*(1.-smoothstep(.75,1.,r));gl_FragColor=vec4(vColor.rgb*1.65,vColor.a*a);}`,pc.PRIMITIVE_POINTS);
 [lineMesh,lineInstance,lineMat]=build('AftercurrentV10Filaments',`varying vec4 vColor;void main(){gl_FragColor=vec4(vColor.rgb*1.35,vColor.a);}`,pc.PRIMITIVE_LINES);
 const fm=new pc.ShaderMaterial({uniqueName:'AftercurrentV10Fog',attributes:attrs,vertexGLSL:`attribute vec3 aPosition;attribute vec4 aColor;uniform mat4 matrix_viewProjection;varying vec4 vColor;void main(){gl_Position=matrix_viewProjection*vec4(aPosition,1.);gl_PointSize=clamp(260./max(gl_Position.w,.12),22.,180.);vColor=aColor;}`,fragmentGLSL:`varying vec4 vColor;void main(){vec2 p=(gl_PointCoord-.5)*2.;float r=dot(p,p);if(r>1.)discard;gl_FragColor=vec4(vColor.rgb,vColor.a*exp(-r*5.)*(1.-smoothstep(.5,1.,r)));}`});fm.blendType=pc.BLEND_ADDITIVEALPHA;fm.depthWrite=false;fm.depthTest=true;fm.cull=pc.CULLFACE_NONE;fm.update();fogMesh=new pc.Mesh(device);fogMesh.setPositions(new Float32Array(6));fogMesh.setColors(new Float32Array(8));fogMesh.update(pc.PRIMITIVE_POINTS);const fe=new pc.Entity('Local atmospheric haze');fogInstance=new pc.MeshInstance(fogMesh,fm,fe);fogInstance.cull=false;fe.addComponent('render',{meshInstances:[fogInstance],layers:[pc.LAYERID_WORLD]});app.root.addChild(fe);

}
function updateMesh(mesh,p,c,primitive){if(!p.length){p.push(0,0,0,0,0,0);c.push(0,0,0,0,0,0,0,0)}mesh.setPositions(new Float32Array(p));mesh.setColors(new Float32Array(c));mesh.update(primitive);}

function cameraAt(){
 if(!view.target)view.target=bounds.mid.slice();
 const up=$('flip').checked?1:-1,az=view.yaw*Math.PI/180,el=view.pitch*Math.PI/180,radius=unit*view.dist, horizontal=radius*Math.cos(el),target=view.target;
 const p=[target[0]+Math.cos(az)*horizontal,target[1]+up*radius*Math.sin(el),target[2]+Math.sin(az)*horizontal];
 cam.setPosition(...p);cam.lookAt(V(...target),V(0,up,0));cam.camera.fov=48;cam.camera.nearClip=unit*.0004;cam.camera.farClip=unit*18;
}
function panView(dx,dy){if(!bounds||!view.target)return;const a=view.yaw*Math.PI/180,up=$('flip').checked?1:-1,k=unit*view.dist*.0016;view.target=add3(view.target,[Math.sin(a)*dx*k,dy*k*up,-Math.cos(a)*dx*k]);view.rev++;}
function setupNavigation(){
 const pointers=new Map();let lastPinch=0;canvas.style.touchAction='none';canvas.tabIndex=0;
 canvas.addEventListener('contextmenu',e=>e.preventDefault());
 canvas.addEventListener('pointerdown',e=>{canvas.focus();canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});lastPinch=0;});
 canvas.addEventListener('pointermove',e=>{const old=pointers.get(e.pointerId);if(!old)return;const dx=e.clientX-old.x,dy=e.clientY-old.y;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===2){const [a,b]=[...pointers.values()],d=Math.hypot(a.x-b.x,a.y-b.y);if(lastPinch>0)view.dist=clamp(view.dist*lastPinch/Math.max(d,1),.035,5);lastPinch=d;view.rev++;return;}
 if(e.shiftKey||e.buttons===2||e.buttons===4)panView(dx,dy);else{view.yaw-=dx*.28;view.pitch=clamp(view.pitch+dy*.23,-87,87);view.rev++;}});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,e=>{pointers.delete(e.pointerId);lastPinch=0;});
 canvas.addEventListener('wheel',e=>{e.preventDefault();view.dist=clamp(view.dist*Math.exp(e.deltaY*.001),.035,5);view.rev++;},{passive:false});
 canvas.addEventListener('keydown',e=>{const key=e.key.toLowerCase();if(['w','a','s','d','q','e','arrowup','arrowdown','arrowleft','arrowright'].includes(key)){e.preventDefault();pressed.add(key);}});
 window.addEventListener('keyup',e=>pressed.delete(e.key.toLowerCase()));canvas.addEventListener('blur',()=>pressed.clear());
 $('resetview').onclick=()=>{if(!bounds)return;view={yaw:45,pitch:45,dist:1.65,target:bounds.mid.slice(),rev:view.rev+1};};
}
function moveView(dt){if(!pressed.size||!bounds||!view.target)return;const a=view.yaw*Math.PI/180,up=$('flip').checked?1:-1,k=unit*Math.min(dt,.05)*Math.max(.045,view.dist*.20),f=(pressed.has('w')||pressed.has('arrowup')?1:0)-(pressed.has('s')||pressed.has('arrowdown')?1:0),r=(pressed.has('d')||pressed.has('arrowright')?1:0)-(pressed.has('a')||pressed.has('arrowleft')?1:0),y=(pressed.has('e')?1:0)-(pressed.has('q')?1:0);
 view.target=add3(view.target,[-Math.cos(a)*f*k-Math.sin(a)*r*k,y*up*k,-Math.sin(a)*f*k+Math.cos(a)*r*k]);view.rev++;
}

function draw(time){
 cameraAt();const points=[],pointColors=[],lines=[],lineColors=[],sources=[],density=+($('density').value),show=$('graphics').checked,spill=$('spill').checked;
 const push=(p,c,a)=>{if(a<.012)return;points.push(...p);pointColors.push(...c,clamp(a));};
 const line=(p,q,c,a)=>{if(a<.012)return;lines.push(...p,...q);lineColors.push(...c,clamp(a),...c,clamp(a));};
 const emit=(p,c,k,r)=>{if(k>.014)sources.push({p,c,k,r});};
 const circle=(q,n,r,c,power,count=32)=>{const u=norm3(cross3(n,Math.abs(n[1])>.8?[1,0,0]:[0,1,0])),v=norm3(cross3(n,u));for(let k=0;k<count;k++){const a=k/count*6.283,b=(k+1)/count*6.283,x=add3(q,add3(mul3(u,Math.cos(a)*r),mul3(v,Math.sin(a)*r))),y=add3(q,add3(mul3(u,Math.cos(b)*r),mul3(v,Math.sin(b)*r)));line(x,y,c,power);if(k%8===0)push(x,c,power*.8);}};
 let active=0;
 const movement=movementAt(time),activity=+$('activity').value;if($('legacy').checked){
 for(const e of visualScore){const age=time-e.time,life=e.channel===4?e.duration+1.5:e.channel===5?e.duration+.8:1.05+e.duration;if(age< -e.flight||age>life)continue;active++;
 const p=e.a.p,q=e.b.p,c=e.color,arrival=e.flight?clamp((age+e.flight)/e.flight):1,fade=age<0?1:Math.exp(-Math.max(0,age-(e.channel===4?e.duration:0))*(e.channel===4?1.8:2.5)),power=e.energy*(.45+.55*e.velocity/115)*fade*(.65+.35*signalAt(e.channel,time).expression)*(e.channel<4?movement.laser:e.channel===6?movement.section:movement.flow),tip=add3(p,mul3(sub3(q,p),arrival)),normal=e.b.normal||[0,1,0];
 if(e.channel<4){line(p,tip,c,power*.92);line(p,tip,[.92,.97,1],power*.27);push(tip,c,power);for(let k=1;k<=8;k++)emit(add3(p,mul3(sub3(tip,p),k/8)),c,power*.055,unit*.022);if(age>=0){emit(q,c,power*1.4,unit*.055);circle(q,normal,unit*(.008+.024*clamp(age/.5)),c,power*.45);}}
 else if(e.channel===4){const a=sm(age/.45)*sm((life-age)/.6),g=e.b;for(let j=0;j<Math.min(g.cells?.length||0,Math.floor(55*density));j++){const v=g.cells[j],k=power*a*(.45+.55*Math.sin(time*2+j*.23)**2);push(v.p,c,k*.8);if(j%4===0)emit(v.p,c,k*.18,unit*.045);}emit(q,c,power*a*.85,unit*.08);for(let k=0;k<3;k++)circle(q,normal,unit*(.014+k*.013+Math.sin(age*1.5+k)*.004),c,power*a*.30,28);}
 else if(e.channel===5){line(p,tip,c,power*.86);for(let k=0;k<12;k++){const f=Math.max(0,arrival-k*.055),v=add3(p,mul3(sub3(q,p),f));push(v,c,power*(1-k/13));if(k%4===0)emit(v,c,power*.18,unit*.032);}if(age>=0)emit(q,c,power*.75,unit*.04);}
 else if(e.channel===6){const cells=e.b.cells||[],a=e.sectionAxis??axis,thickness=unit*.013;for(let j=0;j<Math.min(cells.length,120*density);j++){const n=cells[j];if(Math.abs(n.p[a]-q[a])>thickness)continue;push(n.p,c,power*.85);const d=norm3(cross3(n.normal,[a===0?1:0,a===1?1:0,a===2?1:0]));line(add3(n.p,mul3(d,-unit*.008)),add3(n.p,mul3(d,unit*.008)),c,power*.55);if(j%3===0)emit(n.p,c,power*.12,unit*.03);}emit(q,c,power*.8,unit*.05);}
 else {const g=e.b,cells=g.cells||[];for(let j=0;j<Math.min(cells.length,35*density);j++){const n=cells[j],v=add3(n.p,mul3(n.normal,unit*.016*clamp(age/.5)*hash(j+e.pitch)));push(v,c,power*.75);line(n.p,v,c,power*.40);if(j%5===0)emit(v,c,power*.14,unit*.028);}emit(q,c,power*.65,unit*.045);}
 }
 // Long, surface-constrained luminous currents with soft tails.
 for(const stream of streams){if(time<stream.start-.1||time>stream.end+1.5)continue;const path=stream.path,c=stream.color;
 for(let j=1;j<path.length;j++){const a=path[j-1],b=path[j],age=time-b.time;if(time<a.time||age>1.6)continue;const f=clamp((time-a.time)/(b.time-a.time)),tip=add3(a.p,mul3(sub3(b.p,a.p),f)),power=.75*Math.exp(-Math.max(0,age)*1.5);
 line(a.p,tip,c,power*.62);for(let n=0;n<6;n++){const u=n/5,pt=add3(a.p,mul3(sub3(tip,a.p),u));push(pt,c,power*(.25+.6*Math.pow(.5+.5*Math.sin(time*7+n+j),2)));if(n%3===0)emit(pt,c,power*.15,unit*.035);}
 const nn=b.node.normal;for(let k=1;k<=Math.floor(3*density);k++){const d=unit*.0017*k*Math.sin(time*2+j*.7+k);line(add3(a.p,mul3(nn,d)),add3(tip,mul3(nn,d)),c,power*.24);}
 }}
 for(const w of waveTrees){const age=time-w.start;if(age<0||age>5)continue;for(const v of w.tree){if(!v.parent)continue;const local=age-v.depth*.26;if(local<-.26||local>1.6)continue;const f=clamp((local+.26)/.26),p=v.parent.p,q=add3(p,mul3(sub3(v.n.p,p),f)),power=.65*Math.exp(-Math.max(0,local)*1.9);line(p,q,w.color,power*.78);push(q,w.color,power);emit(q,w.color,power*.23,unit*.038);
 if(local>=0&&v.depth%2===0){for(const c of v.n.cells.slice(0,Math.floor(12*density))){push(c.p,w.color,power*.65);if(c.seed<.25)emit(c.p,w.color,power*.09,unit*.025);}}}}
 // Continuously moving, layered ribbons with data-derived normal offsets.
 for(const r of ribbons){const age=time-r.start;if(age<0||age>r.duration+2.6)continue;const head=clamp(age*r.speed,0,r.total),tail=Math.max(0,head-unit*.22),fade=sm(age/.7)*sm((r.duration+2.6-age)/2.6)*movement.flow;
 if(head-tail<unit*.002)continue;const count=Math.round(28+36*density),c=r.color;
 for(let j=1;j<=count;j++){const f=j/count,g=(j-1)/count,a=ribbonAt(r,mix(tail,head,g)),b=ribbonAt(r,mix(tail,head,f)),p=fade*(.15+.85*f*f)*(.68+.32*signalAt(5,time).expression);
 const width=unit*(.0014+.003*Math.sin(f*Math.PI)),side=norm3(cross3(b.n,b.tangent));for(let k=-2;k<=2;k++){const sa=norm3(cross3(a.n,a.tangent)),shiftA=k*width*(.80+.20*Math.sin(time*2+r.seed+g*9)),shiftB=k*width*(.80+.20*Math.sin(time*2+r.seed+f*9)),liftA=unit*(.002+.002*Math.sin(time*2+g*12+r.seed)),liftB=unit*(.002+.002*Math.sin(time*2+f*12+r.seed)),x=add3(a.p,add3(mul3(a.n,liftA),mul3(sa,shiftA))),y=add3(b.p,add3(mul3(b.n,liftB),mul3(side,shiftB)));line(x,y,c,p*(k===0?.7:.18));}
 if(j%2===0)push(b.p,c,p*.8);if(j%8===0)emit(b.p,c,p*.34,unit*.052);
 }}
 // Breathing, surface-bound clouds: particles emerge and return along measured normals.
 for(const g of spatialFields){const phase=(time/g.period+g.phase/6.28)%1,w=Math.pow(Math.sin(Math.PI*phase),3)*movement.mist;if(w<.17)continue;const sig=signalAt(4,time).expression;
 for(let j=0;j<Math.min(g.cells.length,Math.round(85*density));j++){const cell=g.cells[j],p0=cell.p,theta=(time*.15+cell.seed*7)%1,offset=unit*(.004+.032*theta)*Math.sin(theta*Math.PI),p=add3(p0,mul3(cell.normal,offset));const alpha=w*(.25+.65*sig)*Math.sin(theta*Math.PI);
 push(p,g.color,alpha*.48);if(j%7===0)line(p0,p,g.color,alpha*.17);if(j%13===0)emit(p,g.color,alpha*.14,unit*.045);}
 }
 // Intersecting cross-sections sample measured cell positions along two orthogonal axes.
 for(let j=0;j<2;j++){const a=(axis+j)%3,f=.5-.5*Math.cos(time*(j?.119:.167)+j*1.9),b=clamp(Math.floor(f*95),0,95),c=j?[.92,.67,.32]:[.35,.84,1],arr=sectionCells[a]?.[b]||[],power=movement.section*(.28+.52*signalAt(6,time).expression);
 for(let i=0;i<Math.min(arr.length,Math.floor(220*density));i++){const v=arr[i],dir=norm3(cross3(v.normal,[a===0?1:0,a===1?1:0,a===2?1:0]));push(v.p,c,power*.7);line(add3(v.p,mul3(dir,-unit*.004)),add3(v.p,mul3(dir,unit*.004)),c,power*.33);if(i%18===0)emit(v.p,c,power*.2,unit*.035);}
 }
 // Particle advection with multiple streaks per packet and density-dependent trail length.
 for(const f of particleFlows){if(time<f.start||time>f.end+1.5)continue;const path=f.path;
 for(let j=1;j<path.length;j++){const a=path[j-1],b=path[j],age=time-b.t;if(time<a.t||age>1.2)continue;const u=clamp((time-a.t)/(b.t-a.t)),v=add3(a.p,mul3(sub3(b.p,a.p),u)),power=.5*Math.exp(-Math.max(0,age)*2.1)*movement.flow;
 const side=norm3(cross3(b.n,sub3(b.p,a.p)));for(let k=0;k<Math.floor(7*density);k++){const lift=unit*.003*(1+k*.32),shift=unit*.002*(k-3)*Math.sin(time*2+j*.37+f.phase*6.28),p=add3(v,add3(mul3(b.n,lift),mul3(side,shift))),q=add3(a.p,add3(mul3(a.n,lift),mul3(side,shift*.65)));line(q,p,f.color,power*.35);push(p,f.color,power*.8);if(k===2)emit(p,f.color,power*.3,unit*.045);}
 }}
 // Three representations of the same excitable field: moving isolines, local
 // signal traces, and lifted particle plumes. Each follows measured region geometry.
 if(signalField){const f=signalField,N=f.N,q=clamp(time*f.H,0,f.frames-1),a=Math.floor(q),b=Math.min(a+1,f.frames-1),blend=q-a,read=i=>mix(f.values[a*N+i],f.values[b*N+i],blend),stride=Math.max(1,Math.floor(1.8/density));
 for(let i=0;i<N;i+=stride){const n=f.nodes[i],e=read(i),rec=mix(f.recovery[a*N+i],f.recovery[b*N+i],blend);if(e<.075)continue;
 const c=[mix(.23,.98,sm(e)),mix(.86,.49,sm(e)),mix(.98,.46,sm(e))*mix(1,.86,rec)],power=clamp(e*1.5)*movement.wave,neighbors=f.adj[i];
 // Contour edges at three energy levels, interpolated across actual graph edges.
 for(const j of neighbors){if(j<=i)continue;const z=read(j);for(const level of [.20,.38,.59]){if((e-level)*(z-level)>=0)continue;const g=clamp((level-e)/(z-e)),p=add3(n.p,mul3(sub3(f.nodes[j].p,n.p),g)),normal=norm3(add3(n.normal,f.nodes[j].normal)),tangent=norm3(cross3(normal,sub3(f.nodes[j].p,n.p))),r=unit*(.004+level*.007);
 line(add3(p,mul3(tangent,-r)),add3(p,mul3(tangent,r)),c,power*.7);push(p,c,power*.70);if((i+j)%13===0)emit(p,c,power*.24,unit*.045);}}
 // Geometry-anchored CHOP traces: the past 1.8 seconds of the local signal,
 // drawn as organic raised filaments rather than a screen-space dashboard.
 if(i%19===0&&e>.20){const tangent=norm3(cross3(n.normal,[.23,.71,.43]));let prev=null;for(let k=0;k<20;k++){const tick=Math.max(0,a-19+k),value=f.values[tick*N+i],pos=add3(n.p,add3(mul3(tangent,(k/19-.5)*unit*.045),mul3(n.normal,unit*(.002+.027*value))));if(prev)line(prev,pos,c,power*.64);prev=pos;if(k%5===0)push(pos,c,power*.7);}}
 if(i%3===0&&e>.24){const k=hash(i*31),lift=unit*(.003+.036*e)*(.35+.65*Math.sin(time*1.3+k*6.28)**2),p=add3(n.p,mul3(n.normal,lift));push(p,c,power*.64);if(i%17===0)emit(p,c,power*.20,unit*.045);}
 }}
 // Counterpropagating braids. Their crossing generates notes during precomputation.
 for(const r of braids){const age=time-r.start;if(age<0||age>r.duration+1.8)continue;const head=clamp(age*r.speed,0,r.total),other=r.total-head,env=sm(age/.5)*sm((r.duration+1.8-age)/1.8)*movement.flow,tail=unit*.17;
 for(const dir of [-1,1]){const pos=dir===1?head:other,c=dir===1?r.color:[r.color[2],r.color[0],r.color[1]];let prev=[];
 for(let j=0;j<=26;j++){const d=clamp(pos-dir*tail*(1-j/26),0,r.total),a=ribbonAt(r,d),side=norm3(cross3(a.n,a.tangent)),power=env*(j/26)**1.5;
 for(let k=0;k<Math.max(3,Math.round(9*density));k++){const phase=time*3.2+j*.22+k*6.283/9+r.seed,radius=unit*(.003+.006*Math.sin(j/26*Math.PI)),p=add3(a.p,add3(mul3(side,Math.cos(phase)*radius),mul3(a.n,unit*.004+Math.sin(phase)*radius)));
 if(prev[k])line(prev[k],p,c,power*.46);prev[k]=p;if(j%4===0&&k%2===0)push(p,c,power*.68);if(j%9===0&&k===0)emit(p,c,power*.34,unit*.052);}
 }}
 if(Math.abs(head-other)<unit*.10){const a=ribbonAt(r,(head+other)/2);emit(a.p,[.90,.94,1],env*.9,unit*.085);}
 }
 // Real reflected laser fans, revealed as packets and short-lived filament sheets.
 for(const fan of opticalFans){if(time<fan.start||time>fan.start+4.4)continue;
 for(const chain of fan.rays){for(let j=1;j<chain.length;j++){const a=chain[j-1],b=chain[j],age=time-b.t;if(time<a.t||age>1.4)continue;const f=clamp((time-a.t)/(b.t-a.t)),tip=add3(a.p,mul3(sub3(b.p,a.p),f)),amp=movement.laser*.75*Math.exp(-Math.max(0,age)*2.5);
 line(a.p,tip,fan.color,amp*.68);for(let k=0;k<6;k++){const u=clamp(f-k*.10),p=add3(a.p,mul3(sub3(b.p,a.p),u));push(p,fan.color,amp*(1-k/7));if(k===0)emit(p,fan.color,amp*.25,unit*.038);}
 if(age>=0&&b.n&&j===chain.length-1)circle(b.p,b.n,unit*(.005+.022*clamp(age/.7)),fan.color,amp*.45,24);
 }}}
 // Geodesic phase fronts traverse connected surfaces at different speeds.
 for(const map of resonantMaps){const age=time-map.start;if(age<0||age>6.5)continue;const front=age/3.5*map.max,amp=movement.wave*sm(age/.45)*sm((6.5-age)/2.1);
 for(const e of map.edges){for(let k=0;k<3;k++){const level=front-k*map.max*.16;if(level<e.d0||level>e.d1)continue;const f=clamp((level-e.d0)/Math.max(1e-7,e.d1-e.d0)),p=add3(e.a.p,mul3(sub3(e.b.p,e.a.p),f)),n=norm3(add3(e.a.normal,e.b.normal)),side=norm3(cross3(n,sub3(e.b.p,e.a.p))),r=unit*(.004+k*.003),q=add3(p,mul3(n,unit*.003));
 line(add3(q,mul3(side,-r)),add3(q,mul3(side,r)),map.color,amp*(.85-k*.18));push(q,map.color,amp*.7);if((Math.round(e.d0/unit*1000)+k)%7===0)emit(q,map.color,amp*.24,unit*.045);}
 }}
 }
// Previous generation's point-field effects are an optional comparison layer.
if($('legacy').checked){
for(const ep of episodes){const age=time-ep.start,f=age/ep.dur;if(age<0||f>1)continue;const {cells,type,color,tangent}=ep,env=sm(f*8)*sm((1-f)*5),amp=env*activity;let lit=0;
 const stride=Math.max(1,Math.ceil(cells.length/Math.max(1,Math.floor(1300*density))));
 for(let i=0;i<cells.length;i+=stride){const q=cells[i],d=q.d;let a=0,lift=0,streak=0;
 if(type==='sweep'){a=Math.exp(-Math.pow((q.u-(f*2-1))*15,2));streak=.006;}
 else if(type==='bloom'){a=Math.exp(-Math.pow((d-sm(f)*1.15)*13,2));lift=.018*Math.sin(f*Math.PI)*a;}
 else if(type==='cascade'){a=Math.pow(Math.max(0,1-Math.abs(q.v+1-2*((f*3+q.seed*.23)%1))*3.5),2);lift=.009*a;streak=.017;}
 else if(type==='tide'){a=Math.pow(.5+.5*Math.sin(d*12-f*8+q.u*4),5);lift=.006*a;}
 else if(type==='interference'){a=Math.pow(Math.abs(Math.sin(q.u*18-f*15)*Math.cos(q.v*16+f*12)),6);lift=.012*a;}
 else{a=Math.exp(-d*5)*Math.pow(Math.sin(Math.PI*f),2);lift=.032*f*a;streak=.012;}
 if(a<.09)continue;const k=amp*a,loc=add3(q.p,mul3(q.n,unit*lift));push(loc,color,k*.93);if(streak&&i%3===0){const end=add3(loc,mul3(type==='cascade'?q.n:tangent,unit*streak*a));line(loc,end,color,k*.8);push(end,[.94,.97,1],k*.65);}
 if(i%11===0&&k>.18){emit(q.p,color,k*.32,unit*(.015+.025*a));lit++;}
 }active+=lit;
}
for(const fan of opticalFans){if(time<fan.start||time>fan.start+4.4)continue;for(const chain of fan.rays)for(let j=1;j<chain.length;j++){const a=chain[j-1],b=chain[j],age=time-b.t;if(time<a.t||age>1.1)continue;const f=clamp((time-a.t)/(b.t-a.t)),tip=add3(a.p,mul3(sub3(b.p,a.p),f)),amp=movement.laser*.8*Math.exp(-Math.max(0,age)*3);line(a.p,tip,fan.color,amp);push(tip,[.96,.98,1],amp);emit(tip,fan.color,amp*.35,unit*.04);}}
for(const r of ribbons){const age=time-r.start;if(age<0||age>r.duration+1.5)continue;const head=clamp(age*r.speed,0,r.total),tail=Math.max(0,head-unit*.19),env=sm(age/.3)*sm((r.duration+1.5-age)/1.5);let prev=null;for(let j=0;j<=40;j++){const f=j/40,a=ribbonAt(r,mix(tail,head,f)),p=add3(a.p,mul3(a.n,unit*.003)),amp=env*f*f;if(prev)line(prev,p,r.color,amp*.8);if(j%3===0)push(p,r.color,amp);if(j%10===0)emit(p,r.color,amp*.25,unit*.035);prev=p;}}
if(signalField){const f=signalField,frame=Math.min(f.frames-1,Math.floor(time*f.H));for(let i=0;i<f.N;i+=Math.max(1,Math.floor(2/density))){const a=f.values[frame*f.N+i];if(a<.29)continue;const g=f.nodes[i],c=[mix(.18,.97,a),mix(.79,.57,a),mix(1,.32,a)];for(let j=0;j<Math.min(g.cells.length,Math.ceil(14*density));j++){const q=g.cells[j],k=activity*a*(.6+.4*Math.sin(time*3+q.seed*6.28)**2);push(q.p,c,k*.9);if(j%4===0)emit(q.p,c,k*.13,unit*.027);}}}
}
// Render travelling fronts from the same arrival-time simulation that generates notes.
const act=actAt(time),globalDensity=+$('density').value,complex=+$('complexity').value;let rendered=0,liveFronts=0;
for(const f of resonantFronts){const age=time-f.start,decay=[2.8,1.25,.65,.34,2.4,4.3][f.act];if(age<0||age>f.end+decay)continue;liveFronts++;
 const palette=f.color,step=Math.max(1,Math.floor(1.2/(globalDensity*complex))),mode=f.act;
 for(let i=0;i<f.arrivals.length&&rendered<36000;i+=step){const a=f.arrivals[i],local=age-a.t;if(local<0||local>decay)continue;
 const n=a.node,amp=a.energy*Math.exp(-local/decay*3)*sm(local/.08)*activity,flow=mode===3?1.8:mode===0?.25:1,phase=local/decay,c=[mix(palette[0],.98,phase*.45),mix(palette[1],.98,phase*.45),mix(palette[2],1,phase*.45)];
 if(amp<.04)continue;const cells=n.cells||[n],count=Math.min(cells.length,Math.ceil((mode===2?18:mode===3?7:12)*globalDensity*complex));
 const dir=a.parent?norm3(sub3(n.p,a.parent.p)):norm3(cross3(n.normal,[.39,.71,.15]));
 for(let j=0;j<count&&rendered<36000;j++){const q=cells[Math.floor(j*cells.length/count)],normal=q.normal||n.normal,seed=q.seed??hash(i*71+j*13),phase2=phase*6.28+seed*6.28,lift=unit*(mode===3?.022:mode===5?.005:.009)*Math.sin(Math.PI*phase)*(.3+.7*seed),drift=mode===1||mode===3?unit*.009*phase*Math.sin(phase2):0,loc=add3(q.p,add3(mul3(normal,lift),mul3(dir,drift))),k=amp*(.45+.55*Math.sin(phase2*flow+f.seed)**2);
 push(q.p,c,k*.58);push(loc,c,k*.95);rendered+=2;if(j%4===0&&mode!==5){const tail=add3(loc,mul3(dir,-unit*(.003+.011*phase)*flow));line(tail,loc,c,k*.78);}
 }
 if(i%3===0)emit(n.p,c,amp*.30,unit*(mode===0?.035:mode===3?.023:.045));
 if(a.parent&&local<decay*.55&&mode!==5){const p=a.parent.p,q=n.p,delta=sub3(q,p),subdiv=mode===1?12:mode===4?9:5;let prev=null;
 for(let j=0;j<=subdiv;j++){const u=j/subdiv,shape=Math.sin(Math.PI*u),normal=norm3(add3(a.parent.normal,n.normal)),bend=unit*.004*shape*Math.sin(u*9+time*(mode===3?14:3)+f.id),v=add3(add3(p,mul3(delta,u)),mul3(normal,bend));if(prev)line(prev,v,c,amp*(mode===1?.82:.35));if(j%2===0)push(v,c,amp*.8);prev=v;}
 if(mode===4&&i%5===0){const side=norm3(cross3(n.normal,dir)),w=unit*.008*Math.sin(local*9);line(add3(q,mul3(side,-w)),add3(q,mul3(side,w)),[.95,.83,1],amp*.65);}
 }
 }}
// Reflections advance at measured flight times, with pulses instead of static wireframes.
for(const e of visualScore){if(e.kind!=='laser'&&e.kind!=='reflection')continue;const age=time-e.time;if(age< -e.flight||age>.32)continue;const head=clamp((age+e.flight)/e.flight),tail=Math.max(0,head-(act===3?.12:.35)),c=e.channel===3?[1,.64,.25]:[.62,.86,1],amp=e.energy*(age<0?1:Math.exp(-age*9))*(act===2||act===3?1.5:.65),p=add3(e.a.p,mul3(sub3(e.b.p,e.a.p),tail)),q=add3(e.a.p,mul3(sub3(e.b.p,e.a.p),head));line(p,q,c,amp);push(q,[1,.99,.92],amp);emit(q,c,amp*.65,unit*.035);}
if($('testlight').checked){sources.length=0;const n=regions[Math.min(2,regions.length-1)]||field[0];if(n)emit(n.p,[1,.78,.45],2.5,unit*.14);}
 lastProxySources=sources;const fieldPeak=volumeTex?bakeLight(spill?sources.slice().sort((a,b)=>b.k-a.k).slice(0,240):[]):0;const peak=updateProxyLighting(sources);
 updateMesh(particleMesh,points,pointColors,pc.PRIMITIVE_POINTS);updateMesh(lineMesh,lines,lineColors,pc.PRIMITIVE_LINES);particleInstance.visible=show;lineInstance.visible=show;if(fogInstance){fogInstance.visible=$('fog').checked;if(fogInstance.visible){const fp=[],fc=[],amount=+$('fogdensity').value;for(const e of sources.slice().sort((a,b)=>b.k-a.k).slice(0,55)){fp.push(...e.p);fc.push(...e.c,clamp(e.k*amount*.14,0,.22));}updateMesh(fogMesh,fp,fc,pc.PRIMITIVE_POINTS);}}
 $('chapter').textContent=actNames[act]+' / '+liveFronts+' propagating fronts / '+rendered.toLocaleString()+' active particles / '+score.length+' musical events';$('lightState').textContent=mat?'Proxy lighting · '+proxyTriangles+' connected triangles · '+Math.round(proxyCoverage*100)+'% coverage · '+lamps.filter(l=>l.enabled).length+' dynamic lights · field '+fieldPeak.toFixed(2)+' · proxy energy '+peak.toFixed(2)+' · ambient '+Number($('ambient').value).toFixed(2)+' · illumination '+Number($('light').value).toFixed(1):'Relighting unavailable: '+(window.spatialResidueState.lightError||'material not ready');Object.assign(window.spatialResidueState,{time,frames:window.spatialResidueState.frames+1,lights:sources.length,fieldPeak:peak,ambient:+$('ambient').value,illumination:+$('light').value,streams:streams.length,branchTrees:waveTrees.length});
}

function glow(){const g=$('glow');g.style.opacity=$('bloom').value;if(+$('bloom').value===0)return;const ctx=g.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,0,0,g.width,g.height);const d=ctx.getImageData(0,0,g.width,g.height);for(let i=0;i<d.data.length;i+=4){const m=Math.max(d.data[i],d.data[i+1],d.data[i+2]),f=clamp((m-85)/150);d.data[i]*=f;d.data[i+1]*=f;d.data[i+2]*=f;}ctx.putImageData(d,0,0);}

const recordingSources=[
 {name:'Construction — Dsw4 (public domain)',url:'https://upload.wikimedia.org/wikipedia/commons/2/2c/Construction.ogg'},
 {name:'Trains through a railway station — ezwa (public domain)',url:'https://upload.wikimedia.org/wikipedia/commons/0/08/Trains_through_a_railwa.ogg'},
 {name:'Shopping mall ambience — pdsounds (public domain)',url:'https://upload.wikimedia.org/wikipedia/commons/d/d5/Shopping_mall_less_crowded.ogg'}
];
let sampleBank=[],samplePromise=null,localRecordings=[],preparingAudio=false;
async function loadSamples(){
 if(sampleBank.length)return sampleBank;if(samplePromise)return samplePromise;
 samplePromise=(async()=>{const rate=32000,ctx=new (window.OfflineAudioContext||window.webkitOfflineAudioContext)(1,rate,rate);
 const jobs=localRecordings.length?localRecordings.map(f=>({name:f.name,read:()=>f.arrayBuffer()})):recordingSources.map(r=>({name:r.name,read:async()=>{const res=await fetch(r.url,{signal:AbortSignal.timeout(18000)});if(!res.ok)throw Error('HTTP '+res.status);return res.arrayBuffer();}}));
 const results=await Promise.allSettled(jobs.map(async j=>{const b=await ctx.decodeAudioData(await j.read()),n=Math.min(b.length,rate*60),data=new Float32Array(n);let mean=0,peak=0;const channels=Array.from({length:b.numberOfChannels},(_,ch)=>b.getChannelData(ch));for(let i=0;i<n;i++){for(const c of channels)data[i]+=c[i]/channels.length;mean+=data[i];}mean/=Math.max(1,n);for(let i=0;i<n;i++){data[i]-=mean;peak=Math.max(peak,Math.abs(data[i]));}for(let i=0;i<n;i++)data[i]*=.85/Math.max(.01,peak);return {name:j.name,data};}));
 sampleBank=results.filter(x=>x.status==='fulfilled'&&x.value.data.length>4096).map(x=>x.value);
 $('sampleState').textContent=sampleBank.length?'Recordings loaded: '+sampleBank.map(b=>b.name).join(' · '):'Recording download failed. Select local WAV/MP3 files; using clearly labelled procedural fallback.';
 return sampleBank;})().finally(()=>{samplePromise=null;});return samplePromise;
}
function makeAudio(){
 const rate=32000,n=rate*D,l=new Float32Array(n),r=new Float32Array(n),sendL=new Float32Array(n),sendR=new Float32Array(n),bank=sampleBank;
 const read=(data,p)=>{p=((p%data.length)+data.length)%data.length;const k=Math.floor(p);return mix(data[k],data[(k+1)%data.length],p-k);};
 const gains=[.29,.15,.10,.24,.105,.16,.095,.10],attack=[.012,.006,.035,.002,.65,.008,.22,.001],tails=[.18,.72,1.7,.2,2.2,.48,2.6,.19],reverb=[.06,.26,.55,.08,.48,.30,.60,.18];
 const grains=[.16,.09,.24,.035,.65,.075,.42,.024],stretch=[.20,.8,.065,1,.04,.40,.025,1.3],phaseGains=[[.4,.2,.2,.15,.9,.35,1,.1],[1,.6,.45,.45,.7,1,.6,.35],[1,.95,.55,1,.55,1,.4,.75],[.75,.95,1,1.15,.25,.85,.5,1.2],[.8,.55,1,.4,1.1,.65,.95,.4],[.25,.2,.4,.05,.85,.25,1.1,.08]];
 for(const e of score){const ch=e.channel,start=Math.round(e.time*rate),hz=440*2**((e.pitch-69)/12),dur=e.duration,tail=tails[ch],limit=Math.min(n-start,Math.ceil((dur+tail)*rate)),act=actAt(e.time),gain=gains[ch]*phaseGains[act][ch]*(e.velocity/127),sample=bank.length?bank[(ch+Math.floor(hash(start+e.pitch*31)*bank.length))%bank.length].data:null;
 const grain=Math.round(rate*grains[ch]),hop=Math.floor(grain/2),base=sample?hash(start+e.pitch*17)*sample.length:0,ratio=clamp(2**((e.pitch-60)/12),.35,2.8),pans=e.pan;
 let sig=signalAt(ch,e.time),seed=(start+e.pitch*1747)>>>0,low=0,fast=0,slow=0,phase=0,old=0,modal=0,grA=0,grB=0,lastIndex=-1;
 const rs=[1,2.01,ch===2?2.76:3.005,ch===2?4.17:4.003],modes=rs.map((v,j)=>{const d=Math.exp(-1/(rate*(.08+tail*.25)/(1+j*.8)));return {a:2*d*Math.cos(2*Math.PI*Math.min(hz*v,6900)/rate),b:-d*d,y:0,z:0,k:(1-d)*14/(j+1)};});
 for(let i=0;i<limit;i++){const t=i/rate;if((i&255)===0)sig=signalAt(ch,e.time+t);const env=sm(t/attack[ch])*Math.exp(-Math.max(0,t-dur)/(tail*.28)),idx=Math.floor(i/hop),offset=i-idx*hop;seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/4294967296*2-1;let raw=noise*.18;
 if(sample){if(idx!==lastIndex){lastIndex=idx;grA=hash(start+idx*53);grB=hash(start+(idx-1)*53);}raw=0;for(let j=0;j<2;j++){const k=idx-j,local=offset+j*hop;if(k<0||local>=grain)continue;const random=j?grB:grA,reverse=random<.18+.40*sig.modulation,readPos=base+k*hop*stretch[ch]+(random-.5)*grain*2+(reverse?grain-local:local)*ratio;raw+=(.5-.5*Math.cos(2*Math.PI*local/grain))*read(sample,readPos);}}
 low+=(.012+.09*sig.brightness)*(raw-low);fast+=.19*(noise-fast);slow+=.012*(noise-slow);const excitation=(raw-old)*.7+raw*.045;old=raw;modal=0;if(ch===2||ch===6){for(const m of modes){const y=clamp(m.a*m.y+m.b*m.z+excitation*m.k,-2,2);m.z=m.y;m.y=y;modal+=y;}}
 phase+=2*Math.PI*hz/rate*(1+.0018*Math.sin(t*4.1+e.pitch));const ph=phase,sin=Math.sin(ph);let body;
 if(ch===0){body=(sin+.19*Math.sin(2*ph)+.10*Math.sin(3*ph))*Math.exp(-t*.35)+.09*low;}
 else if(ch===1){const fm=(.3+1.6*sig.brightness)*Math.exp(-t*6);body=(Math.sin(ph+fm*Math.sin(2.003*ph))+.23*Math.sin(ph*1.006))*Math.exp(-t*3)+.15*raw*Math.exp(-t*8);}
 else if(ch===2){body=.56*modal+.20*Math.sin(ph+.8*Math.sin(ph*2.76))*Math.exp(-t*2.5)+.22*low;}
 else if(ch===3){if(e.pitch<=37)body=Math.sin(2*Math.PI*(49*t+110*(1-Math.exp(-t*44))/44))*Math.exp(-t*14)+.18*raw*Math.exp(-t*65);else if(e.pitch<41)body=(fast-slow)*1.9*Math.exp(-t*20)+.33*Math.sin(ph*2.7)*Math.exp(-t*22)+raw*.23;else body=(noise-fast)*.8*Math.exp(-t*48)+.25*raw*Math.exp(-t*30);}
 else if(ch===4){body=(.44*sin+.24*Math.sin(ph*1.003)+.20*Math.sin(ph*.997)+.12*Math.sin(ph*2+.27*Math.sin(t*1.8))+.21*low)*(.76+.24*Math.sin(t*1.7+e.pitch));}
 else if(ch===5){body=(.64*Math.sin(ph+.65*Math.sin(ph*2)*Math.exp(-t*13))+.18*Math.sin(ph*2.006)+.12*raw)*Math.exp(-t*5.4);}
 else if(ch===6){body=(.37*modal+.30*low+.28*Math.sin(ph+.2*Math.sin(t*2))+.13*Math.sin(ph*.998))*(.55+.45*Math.sin(t*2.1+e.pitch)**2);}
 else {const gate=Math.pow(.5+.5*Math.sin(t*(act===3?91:43)+e.pitch),2);body=((raw-low)*.8+.35*Math.sin(ph+1.6*Math.sin(ph*1.51))+.2*(noise-fast))*gate*Math.exp(-t*13);}
 const x=Math.tanh(body*1.5)*gain*env*(.65+.35*sig.expression),pan=clamp(pans*.68+(sig.pan-.5)*.32+.12*Math.sin(t*1.1+e.pitch),-.9,.9),j=start+i,a=x*Math.sqrt((1-pan)/2),b=x*Math.sqrt((1+pan)/2);l[j]+=a;r[j]+=b;sendL[j]+=a*reverb[ch];sendR[j]+=b*reverb[ch];
 }}
 const delays=[.079,.113,.173,.251,.389,.557,.811,1.297].map(x=>Math.round(rate*x));let lowL=0,lowR=0,bed=0,peak=0,energy=0,duck=0;
 for(let i=0;i<n;i++){const t=i/rate,act=actAt(t);let a=0,b=0;for(let j=0;j<delays.length;j++)if(i>=delays[j]){a+=(j%2?sendR[i-delays[j]]:sendL[i-delays[j]])*.081;b+=(j%2?sendL[i-delays[j]]:sendR[i-delays[j]])*.081;}sendL[i]+=a;sendR[i]+=b;lowL+=.12*(a-lowL);lowR+=.12*(b-lowR);
 if(bank.length){bed+=.003*(read(bank[0].data,i*(act===3?.84:.22))-bed);l[i]+=bed*.034;r[i]+=bed*.029;}
 const transient=Math.max(Math.abs(l[i]),Math.abs(r[i]));duck=Math.max(transient,duck*.9994);const space=1/(1+duck*1.3);const end=sm((D-t)/2.5);l[i]=(l[i]+lowL*space*.95)*end;r[i]=(r[i]+lowR*space*.95)*end;peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));}
 const level=Math.min(5,.91/Math.max(.001,peak));for(let i=0;i<n;i++){l[i]=Math.tanh(l[i]*level);r[i]=Math.tanh(r[i]*level);energy+=l[i]*l[i]+r[i]*r[i];}Object.assign(window.spatialResidueState,{audioPeak:peak,audioRMS:Math.sqrt(energy/(2*n)),recordings:bank.length});return {rate,l,r};
}
let audioData;
function stopAudio(){if(source){try{source.stop()}catch{}source=null}}
function audioAt(){stopAudio();if(muted||!audio||!playing)return;audioData??=makeAudio();if(!buffer){buffer=audio.createBuffer(2,audioData.l.length,audioData.rate);buffer.copyToChannel(audioData.l,0);buffer.copyToChannel(audioData.r,1)}source=audio.createBufferSource();source.buffer=buffer;if(!master){master=audio.createGain();master.connect(audio.destination);}master.gain.value=+$('volume').value;source.connect(master);source.start(0,Math.min(t,D-.01))}
function seek(x){t=clamp(x,0,D);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 96.00';if(playing){epoch=performance.now()-t*1000;audioAt()}}
function pause(){playing=false;stopAudio();$('play').textContent='Play with sound';$('audioState').textContent='Audio paused';}
async function play(){if(preparingAudio)return;preparingAudio=true;$('play').disabled=true;try{audio??=new (window.AudioContext||window.webkitAudioContext)();await audio.resume();if(audio.state!=='running')throw Error('Audio context is '+audio.state);muted=false;$('sound').textContent='Sound on';if(t>=D)seek(0);if(!audioData){$('audioState').textContent='Loading recordings and rendering granular score…';await loadSamples();await nextFrame();audioData=makeAudio();}playing=true;epoch=performance.now()-t*1000;$('play').textContent='Pause';audioAt();$('audioState').textContent='Audio playing · '+audio.state+' · '+Math.round(window.spatialResidueState.audioRMS*1000)/1000+' RMS';}catch(e){pause();$('audioState').textContent='Audio error: '+e.message;}finally{preparingAudio=false;$('play').disabled=!scoreReady;}}
function wav(){audioData??=makeAudio();const {l,r,rate}=audioData,b=new ArrayBuffer(44+l.length*4),v=new DataView(b);const s=(o,x)=>{for(let i=0;i<x.length;i++)v.setUint8(o+i,x.charCodeAt(i))};s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,l.length*4,true);for(let i=0;i<l.length;i++){v.setInt16(44+i*4,clamp(l[i],-1,1)*32767,true);v.setInt16(46+i*4,clamp(r[i],-1,1)*32767,true)}return new Uint8Array(b)}
async function capture(){if(!scoreReady)return;try{await loadSamples();await nextFrame();download(wav(),'audio/wav','aftercurrent-v10.wav');}catch(e){$('audioState').textContent=e.message;}}
function enableScore(){scoreReady=true;for(const k of ['play','sound','seek','render','midi','events','regen'])$(k).disabled=false;paintScore();}
function clockLoop(){requestAnimationFrame(clockLoop);if(playing){t=Math.min(D,(performance.now()-epoch)/1000);$('seek').value=t;$('clock').textContent=t.toFixed(2).padStart(5,'0')+' / 96.00';paintScore();if(t>=D)pause();}}
requestAnimationFrame(clockLoop);setupNavigation();

// PlayCanvas requires all three scales, four rotation components, opacity and DC colour.
// Normalize to that schema before GPU upload; retain complete SH bands where present.
const renderProps=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
function renderSchema(l,full){let bands=0;if(full&&!l.packed){for(const n of [9,24,45])if(Array.from({length:n},(_,i)=>!!l.vertex.props['f_rest_'+i]).every(Boolean))bands=n;}return [...renderProps,...Array.from({length:bands},(_,i)=>'f_rest_'+i)];}
function renderRow(l,r,dv,o,props){
 if(!r.p.every(Number.isFinite)||!Number.isFinite(r.alpha)||r.alpha<=.00001)return null;
 const read=(key,fallback)=>{const x=l.readVertex(dv,o,key,fallback);return Number.isFinite(x)?x:fallback;};
 const sc=(r.sc||Array(3).fill(Math.log(Math.max(unit*.0025,1e-8)))).map(v=>Number.isFinite(v)?clamp(v,-30,15):Math.log(Math.max(unit*.0025,1e-8)));
 const alpha=clamp(r.alpha,.00001,.99999),dc=r.rgb.map((v,k)=>l.packed?(v-.5)/.2820947918:read('f_dc_'+k,(v-.5)/.2820947918)),q=r.quat.every(Number.isFinite)?r.quat:[1,0,0,0],ql=Math.hypot(...q),quat=ql>1e-8?q.map(x=>x/ql):[1,0,0,0];
 const row=[...r.p,...dc,l.packed?Math.log(alpha/(1-alpha)):read('opacity',Math.log(alpha/(1-alpha))),...sc,...quat];for(let k=14;k<props.length;k++)row.push(read(props[k],0));return row.every(Number.isFinite)?row:null;
}
async function previewFile(file,full=false){
 const l=await layout(file),props=renderSchema(l,full),stride=props.length,max=full?l.vertex.count:1100000,rows=[];let batch=new Float32Array(10000*stride),used=0,count=0;
 await scan(file,l,max,(r,dv,o)=>{const row=renderRow(l,r,dv,o,props);if(!row)return;batch.set(row,used);used+=stride;count++;if(used===batch.length){rows.push(batch);batch=new Float32Array(10000*stride);used=0;}},full?'Normalizing original Gaussian attributes:':'Preparing compatible reduced preview:');
 if(used)rows.push(batch.slice(0,used));if(!count)throw Error('No valid render vertices');
 const header='ply\nformat binary_little_endian 1.0\nelement vertex '+count+'\n'+props.map(p=>'property float '+p+'\n').join('')+'end_header\n';
 window.spatialResidueState.renderCount=count;window.spatialResidueState.renderSH=props.length-14;
 return new Blob([header,...rows],{type:'application/octet-stream'});
}
let selectedFile=null;
async function load(file){selectedFile=file;pause();audioData=undefined;buffer=undefined;scoreReady=false;t=0;for(const k of ['play','sound','seek','render','midi','events','regen'])$(k).disabled=true;$('file').disabled=true;status('Inspecting original PLY…');try{await measure(file);enableScore();status('Spatial score ready: '+score.length+' notes. Preparing visuals…');$('visuals').disabled=false;$('file').disabled=false;await loadVisuals();}catch(e){console.error(e);status('Analysis failed: '+e.message);$('file').disabled=false;}}
let visualLoading=false;
function clearVisuals(){
 ready=false;window.spatialResidueState.ready=false;
 try{app?.destroy();}catch(e){console.warn('Renderer cleanup',e);}
 if(objectURL)URL.revokeObjectURL(objectURL);
 app=device=cam=cloud=mat=lightTex=volumeTex=proxy=relightCam=relightTarget=proxyMaterial=fogMesh=fogInstance=null;lamps=[];lampState=[];lastProxySources=[];lastLightSettings='';objectURL=null;
}
async function loadAsset(blob,name){
 const url=URL.createObjectURL(blob),asset=new pc.Asset('Aftercurrent','gsplat',{url,filename:'compatible.ply'});
 try{
 await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('GPU asset load timed out')),90000);const done=fn=>v=>{clearTimeout(timeout);fn(v);};asset.once('load',done(resolve));asset.once('error',done(e=>reject(e instanceof Error?e:Error(String(e)))));try{app.assets.add(asset);app.assets.load(asset);}catch(e){clearTimeout(timeout);reject(e);}});
 if(!asset.resource)throw Error('Renderer returned no Gaussian resource');
 const entity=new pc.Entity('Aftercurrent');try{entity.addComponent('gsplat',{asset,unified:true});app.root.addChild(entity);}catch(e){entity.destroy();throw e;}
 objectURL=url;return entity;
 }catch(e){try{asset.unload();app.assets.remove(asset);}catch{}URL.revokeObjectURL(url);throw e;}
}
async function loadVisuals(){
 if(!selectedFile||!scoreReady||visualLoading)return;visualLoading=true;const file=selectedFile;$('visuals').disabled=true;$('file').disabled=true;
 let stage='initialising renderer',quality=$('quality').value,actual=quality,firstError='';
 try{
 clearVisuals();status('Loading 3D rendering engine…');await nextFrame();pc=await import('https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs').catch(()=>import('https://unpkg.com/playcanvas@2.23.3/build/playcanvas.mjs'));
 stage='creating WebGL device';canvas.hidden=false;device=await pc.createGraphicsDevice(canvas,{deviceTypes:[pc.DEVICETYPE_WEBGL2],antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 stage='initialising scene';const opts=new pc.AppOptions();opts.graphicsDevice=device;opts.componentSystems=[pc.CameraComponentSystem,pc.GSplatComponentSystem,pc.RenderComponentSystem,pc.LightComponentSystem];opts.resourceHandlers=[pc.GSplatHandler,pc.TextureHandler,pc.JsonHandler];app=new pc.AppBase(canvas);app.init(opts);app.scene.gsplatCentersEnabled=true;app.setCanvasFillMode(pc.FILLMODE_NONE);const width=quality==='original'?1920:1440;app.setCanvasResolution(pc.RESOLUTION_FIXED,width,width*9/16);device.maxPixelRatio=1;app.resizeCanvas(width,width*9/16);cam=new pc.Entity('camera');cam.addComponent('camera',{clearColor:C(.008,.009,.012),fov:39,nearClip:.008,farClip:40,gammaCorrection:pc.GAMMA_SRGB,toneMapping:pc.TONEMAP_LINEAR});app.root.addChild(cam);view.target=bounds.mid.slice();cameraAt(0);
 stage='normalizing Gaussian data';let blob;
 try{blob=await previewFile(file,quality==='original');stage='uploading compatible Gaussian asset';status('Uploading '+window.spatialResidueState.renderCount.toLocaleString()+' compatible Gaussians…');cloud=await loadAsset(blob,quality);}
 catch(e){if(quality!=='original')throw e;firstError=e.message||String(e);window.spatialResidueState.originalLoadError=firstError;console.warn('Full quality failed; using reduced compatible PLY',e);actual='preview';stage='building fallback preview';status('Full quality failed; trying compatible preview…');blob=null;await nextFrame();blob=await previewFile(file,false);stage='uploading fallback preview';cloud=await loadAsset(blob,'preview');}
 blob=null;stage='initialising lighting';try{installLight();}catch(e){console.error('Lighting setup',e);mat=null;lightTex=null;volumeTex=null;window.spatialResidueState.lightError=e.message;}
 stage='initialising particles';let graphicsReady=true;try{setupParticles();}catch(e){graphicsReady=false;console.error('Particle setup',e);window.spatialResidueState.graphicsError=e.message;}
 stage='starting renderer';app.start();app.on('postrender',()=>{if(ready&&++glowFrame%2===0)glow()});
 let previousFrame='';app.on('update',dt=>{if(!ready)return;moveView(dt);cameraAt();if(!graphicsReady)return;const key=[scoreRevision,Math.floor(t*24),...['ambient','light','density','relightmix','softness','pointlight','activity','fogdensity','complexity'].map(k=>$(k).value),$('graphics').checked,$('spill').checked,$('flip').checked,$('testlight').checked,$('proxyview').checked,$('proxyshadow').checked,$('legacy').checked,$('fog').checked,$('bloom').value].join('|');if(key!==previousFrame){previousFrame=key;try{draw(t)}catch(e){graphicsReady=false;window.spatialResidueState.graphicsError=e.message;console.error('Visual effects',e);status('Splat loaded; effects disabled: '+e.message);}}else if(!playing&&mat&&lastProxySources.length)updateProxyLighting(lastProxySources)}); 
 ready=true;window.spatialResidueState.ready=true;window.spatialResidueState.renderQuality=actual;$('glow').hidden=false;$('prompt').hidden=true;
 for(const k of ['play','sound','seek','render'])$(k).disabled=false;
 status((actual==='original'?'Full compatible PLY':'Reduced compatible preview')+' / '+window.spatialResidueState.renderCount.toLocaleString()+' rendered Gaussians / '+window.spatialResidueState.renderSH+' SH coefficients'+(firstError?' / full-quality fallback: '+firstError:'')+(mat?' / illumination active':' / illumination unavailable: '+(window.spatialResidueState.lightError||'unknown'))+(graphicsReady?'':' / effects unavailable: '+window.spatialResidueState.graphicsError));
 if(!playing)seek(0);
 }catch(e){console.error(stage,e);window.spatialResidueState.error=stage+': '+(e.message||String(e));clearVisuals();canvas.hidden=true;$('glow').hidden=true;$('prompt').hidden=false;status('Score ready. Visual renderer failed at '+stage+': '+(e.message||String(e))+' — select Reduced preview and retry Load visuals.');}
 finally{visualLoading=false;$('file').disabled=false;$('visuals').disabled=false;}
}
$('file').onchange=()=>{const file=$('file').files[0];if(file)load(file)};$('visuals').onclick=loadVisuals;
$('play').onclick=()=>playing?pause():play();$('seek').oninput=()=>{pause();seek(+$('seek').value);paintScore()};$('sound').onclick=async()=>{if(muted){audio??=new AudioContext();await audio.resume();muted=false;if(!audioData){await loadSamples();audioData=makeAudio();}if(playing){epoch=performance.now()-t*1000;audioAt()}}else{muted=true;stopAudio()}$('sound').textContent=muted?'Sound off':'Sound on'};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen?.();$('render').onclick=capture;document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});

$('midi').onclick=()=>{if(scoreReady)download(midiBytes(),'audio/midi','aftercurrent-v10.mid')};$('events').onclick=()=>{if(scoreReady)download(JSON.stringify({bpm:BPM,duration:D,automation,composition,frontStats,interference:{braids:braids.length,opticalFans:opticalFans.length,geodesicFields:resonantMaps.length},signalField:signalField?{rate:signalField.H,regions:signalField.N,metrics:signalField.metrics}:null,visualEventCount:visualScore.length,events:score.map(e=>({time:e.time,duration:e.duration,pitch:e.pitch,velocity:e.velocity,channel:e.channel,kind:e.kind,flight:e.flight,incidence:e.incidence,color:e.color,from:e.a.p,to:e.b.p,density:e.b.n,normal:e.b.normal}))},null,2),'application/json','aftercurrent-v10-events.json')};

$('volume').oninput=()=>{if(master)master.gain.value=+$('volume').value;};$('regen').onclick=async()=>{if(!scoreReady)return;pause();raySeed++;status('Recomposing the spatial systems…');await nextFrame();try{buildScore();audioData=undefined;buffer=undefined;seek(0);paintScore();status(score.length+' notes / '+regions.length+' regions / seed '+raySeed);}catch(e){status(e.message);}};

$('samples').onchange=async()=>{pause();localRecordings=[...$('samples').files];sampleBank=[];audioData=undefined;buffer=undefined;try{await loadSamples();}catch(e){$('sampleState').textContent=e.message;}};
