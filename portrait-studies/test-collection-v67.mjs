import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchesGaze} from './composition-gaze-v67.mjs';
import {selectSource,directionalSources} from './gaze-collection-v67.mjs';
const source=readFileSync(new URL('./engine-gaze-v67.js',import.meta.url),'utf8');
const readyImages=Function('return '+source.slice(source.indexOf('async function* readyImages'),source.indexOf('let scanStarted')))();
let release,active=0,peak=0;
const stall=new Promise(resolve=>release=resolve);
const jobs=Array.from({length:22},(_,preview)=>({preview}));
const seen=[];
for await(const {item} of readyImages(jobs,new AbortController().signal,async id=>{
 active++;peak=Math.max(peak,active);await (id?Promise.resolve():stall);active--;return id+1;
})){
 seen.push(item.preview);if(seen.length===21)release();
}
assert.equal(peak,8);assert.equal(seen.at(-1),0);assert.equal(new Set(seen).size,22);
const q=directionalSources(),counts=[0,0,0,3,9,1,0,0,0];
for(let i=0;i<6;i++)assert(selectSource(q,counts,i,()=>0).zones.every(z=>Math.floor(z/3)===(i%2)*2));
for(const sign of [-1,1]){
 const face={nose:0,eyeOpen:.18,irisReliable:true,direction:0,vertical:.42*sign,horizontalEyes:[0,0],verticalEyes:[.13*sign,.1325*sign]};
 assert(!matchesGaze(face,0,sign));
 face.verticalConfirmed=true;
 assert(matchesGaze(face,0,sign));assert(!matchesGaze(face,0,-sign));assert(!matchesGaze(face,0,0));
 face.verticalEyes[1]*=-1;assert(!matchesGaze(face,0,sign));
}
console.log('Queue, alternating priorities and bilateral vertical checks passed');