const assert=require('node:assert/strict');
const {createEcology}=require('./ecology-reversible.js');
for(let mode=0;mode<3;mode++){
 let seed=123+mode;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const width=60,height=60,owners=new Int16Array(width*height),conduct=new Float32Array(width*height);
 for(let k=0;k<owners.length;k++){owners[k]=Math.floor(k%width/15)+4*Math.floor((k/width|0)/15);conduct[k]=random()*.85;}
 const eco=createEcology({width,height,owners,conduct,regionCount:16,mode,random});
 let early;for(let i=0;i<4800;i++){eco.step(.25);if(i===2399)early=eco.diagnostics();}
 const x=eco.diagnostics();assert.equal(x.geneCount,56);assert.equal(x.invalid,0);assert.equal(x.population,x.occupied);assert.ok(x.population>0&&x.population<=x.capacity);
 assert.ok(x.moduleGains>early.moduleGains&&x.moduleLosses>early.moduleLosses&&x.births>early.births);
 assert.ok(x.feedbackCrossings>early.feedbackCrossings&&x.maxGeneration>1);
 assert.ok(x.moduleCounts.filter(n=>n>0).length>=3);assert.equal(x.moduleCounts.reduce((a,b)=>a+b,0),x.population);
 console.log(JSON.stringify({mode,population:x.population,generation:x.maxGeneration,moduleGains:x.moduleGains,moduleLosses:x.moduleLosses,feedbackCrossings:x.feedbackCrossings,activeLineages:x.activeLineages,immigrants:x.immigrants}));
}