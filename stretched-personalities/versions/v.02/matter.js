'use strict';
const $=id=>document.getElementById(id),stage=$('stage'),canvas=$('view');
const tau=Math.PI*2,{sin,cos}=Math;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const unit=v=>v.map(x=>x/Math.hypot(...v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const diff=(a,b)=>a.map((v,k)=>v-b[k]);
// Closed, indexed rest surfaces. Topology and binding stay fixed during motion.
// A scalloped, hollow bell and nine separately scattered oral arms.
// Each is a closed volume. Longitudinal coordinates follow its material
// through point deformation, including the luminous ribs and chromatophores.
function medusa(){
 const positions=[],indices=[],coords=[];
 function lathe(rows,sides,point,kind){
   const start=positions.length/3;
   const id=(i,j)=>i===0?start:i===rows?start+1+sides*(rows-1):start+1+(i-1)*sides+j%sides;
   for(let i=0;i<=rows;i++){
     const t=i/rows;
     for(let j=0;j<(!i||i===rows?1:sides);j++){
       const a=tau*j/sides;
       positions.push(...point(t,a));coords.push(t,cos(a),sin(a),kind);
     }
   }
   for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){
     const p=id(i,j),q=id(i,j+1),r=id(i+1,j),s=id(i+1,j+1);
     if(p!==q)indices.push(p,q,r);
     if(r!==s)indices.push(q,s,r);
   }
 }
 lathe(54,134,(t,a)=>{
   const outer=t<=.7,angle=outer?t*Math.PI/.7*.5:(1-t)*Math.PI/.3*.5;
   const h=sin(angle),lip=h**6,rib=.5+.5*cos(14*a+.42*h);
   const r=.826*h*(1+lip*(.042*cos(7*a-.2)+.048*rib)+.019*rib);
   const x=.982+(outer?1.48:.63)*cos(angle)-lip*(.17+.13*rib+.075*cos(7*a-.4));
   return [x,r*cos(a)+.04+.075*(x-1.6),r*sin(a)];
 },1);
 for(let i=0;i<9;i++){
   const phase=i*tau/9+.18,L=[4.12,3.38,3.82,3.19,3.9,3.58,4.15,3.26,3.88][i];
   lathe(94,16,(t,a)=>{
     const x=1.38-L*t,r=.455+.08*sin(5.3*t+phase*2)+.11*t;
     const sway=.15*sin(7*t+1.38*phase)+.115*sin(14*t+2.2*phase);
     const y=-.05+r*cos(phase+.88*t)+sway*t+.16*t*sin(8.4*t+.9);
     const z=r*sin(phase+.88*t)+t*.16*sin(13*t+phase);
     const round=Math.sqrt(Math.min(1,t*21,(1-t)*32));
     const width=round*(.116-.039*t+.008*sin(25*t+phase)+.018*cos(4*a+t*15)*(1-t));
     const fin=1+.22*sin(37*t+a*3+phase);
     return [x,y+width*cos(a)*fin,z+width*sin(a)];
   },2+i);
 }
 const capture=new Float32Array(positions);
 // Thin arms follow a common guide near every tip. This avoids large
 // gradients through the width when the spacing exceeds its radius.
 for(let i=0;i<9;i++){
   const base=1+53*134+2+i*(2+93*16);
   for(let t=0;t<93;t++)for(let k=0;k<3;k++){
     const off=3*(base+t*16)+k;
     let mean=0;for(let j=off;j<off+48;j+=3)mean+=capture[j]/16;
     const w=.52+.48*t/92;
     for(let j=off;j<off+48;j+=3)capture[j]+=w*(mean-capture[j]);
   }
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),coords:new Float32Array(coords),capture};
}
function sculpture(type){
 if(type==='medusa')return medusa();
 const positions=[],indices=[],rings=208,sides=36;
 if(type==='ribbon'||type==='knot'){
   const centre=t=>type==='ribbon'?[2.18*cos(t),.49*sin(3*t),.48*sin(t)+.09*cos(4*t)]:
     [.56*(sin(t)+2*sin(2*t)),.32*(cos(t)-2*cos(2*t))+.13,-.48*sin(3*t)];
   for(let i=0;i<rings;i++){
     const t=i*tau/rings,p=centre(t);
     const d=unit(diff(centre(t+.0001),centre(t-.0001)));
     const u=unit(cross([0,0,1],d)),v=cross(d,u);
     for(let j=0;j<sides;j++){
       const a=tau*j/sides;
       const r=type==='ribbon'?.285+.06*cos(t*6)+.024*sin(7*t+.9)+.012*cos(3*a+t*8):.258+.034*cos(t*6);
       positions.push(...p.map((x,k)=>x+r*(u[k]*cos(a)+v[k]*sin(a))));
       const at=(a,b)=>(a%rings)*sides+(b%sides);
       indices.push(at(i,j),at(i,j+1),at(i+1,j),at(i+1,j),at(i,j+1),at(i+1,j+1));
     }
   }
 }else{
   for(let b=-1;b<=1;b++){
     const nx=72,ny=42,o=positions.length/3;
     const id=(i,j)=>j===0?o:j===ny?o+1+nx*(ny-1):o+1+(j-1)*nx+i%nx;
     for(let j=0;j<=ny;j++)for(let i=0;i<(j===ny||!j?1:nx);i++){
       const a=tau*i/nx,h=Math.PI*j/ny,x=cos(a)*sin(h),y=cos(h),z=sin(a)*sin(h);
       const r=.694+.131*sin(x*4+y*2+b*1.8)*cos(y*4-z*3)+.076*sin(6*z+x*3);
       positions.push(b*1.655+x*r,.73*y+.11*sin(x*5+b)*sin(h)**2,z*r+.13*b);
     }
     for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
       const a=id(i,j),b=id(i+1,j),c=id(i,j+1),d=id(i+1,j+1);
       if(a!==b)indices.push(a,b,c);if(c!==d)indices.push(b,d,c);
     }
   }
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}
function obj(text){
 const src=[],indices=[],positions=[],used=new Map();
 for(const line of text.split(/\r?\n/)){
   const [key,...row]=line.split('#')[0].trim().split(/\s+/);
   if(key==='v')src.push(row.slice(0,3).map(Number));
   if(key!=='f')continue;
   const face=row.map(x=>{
     const n=parseInt(x.split('/')[0],10),i=n<0?src.length+n:n-1;
     if(!src[i]||src[i].length!==3||!src[i].every(Number.isFinite))throw Error('Invalid OBJ vertex');
     if(!used.has(i)){used.set(i,positions.length/3);positions.push(...src[i]);}
     return used.get(i);
   });
   for(let k=2;k<face.length;k++)indices.push(face[0],face[k-1],face[k]);
   if(indices.length>360000)throw Error('Use a mesh under 120,000 triangles.');
 }
 if(!indices.length)throw Error('No OBJ faces found.');
 const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
 positions.forEach((x,i)=>{const k=i%3;lo[k]=Math.min(lo[k],x);hi[k]=Math.max(hi[k],x)});
 const scale=1.8/Math.max(...diff(hi,lo));
 return {positions:Float32Array.from(positions,(x,i)=>scale*(x-.5*(lo[i%3]+hi[i%3]))),indices:Uint32Array.from(indices)};
}
const shader=`
struct View{extent:vec4f,light:vec4f,base:vec4f,accent:vec4f,back:vec4f,
  lightMotion:vec4f,waves:array<vec4f,8>}
struct Vertex{p:vec4f,n:vec4f}
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var<storage,read> skin:array<Vertex>;
@group(0) @binding(2) var<storage,read> grains:array<vec4f>;
struct V{@builtin(position) clip:vec4f,@location(0) n:vec3f,@location(1) rest:vec3f,
 @location(2) shading:vec3f,@location(3) uv:vec2f,@location(4) organ:vec4f,@location(5) energy:f32}
fn project(p:vec3f)->vec4f{// Last guard for paused resizes and the edge of each grain billboard.
 return vec4f(clamp(p.xy/view.extent.xy,vec2f(-.975),vec2f(.975)),.5-clamp(p.z*.12,-.48,.48),1.);}
@vertex fn vert(@builtin(vertex_index) i:u32,@location(0) rest:vec3f,@location(1) organ:vec4f)->V{
 let s=skin[i];var o:V;o.clip=project(s.p.xyz);o.rest=rest;o.n=s.n.xyz;
 o.organ=organ;o.energy=0.;
 for(var j=0u;j<u32(view.lightMotion.x);j++){
   let w=view.waves[j];
   let t=abs(distance(s.p.xy,w.xy)-w.z);
   o.energy+=w.w*(1.-smoothstep(0.,.33,t));
 }
 // Soft occlusion from a sparse set of live surface samples.
 var ao=0.;let n=arrayLength(&skin);
 for(var k=0u;k<22u;k++){
   let q=skin[(k*3571u+59u)%n].p.xyz-s.p.xyz;
   let r2=dot(q,q)+.006;
   ao+=max(0.,dot(q,o.n))*inverseSqrt(r2)/(1.+9.*r2);
 }
 o.shading=vec3f(exp(-.43*ao),s.p.w,s.n.w);o.uv=vec2f(0.);return o;
}
@vertex fn dots(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32)->V{
 var q=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
 let p=grains[j];var o:V;o.uv=q[i];o.clip=project(p.xyz+vec3f(o.uv*view.extent.z*.42,0.));
 o.n=vec3f(0.);o.rest=p.xyz;o.energy=0.;o.organ=vec4f(0.);o.shading=vec3f(1.,p.w,0.);return o;
}
fn film(h:f32)->vec3f{return .53+.46*cos(h*2.4+vec3f(0.,2.,4.));}
@fragment fn frag(o:V)->@location(0) vec4f{
 var n=normalize(o.n+vec3f(0.,0.,1e-6));let mode=view.extent.w;
 if(mode>2.5){
   if(dot(o.uv,o.uv)>1.){discard;}
   n=vec3f(o.uv,sqrt(max(0.,1.-dot(o.uv,o.uv))));
 }
 let v=vec3f(0.,0.,1.);let l=normalize(view.light.xyz);let h=normalize(l+v);
 let nv=clamp(dot(n,v),0.,1.);
 let u=o.rest;let mixT=.5+.5*sin(4.1*u.x+2.2*u.y+2.3*u.z+1.9*sin(2.1*u.x-2.*u.z));
 var col=mix(view.base.rgb,view.accent.rgb,smoothstep(.12,.97,mixT));
 if(mode>.5){col=film(o.shading.y);}
 if(mode>1.5&&mode<2.5){col=mix(vec3f(.18,.70,.97),vec3f(1.,.13,.03),smoothstep(-.14,.14,o.shading.z));}
 let wrap=clamp((dot(n,l)+.37)/1.37,0.,1.);
 let r=reflect(-v,n);let fresnel=pow(1.-nv,3.);
 let wide=pow(max(0.,dot(n,h)),22.);
 let strip=exp(-48.*pow(abs(r.y-.57+.18*r.x),2.)-2.4*r.x*r.x)*smoothstep(-.25,.15,r.z);
 let small=pow(max(0.,dot(n,h)),114.);
 let edge=pow(max(0.,dot(n,normalize(vec3f(.6,-.9,.06)))),4.);
 let ao=o.shading.x;
 let lambert=col*(.17+wrap*view.light.w)*ao;
 let sheen=(wide*.145+small*.94+strip*.79)*vec3f(1.,.93,.86);
 let translucence=col*col*.28*pow(1.-nv,1.45)+view.back.xyz*(edge*.7+fresnel*.78);
 var c=lambert+ao*(translucence+sheen*view.base.w)+vec3f(.14,.08,.24)*fresnel;
 if(mode<.5){
   // The ridges and fine illuminated dots are fixed to rest coordinates.
   // The broad luminous response follows the pressure wave and local strain.
   let k=o.organ.w;
   let t=o.organ.x;
   let a=atan2(o.organ.z,o.organ.y+.0001);
   let flare=min(1.8,o.energy+smoothstep(.025,.42,abs(o.shading.z))*.34);
   let glow=view.back.xyz;
   if(k>.5){
     let cap=k<1.5;
     let theta=select(4.*a+16.*t,14.*a+.42*sin(2.244*t),cap);
     let along=select(t*23.+k,t*36.,cap);
     let ribbon=.5+.5*cos(theta+.24*sin(16.*t+k));
     let vein=pow(ribbon,9.);
     let beads=pow(.5+.5*cos(6.283*along),7.)*pow(ribbon,4.);
     let spots=pow(.5+.5*cos(theta*3.+2.*sin(15.*t)),6.)*pow(.5+.5*cos(25.*along),4.);
     let lip=select(smoothstep(.72,1.,t),exp(-75.*abs(t-.7)),cap);
     let hot=select(.31+.38*cos(k*4.7)+.34*t,.23+.55*t,cap);
     let pigment=mix(view.base.rgb,view.accent.rgb,clamp(hot+.26*ribbon,0.,1.));
     let fine=select(.34,.12,cap)*vein+.61*lip+.78*beads+.20*spots;
     let border=pow(1.-nv,2.35);
     let opal=select(vec3f(1.5,.19,.32),view.accent.rgb,view.base.x>.1);
     let blush=pow(.5+.5*cos(9.*t+1.3*sin(a*3.)+k*1.3),4.);
     let lamp=select(.24,.09,cap)*vein+.51*beads+.7*lip;
     c=pigment*(.14+.74*wrap*view.light.w)*ao;
     c+=view.accent.rgb*(.17*edge+.28*border+.12*vein)*view.light.w;
     c+=glow*(fine*(.11+.39*wrap)+border*.49)*view.light.w;
     c+=opal*(.32*blush*(.12+vein)+lamp*.45)*(1.+flare)*view.light.w;
     c+=view.base.w*(sheen*.58+small*.24);
     c+=flare*glow*(fine*1.12+.33+.24*border);
   }else{
     c+=flare*glow*(.26+.5*fresnel);
   }
 }
 return vec4f(pow(c/(c+.83)*1.18,vec3f(.48)),1.);
}`;
const tones={
 deep:[[.021,.002,.125],[.18,.056,1.05],[.02,1.2,1.58]],
 coral:[[.12,.012,.32],[1.7,.076,.23],[1.6,.87,.3]],
 bloom:[[1.42,.078,.16],[.50,.026,.85],[.09,.42,1.5]],
 amber:[[1.55,.24,.014],[1.5,.026,.11],[.95,.57,.12]],
 tidal:[[.016,.97,.69],[.012,.07,1.44],[.83,.31,1.23]],
 pearl:[[.91,.86,.75],[.5,.56,.7],[.74,.62,.73]]
};
const lamps={studio:[-.46,.80,.67,1.12],soft:[.1,.32,1,.84],contrast:[.8,.52,.05,1.48],edge:[-.94,.35,-.32,1.44],low:[.48,-.62,.19,.63]};
let device,context,format,uniform,layout,depth,msaa,sim,bind,colors,triangles,details,count,mesh,source,alive=true,ready=false,paused=false;
const pipelines=new Map(),pointers=new Map(),lastHands=new Map(),settings={};
let scaleX=2.72,scaleY=1,stamp=0,start=0,frames=0,pending=0,changed=true,scene='medusa',samples=1;
const say=text=>{$('status').textContent=text};
function fault(e){alive=false;$('retry').hidden=false;say(e.message||String(e));$('notice').hidden=false;$('notice').textContent=$('status').textContent;}
function fill(data,usage){
 const b=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST});device.queue.writeBuffer(b,0,data);return b;
}
function build(){
 const type=$('shape').value;
 const newMesh=type==='custom'?source:sculpture(type);
 const opts={bindingDamping:type==='medusa'?.92:0,spacing:+$('spacing').value,clusterSize:+$('size').value,distribution:$('distribution').value,seed:+$('seed').value};
 const next=RheonGrains.create(device,newMesh,opts);
 const u=GPUBufferUsage;
 const group=device.createBindGroup({layout,entries:[uniform,next.surface,next.particles].map((buffer,binding)=>({binding,resource:{buffer}}))});
 sim?.destroy();colors?.destroy();triangles?.destroy();details?.destroy();
 details=fill(newMesh.coords||new Float32Array(newMesh.positions.length/3*4),u.VERTEX);
 colors=fill(newMesh.positions,u.VERTEX);triangles=fill(newMesh.indices,u.INDEX);
 clearGestures();scene=type;mesh=newMesh;count=mesh.indices.length;sim=next;bind=group;
 $('counts').textContent=sim.count.toLocaleString()+' grains · '+sim.clusterCount+' clusters · '+sim.linkCount.toLocaleString()+' glue links · '+(count/3).toLocaleString()+' triangles';
 changed=true;ready=true;
}
function rebuild(){
 if(!device||!alive)return;
 $('notice').hidden=true;
 try{build()}catch(e){$('shape').value=scene;$('notice').hidden=false;$('notice').textContent=e.message+' Try a denser scatter or another closed surface.';if(!sim)fault(e);}
}
function pipeline(dots){
 const key=samples*2+Number(dots);
 if(!pipelines.has(key)){
   const module=device.createShaderModule({code:shader});
   pipelines.set(key,device.createRenderPipeline({layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),
     vertex:{module,entryPoint:dots?'dots':'vert',buffers:dots?[]:[{arrayStride:12,attributes:[{format:'float32x3',offset:0,shaderLocation:0}]},{arrayStride:16,attributes:[{format:'float32x4',offset:0,shaderLocation:1}]}]},
     primitive:{topology:'triangle-list',cullMode:'none'},fragment:{module,entryPoint:'frag',targets:[{format}]},
     depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'},multisample:{count:samples}}));
 }
 return pipelines.get(key);
}
function viewport(){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return false;
 const quality=$('renderQuality').value;
 const factor=Math.min(device.limits.maxTextureDimension2D/Math.max(w,h),Math.sqrt(9300000/w/h),
   ({low:1,default:Math.min(2,Math.max(1.25,devicePixelRatio)),high:2,super:2.7})[quality]);
 const width=Math.round(w*factor),height=Math.round(h*factor),ms=quality==='high'||quality==='super'?4:1;
 if(!depth||canvas.width!==width||canvas.height!==height||ms!==samples){
   samples=ms;canvas.width=width;canvas.height=height;depth?.destroy();msaa?.destroy();
   const texture=format=>device.createTexture({size:[width,height],sampleCount:samples,format,usage:GPUTextureUsage.RENDER_ATTACHMENT});
   depth=texture('depth24plus');msaa=samples===4?texture(format):null;changed=true;
 }
 const a=w/h;
 scaleY=scene==='medusa'?Math.max(1.10,3.04/a)/settings.zoom:Math.max(scene==='knot'?1.39:scene==='custom'?1.18:1.01,(scene==='knot'?2.03:scene==='custom'?1.18:2.77)/a)/settings.zoom;
 scaleX=scaleY*a;
 return true;
}
// The same wave packet drives both the point forces and emitted light.
const waves=[],grips=new Map();
let clock=0,nextBeat=.45;
function pulse(x,y,energy=1){
 waves.unshift({x,y,born:clock,energy});
 if(waves.length>6)waves.length=6;
 changed=true;
}
function release(key){
 const g=grips.get(key);
 if(g)pulse(g.x,g.y,1+Math.min(.75,Math.hypot(g.x-g.ax,g.y-g.ay)));
 grips.delete(key);
}
function grab(key,p){
 let g=grips.get(key);
 if(!g){g={ax:p.x,ay:p.y};grips.set(key,g);}
 g.x=p.x;g.y=p.y;
}
function clearGestures(){
 pointers.clear();lastHands.clear();grips.clear();waves.length=0;clock=0;nextBeat=.45;
}
function point(x,y,before,time,r=1){
 const vx=before?clamp((x-before.x)*1000/Math.max(12,time-before.time),-5,5):0;
 const vy=before?clamp((y-before.y)*1000/Math.max(12,time-before.time),-5,5):0;
 return {x,y,vx,vy,time,r};
}
function contacts(now){
 const pts=[...pointers].map(([key,p])=>({...p,key}));
 const seen=new Set();
 for(const hand of window.restlessContacts||[]){
   const {key,time}=hand,prev=lastHands.get(key);
   const p=prev?.time===time?prev:point((hand.x*2-1)*scaleX,(1-2*hand.y)*scaleY,prev,time,hand.r);
   seen.add(key);lastHands.set(key,p);
   if(hand.grip)grab(key,p);else release(key);
   if(!hand.skip)pts.push({...p,key});
 }
 for(const k of lastHands.keys())if(!seen.has(k)){release(k);lastHands.delete(k)}
 const active=[],lights=[];
 for(let i=waves.length-1;i>=0;i--){
   const w=waves[i],age=clock-w.born;
   const front=age*2.75;
   if(front>6.3){waves.splice(i,1);continue;}
   const amp=w.energy*Math.exp(-.78*age);
   active.push({x:w.x,y:w.y,front,radius:.435,strength:amp*settings.pulseForce});
   lights.push(w.x,w.y,front,amp);
 }
 // Fold several tracked fingertips into one comparable force budget.
 const divisor=Math.sqrt(Math.max(1,pts.length/2));
 for(const p of pts){
   if(active.length>=32)break;
   const fade=Math.exp(-Math.max(0,now-p.time)/106),gain=settings.push;
   const g=grips.get(p.key);
   if(lights.length<32)lights.push(p.x,p.y,.03,g?1.4:.58);
   if(g)active.push({x:g.x,y:g.y,anchorX:g.ax,anchorY:g.ay,
      radius:settings.reach*1.38,grip:gain*5.8,strength:0});
   else active.push({x:p.x,y:p.y,radius:settings.reach*clamp(p.r,.45,1.7),
     strength:(settings.push*( $('response').value==='gather'?-.92:1.35))/divisor,
     vx:p.vx*fade*gain/15/divisor,vy:p.vy*fade*gain/15/divisor});
 }
 return {active,lights};
}
function tick(now){
 if(!alive)return;requestAnimationFrame(tick);
 if(!ready||document.hidden||pending>=2)return;
 try{
   if(!viewport()||(paused&&!changed)){stamp=now;return;}
   const dt=stamp?Math.min(.033,(now-stamp)/1000):1/60;stamp=now;
   const encoder=device.createCommandEncoder();
   if(!paused){
     clock+=dt*settings.timeScale;
     if(settings.beat>0&&clock>=nextBeat){
       pulse(scene==='medusa'?1.65:0,0,.78);
       nextBeat=clock+60/settings.beat;
     }
   }
   const {active,lights}=contacts(now);
   sim.step(encoder,paused?0:dt,{...settings,pointers:active,
     bounds:{x:scaleX*.96,y:scaleY*.96,padding:sim.spacing*1.12,rebound:settings.bounce}});

   const view=+$('mode').value,tonesNow=tones[$('palette').value],dots=view===3;
   device.queue.writeBuffer(uniform,0,new Float32Array([scaleX,scaleY,sim.spacing,view,...lamps[$('lighting').value],
     ...tonesNow[0],settings.gloss,...tonesNow[1],1,...tonesNow[2],1,lights.length/4,0,0,0,...lights]));
   const screen=context.getCurrentTexture().createView();
   const pass=encoder.beginRenderPass({colorAttachments:[{view:msaa?msaa.createView():screen,...(msaa?{resolveTarget:screen}:{}),clearValue:[.003,.008,.036,1],loadOp:'clear',storeOp:'store'}],
     depthStencilAttachment:{view:depth.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'discard'}});
   pass.setPipeline(pipeline(dots));pass.setBindGroup(0,bind);
   if(dots)pass.draw(6,sim.count);
   else{pass.setVertexBuffer(0,colors);pass.setVertexBuffer(1,details);pass.setIndexBuffer(triangles,'uint32');pass.drawIndexed(count);}
   pass.end();device.queue.submit([encoder.finish()]);pending++;
   device.queue.onSubmittedWorkDone().catch(fault).finally(()=>pending--);
   changed=false;frames++;
   if(now-start>950||paused){
     say(paused?'Paused':'Rheon Grains · '+Math.round(1000*frames/(now-start))+' fps');frames=0;start=now;
   }
 }catch(e){fault(e)}
}
async function run(){
 if(!navigator.gpu)throw Error('Restless Matter requires WebGPU. Use a compatible browser with graphics acceleration enabled.');
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
 if(!adapter)throw Error('No WebGPU device available.');
 device=await adapter.requestDevice();device.lost.then(e=>fault(Error('Graphics device lost. '+e.message)));
 device.addEventListener('uncapturederror',e=>fault(e.error));
 context=canvas.getContext('webgpu');format=navigator.gpu.getPreferredCanvasFormat();
 context.configure({device,format,alphaMode:'opaque'});
 uniform=device.createBuffer({size:224,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 layout=device.createBindGroupLayout({entries:[0,1,2].map(binding=>({binding,visibility:binding?GPUShaderStage.VERTEX:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:binding?'read-only-storage':'uniform'}}))});
 build();start=performance.now();say('Rheon Grains · warming up');requestAnimationFrame(tick);
}
for(const el of document.querySelectorAll('.control-group input[type=range]')){
 const update=()=>{settings[el.id]=+el.value;$(el.id+'Out').textContent=el.value;changed=true};
 el.oninput=update;update();
}
for(const el of document.querySelectorAll('select'))el.addEventListener('change',()=>{changed=true});
for(const id of ['shape','spacing','size','distribution','seed'])$(id).onchange=rebuild;
$('import').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 try{
   if(f.size>12e6)throw Error('Use an OBJ under 12 MB.');
   source=obj(await f.text());$('custom').disabled=false;$('shape').value='custom';rebuild();
 }catch(e){$('notice').hidden=false;$('notice').textContent=e.message;}
};
$('screenFormat').onchange=()=>stage.dataset.format=$('screenFormat').value;
$('full').onclick=async()=>{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else stage.classList.toggle('expanded')};
$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'Resume':'Pause';changed=true;stamp=0;};
$('reset').onclick=()=>{clearGestures();sim?.reset();changed=true};
$('pulse').onclick=()=>{
 if(paused)$('pause').click();
 pulse(scene==='medusa'?1.65:0,0,1.3);
};
$('beat').addEventListener('input',()=>{nextBeat=clock+.3});
$('retry').onclick=()=>location.reload();
function touch(e){
 const r=canvas.getBoundingClientRect(),x=((e.clientX-r.left)*2/r.width-1)*scaleX,y=(1-(e.clientY-r.top)*2/r.height)*scaleY;
 const p=point(x,y,pointers.get(e.pointerId),performance.now());
 pointers.set(e.pointerId,p);
 if(canvas.hasPointerCapture(e.pointerId))grab(e.pointerId,p);
 changed=true;
}
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);touch(e);grab(e.pointerId,pointers.get(e.pointerId))};
canvas.onpointermove=touch;
for(const name of ['pointerup','pointerleave','pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>{
 if(name==='pointerleave'&&canvas.hasPointerCapture(e.pointerId))return;
 release(e.pointerId);pointers.delete(e.pointerId);
});
window.addEventListener('blur',clearGestures);
document.addEventListener('visibilitychange',()=>{stamp=0;start=performance.now();frames=0;clearGestures()});
run().catch(fault);
