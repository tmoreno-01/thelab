/* RESET v.06 / 07 — reversible territorial transport and recovery. */
(function(root){
'use strict';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
function createTerritory({width,height,regions,ids,seed,step=12}){
 const cols=Math.ceil(width/step),rows=Math.ceil(height/step),N=cols*rows;
 const own=new Int32Array(N).fill(-1),native=new Int32Array(N).fill(-1),prev=new Int32Array(N).fill(-1),last=new Float32Array(N).fill(-1000),memory=new Uint16Array(N),map=new Float32Array(N*4);
 const neighbors=new Int32Array(N*4).fill(-1),lineages=[],initial=new Int32Array(regions.length),stats={transfers:0,reclaims:0,divisions:0,fragments:0,extinctions:0,events:0,remembered:0,movementEvents:0,lastMovementMode:-1};
 let clock=0,serial=0,splitDue=19,dirty=true,valid=0,activeFront=null,fronts=[],peakFronts=0;
 const phase=new Uint8Array(N),pending=new Uint8Array(N),started=new Float32Array(N),expires=new Float32Array(N),recoveryStart=new Float32Array(N),lifetime=new Float32Array(N),pixelWeight=new Uint32Array(N);
 const fullCell=new Uint8Array(N),engaged=new Uint8Array(N),imprint=new Uint8Array(N),arrival=new Float32Array(N),cellReserve=new Float32Array(N).fill(.5),cellPulse=new Float32Array(N).fill(.3),nextReserve=new Float32Array(N),nextPulse=new Float32Array(N);
 let localCount=0,meanPulse=0,localTotals=[],sampleTime=0,pendingCount=0,expressedCount=0;
 let transportCells=0,recoveringCells=0,transportPixels=0,recoveringPixels=0,transportStarts=0,transportRetirements=0,transportRecovered=0,transportSuperseded=0;
 let validPixels=0;for(let i=0;i<ids.length;i+=4)if(ids[i]>0&&ids[i]<=regions.length)validPixels++;
 const h=(a,b,c)=>{let n=Math.imul(a+seed,374761393)+Math.imul(b+c,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;};
 for(let k=0;k<N;k++){
  const x=k%cols,y=k/cols|0,px=Math.min(width-1,x*step+(step>>1)),py=Math.min(height-1,y*step+(step>>1)),id=ids[(py*width+px)*4]-1;
  if(id<0||id>=regions.length)continue;
  own[k]=native[k]=id;initial[id]++;valid++;
  let full=true;for(let yy=y*step;yy<Math.min(height,(y+1)*step)&&full;yy++)for(let xx=x*step;xx<Math.min(width,(x+1)*step);xx++)if(!ids[(yy*width+xx)*4]){full=false;break;}fullCell[k]=full?1:0;pixelWeight[k]=Math.min(step,width-x*step)*Math.min(step,height-y*step);
  neighbors.set([x>0?k-1:-1,x+1<cols?k+1:-1,y>0?k-cols:-1,y+1<rows?k+cols:-1],k*4);
 }
 function create(rootId,parent,area,now){
  const p=parent>=0?lineages[parent]:null,id=lineages.length;
  const pitch=Math.max(2,regions[rootId].pitch||5);
  const t={id,root:rootId,parent,area,baseArea:area,born:now,fitness:p?p.fitness:.5,trait:p?clamp(p.trait+(h(id,rootId,17)-.5)*.12,.1,.9):.35+.3*h(id,0,19),reserve:.5,success:0,loss:0,lastSplit:now,dx:p?p.dx:0,dy:p?p.dy:0,targetX:p?p.targetX:0,targetY:p?p.targetY:0,variant:p?(1+(p.variant+1+Math.floor(h(id,rootId,47)*2))%3):0};
  if(p){const dir=h(id,rootId,29)<.5?-1:1;if(h(id,rootId,31)<.5)t.targetX=clamp(t.targetX+dir*pitch,-2*pitch,2*pitch);else t.targetY=clamp(t.targetY+dir*pitch,-2*pitch,2*pitch);}
  lineages.push(t);return t;
 }
 for(let i=0;i<regions.length;i++)create(i,-1,initial[i],0);
 function around(k,fn){for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z>=0&&own[z]>=0)fn(z);}}
 // The transport lifecycle is independent of ownership. Active + recovering cells share a finite budget.
 const transportLimit=Math.floor(valid*.25),pixelLimit=Math.floor(validPixels*.25),recoveryDuration=16,queueWindow=48;
 function retire(k,now,superseded=false){if(phase[k]!==1)return;phase[k]=2;recoveryStart[k]=now;transportRetirements++;if(superseded)transportSuperseded++;}
 function transportLifecycle(now){
  let occupied=0,occupiedPixels=0;const requests=[],mature=[];
  for(let k=0;k<N;k++){
   if(!fullCell[k])continue;
   if(phase[k]===1&&now>=expires[k])retire(k,now);
   if(phase[k]===2&&now-recoveryStart[k]>=recoveryDuration){phase[k]=0;transportRecovered++;}
   if(phase[k]){occupied++;occupiedPixels+=pixelWeight[k];}
   if(phase[k]===1&&now-started[k]>=28)mature.push(k);
   if(pending[k]&&now-arrival[k]>queueWindow)pending[k]=0;
   if(pending[k]&&phase[k]===0&&now>=arrival[k])requests.push(k);
  }
  // New fronts have priority; mature active patches yield gradually when there is demand.
  requests.sort((a,b)=>arrival[b]-arrival[a]||a-b);
  let blocked=0;
  for(const k of requests){
   if(occupied>=transportLimit||occupiedPixels+pixelWeight[k]>pixelLimit){blocked++;continue;}
   phase[k]=1;pending[k]=0;started[k]=now;expires[k]=now+lifetime[k];occupied++;occupiedPixels+=pixelWeight[k];transportStarts++;
  }
  if(blocked){
   mature.sort((a,b)=>expires[a]-expires[b]||a-b);
   // Recover no more than needed; already-recovering space will be available soon.
   let retiring=0;for(let k=0;k<N;k++)if(phase[k]===2)retiring++;
   let need=Math.min(22,Math.max(0,blocked-retiring));
   for(const k of mature){if(need<=0)break;if(phase[k]===1){retire(k,now,true);need--;}}
  }
 }
 function updateMap(){
  localCount=0;meanPulse=0;pendingCount=0;expressedCount=0;transportCells=0;recoveringCells=0;transportPixels=0;recoveringPixels=0;
  for(let k=0;k<N;k++){
   const id=own[k],j=k*4;
   if(id<0){map[j]=map[j+1]=map[j+2]=map[j+3]=0;continue;}
   const region=lineages[id];map[j]=region.root+1;map[j+1]=imprint[k]?sampleTime-arrival[k]:-1000;map[j+2]=phase[k]===1?2+cellPulse[k]:phase[k]===2?4+clamp((sampleTime-recoveryStart[k])/recoveryDuration):cellPulse[k];map[j+3]=imprint[k];
   if(phase[k]===1){transportCells++;transportPixels+=pixelWeight[k];}else if(phase[k]===2){recoveringCells++;recoveringPixels+=pixelWeight[k];}
   if(imprint[k]){localCount++;meanPulse+=cellPulse[k];if(map[j+1]<0)pendingCount++;else expressedCount++;}
  }
  meanPulse/=Math.max(1,localCount);dirty=true;
 }
 function localMetabolism(signals){
  localTotals=lineages.map(()=>({n:0,reserve:0,pulse:0}));
  for(let k=0;k<N;k++){
   const id=own[k];if(id<0)continue;const t=lineages[id],s=signals[t.root]||{};
   const supply=clamp(s.resource??.5),energy=clamp(s.energy||0);
   let sum=0,n=0,tension=0;around(k,z=>{sum+=cellPulse[z];n++;if(own[z]!==id)tension++;});
   const activity=clamp(.20+.32*energy+.20*(n?sum/n:cellPulse[k])+.16*cellReserve[k]+.10*t.trait+.04*tension-.12*(s.dormancy||0));
   nextPulse[k]=clamp(cellPulse[k]+(activity-cellPulse[k])*.22);
   nextReserve[k]=clamp(cellReserve[k]+.035*(supply-cellReserve[k])+.018*(.5-nextPulse[k])-.008*tension);
   if(engaged[k]){const a=localTotals[id];a.n++;a.reserve+=nextReserve[k];a.pulse+=nextPulse[k];}
  }
  cellReserve.set(nextReserve);cellPulse.set(nextPulse);
 }
 // Limit current cross-family displacement, not lifetime transfers.
 const redistributionLimit=Math.floor(valid*.25);let redistributed=0;
 function delta(k,winner){return Number(lineages[winner].root!==native[k])-Number(lineages[own[k]].root!==native[k]);}
 function canTransfer(k,winner){return redistributed+delta(k,winner)<=redistributionLimit;}
 function transfer(k,winner,now,movement,depth,heading){
  const loser=own[k],a=lineages[winner],b=lineages[loser];if(loser===winner||loser<0||!canTransfer(k,winner))return false;
  redistributed+=delta(k,winner);
  if(prev[k]===winner)stats.reclaims++;if(!memory[k])stats.remembered++;memory[k]=Math.min(65535,memory[k]+1);prev[k]=loser;last[k]=now;
  // Reclamation returns to the native movement system; newer captures can replace older programs after recovery.
  if(phase[k]===1)retire(k,now,true);
  pending[k]=fullCell[k]&&!(a.root===native[k]&&b.root!==a.root)?1:0;
  lifetime[k]=42+40*h(winner,loser,serial);
  own[k]=winner;engaged[k]=1;imprint[k]=1+movement*4+heading;arrival[k]=now+depth*.85;a.area++;b.area--;a.success++;b.loss++;a.reserve=clamp(a.reserve-.006);b.reserve=clamp(b.reserve+.002);stats.transfers++;
  if(!b.area)stats.extinctions++;
  return true;
 }
 function active(){return lineages.filter(t=>t.area>0);}
 function cap(t){return Math.max(t.baseArea*1.8+12,valid*.17);}
 function familyCap(rootId){return Math.max(initial[rootId]+valid*.18,valid*.52);}
 function tickFitness(signals){
  for(const t of active()){
   const s=signals[t.root]||{},base=initial[t.root]||1,pressure=clamp(t.area/Math.max(1,t.baseArea),0,3);
   const local=localTotals[t.id],mix=local&&local.n?.22*Math.min(1,local.n/Math.max(1,t.area)):0;
   const pop=clamp((s.population||0)/base*.6,0,1),energy=clamp((s.energy||0)*(1-mix)+(local?.pulse||0)/Math.max(1,local?.n||0)*mix),dormancy=clamp(s.dormancy||0),resource=clamp((s.resource??.5)*(1-mix)+(local?.reserve||0)/Math.max(1,local?.n||0)*mix);
   t.reserve=clamp(t.reserve+(.009+.021*resource+.013*energy)-(.01+.013*pressure));
   const target=clamp(.20+.22*pop+.20*energy+.15*resource+.12*t.reserve+.13*t.trait-.24*dormancy-.12*Math.max(0,pressure-1));
   t.fitness+=(target-t.fitness)*.32;
   const ease=(v,target)=>v+Math.sign(target-v)*Math.min(Math.abs(target-v),1.2);
   t.dx=ease(t.dx,t.targetX);t.dy=ease(t.dy,t.targetY);
  }
 }
 function deriveMovement(winner,loser,k,now){
  const a=lineages[winner],b=lineages[loser],A=regions[a.root],B=regions[b.root];
  const av=(A.signature||0)*31+(A.motionFamily||0)*17+(A.secondaryFamily||0)*7;
  const bv=(B.signature||0)*29+(B.motionFamily||0)*13+(B.secondaryFamily||0)*5;
  // The movement family is a mutation of the two grammars meeting at this front.
  return Math.floor(h(av,bv,winner*257+loser*31+Math.floor(now/8)+k%17)*6);
 }
 function growth(now){
  const familyArea=new Int32Array(regions.length);for(const t of active())familyArea[t.root]+=t.area;
  const cycle=(now+(seed%7))%47;
  if(cycle>35){fronts=[];activeFront=null;return;}
  const major=cycle>23,limit=major?3:2,bests=new Map();
  for(let k=0;k<N;k++){
   const loser=own[k];if(loser<0||now-last[k]<16)continue;const b=lineages[loser],seen=new Set();
   around(k,z=>{
    const winner=own[z];if(winner===loser||seen.has(winner)||!canTransfer(k,winner))return;seen.add(winner);const a=lineages[winner];
    if(a.area>=cap(a)||a.area<3||now-a.born<5||(a.root!==b.root&&familyArea[a.root]>=familyCap(a.root)))return;
    let contact=0;around(k,v=>{if(own[v]===winner)contact++;});
    const diff=a.fitness-b.fitness,scar=memory[k]?Math.min(.085,memory[k]*.012):0,reclaim=prev[k]===winner?.036:0;
    const previous=fronts.find(f=>f.winner===winner&&f.loser===loser&&now-f.time<12);
    const continuation=previous?Math.max(0,.055-.003*(Math.abs(k%cols-previous.k%cols)+Math.abs((k/cols|0)-(previous.k/cols|0)))):0;
    const weak=b.area<b.baseArea*.25?.025:0;
    if(diff<.012&&!reclaim)return;
    const score=diff+.016*(contact-1)+reclaim+weak+continuation-scar+.01*h(k,winner,serial)+(a.root!==b.root?.022:0);
    const key=winner+":"+loser,old=bests.get(key);
    if(score>.032&&(!old||score>old.score))bests.set(key,{k,z,winner,loser,score});
   });
  }
  const selected=[],used=new Set(),next=[];
  for(const f of [...bests.values()].sort((a,b)=>b.score-a.score)){
   if(used.has(f.winner)||used.has(f.loser))continue;
   selected.push(f);used.add(f.winner);used.add(f.loser);if(selected.length>=limit)break;
  }
  for(const f of selected){
   const {winner,loser,k,z}=f,a=lineages[winner],b=lineages[loser],movement=deriveMovement(winner,loser,k,now);
   const maxPatch=major?22:14;
   const budget=Math.min(maxPatch,Math.max(6,Math.round(6+f.score*33)),Math.max(0,Math.floor(cap(a)-a.area)),a.root===b.root?maxPatch:Math.max(0,Math.floor(familyCap(a.root)-familyArea[a.root])));
   const cx=k%cols,cy=k/cols|0,vertical=(z%cols)===(k%cols),style=h(winner,loser,Math.floor(now/18));
   const queue=[k],seen=new Set(queue),depths=new Map([[k,0]]);let changed=0;
   const heading=vertical?(k>z?2:3):(k>z?0:1);
   const priority=v=>{const dx=Math.abs(v%cols-cx),dy=Math.abs((v/cols|0)-cy),across=vertical?dx:dy,depth=vertical?dy:dx;return depth*(style>.58?1.05:1.7)+across*(style>.58?1.65:.85)+h(v,winner,Math.floor(now/12))*.45;};
   while(queue.length&&changed<budget){
    queue.sort((a,b)=>priority(b)-priority(a));const v=queue.pop();
    if(own[v]!==loser||now-last[v]<16||!b.area)continue;
    let contact=false;around(v,q=>{if(own[q]===winner)contact=true;});if(!contact)continue;
    if(transfer(v,winner,now,movement,depths.get(v)||0,heading)){changed++;if(a.root!==b.root){familyArea[a.root]++;familyArea[b.root]--;}around(v,q=>{if(own[q]===loser&&!seen.has(q)){seen.add(q);depths.set(q,(depths.get(v)||0)+1);queue.push(q);}});}
   }
   if(changed){stats.events++;stats.movementEvents=(stats.movementEvents||0)+1;stats.lastMovementMode=movement;next.push({winner,loser,k,time:now,movement});}
  }
  fronts=next;activeFront=next[0]||null;peakFronts=Math.max(peakFronts,next.length);
 }
 function components(id){
  const seen=new Uint8Array(N),groups=[];
  for(let k=0;k<N;k++)if(own[k]===id&&!seen[k]){
   const group=[k];seen[k]=1;for(let j=0;j<group.length;j++)around(group[j],z=>{if(own[z]===id&&!seen[z]){seen[z]=1;group.push(z);}});
   groups.push(group);
  }
  return groups.sort((a,b)=>b.length-a.length);
 }
 function bud(t,cells,now,fragment){
  if(cells.length<5||t.area-cells.length<5||active().length>=regions.length+9)return false;
  const child=create(t.root,t.id,cells.length,now);child.reserve=t.reserve*.85;for(const k of cells){own[k]=child.id;engaged[k]=1;}t.area-=cells.length;t.lastSplit=now;
  if(fragment)stats.fragments++;else stats.divisions++;
  return true;
 }
 function succession(now){
  if(active().length>=regions.length+9)return;
  // First recognise physically disconnected islands, then allow one successful lineage to divide.
  for(const t of active()){
   if(t.area<12||now-t.lastSplit<14)continue;const g=components(t.id);
   if(g.length>1&&g[1].length>=6&&g[1].length<=t.area*.45&&bud(t,g[1],now,true))return;
  }
  const candidates=active().filter(t=>t.area>=Math.max(24,t.baseArea*.48)&&t.fitness>.43&&now-t.lastSplit>19&&now-t.born>19&&t.success>=Math.max(6,Math.round(t.baseArea*.025))).sort((a,b)=>(b.fitness+.06*b.reserve)-(a.fitness+.06*a.reserve));
  for(const t of candidates){
   const main=components(t.id)[0];if(!main||main.length<24)continue;
   let xmin=cols,xmax=0,ymin=rows,ymax=0;for(const k of main){const x=k%cols,y=k/cols|0;xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}
   const xAxis=xmax-xmin>=ymax-ymin,lo=xAxis?xmin:ymin,hi=xAxis?xmax:ymax,cut=Math.floor(lo+(hi-lo)*(.34+.27*h(t.id,serial,9)));
   if(hi-lo<4)continue;
   const high=h(t.id,serial,91)<.5,eligible=k=>high?(xAxis?k%cols:k/cols|0)>cut:(xAxis?k%cols:k/cols|0)<=cut;
   const allowed=new Set(main.filter(eligible)),start=allowed.values().next().value;if(start===undefined)continue;
   const part=[start];allowed.delete(start);for(let j=0;j<part.length;j++)around(part[j],z=>{if(allowed.delete(z))part.push(z);});
   if(part.length>=10&&part.length>=t.area*.22&&part.length<=t.area*.65&&bud(t,part,now,false))return;
  }
 }
 function advance(now,signals){
  if(now<clock)return false;
  // Do not catch up after hidden-tab suspension; only simulated time drives the territory.
  sampleTime=now;clock=now+1.7;serial++;localMetabolism(signals);tickFitness(signals);if(now>=4)growth(now);
  if(now>=splitDue){succession(now);splitDue=now+12;}
  transportLifecycle(now);updateMap();return true;
 }
 function diagnostics(){
  const a=active(),mass=a.reduce((n,v)=>n+v.area,0),changed=own.reduce((n,id,k)=>n+(id>=0&&lineages[id].root!==native[k]?1:0),0);
  let activePulses=0,transportWaiting=0;const modes=new Set();
  for(let k=0;k<N;k++)if(imprint[k]){modes.add((imprint[k]-1)>>2);const age=sampleTime-arrival[k];if(age>=0&&age<18)activePulses++;if(pending[k])transportWaiting++;}
  return {...stats,territories:a.length,originalTerritories:initial.filter(v=>v>0).length,coveredCells:mass,validCells:valid,changedCells:changed,redistributionLimitPercent:25,redistributionLimitCells:redistributionLimit,redistributionAccounting:redistributed===changed,changedPercent:Math.round(changed/Math.max(1,valid)*1000)/10,front:fronts.length,peakFronts,imprintedCells:localCount,imprintedPercent:Math.round(localCount/Math.max(1,valid)*1000)/10,activePulses,pendingCount,expressedCount,transportCells,transportPercent:Math.round(transportCells/Math.max(1,valid)*1000)/10,transportAreaPercent:100*transportPixels/Math.max(1,validPixels),recoveringCells,recoveringPercent:Math.round(recoveringCells/Math.max(1,valid)*1000)/10,transportWaiting,transportStarts,transportRetirements,transportRecovered,transportSuperseded,transportLimit,transportPixelLimit:pixelLimit,transportPixels,recoveringPixels,transportBudgetOK:transportCells+recoveringCells<=transportLimit&&transportPixels+recoveringPixels<=pixelLimit,movementModes:modes.size,localActivity:meanPulse,areaConserved:mass===valid,lineages:a.map(v=>({id:v.id,parent:v.parent,root:v.root,area:v.area,fitness:v.fitness}))};
 }
 updateMap();return {cols,rows,step,map,advance,diagnostics,get dirty(){return dirty;},clean(){dirty=false;}};
}
root.ResetTerritory06_07={createTerritory};
})(typeof window!=='undefined'?window:globalThis);
