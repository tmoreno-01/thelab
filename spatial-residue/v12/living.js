// Spatial Residue v11 / living topology.
// A weighted graph of measured Gaussian cells is the shared visual and musical score.
// Time is deterministic: seeking and exported frames reproduce the same growth.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,sm=x=>{x=clamp(x);return x*x*(3-2*x)},TAU=Math.PI*2;
const rand=n=>{const x=Math.sin(n*91.713+17.19)*43758.5453;return x-Math.floor(x)};
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),len=a=>Math.hypot(...a),unit=a=>mul(a,1/(len(a)||1)),dist=(a,b)=>len(sub(a,b)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],lerp=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t)),off=(p,n,k)=>add(p,mul(n,k));
const colors=[[.28,.94,.78],[1,.51,.19],[.70,.38,1],[.56,.97,.29],[.36,.64,1]],white=[.95,.97,1];
function grow(root,claimed){
 const seen=new Set([root]),front=[{c:root,parent:null,d:0,t:0}],nodes=[],edges=[];
 claimed.add(root);
 while(front.length&&nodes.length<140){
  front.sort((a,b)=>a.t-b.t);const node=front.shift();nodes.push(node);
  if(node.parent)edges.push(node);
  if(node.d>=18||node.t>2.8)continue;
  const choices=(node.c.neighbors||[]).filter(q=>!seen.has(q)&&!claimed.has(q)&&dist(q.p,root.p)<.72&&dot(q.normal,node.c.normal)>.30);
  const tangent=node.parent?unit(sub(node.c.p,node.parent.c.p)):null;
  choices.sort((a,b)=>rank(b)-rank(a));
  function rank(q){return .55*q.salience+.22*q.weight+(tangent?.23*dot(tangent,unit(sub(q.p,node.c.p))):0);}
  const count=node.d<2?3:node.c.salience>.34?3:node.d%3===0?2:1;
  for(const q of choices.slice(0,count)){seen.add(q);claimed.add(q);
   const length=dist(q.p,node.c.p),cost=length/(.20+.28*q.salience)+.026+.035*(1-dot(q.normal,node.c.normal));
   front.push({c:q,parent:node,d:node.d+1,t:node.t+cost});
  }
 }
 const parents=new Set(edges.map(e=>e.parent)),tips=edges.filter(e=>!parents.has(e));
 if(edges.length<5)return null;
 const maxT=Math.max(...edges.map(e=>e.t),.1);
 return {root,nodes,edges,tips,maxT};
}
function operators(frames){
 let lp=[0,0,0,0],hold=[0,0,0,0],acc=[0,0,0,0],fb=[0,0,0,0],last=[0,0,0,0],lastTrigger=-100;
 return frames.map((f,i)=>{
  if(i===0){lp=f.signal.slice();hold=lp.slice();last=lp.slice();}
  const low=f.signal.map((v,j)=>mix(lp[j],v,[.045,.10,.028,.15][j]));
  const band=f.signal.map((v,j)=>clamp(Math.abs(v-low[j])*4.5));
  const slope=low.map((v,j)=>clamp(Math.abs(v-last[j])*60*4));
  const logic=clamp(.36*low[0]+.24*low[1]+.25*band[1]+.15*slope[3]);
  const trigger=i-lastTrigger>37&&(logic>.45&&(logic-(i?fb[0]:0)>.025||slope[1]>.16)||i%137===0);
  if(trigger){lastTrigger=i;hold=low.slice();}
  acc=acc.map((v,j)=>clamp(v*.987+band[j]*.035+slope[j]*.018+(trigger?.07:0)));
  fb=fb.map((v,j)=>mix(v,low[j]*.65+hold[j]*.20+acc[j]*.15,.045));
  const delay=frames[Math.max(0,i-43)].signal;
  const env=Math.exp(-(i-lastTrigger)/95);
  last=lp;lp=low;
  return {low,band,slope,hold:hold.slice(),acc:acc.slice(),fb:fb.slice(),delay,env,trigger,logic};
 });
}
export function prepareLiving(scene){
 scene.living=scene.sections.map((section,i)=>{
  const claimed=new Set(),trees=[];
  for(const group of [section.ground,section.L,section.R]){
   const candidates=group.filter(c=>c.neighbors?.length).slice().sort((a,b)=>b.salience-a.salience);
   for(const c of candidates){if(trees.filter(t=>t.group===group).length>=3)break;if(claimed.has(c)||trees.some(t=>dist(t.root.p,c.p)<.12))continue;const tree=grow(c,claimed);if(tree){tree.group=group;trees.push(tree);}}
  }
  if(!trees.length)for(const b of section.branches){const tree=grow(b.root,claimed);if(tree)trees.push(tree);}
  return {section,trees};
 });
 scene.ops=scene.channels.map(operators);
 scene.lifeEvents=scene.events.map((events,dir)=>{
  const result=[];let previousBox=-20;
  for(const [i,e] of events.entries()){
   const source=scene.living.find(q=>q.section.id===e.section.id);if(!source)continue;
   const frame=scene.ops[dir][clamp(Math.round(e.time*60),0,scene.ops[dir].length-1)];
   const duration=e.duration*(.95+.25*frame.hold[0]),treeNotes=[];
   for(const [j,tree] of source.trees.entries()){
    const delay=j*.12+.18*rand(i*47+j),life=duration*.67;
    const terminal=tree.tips.slice().sort((a,b)=>b.c.salience-a.c.salience).slice(0,5);
    for(const [k,tip] of terminal.entries()){
     const u=tip.t/tree.maxT,at=e.time+delay+u*life,degree=[0,2,3,5,7,9,10,14][Math.min(7,Math.floor(tip.c.salience*5+tip.d*.14))];
     const base=e.frequency*(j%3===0?.5:1);
     treeNotes.push({time:at,f:base*2**(degree/12),duration:.38+tip.c.weight*.80,pan:clamp((tip.c.p[0]-e.section.cx)*1.8,-.85,.85),strength:.35+.65*tip.c.salience,seed:rand(i*379+j*77+k),node:tip});
    }
   }
   let object=null;
   if(e.time-previousBox>7&&i%3===1){
    object=scene.features.filter(f=>f.side!==2&&f.patch.length>=12&&Math.abs(f.n.p[2]-e.section.z)<.42&&f.hi[0]-f.lo[0]>.07&&f.hi[1]-f.lo[1]>.06&&f.hi[0]-f.lo[0]<.55&&f.hi[1]-f.lo[1]<.55).sort((a,b)=>b.score-a.score)[0]||null;
    if(object)previousBox=e.time;
   }
   result.push({...e,duration,source,treeNotes,object});
  }
  return result;
 });
 if(typeof window!=='undefined')Object.assign(window.spatialResidueState,{growthTrees:scene.living.reduce((a,s)=>a+s.trees.length,0),growthNotes:scene.lifeEvents[0].reduce((a,e)=>a+e.treeNotes.length,0),chopOperators:10});
}
export function drawLiving(scene,t,dir,density,depth,push,line,emit,flags){
 const op=scene.ops[dir][clamp(Math.round(t*60),0,scene.ops[dir].length-1)],complexity=flags.complexity;
 let branches=0,central=0,crawlers=0,shedding=0,measurements=0,activeGrowth=0;
 for(const e of scene.lifeEvents[dir]){
  const age=t-e.time,u=age/e.duration;if(u<0||u>=1)continue;
  const d=depth([e.section.cx,e.section.gy-.27,e.section.z]),visibility=sm((d-.18)/.42)*(1-sm((d-3.3)/1.3));
  const a=sm(u/.12)*(1-sm((u-.77)/.23))*visibility;if(a<.018)continue;
  const color=colors[e.kind],accent=lerp(color,white,.67),s=e.section;
  if(flags.growth){
   activeGrowth++;
   for(const [j,tree] of e.source.trees.entries()){
    const delay=j*.12+.18*rand(scene.lifeEvents[dir].indexOf(e)*47+j),life=e.duration*.67,clock=(age-delay)/life;
    if(clock<0)continue;
    const front=clamp(clock)*tree.maxT;
    for(const edge of tree.edges){
     if(edge.t>front+.08)continue;
     const parent=edge.parent,start=off(parent.c.p,parent.c.normal,.012),end=off(edge.c.p,edge.c.normal,.015);
     const p=lerp(start,end,clamp((front-parent.t)/Math.max(.001,edge.t-parent.t))),elapsed=front-edge.t;
     const transient=Math.exp(-Math.abs(elapsed)*3),weight=a*(.22+.68*transient)*(.6+.4*op.fb[1]);branches++;
     line(start,p,color,weight*.68);
     push(p,lerp(color,accent,transient),weight*.80,.48+.85*transient);
     // Flow along real parent-child edges, with delayed signals spreading through each bifurcation.
     const count=clamp(Math.round((2+7*complexity)*density),2,10);
     for(let k=0;k<count;k++){
      const seed=rand(edge.c.seed*10003+k*77+j),phase=(age*(.35+.2*op.hold[3])+seed)%1;
      const q=lerp(start,p,phase),w=weight*Math.sin(Math.PI*phase)*(.35+.65*seed);
      push(q,seed>.84?accent:color,w,.48+seed*.72);crawlers++;
      if(seed>.73&&phase>.09)line(lerp(start,p,phase-.09),q,color,w*.60);
     }
    }
    // A growth tip emits only after the measured traversal arrives. The very same onset
    // is used by the audio engine. Emissions are swept towards the inferred corridor.
    for(const note of e.treeNotes){
     if(!tree.tips.includes(note.node))continue;
     const dt=t-note.time;if(dt<0||dt>1.75)continue;
     const c=note.node.c,p=off(c.p,c.normal,.024),energy=a*Math.exp(-dt*1.55)*sm(dt/.07)*note.strength;
     emit(off(p,c.normal,.04),color,energy*.56,.13+.04*op.low[0]);
     for(let k=0;k<Math.round(24+42*complexity*density);k++){
      const r=rand(note.seed*995+k*41),lag=r*.40,life=clamp((dt-lag)/1.22);if(dt<lag||life>=1)continue;
      const toward=unit([s.cx-p[0],s.gy-.32-p[1],(r-.5)*.25]),tangent=unit(cross(c.normal,Math.abs(c.normal[1])>.8?[0,0,1]:[0,1,0]));
      const speed=.10+.19*op.low[0],curl=Math.sin(life*Math.PI*2+r*TAU)*.034*life;
      const q=add(p,add(mul(c.normal,life*.065),add(mul(toward,life*speed),mul(tangent,curl))));
      const w=energy*Math.sin(life*Math.PI)*(.45+.55*r);
      push(q,lerp(color,accent,r*r),w,.6+r*1.15);shedding++;if(Math.abs(q[0]-s.cx)<s.width*.33)central++;
      if(r>.68)line(lerp(p,q,.91),q,accent,w*.7);
     }
    }
   }
  }
  // Signal history becomes short sweeping iso-contours over measured cells, not HUD plots.
  if(flags.wave&&e.kind%2===0){
   const f=scene.features.filter(f=>Math.abs(f.n.p[2]-s.z)<.3).sort((a,b)=>b.score-a.score)[0];
   if(f?.trace?.length){
    const phase=(age*.25+op.acc[1]*.4)%1;
    for(const q of f.trace){const band=Math.exp(-Math.pow((q.g-phase)/(.07+.07*op.band[1]),2));if(band<.05)continue;
     const p=off(q.c.p,q.c.normal,.02+band*.018),w=a*band*(.35+.65*op.env);
     push(p,accent,w,.8+band*.8);const v=unit(cross(q.c.normal,f.u));line(off(p,v,-.013),off(p,v,.013),color,w*.60);
    }
   }
  }
  // Rare covariance-oriented measurement envelopes on compact measured features.
  if(flags.bounds&&e.object&&u>.31&&u<.58&&measurements===0){
   const f=e.object,w=a*sm((u-.31)/.05)*(1-sm((u-.53)/.05)),lo=f.lo,hi=f.hi;
   const xyz=(x,y,z)=>add(f.n.p,add(mul(f.u,x),add(mul(f.v,y),mul(f.normal,z+.025))));
   const corners=Array.from({length:8},(_,i)=>xyz(...lo.map((v,j)=>i&(1<<j)?hi[j]:v)));
   for(let i=0;i<8;i++)for(let j=0;j<3;j++){if(i&(1<<j))continue;const p=corners[i],q=corners[i|(1<<j)];line(p,lerp(p,q,.21),accent,w*.78);line(q,lerp(q,p,.21),accent,w*.78);if(j!==2)line(p,q,color,w*.16);}
   const y=mix(lo[1],hi[1],clamp((u-.31)/.27)),z=hi[2],p=xyz(lo[0],y,z),q=xyz(hi[0],y,z);
   line(p,q,white,w*.72);for(const cell of f.patch){if(Math.abs(dot(sub(cell.p,f.n.p),f.v)-y)<.035)push(off(cell.p,cell.normal,.018),color,w,.85);}
   measurements++;
  }
 }
 return {branches,central,crawlers,shedding,measurements,activeGrowth};
}
export function mixLivingScore(scene,dir,samples,base){
 const {rate,l,r}=base,n=l.length;for(let i=0;i<n;i++){l[i]*=.49;r[i]*=.49;}
 const read=(s,pos)=>{const b=s.data,x=((pos%b.length)+b.length)%b.length,i=Math.floor(x);return mix(b[i],b[(i+1)%b.length],x-i);};
 for(const [j,e] of scene.lifeEvents[dir].entries()){
  const sample=samples.length?samples[j%samples.length]:null;
  // Branch arrivals excite resonant prepared-metal and glass-like voices; source grains
  // are cut from actual urban recordings, and each voice inherits local curvature and density.
  for(const note of e.treeNotes){
   const start=Math.max(0,Math.round(note.time*rate)),end=Math.min(n,Math.round((note.time+note.duration+1.2)*rate));
   if(end<=start)continue;
   const f=note.f,seed=note.seed,pan=note.pan,lg=Math.sqrt((1-pan)*.5),rg=Math.sqrt((1+pan)*.5);
   const ratios=[1,1.501,2.007,2.72+note.strength*.23],phase=ratios.map(()=>0),mem1=ratios.map(()=>0),mem2=ratios.map(()=>0),decay=.9991+note.strength*.00065,coefs=ratios.map(k=>2*Math.cos(TAU*f*k/rate)*decay);
   let rng=Math.floor(seed*4294967295)>>>0,lp=0;
   for(let i=start;i<end;i++){
    const t=i/rate-note.time,env=sm(t/.025)*Math.exp(-t/(.18+note.duration*.52));if(t<0)continue;
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;const noise=rng/4294967296*2-1;
    const raw=sample?read(sample,seed*sample.data.length+t*sample.rate*(seed>.5?.59:-.72)):noise*.10;
    lp+=.08*(raw-lp);const excitation=(raw-lp)*Math.exp(-t*13)*.0012;
    let modal=0;
    for(let k=0;k<ratios.length;k++){const yn=coefs[k]*mem1[k]-decay*decay*mem2[k]+excitation;mem2[k]=mem1[k];mem1[k]=yn;phase[k]+=TAU*f*ratios[k]*(1+.0015*Math.sin(t*2+seed*6))/rate;modal+=Math.tanh(yn)*(.5/(k+1));}
    const harmonic=(Math.sin(phase[0]+.6*Math.exp(-t*4)*Math.sin(phase[2]))*.55+Math.sin(phase[1])*.22+Math.sin(phase[3])*.09)*.016;
    const grainWindow=Math.sin(Math.PI*clamp(t/.24))**2;
    const value=(modal*.11+harmonic*env+(raw-lp*.8)*grainWindow*.023)*note.strength;
    l[i]+=value*lg;r[i]+=value*rg;
    const delay=i+Math.round((.21+seed*.19)*rate);if(delay<n){l[delay]+=value*rg*.20;r[delay]+=value*lg*.20;}
   }
  }
 }
 // Additional long, stereo stretched environmental textures, using slow moving read heads
 // driven by held and accumulated CHOP values. Overlap-add, no hard grain boundaries.
 if(samples.length){
  for(let t=0,j=0;t<scene.D;t+=.38,j++){
   const op=scene.ops[dir][Math.min(scene.ops[dir].length-1,Math.round(t*60))],sample=samples[j%samples.length],seed=rand(j*79+9),dur=.72+op.hold[0]*1.15;
   const start=Math.round(t*rate),length=Math.round(dur*rate),offset=(seed*.6+op.acc[1]*.25)*sample.data.length,speed=(seed>.77?-1:1)*(.20+.25*op.hold[3]),pan=(seed-.5)*1.45;
   let lp=0;
   for(let k=0;k<length&&start+k<n;k++){const raw=read(sample,offset+k*speed*sample.rate/rate);lp+=.012*(raw-lp);const win=Math.sin(Math.PI*k/length)**2,v=(lp*.72+raw*.28)*win*(.018+.025*op.fb[0]);l[start+k]+=v*Math.sqrt((1-pan)*.5);r[start+k]+=v*Math.sqrt((1+pan)*.5);}
  }
 }
 // Cross-feedback reverb with damped delay lines, followed by a soft master limiter.
 const dl=[.127,.193,.283,.397].map(x=>Math.round(x*rate)),memory=dl.map(x=>new Float32Array(x)),heads=[0,0,0,0],lp=[0,0,0,0];
 let peak=0;for(let i=0;i<n;i++){const a=l[i],b=r[i],o=memory.map((m,j)=>m[heads[j]]),mean=(o[0]+o[1]+o[2]+o[3])*.5;
  for(let j=0;j<4;j++){lp[j]=.71*lp[j]+.29*(o[j]-mean);memory[j][heads[j]]=(j%2?a:b)*.17+lp[j]*.84;heads[j]=(heads[j]+1)%dl[j];}
  const fade=sm(i/rate/.8)*(1-sm((i/rate-scene.D+2.8)/2.8));
  l[i]=Math.tanh((a+.38*o[0]+.24*o[2])*1.7)*fade;r[i]=Math.tanh((b+.38*o[1]+.24*o[3])*1.7)*fade;peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
 }
 const gain=peak>.0001?Math.min(2.5,.84/peak):1;for(let i=0;i<n;i++){l[i]*=gain;r[i]*=gain;}
 return {rate,l,r};
}
