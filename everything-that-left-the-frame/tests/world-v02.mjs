import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const src=readFileSync(new URL('../versions/v.02/world.js',import.meta.url),'utf8');
const {firstAudience,step,edge}=runInNewContext(src+'\n({firstAudience,step,edge})');
let w=firstAudience(),last;
for(let i=1;i<=11280;i++){
 step(w,.02,(i%5640)*.02);
 const a=w.cast.find(a=>a.kind==='trunk');
 if(a&&i<175){if(last!=null)assert(a.x>=last-1e-7);last=a.x;}
 assert(w.cast.every(a=>Number.isFinite(a.x+a.y+a.size+a.cycle)));
}
assert(w.cast.some(a=>a.kind==='trunk'&&a.x>edge));
assert(w.cast.filter(a=>a.kind==='lamp').length===2);
console.log('v.02 crossing continuity and two reels passed');
