import assert from 'node:assert/strict';
import {chooseGaze,gazeRegions,matchesGaze,gazeCoverage} from './composition-gaze-v66.mjs';
const shape=Array.from({length:17},(_,i)=>[.35+i*.015,.24+i*.026]);
const fixture=(zx,zy,n)=>({hash:`${zx}:${zy}:${n}`,direction:zx*.65,vertical:zy*.73,nose:zx*.16,irisReliable:true,eyeOpen:.15,horizontalEyes:[zx*.18,zx*.18],verticalEyes:[zy*.18,zy*.18],fit:{shape:shape.map(p=>[...p])}});
const bank=gazeRegions.flatMap(({x,y})=>[0,1,2,3].map(n=>fixture(x,y,n)));
assert.deepEqual(gazeCoverage(bank),Array(9).fill(4));
for(const {x,y} of gazeRegions){
 const hist=[];let previous=null;
 for(let i=0;i<12;i++){
   const p=chooseGaze(bank,x,y,previous,[],x,y,{history:hist,random:()=>.4}).best;
   assert(matchesGaze(p,x,y));assert.notEqual(p.hash,hist.at(-1));
   if(i<4)assert(!hist.includes(p.hash));
   const ix=hist.indexOf(p.hash);if(ix>=0)hist.splice(ix,1);
   hist.push(p.hash);previous=p;
 }
 const only=fixture(x,y,0);
 assert.equal(chooseGaze([only],x,y,only,[],x,y,{history:[only.hash]}).best.hash,only.hash);
 const wrong=fixture(x===0?1:0,y,7);
 assert.equal(chooseGaze([wrong],x,y,null,[],x,y,{history:[]}),null);
 const bad={...fixture(x,y,8),fit:{shape:shape.map(p=>[p[0]+.2,p[1]+.2])}};
 assert.notEqual(chooseGaze([only,bad],x,y,only,[],x,y,{history:[only.hash],random:()=>.99}).best.hash,bad.hash);
}
console.log('9 regions: cycling, no immediate repeats, single-image fallback, missing region and alignment guard all passed.');
