import {fitRecord} from '../portrait-studies/anatomy-motion-v102.mjs';
export {fitRecord,setZoom,clamp,mean,median,eyeGeometry,faceMetrics} from '../portrait-studies/anatomy-motion-v102.mjs';

// Eight bars. Each row describes the two wrists, torso tilt, foot separation
// and knee lift. Interpolate targets only. Frames are unaltered paintings.
const bars=[
 [0,0,0,.1,0],[.9,.2,-.6,.5,.25],[.3,1,.65,.7,.45],
 [.8,.8,0,.3,.8],[.15,.2,-.45,1,.12],[1,.4,.8,.6,.65],
 [1,1,0,.8,1],[.15,.7,-.65,.35,.5]
];
const clamp=x=>Math.max(0,Math.min(1,x));
export function planSequence(records,w,h){
 const bank=[];
 for(const x of records){
  const fit=fitRecord(x,w,h);if(!fit)continue;
  const p=fit.shape.map(([u,v])=>[u*w/h,v]);
  if(p[1][0]>p[2][0])for(let i=1;i<15;i+=2)[p[i],p[i+1]]=[p[i+1],p[i]];
  const hip=(p[7][0]+p[8][0])/2;
  const arm=i=>clamp(.5+(p[i-4][1]-p[i][1])*2.65);
  const f=[arm(5),arm(6),clamp(.5+4*(p[0][0]-hip)),clamp(3*Math.abs(p[11][0]-p[12][0])),clamp(5*Math.abs(p[11][1]-p[12][1]))];
  bank.push({...x,fit,f,p:p.flat()});
 }
 if(bank.length<2)return [];
 const len=Math.min(32,bank.length);
 const norm=bank.map(x=>x.f.slice());
 for(let j=0;j<5;j++){
  const values=bank.map(x=>x.f[j]).sort((a,b)=>a-b);
  const lo=values[Math.floor(values.length*.05)],hi=values[Math.floor(values.length*.94)];
  norm.forEach(f=>f[j]=.65*clamp((f[j]-lo)/Math.max(.12,hi-lo))+.35*f[j]);
 }
 const slots=Array.from({length:len},(_,i)=>{
  const t=i*8/len,b=Math.floor(t),u=(1-Math.cos(Math.PI*(t-b)))/2;
  const target=bars[b].map((v,j)=>v+(bars[(b+1)%8][j]-v)*u);
  target[2]=(target[2]+1)/2;
  return norm.map((f,k)=>({k,c:f.reduce((s,v,j)=>s+(v-target[j])**2*(j<2?1.4:.8),0)}))
   .sort((a,b)=>a.c-b.c).slice(0,56);
 });
 function cut(i,j,k){
  const a=bank[i]?.p,b=bank[j].p,c=bank[k].p;
  let sum=0;
  for(let q=0;q<c.length;q++){
   const core=q<6||(q>=14&&q<18);
   sum+=(core?7:1)*((c[q]-b[q])**2+(a?.36:0)*(c[q]-2*b[q]+(a?.[q]??0))**2);
  }
  return sum*2;
 }
 let beam=slots[0].slice(0,12).map(({k,c})=>({path:[k],cost:c}));
 for(let s=1;s<len;s++){
  const next=[];
  for(const {path,cost} of beam)for(const {k,c} of slots[s]){
   if(path.includes(k))continue;
   let v=cost+c+cut(path.at(-2),path.at(-1),k);
   if(s===len-1)v+=cut(path.at(-1),k,path[0])+cut(k,path[0],path[1]??k);
   next.push({cost:v,path:[...path,k]});
  }
  beam=next.sort((a,b)=>a.cost-b.cost).slice(0,16);
 }
 return beam[0].path.map(i=>bank[i]);
}
