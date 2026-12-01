'use strict';
(() => {
const SOURCES=[
[32005192,'Gül Işık','urban-street-scene-in-tokyo-with-pedestrian','street'],
[32005222,'Gül Işık','quiet-street-scene-in-urban-tokyo-japan','street'],
[32005196,'Gül Işık','street-scene-in-tokyo-with-modern-architecture','street'],
[37654619,'Iban Lopez Luna','quiet-street-in-tokyo-s-bustling-cityscape','street'],
[36924954,'Iban Lopez Luna','urban-alleyway-in-tokyo-during-daytime','street'],
[32403198,'Boris Dahm','street-corner-in-urban-japanese-cityscape','street'],
[31357896,'Weichen Tian','urban-street-scene-in-a-japanese-city','street'],
[35125678,'Huy Phan','authentic-narrow-street-in-tokyo-japan','street'],
[33333235,'Talha Resitoglu','quiet-japanese-street-with-overhead-wires','street'],
[27702762,'Mauricio Ortiz','a-street-with-power-lines-and-telephone-poles','street'],
[36925478,'Musa Ortaç','quiet-tokyo-street-with-japanese-road-markings','street'],
[33163084,'Pincalo','traditional-japanese-storefront-with-vending-machine','facade'],
[32416023,'Gül Işık','red-vending-machine-on-japanese-street-corner','facade'],
[30678894,'Gusti Mega','urban-street-scene-with-utility-pole-and-building','facade'],
[33713275,'Pexels photographer','urban-landscape-with-power-lines-and-apartment-building','facade'],
[33161222,'Pexels photographer','urban-kyoto-street-with-power-lines-and-buildings','facade'],
[37179597,'Mak_ jp','urban-street-scene-with-japanese-signage','facade'],
[7146296,'Pexels photographer','storefront-of-an-old-building','facade'],
[32005220,'Gül Işık','tokyo-street-with-vending-machines-and-apartments','facade'],
[16456839,'Szymon Shields','aerial-view-of-pedestrians-crossing-the-street-in-city','ground'],
[16470298,'Pexels photographer','pedestrians-crossing-the-street-in-japan','ground'],
[6859251,'Pexels photographer','photo-of-people-crossing-the-street','ground'],
[4607780,'Pexels photographer','people-walking-and-crossing-the-street','ground'],
[31863766,'Pexels photographer','urban-street-scene-in-japan-with-pedestrians-crossing','ground'],
[22856148,'Pexels photographer','a-zebra-crossing-and-buildings-in-the-shibuya-district-in-tokyo-japan','ground'],
[23735,'Pexels photographer','empty-city-streets-during-day','street'],
[33333223,'Pexels photographer','quiet-urban-street-in-japan-on-a-sunny-day','street'],
[37239259,'Iban Lopez Luna','vending-machines-and-convenience-store-in-tokyo','facade']
];
const canvas=document.querySelector('#art'),ctx=canvas.getContext('2d',{alpha:false}),notice=document.querySelector('#notice');
const W=1300,H=1000,N=112,TAU=Math.PI*2, clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), lerp=(a,b,t)=>a+(b-a)*t;
const ease=t=>{t=clamp(t,0,1);return t*t*t*(t*(t*6-15)+10)};
let seed=(Date.now()^Math.floor(Math.random()*4294967296))>>>0;
function rand(){seed=(seed+0x6d2b79f5)|0;let t=Math.imul(seed^seed>>>15,1|seed);t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296}
const range=(a,b)=>lerp(a,b,rand()),pick=a=>a[Math.floor(rand()*a.length)],choose=(p)=>rand()<p;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const photos=SOURCES.map(([id,credit,slug,role])=>({id,credit,slug,role}));
let library=[],byKey=new Map(),byPhoto=new Map(),nodes=[],serial=0,epoch=0,age=0,energy={},active=[],nextEvent=0,clock=0,previous=0,lastPaint=0,ready=false,sceneDirty=true,phase=0;
const memoryKey='elsewhere.v02.graph';
const palettes=['#898b82','#a19e91','#858983','#95988e','#a4a29b'];
let palette=palettes[0],targetPalette=palette,view={x:W/2,y:H/2,z:1},lastLog='';
const sourceList=document.querySelector('#sources');
for(const p of photos){const a=document.createElement('a');a.href='https://www.pexels.com/photo/'+p.slug+'-'+p.id+'/';a.textContent=p.credit==='Pexels photographer'?p.slug.replaceAll('-',' '):p.credit+' / '+p.slug.replaceAll('-',' ');a.target='_blank';a.rel='noopener';sourceList.append(a)}
function resize(){const b=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.round(b.width*d));canvas.height=Math.max(1,Math.round(b.height*d));sceneDirty=true;if(ready)draw()}
new ResizeObserver(resize).observe(canvas);resize();
function getImage(src){return new Promise(resolve=>{let img=new Image(),timer=setTimeout(()=>{img.onload=img.onerror=null;resolve(null)},11000);img.crossOrigin='anonymous';img.onload=()=>{clearTimeout(timer);resolve(img)};img.onerror=()=>{clearTimeout(timer);resolve(null)};img.src=src})}
async function load(p){
const image=await getImage('https://images.pexels.com/photos/'+p.id+'/pexels-photo-'+p.id+'.jpeg?auto=compress&cs=tinysrgb&w=1200');
if(!image)return null;
try{
const plate=document.createElement('canvas');const s=Math.min(1,1450/Math.max(image.naturalWidth,image.naturalHeight));plate.width=Math.round(image.naturalWidth*s);plate.height=Math.round(image.naturalHeight*s);
const pc=plate.getContext('2d');pc.drawImage(image,0,0,plate.width,plate.height);
const small=document.createElement('canvas');small.width=N;small.height=N;const sc=small.getContext('2d',{willReadFrequently:true});sc.drawImage(plate,0,0,N,N);const data=sc.getImageData(0,0,N,N).data;
p.img=plate;p.aspect=plate.width/plate.height;p.pix=data;
return p;
}catch(e){return null}
}
const px=(p,x,y)=>{const i=(clamp(Math.round(y*(N-1)),0,N-1)*N+clamp(Math.round(x*(N-1)),0,N-1))*4;return [p.pix[i]/255,p.pix[i+1]/255,p.pix[i+2]/255]};
const lum=c=>c[0]*.299+c[1]*.587+c[2]*.114;
function sample(p,x,y){const c=px(p,x,y),d=2/N;return [...c,lum(c),lum(px(p,x+d,y))-lum(px(p,x-d,y)),lum(px(p,x,y+d))-lum(px(p,x,y-d))]}
const sideXY=(s,t,inset=0)=>s===0?[1-inset,t]:s===1?[t,1-inset]:s===2?[inset,t]:[t,inset];
function profile(p,c,side){let a=[];for(let i=0;i<11;i++){const [u,v]=sideXY(side,.06+i*.088,.035),x=c.x+c.w*u,y=c.y+c.h*v;a.push(sample(p,x,y))}return a}
function describe(p,c,key){let edge=[0,1,2,3].map(s=>profile(p,c,s)),sum=0,l=0,l2=0,b=0;for(let i=0;i<8;i++)for(let j=0;j<8;j++){const t=sample(p,c.x+c.w*(i+.5)/8,c.y+c.h*(j+.5)/8);sum+=Math.hypot(t[4],t[5]);l+=t[3];l2+=t[3]*t[3];b+=Math.max(0,t[2]-(t[0]+t[1])/2)}
let detail=sum/64,contrast=Math.sqrt(Math.max(0,l2/64-(l/64)**2)),blue=b/64;
return {key,p,...c,edge,detail,contrast,blue,quality:clamp(detail*3+contrast*1.3-blue*.7,0,1),aspect:p.aspect*c.w/c.h}
}
function catalogue(p){
const shapes=[[.70,.78],[.48,.67],[.66,.42],[.32,.68],[.58,.30],[.28,.34],[.39,.46],[.78,.51]];
let i=0;
for(const [w,h] of shapes){for(let v=0;v<3;v++)for(let u=0;u<3;u++){const c={x:(1-w)*u/2,y:(1-h)*v/2,w,h};let d=describe(p,c,p.id+':'+i++);if(d.quality>.10){library.push(d);byKey.set(d.key,d);if(!byPhoto.has(p.id))byPhoto.set(p.id,[]);byPhoto.get(p.id).push(d)}}}
}
function match(a,b,s,angle=0){let A=a.edge[s],B=b.edge[(s+2)%4],col=0,shape=0,lines=0,signal=0,ca=Math.cos(angle),sa=Math.sin(angle);
for(let i=0;i<A.length;i++){const x=A[i],y=B[i];col+=Math.abs(x[0]-y[0])*.28+Math.abs(x[1]-y[1])*.36+Math.abs(x[2]-y[2])*.20;
if(i>0){const da=x[3]-A[i-1][3],db=y[3]-B[i-1][3];shape+=Math.abs(da-db)}
const gx=y[4]*ca-y[5]*sa,gy=y[4]*sa+y[5]*ca,mag=Math.min(Math.hypot(x[4],x[5]),Math.hypot(gx,gy));const dot=(x[4]*gx+x[5]*gy)/(Math.hypot(x[4],x[5])*Math.hypot(gx,gy)+.0001);lines+=mag*Math.abs(dot);signal+=mag;
}
return 1.05-col/11*1.75-shape/10*.95+lines/11*2.7+Math.min(.12,signal/11*.8)}
function rot(x,y,a){return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)]}
function bounds(n){const a=Math.abs(Math.cos(n.a)),b=Math.abs(Math.sin(n.a));const w=n.w*a+n.h*b,h=n.w*b+n.h*a;return{x:n.x-w/2,y:n.y-h/2,w,h}}
function overlap(a,b){let A=bounds(a),B=bounds(b);return Math.max(0,Math.min(A.x+A.w,B.x+B.w)-Math.max(A.x,B.x))*Math.max(0,Math.min(A.y+A.h,B.y+B.h)-Math.max(A.y,B.y))}
function shell(list=nodes){let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;for(const n of list){const q=bounds(n);x=Math.min(x,q.x);y=Math.min(y,q.y);r=Math.max(r,q.x+q.w);b=Math.max(b,q.y+q.h)}return{x,y,r,b,w:r-x,h:b-y}}
function children(n){return nodes.filter(x=>x.parent===n.id)}
function descendants(n){const list=[n];for(let i=0;i<list.length;i++)list.push(...children(list[i]));return list}
function leaf(n){return !nodes.some(x=>x.parent===n.id)}
function stats(n){const c=byKey.get(n.key);return c?energy[c.p.id]||0:0}
function make(c,x,y,w,h,a,parent,side,score=0){return {id:++serial,key:c.key,x,y,w,h,a,parent:parent?.id||0,side,born:epoch,score,cut:Math.floor(rand()*10000000),flip:choose(.5),oldX:x,oldY:y,oldA:a}}
function layoutCost(n,parent,desired){const q=bounds(n);if(q.x<100||q.y<72||q.x+q.w>W-100||q.y+q.h>H-72)return -20;const area=n.w*n.h;let occ=0,too=0;
for(const other of nodes){const ov=overlap(n,other);if(other.id===parent?.id){if(ov<area*.035||ov>area*.54)return -20;continue}const ratio=ov/Math.min(area,other.w*other.h);occ+=ov/area;if(ratio>.58)too+=ratio}
if(too>0.95||occ>.95)return -20;
const dx=(n.x-W*.5)/(W*.45),dy=(n.y-H*.5)/(H*.45),radius=Math.hypot(dx,dy);
const center=-Math.pow(Math.max(0,radius-.82),2)*4;
let structure=0;const flow=[[-.85,.35],[.85,-.42],[.28,.92],[-.25,-.96]][phase%4];structure=(dx*flow[0]+dy*flow[1])*.22;
const dir=desired===undefined?0:Math.cos(desired-n.a)*.04;return center+structure+dir-occ*1.2-too*.4+Math.min(.12,occ*.3)
}
function propose(parent,side,forceDifferent=false){const a=byKey.get(parent.key);if(!a)return null;
let best=null,bestScore=-19;const vertical=side%2===0,edge=vertical?parent.h:parent.w;
const counts={};for(const n of nodes){const c=byKey.get(n.key);if(c)counts[c.p.id]=(counts[c.p.id]||0)+1}
const existing=new Set(nodes.map(n=>n.key));const usedSide=children(parent).filter(n=>n.side===side).length;
if(usedSide>1)return null;
const related=byPhoto.get(a.p.id)||[];
for(let k=0;k<112;k++){
const c=pick(k<26&&!forceDifferent&&related.length?related:library);if(!c||existing.has(c.key)||(forceDifferent&&c.p.id===a.p.id)||c.quality<.17)continue;
if(c.aspect<.20||c.aspect>3.4)continue;
const relation=match(a,c,side),same=c.p.id===a.p.id;
const seam=side===0?c.x-(a.x+a.w):side===1?c.y-(a.y+a.h):side===2?a.x-(c.x+c.w):a.y-(c.y+c.h);
const along=vertical?Math.abs((a.y+a.h*.5)-(c.y+c.h*.5)):Math.abs((a.x+a.w*.5)-(c.x+c.w*.5));
const adjacency=same&&seam<.07&&seam>-.22&&along<.30?Math.max(0,1-Math.abs(seam+.06)*4-along*1.7):0;
if(same&&adjacency<.2)continue;
let a2=clamp(parent.a+range(-.20,.20),-.46,.46);
if(choose(.12))a2=clamp(parent.a+range(-.40,.40),-.55,.55);
let ratio=adjacency>.45?clamp(vertical?c.h/a.h:c.w/a.w,.4,1.5)*range(.93,1.07):range(.57,1.20);if(adjacency<.45&&choose(.22))ratio*=range(.46,.72);
const dim=clamp(edge*ratio,55,300);let w=vertical?dim*c.aspect:dim,h=vertical?dim:dim/c.aspect;const f=Math.min(1,365/Math.max(w,h));w*=f;h*=f;if(Math.min(w,h)<37)continue;
let tangent=adjacency>.45?(vertical?((c.y+c.h*.5)-(a.y+a.h*.5))/a.h:((a.x+a.w*.5)-(c.x+c.w*.5))/a.w)*edge*(side===2||side===3?-1:1):range(-.26,.26)*edge;
const d=side===0?0:side===1?Math.PI/2:side===2?Math.PI:-Math.PI/2;
const reach=(vertical?parent.w:parent.h)/2+(vertical?w:h)/2-Math.min(vertical?w:h,vertical?parent.w:parent.h)*range(.15,.32);
const [dx,dy]=rot(Math.cos(d)*reach-Math.sin(d)*tangent,Math.sin(d)*reach+Math.cos(d)*tangent,parent.a);
const n={x:parent.x+dx,y:parent.y+dy,w,h,a:a2};const spatial=layoutCost(n,parent,d);if(spatial<-10)continue;
const semantic=(side===1&&c.p.role==='ground'?.16:0)+(side===3&&c.p.role==='facade'?.10:0);
const novelty=(same?-.13:.17)-(counts[c.p.id]||0)*.055+(energy[c.p.id]||0)*.008;
const coherence=match(a,c,side,a2-parent.a);
const merit=spatial+coherence*1.6+relation*.15+c.quality*.65+semantic+novelty+adjacency*.78+range(-.13,.13)-c.blue*.25;
if(merit>bestScore){bestScore=merit;best={c,...n,score:coherence,merit}}
}
return best?Object.assign(make(best.c,best.x,best.y,best.w,best.h,best.a,parent,side,best.score),{merit:best.merit}):null
}
function grow(animated=true,preferred=null,forceDifferent=false){if(nodes.length>=54)return false;
let best=null,bestV=-20;
const parents=preferred?[preferred]:[...nodes].sort(()=>rand()-.5).slice(0,Math.min(nodes.length,9));
for(const parent of parents){if(children(parent).length>=3)continue;
const sides=[0,1,2,3].sort(()=>rand()-.5);for(const side of sides.slice(0,preferred?4:2)){const n=propose(parent,side,forceDifferent);if(!n)continue;
const degree=children(parent).length;const v=n.merit+.1*(degree===1)+range(0,.20)+Math.min(.22,(epoch-parent.born)*.008);
if(v>bestV){bestV=v;best=n}}}
if(!best)return false;
nodes.push(best);energy[byKey.get(best.key).p.id]=clamp((energy[byKey.get(best.key).p.id]||0)+.75,0,20);
if(animated){const parent=nodes.find(n=>n.id===best.parent);active.push({type:'birth',node:best,fromX:lerp(best.x,parent.x,.43),fromY:lerp(best.y,parent.y,.43),start:clock+range(0,400),dur:range(1900,3400)})}
return true
}
function save(){try{localStorage.setItem(memoryKey,JSON.stringify({seed,serial,epoch,phase,palette,energy,nodes}))}catch{}}
function restore(){try{const data=JSON.parse(localStorage.getItem(memoryKey));if(!data||!Array.isArray(data.nodes)||!data.nodes.length||data.nodes.length>60)return false;const kept=[];for(const n of data.nodes){if(!byKey.has(n.key)||!Number.isFinite(n.x+n.y+n.w+n.h+n.a)||n.w<=0||n.h<=0||(n.parent&&!kept.some(x=>x.id===n.parent)))continue;kept.push(n)}if(kept.length<14)return false;nodes=kept;serial=Math.max(data.serial||0,...nodes.map(x=>x.id));seed=data.seed||seed;epoch=data.epoch||0;phase=data.phase||0;energy=data.energy||{};palette=palettes.includes(data.palette)?data.palette:palettes[0];return true}catch{return false}}
function startGraph(){let pool=library.filter(c=>c.p.role==='street'&&c.w>.64&&c.h>.7&&c.quality>.32);if(!pool.length)pool=library.filter(c=>c.quality>.2);const root=pick(pool.length?pool:library);let h=range(270,340),w=clamp(h*root.aspect,220,385);h=w/root.aspect;if(h>370){h=370;w=h*root.aspect}
nodes=[make(root,W*.49,H*.47,w,h,range(-.10,.10),null,-1,1)];phase=Math.floor(range(0,4));palette=palettes[Math.floor(range(0,palettes.length))];
for(let i=0;i<42&&nodes.length<28;i++)grow(false,i<3?nodes[0]:null,i%4===0);save()
}
function prune(n){let gone=descendants(n);if(nodes.length-gone.length<16)return false;const ids=new Set(gone.map(x=>x.id));nodes=nodes.filter(x=>!ids.has(x.id));
for(const x of gone){const p=byKey.get(x.key).p;energy[p.id]=Math.max(0,(energy[p.id]||0)-.6);active.push({type:'death',node:x,start:clock+range(0,600),dur:range(1600,2900)})}return true}
function hinge(){const pool=nodes.filter(n=>n.parent&&descendants(n).length>=2&&descendants(n).length<=7);if(!pool.length)return false;const n=pick(pool),parent=nodes.find(p=>p.id===n.parent),branch=descendants(n),delta=range(.13,.31)*(choose(.5)?1:-1);
const old=branch.map(x=>({x:x.x,y:x.y,a:x.a}));const ids=new Set(branch.map(x=>x.id));
for(const x of branch){const [dx,dy]=rot(x.x-parent.x,x.y-parent.y,delta);x.x=parent.x+dx;x.y=parent.y+dy;x.a+=delta}
let valid=branch.every(x=>{const q=bounds(x);return q.x>70&&q.y>50&&q.x+q.w<W-70&&q.y+q.h<H-50&&Math.abs(x.a)<.78&&nodes.filter(z=>!ids.has(z.id)&&z.id!==parent.id).reduce((a,z)=>a+overlap(x,z)/(x.w*x.h),0)<.95});
if(!valid){branch.forEach((x,i)=>Object.assign(x,old[i]));return false}
for(let i=0;i<branch.length;i++)active.push({type:'hinge',node:branch[i],fromX:old[i].x,fromY:old[i].y,fromA:old[i].a,start:clock,dur:range(2600,3300)});return true
}
function replace(){const pool=nodes.filter(n=>leaf(n)&&n.parent);if(!pool.length)return false;const n=pick(pool),parent=nodes.find(p=>p.id===n.parent);if(!parent)return false;const old=byKey.get(n.key),ref=byKey.get(parent.key);let best=null,score=-100;
for(let i=0;i<200;i++){const c=pick(library);if(c.p.id===old.p.id||nodes.some(x=>x.key===c.key)||Math.abs(Math.log(c.aspect/(n.w/n.h)))>.27)continue;const s=match(ref,c,n.side,n.a-parent.a)+c.quality*.4+range(-.12,.12);if(s>score){best=c;score=s}}
if(!best)return false;const former={...n};n.key=best.key;n.born=epoch;n.score=score;n.cut=Math.floor(rand()*1e7);
active.push({type:'overwrite',node:n,former,start:clock,dur:range(1900,2900)});return true
}
function evolve(){epoch++;for(const p in energy)energy[p]*=.985;const r=rand();let ok=false;
if(epoch%12===0){phase=(phase+1)%4;const branches=nodes.filter(n=>n.parent&&descendants(n).length>=3&&descendants(n).length<9).sort((a,b)=>a.born-b.born);if(branches.length)ok=prune(branches[0])}
if(!ok&&epoch%23===0){const root=nodes[0];const old=byKey.get(root.key);let best=null,rank=-100;for(let i=0;i<160;i++){const c=pick(library);if(c.p.id===old.p.id||nodes.some(n=>n.key===c.key)||Math.abs(Math.log(c.aspect/(root.w/root.h)))>.17)continue;const v=children(root).reduce((s,n)=>s+match(c,byKey.get(n.key),n.side,n.a-root.a),0)+c.quality*.5;if(v>rank){rank=v;best=c}}if(best){const former={...root};root.key=best.key;root.born=epoch;root.cut=Math.floor(rand()*1e7);active.push({type:'overwrite',node:root,former,start:clock,dur:3200});ok=true}}
if(!ok&&r<.24)ok=hinge();
if(!ok&&r<.52&&nodes.length>23){const leaves=nodes.filter(n=>n.parent&&leaf(n)).sort((a,b)=>(a.score+(epoch-a.born)*-.012+stats(a)*.006)-(b.score+(epoch-b.born)*-.012+stats(b)*.006));if(leaves.length)ok=prune(leaves[0]);}
if(!ok&&r>.78)ok=replace();
if(!ok||nodes.length<24){for(let i=0;i<(nodes.length<23?3:2);i++)if(grow(true,null,choose(.8)))ok=true}
if(!ok)replace();
nextEvent=clock+range(4100,6700);save();sceneDirty=true;
}
function printPieces(n){
let s=n.cut>>>0;const R=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};
const kind=n.w*n.h>56000?3:n.w*n.h>21000?(R()<.8?2:1):(R()<.24?2:1);
if(kind===1)return [{x:0,y:0,w:1,h:1,dx:0,dy:0,a:0,shade:0}];
const vertical=n.w>n.h*.82?R()<.75:R()<.3;let cuts=[0];for(let i=1;i<kind;i++)cuts.push(i/kind+(R()-.5)*.20);cuts.push(1);
let pieces=[];
for(let i=0;i<kind;i++){const lo=clamp(cuts[i]-(i? .035:0),0,1),hi=clamp(cuts[i+1]+(i<kind-1?.045:0),0,1);
let x=vertical?lo:0,y=vertical?0:lo,w=vertical?hi-lo:1,h=vertical?1:hi-lo;
if(i!==Math.floor(kind/2)){if(vertical){y=R()*.085;h-=y+R()*.08}else{x=R()*.085;w-=x+R()*.08}}
pieces.push({x,y,w,h,dx:(R()-.5)*12,dy:(R()-.5)*12,a:(R()-.5)*.055,shade:(R()-.5)*.07})
}return pieces
}
function paintPrint(n,opts={}){
const c=byKey.get(n.key);if(!c)return;const q=opts.progress===undefined?1:opts.progress;if(q<=0)return;
const x=opts.x??n.x,y=opts.y??n.y,a=opts.a??n.a,im=c.p.img;
ctx.save();ctx.translate(x,y);ctx.rotate(a);
if(q<1){const side=opts.side??(n.side<0?0:n.side);let f=clamp(q,0,1);ctx.beginPath();if(side===0)ctx.rect(-n.w/2-18,-n.h/2-18,(n.w+36)*f,n.h+36);else if(side===2)ctx.rect(n.w/2+18-(n.w+36)*f,-n.h/2-18,(n.w+36)*f,n.h+36);else if(side===1)ctx.rect(-n.w/2-18,-n.h/2-18,n.w+36,(n.h+36)*f);else ctx.rect(-n.w/2-18,n.h/2+18-(n.h+36)*f,n.w+36,(n.h+36)*f);ctx.clip()}
for(const p of printPieces(n)){const w=n.w*p.w,h=n.h*p.h;ctx.save();ctx.translate((p.x+p.w/2-.5)*n.w+p.dx,(p.y+p.h/2-.5)*n.h+p.dy);ctx.rotate(p.a);
ctx.fillStyle='rgba(36,35,28,.12)';ctx.fillRect(-w/2+1.1,-h/2+1.8,w,h);
ctx.drawImage(im,(c.x+c.w*p.x)*im.width,(c.y+c.h*p.y)*im.height,c.w*p.w*im.width,c.h*p.h*im.height,-w/2,-h/2,w,h);
ctx.fillStyle=p.shade<0?'rgba(27,23,17,'+(-p.shade).toFixed(3)+')':'rgba(238,218,181,'+(p.shade+.035).toFixed(3)+')';ctx.fillRect(-w/2,-h/2,w,h);ctx.restore()}
ctx.restore();
}
function draw(){
const cw=canvas.width,ch=canvas.height;ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle=palette;ctx.fillRect(0,0,cw,ch);
if(!nodes.length)return;const q=shell(),tx=(q.x+q.r)/2,ty=(q.y+q.b)/2,base=Math.min(cw/W,ch/H),z=clamp(Math.min(W*.81/q.w,H*.83/q.h),.82,1.37);view.x=lerp(view.x,tx,.035);view.y=lerp(view.y,ty,.035);view.z=lerp(view.z,z,.035);const s=base*view.z;ctx.setTransform(s,0,0,s,cw/2-view.x*s,ch/2-view.y*s);
const effects=new Map(active.filter(x=>x.type!=='death').map(x=>[x.node.id,x]));
for(const n of [...nodes].sort((a,b)=>a.id-b.id)){let e=effects.get(n.id);if(!e){paintPrint(n);continue}const p=ease((clock-e.start)/e.dur);
if(e.type==='birth'){paintPrint(n,{x:lerp(e.fromX,n.x,p),y:lerp(e.fromY,n.y,p),progress:p})}
else if(e.type==='hinge'){paintPrint(n,{x:lerp(e.fromX,n.x,p),y:lerp(e.fromY,n.y,p),a:lerp(e.fromA,n.a,p)})}
else if(e.type==='overwrite'){paintPrint(e.former);paintPrint(n,{progress:p})}}
for(const e of active.filter(x=>x.type==='death')){const p=ease((clock-e.start)/e.dur);paintPrint(e.node,{progress:1-p,side:(e.node.side+2)%4})}
}
function frame(ms){const dt=previous?Math.min(100,ms-previous):0;previous=ms;if(!document.hidden){clock+=dt;let moving=active.length>0;active=active.filter(e=>clock<e.start+e.dur);if(!reduced&&clock>=nextEvent&&!active.length)evolve();if((moving||active.length||sceneDirty)&&ms-lastPaint>30){draw();lastPaint=ms;sceneDirty=false}}requestAnimationFrame(frame)}
(async()=>{const first=await Promise.all(photos.map(load));for(const p of first.filter(Boolean))catalogue(p);
if(!library.length){notice.textContent='Photographs unavailable for visual analysis. Check your connection and reload.';return}
if(!restore())startGraph();const q=shell();view={x:(q.x+q.r)/2,y:(q.y+q.b)/2,z:clamp(Math.min(W*.81/q.w,H*.83/q.h),.82,1.37)};
ready=true;notice.hidden=true;nextEvent=2500;draw();requestAnimationFrame(frame);

})();
})();