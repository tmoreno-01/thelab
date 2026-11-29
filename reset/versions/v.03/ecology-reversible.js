/* RESET v.03 — original digital ecology. No external dependencies. */
(function(root){
'use strict';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
function createEcology({width,height,owners,conduct,regionCount,mode,random,initialSeed}){
 const N=width*height,R=random,valid=[],neighbors=new Int32Array(N*4);neighbors.fill(-1);
 const food=new Float32Array(N),signal=new Float32Array(N),signalNext=new Float32Array(N),visits=new Float32Array(N),occ=new Int32Array(N);
 const profile=[{capacity:.045,mutation:.19,share:1.1,metabolism:.95},{capacity:.06,mutation:.24,share:1.35,metabolism:1},{capacity:.075,mutation:.30,share:1,metabolism:1.1}][mode];
 for(let k=0;k<N;k++)if(owners[k]>=0){valid.push(k);food[k]=.45+R()*.45;let x=k%width,y=k/width|0;for(const [d,z] of [[0,x<width-1?k+1:-1],[1,x>0?k-1:-1],[2,y<height-1?k+width:-1],[3,y>0?k-width:-1]])if(z>=0&&owners[z]>=0)neighbors[k*4+d]=z;}
 if(!valid.length)throw Error('Ecology needs owned cells');
 const cap=Math.min(valid.length,Math.max(16,Math.min(1600,Math.floor(valid.length*profile.capacity)))),agents=new Map(),lineages=new Map(),regionActivity=new Float32Array(regionCount),contacts=new Float32Array(regionCount),pixelData=new Uint8Array(N*4);
 let serial=0,genomeSerial=0,steps=0,clock=0,immigrationClock=0;const stats={births:0,deaths:0,mutatedBirths:0,crossBirths:0,crossings:0,shares:0,sharedEnergy:0,learningUpdates:0,immigrants:0,founders:0,peakPopulation:0,maxGeneration:0,genomesCreated:0,selectionDeaths:0,contactEvents:0,energyHarvested:0,energySpent:0,geneticDistance:0,moduleGains:0,moduleLosses:0,feedbackMoves:0,feedbackCrossings:0};
 function genome(parent=null){
  const g=parent?parent.g.slice():new Float32Array(56);let changed=0,dist=0,modules=parent?parent.modules:1+Math.floor(R()*7);
  if(!parent){for(let i=0;i<g.length;i++)g[i]=R()*2-1;g[0]=.35+R()*.65;g[1]=.2+R()*.65;}
  else for(let i=0;i<g.length;i++)if(R()<clamp(profile.mutation*(1+parent.g[41]*.65),.04,.55)){let old=g[i];g[i]=clamp(old+(R()+R()-1)*(.72+parent.g[42]*.48),-1,1);if(g[i]!==old){changed++;dist+=Math.abs(g[i]-old);}}
  if(parent&&!changed&&R()<.3){const i=Math.floor(R()*g.length),old=g[i];g[i]=clamp(old+(R()<.5?-.12:.12),-1,1);changed=g[i]!==old?1:0;dist=Math.abs(g[i]-old);}
  if(parent){const before=modules;for(let bit=0;bit<3;bit++){if(R()<clamp(.10+g[41]*.045,.04,.18))modules^=1<<bit;}if((modules&~before)!==0)stats.moduleGains++;if((before&~modules)!==0)stats.moduleLosses++;}
  const id=++genomeSerial;stats.genomesCreated++;if(parent&&changed){stats.mutatedBirths++;stats.geneticDistance+=dist;}
  return {id,g,modules,root:parent?parent.root:id,generation:parent?parent.generation+1:0,parent:parent?parent.genomeId:0};
 }
 function add(k,energy,parent=null,immigrant=false){
  if(k<0||occ[k]||agents.size>=cap)return null;
  const v=genome(parent),a={id:++serial,k,energy,g:v.g,modules:v.modules,genomeId:v.id,root:v.root,generation:v.generation,parent:v.parent,age:0,dir:Math.floor(R()*4),memory:new Float32Array(4),cooldown:parent?2:0,phase:R(),output:0,success:0};
  agents.set(a.id,a);occ[k]=a.id;lineages.set(a.root,(lineages.get(a.root)||0)+1);
  if(parent){stats.births++;if(owners[k]!==owners[parent.k])stats.crossBirths++;}else if(immigrant)stats.immigrants++;else stats.founders++;
  stats.maxGeneration=Math.max(stats.maxGeneration,a.generation);return a;
 }
 function die(a){occ[a.k]=0;agents.delete(a.id);const n=(lineages.get(a.root)||1)-1;if(n)lineages.set(a.root,n);else lineages.delete(a.root);food[a.k]=clamp(food[a.k]+Math.max(0,a.energy)*.25);stats.deaths++;if(a.energy<=.025)stats.selectionDeaths++;}
 // Distributed founders. Reproduction is not an animation timer: it
 // requires local space and acquired resources and transfers parent energy.
 const byRegion=Array.from({length:regionCount},()=>[]);for(const k of valid)byRegion[owners[k]].push(k);
 for(const cells of byRegion){if(!cells.length)continue;let n=Math.max(1,Math.round(cap*.24*cells.length/valid.length));for(let j=0;j<n;j++){const k=cells[Math.floor(R()*cells.length)];add(k,.55+R()*.28);}}
 while(agents.size<Math.min(cap,Math.ceil(cap*.24))){add(valid[Math.floor(R()*valid.length)],.7);}
 function features(a,z,d){const here=owners[a.k],there=owners[z],same=occ[z]?agents.get(occ[z]):null;let adjacent=0,kin=0;
  for(let j=0;j<4;j++){const t=neighbors[z*4+j];if(t<0||!occ[t])continue;adjacent++;if(agents.get(occ[t])?.root===a.root)kin++;}
  return [food[z]-food[a.k],signal[z],conduct[z]||0,there!==here?1:0,d===a.dir?1:0,1-Math.min(1,visits[z]),adjacent*.25,kin*.25,Math.min(1,adjacent*.25+signal[z]*.5)];
 }
 function score(a,z,d){const f=features(a,z,d),g=a.g;let v=.6*f[0]+.15*f[2]+a.memory[d]*.4;for(let i=0;i<f.length;i++)v+=g[i]*f[i];const feedback=(a.modules&1)?g[48]*f[4]*.48+g[49]*f[1]*.55+g[50]*f[5]*.25:0,relay=(a.modules&2)?g[51]*f[3]*.55+g[52]*f[7]*.25:0,retention=(a.modules&4)?g[53]*a.memory[d]*.35+g[54]*f[2]*.25:0;return v+feedback+relay+retention+g[55]*f[0]*.22+g[20]*f[4]*.45+g[21]*f[2]*.35+g[22]*f[3]*.32+g[23]*f[7]*.45+g[24]*f[1]*.16+g[25]*f[2]*.18+g[26]*f[5]*.2+g[32]*((d<2)?1:-1)*.22+g[33]*f[1]*.3+g[34]*f[7]*.28+g[35]*f[3]*.65+g[46]*f[2]*.25+R()*(.28+.22*g[36]);}
 function step(dt,external=null){
  steps++;clock+=dt;immigrationClock+=dt;
  // Renew finite food unevenly; chemical traces decay and diffuse through
  // immediate neighbours. External artwork activity affects local food.
  const bucket=steps%4;
  for(let i=bucket;i<valid.length;i+=4){const k=valid[i],r=owners[k],s=signal[k];let n=0,total=0;for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z>=0){n++;total+=signal[z];}}
   const supply=.025+.065*(conduct[k]||0)+.028*(external?external[r]||0:0);
   food[k]=clamp(food[k]+dt*4*supply*(1-food[k]));signalNext[k]=clamp(s+dt*4*(.23*(total/Math.max(n,1)-s)-.14*s));visits[k]*=.98;
  }for(let i=bucket;i<valid.length;i+=4){const k=valid[i];signal[k]=signalNext[k];}
  for(let r=0;r<regionCount;r++){regionActivity[r]*=.90;contacts[r]*=.95;}
  const order=[...agents.values()];for(let i=order.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  for(const a of order){
   if(!agents.has(a.id))continue;const g=a.g,k=a.k,r=owners[k];a.age+=dt;a.cooldown=Math.max(0,a.cooldown-dt);
   const harvest=Math.min(food[k],dt*(.15+.065*g[9])*(1+.14*g[44])*(.7+.3*(conduct[k]||0)));food[k]-=harvest;a.energy+=harvest*(.85+.08*g[44]);stats.energyHarvested+=harvest*(.85+.08*g[44]);
   const moduleCost=((a.modules&1)?(.004+.003*Math.abs(g[48])):0)+((a.modules&2)?.005:0)+((a.modules&4)?.003:0);
   const spend=dt*profile.metabolism*(moduleCost+.047+.018*Math.abs(g[10])+.012*Math.abs(g[11])+.006*Math.abs(g[20])+.004*Math.abs(g[21])+.004*Math.abs(g[29])+.003*Math.abs(g[31])+.004*Math.abs(g[40])+.003*Math.abs(g[47]));a.energy-=spend;stats.energySpent+=spend;
   a.phase=(a.phase+dt*(.05+.18*(g[12]+1))*(1+.65*g[45])*(.5+a.energy*.4))%1;a.output=mix(a.output,clamp(.3+a.energy*.4+signal[k]*g[13]*.3),.18);
   if(a.energy<=.025||a.age>65+45*(g[14]+1)){die(a);continue;}
   let choices=[],peer=null;
   for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z<0)continue;if(!occ[z])choices.push({z,d,s:score(a,z,d)});else if(!peer||R()<.35)peer=agents.get(occ[z]);}
   choices.sort((a,b)=>b.s-a.s);
   // Cooperative transfer competes with individual resource acquisition.
   if(peer&&peer.energy<a.energy-.18&&a.energy>.54&&R()<dt*.55*profile.share*clamp(.45+g[15]*.3+g[38]*.25)){
    const gift=Math.min(.12,(a.energy-peer.energy)*.25);a.energy-=gift;peer.energy+=gift*.92;stats.shares++;stats.sharedEnergy+=gift;stats.energySpent+=gift*.08;signal[k]=clamp(signal[k]+gift);if(owners[peer.k]!==r){contacts[r]+=.15;contacts[owners[peer.k]]+=.15;stats.contactEvents++;}
   }
   const candidate=choices[0],birthCost=.36,threshold=.84+.18*(g[16]+1)+.09*g[43];
   if(candidate&&a.cooldown===0&&a.energy>threshold&&agents.size<cap&&R()<dt*(.65+.24*g[17]+.18*g[40])){
    a.energy-=birthCost;stats.energySpent+=.055;add(candidate.z,birthCost-.055,a);a.cooldown=2.5+(g[18]+1)*2;
   }else if(candidate&&a.energy>.11&&R()<dt*(1.4+g[10]*.45+g[27]*.42)*(.78+.20*g[28])){
    const {z,d}=candidate;const cross=owners[z]!==r;const reward=food[z]-food[k]+(cross?.16:0)-visits[z]*.08;if(a.modules&1){stats.feedbackMoves++;if(cross)stats.feedbackCrossings++;}
    a.memory[d]=mix(a.memory[d],reward,clamp(.22+.17*g[37]+((a.modules&4)?g[53]*.08:0),.03,.5));stats.learningUpdates++;a.success=mix(a.success,reward,.12);
    occ[k]=0;occ[z]=a.id;a.k=z;a.dir=d;a.energy-=.012;stats.energySpent+=.012;visits[z]=clamp(visits[z]+.18);
    signal[k]=clamp(signal[k]+ .08+.035*(g[19]+1)+.025*(g[39]+1));signal[z]=clamp(signal[z]+.12);
    regionActivity[r]+=.04;regionActivity[owners[z]]+=.04;
    if(cross){stats.crossings++;contacts[r]+=.25;contacts[owners[z]]+=.25;}
   }
   if(a.energy>1.45){stats.energySpent+=a.energy-1.45;a.energy=1.45;}
  }
  // Explicit, rare immigration only if diversity/population collapses.
  // This is ecological support, not evidence of open-ended evolution.
  if(immigrationClock>12){immigrationClock=0;if(agents.size<cap*.17||lineages.size<3){const count=Math.min(6,Math.max(1,Math.ceil(cap*.025)));if(agents.size>=cap&&lineages.size<3){const tired=[...agents.values()].filter(a=>a.age>25||a.energy<.35).sort((a,b)=>a.energy-b.energy);for(let j=0;j<Math.min(count,tired.length);j++)die(tired[j]);}for(let j=0;j<Math.min(count,cap-agents.size);j++){const k=valid[Math.floor(R()*valid.length)];add(k,.65,null,true);}}}
  stats.peakPopulation=Math.max(stats.peakPopulation,agents.size);
 }
 function sample(laneOf,laneCount){
  const out=new Float32Array(regionCount*laneCount*45),pop=new Uint32Array(regionCount);
  for(const a of agents.values()){const r=owners[a.k],j=laneOf(r,a.k),i=(r*laneCount+j)*45,g=a.g,w=.55+a.energy*.45;pop[r]++;out[i]+=w;out[i+1]+=w*g[20];out[i+2]+=w*g[21];out[i+3]+=w*g[22];out[i+4]+=w*g[23];out[i+5]+=w*a.output;out[i+6]+=w*Math.sin(a.phase*6.2831853);out[i+7]+=w*Math.cos(a.phase*6.2831853);out[i+8]+=w*a.success;for(let q=24;q<56;q++)out[i+9+q-24]+=w*g[q];out[i+41]+=w*((a.modules&1)?1:0);out[i+42]+=w*((a.modules&2)?1:0);out[i+43]+=w*((a.modules&4)?1:0);out[i+44]+=w*a.generation;}
  return {out,pop};
 }
 function diagnostics(){const roots=[...lineages.values()],total=agents.size,entropy=roots.reduce((n,v)=>n-(v/Math.max(total,1))*Math.log2(v/Math.max(total,1)),0);
  let checksum=2166136261,occupied=0,invalid=0;for(const a of agents.values()){if(occ[a.k]!==a.id||owners[a.k]<0)invalid++;checksum=Math.imul(checksum^a.modules,16777619)>>>0;for(const g of a.g)checksum=Math.imul(checksum^Math.round(g*10000),16777619)>>>0;}for(const k of valid)if(occ[k])occupied++;
  const meanGenes=Array(56).fill(0),varianceGenes=Array(56).fill(0),moduleCounts=Array(8).fill(0);for(const a of agents.values())moduleCounts[a.modules]++;for(const a of agents.values())for(let i=0;i<56;i++){meanGenes[i]+=a.g[i]/Math.max(1,total);varianceGenes[i]+=a.g[i]*a.g[i]/Math.max(1,total);}for(let i=0;i<56;i++)varianceGenes[i]=Math.max(0,varianceGenes[i]-meanGenes[i]*meanGenes[i]);
  return {...stats,geneCount:56,moduleCounts,meanGenes,varianceGenes,capacity:cap,population:total,occupied,invalid,activeLineages:roots.length,diversity:entropy,genomeChecksum:checksum,meanEnergy:total?[...agents.values()].reduce((n,a)=>n+a.energy,0)/total:0,regionsOccupied:new Set([...agents.values()].map(a=>owners[a.k])).size,meanFood:valid.reduce((n,k)=>n+food[k],0)/valid.length,clock};
 }
 return {step,sample,diagnostics,contacts,regionActivity};
}
root.ResetEcology={createEcology};if(typeof module!=='undefined'&&module.exports)module.exports=root.ResetEcology;
})(typeof globalThis!=='undefined'?globalThis:this);
