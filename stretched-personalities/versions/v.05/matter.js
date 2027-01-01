'use strict';
const $=id=>document.getElementById(id),stage=$('stage'),canvas=$('view');
const tau=Math.PI*2,{sin,cos}=Math;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
// Infinite, 3D Head Scan by Lee Perry-Smith, CC BY 3.0. The cropped
// watertight surface and texture coordinates live in portrait.bin.
let scan,albedo,normalMap,specularMap,prepared,signature;
// Filter the three maps once at load. Minification would otherwise turn
// the fine pores and highlights into shimmering pixels on distant faces.
function mipBuilder(){
 const module=device.createShaderModule({code:`
 @group(0) @binding(0) var sourceMap:texture_2d<f32>;
 @group(0) @binding(1) var linearFilter:sampler;
 @vertex fn triangle(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  return vec4f(select(-1.,3.,i==1u),select(-1.,3.,i==2u),0.,1.);
 }
 @fragment fn halve(@builtin(position) p:vec4f)->@location(0) vec4f{
  return textureSample(sourceMap,linearFilter,2.*p.xy/vec2f(textureDimensions(sourceMap)));
 }`});
 const pipeline=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'triangle'},
   fragment:{module,entryPoint:'halve',targets:[{format:'rgba8unorm'}]}});
 const sampler=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',maxAnisotropy:2});
 return tex=>{
   const encoder=device.createCommandEncoder();
   const level=baseMipLevel=>tex.createView({baseMipLevel,mipLevelCount:1});
   for(let i=1;i<tex.mipLevelCount;i++){
     const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
       {binding:0,resource:level(i-1)},{binding:1,resource:sampler}]});
     const pass=encoder.beginRenderPass({colorAttachments:[{view:level(i),loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'}]});
     pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();
   }
   device.queue.submit([encoder.finish()]);
 };
}
async function loadPortrait(){
 const buildMips=mipBuilder();
 const root=new URL('./versions/v.05/',document.baseURI);
 const read=async name=>{
   const r=await fetch(new URL(name,root));
   if(!r.ok)throw Error('Could not load '+name);
   return r;
 };
 async function map(name){
   const img=await createImageBitmap(await (await read(name)).blob(),{colorSpaceConversion:'none'});
   const tex=device.createTexture({size:[img.width,img.height],mipLevelCount:1+Math.floor(Math.log2(Math.max(img.width,img.height))),format:'rgba8unorm',
     usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_DST});
   device.queue.copyExternalImageToTexture({source:img},{texture:tex},[img.width,img.height]);
   img.close();buildMips(tex);return tex.createView();
 }
 const [file,colour,normal,spec]=await Promise.all([read('portrait.bin'),map('Map-COL.jpg'),map('Infinite-Level_02_Tangent_SmoothUV.jpg'),map('Map-SPEC.jpg')]);
 albedo=colour;normalMap=normal;specularMap=spec;
 const bytes=await file.arrayBuffer(),[n,m,shell,triangles]=new Uint32Array(bytes,0,4);
 const data=new Float32Array(bytes,16,n*7);
 const positions=new Float32Array(n*3),coords=new Float32Array(n*4);
 for(let i=0;i<n;i++){
   positions.set(data.subarray(i*7,i*7+3),3*i);
   coords.set(data.subarray(7*i+3,7*i+7),4*i);
 }
 scan={positions,coords,shell,triangles,indices:new Uint32Array(bytes,16+28*n,m)};
}
// Sample and bind a single canonical volume. Replicate the complete
// constraint graph with fresh indices, lengths and rest-space features.
// There are no links between heads and no shared dynamic particles.
function portraits(opts){
 const key=JSON.stringify(opts);
 if(key!==signature){prepared=RheonGrains.prepare(scan,opts);signature=key}
 const t=prepared,N=settings.population;
 const out={population:N,spacing:t.spacing,count:N*t.count,vertexCount:N*t.vertexCount,
   clusterCount:N*t.clusterCount,local:new Float32Array(N*t.rest.length),poses:new Float32Array(32*36),
   rig:new Float32Array(N*t.vertexCount*8),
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
   // Distribute independent features across the cast. Coprime sequences
   // keep an identity stable when population or grain density changes.
   const trait=k=>2*((((j+1)*k+opts.seed*7)%37)/36)-1;
   const jaw=trait(11),wide=trait(17),length=trait(5),brow=trait(23);
   const lips=trait(19),nose=trait(7),temples=trait(29),chin=trait(13);
   const eyes=trait(31),cheeks=trait(3),arch=trait(26),bridge=trait(16);
   const tone=trait(15),hair=trait(9),iris=trait(20),age=trait(25);
   out.poses.set([tone,hair,iris,age],32*28+j*4);
   // Keep the original spacing sequence.
   for(let k=0;k<4;k++)random();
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
   const yaw=.51*Math.sin(phase),pitch=.19*Math.cos(phase);
   const roll=.53*Math.cos(phase*2)+(j%7===3?Math.PI:j%5===1?1.04:0);
   out.poses.set([.14*trait(9),0,0,0],32*20+j*4);
   out.poses.set([0,0,.84,0],32*24+j*4);
   const c=Math.cos,s=Math.sin;
   out.poses.set([x,y,z,radius,x,y,z,0,(random()-.5)*.42,(random()-.5)*.42,0,0,yaw,pitch,roll,phase],16*j);
   function point(src,dst,i,k){
     const u=src[i],v=src[i+1],d=src[i+2];
     const ax=Math.abs(u);
     const front=clamp((d-.10)*5,0,1);
     const gauss=t=>Math.exp(-t*t);
     const lower=gauss((v+.29)/.176),upper=gauss((v-.21)/.21);
     const eye=front*gauss((v-.01)/.104)*gauss((ax-.128)/.112);
     const cheek=front*gauss((v+.128)/.117)*gauss((ax-.189)/.114);
     const snout=front*gauss(u/.086)*gauss((v+.115)/.098);
     const mouth=front*gauss((v+.251)/.066)*gauss(u/.147);
     const X=scale*(u*(1+.111*wide+.17*jaw*lower+.087*temples*upper+
        .23*lips*mouth+.31*nose*snout+.097*cheek*cheeks)+.014*eyes*eye*Math.sign(u));
     const Y=scale*(v*(1+.097*length)+.014*brow*eye+.018*arch*eye*(ax-.12)*9+
        .018*bridge*snout+.016*chin*lower-.014*lips*mouth);
     const Z=scale*(d+.042*snout*bridge+.022*mouth*lips+.022*cheeks*cheek-
        .017*brow*eye+.018*jaw*lower*front+.027*temples*upper);
     if(dst===out.surfaceRest)out.rig.set([X,Y,Z,j,u,v,d,scan.coords[i+3]],2*k);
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
     // Rotate only the residual between each skin vertex and the
     // weighted rest grains. This also carries lids through full rolls.
     for(let q=i*32;q<i*32+32;q+=2){
       const r=4*(ng+t.binding[q]),w=t.binding[q+1];
       for(let a=0;a<3;a++)out.rig[k*8+a]-=w*out.local[r+a];
     }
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
@group(0) @binding(6) var<storage,read> castData:array<vec4f>;
@group(0) @binding(7) var<storage,read> rig:array<vec4f>;
@group(0) @binding(8) var specularMap:texture_2d<f32>;
struct V{@location(7) under:f32,@location(4) q:vec3f,@location(5) look:vec4f,@location(6) traits:vec4f,@builtin(position) clip:vec4f,@location(0) n:vec3f,@location(1) world:vec3f,
 @location(2) info:vec2f,@location(3) data:vec4f}
fn project(p:vec3f)->vec4f{
 return vec4f(clamp(p.xy/view.extent.xy,vec2f(-.976),vec2f(.976)),.5-clamp(p.z*.16,-.48,.48),1.);
}
@vertex fn vert(@builtin(vertex_index) i:u32,@location(0) data:vec4f)->V{
 let s=skin[i];var o:V;o.clip=project(s.p.xyz);o.world=s.p.xyz;o.n=s.n.xyz;
 let j=u32(data.w);
 o.q=rig[2u*i+1u].xyz;o.look=castData[192u+j];o.traits=castData[224u+j];
 // The packed high bits of the AO channel blend the underside
 // into the scanned skin without stretching UVs across a seam.
 let seam=floor(max(0.,data.z)*.5);
 o.under=seam/32.;o.data=data;o.data.z-=2.*seam;o.info=vec2f(s.p.w,s.n.w);return o;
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
fn salt(p:vec2f)->f32{
 let a=fract(p.xyx*vec3f(.1031,.103,.0973));
 let b=a+dot(a,a.yzx+33.33);
 return fract((b.x+b.y)*b.z);
}
// Two dielectric lobes for the lipid layer and the broader stratum corneum.
// GGX normal distribution, height-correlated Smith visibility, Schlick Fresnel.
fn brdf(n:vec3f,l:vec3f,rough:f32,f0:f32)->f32{
 let nl=max(.001,dot(n,l));let nv=max(.035,n.z);
 let h=normalize(l+vec3f(0.,0.,1.));
 let nh=clamp(dot(n,h),0.,1.);
 let a2=rough*rough*rough*rough;
 let d=nh*nh*(a2-1.)+1.;
 let vis=.5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
 let fres=f0+(1.-f0)*pow(1.-h.z,5.);
 return nl*vis*fres*a2/(3.141593*d*d);
}
struct Layers { @location(0) scatter:vec4f, @location(1) surface:vec4f }
@fragment fn frag(o:V)->Layers{
 let uv=vec2f(o.data.x,1.-o.data.y);
 let normal=normalize(o.n+vec3f(0.,0.,1e-7));
 // Build a tangent frame from the deformed surface so pore detail
 // follows stretching and does not drift across the eyelids or lips.
 let dx=dpdx(o.world);let dy=dpdy(o.world);
 let du=dpdx(uv);let dv=dpdy(uv);
 let side=cross(dy,normal);let up=cross(normal,dx);
 let t=side*du.x+up*dv.x;let b=side*du.y+up*dv.y;
 let f=sign(dot(dx,up))*inverseSqrt(max(1e-18,max(dot(t,t),dot(b,b))));
 let micro=(textureSample(bumps,filterMap,uv).xyz*2.-1.)*(1.-o.under);
 let glossMap=mix(textureSample(specularMap,filterMap,uv).r,.18,o.under);
 let n=normalize(normal+.62*f*(t*micro.x+b*micro.y));
 // A second projection through the lower jaw uses a patch of
 // cheek from the same scan, with pore detail in material space.
 let jawUV=vec2f(.601,.454)+vec2f(o.q.x*.097,o.q.z*.064);
 let jawTex=textureSample(skinMap,filterMap,jawUV).rgb;
 let base=mix(textureSample(skinMap,filterMap,uv).rgb,jawTex*.67+vec3f(.207,.179,.168),o.under);
 let id=o.data.w;
 let q=o.q;let u=abs(q.x);let traits=o.traits;
 let value=smoothstep(-1.,1.,traits.x);
 let pigment=mix(vec3f(.158,.097,.075),vec3f(.92,.895,.865),value);
 let cheek=exp(-123.*(q.y+.124)*(q.y+.124)-106.*(u-.18)*(u-.18));
 let mouth=exp(-1380.*(q.y+.245)*(q.y+.245)-98.*q.x*q.x);
 let brow=exp(-1210.*(q.y-.079)*(q.y-.079)-125.*(u-.13)*(u-.13));
 let seed=salt(floor(q.xy*296.)+vec2f(id*33.,id));
 let footprint=max(length(dpdx(q)),length(dpdy(q)));
 let grain=mix(salt(floor((q.xy+q.z*vec2f(.45,.84))*608.)-id),.49,smoothstep(.0012,.007,footprint));
 let front=smoothstep(.18,.33,q.z);
 let beard=smoothstep(.22,.26,-q.y+.37*u+.11*traits.z*cheek)*
   smoothstep(.065,.145,u+.81*abs(q.y+.248))*(1.-smoothstep(.25,.34,u));
 let moustache=exp(-2120.*(q.y+.209-.18*u)*(q.y+.209-.18*u)-100.*q.x*q.x);
 let hairline=.26+.076*traits.x-.8*q.x*q.x+.014*cos(q.x*18.);
 let buzz=smoothstep(hairline-.049,hairline+.037,q.y-.28*q.z+.022*(grain-.5))*smoothstep(-.43,-.18,q.y);
 let follicles=clamp((beard+.77*moustache)*smoothstep(.04,.54,traits.y)*max(front,o.under*smoothstep(-.12,.17,q.z))+
   buzz*smoothstep(.2,.54,traits.w),0.,1.);
 let thickness=clamp(follicles*(.59+grain*.45),0.,1.);
 var albedo=pow(base,vec3f(2.18))*pigment;
 albedo*=mix(vec3f(1.),vec3f(1.04,.76,.72),max(mouth,cheek*.65)*front);
 albedo*=1.-smoothstep(.91,.99,seed)*cheek*.30*front*smoothstep(-.6,.4,traits.z);
 albedo*=1.-.43*brow*front*traits.y;
 albedo=mix(albedo,mix(vec3f(.014,.009,.011),vec3f(.114,.064,.033),smoothstep(.52,.92,traits.z))*
   (.44+grain),thickness*.77);
 let wrinkle=cos(q.y*263.+7.*q.x*q.x+2.*micro.x)*exp(-190.*(q.y-.186)*(q.y-.186));
 albedo*=1.+wrinkle*front*.076*max(0.,traits.w);
 let mode=view.extent.w;
 let style=view.material.y;
 if(style==1.){albedo=mix(vec3f(.27,.135,.082),vec3f(.82,.76,.67),base.r);}
 if(style==2.){albedo=vec3f(.037,.021,.034)*(.36+base.r);}
 if(style==3.){albedo=vec3f(.87,.023,.013)*base.r;}
 if(mode==1.){albedo=film(o.info.x);}
 if(mode==2.){albedo=mix(vec3f(.03,.08,.14),select(vec3f(.01,.6,1.),vec3f(1.,.12,.014),o.info.y>0.),smoothstep(.005,.17,abs(o.info.y)));}
 let l=normalize(view.light.xyz);
 let ndl=dot(n,l);
 // Ambient occlusion deepens behind the lip line when the jaw drops.
 let throat=(1.-smoothstep(.064,.116,u))*(1.-smoothstep(.022,.056,abs(q.y+.248)))
   *(1.-smoothstep(.383,.422,q.z+.27*u))*smoothstep(.15,.28,q.z);
 let cavity=clamp(o.data.z,.07,1.)*(1.-.96*throat);
 let rim=pow(1.-clamp(n.z,0.,1.),3.);
 let key=vec3f(1.,.925,.85);
 let fill=normalize(vec3f(.88,.23,-.30));
 let bounce=normalize(vec3f(-.84,-.19,-.68));
 let skinTone=style==0.&&mode==0.;
 let oil=front*min(1.,exp(-136.*u*u-62.*(q.y+.083)*(q.y+.083))+
   .58*exp(-59.*(q.y-.188)*(q.y-.188))+mouth);
 let rough=select(select(.42,.275,style==2.),clamp(.535-.092*oil-.132*clamp(glossMap-.17,-.15,.45)+.16*thickness+
   .049*micro.x+.03*traits.w,.33,.73),skinTone);
 let spec=brdf(n,l,rough,.028)*.72+brdf(n,l,.65,.036)*.28;
 let glare=vec3f(.67,.81,1.)*brdf(n,fill,.54,.029)+vec3f(1.,.67,.44)*brdf(n,bounce,.60,.026);
 var surface=(key*spec*3.15+1.52*glare+.035*rim)*view.material.x*cavity*view.light.w;
 let ear=smoothstep(.26,.338,u)*(1.-smoothstep(.065,.21,abs(q.y+.08)));
 let thin=ear*.83+mouth*.23+.27*oil;
 let warmth=select(0.,view.material.z,skinTone);
 let trans=vec3f(1.,.18,.098)*thin*(.16*max(0.,-ndl)+.061)*warmth;
 let hemi=mix(vec3f(.089,.091,.101),vec3f(.285,.345,.43),n.y*.5+.5);
 let diffuseLight=key*1.27*max(0.,ndl)+hemi+vec3f(.48,.62,.91)*max(0.,dot(n,fill))+
   vec3f(.60,.47,.39)*max(0.,dot(n,bounce));
 var diffuse=(albedo*diffuseLight+trans)*cavity*view.light.w;
 var tag=select(-1.,id+1.,skinTone);
 if(o.data.z<0.&&mode==0.){
   // Wet cornea over the iris, a dark limbus and a recessed pupil.
   let st=o.data.xy;let delta=.91*(st-o.look.xy+vec2f(.062*sign(q.x),0.));
   let r=length(delta);
   let angle=atan2(delta.y,delta.x);
   let fibers=.64+.13*sin(47.*angle+sin(22.*r))+.11*cos(87.*angle-5.*r)+.15*grain;
   let iris=mix(mix(vec3f(.049,.02,.012),vec3f(.15,.073,.038),smoothstep(-1.,.0,traits.z)),
     vec3f(.087,.153,.166),smoothstep(.09,.55,traits.z));
   let ring=mix(iris*fibers*1.42,vec3f(.019,.015,.01),smoothstep(.71,.97,r))*smoothstep(.39,.52,r);
   let white=mix(vec3f(.32,.29,.263),vec3f(.29,.173,.151),smoothstep(1.21,2.11,abs(st.x)));
   let shadow=(.36+.59*smoothstep(-.06,.85,.50*o.look.z-st.y*.81))*
     (.32+.68*max(0.,1.-st.x*st.x*.216))*(.61+.39*max(0.,ndl));
   let catchlight=delta-vec2f(-.31,.252);
   let tear=exp(-190.*pow(abs(st.y+.45-.058*st.x*st.x),2.));
   surface=(mix(ring+.004,white,smoothstep(.91,1.075,r))*shadow+
     vec3f(.96,.95,1.)*(.045*tear+1.21*exp(-54.*dot(catchlight,catchlight))+.14*brdf(n,l,.235,.025)))*view.light.w;
   diffuse=vec3f(0.);tag=-1.;
 }
 return Layers(vec4f(diffuse,tag),vec4f(surface,o.world.z+4.));
}
`;
const diffusion=`
// Screen-space skin diffusion. Transport diffuse energy in linear HDR.
// Reject other portraits, eyes and occluding folds even during a drag.
struct View{extent:vec4f,light:vec4f,material:vec4f}
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var colour:texture_2d<f32>;
@group(0) @binding(2) var detail:texture_2d<f32>;
@vertex fn full(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(select(-1.,3.,i==1u),select(-1.,3.,i==2u),0.,1.);
}
@fragment fn resolve(@builtin(position) position:vec4f)->@location(0) vec4f{
 let p=vec2i(position.xy);let src=textureLoad(colour,p,0);let clearcoat=textureLoad(detail,p,0);
 if(clearcoat.a==0.){return vec4f(.005,.004,.012,1.);}
 let px=f32(textureDimensions(colour).y)/(.00001+2.*view.extent.y);
 var sum=src.rgb;var norm=vec3f(1.);
 var shadow=0.;
 if(src.a>0.&&view.material.z>0.){
   let radius=px*.024;
   let taps=u32(view.material.w);
   var dir=vec2f(.7071,-.7071);
   for(var i=0u;i<taps;i++){
     let t=(f32(i)+.5)/f32(taps);
     let offset=vec2i(round(radius*t*dir));
     dir=vec2f(-.73737*dir.x-.67549*dir.y,.67549*dir.x-.73737*dir.y);
     let q=p+offset;
     let sample=textureLoad(colour,q,0);
     let dz=textureLoad(detail,q,0).w-clearcoat.w;
     let profile=exp(-vec3f(2.5,8.,15.)*t*t);
     let weight=profile*exp(-1560.*dz*dz)*select(0.,1.,sample.a==src.a);
     sum+=weight*sample.rgb;norm+=weight;
   }
   // A short ray towards the key catches the nose, the upper lid and
   // pressure folds. Fade discontinuities where the silhouette ends.
   let ray=normalize(view.light.xyz);
   for(var i=1;i<=6;i++){
     let dist=.005*f32(i*i);
     let q=p+vec2i(round(dist*px*vec2f(ray.x,-ray.y)));
     let z=textureLoad(detail,q,0).w-clearcoat.w-dist*ray.z;
     shadow=max(shadow,select(.26,1.,textureLoad(colour,q,0).a==src.a)*smoothstep(.005+.08*dist,.025+.22*dist,z)*(1.-smoothstep(.087,.26,z)));
   }
 }
 let skin=mix(src.rgb,sum/norm,min(.90,view.material.z));
 let c=skin*(1.-shadow*vec3f(.36,.45,.47))+clearcoat.rgb*(1.-.56*shadow);
 let tone=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
 return vec4f(pow(clamp(tone,vec3f(0.),vec3f(1.)),vec3f(.465)),1.);
}
`;
// Keep the skin irradiance separate from the wet surface up to tonemapping.
let layers=[],resolveGroup,resolvePipeline;
function allocateLayers(width,height){
 for(const layer of layers){layer.tex.destroy();layer.multi?.destroy()}
 const make=(sampleCount,usage)=>device.createTexture({size:[width,height],format:'rgba16float',sampleCount,usage});
 const rt=GPUTextureUsage.RENDER_ATTACHMENT;
 layers=Array.from({length:2},()=>{
   const tex=make(1,rt|GPUTextureUsage.TEXTURE_BINDING);
   const multi=samples===4?make(4,rt):null;
   const view=tex.createView();
   const attachment={view:multi?multi.createView():view,clearValue:[0,0,0,0],loadOp:'clear',storeOp:multi?'discard':'store'};
   if(multi)attachment.resolveTarget=view;
   return {tex,multi,view,attachment};
 });
 if(!resolvePipeline){
   const module=device.createShaderModule({code:diffusion});
   resolvePipeline=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'full'},
     fragment:{module,entryPoint:'resolve',targets:[{format}]}});
 }
 resolveGroup=device.createBindGroup({layout:resolvePipeline.getBindGroupLayout(0),entries:[
   {binding:0,resource:{buffer:uniform}},{binding:1,resource:layers[0].view},{binding:2,resource:layers[1].view}
 ]});
}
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
 entries.push({binding:3,resource:albedo},{binding:4,resource:normalMap},{binding:8,resource:specularMap},
   {binding:6,resource:{buffer:next.poses}},{binding:7,resource:{buffer:next.rig}},
   {binding:5,resource:device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',maxAnisotropy:2})});
 const group=device.createBindGroup({layout,entries});
 sim?.destroy();triangles?.destroy();details?.destroy();
 details=fill(crowd.coords,GPUBufferUsage.VERTEX);
 triangles=fill(crowd.indices,GPUBufferUsage.INDEX);
 clearGestures();count=crowd.indices.length;sim=next;bind=group;
 $('counts').textContent=crowd.population+(crowd.population===1?' face · ':' faces · ')+sim.count.toLocaleString()+' grains · '+sim.clusterCount+' clusters · '+sim.linkCount.toLocaleString()+' glue links · '+(count/3).toLocaleString()+' triangles';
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
     primitive:{topology:'triangle-list',cullMode:'none'},fragment:{module,entryPoint:dots?'bead':'frag',targets:dots?[{format}]:[{format:'rgba16float'},{format:'rgba16float'}]},
     depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'},multisample:{count:samples}}));
 }
 return pipelines.get(key);
}
function viewport(){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return false;
 const quality=$('renderQuality').value;
 const factor=Math.min(device.limits.maxTextureDimension2D/Math.max(w,h),Math.sqrt(5100000/w/h),
   ({low:1,default:Math.min(2,Math.max(1.25,devicePixelRatio)),high:2,super:2.7})[quality]);
 const width=Math.round(w*factor),height=Math.round(h*factor),ms=quality==='high'&&width*height<2450000?4:1;
 if(!depth||canvas.width!==width||canvas.height!==height||ms!==samples){
   samples=ms;canvas.width=width;canvas.height=height;depth?.destroy();msaa?.destroy();
   const texture=format=>device.createTexture({size:[width,height],sampleCount:samples,format,usage:GPUTextureUsage.RENDER_ATTACHMENT});
   allocateLayers(width,height);depth=texture('depth24plus');msaa=samples===4?texture(format):null;changed=true;
 }
 frameSize();
 return true;
}
let token=0;
const waves=[],grips=new Map();
let clock=0,nextBeat=.45;
function pulse(x,y,energy=1,spin=0){
 waves.unshift({x,y,born:clock,energy,spin});
 if(waves.length>6)waves.length=6;
 changed=true;
}
function release(key){
 const g=grips.get(key);
 if(g){
   const travel=Math.hypot(g.x-g.ax,g.y-g.ay);
   const tap=travel<.095&&performance.now()-g.born<290;
   pulse(g.x,g.y,1+Math.min(.75,travel),tap?(g.token%2?41:-41):0);
 }
 grips.delete(key);
}
function grab(key,p){
 let g=grips.get(key);
 if(!g){g={ax:p.x,ay:p.y,token:++token,born:performance.now()};grips.set(key,g);}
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
   active.push({x:w.x,y:w.y,front,radius:.435,vz:w.spin*Math.max(0,1-age/.18),strength:amp*settings.pulseForce});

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
     vx:p.vx*fade*gain/11/divisor,vy:p.vy*fade*gain/11/divisor});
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
     settings.gloss,+$('palette').value,settings.scatter,({low:4,default:10,high:16,super:24})[$('renderQuality').value]]));
   const screen=context.getCurrentTexture().createView();
   const pass=encoder.beginRenderPass({colorAttachments:dots?[{view:msaa?msaa.createView():screen,...(msaa?{resolveTarget:screen}:{}),clearValue:[.005,.004,.012,1],loadOp:'clear',storeOp:'store'}]:layers.map(l=>l.attachment),
     depthStencilAttachment:{view:depth.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'discard'}});
   pass.setPipeline(pipeline(dots));pass.setBindGroup(0,bind);
   if(dots)pass.draw(6,sim.count);
   else{pass.setVertexBuffer(0,details);pass.setIndexBuffer(triangles,'uint32');pass.drawIndexed(count);}
   pass.end();
   if(!dots){
     const lighting=encoder.beginRenderPass({colorAttachments:[{view:screen,loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'}]});
     lighting.setPipeline(resolvePipeline);lighting.setBindGroup(0,resolveGroup);lighting.draw(3);lighting.end();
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
 if(!navigator.gpu)throw Error('Stretched Personalities requires WebGPU. Use a compatible browser with graphics acceleration enabled.');
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
 if(!adapter)throw Error('No WebGPU device available.');
 device=await adapter.requestDevice();device.lost.then(e=>fault(Error('Graphics device lost. '+e.message)));
 device.addEventListener('uncapturederror',e=>fault(e.error));
 context=canvas.getContext('webgpu');format=navigator.gpu.getPreferredCanvasFormat();
 context.configure({device,format,alphaMode:'opaque'});
 uniform=device.createBuffer({size:48,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const entries=[0,1,2].map(binding=>({binding,visibility:binding?GPUShaderStage.VERTEX:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:binding?'read-only-storage':'uniform'}}));
 for(const binding of [3,4,8])entries.push({binding,visibility:GPUShaderStage.FRAGMENT,texture:{}});
 entries.push({binding:5,visibility:GPUShaderStage.FRAGMENT,sampler:{}});
 for(const binding of [6,7])entries.push({binding,visibility:GPUShaderStage.VERTEX,buffer:{type:'read-only-storage'}});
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
