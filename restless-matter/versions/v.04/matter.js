'use strict';
const $=id=>document.getElementById(id),stage=$('stage'),canvas=$('view');
const tau=Math.PI*2,{sin,cos}=Math;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
// Infinite, 3D Head Scan by Lee Perry-Smith, CC BY 3.0. The cropped
// watertight surface and texture coordinates live in portrait.bin.
let scan,albedo,normalMap,prepared,signature;
async function loadPortrait(){
 const root=new URL('./versions/v.04/',document.baseURI);
 const read=async name=>{
   const r=await fetch(new URL(name,root));
   if(!r.ok)throw Error('Could not load '+name);
   return r;
 };
 async function map(name){
   const img=await createImageBitmap(await (await read(name)).blob(),{colorSpaceConversion:'none'});
   const tex=device.createTexture({size:[img.width,img.height],format:'rgba8unorm',
     usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_DST});
   device.queue.copyExternalImageToTexture({source:img},{texture:tex},[img.width,img.height]);
   img.close();return tex.createView();
 }
 const [file,colour,normal]=await Promise.all([read('portrait.bin'),map('Map-COL.jpg'),map('Infinite-Level_02_Tangent_SmoothUV.jpg')]);
 albedo=colour;normalMap=normal;
 const bytes=await file.arrayBuffer(),[n,m]=new Uint32Array(bytes,0,2);
 const data=new Float32Array(bytes,8,n*6);
 const positions=new Float32Array(n*3),coords=new Float32Array(n*4);
 for(let i=0;i<n;i++){
   positions.set(data.subarray(i*6,i*6+3),3*i);
   coords.set(data.subarray(6*i+3,6*i+6),4*i);
 }
 scan={positions,coords,indices:new Uint32Array(bytes,8+24*n,m)};
}
// Sample and bind a single canonical volume. Replicate the complete
// constraint graph with fresh indices, lengths and rest-space features.
// There are no links between heads and no shared dynamic particles.
function portraits(opts){
 const key=JSON.stringify(opts);
 if(key!==signature){prepared=RheonGrains.prepare(scan,opts);signature=key}
 const t=prepared,N=settings.population;
 const out={population:N,spacing:t.spacing,count:N*t.count,vertexCount:N*t.vertexCount,
   clusterCount:N*t.clusterCount,local:new Float32Array(N*t.rest.length),poses:new Float32Array(32*20),
   coords:new Float32Array(N*scan.coords.length),indices:new Uint32Array(scan.indices.length*N)};
 for(const k of ['clusters','rest','meta','links','surfaceRest','binding','heads','fans']){
   out[k]=new t[k].constructor(t[k].length*N);
 }
 let rng=opts.seed;
 const random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/4294967296);
 const centres=[];
 for(let j=0;j<N;j++){
   const ng=t.count*j,nv=t.vertexCount*j,base=j*t.links.length/4;
   const scale=.79+.38*random(),radius=.49*scale;
   const jaw=random()-.5,wide=random()-.5,smile=random()-.5,length=random()-.5;
   // Best candidate sampling spreads faces without fixed rows or columns.
   let x,y,best=-1;
   for(let q=0;q<160;q++){
     const a=(random()*2-1)*(scaleX*.952-radius*.97);
     const b=(random()*2-1)*(scaleY*.938-radius*1.1);
     let space=10;
     for(const [i,k,r] of centres)space=Math.min(space,Math.hypot(1.23*(a-i),b-k)/(r+radius));
     if(space>best){best=space;x=a;y=b}
   }
   const z=.39*(random()-.5);
   centres.push([x,y,radius]);
   const phase=9.71*j+.92;
   const yaw=.60*Math.sin(phase),pitch=.21*Math.cos(phase),roll=.31*Math.cos(phase*2);
   const c=Math.cos,s=Math.sin;
   out.poses.set([x,y,z,radius,x,y,z,0,(random()-.5)*.42,(random()-.5)*.42,0,0,yaw,pitch,roll,phase],16*j);
   function point(src,dst,i,k){
     const u=src[i],v=src[i+1],d=src[i+2];
     const cheek=Math.exp(-((v+.21)**2)*65);
     const lips=Math.exp(-((v+.252)**2)*240)*Math.min(1,Math.abs(u)*6)*Math.max(0,d*2);
     const nose=Math.exp(-u*u*245-(v+.11)**2*135)*Math.max(0,d*2);
     const X=scale*u*(1+.24*wide+.34*jaw*cheek);
     const Y=scale*(v*(1+length*.14)+smile*lips*.094);
     const Z=scale*(d+nose*length*.086);
     if(dst===out.rest)out.local.set([X,Y,Z,0],k);
     const ux=X*c(yaw)+Z*s(yaw),uz=Z*c(yaw)-X*s(yaw);
     const uy=Y*c(pitch)-uz*s(pitch);
     dst[k]=x+ux*c(roll)-uy*s(roll);dst[k+1]=y+uy*c(roll)+ux*s(roll);
     dst[k+2]=z+uz*c(pitch)+Y*s(pitch);
     dst[k+3]=src[i+3]+j*t.clusterCount;
   }
   for(let i=0;i<t.count;i++){
     const k=i+ng;
     point(t.rest,out.rest,i*4,k*4);
     out.clusters[k]=t.clusters[i]+j*t.clusterCount;
     out.meta.set([base+t.meta[4*i],base+t.meta[4*i+1],t.meta[4*i+2],j],4*k);
   }
   for(let i=0;i<t.count;i++){
     const row=4*(i+ng),r=out.rest;
     // Use the same local reference density as the live volume projection.
     let rho=0;
     for(let k=ng*4;k<(ng+t.count)*4;k+=4){
       if(row===k)continue;
       const d2=(r[row]-r[k])**2+(r[row+1]-r[k+1])**2+(r[row+2]-r[k+2])**2;
       const w=Math.max(0,1-d2/(1.72*t.spacing)**2);rho+=w*w*w;
     }
     out.meta[row+2]=rho;
     for(let m=t.meta[4*i];m<t.meta[4*i+1];m++){
       const l=t.links[4*m]+ng,b=l*4;
       const d=Math.hypot(r[row]-r[b],r[row+1]-r[b+1],r[row+2]-r[b+2]);
       out.links.set([l,d,0,1],4*(base+m));
     }
   }
   out.coords.set(scan.coords,j*scan.coords.length);
   for(let i=0;i<t.vertexCount;i++){
     const k=i+nv;
     point(t.surfaceRest,out.surfaceRest,4*i,4*k);
     out.coords[k*4+3]=j;
     out.heads[k*2]=t.heads[i*2]+j*t.fans.length/2;out.heads[k*2+1]=t.heads[i*2+1];
   }
   for(let i=0,start=t.binding.length*j;i<t.binding.length;i+=2){
     out.binding[start+i]=t.binding[i]+ng;out.binding[start+i+1]=t.binding[i+1];
   }
   for(let i=0;i<t.fans.length;i++)out.fans[j*t.fans.length+i]=t.fans[i]+nv;
   for(let i=0;i<scan.indices.length;i++)out.indices[j*scan.indices.length+i]=scan.indices[i]+nv;
 }
 return out;
}

const shader=`
struct View{extent:vec4f,light:vec4f,material:vec4f}
struct Vertex{p:vec4f,n:vec4f}
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var<storage,read> skin:array<Vertex>;
@group(0) @binding(2) var<storage,read> grains:array<vec4f>;
@group(0) @binding(3) var skinMap:texture_2d<f32>;
@group(0) @binding(4) var bumps:texture_2d<f32>;
@group(0) @binding(5) var filterMap:sampler;
struct V{@builtin(position) clip:vec4f,@location(0) n:vec3f,@location(1) world:vec3f,
 @location(2) info:vec2f,@location(3) data:vec4f}
fn project(p:vec3f)->vec4f{
 return vec4f(clamp(p.xy/view.extent.xy,vec2f(-.976),vec2f(.976)),.5-clamp(p.z*.16,-.48,.48),1.);
}
@vertex fn vert(@builtin(vertex_index) i:u32,@location(0) data:vec4f)->V{
 let s=skin[i];var o:V;o.clip=project(s.p.xyz);o.world=s.p.xyz;o.n=s.n.xyz;
 o.data=data;o.info=vec2f(s.p.w,s.n.w);return o;
}
@vertex fn dots(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32)->V{
 var q=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
 let p=grains[j];var o:V;o.clip=project(p.xyz+vec3f(q[i]*view.extent.z*.48,0.));
 o.n=vec3f(0.);o.world=p.xyz;o.data=vec4f(q[i],0.,0.);o.info=vec2f(p.w,0.);return o;
}
fn film(h:f32)->vec3f{return .49+.43*cos(h*2.4+vec3f(0.,2.,4.));}
@fragment fn bead(o:V)->@location(0) vec4f{
 let d=dot(o.data.xy,o.data.xy);
 if(d>1.){discard;}
 let n=vec3f(o.data.xy,sqrt(1.-d));
 let c=film(o.info.x)*(.34+.62*max(0.,dot(n,normalize(view.light.xyz))));
 return vec4f(c+pow(max(0.,dot(n,normalize(vec3f(-.35,.44,1.)))),14.)*.74,1.);
}
@fragment fn frag(o:V)->@location(0) vec4f{
 let uv=vec2f(o.data.x,1.-o.data.y);
 let normal=normalize(o.n+vec3f(0.,0.,1e-7));
 // Build a tangent frame from the deformed surface so pore detail
 // follows stretching and does not drift across the eyelids or lips.
 let dx=dpdx(o.world);let dy=dpdy(o.world);
 let du=dpdx(uv);let dv=dpdy(uv);
 let side=cross(dy,normal);let up=cross(normal,dx);
 let t=side*du.x+up*dv.x;let b=side*du.y+up*dv.y;
 let f=sign(dot(dx,up))*inverseSqrt(max(1e-18,max(dot(t,t),dot(b,b))));
 let micro=textureSample(bumps,filterMap,uv).xyz*2.-1.;
 let n=normalize(normal+.38*f*(t*micro.x+b*micro.y));
 let base=textureSample(skinMap,filterMap,uv).rgb;
 let id=o.data.w;let variation=fract(id*.618+.4);
 let pigment=mix(vec3f(.49,.29,.214),vec3f(1.08,.96,.90),variation);
 var albedo=pow(base,vec3f(2.18))*pigment;
 let mode=view.extent.w;
 let style=view.material.y;
 if(style==1.){albedo=mix(vec3f(.27,.135,.082),vec3f(.82,.76,.67),base.r);}
 if(style==2.){albedo=vec3f(.037,.021,.034)*(.36+base.r);}
 if(style==3.){albedo=vec3f(.87,.023,.013)*base.r;}
 if(mode==1.){albedo=film(o.info.x);}
 if(mode==2.){albedo=mix(vec3f(.03,.08,.14),select(vec3f(.01,.6,1.),vec3f(1.,.12,.014),o.info.y>0.),smoothstep(.005,.17,abs(o.info.y)));}
 let l=normalize(view.light.xyz);
 let v=vec3f(0.,0.,1.);
 let facing=clamp(dot(n,v),0.,1.);
 let ndl=dot(n,l);
 let cavity=o.data.z;
 let rim=pow(1.-facing,2.45);
 let wrapped=max(vec3f(0.),(ndl+vec3f(.43,.235,.17))/vec3f(1.43,1.235,1.17));
 let blue=max(0.,dot(n,normalize(vec3f(1.,.27,-.51))));
 let peach=max(0.,dot(n,normalize(vec3f(-.84,.06,-.66))));
 let spec=max(0.,dot(n,normalize(v+l)));
 let sheen=pow(spec,53.)*.24+pow(spec,13.)*.062;
 let sky=.075+.076*n.y;
 var c=albedo*(vec3f(1.08,.95,.88)*wrapped*1.24+vec3f(.58,.69,1.)*max(.05,sky)+vec3f(.078,.023,.045));
 c+=vec3f(1.,.86,.76)*sheen*view.material.x*mix(.65,1.45,variation);
 c+=vec3f(.27,.54,1.2)*blue*blue*(.74+rim*1.7)+vec3f(1.18,.27,.08)*peach*(.38+rim);
 c+=vec3f(.12,.19,.40)*rim*(.4+.6*n.y);
 c*=view.light.w*cavity;
 let tone=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
 return vec4f(pow(clamp(tone,vec3f(0.),vec3f(1.)),vec3f(.48)),1.);
}
`;
const lamps={studio:[-.46,.80,.67,1.12],soft:[.1,.32,1,.84],contrast:[.8,.52,.05,1.48],edge:[-.94,.35,-.32,1.44],low:[.48,-.62,.19,.63]};
let device,context,format,uniform,layout,depth,msaa,sim,bind,triangles,details,count,alive=true,ready=false,paused=false;
const pipelines=new Map(),pointers=new Map(),lastHands=new Map(),settings={};
let scaleX=2.72,scaleY=1,stamp=0,start=0,frames=0,pending=0,changed=true,samples=1;
const say=text=>{$('status').textContent=text};
function fault(e){alive=false;$('retry').hidden=false;say(e.message||String(e));$('notice').hidden=false;$('notice').textContent=$('status').textContent;}
function fill(data,usage){
 const b=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST});device.queue.writeBuffer(b,0,data);return b;
}
function frameSize(){
 const a=canvas.clientWidth/Math.max(1,canvas.clientHeight)||3;
 const target=Math.max(.85,Math.sqrt(settings.population*.339/a));
 scaleY=Math.max(.73,.67/a,target)/settings.zoom;
 scaleX=scaleY*a;
}
function build(){
 frameSize();
 const opts={bindingDamping:.56,spacing:+$('spacing').value,clusterSize:+$('size').value,distribution:$('distribution').value,seed:+$('seed').value};
 const crowd=portraits(opts);
 const next=RheonGrains.create(device,crowd,opts);
 const entries=[uniform,next.surface,next.particles].map((buffer,binding)=>({binding,resource:{buffer}}));
 entries.push({binding:3,resource:albedo},{binding:4,resource:normalMap},
   {binding:5,resource:device.createSampler({minFilter:'linear',magFilter:'linear'})});
 const group=device.createBindGroup({layout,entries});
 sim?.destroy();triangles?.destroy();details?.destroy();
 details=fill(crowd.coords,GPUBufferUsage.VERTEX);
 triangles=fill(crowd.indices,GPUBufferUsage.INDEX);
 clearGestures();count=crowd.indices.length;sim=next;bind=group;
 $('counts').textContent=crowd.population+' faces · '+sim.count.toLocaleString()+' grains · '+sim.clusterCount+' clusters · '+sim.linkCount.toLocaleString()+' glue links · '+(count/3).toLocaleString()+' triangles';
 stamp=0;changed=true;ready=true;
}
function rebuild(){
 if(!device||!alive||!scan)return;
 $('notice').hidden=true;
 try{build()}catch(e){$('notice').hidden=false;$('notice').textContent=e.message;if(!sim)fault(e);}
}
function pipeline(dots){
 const key=samples*2+Number(dots);
 if(!pipelines.has(key)){
   const module=device.createShaderModule({code:shader});
   pipelines.set(key,device.createRenderPipeline({layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),
     vertex:{module,entryPoint:dots?'dots':'vert',buffers:dots?[]:[{arrayStride:16,attributes:[{format:'float32x4',offset:0,shaderLocation:0}]}]},
     primitive:{topology:'triangle-list',cullMode:'none'},fragment:{module,entryPoint:dots?'bead':'frag',targets:[{format}]},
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
 frameSize();
 return true;
}
let token=0;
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
 if(!g){g={ax:p.x,ay:p.y,token:++token};grips.set(key,g);}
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
 const active=[];
 for(let i=waves.length-1;i>=0;i--){
   const w=waves[i],age=clock-w.born;
   const front=age*2.75;
   if(front>2*Math.hypot(scaleX,scaleY)){waves.splice(i,1);continue;}
   const amp=w.energy*Math.exp(-.78*age);
   active.push({x:w.x,y:w.y,front,radius:.435,strength:amp*settings.pulseForce});

 }
 // Fold several tracked fingertips into one comparable force budget.
 const divisor=Math.sqrt(Math.max(1,pts.length/2));
 for(const p of pts){
   if(active.length>=32)break;
   const fade=Math.exp(-Math.max(0,now-p.time)/106),gain=settings.push;
   const g=grips.get(p.key);

   if(g)active.push({x:g.x,y:g.y,anchorX:g.ax,anchorY:g.ay,
      radius:settings.reach*.78,grip:g.token,strength:0});
   else active.push({x:p.x,y:p.y,radius:settings.reach*clamp(p.r,.45,1.7),
     strength:(settings.push*( $('response').value==='gather'?-.92:1.35))/divisor,
     vx:p.vx*fade*gain/15/divisor,vy:p.vy*fade*gain/15/divisor});
 }
 return {active};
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
       pulse(scaleX*.71*sin(clock*1.57),scaleY*.4*cos(clock*1.71),.50);
       nextBeat=clock+60/settings.beat;
     }
   }
   const {active}=contacts(now);
   sim.step(encoder,paused?0:dt,{...settings,pointers:active,
     bounds:{x:scaleX*.96,y:scaleY*.96,padding:sim.spacing*.62,rebound:settings.bounce}});

   const view=+$('mode').value,dots=view===3;
   device.queue.writeBuffer(uniform,0,new Float32Array([scaleX,scaleY,sim.spacing,view,...lamps[$('lighting').value],
     settings.gloss,+$('palette').value,0,0]));
   const screen=context.getCurrentTexture().createView();
   const pass=encoder.beginRenderPass({colorAttachments:[{view:msaa?msaa.createView():screen,...(msaa?{resolveTarget:screen}:{}),clearValue:[.005,.004,.012,1],loadOp:'clear',storeOp:'store'}],
     depthStencilAttachment:{view:depth.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'discard'}});
   pass.setPipeline(pipeline(dots));pass.setBindGroup(0,bind);
   if(dots)pass.draw(6,sim.count);
   else{pass.setVertexBuffer(0,details);pass.setIndexBuffer(triangles,'uint32');pass.drawIndexed(count);}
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
 uniform=device.createBuffer({size:48,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const entries=[0,1,2].map(binding=>({binding,visibility:binding?GPUShaderStage.VERTEX:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:binding?'read-only-storage':'uniform'}}));
 for(const binding of [3,4])entries.push({binding,visibility:GPUShaderStage.FRAGMENT,texture:{}});
 entries.push({binding:5,visibility:GPUShaderStage.FRAGMENT,sampler:{}});
 layout=device.createBindGroupLayout({entries});
 await loadPortrait();
 build();start=performance.now();say('Rheon Grains · warming up');requestAnimationFrame(tick);
}
for(const el of document.querySelectorAll('.control-group input[type=range]')){
 const update=()=>{settings[el.id]=+el.value;$(el.id+'Out').textContent=el.value;changed=true};
 el.oninput=update;update();
}
for(const el of document.querySelectorAll('select'))el.addEventListener('change',()=>{changed=true});
for(const id of ['population','spacing','size','distribution','seed'])$(id).onchange=rebuild;
$('screenFormat').onchange=()=>stage.dataset.format=$('screenFormat').value;
$('full').onclick=async()=>{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else stage.classList.toggle('expanded')};
$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'Resume':'Pause';changed=true;stamp=0;};
$('reset').onclick=()=>{clearGestures();sim?.reset();changed=true};
$('pulse').onclick=()=>{
 if(paused)$('pause').click();
 pulse(0,0,1.3);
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
