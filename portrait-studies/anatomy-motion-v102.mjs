export {clamp,mean,median,eyeGeometry,faceMetrics} from './loops-composition-v101.mjs';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
let zoom=.92;
export function setZoom(z){zoom=clamp(z,.8,1.12)}
const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// Anchor on the pelvis. Raising a hand shouldn't shift or shrink the entire body.
export function fitRecord(x,w,h){
 const p=x?.body;
 if(!p||p.length!==16||!p.every(q=>q.every(Number.isFinite)))return null;
 const hip=mid(p[7],p[8]),shoulder=mid(p[1],p[2]),torso=distance(hip,shoulder);
 const leg=i=>distance(p[i],p[i+2])+distance(p[i+2],p[i+4]);
 const length=distance(p[0],shoulder)+torso+(leg(7)+leg(8))/2;
 if(!(torso>.14*length&&torso<.48*length&&length>1))return null;
 const pad=.014*Math.min(x.width,x.height),margin=.026*Math.min(w,h);
 const lo=Math.max(w/(x.width-2*pad),h/(x.height-2*pad))*1.001;
 const aim=.73*h*zoom/length;
 const limits=[w,h].map((size,i)=>{
  const coords=p.map(q=>q[i]);
  return [Math.min(...coords),Math.max(...coords),size,i?x.height:x.width];
 });
 let hi=1.4;
 for(const [min,max,size,source] of limits){
  if(min<=pad||max>=source-pad)return null;
  hi=Math.min(hi,(size-2*margin)/(max-min));
 }
 if(hi<lo||hi<aim*.72||lo>aim*1.42)return null;
 const scale=clamp(aim,lo,hi),offset=[];
 for(const [i,[min,max,size,source]] of limits.entries()){
  const lower=Math.max(size-(source-pad)*scale,margin-min*scale);
  const upper=Math.min(-pad*scale,size-margin-max*scale);
  if(lower>upper+.01)return null;
  offset.push(clamp(size*(i?.49:.50)-hip[i]*scale,lower,upper));
 }
 const shape=p.map(([x,y])=>[(x*scale+offset[0])/w,(y*scale+offset[1])/h]);
 if(Math.abs(mid(shape[7],shape[8])[0]-.5)>.16)return null;
 return {scale,angle:0,mid:hip,ax:hip[0]*scale+offset[0],ay:hip[1]*scale+offset[1],shape};
}

// Compare screen-space joints in units of frame height, consistently ordering
// left/right by the shoulder line even for a sitter facing away.
const weights=[5,4,4,2,2,2,2,5,5,3,3,3,3,1,1,2];
function vector(fit,aspect){
 const p=fit.shape.map(([x,y])=>[x*aspect,y]);
 if(p[1][0]>p[2][0])for(let i=1;i<15;i+=2)[p[i],p[i+1]]=[p[i+1],p[i]];
 return p.flat();
}
function jump(a,b){
 let sum=0,total=0,peak=0,core=0;
 for(let j=0;j<16;j++){
  const k=j*2,d=(a[k]-b[k])**2+(a[k+1]-b[k+1])**2;
  if(weights[j]>=4)core=Math.max(core,d);
  peak=Math.max(peak,d);sum+=weights[j]*d;total+=weights[j];
 }
 if(core>.105**2||peak>.26**2)return Infinity;
 return Math.sqrt(sum/total)+.20*Math.sqrt(peak);
}
function bend(a,b,c){
 let sum=0;
 for(let i=0;i<a.length;i++)sum+=(a[i]-2*b[i]+c[i])**2;
 return Math.sqrt(sum/16);
}
export function planSequence(records,w,h){
 const bank=[];
 for(const x of records){
  const fit=fitRecord(x,w,h);
  if(fit)bank.push({...x,fit,pose:vector(fit,w/h)});
 }
 if(bank.length<2)return [];
 const n=bank.length,edges=new Map();
 function neighbours(i){
  if(!edges.has(i)){
   const list=[];
   for(let j=0;j<n;j++)if(j!==i){
    const d=jump(bank[i].pose,bank[j].pose);
    if(d<.118)list.push({j,d});
   }
   edges.set(i,list.sort((a,b)=>a.d-b.d).slice(0,12));
  }
  return edges.get(i);
 }
 // Grow several paths, penalising reversals of joint velocity. Only close a
 // cycle over a tested edge. Sparse collections retrace the same safe cuts.
 let best=[],score=-Infinity;
 const pose=i=>bank[i].pose;
 for(let seed=0;seed<Math.min(32,n);seed++){
  const start=Math.floor(seed*n/Math.min(32,n));
  let beam=[{path:[start],cost:0}];
  for(let step=1;step<20&&beam.length;step++){
   const next=[];
   for(const {path,cost} of beam){
    const i=path.at(-1),prev=path.at(-2);
    for(const {j,d} of neighbours(i)){
     if(path.includes(j))continue;
     const value=cost+d+(step>1?.48*bend(pose(prev),pose(i),pose(j)):0);
     const route=[...path,j],back=jump(pose(j),pose(start));
     const close=step>=2&&back<.105;
     const seam=close?back+.48*(bend(pose(i),pose(j),pose(start))+bend(pose(j),pose(start),pose(path[1]))):.22;
     const rank=.34*Math.log1p(step)-(value+seam)/(step+1)*3+(close?.07:0);
     if(rank>score){score=rank;best=close?route:route.concat(route.slice(1,-1).reverse())}
     next.push({path:route,cost:value});
    }
   }
   const ends=new Set();
   beam=next.sort((a,b)=>a.cost-b.cost).filter(q=>{
    const end=q.path.at(-1);if(ends.has(end))return false;ends.add(end);return true;
   }).slice(0,6);
  }
 }
 return best.map(i=>bank[i]);
}
