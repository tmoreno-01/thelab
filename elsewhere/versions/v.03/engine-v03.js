'use strict';
(() => {
const sources=[
[32005222,'quiet-street-scene-in-urban-tokyo-japan','street'],
[32005192,'urban-street-scene-in-tokyo-with-pedestrian','street'],
[36924954,'urban-alleyway-in-tokyo-during-daytime','street'],
[27702762,'a-street-with-power-lines-and-telephone-poles','street'],
[18098146,'view-of-an-asphalt-street-between-houses-in-a-japanese-city','street'],
[5362206,'photograph-of-a-street-in-japan','street'],
[33333235,'quiet-japanese-street-with-overhead-wires','street'],
[8791829,'electric-lines-above-the-street','street'],
[18179041,'narrow-street-in-city-in-japan','street'],
[36925478,'quiet-tokyo-street-with-japanese-road-markings','street'],
[37468132,'quiet-street-view-in-suburban-tokyo-japan','street'],
[30979279,'japanese-urban-street-scene-with-zebra-crossing','ground'],
[6859251,'photo-of-people-crossing-the-street','ground'],
[4607780,'people-walking-and-crossing-the-street','ground'],
[22856148,'a-zebra-crossing-and-buildings-in-the-shibuya-district-in-tokyo-japan','ground'],
[37095680,'businessman-crossing-tokyo-street-in-autumn-sunlight','ground'],
[11918141,'zebra-crossing-in-japanese-city','ground'],
[37431112,'busy-street-scene-in-tokyo-city','ground'],
[3800117,'photo-of-empty-street-between-buildings','facade'],
[15829050,'narrow-pedestrian-street-in-japanese-city','facade'],
[5761962,'people-walking-on-narrow-street','facade'],
[37821073,'busy-hong-kong-street-with-tram-and-skyscrapers','facade'],
[35826974,'hong-kong-double-decker-trams-and-buses-on-busy-street','facade'],
[34945412,'historic-tram-in-central-hong-kong','street'],
[31047331,'iconic-street-scene-of-hong-kong-with-trams','facade'],
[28778771,'urban-street-scene-with-tram-in-hong-kong','street'],
[37265864,'hong-kong-street-scene-with-tram-and-taxis','street'],
[13412439,'high-rise-buildings-in-a-city','facade'],
[39915373,'iconic-hong-kong-tram-on-quiet-urban-street','street'],
[35486705,'iconic-hong-kong-tram-on-urban-street','street']
];
const canvas=document.querySelector('#art'),ctx=canvas.getContext('2d',{alpha:false}),notice=document.querySelector('#notice');
const W=1440,H=1080,N=96,TAU=Math.PI*2;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
let seed=(Date.now()^Math.floor(Math.random()*4294967296))>>>0;
function rnd(){seed=(seed+0x6d2b79f5)|0;let t=Math.imul(seed^seed>>>15,1|seed);t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296}
const R=(a,b)=>mix(a,b,rnd()),pick=a=>a[Math.floor(rnd()*a.length)],chance=p=>rnd()<p;
function smooth(x){x=clamp(x,0,1);return x*x*x*(x*(x*6-15)+10)}
const rot=(x,y,a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches, mobile=matchMedia('(pointer:coarse)').matches;
const photos=sources.map(([id,slug,role])=>({id,slug,role})), catalog=[],byKey=new Map(),byPhoto=new Map(),memory={},relations={};
const sourceList=document.querySelector('#sources');
for(const p of photos){const a=document.createElement('a');a.href='https://www.pexels.com/photo/'+p.slug+'-'+p.id+'/';a.textContent=p.slug.replaceAll('-',' ');a.target='_blank';a.rel='noopener';sourceList.append(a)}
let current=null,transition=null,clock=0,last=0,lastDraw=0,due=0,serial=0,generation=0,ready=false,dirty=true;
const stateKey='elsewhere.v03.archive';
const backgrounds=['#8c8f85','#a19e90','#878d8b','#b7b1a1','#858781'];
function resize(){const b=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.round(b.width*d));canvas.height=Math.max(1,Math.round(b.height*d));dirty=true;if(ready)draw()}
new ResizeObserver(resize).observe(canvas);resize();
function load(p){return new Promise(resolve=>{const im=new Image();let finished=false;const done=ok=>{if(finished)return;finished=true;clearTimeout(timer);im.onload=im.onerror=null;if(!ok){resolve(null);return}try{
const plate=document.createElement('canvas'),s=Math.min(1,(mobile?1000:1500)/Math.max(im.naturalWidth,im.naturalHeight));plate.width=Math.max(1,Math.round(im.naturalWidth*s));plate.height=Math.max(1,Math.round(im.naturalHeight*s));const c=plate.getContext('2d');c.drawImage(im,0,0,plate.width,plate.height);
const small=document.createElement('canvas');small.width=small.height=N;const sc=small.getContext('2d',{willReadFrequently:true});sc.drawImage(plate,0,0,N,N);p.data=sc.getImageData(0,0,N,N).data;p.img=plate;p.aspect=plate.width/plate.height;analyse(p);resolve(p)
}catch(e){resolve(null)}};const timer=setTimeout(()=>done(false),12000);im.crossOrigin='anonymous';im.onload=()=>done(true);im.onerror=()=>done(false);im.src='https://images.pexels.com/photos/'+p.id+'/pexels-photo-'+p.id+'.jpeg?auto=compress&cs=tinysrgb&w='+(mobile?1000:1500)})}
function analyse(p){
const size=N*N,lum=new Float32Array(size),grad=new Float32Array(size),gx=new Float32Array(size),gy=new Float32Array(size),sky=new Uint8Array(size);
for(let i=0;i<size;i++){const j=i*4;lum[i]=(p.data[j]*.299+p.data[j+1]*.587+p.data[j+2]*.114)/255}
for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){const i=y*N+x;gx[i]=(lum[i+1]-lum[i-1])*.5;gy[i]=(lum[i+N]-lum[i-N])*.5;grad[i]=Math.hypot(gx[i],gy[i])}
const queue=[];function visit(x,y){if(x<0||y<0||x>=N||y>=N*.62)return;const i=y*N+x,j=i*4;if(sky[i])return;const r=p.data[j]/255,g=p.data[j+1]/255,b=p.data[j+2]/255;if(grad[i]>.10||lum[i]<.51||b<r-.035||Math.max(r,g,b)-Math.min(r,g,b)>.48)return;sky[i]=1;queue.push(i)}
for(let x=0;x<N;x++)visit(x,0);
for(let k=0;k<queue.length;k++){const i=queue[k],x=i%N,y=Math.floor(i/N);visit(x-1,y);visit(x+1,y);visit(x,y+1)}
p.lum=lum;p.gx=gx;p.gy=gy;p.grad=grad;p.sky=sky;
}
function sample(p,x,y){const i=clamp(Math.round(x*(N-1)),0,N-1)+N*clamp(Math.round(y*(N-1)),0,N-1),j=i*4;return [p.data[j]/255,p.data[j+1]/255,p.data[j+2]/255,p.lum[i],p.gx[i],p.gy[i],p.sky[i]]}
function describe(p,x,y,w,h,key){
let detail=0,mean=0,mean2=0,sky=0,saturation=0,vert=0,horiz=0;const color=[0,0,0],edges=[[],[],[],[]];
for(let j=0;j<12;j++)for(let i=0;i<12;i++){const t=sample(p,x+w*(i+.5)/12,y+h*(j+.5)/12);detail+=Math.hypot(t[4],t[5]);mean+=t[3];mean2+=t[3]**2;sky+=t[6];vert+=Math.abs(t[4]);horiz+=Math.abs(t[5]);for(let k=0;k<3;k++)color[k]+=t[k];saturation+=Math.max(t[0],t[1],t[2])-Math.min(t[0],t[1],t[2])}
for(let s=0;s<4;s++)for(let i=0;i<14;i++){const t=(i+.5)/14;edges[s].push(sample(p,x+w*(s===0?.96:s===2?.04:t),y+h*(s===1?.96:s===3?.04:t)))}
mean/=144;const contrast=Math.sqrt(Math.max(0,mean2/144-mean*mean));sky/=144;return{key,p,x,y,w,h,aspect:p.aspect*w/h,edges,mean,contrast,detail:detail/144,sky,color:color.map(c=>c/144),sat:saturation/144,vert:vert/144,horiz:horiz/144,quality:clamp(detail/144*4+contrast*1.6-sky*.55+Math.min(.14,saturation/144*.3),0,1)}
}
function makeCatalog(p){
const shapes=[[.94,.91],[.75,.87],[.52,.82],[.83,.48],[.40,.68],[.67,.39],[.29,.56],[.52,.26],[.24,.35],[.30,.20],[.18,.55],[.60,.18]];let n=0;
for(const [w,h] of shapes)for(let j=0;j<4;j++)for(let i=0;i<4;i++){const x=(1-w)*i/3,y=(1-h)*j/3,c=describe(p,x,y,w,h,p.id+':'+n++);if(c.quality>.095&&c.sky<.73){catalog.push(c);byKey.set(c.key,c);if(!byPhoto.has(p.id))byPhoto.set(p.id,[]);byPhoto.get(p.id).push(c)}}
}
function similarity(a,b,side){const A=a.edges[side],B=b.edges[(side+2)%4];let best=-2;
for(let offset=-3;offset<=3;offset++){let diff=0,signal=0,num=0,edge=0;for(let i=0;i<A.length;i++){let j=i+offset;if(j<0||j>=B.length)continue;const x=A[i],y=B[j];diff+=(Math.abs(x[0]-y[0])+Math.abs(x[1]-y[1])+Math.abs(x[2]-y[2]))/3;const xx=Math.hypot(x[4],x[5]),yy=Math.hypot(y[4],y[5]);signal+=Math.min(xx,yy);edge+=Math.min(xx,yy)*Math.abs(x[4]*y[4]+x[5]*y[5])/(xx*yy+.00001);num++}best=Math.max(best,1-diff/num*1.7+edge/num*3+signal/num*.8-Math.abs(offset)*.035)}
return best}
function chooseCrop(role,aspect,near,side,used,large,prior=null){
let best=null,score=-1e9;
for(let i=0;i<72;i++){let c=pick(catalog);if(!c||c.aspect<.20||c.aspect>4.8)continue;const ratio=Math.abs(Math.log(c.aspect/aspect));if(ratio>1.1)continue;
const isUsed=used.get(c.p.id)||0;
const desired=role===c.p.role?.33:0;
const detail=large?Math.min(.72,(c.w*c.h)*1.05):Math.min(.24,c.detail*2);
const relation=near?similarity(near,c,side):0;
const color=near?near.color.reduce((s,v,j)=>s+Math.abs(v-c.color[j]),0)/3:0;
const pair=near?(relations[near.p.id+':'+c.p.id]||0):0;
const novel=prior&&c.p.id===prior.p.id?-.22:0;
const score0=c.quality*.82+desired+detail+relation*.65-color*.40+Math.min(.14,pair*.018)-ratio*.58-isUsed*.20-(memory[c.p.id]||0)*.008+novel+R(0,.28)-c.sky*.30;
if(score0>score){score=score0;best=c}
}
return best||pick(catalog)}
function bounds(n){const ca=Math.abs(Math.cos(n.a)),sa=Math.abs(Math.sin(n.a)),w=n.w*ca+n.h*sa+Math.abs(n.shear)*n.h,h=n.w*sa+n.h*ca;return{x:n.x-w/2,y:n.y-h/2,w,h}}
function ov(a,b){let A=bounds(a),B=bounds(b);return Math.max(0,Math.min(A.x+A.w,B.x+B.w)-Math.max(A.x,B.x))*Math.max(0,Math.min(A.y+A.h,B.y+B.h)-Math.max(A.y,B.y))}
function extent(list){let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;for(const n of list){let q=bounds(n);l=Math.min(l,q.x);t=Math.min(t,q.y);r=Math.max(r,q.x+q.w);b=Math.max(b,q.y+q.h)}return{l,t,r,b,w:r-l,h:b-t}}
function norm(a){return Math.atan2(Math.sin(a),Math.cos(a))}
function makeNode(c,x,y,w,h,a,parent=0,level=0,side=0){const n={id:++serial,key:c.key,x,y,w,h,a,shear:R(-.10,.10),parent,level,side,seed:Math.floor(R(0,4294967295)),age:0};return n}
function splitNode(n){
const c=byKey.get(n.key);if(!c)return [];
let seed0=n.seed>>>0;const q=()=>{seed0=(Math.imul(seed0,1664525)+1013904223)>>>0;return seed0/4294967296};
const parts=[],area=n.w*n.h,depth=area>105000?4:area>45000?3:area>18000?2:1;
function cut(x,y,w,h,d){const aspect=n.w*w/(n.h*h);if(d>0&&w*n.w>34&&h*n.h>34){
const vertical=aspect>1.65?true:aspect<.61?false:q()<.56;
const k=.23+q()*.53,over=.018+q()*.022;
if(vertical){cut(x,y,w*(k+over),h,d-1);cut(x+w*k,y,w*(1-k),h,d-1)}
else{cut(x,y,w,h*(k+over),d-1);cut(x,y+h*k,w,h*(1-k),d-1)}return}
let detail=0,sky=0;for(let i=0;i<5;i++)for(let j=0;j<5;j++){const t=sample(c.p,c.x+c.w*(x+w*(i+.5)/5),c.y+c.h*(y+h*(j+.5)/5));detail+=Math.hypot(t[4],t[5]);sky+=t[6]}sky/=25;detail/=25;
const edge=x<.05||y<.05||x+w>.95||y+h>.95;
if((sky>.78&&edge&&q()<.92)||(edge&&detail<.015&&q()<.21&&n.level>0))return;
const narrow=Math.min(n.w*w,n.h*h),shift=Math.min(17,narrow*.22);
const dx=(q()-.5)*shift,dy=(q()-.5)*shift;
let trim=edge&&q()<.34?.035+q()*.065:0;parts.push({x:x+trim*w*.5,y:y+trim*h*.5,w:w*(1-trim),h:h*(1-trim),dx,dy,a:(q()-.5)*.075,shade:(q()-.5)*.095,order:q(),sky})
}
cut(0,0,1,1,depth);
return parts.sort((a,b)=>a.order-b.order);
}
const piecesCache=new Map();
function pieces(n){const k=n.key+':'+n.seed+':'+Math.round(n.w)+':'+Math.round(n.h);if(!piecesCache.has(k))piecesCache.set(k,splitNode(n));return piecesCache.get(k)}
// Different structural grammars prescribe directional tendencies, not a grid or fixed positions.
const grammars=[
{name:'junction',angle:[-.40,.40,1.12,1.72,-1.30],shape:[1.0,1.0,.86,.72,.65]},
{name:'fault',angle:[-.30,2.82,-.75,2.15,1.31],shape:[1.18,.92,.8,.64,.75]},
{name:'unfold',angle:[-.98,.12,2.64,.82,-1.85],shape:[.82,1.16,.96,.72,.60]},
{name:'cross-section',angle:[-1.45,1.49,-.30,2.95,.72],shape:[1.05,.86,.92,.78,.62]},
{name:'archipelago',angle:[-2.38,-.56,.84,2.21,-1.50],shape:[.98,.86,1.02,.70,.58]},
{name:'switchback',angle:[-.15,2.6,-1.05,1.65,.6],shape:[.92,1.08,.79,.7,.8]}
];
function directionSide(theta,a){let q=norm(theta-a);return ((Math.round(q/(Math.PI/2))%4)+4)%4}
function layoutScore(nodes,n,parent,gap){
let q=bounds(n);if(q.x<120||q.y<85||q.x+q.w>W-120||q.y+q.h>H-85)return -1e6;
let a=n.w*n.h,over=0,contact=0;for(const o of nodes){const v=ov(n,o);if(o.id===parent.id){contact=v/a;continue}over+=v/a;if(v/Math.min(a,o.w*o.h)>.62)return -1e6}
if(over>.64||contact>.64||(!gap&&contact<.035))return -1e6;
let dist=Math.hypot((n.x-W/2)/(W*.42),(n.y-H/2)/(H*.43));
return .5-Math.max(0,dist-.7)*1.6-over*1.2-Math.abs(contact-(gap?.03:.19))*.60}
function generate(mode,anchor=null){
const grammar=grammars[mode],nodes=[],used=new Map(),add=n=>{nodes.push(n);const c=byKey.get(n.key);used.set(c.p.id,(used.get(c.p.id)||0)+1)};
let rootC=anchor&&byKey.get(anchor.key)||chooseCrop('street',R(.75,1.42),null,0,used,true);
let h=R(300,380),w=clamp(rootC.aspect*h,245,450);h=w/rootC.aspect;if(h>390){h=390;w=h*rootC.aspect}
const tilt=R(-.13,.13);let root=makeNode(rootC,W/2+R(-45,45),H/2+R(-50,45),w,h,tilt);if(anchor){root.id=anchor.id;root.seed=anchor.seed;root.age=anchor.age+1;root.w=anchor.w;root.h=anchor.h}add(root);
const global=R(-.23,.23),angles=grammar.angle.map(a=>a+global+R(-.15,.15));
for(let branch=0;branch<angles.length;branch++){
let parent=root,theta=angles[branch],count=branch<2?3:2;
for(let depth=0;depth<count;depth++){
let side=directionSide(theta,parent.a),near=byKey.get(parent.key),role=theta>0.45&&theta<2.5?'ground':theta<-0.48&&theta>-2.65?'facade':depth===0?'street':'facade';
let best=null,score=-1e7;
for(let k=0;k<9;k++){let desired=role==='ground'?R(1.0,2.6):role==='facade'?R(.48,1.25):R(.72,1.65);
let c=chooseCrop(role,desired,near,side,used,depth===0),scale=grammar.shape[branch]*(depth===0?R(.82,1.16):R(.49,.83)),hh=clamp(parent.h*scale,72,depth===0?330:205),ww=hh*c.aspect;
if(ww>360){hh*=360/ww;ww=360}if(ww<44){hh*=44/ww;ww=44}
let a=clamp(tilt+Math.sin(theta)*R(.12,.37)+R(-.20,.20),-.63,.63);
const ang=theta+R(-.35,.35);
const dirX=Math.cos(ang),dirY=Math.sin(ang),parentReach=(Math.abs(dirX)*parent.w+Math.abs(dirY)*parent.h)/2,newReach=(Math.abs(dirX)*ww+Math.abs(dirY)*hh)/2;
const gap=depth>0&&chance(.22);const distance=(parentReach+newReach)*(gap?R(1.01,1.10):R(.65,.83));
const x=parent.x+dirX*distance-dirY*R(-35,35),y=parent.y+dirY*distance+dirX*R(-35,35);
let n={x,y,w:ww,h:hh,a,shear:R(-.10,.10)};
const fit=layoutScore(nodes,n,parent,gap);if(fit<-1e5)continue;let v=fit+similarity(near,c,side)*.42+c.quality*.3+R(0,.15);if(v>score){score=v;best={c,...n,side}}
}
if(!best)break;let n=makeNode(best.c,best.x,best.y,best.w,best.h,best.a,parent.id,depth+1,best.side);n.shear=best.shear;add(n);parent=n;theta+=R(-.32,.32)
}}
 // Register narrower prints with their source photograph: contiguous image passages can extend beyond a print's original edge.
for(const parent of [...nodes].filter(n=>n.level<2)){
 const a=byKey.get(parent.key), candidates=byPhoto.get(a.p.id)||[];let best=null,bestScore=-1e8;
 for(let attempt=0;attempt<65;attempt++){
 const c=pick(candidates);if(!c||c.key===a.key||nodes.some(n=>n.key===c.key)||c.sky>.5)continue;
 const w=parent.w*c.w/a.w,h=parent.h*c.h/a.h;if(Math.min(w,h)<23||Math.max(w,h)>310||w*h>parent.w*parent.h*.44||w*h<1800)continue;
 const ux=(c.x+c.w/2-a.x-a.w/2)*parent.w/a.w,uy=(c.y+c.h/2-a.y-a.h/2)*parent.h/a.h;
 const theta=Math.atan2(uy,ux),side=directionSide(theta+parent.a,parent.a),[dx,dy]=rot(ux+parent.shear*uy,uy,parent.a);
 const n={x:parent.x+dx+R(-8,8),y:parent.y+dy+R(-8,8),w,h,a:parent.a+R(-.045,.045),shear:parent.shear};
 const fit=layoutScore(nodes,n,parent,false);if(fit<-1e5)continue;
 const score=fit+c.quality*.45+Math.min(1,Math.max(w/h,h/w)/3)*.23;if(score>bestScore){bestScore=score;best={c,...n,side}}
 }
 if(best){let n=makeNode(best.c,best.x,best.y,best.w,best.h,best.a,parent.id,2,best.side);n.shear=best.shear;add(n)}
}
 // Small, precise grafts hug the existing structures; avoid free-floating confetti.
for(let i=0;i<35&&nodes.length<27;i++){
const parent=pick(nodes.filter(n=>n.level<3)),near=byKey.get(parent.key),side=Math.floor(R(0,4)),theta=parent.a+side*Math.PI/2;
const c=chooseCrop(parent.level===0?'facade':near.p.role,R(.32,2.8),near,side,used,false);
let h=R(44,112),w=h*c.aspect;if(w>150){h*=150/w;w=150}if(w<27)continue;let a=parent.a+R(-.16,.16);
const d=side%2===0?(parent.w+w)*.5:(parent.h+h)*.5,t=side%2===0?parent.h:parent.w;
const dx=Math.cos(theta)*d*.69-Math.sin(theta)*t*R(-.28,.28),dy=Math.sin(theta)*d*.69+Math.cos(theta)*t*R(-.28,.28);
const n={x:parent.x+dx,y:parent.y+dy,w,h,a,shear:parent.shear};
if(layoutScore(nodes,n,parent,false)<-.15)continue;add(makeNode(c,n.x,n.y,w,h,a,parent.id,3,side))
}
return {nodes,mode,bg:backgrounds[mode%backgrounds.length]};
}
function compositionScore(s){const n=s.nodes,box=extent(n),area=n.reduce((a,b)=>a+b.w*b.h,0),uniq=new Set(n.map(x=>byKey.get(x.key).p.id)).size;let density=area/(box.w*box.h),cover=box.w*box.h/(W*H),large=n.filter(x=>x.w*x.h>45000).length;
let balance=Math.hypot((box.l+box.r-W)/W,(box.t+box.b-H)/H),scale=Math.max(...n.map(x=>x.w*x.h))/Math.min(...n.map(x=>x.w*x.h));
return n.length*.022+uniq*.018+large*.17+Math.min(1,scale/22)*.18-Math.abs(density-.56)*.95-Math.abs(cover-.53)*.55-balance*.45}
function bestComposition(mode,anchor){let best=null,bestScore=-Infinity;for(let i=0;i<3;i++){const s=generate(mode,anchor),v=compositionScore(s);if(v>bestScore){best=s;bestScore=v}}return best}
function remember(){try{localStorage.setItem(stateKey,JSON.stringify({seed,serial,generation,memory,relations,current}))}catch{}}
function restore(){try{let d=JSON.parse(localStorage.getItem(stateKey));if(!d?.current?.nodes?.length||d.current.nodes.some(n=>!byKey.has(n.key)||!Number.isFinite(n.x+n.y+n.w+n.h+n.a)))return false;current=d.current;seed=d.seed||seed;serial=d.serial||0;generation=d.generation||0;Object.assign(memory,d.memory||{});Object.assign(relations,d.relations||{});return true}catch{return false}}
function learn(s){for(const n of s.nodes){const c=byKey.get(n.key);memory[c.p.id]=(memory[c.p.id]||0)*.96+1;const parent=s.nodes.find(p=>p.id===n.parent);if(parent){const k=byKey.get(parent.key).p.id+':'+c.p.id;relations[k]=Math.min(8,(relations[k]||0)*.95+similarity(byKey.get(parent.key),c,n.side)*.5)}}}
function graft(s){
const list=s.nodes.filter(n=>n.level>=2&&!s.nodes.some(p=>p.parent===n.id));if(!list.length)return null;let old=pick(list),parent=s.nodes.find(p=>p.id===old.parent);if(!parent)return null;
const used=new Map();for(const n of s.nodes){const id=byKey.get(n.key).p.id;used.set(id,(used.get(id)||0)+1)}
const c=chooseCrop(byKey.get(old.key).p.role,old.w/old.h,byKey.get(parent.key),old.side,used,false,byKey.get(old.key));let n={...old,id:++serial,key:c.key,seed:Math.floor(R(0,4294967295)),age:0};return {...s,nodes:s.nodes.map(x=>x.id===old.id?n:{...x,age:x.age+1})}
}
function reroute(s){
const candidates=s.nodes.filter(n=>n.level===1);if(!candidates.length)return null;const first=pick(candidates),parent=s.nodes.find(n=>n.id===first.parent);if(!parent)return null;
const branch=new Set([first.id]);let changed=true;while(changed){changed=false;for(const n of s.nodes)if(branch.has(n.parent)&&!branch.has(n.id)){branch.add(n.id);changed=true}}
for(let k=0;k<9;k++){const delta=R(.17,.65)*(chance(.5)?-1:1),nodes=s.nodes.map(n=>{if(!branch.has(n.id))return {...n};const [dx,dy]=rot(n.x-parent.x,n.y-parent.y,delta);return {...n,x:parent.x+dx,y:parent.y+dy,a:clamp(n.a+delta,-.85,.85)}});
let acceptable=nodes.filter(n=>branch.has(n.id)).every(n=>{const q=bounds(n);return q.x>80&&q.y>55&&q.x+q.w<W-80&&q.y+q.h<H-55&&nodes.filter(o=>!branch.has(o.id)&&o.id!==parent.id).every(o=>ov(n,o)/Math.min(n.w*n.h,o.w*o.h)<.58)});
if(acceptable)return {...s,nodes}}
return null
}
function evolve(){
generation++;let next;
if(generation%4===0||generation%7===0){let mode=(current.mode+1+Math.floor(R(0,grammars.length-1)))%grammars.length;const root=generation%8===0?null:current.nodes[0];next=bestComposition(mode,root)}
else if(generation%3===0)next=reroute(current);
if(!next)next=graft(current);
if(!next)next=bestComposition((current.mode+1)%grammars.length,current.nodes[0]);
learn(next);transition={old:current,next,start:clock,duration:generation%4===0?8800:4200};current=next;due=clock+transition.duration+R(2300,4200);remember();dirty=true;
}
function mixColor(a,b,t){const parse=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));let A=parse(a),B=parse(b);return 'rgb('+A.map((v,i)=>Math.round(mix(v,B[i],t))).join(',')+')'}
function paint(n,p=1,direction=1){
const c=byKey.get(n.key);if(!c||p<=0)return;const im=c.p.img;ctx.save();ctx.translate(n.x,n.y);ctx.rotate(n.a);ctx.transform(1,0,n.shear,1,0,0);
const parts=pieces(n);for(let i=0;i<parts.length;i++){const k=parts[i],stagger=parts.length===1?0:i/parts.length*.39,progress=smooth((p-stagger)/(1-stagger));if(progress<=.001)continue;
const w=n.w*k.w,h=n.h*k.h,px=(k.x+k.w/2-.5)*n.w+k.dx,py=(k.y+k.h/2-.5)*n.h+k.dy;
const drift=(1-progress)*direction*35;ctx.save();ctx.translate(px+drift*Math.cos(n.side*Math.PI/2),py+drift*Math.sin(n.side*Math.PI/2));ctx.rotate(k.a+(1-progress)*.09*direction);
if(progress<.999){ctx.beginPath();if(n.side%2===0){const width=w*progress;ctx.rect(n.side===2?w/2-width:-w/2,-h/2,width,h)}else{const height=h*progress;ctx.rect(-w/2,n.side===3?h/2-height:-h/2,w,height)}ctx.clip()}
ctx.fillStyle='rgba(29,27,21,.10)';ctx.fillRect(-w/2+1.2,-h/2+1.5,w,h);
ctx.drawImage(im,(c.x+c.w*k.x)*im.width,(c.y+c.h*k.y)*im.height,c.w*k.w*im.width,c.h*k.h*im.height,-w/2,-h/2,w,h);
ctx.fillStyle=k.shade<0?'rgba(44,32,21,'+(-k.shade).toFixed(3)+')':'rgba(233,210,173,'+(.045+k.shade).toFixed(3)+')';ctx.fillRect(-w/2,-h/2,w,h);ctx.restore()
}ctx.restore()}
function renderScene(s){const order=[...s.nodes].sort((a,b)=>a.level-b.level||a.id-b.id);for(const n of order)paint(n)}
function draw(){
const cw=canvas.width,ch=canvas.height;ctx.setTransform(1,0,0,1,0,0);
const tr=transition,q=tr?clamp((clock-tr.start)/tr.duration,0,1):1;ctx.fillStyle=tr?mixColor(tr.old.bg,tr.next.bg,smooth(q)):current.bg;ctx.fillRect(0,0,cw,ch);
const scale=Math.min(cw/W,ch/H)*1.08;ctx.setTransform(scale,0,0,scale,cw/2-W*scale/2,ch/2-H*scale/2);
if(!tr){renderScene(current);return}
const old=new Map(tr.old.nodes.map(n=>[n.id,n])),fresh=new Map(tr.next.nodes.map(n=>[n.id,n]));
for(const n of tr.old.nodes){if(fresh.has(n.id))continue;const t=smooth(clamp((q-(n.level===0?.25:0))/.68,0,1));paint(n,1-t,-1)}
for(const n of [...tr.next.nodes].sort((a,b)=>a.level-b.level||a.id-b.id)){
const before=old.get(n.id);if(before){const t=smooth(q);paint({...n,x:mix(before.x,n.x,t),y:mix(before.y,n.y,t),w:mix(before.w,n.w,t),h:mix(before.h,n.h,t),a:mix(before.a,n.a,t),shear:mix(before.shear,n.shear,t)});}
else{let parent=fresh.get(n.parent),t=smooth((q-(n.level*.065+.08))/.68);let x=parent?mix(parent.x,n.x,.55+.45*t):n.x,y=parent?mix(parent.y,n.y,.55+.45*t):n.y;paint({...n,x,y},t,1)}
}
}
function frame(ms){const dt=last?Math.min(100,ms-last):0;last=ms;if(!document.hidden){clock+=dt;if(transition&&clock>=transition.start+transition.duration){transition=null;piecesCache.clear();dirty=true}if(!reduced&&!transition&&clock>=due)evolve();if((dirty||transition)&&ms-lastDraw>32){draw();dirty=false;lastDraw=ms}}requestAnimationFrame(frame)}
(async()=>{const result=await Promise.all(photos.map(load));for(const p of result.filter(Boolean))makeCatalog(p);if(!catalog.length){notice.textContent='Photographs could not be loaded. Reload when connected.';return}if(!restore()){current=bestComposition(Math.floor(R(0,grammars.length)),null);learn(current);remember()}ready=true;notice.hidden=true;due=1800;draw();requestAnimationFrame(frame)})();
})();