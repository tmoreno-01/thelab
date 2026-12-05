// Curved spatial traces, luminous endpoints, and geodesic dot fields.
// Every surface path follows actual Gaussian neighbour cells; spline smoothing is bounded locally.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t,smooth=x=>{x=clamp(x);return x*x*(3-2*x)},TAU=Math.PI*2;
const rand=n=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),len=a=>Math.hypot(...a),unit=a=>mul(a,1/(len(a)||1)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],lerp=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t)),dist=(a,b)=>len(sub(a,b)),off=(p,n,k)=>add(p,mul(n,k));
const palette=[[.49,.94,.79],[1,.67,.29],[.81,.56,.92],[.76,.96,.48],[.44,.71,1]],ice=[.94,.98,1];
function resample(nodes){
 const p=nodes.map(n=>off(n.c.p,n.c.normal,.028)),out=[p[0]],normals=[nodes[0].c.normal],arc=[0];
 for(let i=0;i<p.length-1;i++){
  const a=p[Math.max(0,i-1)],b=p[i],c=p[i+1],d=p[Math.min(p.length-1,i+2)];
  for(let j=1;j<=5;j++){const t=j/5,t2=t*t,t3=t2*t,straight=lerp(b,c,t);
   let q=b.map((v,k)=>.5*((2*v)+(-a[k]+c[k])*t+(2*a[k]-5*v+4*c[k]-d[k])*t2+(-a[k]+3*v-3*c[k]+d[k])*t3));
   const delta=sub(q,straight),limit=.012;if(len(delta)>limit)q=add(straight,mul(unit(delta),limit));
   out.push(q);normals.push(unit(lerp(nodes[i].c.normal,nodes[i+1].c.normal,t)));arc.push(arc.at(-1)+dist(out.at(-2),q));
  }
 }
 return {p:out,n:normals,arc,length:arc.at(-1)};
}
function at(path,u){
 const target=clamp(u)*path.length;let lo=0,hi=path.arc.length-1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(path.arc[m]<target)lo=m;else hi=m;}
 const t=(target-path.arc[lo])/Math.max(1e-6,path.arc[hi]-path.arc[lo]);
 return {p:lerp(path.p[lo],path.p[hi],t),n:unit(lerp(path.n[lo],path.n[hi],t))};
}
function ring(p,n,r,color,alpha,line,phase=0,portion=1){
 let u=unit(cross(n,Math.abs(n[1])>.85?[0,0,1]:[0,1,0]));if(len(u)<.5)u=[1,0,0];const v=unit(cross(n,u));
 const q=a=>add(p,add(mul(u,r*Math.cos(a)),mul(v,r*Math.sin(a))));
 let prev=q(phase);const count=Math.max(5,Math.ceil(26*portion));for(let i=1;i<=count;i++){const next=q(phase+TAU*portion*i/count);line(prev,next,color,alpha);prev=next;}
}
export function prepareFilaments(scene){
 scene.filamentSections=scene.living.map(({section,trees})=>{
  const paths=[],used=new Set();
  for(const [j,tree] of trees.entries()){
   const tips=tree.tips.slice().sort((a,b)=>b.t-a.t);
   let accepted=0;
   for(const tip of tips){
    if(accepted>=4)break;
    const nodes=[];for(let q=tip;q;q=q.parent)nodes.unshift(q);
    if(nodes.length<4||used.has(tip.c))continue;
    if(paths.some(p=>dist(p.tip.c.p,tip.c.p)<.065))continue;
    const path=resample(nodes);if(path.length<.10)continue;used.add(tip.c);accepted++;
    paths.push({...path,tip,tree,seed:rand(section.id*139+j*47+accepted*13),nodes});
   }
  }
  const dots=section.anchors.slice().sort((a,b)=>b.salience-a.salience);
  const details=scene.features.filter(f=>Math.abs(f.n.p[2]-section.z)<.35).sort((a,b)=>b.score-a.score).slice(0,4);
  for(const f of details)for(const c of f.patch.slice(0,100))if(!dots.includes(c))dots.push(c);
  return {section,paths,dots:dots.slice(0,300),details};
 });
 scene.filamentEvents=scene.lifeEvents.map(events=>events.map(e=>{
  const f=scene.filamentSections.find(s=>s.section.id===e.section.id);
  return {...e,filaments:f};
 }).filter(e=>e.filaments));
}
export function drawFilaments(scene,t,dir,density,depth,push,line,emit,flags){
 const op=scene.ops[dir][clamp(Math.round(t*60),0,scene.ops[dir].length-1)],complexity=flags.complexity;
 let active=0,central=0,branches=0,rings=0,crawlers=0,measurements=0;
 for(const e of scene.filamentEvents[dir]){
  const age=t-e.time,u=age/e.duration;if(u<0||u>=1)continue;
  const s=e.section,dep=depth([s.cx,s.gy-.27,s.z]),env=smooth(u/.11)*(1-smooth((u-.77)/.23))*smooth((dep-.20)/.4)*(1-smooth((dep-3.25)/1.3));
  if(env<.025)continue;active++;
  const col=palette[e.kind],accent=lerp(col,ice,.65),section=e.filaments;
  if(flags.growth){
   // Smooth root-to-tip curves: bright travelling heads, thin lingering traces, terminal rings.
   const paths=section.paths.slice(0,Math.round(5+10*complexity));
   for(const [j,path] of paths.entries()){
    const seed=path.seed;if(seed>density+.16)continue;
    const start=j*.035+seed*.12,growth=smooth((u-start)/(.48+.12*seed)),pulse=(age*(.18+.13*op.hold[3])+seed*.37)%1;
    if(growth<.015)continue;branches++;
    const a=env*(.48+.52*seed),end=Math.min(path.p.length-1,Math.floor(growth*(path.p.length-1)));
    for(let i=1;i<=end;i++){const q=path.arc[i]/path.length,w=.13+.69*Math.exp(-Math.pow((q-pulse)/.12,2));line(path.p[i-1],path.p[i],col,a*w*.72);}
    const q=at(path,growth),endAlpha=a*(.65+.35*op.env);
    push(q.p,accent,endAlpha,1.7);if(j%3===0&&growth>.14){
     const radius=.009+.010*path.tip.c.weight+.008*op.hold[1];if(j===0&&e.kind===3&&u>.42&&u<.64){ring(off(q.p,q.n,.006),q.n,radius,accent,endAlpha*.48,line,seed*TAU,.68);rings++;}
     
     emit(off(q.p,q.n,.035),col,endAlpha*.44,.145);
    }
    const count=Math.round(15+30*complexity*density);
    for(let k=0;k<count;k++){const r=rand(j*97+k*51+seed*919),x=(pulse-r*.75+1)%1;if(x>growth)continue;const p=at(path,x),power=a*(.18+.82*Math.exp(-Math.pow((x-pulse)/.27,2)))*smooth(x/.08);
     push(p.p,lerp(col,accent,r*r),power,.48+r*.98);crawlers++;
     if(r>.81&&x>.025)line(at(path,x-.024).p,p.p,col,power*.63);
    }
   }
   // A dense dotted carpet is laid over actual measured surface samples; delayed scan bands
   // create waves that sweep the photographic texture. No free-floating screen noise.
   for(const [i,c] of section.dots.entries()){
    const seed=rand(i*37+s.id*149),phase=dot(sub(c.p,[s.cx,s.gy,s.z]),[.6,-.8,.45])*4.2-age*.73;
    if(seed>density||seed>.62&&op.logic<.33)continue;
    const w=.15+.85*Math.pow(.5+.5*Math.sin(phase*TAU+seed*.32),4),a=env*w*(.30+.70*c.salience);
    const p=off(c.p,c.normal,.023);push(p,lerp(col,accent,seed*.58),a,.55+seed*.85);
    if(seed>.80&&w>.45){const tangent=unit(cross(c.normal,[0,0,1]));line(off(p,tangent,-.008),off(p,tangent,.008),accent,a*.68);}
   }
  }
  if(flags.field){
   // Larger flowing arcs leave the scan, but start at measured pavement/wall cells.
   // Use the existing integrated vector field as the path; CHOP lag and feedback bend it.
   const paths=s.paths.filter((p,j)=>j%4===e.kind%4).slice(0,Math.round(4+6*complexity));
   for(const [j,path] of paths.entries()){
    const seed=path.seed,a=env*(.35+.65*seed),front=smooth(u*1.9),phase=(age*(.14+.11*op.hold[0])+seed*.40)%1;
    const point=f=>{const x=clamp(f)*(path.p.length-1),i=Math.min(path.p.length-2,Math.floor(x)),p=lerp(path.p[i],path.p[i+1],x-i),w=Math.sin(Math.PI*clamp(f));return add(p,[w*.023*Math.sin(f*TAU+age*.75+seed*6),w*(op.fb[1]-.35)*.045,w*.017*Math.cos(f*TAU+age*.55)]);};
    let prev=point(0);for(let k=1;k<=70;k++){const x=k/70;if(x>front)break;const p=point(x),w=.11+.76*Math.exp(-Math.pow((x-phase)/.19,2));line(prev,p,col,a*w*.57);prev=p;}
    for(let k=0;k<Math.round(32+42*density*complexity);k++){
     const r=rand(j*191+k*43+s.id*53),x=(phase-r*.66+1)%1;if(x>front)continue;const p=point(x),a0=a*smooth(x/.06)*(1-smooth((x-.92)/.08))*(.24+.76*r);
     push(p,lerp(col,accent,r*r),a0,.50+r*1.1);if(r>.78&&x>.025)line(point(x-.019),p,col,a0*.65);if(Math.abs(p[0]-s.cx)<s.width*.33&&p[1]<s.gy-.08)central++;
    }
    if(front>.15){const p=point(front),n=unit(sub(p,point(Math.max(0,front-.04))));push(p,accent,a,1.6);if(j===0&&e.kind===1&&u>.4&&u<.6){ring(p,n,.014+.014*op.low[1],accent,a*.4,line,age,.55);rings++;}if(j%3===0)emit(p,col,a*.27,.19);}
   }
  }
  // Surface-derived combs and scan traces: growth follows the real patch, not circles.
  if(flags.wave){
   for(const [j,feature] of section.details.slice(0,2).entries()){
    const power=env*(.35+.65*op.env),phase=(age*.21+j*.37+op.acc[1]*.2)%1;
    const width=Math.max(.025,feature.hi[0]-feature.lo[0]);
    const trace=feature.patch.map(c=>({c,x:(dot(sub(c.p,feature.n.p),feature.u)-feature.lo[0])/width})).filter(q=>Math.abs(q.x-phase)<.18);
    for(const {c,x} of trace){const band=Math.exp(-Math.pow((x-phase)/.075,2)),p=off(c.p,c.normal,.021),a=power*band;
     push(p,lerp(col,ice,.5),a,.65+c.weight*.8);const tangent=unit(cross(c.normal,feature.u)),length=.012+.032*c.salience*op.low[1];
     line(off(p,tangent,-length),off(p,tangent,length),col,a*.42);
    }
    for(const chain of feature.paths||[]){
     const count=chain.length;if(count<4)continue;
     let prev=null;for(let i=0;i<count;i++){const c=chain[i],x=i/(count-1),p=off(c.p,c.normal,.027),a=power*Math.exp(-Math.pow((x-phase)/.23,2));
      if(prev)line(prev,p,col,a*.46);if(i%3===0)push(p,ice,a*.72,.9);prev=p;}
    }
   }
  }
  if(flags.bounds&&e.object&&u>.35&&u<.54&&measurements===0){
   const f=e.object,a=env*smooth((u-.35)/.05)*(1-smooth((u-.49)/.05)),lo=f.lo,hi=f.hi,xyz=(x,y,z)=>add(f.n.p,add(mul(f.u,x),add(mul(f.v,y),mul(f.normal,z+.025))));
   const corners=Array.from({length:8},(_,i)=>xyz(...lo.map((v,j)=>i&(1<<j)?hi[j]:v)));
   for(let i=0;i<8;i++)for(let j=0;j<3;j++)if(!(i&(1<<j))){const p=corners[i],q=corners[i|(1<<j)];line(p,lerp(p,q,.18),accent,a*.44);line(q,lerp(q,p,.18),accent,a*.44);}
   measurements++;
  }
 }
 return {active,central,branches,rings,crawlers,measurements};
}
export function compactScore(scene,dir){
 const events=scene.filamentEvents[dir].map(e=>({time:e.time,duration:e.duration,kind:e.kind,frequency:e.frequency,pan:e.pan,seed:e.seed,ch:e.ch.slice(),notes:e.treeNotes.slice().sort((a,b)=>b.strength-a.strength).slice(0,9).map(n=>({time:n.time,f:n.f,duration:n.duration,pan:n.pan,strength:n.strength,seed:n.seed}))}));
 return {duration:scene.D,events};
}
