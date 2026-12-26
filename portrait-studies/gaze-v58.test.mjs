import assert from 'node:assert/strict';
import {gazeRegions,gazeCoverage,chooseGaze} from './composition-gaze-v58.mjs';
import {selectSource,directionalSources} from './gaze-collection-v58.mjs';
const bank=gazeRegions.map(({x,y},id)=>({id,direction:x*.6,vertical:y*.6,nose:x*.18,eyeOpen:.2,irisReliable:true}));
assert.deepEqual(gazeCoverage(bank),Array(9).fill(1));
for(const [i,{x,y}] of gazeRegions.entries()){
 assert.equal(chooseGaze(bank,x,y)?.best.id,i);
 const rest=bank.filter(p=>p.id!==i);
 assert.equal(chooseGaze(rest,x,y),null);
 const q=directionalSources();
 assert.ok(selectSource(q,gazeCoverage(rest),0).zones.includes(i));
 assert.equal(chooseGaze([{...bank[i],mirrored:true}],x,y),null);
 assert.equal(chooseGaze([{...bank[i],irisReliable:false}],x,y),null);
}
assert.ok(chooseGaze([{...bank[2],nose:.035}],1,-1));
assert.equal(chooseGaze([{...bank[2],nose:-.035}],1,-1),null);
assert.equal(chooseGaze([{...bank[2],vertical:0}],1,-1),null);
assert.equal(selectSource([...directionalSources(),{cat:'general'}],Array(9).fill(0),3).cat,'general');
