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
// A set of closed, bent volumes, independently clustered in material
// space. Adjacent skins can form and lose liquid bridges in projection.
function archipelago(){
 const positions=[],indices=[];
 const pools=[
  [-2.48,.25,.33,.48,-.49],[-2.04,-.46,.51,.206,.27],
  [-1.50,.24,.66,.29,1.06],[-.92,-.30,.56,.35,-.91],[-.59,.49,.34,.245,.15],
  [.03,.09,.56,.361,.87],[.51,-.53,.345,.22,.23],
  [1.03,.255,.58,.38,-.57],[1.56,-.44,.48,.24,.54],
  [2.24,.00,.69,.365,1.02],[2.733,-.54,.213,.196,.44],
  [-2.05,.67,.215,.194,.36],[-.10,-.706,.20,.19,.23],[1.712,.56,.205,.19,.22],
  // A second depth layer of fine suspended bead chains. The solver
  // treats them as clustered volumes just like the larger pools.
  [-2.29,-.14,.63,.139,.98],[-1.55,.67,.69,.145,-.04],
  [-.49,-.48,.53,.145,.6],[.43,.57,.52,.15,.94],
  [1.61,.10,.64,.14,1.06],[2.45,-.30,.60,.14,.71],
  [2.39,.70,.5,.14,-.36],[-2.63,-.58,.39,.15,-.81]
 ];
 for(const [b,[cx,cy,rx,ry,angle]] of pools.entries()){
   const chain=b>=14,nx=chain?14:28,ny=chain?8:16,o=positions.length/3;
   const id=(i,j)=>j===0?o:j===ny?o+1+nx*(ny-1):o+1+(j-1)*nx+i%nx;
   for(let j=0;j<=ny;j++)for(let i=0;i<(j===ny||!j?1:nx);i++){
     const a=tau*i/nx,h=Math.PI*j/ny,x=cos(a)*sin(h),y=cos(h),z=sin(a)*sin(h);
     const l=.79*rx*x, v=.77*ry*(y*(1+.24*sin(x*4+b))+.66*(x*x-.27)*sin(b*4.5+1));
     positions.push(cx+cos(angle)*l-sin(angle)*v,cy+sin(angle)*l+cos(angle)*v,
       (chain?.87:b%2===0?-.32:.32)+(chain?.176:Math.min(.25,ry))*z);
   }
   for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
     const a=id(i,j),b=id(i+1,j),c=id(i,j+1),d=id(i+1,j+1);
     if(a!==b)indices.push(a,b,c);if(c!==d)indices.push(b,d,c);
   }
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}

// Deposit a compact smooth thickness kernel and its analytic derivatives
// from each live grain. The second pass shades the resulting liquid surface.
// There is no CPU download or per-pixel search over the particle set.
const mercuryShader=`
struct View{extent:vec4f,light:vec4f,base:vec4f,accent:vec4f,back:vec4f,
  lightMotion:vec4f,waves:array<vec4f,8>}
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var<storage,read> grains:array<vec4f>;
@group(0) @binding(2) var density:texture_2d<f32>;
@group(0) @binding(3) var linearSampler:sampler;
// Match the footprint of a round drop in screen pixels at any aspect.
// Preserve the area of the kernel as the display stretches.
fn viewStretch()->vec2f{
 let a=sqrt(clamp(view.back.w,.13,3.));
 return vec2f(1./a,a);
}
struct Drop{@builtin(position) clip:vec4f,@location(0) uv:vec2f,@location(1) weight:f32}
@vertex fn scatter(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32)->Drop{
 let q=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));
 let p=grains[j];var o:Drop;o.uv=q[i];
 o.clip=vec4f((p.xy+o.uv*view.lightMotion.y*viewStretch())/view.extent.xy,0.,1.);
 o.weight=(.97+.43*p.z)*pow(view.extent.z/.108,3.);return o;
}
@fragment fn deposit(o:Drop)->@location(0) vec4f{
 let k=max(0.,1.-dot(o.uv,o.uv));
 let w=k*k*k*max(.07,o.weight);
 return vec4f(w*k,8.*o.uv*w,pow(k,46.));
}
@vertex fn bead(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32)->Drop{
 let q=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));
 let p=grains[j];var o:Drop;o.uv=q[i];
 let seed=fract(sin(f32(j)*7.715)*752.41);
 let size=(.047+.34*seed*seed*seed)*view.extent.z;
 o.clip=vec4f((p.xy+o.uv*size*viewStretch())/view.extent.xy,0.,1.);
 o.weight=seed;return o;
}
@fragment fn jewel(o:Drop)->@location(0) vec4f{
 let r2=dot(o.uv,o.uv);
 let opacity=1.-smoothstep(1.-fwidth(r2),1.,r2);
 let n=vec3f(o.uv,sqrt(max(0.,1.-r2)));
 let env=reflect(vec3f(0.,0.,-1.),n);
 let spec=pow(max(0.,dot(normalize(view.light.xyz),env)),9.);
 let s=env.y+(.48*o.weight-.26)*env.x-.29*env.z;
 let silver=mix(vec3f(.062,.083,.153),vec3f(.54,.62,.69),smoothstep(.03,.72,s));
 let hue=mix(view.accent.rgb,vec3f(1.,.1,.68),o.weight);
 let colour=silver+exp(-16.*(s+.46)*(s+.46))*hue*.58+spec+pow(1.-n.z,3.)*.43+
     .48*exp(-60.*(s-.62)*(s-.62));
 return vec4f(colour*view.light.w,opacity);
}
struct Screen{@builtin(position) clip:vec4f,@location(0) uv:vec2f}
@vertex fn cover(@builtin(vertex_index) i:u32)->Screen{
 var o:Screen;
 o.uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
 o.clip=vec4f(o.uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.);return o;
}
fn bell(x:f32,width:f32)->f32{
 let t=x/width;return exp(-t*t);
}
fn band(x:f32,edge:f32,width:f32)->f32{
 return 1.-smoothstep(edge-width,edge+width,abs(x));
}
@fragment fn finish(o:Screen)->@location(0) vec4f{
 let p=(o.uv-.5)*vec2f(2.,-2.)*view.extent.xy;
 let edgeDist=min(.98*view.extent.x-abs(p.x),.98*view.extent.y-abs(p.y));
 let bg=vec3f(.006,.006,.012);
 let m=textureSampleLevel(density,linearSampler,o.uv,0.);
 let total=m.x;
 let wall=smoothstep(0.,.135,edgeDist);
 let iso=total*wall-view.lightMotion.z;
 let px=max(.00001,fwidth(iso));
 if(edgeDist<=0.||total<.003){return vec4f(bg,1.);}
 var energy=0.;
 for(var k=0u;k<u32(view.lightMotion.x);k++){
   let w=view.waves[k];energy+=w.w*bell(distance(p,w.xy)-w.z,.23);
 }
 energy=min(energy,2.2);
 let grain=pow(min(1.,m.w),.65)*smoothstep(.0,.1,edgeDist);
 let points=(.11+.54*energy)*vec3f(.45,.7,.98)*grain;
 if(iso< -px){return vec4f(bg+points,1.);}
 let grad=m.yz;
 let edge=1.-smoothstep(.0,1.8,iso);
 let slope=grad*(.115/(1.+.19*total)+edge*.054);
 var n=normalize(vec3f(slope,sqrt(max(.001,iso/(iso+1.8)))));
 if(wall<1.){
   let d=.98*view.extent.xy-abs(p);
   let axis=select(vec2f(0.,sign(p.y)),vec2f(sign(p.x),0.),d.x<d.y);
   n=normalize(n+vec3f(axis*3.1*(1.-wall),0.));
 }
 let v=vec3f(0.,0.,1.);let r=reflect(-v,n);
 let l=normalize(view.light.xyz);
 let facing=max(0.,dot(n,l));
 let rim=pow(1.-n.z,2.);
 let u=r.x+.18*r.z+.09*p.x;
 let y=r.y+.38*r.x-.28*r.z+.19*sin(4.*r.x+1.4*p.x)+.16*p.y;
 let film=vec3f(.52)+.48*cos(vec3f(.14,2.31,4.54)+
    1.72*r.z+1.7*u-.93*p.x+1.2*p.y+.6*sin(2.*y)+energy*3.);
 let hue=.5+.5*cos(3.*r.z+u+1.6*p.x+energy*2.);
 var metal=mix(view.base.rgb,view.accent.rgb,hue);
 metal=mix(metal,view.back.xyz,.54*bell(y+.2,.41));
 let rainbow=view.lightMotion.w;
 metal=mix(metal,mix(vec3f(.017,.042,.21),vec3f(.69,.76,.84),smoothstep(-.2,.8,y))+film*film*.22,rainbow);
 let sky=.008+.014*facing+.018*max(0.,y)+.26*bell(y-.57,.32);
 let strip1=band(y-.68,.16,.047)*smoothstep(-.55,.27,r.z);
 let strip2=band(y+.76,.06,.028)*smoothstep(-.65,.05,r.z);
 let slash=bell(u-.89+.32*y,.063)*smoothstep(-.4,.33,y);
 let foot=bell(y+.54,.16);
 let soft=bell(y-.32,.32)*bell(u+.4,.75);
 let line=bell(y-.94,.031)+bell(y+.86,.038)+bell(y+.94,.027);
 let spec=pow(max(0.,dot(r,l)),48.);
 let highlight=strip1*1.38+strip2*.93+slash*1.2+soft*.45+spec*3.6+line*.23;
 let metallic=view.base.w;
 var c=metal*(sky+.68*foot+.009+.18*rim+energy*.38)*(1.+metallic);
 c+=metallic*(vec3f(.87,.93,1.)*highlight*(.19+.81*metal)+.045*rim);
 c+=.008*pow(max(0.,n.z),8.)+energy*vec3f(.38,.55,.76)*(.09+rim+grain*.25);
 c+=vec3f(1.,.97,.93)*(.72*spec+.45*strip1+.43*slash)*metallic;
 c*=view.light.w*min(1.,.6+total*.13);
 let mapped=pow(clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),vec3f(0.),vec3f(1.)),vec3f(.52));
 return vec4f(mix(bg+points,mapped,smoothstep(-.55*px,.55*px,iso)),1.);
}`;
let fluid;
function renderLiquid(encoder,screen){
 if(!fluid){
   const module=device.createShaderModule({code:mercuryShader});
   const add={operation:'add',srcFactor:'one',dstFactor:'one'};
   const pipe=(vertex,fragment,target)=>device.createRenderPipeline({
     layout:'auto',vertex:{module,entryPoint:vertex},primitive:{topology:'triangle-list'},
     fragment:{module,entryPoint:fragment,targets:[target]}});
   fluid={gather:pipe('scatter','deposit',{format:'rgba16float',blend:{color:add,alpha:add}}),
     beads:pipe('bead','jewel',{format,blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'zero',dstFactor:'one'}}}),
     shade:pipe('cover','finish',{format}),sampler:device.createSampler({minFilter:'linear',magFilter:'linear'})};
 }
 const f=fluid,scale=({low:.47,default:.62,high:.76,super:1})[$('renderQuality').value];
 const width=Math.ceil(canvas.width*scale),height=Math.ceil(canvas.height*scale);
 if(!f.image||f.image.width!==width||f.image.height!==height){
   f.image?.destroy();f.image=device.createTexture({size:[width,height],format:'rgba16float',
    usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT});
   f.view=f.image.createView();
   f.lighting=device.createBindGroup({layout:f.shade.getBindGroupLayout(0),entries:[
     {binding:0,resource:{buffer:uniform}},{binding:2,resource:f.view},{binding:3,resource:f.sampler}]});
 }
 if(f.source!==sim.particles){
   f.source=sim.particles;
   // Disconnected volumes are scattered in input order. Determine the
   // split once from rest depth, never from moving particles.
   f.split=0;
   while(f.split<sim.count&&sim.rest[4*f.split+2]<.64)f.split++;
   const group=pipe=>device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[
     {binding:0,resource:{buffer:uniform}},{binding:1,resource:{buffer:f.source}}]});
   f.input=group(f.gather);f.spray=group(f.beads);
 }
 function draw(view,pipe,group,n,instances){
   const pass=encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]});
   pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.draw(n,instances);
   if(pipe===f.shade){
     pass.setPipeline(f.beads);pass.setBindGroup(0,f.spray);pass.draw(6,sim.count-f.split,0,f.split);
   }
   pass.end();
 }
 draw(f.view,f.gather,f.input,6,f.split);
 draw(screen,f.shade,f.lighting,3,1);
}

function sculpture(type){
 if(type==='alloy')return archipelago();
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
 chrome:[[.05,.018,.22],[.1,.3,1.2],[.09,1.,1.5]],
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
let scaleX=2.72,scaleY=1,stamp=0,start=0,frames=0,pending=0,changed=true,scene='alloy',samples=1;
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
 $('counts').textContent=sim.count.toLocaleString()+' grains · '+sim.clusterCount+' clusters · '+sim.linkCount.toLocaleString()+' glue links · '+(count/3).toLocaleString()+' rest triangles';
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
 scaleY=scene==='alloy'?1.035/settings.zoom:scene==='medusa'?Math.max(1.10,3.04/a)/settings.zoom:Math.max(scene==='knot'?1.39:scene==='custom'?1.18:1.01,(scene==='knot'?2.03:scene==='custom'?1.18:2.77)/a)/settings.zoom;
 scaleX=scene==='alloy'?3.09/settings.zoom:scaleY*a;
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
   if(scene==='alloy'){
     // Keep a stretchy connection to the pickup and entrain nearby
     // grains in the moving stream, including across disconnected pools.
     const radius=settings.reach*clamp(p.r,.48,1.55);
     if(g)active.push({x:g.x,y:g.y,anchorX:g.ax,anchorY:g.ay,
       radius:radius*1.16,grip:gain*6.7,strength:0});
     const speed=Math.hypot(p.vx,p.vy)*fade;
     const sweep=Math.min(.11,.55*radius/(speed+.01));
     const pull=g?-1.45:$('response').value==='gather'?-.98:1.24;
     const samples=speed>1.8?3:1;
     for(let j=0;j<samples&&active.length<32;j++){
       const t=(j/samples)*sweep*fade,mass=gain/(samples*divisor);
       active.push({x:p.x-p.vx*t,y:p.y-p.vy*t,radius:radius*(g?1.24:1),
         strength:pull*mass,vx:p.vx*fade*mass/11,vy:p.vy*fade*mass/11});
     }
     continue;
   }
   if(g)active.push({x:g.x,y:g.y,anchorX:g.ax,anchorY:g.ay,
      radius:settings.reach*1.38,grip:gain*5.8,strength:0});
   else active.push({x:p.x,y:p.y,radius:settings.reach*clamp(p.r,.45,1.7),
     strength:(settings.push*( $('response').value==='gather'?-.92:1.35))/divisor,
     vx:p.vx*fade*gain/15/divisor,vy:p.vy*fade*gain/15/divisor});
 }
 // A pair of magnets combs grains into a narrow filament. Sample the
 // segment with overlapping wells, then split their strength across it.
 if(scene==='alloy'&&grips.size>=2&&settings.thread>0){
   const [a,b]=grips.values(),dx=b.x-a.x,dy=b.y-a.y;
   const span=Math.hypot(dx,dy),n=Math.min(32-active.length,12,Math.ceil(span/.26));
   const radius=Math.max(.24,settings.reach*.62);
   for(let i=0;i<n;i++){
     const t=(i+.5)/n;
     active.push({x:a.x+t*dx,y:a.y+t*dy,radius,
       strength:-settings.push*settings.thread*Math.min(1.4,span/n/radius*1.7)});
   }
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
       if(scene==='alloy')pulse(2.19*sin(clock*1.37),.49*cos(clock*1.92),.78);
       else pulse(scene==='medusa'?1.65:0,0,.78);
       nextBeat=clock+60/settings.beat;
     }
   }
   const {active,lights}=contacts(now);
   const liquid=scene==='alloy'&&$('mode').value==='0';
   sim.step(encoder,paused?0:dt,{...settings,pointers:active,updateSurface:!liquid,
     bounds:{x:scaleX*.96,y:scaleY*.96,padding:sim.spacing*1.12,rebound:settings.bounce}});

   const view=+$('mode').value,tonesNow=tones[$('palette').value],dots=view===3;
   device.queue.writeBuffer(uniform,0,new Float32Array([scaleX,scaleY,sim.spacing,view,...lamps[$('lighting').value],
     ...tonesNow[0],settings.gloss,...tonesNow[1],1,...tonesNow[2],canvas.width*scaleY/(canvas.height*scaleX),lights.length/4,settings.fusion,settings.tension,$('palette').value==='chrome'?1:0,...lights]));
   const screen=context.getCurrentTexture().createView();
   if(liquid)renderLiquid(encoder,screen);
   else{
     const pass=encoder.beginRenderPass({colorAttachments:[{view:msaa?msaa.createView():screen,...(msaa?{resolveTarget:screen}:{}),clearValue:[.003,.008,.036,1],loadOp:'clear',storeOp:'store'}],
     depthStencilAttachment:{view:depth.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'discard'}});
     pass.setPipeline(pipeline(dots));pass.setBindGroup(0,bind);
     if(dots)pass.draw(6,sim.count);
     else{pass.setVertexBuffer(0,colors);pass.setVertexBuffer(1,details);pass.setIndexBuffer(triangles,'uint32');pass.drawIndexed(count);}
     pass.end();
   }
   device.queue.submit([encoder.finish()]);pending++;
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
