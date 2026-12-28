// Geometry and sequence planning for Portrait Studies. All coordinates are source-image pixels.
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
export const median=a=>quantile(a,.5);
export function quantile(a,t){if(!a.length)return 0;const b=[...a].sort((x,y)=>x-y),i=clamp(t,0,1)*(b.length-1),j=Math.floor(i);return b[j]+(b[Math.min(j+1,b.length-1)]-b[j])*(i-j)}
const hypot=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
const eyePairs=[[33,133,159,145,468],[362,263,386,374,473]];
export function eyeGeometry(p){
  const L=midpoint(p[33],p[133]),R=midpoint(p[362],p[263]);
  return {mid:midpoint(L,R),distance:hypot(L,R),angle:Math.atan2(R[1]-L[1],R[0]-L[0])};
}
export function faceMetrics(p,blend={}){
  const e=eyeGeometry(p),co=Math.cos(e.angle),si=Math.sin(e.angle),d=Math.max(1,e.distance);
  const norm=q=>[(co*(q[0]-e.mid[0])+si*(q[1]-e.mid[1]))/d,(-si*(q[0]-e.mid[0])+co*(q[1]-e.mid[1]))/d];
  const nose=norm(p[1]),chin=norm(p[152]),mouth=norm(midpoint(p[13],p[14]));
  let eyes=[];
  for(const [a,b,u,l,i] of eyePairs){
    const left=norm(p[a]),right=norm(p[b]),top=norm(p[u]),bottom=norm(p[l]),width=right[0]-left[0],opening=bottom[1]-top[1];
    if(p[i]&&width>.14&&opening>.018){const iris=norm(p[i]);eyes.push({x:clamp((iris[0]-(left[0]+right[0])/2)/width,-.5,.5),y:clamp((iris[1]-(top[1]+bottom[1])/2)/Math.max(opening,.04),-.5,.5),opening:opening/width})}
  }
  const open=mean(eyePairs.map(([a,b,u,l])=>hypot(p[u],p[l])/Math.max(1,hypot(p[a],p[b]))));
  const irisX=mean(eyes.map(x=>x.x)),irisY=mean(eyes.map(x=>x.y));
  const direction=clamp(irisX*3.8,-1,1);
  const vertical=clamp(irisY*3.2,-1,1);
  const smile=(blend.mouthSmileLeft||0)+(blend.mouthSmileRight||0);
  const frown=(blend.mouthFrownLeft||0)+(blend.mouthFrownRight||0)+(blend.browDownLeft||0)+(blend.browDownRight||0);
  return {nose:nose[0],direction,vertical,irisY,horizontalEyes:eyes.map(e=>e.x),verticalEyes:eyes.map(e=>e.y),eyeOpen:open,irisReliable:eyes.length===2&&eyes.every(e=>e.opening>.085&&Math.abs(e.x)<.46&&Math.abs(e.y)<.48)&&Math.abs(eyes[0].x-eyes[1].x)<.19&&Math.abs(eyes[0].y-eyes[1].y)<.24,emotion:clamp(smile-frown*.65,-1,1),
    mouthOpen:hypot(p[13],p[14])/d,chin:chin[1],mouth:mouth[1],roll:e.angle,eyeDistance:d};
}
function pointBounds(points){return {x0:Math.min(...points.map(p=>p[0])),y0:Math.min(...points.map(p=>p[1])),x1:Math.max(...points.map(p=>p[0])),y1:Math.max(...points.map(p=>p[1]))}}
const faceOutline=[10,152,234,454,127,356,172,397,33,263,1,13,14];
let fitCache=new WeakMap(),zoom=.92; export function setZoom(value){zoom=clamp(value,.80,1.12);fitCache=new WeakMap()}
export function fitRecord(x,w,h,mode){
  if(!x||!x.width||!x.height||w<=0||h<=0)return null;
  const key=mode+':'+w+':'+h,cache=fitCache.get(x)||new Map();fitCache.set(x,cache);if(cache.has(key))return cache.get(key);
  let fit=computeFit(x,w,h,mode);cache.set(key,fit);return fit;
}
function computeFit(x,w,h,mode){
  const I=x.width,J=x.height,pad=Math.min(I,J)*.014;
  let mid,angle=0,scale,ax=w*.5,ay=h*.39,important=[],desired, maxScale, maxShift;
  if(mode==='group'){
    if(!x.people||x.people.length<2||x.people.length>7)return null;
    const points=x.people.map(p=>p.mid),b=pointBounds(points),spread=Math.max(1,b.x1-b.x0),vertical=Math.max(1,b.y1-b.y0);
    mid=[(b.x0+b.x1)/2,(b.y0+b.y1)/2];ay=h*.40;
    const d=median(x.people.map(p=>p.distance));
    desired=Math.min(w*.66/spread,h*.37/vertical,h*.105/d);
    scale=desired*zoom;maxScale=2.1;maxShift=.19;
    important=x.people.flatMap(p=>p.outline);
  }else if(mode==='figure'){
    if(!x.body||!x.heightBody||!x.body.every(p=>p.every(Number.isFinite)))return null;
    const body=x.body,b=pointBounds(body);mid=[(b.x0+b.x1)/2,(b.y0+b.y1)/2];ay=h*.50;
    desired=Math.min(h*.79/Math.max(1,b.y1-b.y0),w*.78/Math.max(1,b.x1-b.x0));
    scale=desired*zoom;maxScale=1.20;maxShift=.07;important=body;
  }else{
    if(!x.p||x.p.length<455)return null;
    const e=eyeGeometry(x.p);if(e.distance<8||Math.abs(e.angle)>(mode==='borrowed'?.36:.45))return null;
    angle=e.angle;mid=e.mid;desired=Math.min(w*.222,h*.165)/e.distance;
    if(mode==='borrowed'){const co=Math.cos(angle),si=Math.sin(angle),chin=x.p[152],brow=x.p[10],mouth=midpoint(x.p[13],x.p[14]);const dy=p=>-si*(p[0]-mid[0])+co*(p[1]-mid[1]);const ratios=[dy(chin)/e.distance, -dy(brow)/e.distance,dy(mouth)/e.distance];if(ratios.some(v=>!Number.isFinite(v)||v<=0))return null;const correction=clamp(Math.pow(1.35/ratios[0],.22)*Math.pow(.85/ratios[1],.12)*Math.pow(.82/ratios[2],.12),.90,1.10);desired*=correction;}
    scale=desired*zoom;maxScale=mode==='borrowed'?1.35:1.20;maxShift=mode==='borrowed'?.135:.035;important=faceOutline.map(i=>x.p[i]);
  }
  if(!Number.isFinite(scale)||scale<=0)return null;
  const co=Math.cos(angle),si=Math.sin(angle);
  const inverseCorners=[[0,0],[w,0],[0,h],[w,h]].map(([u,v])=>[co*(u-ax)-si*(v-ay),si*(u-ax)+co*(v-ay)]);
  const B=pointBounds(inverseCorners);
  if(mode==="borrowed"&&scale<=2.35)scale=Math.min(scale,1.47);
  scale=Math.max(scale,(B.x1-B.x0)/(I-2*pad),(B.y1-B.y0)/(J-2*pad))*1.001;
  if(scale>desired*maxScale||(mode==='borrowed'&&scale>1.48))return null;
  const mx=clamp(mid[0],pad-B.x0/scale,I-pad-B.x1/scale),my=clamp(mid[1],pad-B.y0/scale,J-pad-B.y1/scale);
  if(Math.hypot(mx-mid[0],my-mid[1])*scale>Math.min(w,h)*maxShift)return null;
  mid=[mx,my];
  const map=p=>[ax+scale*(co*(p[0]-mx)+si*(p[1]-my)),ay+scale*(-si*(p[0]-mx)+co*(p[1]-my))];
  const margin=mode==='group'?Math.min(w,h)*.025:Math.min(w,h)*.035;
  const screen=important.map(map);if(screen.some(p=>!p.every(Number.isFinite)||p[0]<margin||p[1]<margin||p[0]>w-margin||p[1]>h-margin))return null;
  // Actual onscreen landmarks are the matching coordinates, not source-relative locations.
  const normal=p=>{let q=map(p);return [q[0]/w,q[1]/h]};
  let shape,people;
  if(mode==='group'){
    people=x.people.map(p=>({mid:normal(p.mid),size:p.distance*scale/h,look:p.direction||0})).sort((a,b)=>a.mid[0]-b.mid[0]);
    if(median(people.map(p=>p.size))<.031)return null;
  }else if(mode==='figure'){shape=x.body.map(normal)}
  else{shape=[33,133,362,263,168,1,2,98,327,61,291,13,14,152,10,234,454].map(i=>normal(x.p[i]));if(mode==='borrowed'){const eye=(shape[0][1]+shape[3][1])/2,chin=shape[13][1],forehead=shape[14][1],span=Math.abs(shape[3][0]-shape[0][0]);if(chin-eye<.075||chin-eye>.35||eye-forehead<.045||eye-forehead>.25||span<.12||span>.39)return null;}}
  return {mid,angle,scale,ax,ay,shape,people,zoom:scale/desired,quality:clamp(1-(scale/desired-1)*.8,0,1)};
}
export function layoutDistance(a,b){
  if(!a?.length||!b?.length)return 6;
  // Assignment instead of sorting by index: preserves a face's position, scale and gaze.
  if(a.length!==b.length)return 3+Math.abs(a.length-b.length)*1.2;
  const n=a.length,size=1<<n,dp=new Float64Array(size);dp.fill(Infinity);dp[0]=0;
  for(let mask=0;mask<size;mask++){if(!Number.isFinite(dp[mask]))continue;let i=0;for(let k=mask;k;k&=k-1)i++;if(i===n)continue;
    for(let j=0;j<n;j++)if(!(mask&(1<<j))){
      const u=a[i],v=b[j],cost=Math.hypot((u.mid[0]-v.mid[0])*1.4,u.mid[1]-v.mid[1])*5+Math.abs(Math.log(Math.max(.001,u.size)/Math.max(.001,v.size)))*.7+Math.abs(u.look-v.look)*.10;
      const next=mask|(1<<j);dp[next]=Math.min(dp[next],dp[mask]+cost);
    }
  }return dp[size-1]/n;
}
const faceWeights=[2,3,3,2,2,4,3,2,2,1.1,1.1,1.6,1.6,2,1.5,1,1];
function shapeDistance(a,b,mode){
  if(!a?.length||a.length!==b?.length)return 5;
  let sum=0,weights=0;for(let i=0;i<a.length;i++){let weight=mode==='figure'?[2,1,1,1,2,2,1,1,1,1,2,2,2,2][i]||1:faceWeights[i]||1;sum+=weight*Math.hypot((a[i][0]-b[i][0])*1.2,a[i][1]-b[i][1]);weights+=weight}return sum/weights*25;
}
export function distance(a,b,mode){
  if(!a||!b)return 0;
  let comp=mode==='group'?layoutDistance(a.fit.people,b.fit.people)*3.6:shapeDistance(a.fit.shape,b.fit.shape,mode)*(mode==='figure'?3:4.6);
  const tone=Math.abs((a.light||105)-(b.light||105))/255;
  const color=a.palette&&b.palette?mean(a.palette.map((p,i)=>Math.abs(p-b.palette[i])))/255:0;
  return comp+tone*.75+color*.45;
}
export function mirroredRecord(a){
  const fit=a.fit;
  const shape=fit.shape?.map(p=>[1-p[0],p[1]]);
  // Exchange corresponding anatomical sides, retaining landmark order.
  const order=[3,2,1,0,4,5,6,8,7,10,9,11,12,13,14,16,15];
  return {...a,original:a,mirrored:true,direction:-a.direction,nose:-a.nose,yaw:-a.yaw,fit:{...fit,shape:shape?.map((_,i)=>shape[order[i]])}};
}
function prepare(records,w,h,mode){
  return records.map(x=>{const fit=fitRecord(x,w,h,mode);return fit&&{...x,fit,quality:(x.quality??1)*fit.quality}}).filter(Boolean);
}
export function gazeBank(records,w,h){
  return prepare(records,w,h,'borrowed').filter(x=>!x.mirrored&&x.irisReliable&&x.eyeOpen>.065&&Math.abs(x.nose)<.39&&[x.direction,x.vertical,x.nose].every(Number.isFinite));
}
// Screen regions use the same eligibility predicate for collection, counts and playback.
export const gazeRegions=['Top left','Top middle','Top right','Middle left','Centre','Middle right','Bottom left','Bottom middle','Bottom right'].map((label,i)=>({label,x:i%3-1,y:Math.floor(i/3)-1}));
export const gazeZone=v=>v< -1/3?-1:v>1/3?1:0;
const yaw=x=>clamp(x.nose*2.8,-1,1);
// Fuse measured pupil positions in eyelid coordinates. A head turn or
// a search term alone cannot establish a direction.
export function classify(x,pixels){
 const lx=x.horizontalEyes,ly=x.verticalEyes;
 const px=pixels.map(p=>p.x),py=pixels.map(p=>p.y);
 const model=x.verticalModelEyes||[];
 if([lx,ly,px,py].some(a=>a?.length!==2||!a.every(Number.isFinite)))return null;
 if(px.some((v,i)=>Math.abs(v-lx[i])>.16)||py.some((v,i)=>Math.abs(v-ly[i])>.22))return null;
 const horizontal=mean(lx)*.7+mean(px)*.3;
 const vertical=mean(ly)*.58+mean(py)*.42;
 const sx=Math.sign(horizontal),sy=Math.sign(vertical);
 const both=(a,s,min)=>a.every(v=>v*s>=min);
 let col=0,row=0;
 // Estimate orientation relative to the eye line rather than the frame.
 // A turned head counts only with supporting gaze in the same direction.
 const turn=clamp(x.nose*2.65,-1,1);
 const coupled=horizontal*turn>0&&Math.abs(turn)>.26;
 if(Math.abs(horizontal)>=(coupled?.024:.049)){
   if(!both(lx,sx,-.022)||!both(px,sx,-.035)||mean(px)*sx<.009||x.nose*sx<-.15)return null;
   col=sx;
 }else if(Math.abs(x.nose)>.27||lx.some(v=>Math.abs(v)>.115))return null;
 // The upper lid follows the iris. Measure displacement against the two
 // eye corners as well as the opening, especially for a lowered gaze.
 const corner=pixels.map(p=>p.corner),iris=pixels.map(p=>p.irisCorner);
 if(![...corner,...iris].every(Number.isFinite))return null;
 const downModel=model.length===2&&both(model,1,.055);
 const upModel=model.length===2&&both(model,-1,.045);
 const stable=Math.abs(py[0]-py[1])<.18&&Math.abs(corner[0]-corner[1])<.065;
 const up=stable&&!downModel&&both(corner,-1,.018)&&both(iris,-1,.018)&&
   both(ly,-1,.052)&&both(py,-1,.018)&&vertical<=(upModel?-.081:-.107);
 const down=stable&&!upModel&&both(corner,1,.014)&&both(iris,1,.012)&&(
   (both(ly,1,.018)&&both(py,1,-.015)&&vertical>=.037)||
   ((downModel||both(iris,1,.047))&&both(corner,1,.036)&&both(iris,1,.03)&&both(py,1,-.042)&&both(ly,1,-.04)));
 // A lowered lid can keep the pupil near the centre of its opening.
 // Use the nose tip relative to mouth and eye line as a separate pitch cue.
 let pitch=.57;
 if(x.p?.length>=478){
  const e=eyeGeometry(x.p);
  const dy=q=>(q[1]-e.mid[1])*Math.cos(e.angle)-(q[0]-e.mid[0])*Math.sin(e.angle);
  pitch=dy(x.p[1])/Math.max(1,dy(midpoint(x.p[13],x.p[14])));
 }
 const lifted=stable&&!downModel&&pitch<.46&&mean(iris)<-.027&&mean(corner)<-.022&&
   both(iris,-1,.009)&&both(corner,-1,.006)&&vertical<-.043&&both(ly,-1,.012);
 const lowered=stable&&!upModel&&(pitch>.645||downModel)&&
   both(iris,1,-.012)&&both(corner,1,-.012)&&mean(iris)>.003&&
   mean(corner)>0&&both(ly,1,-.04)&&vertical>.009;
 if(up||lifted)row=-1;
 else if(down||lowered)row=1;
 else if(Math.abs(vertical)>.108||Math.abs(mean(corner))>.065||ly.some(v=>Math.abs(v)>.18))return null;
 const strength=row?row*clamp(Math.max(Math.abs(vertical)*4,Math.abs(mean(corner))*9),.36,1):clamp(vertical*3,-.25,.25);
 return {region:(row+1)*3+col+1,direction:clamp(horizontal*4.6+(coupled?turn*.36:0),-1,1),
   vertical:strength,verticalConfirmed:row!==0,verticalEvidenceVersion:104};
}
export function continuousGazeEligible(x){
 return !!x&&!x.mirrored&&x.irisReliable&&x.eyeOpen>.065&&Math.abs(x.nose)<.39&&
  Number.isInteger(x.region)&&x.region>=0&&x.region<9&&x.verticalEvidenceVersion===104&&
  [x.direction,x.vertical].every(Number.isFinite);
}
export function matchesGaze(x,zx,zy){
 return continuousGazeEligible(x)&&x.region%3===zx+1&&Math.floor(x.region/3)===zy+1;
}
export function gazeCoverage(bank){
 const counts=Array(9).fill(0);
 for(const x of bank)if(continuousGazeEligible(x))counts[x.region]++;
 return counts;
}
export function continuousGazeMatch(x,gx,gy){
 return matchesGaze(x,gazeZone(gx),gazeZone(gy));
}
export function steerAxis(value,previous,band){
 const z=gazeZone(previous);
 if(z!==gazeZone(value)&&Math.abs(Math.abs(value)-1/3)<band&&Math.abs(z-gazeZone(value))===1)
   return Math.sign(value)*(1/3+(z?.001:-.001));
 return value;
}
export function chooseGaze(bank,gx,gy,previous,recent=[],zx=null,zy=null,variation=null){
 if(!bank.length)return null;
 zx=zx??gazeZone(gx);zy=zy??gazeZone(gy);
 const valid=x=>continuousGazeMatch(x,gx,gy);
 const error=x=>Math.hypot((x.direction-gx)*3.4,(x.vertical-gy)*3.8,(yaw(x)-gx*.8)*1.65);
 const ranked=bank.filter(valid).map(x=>({x,e:error(x),align:previous?shapeDistance(x.fit?.shape,previous.fit?.shape,'borrowed'):0})).sort((a,b)=>a.e-b.e);
 if(!ranked.length)return null;
 const min=ranked[0].e;
 const eligible=ranked.filter(z=>z.e<=min+.12);
 const score=z=>z.e*32+z.align*6+(recent.includes(z.x.hash)?.18:0);
 const baseline=eligible.reduce((a,b)=>score(a)<=score(b)?a:b);
 let selected=baseline;
 if(variation){
   // All alternatives satisfy the exact same gaze region. Permit only a modest
   // extra directional error and landmark displacement relative to the reliable match.
   const compatible=ranked.filter(z=>z.e<=min+.38&&z.align<=baseline.align+.25);
   const prior=variation.history||[];
   const last=prior.at(-1);
   const alternatives=compatible.filter(z=>z.x.hash!==last&&z.x.hash!==previous?.hash);
   const pool=alternatives.length?alternatives:compatible.filter(z=>z.x.hash!==last);
   if(pool.length){
     // Visit unused paintings first; when exhausted, favour the least recently seen.
     const unseen=pool.filter(z=>!prior.includes(z.x.hash));
     const fresh=unseen.length?unseen:pool;
     const weights=fresh.map(z=>Math.exp(-Math.max(0,score(z)-score(baseline))*.16)*(recent.includes(z.x.hash)?.35:1)*(unseen.length?1:1+Math.max(0,prior.length-1-prior.lastIndexOf(z.x.hash))));
     let draw=(variation.random||Math.random)()*weights.reduce((a,b)=>a+b,0);
     selected=fresh.at(-1);
     for(let i=0;i<fresh.length;i++){draw-=weights[i];if(draw<0){selected=fresh[i];break}}
   }
 }
 return {best:selected.x,error:selected.e,minimum:min,previousError:previous&&valid(previous)?error(previous):Infinity};
}
function groupCohort(bank){
  let by=new Map();for(let x of bank){let n=x.fit.people.length;if(!by.has(n))by.set(n,[]);by.get(n).push(x)}
  let best=null,rank=-Infinity;
  for(let [n,items] of by){
    if(items.length<2)continue;
    const sample=items.filter((_,i)=>i%Math.max(1,Math.floor(items.length/36))===0).slice(0,48);
    for(let anchor of sample){
      let near=items.map(x=>({x,d:layoutDistance(x.fit.people,anchor.fit.people)})).filter(z=>z.d<.78).sort((a,b)=>a.d-b.d);
      const close=near.filter(z=>z.d<.45).length;
      const s=Math.log1p(near.length)*2+Math.log1p(close)*1.6+Math.min(n,4)*.16-mean(near.slice(0,24).map(z=>z.d));
      if(near.length>=2&&s>rank){rank=s;best=near.map(z=>z.x)}
    }
  }
  return best||[];
}
export function planSequence(records,w,h,mode){
  let bank=prepare(records,w,h,mode);
  if(mode==='borrowed')bank=bank.filter(x=>x.irisReliable&&x.eyeOpen>.065&&Math.abs(x.nose)<.39);
  if(mode==='group')bank=groupCohort(bank);
  if(mode==='history')bank=bank.filter(x=>x.date>0);
  if(bank.length<2)return [];
  const len=Math.min(bank.length,mode==='group'?38:mode==='figure'?44:mode==='history'?48:52);
  const stats={};for(let k of ['direction','vertical','emotion','mouthOpen','date','gestureX','gestureY']){let a=bank.map(x=>x[k]||0);stats[k]=[quantile(a,.06),quantile(a,.94)]}
  const range=(k,t)=>stats[k][0]+(stats[k][1]-stats[k][0])*clamp(t,0,1),phase=i=>i/len*Math.PI*2;
  const targets=Array.from({length:len},(_,i)=>{
    let t=phase(i),u=(1-Math.cos(t))/2;
    if(mode==='history')return {date:range('date',u),direction:range('direction',.5+.16*Math.sin(t)),vertical:range('vertical',.5)};
    if(mode==='expression')return {emotion:range('emotion',u),mouthOpen:range('mouthOpen',.25+.35*u),direction:range('direction',.5)};
    if(mode==='figure')return {gestureX:range('gestureX',.5+.5*Math.sin(t)),gestureY:range('gestureY',.5+.5*Math.cos(t))};
    if(mode==='group')return {direction:range('direction',.5+.35*Math.sin(t)),vertical:range('vertical',.5+.20*Math.sin(t*2))};
    if(mode==='borrowed')return {direction:0,vertical:0};
    return {direction:range('direction',.5+.5*Math.sin(t)),vertical:range('vertical',.5+.35*Math.sin(t*2))};
  });
  function unary(x,q){
    let s=(1-x.quality)*.8;
    for(let [k,v] of Object.entries(q)){const span=Math.max(k==='date'?50:.14,stats[k][1]-stats[k][0]);s+=Math.abs((x[k]||0)-v)/span*(k==='date'?5:k==='emotion'?4:k==='mouthOpen'?.7:k==='vertical'?.65:2.1)}
    return s;
  }
  const slots=targets.map(q=>bank.map((x,i)=>({i,c:unary(x,q)})).sort((a,b)=>a.c-b.c).slice(0,Math.min(bank.length,Math.max(70,len+12))));
  const memo=new Map();
  const pair=(i,j)=>{if(i===j)return 20;let key=Math.min(i,j)*bank.length+Math.max(i,j);if(!memo.has(key))memo.set(key,distance(bank[i],bank[j],mode));return memo.get(key)};
  let beam=slots[0].slice(0,10).map(q=>({path:[q.i],cost:q.c,used:new Set([q.i])}));
  for(let s=1;s<len;s++){
    let next=[];
    for(let b of beam)for(let q of slots[s]){
      if(b.used.has(q.i))continue;
      let prev=b.path.at(-1),d=pair(prev,q.i);
      let cost=b.cost+q.c+d*(mode==='history'?1.05:1.7)+(s===len-1?pair(q.i,b.path[0])*2:0);
      if(bank[prev].artist&&bank[prev].artist===bank[q.i].artist)cost+=.22;
      next.push({b,i:q.i,cost});
    }
    if(!next.length)break;
    next.sort((a,b)=>a.cost-b.cost);
    beam=next.slice(0,10).map(z=>({path:[...z.b.path,z.i],used:new Set([...z.b.used,z.i]),cost:z.cost}));
  }
  if(!beam.length)return [];
  return beam[0].path.map(i=>bank[i]);
}



