/* RESET v.05 / 02 — persistent spatial ecology, independent of native render coordinates. */
(function(root){
'use strict';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
function createTerritory({width,height,regions,ids,seed,step=12}){
 const cols=Math.ceil(width/step),rows=Math.ceil(height/step),N=cols*rows;
 const own=new Int32Array(N).fill(-1),native=new Int32Array(N).fill(-1),prev=new Int32Array(N).fill(-1),last=new Float32Array(N).fill(-1000),memory=new Uint16Array(N),map=new Float32Array(N*4);
 const neighbors=new Int32Array(N*4).fill(-1),lineages=[],initial=new Int32Array(regions.length),stats={transfers:0,reclaims:0,divisions:0,fragments:0,extinctions:0,events:0,remembered:0};
 let clock=0,serial=0,splitDue=24,dirty=true,valid=0,activeFront=null;
 const h=(a,b,c)=>{let n=Math.imul(a+seed,374761393)+Math.imul(b+c,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;};
 for(let k=0;k<N;k++){
  const x=k%cols,y=k/cols|0,px=Math.min(width-1,x*step+(step>>1)),py=Math.min(height-1,y*step+(step>>1)),id=ids[(py*width+px)*4]-1;
  if(id<0||id>=regions.length)continue;
  own[k]=native[k]=id;initial[id]++;valid++;
  neighbors.set([x>0?k-1:-1,x+1<cols?k+1:-1,y>0?k-cols:-1,y+1<rows?k+cols:-1],k*4);
 }
 function create(rootId,parent,area,now){
  const p=parent>=0?lineages[parent]:null,id=lineages.length;
  const pitch=Math.max(2,regions[rootId].pitch||5);
  const t={id,root:rootId,parent,area,baseArea:area,born:now,fitness:p?p.fitness:.5,trait:p?clamp(p.trait+(h(id,rootId,17)-.5)*.12,.1,.9):.35+.3*h(id,0,19),reserve:.5,success:0,loss:0,lastSplit:now,dx:p?p.dx:0,dy:p?p.dy:0,targetX:p?p.targetX:0,targetY:p?p.targetY:0};
  if(p){const dir=h(id,rootId,29)<.5?-1:1;if(h(id,rootId,31)<.5)t.targetX=clamp(t.targetX+dir*pitch,-2*pitch,2*pitch);else t.targetY=clamp(t.targetY+dir*pitch,-2*pitch,2*pitch);}
  lineages.push(t);return t;
 }
 for(let i=0;i<regions.length;i++)create(i,-1,initial[i],0);
 function around(k,fn){for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z>=0&&own[z]>=0)fn(z);}}
 function updateMap(){
  for(let k=0;k<N;k++){const id=own[k],j=k*4;if(id<0){map[j]=0;map[j+1]=map[j+2]=map[j+3]=0;continue;}const t=lineages[id];map[j]=t.root+1;map[j+1]=Math.round(t.dx);map[j+2]=Math.round(t.dy);map[j+3]=(t.root!==native[k]||map[j+1]!==0||map[j+2]!==0)?1:0;}
  dirty=true;
 }
 function reflect(v,a,n){if(n<=1)return a;const span=2*(n-1),z=((v-a)%span+span)%span;return a+Math.min(z,span-z);}
 function sample(x,y){
  const k=Math.min(rows-1,Math.floor(y/step))*cols+Math.min(cols-1,Math.floor(x/step)),j=k*4;
  if(!map[j+3])return y*width+x;
  const r=regions[map[j]-1];return reflect(y+map[j+2],r.y,r.h)*width+reflect(x+map[j+1],r.x,r.w);
 }
 function transfer(k,winner,now){
  const loser=own[k],a=lineages[winner],b=lineages[loser];if(loser===winner||loser<0)return false;
  if(prev[k]===winner)stats.reclaims++;if(!memory[k])stats.remembered++;memory[k]=Math.min(65535,memory[k]+1);prev[k]=loser;last[k]=now;
  own[k]=winner;a.area++;b.area--;a.success++;b.loss++;a.reserve=clamp(a.reserve-.006);b.reserve=clamp(b.reserve+.002);stats.transfers++;
  if(!b.area)stats.extinctions++;
  return true;
 }
 function active(){return lineages.filter(t=>t.area>0);}
 function cap(t){return Math.max(t.baseArea*1.8+12,valid*.17);}
 function familyCap(rootId){return Math.max(initial[rootId]+valid*.18,valid*.52);}
 function tickFitness(signals){
  for(const t of active()){
   const s=signals[t.root]||{},base=initial[t.root]||1,pressure=clamp(t.area/Math.max(1,t.baseArea),0,3);
   const pop=clamp((s.population||0)/base*.6,0,1),energy=clamp(s.energy||0),dormancy=clamp(s.dormancy||0),resource=clamp(s.resource??.5);
   t.reserve=clamp(t.reserve+(.009+.021*resource+.013*energy)-(.01+.013*pressure));
   const target=clamp(.20+.22*pop+.20*energy+.15*resource+.12*t.reserve+.13*t.trait-.24*dormancy-.12*Math.max(0,pressure-1));
   t.fitness+=(target-t.fitness)*.32;
   const ease=(v,target)=>v+Math.sign(target-v)*Math.min(Math.abs(target-v),.65);
   t.dx=ease(t.dx,t.targetX);t.dy=ease(t.dy,t.targetY);
  }
 }
 function growth(now){
  let best=null;const familyArea=new Int32Array(regions.length);for(const t of active())familyArea[t.root]+=t.area;
  for(let k=0;k<N;k++){
   const loser=own[k];if(loser<0||now-last[k]<12)continue;const b=lineages[loser],seen=new Set();
   around(k,z=>{
    const winner=own[z];if(winner===loser||seen.has(winner))return;seen.add(winner);const a=lineages[winner];
    if(a.area>=cap(a)||a.area<2||now-a.born<8||(a.root!==b.root&&familyArea[a.root]>=familyCap(a.root))) return;
    let contact=0;around(k,v=>{if(own[v]===winner)contact++;});
    const diff=a.fitness-b.fitness,scar=memory[k]?Math.min(.10,memory[k]*.014):0,reclaim=prev[k]===winner?.045:0;
    const weak=b.area<Math.max(4,b.baseArea*.20)?.025:0;
    const continuation=activeFront&&activeFront.winner===winner&&activeFront.loser===loser&&now-activeFront.time<10?Math.max(0,.045-.003*(Math.abs(k%cols-activeFront.k%cols)+Math.abs((k/cols|0)-(activeFront.k/cols|0)))):0;
    if(diff<.025&&!reclaim)return;
    const score=diff+.021*(contact-1)+reclaim+weak+continuation-scar+.012*h(k,winner,serial);
    if(score>.045&&(!best||score>best.score))best={k,winner,loser,score};
   });
  }
  if(!best){activeFront=null;return;}
  const {winner,loser,k}=best;const a=lineages[winner],b=lineages[loser],budget=Math.min(12,Math.max(3,Math.round(4+best.score*24)),Math.max(1,Math.floor(cap(a)-a.area)),a.root===b.root?12:Math.max(1,Math.floor(familyCap(a.root)-familyArea[a.root])));
  const candidates=[k],queued=new Set(candidates);let changed=0;
  for(let i=0;i<candidates.length&&changed<budget;i++){
   const z=candidates[i];if(own[z]!==loser||now-last[z]<12||!b.area)continue;
   let front=false;around(z,v=>{if(own[v]===winner)front=true;});if(!front)continue;
   // Grow one contiguous strip. No scattered takeover pixels.
   if(transfer(z,winner,now)){changed++;around(z,v=>{if(own[v]===loser&&!queued.has(v)){queued.add(v);candidates.push(v);}});}
  }
  if(changed){stats.events++;activeFront={winner,loser,k,time:now};}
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
  if(cells.length<5||t.area-cells.length<5||active().length>=regions.length+6)return false;
  const child=create(t.root,t.id,cells.length,now);child.reserve=t.reserve*.85;for(const k of cells)own[k]=child.id;t.area-=cells.length;t.lastSplit=now;
  if(fragment)stats.fragments++;else stats.divisions++;
  return true;
 }
 function succession(now){
  if(active().length>=regions.length+6)return;
  // First recognise physically disconnected islands, then allow one successful lineage to divide.
  for(const t of active()){
   if(t.area<12||now-t.lastSplit<14)continue;const g=components(t.id);
   if(g.length>1&&g[1].length>=6&&g[1].length<=t.area*.45&&bud(t,g[1],now,true))return;
  }
  const candidates=active().filter(t=>t.area>=Math.max(24,t.baseArea*.48)&&t.fitness>.43&&now-t.lastSplit>24&&now-t.born>24&&t.success>=Math.max(4,Math.round(t.baseArea*.04))).sort((a,b)=>(b.fitness+.06*b.reserve)-(a.fitness+.06*a.reserve));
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
  clock=now+1.7;serial++;tickFitness(signals);if(now>=7)growth(now);
  if(now>=splitDue){succession(now);splitDue=now+15;}
  updateMap();return true;
 }
 function diagnostics(){
  const a=active(),mass=a.reduce((n,t)=>n+t.area,0),changed=own.reduce((n,id,k)=>n+(id>=0&&lineages[id].root!==native[k]?1:0),0);
  return {...stats,territories:a.length,originalTerritories:initial.filter(v=>v>0).length,coveredCells:mass,validCells:valid,changedCells:changed,changedPercent:Math.round(changed/Math.max(1,valid)*1000)/10,front:activeFront?1:0,areaConserved:mass===valid,lineages:a.map(t=>({id:t.id,parent:t.parent,root:t.root,area:t.area,fitness:t.fitness}))};
 }
 updateMap();return {cols,rows,step,map,advance,sample,diagnostics,get dirty(){return dirty;},clean(){dirty=false;}};
}
root.ResetTerritory02={createTerritory};
})(typeof window!=='undefined'?window:globalThis);
