// Run with node tests/world.mjs. No DOM, network, video decoder or packages needed.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../versions/v.01/world.js',import.meta.url),'utf8');
const {firstAudience,step,edge} = runInNewContext(source+`
  let seed=7;
  Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
  ({firstAudience,step,edge})
`);
let w=firstAudience();
const opening=w.cast.map(a=>a.id).join(',');
for (let tick=1;tick<=6*1128;tick++) {
  const count=w.cast.length;
  step(w,.1,(tick%1128)/10);
  assert(w.cast.length>=count);
  if (tick===35) assert(w.cast.some(a=>a.kind==='trunk' && a.x>edge));
  if (tick===300) {
    // Restoring a frame on a cue must not trigger the same exit twice.
    const afterCue=w.cast.length;
    w=JSON.parse(JSON.stringify(w));
    step(w,.001,29.999);
    step(w,.1,30);
    assert.equal(w.cast.length,afterCue);
  }
  if (tick%1128===0) {
    assert.equal(w.cast.slice(0,5).map(a=>a.id).join(','),opening);
    assert.equal(w.cast.filter(a=>a.kind==='lamp').length,tick/1128);
    assert(w.cast.every((a,i)=>a.id===i+1 && Number.isFinite(a.x+a.y+a.size)));
  }
}
assert(w.visits>0 && w.meetings>0);
assert(w.cast.some(a=>a.kind==='basket'));
console.log('Six reels passed.',w.cast.length,'inhabitants,',w.visits,'returns,',w.meetings,'meetings.');
