const assert=require('node:assert/strict');
const {createEcology}=require('./ecology.js');
for(let mode=0;mode<3;mode++){
 let seed=123+mode;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const width=100,height=80,owners=new Int16Array(width*height),conduct=new Float32Array(width*height);
 for(let k=0;k<owners.length;k++){owners[k]=Math.floor(k%width/25)+4*Math.floor((k/width|0)/20);conduct[k]=random()*.85;}
 const eco=createEcology({width,height,owners,conduct,regionCount:16,mode,random});
 const initial=eco.diagnostics();let early;
 for(let i=0;i<4800;i++){eco.step(.25);if(i===2399)early=eco.diagnostics();}
 const later=eco.diagnostics();
 assert.equal(later.invalid,0);assert.equal(later.population,later.occupied);
 assert.ok(later.population>0&&later.population<=later.capacity);
 assert.ok(later.births>early.births&&later.deaths>early.deaths);
 assert.ok(later.maxGeneration>1&&later.mutatedBirths>0&&later.crossBirths>0);
 assert.ok(later.crossings>early.crossings&&later.learningUpdates>early.learningUpdates);
 assert.notEqual(initial.genomeChecksum,later.genomeChecksum);
 assert.ok(later.activeLineages>1);
 assert.equal(later.geneCount,48);
 assert.ok(later.meanGenes.filter((v,i)=>Math.abs(v-initial.meanGenes[i])>.01).length>=30);
 assert.ok(later.varianceGenes.filter(v=>v>.01).length>=30);
 console.log(JSON.stringify({mode,early,later}));
}
