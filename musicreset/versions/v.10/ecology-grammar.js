/* RESET v.04 V1 — ecology with heritable, variable-length executable grammar. */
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
 let serial=0,genomeSerial=0,steps=0,clock=0,immigrationClock=0,worldClock=0,nextSeason=12,seasonRegion=-1,seasonEnd=0;const stats={births:0,deaths:0,mutatedBirths:0,crossBirths:0,crossings:0,shares:0,sharedEnergy:0,learningUpdates:0,immigrants:0,founders:0,peakPopulation:0,maxGeneration:0,genomesCreated:0,selectionDeaths:0,contactEvents:0,energyHarvested:0,energySpent:0,geneticDistance:0,moduleGains:0,moduleLosses:0,feedbackMoves:0,feedbackCrossings:0,regionalExtinctions:0,recolonisations:0,neighbourRecolonisations:0,climateEvents:0,alliancesFormed:0,alliancesEnded:0,heritageContacts:0,heritageBirths:0,hybridBirths:0,refugeBirths:0};
 const refuge=new Float32Array(N),climate=new Float32Array(regionCount).fill(1),ghost=new Float32Array(N),ghostHue=new Float32Array(N),ghostDir=new Uint8Array(N),world=Array.from({length:regionCount},()=>({population:0,ever:false,dormant:false,emptySince:0,zeroSince:-1,entry:-1,arrivalFrom:-1,ancestry:0,residue:0,hue:0,phase:0,alliance:0,partner:-1,phenotype:0,geneticSpread:0,signature:new Float32Array(8),history:new Float32Array(8),recolonisedAt:-100})),edges=new Map();
 const grammarStats={mutations:0,insertions:0,deletions:0,substitutions:0,reorders:0,recombinations:0,novelPrograms:0};
 const seenPrograms=new Set();let grammarState=(initialSeed^0x76d1e9b3)>>>0;
 const G=()=>{grammarState=(Math.imul(grammarState,1664525)+1013904223)>>>0;return grammarState/4294967296;};
 const token=()=>1+Math.floor(G()*72);
 let sonic=null;
 function inheritProgram(parent,partner){
  let p=parent?parent.program.slice():Array.from({length:2+Math.floor(G()*3)},token);
  if(parent&&partner&&G()<.68){const cut=1+Math.floor(G()*p.length),other=Math.floor(G()*partner.program.length);p=p.slice(0,cut).concat(partner.program.slice(other)).slice(0,7);grammarStats.recombinations++;}
  if(parent&&G()<clamp(.48+(sonic?.active?(sonic.energy*.20+sonic.kick*.14)*sonic.strength*(sonic.memory??1):0),.48,.86)){const i=Math.floor(G()*p.length),kind=Math.floor(G()*4);
   if(kind===0&&p.length<7){p.splice(i,0,token());grammarStats.insertions++;}
   else if(kind===1&&p.length>2){p.splice(i,1);grammarStats.deletions++;}
   else if(kind===2&&p.length>1){const j=(i+1+Math.floor(G()*(p.length-1)))%p.length;[p[i],p[j]]=[p[j],p[i]];grammarStats.reorders++;}
   else{p[i]=token();grammarStats.substitutions++;}
   grammarStats.mutations++;
  }
  const key=p.join('.');if(!seenPrograms.has(key)){seenPrograms.add(key);grammarStats.novelPrograms++;}
  return p;
 }
 // The same ordered instructions that shape the image also influence the agent's
 // movement policy. Cost and resource outcomes select inherited programs.
 function grammarScore(a,f){let v=0;for(const code of a.program){const op=Math.floor((code-1)/8),p=((code-1)%8-3.5)/3.5;
  const x=op===0?f[0]:op===1?f[4]:op===2?f[3]:op===3?f[1]:op===4?f[5]:op===5?f[7]:op===6?f[2]:op===7?f[6]:f[8];
  v=clamp(v*.62+x*p*.40,-1,1);
 }return v;}
 function genome(parent=null,partner=null,programPartner=null){
  const g=parent?parent.g.slice():new Float32Array(56);let changed=0,dist=0,modules=parent?parent.modules:1+Math.floor(R()*7);
  if(!parent){for(let i=0;i<g.length;i++)g[i]=R()*2-1;g[0]=.35+R()*.65;g[1]=.2+R()*.65;}
  else for(let i=0;i<g.length;i++)if(R()<clamp(profile.mutation*(1+parent.g[41]*.65),.04,.55)){let old=g[i];g[i]=clamp(old+(R()+R()-1)*(.72+parent.g[42]*.48),-1,1);if(g[i]!==old){changed++;dist+=Math.abs(g[i]-old);}}
  if(parent&&!changed&&R()<.3){const i=Math.floor(R()*g.length),old=g[i];g[i]=clamp(old+(R()<.5?-.12:.12),-1,1);changed=g[i]!==old?1:0;dist=Math.abs(g[i]-old);}
  if(parent&&partner){for(let i=0;i<g.length;i++)if(R()<.24)g[i]=partner.g[i];modules=(modules&Math.floor(R()*8))|(partner.modules&Math.floor(R()*8));stats.hybridBirths++;}
  if(parent){const before=modules;for(let bit=0;bit<3;bit++){if(R()<clamp(.10+g[41]*.045,.04,.18))modules^=1<<bit;}if((modules&~before)!==0)stats.moduleGains++;if((before&~modules)!==0)stats.moduleLosses++;}
  const id=++genomeSerial;stats.genomesCreated++;if(parent&&changed){stats.mutatedBirths++;stats.geneticDistance+=dist;}
  return {id,g,modules,program:inheritProgram(parent,programPartner||partner),root:parent?parent.root:id,generation:parent?parent.generation+1:0,parent:parent?parent.genomeId:0};
 }
 function add(k,energy,parent=null,immigrant=false,partner=null,programPartner=null){
  if(k<0||occ[k]||agents.size>=cap)return null;
  const v=genome(parent,partner,programPartner),a={id:++serial,k,energy,g:v.g,modules:v.modules,program:v.program,genomeId:v.id,root:v.root,generation:v.generation,parent:v.parent,age:0,dir:Math.floor(R()*4),memory:new Float32Array(4),cooldown:parent?2:0,phase:R(),output:0,success:0};
  if(ghost[k]>.16){a.memory[ghostDir[k]]=.22*ghost[k];a.phase=(a.phase+ghostHue[k]*.18+1)%1;if(parent)stats.heritageBirths++;}
  agents.set(a.id,a);occ[k]=a.id;lineages.set(a.root,(lineages.get(a.root)||0)+1);
  if(parent){stats.births++;if(owners[k]!==owners[parent.k])stats.crossBirths++;}else if(immigrant)stats.immigrants++;else stats.founders++;
  stats.maxGeneration=Math.max(stats.maxGeneration,a.generation);return a;
 }
 function die(a){const w=world[owners[a.k]];ghost[a.k]=clamp(ghost[a.k]+.65);ghostHue[a.k]=a.g[24];ghostDir[a.k]=a.dir;w.residue=clamp(w.residue+.09);w.hue=mix(w.hue,a.g[24],.18);for(let j=0;j<8;j++)w.history[j]=mix(w.history[j],a.g[20+j],.17);occ[a.k]=0;agents.delete(a.id);const n=(lineages.get(a.root)||1)-1;if(n)lineages.set(a.root,n);else lineages.delete(a.root);food[a.k]=clamp(food[a.k]+Math.max(0,a.energy)*.25);stats.deaths++;if(a.energy<=.025)stats.selectionDeaths++;}
 // Distributed founders. Reproduction is not an animation timer: it
 // requires local space and acquired resources and transfers parent energy.
 const byRegion=Array.from({length:regionCount},()=>[]);for(const k of valid)byRegion[owners[k]].push(k);
 for(const cells of byRegion){if(!cells.length)continue;let n=Math.max(1,Math.round(cap*.24*cells.length/valid.length));for(let j=0;j<n;j++){const k=cells[Math.floor(R()*cells.length)];add(k,.55+R()*.28);}}
 while(agents.size<Math.min(cap,Math.ceil(cap*.24))){add(valid[Math.floor(R()*valid.length)],.7);}
 for(const k of valid){const x=k%width,y=k/width|0;refuge[k]=.5+.5*Math.sin(x*.091+y*.137+owners[k]*2.41);}
 for(const k of valid)for(let d=0;d<4;d++){const z=neighbors[k*4+d],a=owners[k],b=z>=0?owners[z]:-1;if(b<0||a>=b)continue;const key=a*regionCount+b;if(!edges.has(key))edges.set(key,{a,b,contact:0,active:false,until:0,rest:0});}
 function arrive(r,k,from){const w=world[r];if(w.dormant&&w.entry<0){w.entry=k;w.arrivalFrom=from;}}
 function contact(a,b){if(a===b)return;const e=edges.get(Math.min(a,b)*regionCount+Math.max(a,b));if(e)e.contact=Math.min(8,e.contact+.35);}
 function distance(a,b){let v=0;for(let j=0;j<8;j++)v+=(a[j]-b[j])**2;return Math.sqrt(v/8);}
 function updateWorld(dt){
  if(clock>=nextSeason){const candidates=world.map((w,i)=>({w,i})).filter(v=>v.w.population>0&&v.w.recolonisedAt<clock-30);if(candidates.length&&regionCount>1){const chosen=candidates[Math.floor(R()*candidates.length)];seasonRegion=chosen.i;seasonEnd=clock+[28,20,25][mode]+R()*12;stats.climateEvents++;}nextSeason=clock+[65,85,72][mode]+R()*30;}
  for(let r=0;r<regionCount;r++){const wave=.85+.28*Math.sin(clock*.018+r*2.37)+.15*Math.sin(clock*.009-r*1.31);const target=r===seasonRegion&&clock<seasonEnd?.055:clamp(wave,.43,1.32);climate[r]=mix(climate[r],target,Math.min(1,dt*.12));world[r].residue*=Math.exp(-dt/150);world[r].alliance=0;world[r].partner=-1;}
  const counts=new Uint32Array(regionCount),sum=Array.from({length:regionCount},()=>new Float32Array(8)),spread=new Float32Array(regionCount),roots=Array.from({length:regionCount},()=>new Map());
  for(const a of agents.values()){const r=owners[a.k];counts[r]++;for(let j=0;j<8;j++)sum[r][j]+=a.g[20+j];roots[r].set(a.root,(roots[r].get(a.root)||0)+1);}
  for(let r=0;r<regionCount;r++){const w=world[r],n=counts[r];if(!n){if(w.zeroSince<0)w.zeroSince=clock;if(w.ever&&!w.dormant&&clock-w.zeroSince>=3){w.dormant=true;w.emptySince=clock;w.entry=-1;w.arrivalFrom=-1;stats.regionalExtinctions++;}}else{w.zeroSince=-1;if(w.dormant){w.dormant=false;w.recolonisedAt=clock;stats.recolonisations++;if(w.arrivalFrom>=0&&w.arrivalFrom!==r)stats.neighbourRecolonisations++;}}if(n){w.ever=true;for(let j=0;j<8;j++)w.signature[j]=mix(w.signature[j],sum[r][j]/n,.35);w.ancestry=[...roots[r]].sort((a,b)=>b[1]-a[1])[0][0];w.phenotype=0;for(let j=0;j<5;j++)w.phenotype+=Math.min(4,Math.max(0,Math.floor((w.signature[j]+1)*2.5)))*5**j;}w.population=n;}
  for(const a of agents.values()){const r=owners[a.k];let v=0;for(let j=0;j<8;j++)v+=(a.g[20+j]-world[r].signature[j])**2;spread[r]+=v/8;}
  for(let r=0;r<regionCount;r++)world[r].geneticSpread=Math.sqrt(spread[r]/Math.max(1,counts[r]));
  for(const e of edges.values()){const a=world[e.a],b=world[e.b],dist=distance(a.signature,b.signature);e.contact*=Math.exp(-dt/18);if(e.active&&(!a.population||!b.population||clock>e.until||dist>.65)){e.active=false;e.rest=clock+8;stats.alliancesEnded++;}if(!e.active&&clock>e.rest&&a.population&&b.population&&e.contact>[1.2,.65,.9][mode]&&dist<.6){e.active=true;e.until=clock+8+R()*18;stats.alliancesFormed++;}if(e.active){const strength=clamp(.9-dist);if(strength>a.alliance){a.alliance=strength;a.partner=e.b;}if(strength>b.alliance){b.alliance=strength;b.partner=e.a;}}}
 }
 updateWorld(0);
 function features(a,z,d){const here=owners[a.k],there=owners[z],same=occ[z]?agents.get(occ[z]):null;let adjacent=0,kin=0;
  for(let j=0;j<4;j++){const t=neighbors[z*4+j];if(t<0||!occ[t])continue;adjacent++;if(agents.get(occ[t])?.root===a.root)kin++;}
  return [food[z]-food[a.k],signal[z],conduct[z]||0,there!==here?1:0,d===a.dir?1:0,1-Math.min(1,visits[z]),adjacent*.25,kin*.25,Math.min(1,adjacent*.25+signal[z]*.5)];
 }
 function score(a,z,d){const f=features(a,z,d),g=a.g;let v=.6*f[0]+.15*f[2]+a.memory[d]*.4;for(let i=0;i<f.length;i++)v+=g[i]*f[i];const feedback=(a.modules&1)?g[48]*f[4]*.48+g[49]*f[1]*.55+g[50]*f[5]*.25:0,relay=(a.modules&2)?g[51]*f[3]*.55+g[52]*f[7]*.25:0,retention=(a.modules&4)?g[53]*a.memory[d]*.35+g[54]*f[2]*.25:0;const local=world[owners[z]],own=world[owners[a.k]],distanceBias=owners[z]===owners[a.k]?0:distance(own.signature,local.signature);return v+grammarScore(a,f)*(.58+(sonic?.active?sonic.bands[(owners[a.k]+a.program[0])%6]*sonic.strength*(sonic.memory??1)*.48:0))+(climate[owners[z]]-climate[owners[a.k]])*.85- distanceBias*.18+ghost[z]*(.18+g[53]*.2)+feedback+relay+retention+g[55]*f[0]*.22+g[20]*f[4]*.45+g[21]*f[2]*.35+g[22]*f[3]*.32+g[23]*f[7]*.45+g[24]*f[1]*.16+g[25]*f[2]*.18+g[26]*f[5]*.2+g[32]*((d<2)?1:-1)*.22+g[33]*f[1]*.3+g[34]*f[7]*.28+g[35]*f[3]*.65+g[46]*f[2]*.25+R()*(.28+.22*g[36]);}
 function step(dt,external=null,audio=null){
  sonic=audio;
  steps++;clock+=dt;immigrationClock+=dt;worldClock+=dt;if(worldClock>=1){updateWorld(worldClock);worldClock=0;}
  // Renew finite food unevenly; chemical traces decay and diffuse through
  // immediate neighbours. External artwork activity affects local food.
  const bucket=steps%4;
  for(let i=bucket;i<valid.length;i+=4){const k=valid[i],r=owners[k],s=signal[k];let n=0,total=0;for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z>=0){n++;total+=signal[z];}}
   const supply=(.025+.065*(conduct[k]||0)+.028*(external?external[r]||0:0)+(sonic?.active?sonic.bands[r%6]*sonic.strength*(sonic.memory??1)*.065:0))*(.8+.4*refuge[k]);
   food[k]=clamp(food[k]+dt*4*(supply*climate[r]*(1-food[k])-(1-Math.min(1,climate[r]))*.12*food[k]));ghost[k]*=Math.exp(-dt*4/120);signalNext[k]=clamp(s+dt*4*(.23*(total/Math.max(n,1)-s)-.14*s));visits[k]*=.98;
  }for(let i=bucket;i<valid.length;i+=4){const k=valid[i];signal[k]=signalNext[k];}
  for(let r=0;r<regionCount;r++){regionActivity[r]*=.90;contacts[r]*=.95;}
  const order=[...agents.values()];for(let i=order.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  for(const a of order){
   if(!agents.has(a.id))continue;const g=a.g,k=a.k,r=owners[k];a.age+=dt;a.cooldown=Math.max(0,a.cooldown-dt);
   const localClimate=clamp(climate[r]+refuge[k]*Math.max(0,.5-climate[r])*.40,.04,1.32);const harvest=Math.min(food[k],(.12+.88*Math.min(1,localClimate))*dt*(.15+.065*g[9])*(1+.14*g[44])*(.7+.3*(conduct[k]||0)));food[k]-=harvest;a.energy+=harvest*(.85+.08*g[44]);stats.energyHarvested+=harvest*(.85+.08*g[44]);
   const moduleCost=((a.modules&1)?(.004+.003*Math.abs(g[48])):0)+((a.modules&2)?.005:0)+((a.modules&4)?.003:0);
   const spend=dt*profile.metabolism*(1+Math.max(0,.65-localClimate)*(.65+.35*(g[44]+1)))*(moduleCost+a.program.length*.0012+.047+.018*Math.abs(g[10])+.012*Math.abs(g[11])+.006*Math.abs(g[20])+.004*Math.abs(g[21])+.004*Math.abs(g[29])+.003*Math.abs(g[31])+.004*Math.abs(g[40])+.003*Math.abs(g[47]));a.energy-=spend;stats.energySpent+=spend;
   a.phase=(a.phase+dt*(.05+.18*(g[12]+1))*(1+.65*g[45])*(.5+a.energy*.4))%1;a.output=mix(a.output,clamp(.3+a.energy*.4+signal[k]*g[13]*.3),.18);
   if(a.energy<=.025||a.age>65+45*(g[14]+1)){die(a);continue;}
   let choices=[],peer=null;
   for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z<0)continue;if(!occ[z])choices.push({z,d,s:score(a,z,d)});else if(!peer||R()<.35)peer=agents.get(occ[z]);}
   choices.sort((a,b)=>b.s-a.s);
   // Cooperative transfer competes with individual resource acquisition.
   if(peer&&peer.energy<a.energy-.18&&a.energy>.54&&R()<dt*.55*profile.share*clamp(.45+g[15]*.3+g[38]*.25)){
    const gift=Math.min(.12,(a.energy-peer.energy)*.25);a.energy-=gift;peer.energy+=gift*.92;stats.shares++;stats.sharedEnergy+=gift;stats.energySpent+=gift*.08;signal[k]=clamp(signal[k]+gift);if(owners[peer.k]!==r){contact(r,owners[peer.k]);contacts[r]+=.15;contacts[owners[peer.k]]+=.15;stats.contactEvents++;}
   }
   const candidate=choices[0],birthCost=.36,threshold=.84+.18*(g[16]+1)+.09*g[43];
   if(candidate&&a.cooldown===0&&a.energy>threshold&&agents.size<cap&&R()<dt*(.65+.24*g[17]+.18*g[40])){
    a.energy-=birthCost;stats.energySpent+=.055;if(localClimate<.45)stats.refugeBirths++;const hybrid=peer&&peer.root!==a.root&&owners[peer.k]!==r&&world[r].partner===owners[peer.k]&&world[r].alliance>.15&&R()<.35?peer:null;const grammarMate=peer&&peer.program.join('.')!==a.program.join('.')&&G()<.32?peer:null;add(candidate.z,birthCost-.055,a,false,hybrid,grammarMate);if(owners[candidate.z]!==r){contact(r,owners[candidate.z]);arrive(owners[candidate.z],candidate.z,r);}a.cooldown=2.5+(g[18]+1)*2;
   }else if(candidate&&a.energy>.11&&R()<dt*(1.4+g[10]*.45+g[27]*.42)*(.78+.20*g[28])){
    const {z,d}=candidate;const cross=owners[z]!==r;const reward=food[z]-food[k]+(cross?.16:0)-visits[z]*.08;if(a.modules&1){stats.feedbackMoves++;if(cross)stats.feedbackCrossings++;}
    a.memory[d]=mix(a.memory[d],reward,clamp(.22+.17*g[37]+((a.modules&4)?g[53]*.08:0),.03,.5));stats.learningUpdates++;a.success=mix(a.success,reward,.12);
    if(ghost[z]>.12){a.memory[ghostDir[z]]=mix(a.memory[ghostDir[z]],ghost[z]*.18,.14);stats.heritageContacts++;}occ[k]=0;occ[z]=a.id;a.k=z;a.dir=d;a.energy-=.012;stats.energySpent+=.012;visits[z]=clamp(visits[z]+.18);
    signal[k]=clamp(signal[k]+ .08+.035*(g[19]+1)+.025*(g[39]+1));signal[z]=clamp(signal[z]+.12);
    regionActivity[r]+=.04;regionActivity[owners[z]]+=.04;
    if(cross){contact(r,owners[z]);arrive(owners[z],z,r);stats.crossings++;contacts[r]+=.25;contacts[owners[z]]+=.25;}
   }
   if(a.energy>1.45){stats.energySpent+=a.energy-1.45;a.energy=1.45;}
  }
  // Explicit, rare immigration only if diversity/population collapses.
  // This is ecological support, not evidence of open-ended evolution.
  if(immigrationClock>12){immigrationClock=0;if(agents.size<cap*.17||lineages.size<3){const count=Math.min(6,Math.max(1,Math.ceil(cap*.025)));if(agents.size>=cap&&lineages.size<3){const tired=[...agents.values()].filter(a=>(lineages.get(a.root)||0)>1&&(a.age>25||a.energy<.35)).sort((a,b)=>a.energy-b.energy);for(let j=0;j<Math.min(count,tired.length);j++)die(tired[j]);}for(let j=0;j<Math.min(count,cap-agents.size);j++){let k=-1;for(let attempt=0;attempt<12;attempt++){const z=valid[Math.floor(R()*valid.length)];if(!occ[z]&&(!world[owners[z]].dormant||agents.size===0)&&climate[owners[z]]>.4){k=z;break;}}if(k>=0)add(k,.65,null,true);}}}
  stats.peakPopulation=Math.max(stats.peakPopulation,agents.size);
 }
 function samplePrograms(laneOf,laneCount){
  const lanes=Array.from({length:regionCount*laneCount},()=>new Map()),regional=Array.from({length:regionCount},()=>new Map());
  function vote(map,a,w){const key=a.program.join('.');const old=map.get(key);if(old)old.weight+=w;else map.set(key,{key,program:a.program,weight:w});}
  for(const a of agents.values()){const r=owners[a.k],i=r*laneCount+laneOf(r,a.k),w=.25+a.energy*.75+Math.max(0,a.success)*.25;vote(lanes[i],a,w);vote(regional[r],a,w);}
  const best=map=>{let winner=null,total=0;for(const p of map.values()){total+=p.weight;if(!winner||p.weight>winner.weight)winner=p;}return winner?{...winner,confidence:winner.weight/total}:null;};
  const fallback=regional.map(best);
  return lanes.map((m,i)=>best(m)||fallback[Math.floor(i/laneCount)]);
 }
 function grammarDiagnostics(){const active=new Set([...agents.values()].map(a=>a.program.join('.'))),lengths=[...agents.values()].map(a=>a.program.length);return {...grammarStats,activePrograms:active.size,meanLength:lengths.reduce((a,b)=>a+b,0)/Math.max(1,lengths.length),maxLength:Math.max(0,...lengths),primitiveCount:9};}
 function sample(laneOf,laneCount){
  const out=new Float32Array(regionCount*laneCount*45),pop=new Uint32Array(regionCount);
  for(const a of agents.values()){const r=owners[a.k],j=laneOf(r,a.k),i=(r*laneCount+j)*45,g=a.g,w=.55+a.energy*.45;pop[r]++;out[i]+=w;out[i+1]+=w*g[20];out[i+2]+=w*g[21];out[i+3]+=w*g[22];out[i+4]+=w*g[23];out[i+5]+=w*a.output;out[i+6]+=w*Math.sin(a.phase*6.2831853);out[i+7]+=w*Math.cos(a.phase*6.2831853);out[i+8]+=w*a.success;for(let q=24;q<56;q++)out[i+9+q-24]+=w*g[q];out[i+41]+=w*((a.modules&1)?1:0);out[i+42]+=w*((a.modules&2)?1:0);out[i+43]+=w*((a.modules&4)?1:0);out[i+44]+=w*a.generation;}
  return {out,pop,world,climate};
 }
 function diagnostics(){const roots=[...lineages.values()],total=agents.size,entropy=roots.reduce((n,v)=>n-(v/Math.max(total,1))*Math.log2(v/Math.max(total,1)),0);
  let checksum=2166136261,occupied=0,invalid=0;for(const a of agents.values()){if(occ[a.k]!==a.id||owners[a.k]<0)invalid++;checksum=Math.imul(checksum^a.modules,16777619)>>>0;for(const g of a.g)checksum=Math.imul(checksum^Math.round(g*10000),16777619)>>>0;}for(const k of valid)if(occ[k])occupied++;
  const meanGenes=Array(56).fill(0),varianceGenes=Array(56).fill(0),moduleCounts=Array(8).fill(0);for(const a of agents.values())moduleCounts[a.modules]++;for(const a of agents.values())for(let i=0;i<56;i++){meanGenes[i]+=a.g[i]/Math.max(1,total);varianceGenes[i]+=a.g[i]*a.g[i]/Math.max(1,total);}for(let i=0;i<56;i++)varianceGenes[i]=Math.max(0,varianceGenes[i]-meanGenes[i]*meanGenes[i]);
  return {...stats,dormantRegions:world.filter(w=>w.dormant).length,phenotypeClasses:new Set(world.filter(w=>w.population).map(w=>w.phenotype)).size,activeAlliances:[...edges.values()].filter(e=>e.active).length,meanClimate:climate.reduce((a,b)=>a+b,0)/regionCount,ghostCells:valid.reduce((n,k)=>n+(ghost[k]>.1?1:0),0),geneCount:56,moduleCounts,meanGenes,varianceGenes,capacity:cap,population:total,occupied,invalid,activeLineages:roots.length,diversity:entropy,genomeChecksum:checksum,meanEnergy:total?[...agents.values()].reduce((n,a)=>n+a.energy,0)/total:0,regionsOccupied:new Set([...agents.values()].map(a=>owners[a.k])).size,meanFood:valid.reduce((n,k)=>n+food[k],0)/valid.length,clock};
 }
 return {step,sample,samplePrograms,grammarDiagnostics,diagnostics,contacts,regionActivity};
}
root.ResetEcology={createEcology};if(typeof module!=='undefined'&&module.exports)module.exports=root.ResetEcology;
})(typeof globalThis!=='undefined'?globalThis:this);
