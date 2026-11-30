/* RESET 012 — structural succession. Separate experimental engine. */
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
 const niche=new Float32Array(N),territory=new Int32Array(N),territoryPower=new Float32Array(N),spores=new Map();const openStats={programInsertions:0,programDeletions:0,programReorders:0,territoryClaims:0,territoryTakeovers:0,sporeBirths:0,sporeDeposits:0,restored:0};
 // Architecture is a persistent field of competing lineages. A territory's
 // visual grammar is inherited from its occupants, not selected from clips.
 const block=6,aw=Math.ceil(width/block),ah=Math.ceil(height/block),an=aw*ah;
 const ar=new Int32Array(an),ap=new Int32Array(an),strength=new Float32Array(an),progress=new Float32Array(an).fill(1),ag=new Float32Array(an*8),pg=new Float32Array(an*8);
 const field=new Float32Array(an*20),cellBlock=new Int32Array(N),blockCells=new Uint16Array(an);
 for(const k of valid){const b=Math.floor((k%width)/block)+aw*Math.floor((k/width|0)/block);cellBlock[k]=b;blockCells[b]++;}
 const structureStats={structuralColonisations:0,structuralReplacements:0,structuralRetreats:0,structuralExpansions:0,structuralUpdates:0};
 let structureClock=0,structureRevision=0;
 function updateArchitecture(dt){
  // Energy-weighted living descendants collectively determine each lineage's grammar.
  const reps=new Map();for(const a of agents.values()){let v=reps.get(a.root);if(!v){v=new Float64Array(11);reps.set(a.root,v);}const w=.3+a.energy,ex=express(a);v[0]+=w;
   for(let j=0;j<6;j++)v[1+j]+=w*clamp(a.g[24+j]*.62+ex[j%3]*.38,-1,1);
   v[7]+=w*Math.cos(a.hue*6.2831853);v[8]+=w*Math.sin(a.hue*6.2831853);v[9]+=w*a.g[32];v[10]+=w*a.g[33];
  }
  const votes=Array.from({length:an},()=>new Map());const put=(b,id,w)=>{if(id&&reps.has(id))votes[b].set(id,(votes[b].get(id)||0)+w);};
  for(const k of valid){const b=cellBlock[k];if(territoryPower[k]>.045)put(b,territory[k],territoryPower[k]);const a=agents.get(occ[k]);if(a)put(b,a.root,1.6+a.energy);}
  const previous=ar.slice(),prevStrength=strength.slice();
  for(let b=0;b<an;b++){if(!blockCells[b])continue;const v=votes[b],x=b%aw,y=b/aw|0;
   const adjacent=[x>0?b-1:-1,x<aw-1?b+1:-1,y>0?b-aw:-1,y<ah-1?b+aw:-1];
   // Adjacent mature territories reinforce only a locally represented lineage.
   for(const n of adjacent)if(n>=0&&v.has(previous[n]))put(b,previous[n],prevStrength[n]*.85);
   let winner=0,best=0,total=0;for(const [id,w] of v){total+=w;if(w>best){best=w;winner=id;}}
   const incumbent=ar[b],own=v.get(incumbent)||0,coverage=clamp(total/Math.max(1,blockCells[b])*.95);
   let next=incumbent;
   if(winner&&best>1.0&&(incumbent===0||best>own*1.32+.6&&progress[b]>.80))next=winner;
   if(!winner&&strength[b]<.06&&progress[b]>.95)next=0;
   if(next!==incumbent){ap[b]=incumbent;pg.set(ag.subarray(b*8,b*8+8),b*8);ar[b]=next;progress[b]=0;
    if(!incumbent&&next)structureStats.structuralColonisations++;else if(incumbent&&next)structureStats.structuralReplacements++;else structureStats.structuralRetreats++;
    if(next&&adjacent.some(n=>n>=0&&previous[n]===next))structureStats.structuralExpansions++;
    const a=reps.get(next);if(a){for(let j=0;j<6;j++)ag[b*8+j]=a[1+j]/a[0];ag[b*8+6]=((Math.atan2(a[8],a[7])/6.2831853)+1)%1;ag[b*8+7]=a[9]/a[0];}
   }
   const a=reps.get(ar[b]);if(a){for(let j=0;j<6;j++)ag[b*8+j]=mix(ag[b*8+j],a[1+j]/a[0],Math.min(1,dt*.16));const hue=((Math.atan2(a[8],a[7])/6.2831853)+1)%1,old=ag[b*8+6];ag[b*8+6]=(old+(((hue-old+1.5)%1)-.5)*Math.min(1,dt*.15)+1)%1;ag[b*8+7]=mix(ag[b*8+7],a[9]/a[0],Math.min(1,dt*.16));}
   const local=a?clamp((v.get(ar[b])||0)/Math.max(1,blockCells[b])*2.3):0;
   const target=ar[b]&&a?clamp(.08+local*.98+coverage*.22):0;
   strength[b]=mix(strength[b],target,Math.min(1,dt*(target>strength[b]?.36:.20)));
   progress[b]=Math.min(1,progress[b]+dt*.20);
  }
  structureStats.structuralUpdates++;structureRevision++;
 }
 let packedRevision=-1;function architecture(){if(packedRevision!==structureRevision){for(let b=0;b<an;b++){const off=b*4;
  field.set([strength[b],progress[b],ar[b]?1:0,ap[b]?1:0],off);
  field.set(ag.subarray(b*8,b*8+4),an*4+off);field.set(ag.subarray(b*8+4,b*8+8),an*8+off);
  field.set(pg.subarray(b*8,b*8+4),an*12+off);field.set(pg.subarray(b*8+4,b*8+8),an*16+off);
 }packedRevision=structureRevision;}return {width:aw,height:ah,block,data:field,revision:structureRevision,time:clock};}
 function structuralDiagnostics(){let hash=2166136261,active=0,mature=0;const roots=new Set();
 for(let b=0;b<an;b++){hash=Math.imul(hash^ar[b],16777619)>>>0;if(ar[b]&&strength[b]>.10){active++;roots.add(ar[b]);}if(strength[b]>.60)mature++;}
 return {...structureStats,structuralChecksum:hash,structuralBlocks:active,matureBlocks:mature,structuralLineages:roots.size,structuralCapacity:blockCells.reduce((n,v)=>n+(v>0?1:0),0)};
 }
 const refuge=new Float32Array(N),climate=new Float32Array(regionCount).fill(1),ghost=new Float32Array(N),ghostHue=new Float32Array(N),ghostDir=new Uint8Array(N),world=Array.from({length:regionCount},()=>({population:0,ever:false,dormant:false,emptySince:0,zeroSince:-1,entry:-1,arrivalFrom:-1,ancestry:0,residue:0,hue:0,phase:0,alliance:0,partner:-1,phenotype:0,geneticSpread:0,signature:new Float32Array(8),history:new Float32Array(8),recolonisedAt:-100})),edges=new Map();
 // A mutable instruction sequence: operands are signed, and each operation
 // composes with the preceding result instead of choosing an animation clip.
 function instruction(){return [Math.floor(R()*6),R()*2-1,R()*2-1,R()*2-1];}
 function program(parent,partner){let p=parent?parent.program.map(v=>v.slice()):Array.from({length:3+Math.floor(R()*5)},instruction);
 if(parent){for(const v of p){if(R()<.14)v[0]=Math.floor(R()*6);for(let j=1;j<4;j++)if(R()<.22)v[j]=clamp(v[j]+(R()+R()-1)*.55,-1,1);}
 if(partner&&R()<.5){let cut=Math.floor(R()*p.length);p=p.slice(0,cut).concat(partner.program.slice(Math.floor(R()*partner.program.length)).map(v=>v.slice())).slice(0,24);if(!p.length)p.push(instruction());}
 if(p.length<24&&R()<.20){p.splice(Math.floor(R()*(p.length+1)),0,R()<.5?p[Math.floor(R()*p.length)].slice():instruction());openStats.programInsertions++;}
 if(p.length>1&&R()<.13){p.splice(Math.floor(R()*p.length),1);openStats.programDeletions++;}
 if(p.length>1&&R()<.12){const j=Math.floor(R()*p.length),k=Math.floor(R()*p.length);[p[j],p[k]]=[p[k],p[j]];if(j!==k)openStats.programReorders++;}
 }return p;}
 function express(a){let x=a.g[20],y=a.g[21],z=a.g[22];const k=a.k,f=food[k]*2-1,s=signal[k]*2-1,n=niche[k]*2-1;
 for(const [op,u,v,w] of a.program){let t=0;switch(op){case 0:t=x*u+y*v+f*w;break;case 1:t=Math.sin((x*u+z*v+s*w)*3.14159);break;case 2:t=(y*u)*(z*v)+n*w;break;case 3:t=Math.tanh((x-y)*u+f*v+s*w);break;case 4:t=(x>u?y:z)*v+n*w;break;default:t=Math.abs(x+u)*v+z*w;}
 x=y;y=z;z=clamp(t,-1,1);}
 return [x,y,z];}
 function claim(a,k,amount){const old=territory[k];if(!old||old===a.root){if(!old)openStats.territoryClaims++;territory[k]=a.root;territoryPower[k]=clamp(territoryPower[k]+amount);}
 else{territoryPower[k]-=amount*(.7+.35*(a.g[35]+1));if(territoryPower[k]<=0){territory[k]=a.root;territoryPower[k]=amount;openStats.territoryTakeovers++;}}}
 function genome(parent=null,partner=null){
  const g=parent?parent.g.slice():new Float32Array(56);let changed=0,dist=0,modules=parent?parent.modules:1+Math.floor(R()*7);
  if(!parent){for(let i=0;i<g.length;i++)g[i]=R()*2-1;g[0]=.35+R()*.65;g[1]=.2+R()*.65;}
  else for(let i=0;i<g.length;i++)if(R()<clamp(profile.mutation*(1+parent.g[41]*.65),.04,.55)){let old=g[i];g[i]=clamp(old+(R()+R()-1)*(.72+parent.g[42]*.48),-1,1);if(g[i]!==old){changed++;dist+=Math.abs(g[i]-old);}}
  if(parent&&!changed&&R()<.3){const i=Math.floor(R()*g.length),old=g[i];g[i]=clamp(old+(R()<.5?-.12:.12),-1,1);changed=g[i]!==old?1:0;dist=Math.abs(g[i]-old);}
  if(parent&&partner){for(let i=0;i<g.length;i++)if(R()<.24)g[i]=partner.g[i];modules=(modules&Math.floor(R()*8))|(partner.modules&Math.floor(R()*8));stats.hybridBirths++;}
  if(parent){const before=modules;for(let bit=0;bit<3;bit++){if(R()<clamp(.10+g[41]*.045,.04,.18))modules^=1<<bit;}if((modules&~before)!==0)stats.moduleGains++;if((before&~modules)!==0)stats.moduleLosses++;}
  const id=++genomeSerial;stats.genomesCreated++;if(parent&&changed){stats.mutatedBirths++;stats.geneticDistance+=dist;}
  const hue=parent?((parent.hue+(R()+R()-1)*.12+(R()<.04?(R()-.5)*.8:0)+(partner?Math.sin((partner.hue-parent.hue)*Math.PI*2)*.045:0)+2)%1):R();return {id,g,modules,program:program(parent,partner),hue,root:parent?parent.root:id,generation:parent?parent.generation+1:0,parent:parent?parent.genomeId:0};
 }
 function add(k,energy,parent=null,immigrant=false,partner=null){
  if(k<0||occ[k]||agents.size>=cap)return null;
  const v=genome(parent,partner),a={id:++serial,k,energy,g:v.g,program:v.program,hue:v.hue,modules:v.modules,genomeId:v.id,root:v.root,generation:v.generation,parent:v.parent,age:0,dir:Math.floor(R()*4),memory:new Float32Array(4),cooldown:parent?2:0,phase:R(),output:0,success:0};
  if(ghost[k]>.16){a.memory[ghostDir[k]]=.22*ghost[k];a.phase=(a.phase+ghostHue[k]*.18+1)%1;if(parent)stats.heritageBirths++;}
  agents.set(a.id,a);occ[k]=a.id;claim(a,k,.38);lineages.set(a.root,(lineages.get(a.root)||0)+1);
  if(parent){stats.births++;if(owners[k]!==owners[parent.k])stats.crossBirths++;}else if(immigrant)stats.immigrants++;else stats.founders++;
  stats.maxGeneration=Math.max(stats.maxGeneration,a.generation);return a;
 }
 function die(a){if(spores.size<512&&R()<.36){spores.set(a.k,{parent:{...a,g:a.g.slice(),program:a.program.map(v=>v.slice())},life:180+R()*420});openStats.sporeDeposits++;}const w=world[owners[a.k]];ghost[a.k]=clamp(ghost[a.k]+.65);ghostHue[a.k]=a.g[24];ghostDir[a.k]=a.dir;w.residue=clamp(w.residue+.09);w.hue=mix(w.hue,a.g[24],.18);for(let j=0;j<8;j++)w.history[j]=mix(w.history[j],a.g[20+j],.17);occ[a.k]=0;agents.delete(a.id);const n=(lineages.get(a.root)||1)-1;if(n)lineages.set(a.root,n);else lineages.delete(a.root);food[a.k]=clamp(food[a.k]+Math.max(0,a.energy)*.25);stats.deaths++;if(a.energy<=.025)stats.selectionDeaths++;}
 // Distributed founders. Reproduction is not an animation timer: it
 // requires local space and acquired resources and transfers parent energy.
 const byRegion=Array.from({length:regionCount},()=>[]);for(const k of valid)byRegion[owners[k]].push(k);
 for(const cells of byRegion){if(!cells.length)continue;let n=Math.max(1,Math.round(cap*.24*cells.length/valid.length));for(let j=0;j<n;j++){const k=cells[Math.floor(R()*cells.length)];add(k,.55+R()*.28);}}
 while(agents.size<Math.min(cap,Math.ceil(cap*.24))){add(valid[Math.floor(R()*valid.length)],.7);}
 for(const k of valid){niche[k]=.5;const x=k%width,y=k/width|0;refuge[k]=.5+.5*Math.sin(x*.091+y*.137+owners[k]*2.41);}
 for(const k of valid)for(let d=0;d<4;d++){const z=neighbors[k*4+d],a=owners[k],b=z>=0?owners[z]:-1;if(b<0||a>=b)continue;const key=a*regionCount+b;if(!edges.has(key))edges.set(key,{a,b,contact:0,active:false,until:0,rest:0});}
 function arrive(r,k,from){const w=world[r];if(w.dormant&&w.entry<0){w.entry=k;w.arrivalFrom=from;}}
 function contact(a,b){if(a===b)return;const e=edges.get(Math.min(a,b)*regionCount+Math.max(a,b));if(e)e.contact=Math.min(8,e.contact+.35);}
 function distance(a,b){let v=0;for(let j=0;j<8;j++)v+=(a[j]-b[j])**2;return Math.sqrt(v/8);}
 function updateWorld(dt){
  const sums=new Float32Array(regionCount),cells=new Uint32Array(regionCount);for(const k of valid){const r=owners[k];sums[r]+=niche[k];cells[r]++;}
  for(let r=0;r<regionCount;r++){const local=sums[r]/Math.max(1,cells[r]);const density=world[r].population/Math.max(1,cells[r]);const target=clamp(.88+local*1.4-density*2.4,.16,1.32);climate[r]=mix(climate[r],target,Math.min(1,dt*.12));world[r].residue*=Math.exp(-dt/150);world[r].alliance=0;world[r].partner=-1;}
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
 function score(a,z,d){const f=features(a,z,d),g=a.g;let v=.6*f[0]+.15*f[2]+a.memory[d]*.4;for(let i=0;i<f.length;i++)v+=g[i]*f[i];const phenotype=express(a);v+=phenotype[0]*f[4]*.35+phenotype[1]*f[0]*.65+phenotype[2]*f[1]*.55+(territory[z]===a.root?.14:-.12*territoryPower[z]);const feedback=(a.modules&1)?g[48]*f[4]*.48+g[49]*f[1]*.55+g[50]*f[5]*.25:0,relay=(a.modules&2)?g[51]*f[3]*.55+g[52]*f[7]*.25:0,retention=(a.modules&4)?g[53]*a.memory[d]*.35+g[54]*f[2]*.25:0;const local=world[owners[z]],own=world[owners[a.k]],distanceBias=owners[z]===owners[a.k]?0:distance(own.signature,local.signature);return v+(climate[owners[z]]-climate[owners[a.k]])*.85- distanceBias*.18+ghost[z]*(.18+g[53]*.2)+feedback+relay+retention+g[55]*f[0]*.22+g[20]*f[4]*.45+g[21]*f[2]*.35+g[22]*f[3]*.32+g[23]*f[7]*.45+g[24]*f[1]*.16+g[25]*f[2]*.18+g[26]*f[5]*.2+g[32]*((d<2)?1:-1)*.22+g[33]*f[1]*.3+g[34]*f[7]*.28+g[35]*f[3]*.65+g[46]*f[2]*.25+R()*(.28+.22*g[36]);}
 function step(dt,external=null){
  steps++;clock+=dt;immigrationClock+=dt;worldClock+=dt;if(worldClock>=1){updateWorld(worldClock);worldClock=0;}
  // Renew finite food unevenly; chemical traces decay and diffuse through
  // immediate neighbours. External artwork activity affects local food.
  const bucket=steps%4;
  for(let i=bucket;i<valid.length;i+=4){const k=valid[i],r=owners[k],s=signal[k];let n=0,total=0;for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z>=0){n++;total+=signal[z];}}
   const supply=(.025+.065*(conduct[k]||0)+.028*(external?external[r]||0:0))*(.8+.4*refuge[k])*(.25+1.5*niche[k])*(.88+.30*strength[cellBlock[k]]);niche[k]=mix(niche[k],.5,Math.min(1,dt*.008));territoryPower[k]*=Math.exp(-dt*4/48);if(territoryPower[k]<.025){territory[k]=0;territoryPower[k]=0;}
   food[k]=clamp(food[k]+dt*4*(supply*climate[r]*(1-food[k])-(1-Math.min(1,climate[r]))*.12*food[k]));ghost[k]*=Math.exp(-dt*4/120);signalNext[k]=clamp(s+dt*4*(.23*(total/Math.max(n,1)-s)-.14*s));visits[k]*=.98;
  }for(let i=bucket;i<valid.length;i+=4){const k=valid[i];signal[k]=signalNext[k];}
  for(let r=0;r<regionCount;r++){regionActivity[r]*=.90;contacts[r]*=.95;}
  const order=[...agents.values()];for(let i=order.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  for(const a of order){
   if(!agents.has(a.id))continue;const g=a.g,k=a.k,r=owners[k];a.age+=dt;const phenotype=express(a);niche[k]=clamp(niche[k]+dt*(.045*phenotype[2]-.018));claim(a,k,dt*.55);a.cooldown=Math.max(0,a.cooldown-dt);
   const localClimate=clamp(climate[r]+refuge[k]*Math.max(0,.5-climate[r])*.40,.04,1.32);const harvest=Math.min(food[k],(.12+.88*Math.min(1,localClimate))*dt*(.15+.065*g[9])*(1+.14*g[44])*(.7+.3*(conduct[k]||0)));food[k]-=harvest;niche[k]=clamp(niche[k]-harvest*.10);a.energy+=harvest*(.85+.08*g[44]);stats.energyHarvested+=harvest*(.85+.08*g[44]);
   const moduleCost=((a.modules&1)?(.004+.003*Math.abs(g[48])):0)+((a.modules&2)?.005:0)+((a.modules&4)?.003:0);
   const spend=dt*profile.metabolism*(1+Math.max(0,.65-localClimate)*(.65+.35*(g[44]+1)))*(moduleCost+.047+.018*Math.abs(g[10])+.012*Math.abs(g[11])+.006*Math.abs(g[20])+.004*Math.abs(g[21])+.004*Math.abs(g[29])+.003*Math.abs(g[31])+.004*Math.abs(g[40])+.003*Math.abs(g[47]));a.energy-=spend;stats.energySpent+=spend;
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
    a.energy-=birthCost;stats.energySpent+=.055;if(localClimate<.45)stats.refugeBirths++;const hybrid=peer&&peer.root!==a.root&&owners[peer.k]!==r&&world[r].partner===owners[peer.k]&&world[r].alliance>.15&&R()<.35?peer:null;add(candidate.z,birthCost-.055,a,false,hybrid);if(owners[candidate.z]!==r){contact(r,owners[candidate.z]);arrive(owners[candidate.z],candidate.z,r);}a.cooldown=2.5+(g[18]+1)*2;
   }else if(candidate&&a.energy>.11&&R()<dt*(1.4+g[10]*.45+g[27]*.42)*(.78+.20*g[28])){
    const {z,d}=candidate;const cross=owners[z]!==r;const reward=food[z]-food[k]+(cross?.16:0)-visits[z]*.08;if(a.modules&1){stats.feedbackMoves++;if(cross)stats.feedbackCrossings++;}
    a.memory[d]=mix(a.memory[d],reward,clamp(.22+.17*g[37]+((a.modules&4)?g[53]*.08:0),.03,.5));stats.learningUpdates++;a.success=mix(a.success,reward,.12);
    if(ghost[z]>.12){a.memory[ghostDir[z]]=mix(a.memory[ghostDir[z]],ghost[z]*.18,.14);stats.heritageContacts++;}occ[k]=0;occ[z]=a.id;a.k=z;claim(a,z,.32);a.dir=d;a.energy-=.012;stats.energySpent+=.012;visits[z]=clamp(visits[z]+.18);
    signal[k]=clamp(signal[k]+ .08+.035*(g[19]+1)+.025*(g[39]+1));signal[z]=clamp(signal[z]+.12);
    regionActivity[r]+=.04;regionActivity[owners[z]]+=.04;
    if(cross){contact(r,owners[z]);arrive(owners[z],z,r);stats.crossings++;contacts[r]+=.25;contacts[owners[z]]+=.25;}
   }
   if(a.energy>1.45){stats.energySpent+=a.energy-1.45;a.energy=1.45;}
  }
  // Recovery only from existing genetic material, never newly generated immigrants.
  for(const [k,s] of spores){s.life-=dt;if(s.life<=0){spores.delete(k);continue;}if(!occ[k]&&food[k]>.68&&climate[owners[k]]>.45&&agents.size<cap&&R()<dt*.045){if(add(k,.45,s.parent)){food[k]-=.45;spores.delete(k);openStats.sporeBirths++;}}}
  structureClock+=dt;if(structureClock>=.8){updateArchitecture(structureClock);structureClock=0;}
  stats.peakPopulation=Math.max(stats.peakPopulation,agents.size);
 }
 function sample(laneOf,laneCount){
  const out=new Float32Array(regionCount*laneCount*45),pop=new Uint32Array(regionCount);
  for(const a of agents.values()){const r=owners[a.k],j=laneOf(r,a.k),i=(r*laneCount+j)*45,g=a.g,w=.55+a.energy*.45;pop[r]++;out[i]+=w;out[i+1]+=w*g[20];out[i+2]+=w*g[21];out[i+3]+=w*g[22];out[i+4]+=w*g[23];out[i+5]+=w*a.output;out[i+6]+=w*Math.sin(a.phase*6.2831853);out[i+7]+=w*Math.cos(a.phase*6.2831853);out[i+8]+=w*a.success;for(let q=24;q<56;q++)out[i+9+q-24]+=w*g[q];out[i+41]+=w*((a.modules&1)?1:0);out[i+42]+=w*((a.modules&2)?1:0);out[i+43]+=w*((a.modules&4)?1:0);out[i+44]+=w*a.generation;}
  const expression=new Float32Array(regionCount*laneCount*6),hues=new Float64Array(9),representatives=new Map();
  const accumulate=(a,k,w)=>{const r=owners[k],j=laneOf(r,k),i=(r*laneCount+j)*6;const v=express(a);expression[i]+=w;for(let q=0;q<3;q++)expression[i+1+q]+=v[q]*w;expression[i+4]+=Math.cos(a.hue*6.2831853)*w;expression[i+5]+=Math.sin(a.hue*6.2831853)*w;const slot=(a.root%3)*3;hues[slot]+=Math.cos(a.hue*6.2831853)*w;hues[slot+1]+=Math.sin(a.hue*6.2831853)*w;hues[slot+2]+=w;};
  for(const a of agents.values()){if(!representatives.has(a.root)||representatives.get(a.root).energy<a.energy)representatives.set(a.root,a);accumulate(a,a.k,1);}
  for(let j=0;j<valid.length;j+=4){const k=valid[j],a=representatives.get(territory[k]);if(a&&territoryPower[k]>.12)accumulate(a,k,territoryPower[k]*.25);}
  return {out,pop,world,climate,expression,hues};
 }
 function diagnostics(){const roots=[...lineages.values()],total=agents.size,entropy=roots.reduce((n,v)=>n-(v/Math.max(total,1))*Math.log2(v/Math.max(total,1)),0);
  let checksum=2166136261,occupied=0,invalid=0;for(const a of agents.values()){if(occ[a.k]!==a.id||owners[a.k]<0)invalid++;checksum=Math.imul(checksum^a.modules,16777619)>>>0;for(const g of a.g)checksum=Math.imul(checksum^Math.round(g*10000),16777619)>>>0;}for(const k of valid)if(occ[k])occupied++;
  const meanGenes=Array(56).fill(0),varianceGenes=Array(56).fill(0),moduleCounts=Array(8).fill(0);for(const a of agents.values())moduleCounts[a.modules]++;for(const a of agents.values())for(let i=0;i<56;i++){meanGenes[i]+=a.g[i]/Math.max(1,total);varianceGenes[i]+=a.g[i]*a.g[i]/Math.max(1,total);}for(let i=0;i<56;i++)varianceGenes[i]=Math.max(0,varianceGenes[i]-meanGenes[i]*meanGenes[i]);
  const lengths=[...agents.values()].map(a=>a.program.length),programTypes=new Set([...agents.values()].map(a=>a.program.map(v=>v[0]).join(',')));return {...stats,...openStats,...structuralDiagnostics(),spores:spores.size,programTypes:programTypes.size,minProgramLength:lengths.length?Math.min(...lengths):0,maxProgramLength:lengths.length?Math.max(...lengths):0,territoryCells:valid.reduce((n,k)=>n+(territory[k]>0?1:0),0),nicheMean:valid.reduce((n,k)=>n+niche[k],0)/valid.length,dormantRegions:world.filter(w=>w.dormant).length,phenotypeClasses:new Set(world.filter(w=>w.population).map(w=>w.phenotype)).size,activeAlliances:[...edges.values()].filter(e=>e.active).length,meanClimate:climate.reduce((a,b)=>a+b,0)/regionCount,ghostCells:valid.reduce((n,k)=>n+(ghost[k]>.1?1:0),0),geneCount:56,moduleCounts,meanGenes,varianceGenes,capacity:cap,population:total,occupied,invalid,activeLineages:roots.length,diversity:entropy,genomeChecksum:checksum,meanEnergy:total?[...agents.values()].reduce((n,a)=>n+a.energy,0)/total:0,regionsOccupied:new Set([...agents.values()].map(a=>owners[a.k])).size,meanFood:valid.reduce((n,k)=>n+food[k],0)/valid.length,clock};
 }
 // Exact typed-array snapshots for the ecology, independent of GPU animation buffers.
 function pack(a){let raw='',v=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);for(let i=0;i<v.length;i+=8192)raw+=String.fromCharCode(...v.subarray(i,i+8192));return btoa(raw);}
 function unpack(a,s){const raw=atob(s);if(raw.length!==a.byteLength)throw Error('snapshot dimensions');const dst=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);for(let i=0;i<raw.length;i++)dst[i]=raw.charCodeAt(i);}
 const fields={food,signal,visits,ghost,ghostHue,ghostDir,niche,territory,territoryPower,climate,regionActivity,contacts,ar,ap,strength,progress,ag,pg};
 const encodeAgent=a=>({...a,g:pack(a.g),memory:pack(a.memory)});
 function decodeAgent(a){const g=new Float32Array(56),memory=new Float32Array(4);unpack(g,a.g);unpack(memory,a.memory);return {...a,g,memory};}
 function snapshot(){return {version:2,structureClock,structureRevision,structureStats:{...structureStats},width,height,regionCount,mode,initialSeed,serial,genomeSerial,steps,clock,worldClock,rng:R.getState?.(),stats:{...stats},openStats:{...openStats},fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,pack(v)])),agents:[...agents.values()].map(encodeAgent),spores:[...spores].map(([k,s])=>[k,{life:s.life,parent:encodeAgent(s.parent)}]),world:world.map(w=>({...w,signature:Array.from(w.signature),history:Array.from(w.history)})),edges:[...edges.values()].map(x=>({...x}))};}
 function restore(s){if(!s||s.version!==2||s.width!==width||s.height!==height||s.regionCount!==regionCount||s.mode!==mode||s.initialSeed!==initialSeed||s.agents.length>cap)throw Error('incompatible ecology snapshot');const decoded=s.agents.map(decodeAgent),seen=new Set();for(const a of decoded){if(owners[a.k]<0||a.k<0||a.k>=N||seen.has(a.k)||!a.program?.length||a.program.length>24)throw Error('invalid agent');seen.add(a.k);}
 for(const [k,a] of Object.entries(fields))unpack(a,s.fields[k]);agents.clear();occ.fill(0);lineages.clear();for(const a of decoded){agents.set(a.id,a);occ[a.k]=a.id;lineages.set(a.root,(lineages.get(a.root)||0)+1);}spores.clear();for(const [k,v] of s.spores)spores.set(k,{life:v.life,parent:decodeAgent(v.parent)});
 for(let j=0;j<world.length;j++){const v=s.world[j];Object.assign(world[j],v,{signature:Float32Array.from(v.signature),history:Float32Array.from(v.history)});}for(const v of s.edges){const a=edges.get(v.a*regionCount+v.b);if(a)Object.assign(a,v);}
 structureClock=s.structureClock;structureRevision=s.structureRevision;packedRevision=-1;Object.assign(structureStats,s.structureStats);serial=s.serial;genomeSerial=s.genomeSerial;steps=s.steps;clock=s.clock;worldClock=s.worldClock;Object.assign(stats,s.stats);Object.assign(openStats,s.openStats);openStats.restored++;if(Number.isInteger(s.rng))R.setState?.(s.rng);}
 return {step,sample,architecture,diagnostics,snapshot,restore,contacts,regionActivity};
}
root.ResetEcology={createEcology};if(typeof module!=='undefined'&&module.exports)module.exports=root.ResetEcology;
})(typeof globalThis!=='undefined'?globalThis:this);
