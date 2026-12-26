import test from 'node:test';
import assert from 'node:assert/strict';
import {faceMetrics,gazeRegions,gazeZone,matchesGaze,gazeCoverage,chooseGaze} from './composition-gaze-v60.mjs';
import {directionalSources,selectSource} from './gaze-collection-v58.mjs';

// Synthetic landmarks with known pupils and head direction. Screen coordinates
// increase right and down. A rotated scan must give the same gaze after leveling.
function portrait(zx,zy,roll=0,id=0){
 const p=Array.from({length:478},()=>[200,200]);
 for(const [a,b,u,l,i,c] of [[33,133,159,145,468,150],[362,263,386,374,473,250]]){
  p[a]=[c-25,200];p[b]=[c+25,200];p[u]=[c,194];p[l]=[c,206];
  p[i]=[c+zx*7,200+zy*2.6];
 }
 p[1]=[200+zx*15,240];p[152]=[200,300];p[13]=[200,260];p[14]=[200,262];
 const co=Math.cos(roll),si=Math.sin(roll);
 return {id,hash:String(id),fit:{shape:[[.5,.4]]},...faceMetrics(p.map(([x,y])=>[co*x-si*y+150,si*x+co*y+150]))};
}
const bank=gazeRegions.map(({x,y},i)=>portrait(x,y,.12,i));
test('all nine regions agree between landmarks, coverage, and playback',()=>{
 assert.deepEqual(gazeCoverage(bank),Array(9).fill(1));
 for(const [i,{x,y}] of gazeRegions.entries()){
  assert.equal(gazeZone(x*.8),x);assert.equal(gazeZone(y*.8),y);
  assert.equal(chooseGaze(bank,x*.8,y*.8,null)?.best.id,i);
  assert.equal(chooseGaze(bank,0,0,bank[(i+1)%9],[],x,y)?.best.id,i);
  for(const [j,r] of gazeRegions.entries())assert.equal(matchesGaze(bank[i],r.x,r.y),i===j);
  const rest=bank.filter(p=>p.id!==i);
  assert.equal(gazeCoverage(rest)[i],0);
  assert.equal(chooseGaze(rest,x*.8,y*.8,bank[(i+1)%9]),null);
  assert.ok(selectSource(directionalSources(),gazeCoverage(rest),0,()=>.5).zones.includes(i));
 }
});
test('both eyes must agree; weak, neutral or opposite gaze is rejected',()=>{
 for(const [i,{x,y}] of gazeRegions.entries()){
  const p=bank[i];
  assert.equal(matchesGaze({...p,mirrored:true},x,y),false);
  assert.equal(matchesGaze({...p,irisReliable:false},x,y),false);
  assert.equal(matchesGaze({...p,eyeOpen:.01},x,y),false);
  assert.equal(matchesGaze({...p,horizontalEyes:undefined},x,y),false);
  if(x){
   assert.equal(matchesGaze({...p,direction:.18*x},x,y),false);
   assert.equal(matchesGaze({...p,horizontalEyes:[.14*x,-.02*x]},x,y),false);
   assert.equal(matchesGaze({...p,nose:-p.nose},x,y),false);
  }
  if(y){
   assert.equal(matchesGaze({...p,vertical:.20*y},x,y),false);
   assert.equal(matchesGaze({...p,verticalEyes:[.20*y,-.01*y]},x,y),false);
  }
  if(!x)assert.equal(matchesGaze({...p,direction:.4},x,y),false);
  if(!y)assert.equal(matchesGaze({...p,vertical:.5},x,y),false);
 }
});
test('uncertain boundaries cannot put one painting in two regions',()=>{
 const p=bank[4];
 for(let direction=-1;direction<=1;direction+=.025)for(let vertical=-1;vertical<=1;vertical+=.025){
  const record={...p,direction,vertical,nose:direction*.2,horizontalEyes:[direction/3.8,direction/3.8],verticalEyes:[vertical/3.2,vertical/3.2]};
  assert.ok(gazeCoverage([record]).reduce((a,b)=>a+b,0)<=1);
 }
});
test('broad source discovery remains available',()=>{
 assert.equal(selectSource([...directionalSources(),{cat:'general'}],Array(9).fill(0),3,()=>.5).cat,'general');
});
