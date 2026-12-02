/* RESET v.05 / 03 — persistent spatial ecology, independent of native render coordinates. */
(function(root){
'use strict';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
function createTerritory({width,height,regions,ids,seed,step=12}){
 const cols=Math.ceil(width/step),rows=Math.ceil(height/step),N=cols*rows;
 const own=new Int32Array(N).fill(-1),native=new Int32Array(N).fill(-1),prev=new Int32Array(N).fill(-1),last=new Float32Array(N).fill(-1000),memory=new Uint16Array(N),map=new Float32Array(N*4);
 const neighbors=new Int32Array(N*4).fill(-1),lineages=[],initial=new Int32Array(regions.length),stats={transfers:0,reclaims:0,divisions:0,fragments:0,extinctions:0,events:0,remembered:0};
 let clock=0,serial=0,splitDue=19,dirty=true,valid=0,activeFront=null,fronts=[],peakFronts=0;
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
  const t={id,root:rootId,parent,area,baseArea:area,born:now,fitness:p?p.fitness:.5,trait:p?clamp(p.trait+(h(id,rootId,17)-.5)*.12,.1,.9):.35+.3*h(id,0,19),reserve:.5,success:0,loss:0,lastSplit:now,dx:p?p.dx:0,dy:p?p.dy:0,targetX:p?p.targetX:0,targetY:p?p.targetY:0,variant:p?(1+(p.variant+1+Math.floor(h(id,rootId,47)*2))%3):0};
  if(p){const dir=h(id,rootId,29)<.5?-1:1;if(h(id,rootId,31)<.5)t.targetX=clamp(t.targetX+dir*pitch,-2*pitch,2*pitch);else t.targetY=clamp(t.targetY+dir*pitch,-2*pitch,2*pitch);}
  lineages.push(t);return t;
 }
 // Hard ceiling on simultaneously reassigned native territory, not lifetime transfers.
 const redistributionLimit=Math.floor(valid/10);
 let redistributed=0;
 function redistributionDelta(k,winner){return Number(lineages[winner].root!==native[k])-Number(lineages[own[k]].root!==native[k]);}
 function canTransfer(k,winner){return redistributed+redistributionDelta(k,winner)<=redistributionLimit;}
 for(let i=0;i<regions.length;i++)create(i,-1,initial[i],0);
 function around(k,fn){for(let d=0;d<4;d++){const z=neighbors[k*4+d];if(z>=0&&own[z]>=0)fn(z);}}
 function updateMap(){
  for(let k=0;k<N;k++){const id=own[k],j=k*4;if(id<0){map[j]=0;map[j+1]=map[j+2]=map[j+3]=0;continue;}const t=lineages[id];map[j]=t.root+1;map[j+1]=Math.round(t.dx);map[j+2]=Math.round(t.dy);map[j+3]=t.variant?1+t.variant:(t.root!==native[k]||map[j+1]!==0||map[j+2]!==0)?1:0;}
  dirty=true;
 }
 function reflect(v,a,n){if(n<=1)return a;const span=2*(n-1),z=((v-a)%span+span)%span;return a+Math.min(z,span-z);}
 function sample(x,y){
  const k=Math.min(rows-1,Math.floor(y/step))*cols+Math.min(cols-1,Math.floor(x/step)),j=k*4;
  if(!map[j+3])return y*width+x;
  const r=regions[map[j]-1],v=map[j+3];let xx=x+map[j+1],yy=y+map[j+2];
  if(v===2){const u=xx-r.x;xx=r.x+yy-r.y;yy=r.y-u;}
  else if(v===3){xx=2*r.x+r.w-1-xx;}
  else if(v===4){const u=xx-r.x;xx=r.x-(yy-r.y);yy=r.y+u;}
  return reflect(yy,r.y,r.h)*width+reflect(xx,r.x,r.w);
 }
 function transfer(k,winner,now){
  const loser=own[k],a=lineages[winner],b=lineages[loser];if(loser===winner||loser<0||!canTransfer(k,winner))return false;
  redistributed+=redistributionDelta(k,winner);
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
   const ease=(v,target)=>v+Math.sign(target-v)*Math.min(Math.abs(target-v),1.2);
   t.dx=ease(t.dx,t.targetX);t.dy=ease(t.dy,t.targetY);
  }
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
   const {winner,loser,k,z}=f,a=lineages[winner],b=lineages[loser];
   const maxPatch=major?28:19;
   const budget=Math.min(maxPatch,Math.max(9,Math.round(9+f.score*42)),Math.max(0,Math.floor(cap(a)-a.area)),a.root===b.root?maxPatch:Math.max(0,Math.floor(familyCap(a.root)-familyArea[a.root])));
   const cx=k%cols,cy=k/cols|0,vertical=(z%cols)===(k%cols),style=h(winner,loser,Math.floor(now/18));
   const queue=[k],seen=new Set(queue);let changed=0;
   const priority=v=>{const dx=Math.abs(v%cols-cx),dy=Math.abs((v/cols|0)-cy),across=vertical?dx:dy,depth=vertical?dy:dx;return depth*(style>.58?1.05:1.7)+across*(style>.58?1.65:.85)+h(v,winner,Math.floor(now/12))*.45;};
   while(queue.length&&changed<budget){
    queue.sort((a,b)=>priority(b)-priority(a));const v=queue.pop();
    if(own[v]!==loser||now-last[v]<16||!b.area)continue;
    let contact=false;around(v,q=>{if(own[q]===winner)contact=true;});if(!contact)continue;
    if(transfer(v,winner,now)){changed++;if(a.root!==b.root){familyArea[a.root]++;familyArea[b.root]--;}around(v,q=>{if(own[q]===loser&&!seen.has(q)){seen.add(q);queue.push(q);}});}
   }
   if(changed){stats.events++;next.push({winner,loser,k,time:now});}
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
  const child=create(t.root,t.id,cells.length,now);child.reserve=t.reserve*.85;for(const k of cells)own[k]=child.id;t.area-=cells.length;t.lastSplit=now;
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
  clock=now+1.7;serial++;tickFitness(signals);if(now>=4)growth(now);
  if(now>=splitDue){succession(now);splitDue=now+12;}
  updateMap();return true;
 }
 function diagnostics(){
  const a=active(),mass=a.reduce((n,t)=>n+t.area,0),changed=own.reduce((n,id,k)=>n+(id>=0&&lineages[id].root!==native[k]?1:0),0);
  return {...stats,territories:a.length,originalTerritories:initial.filter(v=>v>0).length,coveredCells:mass,validCells:valid,changedCells:changed,redistributionLimitCells:redistributionLimit,redistributionLimitPercent:10,changedPercent:Math.round(changed/Math.max(1,valid)*1000)/10,front:fronts.length,peakFronts,areaConserved:mass===valid,lineages:a.map(t=>({id:t.id,parent:t.parent,root:t.root,area:t.area,fitness:t.fitness}))};
 }
 updateMap();return {cols,rows,step,map,advance,sample,diagnostics,get dirty(){return dirty;},clean(){dirty=false;}};
}
root.ResetTerritory03={createTerritory};
})(typeof window!=='undefined'?window:globalThis);
