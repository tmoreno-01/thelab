function reserveRegions(data,amount,count,rand){
 const n=data.length/15,bySource=new Map(),ids=new Int32Array(n);ids.fill(-1);
 if(amount<=.005||n<100)return {ids,count:0,mass:0};
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 for(let i=0;i<n;i++){const s=data[i*15+14]|0;if(!bySource.has(s))bySource.set(s,[]);bySource.get(s).push(i);}
 const regions=[];
 for(const [src,list] of bySource){
  const parts=[list],goal=Math.max(5,Math.min(16,Math.ceil(count/Math.max(1,bySource.size)/Math.max(.12,amount))));
  while(parts.length<goal){
   parts.sort((a,b)=>b.length-a.length);const part=parts.shift();if(part.length<64){parts.unshift(part);break;}
   const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
   for(const i of part)for(let k=0;k<3;k++){const v=data[i*15+k];lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);}
   let axis=0;for(let k=1;k<3;k++)if(hi[k]-lo[k]>hi[axis]-lo[axis])axis=k;
   part.sort((i,j)=>data[i*15+axis]-data[j*15+axis]);const mid=Math.floor(part.length*(.43+rand()*.14));parts.push(part.slice(0,mid),part.slice(mid));
  }
  for(const indices of parts){
   if(indices.length<32)continue;
   const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];let lum=0,lum2=0,ch=0,ch2=0,sc=0,sc2=0;
   for(const i of indices){const k=i*15,p=[data[k],data[k+1],data[k+2]],c=[data[k+3],data[k+4],data[k+5]],l=.2126*c[0]+.7152*c[1]+.0722*c[2],cc=Math.max(...c)-Math.min(...c),ss=(data[k+7]+data[k+8]+data[k+9])/3;
    for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],p[j]);hi[j]=Math.max(hi[j],p[j]);}lum+=l;lum2+=l*l;ch+=cc;ch2+=cc*cc;sc+=ss;sc2+=ss*ss;
   }
   const m=indices.length,lv=Math.sqrt(Math.max(0,lum2/m-(lum/m)**2)),cv=Math.sqrt(Math.max(0,ch2/m-(ch/m)**2)),sv=Math.sqrt(Math.max(0,sc2/m-(sc/m)**2));
   const ex=hi.map((v,j)=>Math.max(1e-4,v-lo[j])).sort((x,y)=>x-y),shape=Math.log2((ex[2]+.025)/(ex[0]+.025));
   const interest=.72+Math.min(1.15,lv*4.2)+Math.min(.72,cv*2.2)+Math.min(.48,sv*2.4)+Math.min(.58,shape*.18);
   regions.push({src,indices,center:lo.map((v,j)=>(v+hi[j])*.5),score:Math.pow(m,.88)*interest});
  }
 }
 regions.sort((x,y)=>y.score-x.score);let mass=0,selected=0;const seen=new Set(),chosen=[];
 while(regions.length&&selected<count&&(mass<n*amount||selected<Math.min(2,count))){
  let best=0,bestScore=-Infinity;
  for(let i=0;i<regions.length;i++){const r=regions[i],same=chosen.filter(q=>q.src===r.src);let novelty=1.12;
   if(same.length){let near=Infinity;for(const q of same)near=Math.min(near,Math.hypot(r.center[0]-q.center[0],r.center[1]-q.center[1],r.center[2]-q.center[2]));novelty=clamp(near/.72,.22,1.25);}
   const score=r.score*(seen.has(r.src)?1:1.22)*(.52+.68*novelty)*(1+rand()*.08);if(score>bestScore){bestScore=score;best=i;}
  }
  const r=regions.splice(best,1)[0];chosen.push(r);seen.add(r.src);for(const j of r.indices)ids[j]=selected;mass+=r.indices.length;selected++;
 }
 return {ids,count:selected,mass};
}
function regroup(data,o){
 const n=data.length/15,mode=o.mode,seed=o.seed>>>0;
 let rs=(seed^0x9e3779b9)>>>0||1;
 const rand=()=>{rs^=rs<<13;rs^=rs>>>17;rs^=rs<<5;return (rs>>>0)/4294967296};
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const grid=Math.max(4,Math.round(o.grid)),maxMembers=Math.max(8,Math.round(o.members)),retention=clamp(o.retention??0,0,1);
 const dims=mode===7?[Math.max(2,Math.round(grid*.40)),Math.max(2,Math.round(grid*.40)),Math.max(2,Math.round(grid*.40))]:mode===8?[Math.max(3,Math.round(grid*.65)),Math.max(3,Math.round(grid*.65)),Math.max(3,Math.round(grid*.65))]:mode===9?[Math.max(2,Math.round(grid*.16)),grid,Math.max(2,Math.round(grid*.30))]:mode===4?[Math.max(3,Math.round(grid*.24)),grid,Math.max(3,Math.round(grid*.24))]:mode===5?[grid,Math.max(3,Math.round(grid*.11)),Math.max(3,Math.round(grid*.35))]:[grid,grid,grid];
 const shift=[rand()-.5,rand()-.5,rand()-.5],axes=rand()<.5?[0,1,2]:[2,1,0];
 const macro=reserveRegions(data,o.macroReserve??.48,Math.max(1,Math.min(6,Math.round(o.macroCount??4))),rand);
 const keys=new Uint32Array(n),order=new Uint32Array(n);
 for(let i=0;i<n;i++){const k=i*15;let key=0;for(let j=0;j<3;j++){const dim=dims[j],coord=(data[k+axes[j]]+1.12)/2.24*dim+shift[j];key=key*dim+clamp(Math.floor(coord),0,dim-1)}keys[i]=macro.ids[i]>=0?0x40000000+macro.ids[i]:key+(data[k+14]|0)*dims[0]*dims[1]*dims[2];order[i]=i;}
 order.sort((a,b)=>keys[a]-keys[b]||a-b);
 const patches=[];
 for(let i=0;i<n;){
   const u=rand(),variation=o.diversity;
   let target=Math.round(maxMembers*Math.exp((u-.5)*variation*2.1));
   if(mode===8)target=Math.round(target*.42+maxMembers*(.58*(.72+rand()*.62)));
   if(mode===1&&u>.85)target=Math.round(maxMembers*(3+rand()*5));
   const isMacro=keys[order[i]]>=0x40000000;
   target=isMacro?n:clamp(target,8,mode>=7?32768:2048);
   let end=i+1;while(end<n&&keys[order[end]]===keys[order[i]]&&end-i<target)end++;
   const mass=end-i,p=[0,0,0],c=[0,0,0];let radius=0;
   for(let j=i;j<end;j++){const k=order[j]*15;for(let a=0;a<3;a++){p[a]+=data[k+a]/mass;c[a]+=data[k+3+a]/mass;}}
   for(let j=i;j<end;j++){const k=order[j]*15,sc=Math.min(.04,Math.max(data[k+7],data[k+8],data[k+9]));radius=Math.max(radius,Math.hypot(data[k]-p[0],data[k+1]-p[1],data[k+2]-p[2])+sc*1.8);}
   const chroma=Math.max(...c)-Math.min(...c),luma=.2126*c[0]+.7152*c[1]+.0722*c[2];
   let bias=0;
   if(o.bias===1)bias=clamp(p[1],-1,1);
   if(o.bias===2)bias=clamp(-p[1],-1,1);
   if(o.bias===3)bias=chroma*2-1;
   if(o.bias===4)bias=2*luma-1;
   if(o.bias===5)bias=1-2*luma;
   if(o.bias===6)bias=clamp(Math.hypot(...p)-.55,-1,1);
   if(o.bias===7)bias=clamp(Math.log2(mass/Math.max(1,maxMembers))*.4,-1,1);
   patches.push({start:i,end,p,c,mass,radius:Math.max(radius,1e-6),key:keys[order[i]],src:data[order[i]*15+14]|0,macro:isMacro,weight:Math.exp(bias*o.emphasis*1.25),rand:rand()});
   i=end;
 }
 // Sorted buckets bring together similar materials; cross-source pairing uses shuffled patches.
 const macroPatches=patches.filter(p=>p.macro);let pool=patches.filter(p=>!p.macro);
 if(mode===3)pool.sort((a,b)=>{const bin=p=>Math.floor(p.c[0]*5)*36+Math.floor(p.c[1]*5)*6+Math.floor(p.c[2]*5);return bin(a)-bin(b)||a.rand-b.rand});
 else if(mode===7||mode===8||mode===9)pool.sort((a,b)=>a.key-b.key||a.start-b.start);
 else if(mode===4)pool.sort((a,b)=>Math.floor(a.p[1]*8)-Math.floor(b.p[1]*8)||a.rand-b.rand);
 else for(let i=pool.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
 // Preserve real neighbourhoods per source. A separate interleaved cohort is eligible for cross-scan grafts.
 const fusion=clamp(o.fusion??0,0,1),scanCount=new Set(patches.map(p=>p.src)).size;
 let crossStart=Infinity;
 if(scanCount>1){
   const local=[],crossBuckets=new Map();
   for(const p of pool){if(rand()<fusion*.68){if(!crossBuckets.has(p.src))crossBuckets.set(p.src,[]);crossBuckets.get(p.src).push(p);}else local.push(p);}
   local.sort((a,b)=>a.src-b.src);
   const bins=[...crossBuckets.values()];for(const bin of bins)for(let i=bin.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[bin[i],bin[j]]=[bin[j],bin[i]];}
   const mixed=[];while(bins.length){for(let i=bins.length-1;i>=0;i--){mixed.push(bins[i].pop());if(!bins[i].length)bins.splice(i,1);}}
   crossStart=local.length;pool=local.concat(mixed);
 }
 pool=macroPatches.concat(pool);if(Number.isFinite(crossStart))crossStart+=macroPatches.length;
 const groups=[];let hybrids=0,mergedPatches=0,maxGroup=0,intact=0,crossGroups=0;
 const merge=clamp(o.merge,0,1),locality=clamp(o.locality,0,1);
 for(let i=0;i<pool.length;){
   const probability=mode===0?merge*.42:mode===1?merge*.7:mode===7?merge*.6:merge;
   let howMany=rand()<probability?Math.min(pool.length-i,2+Math.floor(rand()*(1+merge*(mode>=7?24:8)))):1;
   // Do not join widely separated neighbourhoods just because their flattened grid keys are adjacent.
   if(i>=crossStart){howMany=Math.min(pool.length-i,2+Math.floor(rand()*(2+fusion*4)));}else{howMany=Math.min(howMany,crossStart-i);for(let j=1;j<howMany;j++)if(pool[i+j].src!==pool[i].src){howMany=j;break;}}
   if(i<crossStart&&mode>=7&&retention>.3){const p=pool[i];for(let j=1;j<howMany;j++){const q=pool[i+j];if(Math.hypot(q.p[0]-p.p[0],q.p[1]-p.p[1],q.p[2]-p.p[2])>Math.max(3.8/grid,(p.radius+q.radius)*1.85)){howMany=j;break;}}}
   if(i<macroPatches.length)howMany=1;
   const parts=pool.slice(i,i+howMany);i+=howMany;
   const mass=parts.reduce((s,p)=>s+p.mass,0),center=[0,0,0];let radius=0,weight=0;
   for(const p of parts){for(let a=0;a<3;a++)center[a]+=p.p[a]*p.mass/mass;weight+=p.weight*p.mass/mass;}
   const hybrid=parts.length>1;
   const crossScan=new Set(parts.map(p=>p.src)).size>1;if(crossScan)crossGroups++;
   const isMacro=parts[0].macro;
   const coherent=isMacro||!crossScan&&(mode===7||(mode===8&&rand()<.70+.25*retention)||(mode===9&&rand()<.42+.45*retention));
   if(coherent)intact++;
   if(hybrid&&!coherent){hybrids++;mergedPatches+=parts.length;}
   const largest=Math.max(...parts.map(p=>p.radius));
   for(let j=0;j<parts.length;j++){
     const p=parts[j];
     let q=[0,0,0,1],offset=[0,0,0],scale=1;
     if(coherent){offset=p.p.map((x,a)=>x-center[a]);if(isMacro){const vv=[0,0,0];for(let j=p.start;j<p.end;j++){const k=order[j]*15;for(let a=0;a<3;a++){const d=data[k+a]-center[a];vv[a]+=d*d;}}const least=vv.indexOf(Math.min(...vv));if(least===0)q=[0,Math.SQRT1_2,0,Math.SQRT1_2];else if(least===1)q=[Math.SQRT1_2,0,0,Math.SQRT1_2];}}
     else if(hybrid){
       // Recenter each source patch, retaining its internal arrangement; fuse transformed patches around one centroid.
       const angle=(rand()-.5)*Math.PI*2*(1-locality*.8),ax=rand()-.5,ay=rand()-.5,az=rand()-.5,an=Math.hypot(ax,ay,az)||1,s=Math.sin(angle*.5)/an;
       q=[ax*s,ay*s,az*s,Math.cos(angle*.5)];
       scale=clamp(Math.exp((rand()-.5)*o.diversity*2.7)*Math.pow(largest/p.radius,.28),.18,5.5);
       const a=j*2.399963+rand()*.8,spread=largest*(.28+o.separation*1.9)*Math.sqrt(j/Math.max(1,parts.length-1));
       offset=[Math.cos(a)*spread,Math.sin(a)*spread,(rand()-.5)*spread*.6];
       if(j===0)offset=[0,0,0];
       if(mode===5)offset=[(j-(parts.length-1)*.5)*largest*(.3+o.separation),Math.sin(a)*largest*.23,0];
       if(mode===6)offset=offset.map((x,a)=>x*(1-locality*.35)+(p.p[a]-center[a])*locality*.22);
     }
     p.transform={q,offset,scale};
     radius=Math.max(radius,Math.hypot(...offset)+p.radius*scale);
   }
   groups.push({parts,mass,center,radius:Math.max(radius,1e-6),weight,coherent,macro:isMacro});maxGroup=Math.max(maxGroup,mass);
 }
 for(let i=groups.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[groups[i],groups[j]]=[groups[j],groups[i]];}
 // Largest structures get stable low IDs and are composited last, over the smaller shards.
 const score=g=>(g.macro?n*10:0)+g.mass*(1+retention*(g.coherent?1.8:0));
 const ranked=groups.slice().sort((a,b)=>score(b)-score(a)),heroes=ranked.slice(0,Math.min(16,ranked.length));
 const heroSet=new Set(heroes),ordered=heroes.concat(groups.filter(g=>!heroSet.has(g)));
 const out=new Float32Array(n*31);let at=0;
 for(let id=ordered.length-1;id>=0;id--){
   const g=ordered[id];
   for(const p of g.parts){
     const {q,offset,scale}=p.transform,[qx,qy,qz,qw]=q;
     for(let j=p.start;j<p.end;j++){
       const k=order[j]*15,x=(data[k]-p.p[0])*scale,y=(data[k+1]-p.p[1])*scale,z=(data[k+2]-p.p[2])*scale;
       const tx=2*(qy*z-qz*y),ty=2*(qz*x-qx*z),tz=2*(qx*y-qy*x);
       out.set(data.subarray(k,k+14),at);
       out[at+14]=g.center[0];out[at+15]=g.center[1];out[at+16]=g.center[2];out[at+17]=g.radius;out[at+18]=id;out[at+19]=g.mass;
       out[at+20]=x+qw*tx+qy*tz-qz*ty+offset[0];out[at+21]=y+qw*ty+qz*tx-qx*tz+offset[1];out[at+22]=z+qw*tz+qx*ty-qy*tx+offset[2];out[at+23]=scale;
       out[at+24]=qx;out[at+25]=qy;out[at+26]=qz;out[at+27]=qw;out[at+28]=g.macro?-1:g.coherent?-g.weight:g.weight;
       out[at+29]=data[k+14];out[at+30]=g.macro?1:0;at+=31;
     }
   }
 }
 if(at!==out.length)throw Error('Regrouping lost source records');
 const totalTop=ranked.slice(0,Math.min(12,ranked.length)).reduce((s,g)=>s+g.mass,0),coherentMass=groups.reduce((s,g)=>s+(g.coherent?g.mass:0),0),coherentTop=ranked.slice(0,Math.min(12,ranked.length)).filter(g=>g.coherent).length,medium=groups.filter(g=>g.mass>=Math.max(8,n*.002)&&g.mass<n*.035).length;return {data:out,count:n,groups:groups.length,patches:patches.length,hybrids,mergedPatches,maxGroup,intact,coherentShare:coherentMass/Math.max(1,n),coherentTop,medium,crossGroups,macroCount:macro.count,macroShare:macro.mass/Math.max(1,n),topShare:totalTop/Math.max(1,n)};
}
function mosaicFragments(source,seed=73){
 const n=source.length/15;let sourceCount=1;for(let i=0;i<n;i++)sourceCount=Math.max(sourceCount,(source[i*15+14]|0)+1);
 const budget=Math.min(Math.floor(n*.14),260000),grid=sourceCount>=8?8:sourceCount>=4?9:sourceCount>=2?10:12,order=new Uint32Array(budget),keys=new Uint32Array(budget);
 let x=(seed^0x4a39b70d)>>>0||1;const rand=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296},clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 for(let i=0;i<budget;i++){const start=Math.floor(i*n/budget),end=Math.floor((i+1)*n/budget),idx=start+Math.floor(rand()*Math.max(1,end-start)),k=idx*15;let key=0;for(let j=0;j<3;j++)key=key*grid+clamp(Math.floor((source[k+j]+1.12)/2.24*grid),0,grid-1);order[i]=idx;keys[i]=key+(source[k+14]|0)*grid*grid*grid;}
 const sorted=Uint32Array.from({length:budget},(_,i)=>i);sorted.sort((x,y)=>keys[x]-keys[y]||order[x]-order[y]);const patches=[];
 for(let i=0;i<budget;){const target=96+Math.floor(rand()*164);let end=i+1;while(end<budget&&keys[sorted[end]]===keys[sorted[i]]&&end-i<target)end++;const mass=end-i,p=[0,0,0];let radius=0;
  for(let j=i;j<end;j++){const k=order[sorted[j]]*15;for(let a=0;a<3;a++)p[a]+=source[k+a]/mass;}
  for(let j=i;j<end;j++){const k=order[sorted[j]]*15,sc=Math.min(.04,Math.max(source[k+7],source[k+8],source[k+9]));radius=Math.max(radius,Math.hypot(source[k]-p[0],source[k+1]-p[1],source[k+2]-p[2])+sc*1.7);}
  patches.push({i,end,p,r:Math.max(radius,1e-6),mass});i=end;
 }
 for(let i=patches.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[patches[i],patches[j]]=[patches[j],patches[i]];}
 const rich=patches.filter(p=>p.mass>=24),small=patches.filter(p=>p.mass<24),chosen=rich.concat(small).slice(0,Math.min(1600,patches.length));
 for(let i=chosen.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[chosen[i],chosen[j]]=[chosen[j],chosen[i]];}
 for(const patch of chosen){let rr=0,gg=0,bb=0;for(let j=patch.i;j<patch.end;j++){const k=order[sorted[j]]*15;rr+=source[k+3];gg+=source[k+4];bb+=source[k+5];}rr/=patch.mass;gg/=patch.mass;bb/=patch.mass;const hue=Math.atan2(Math.sqrt(3)*(gg-bb),2*rr-gg-bb);patch.colourKey=Math.floor((hue+Math.PI)/(.65))*.25+(rr+gg+bb)/3;}
 const mid=Math.ceil(chosen.length/2);for(const [lo,hi] of [[0,mid],[mid,chosen.length]]){const part=chosen.slice(lo,hi).sort((a,b)=>a.colourKey-b.colourKey);for(let j=0;j<part.length;j++)chosen[lo+j]=part[j];}
 const count=chosen.reduce((s,p)=>s+p.mass,0),out=new Float32Array(count*21),selected=new Uint8Array(n);let at=0;
 for(let id=0;id<chosen.length;id++){const g=chosen[id];for(let j=g.i;j<g.end;j++){const k=order[sorted[j]]*15;selected[k/15]=1;out.set(source.subarray(k,k+14),at);out[at+14]=g.p[0];out[at+15]=g.p[1];out[at+16]=g.p[2];out[at+17]=g.r;out[at+18]=id;out[at+19]=g.mass;out[at+20]=source[k+14];at+=21;}}
 return {data:out,count,groups:chosen.length,selected};
}
function splitSource(data,seed){const coverage=mosaicFragments(data,seed),remaining=new Float32Array((data.length/15-coverage.count)*15);let at=0;for(let i=0;i<coverage.selected.length;i++)if(!coverage.selected[i]){remaining.set(data.subarray(i*15,i*15+15),at);at+=15;}if(at!==remaining.length)throw Error('Source split mismatch');delete coverage.selected;return {coverage,remaining};}
function qualityMetric(g,retention=0){const share=g.maxGroup/Math.max(1,g.count);const scale=.24*Math.min(1,g.groups/48)+.20*Math.min(1,g.medium/18)+.20*Math.min(1,share/.035)+.16*Math.min(1,g.topShare/.24)+.20*(1-Math.min(1,Math.max(0,share-.30)/.45));const structure=.55*Math.min(1,g.coherentShare/.72)+.45*Math.min(1,g.coherentTop/5);return scale*(1-retention*.45)+structure*retention*.45;}
let source=null;
self.onmessage=e=>{const {id,data,options}=e.data;try{let coverage=null;if(data){const split=splitSource(data,options.seed);source=split.remaining;coverage=split.coverage;}if(!source)throw Error('No cached source');let result=regroup(source,options);if(options.quality>.6&&qualityMetric(result,options.retention)<.72){const alternate=regroup(source,{...options,grid:Math.max(4,Math.round(options.grid*(result.groups<20?1.5:.65))),members:Math.min(24000,Math.round(options.members*(result.groups<20?.7:1.5))),seed:options.seed^0x35a79});if(qualityMetric(alternate,options.retention)>qualityMetric(result,options.retention))result=alternate;}result.geometryScore=qualityMetric(result,options.retention);if(coverage)result.coverage=coverage;const transfer=[result.data.buffer];if(result.coverage)transfer.push(result.coverage.data.buffer);self.postMessage({id,result},transfer)}catch(error){self.postMessage({id,error:error.message})}};
