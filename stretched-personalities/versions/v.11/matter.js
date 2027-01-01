'use strict';
const $=id=>document.getElementById(id),stage=$('stage'),canvas=$('view');
const tau=Math.PI*2,{sin,cos}=Math;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
// Infinite, 3D Head Scan by Lee Perry-Smith, CC BY 3.0. The cropped
// watertight surface and texture coordinates live in portrait.bin.
let groom,eyesMap,scan,albedo,normalMap,specularMap,prepared,signature;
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
 return (tex,baseArrayLayer=0)=>{
   const encoder=device.createCommandEncoder();
   const level=baseMipLevel=>tex.createView({baseMipLevel,mipLevelCount:1,baseArrayLayer,arrayLayerCount:1,dimension:'2d'});
   for(let i=1;i<tex.mipLevelCount;i++){
     const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
       {binding:0,resource:level(i-1)},{binding:1,resource:sampler}]});
     const pass=encoder.beginRenderPass({colorAttachments:[{view:level(i),loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'}]});
     pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();
   }
   device.queue.submit([encoder.finish()]);
 };
}
// Bake tapered hairs once in scan space. Mips integrate subpixel strands as
// the faces turn or recede. Red holds the brows, green holds the stubble.
function facialHair(buildMips){
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=1024;
 const ctx=canvas.getContext('2d',{alpha:false});
 let seed=3187;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const spread=()=>rand()+rand()+rand()-1.5;
 ctx.setTransform(1024/.72,0,0,-1024/.72,512,1024*.22/.72);
 function strand(x,y,dx,dy,bend,w){
   ctx.globalAlpha=.31+.63*rand();
   ctx.beginPath();ctx.moveTo(x-w,y);
   ctx.quadraticCurveTo(x+dx*.41-w,y+.56*dy+bend,x+dx,y+dy);
   ctx.quadraticCurveTo(x+dx*.41+w,y+.56*dy+bend,x+w,y+.0007);
   ctx.closePath();ctx.fill();
 }
 ctx.fillStyle='#f00';
 for(const side of [-1,1])for(let j=0;j<570;j++){
   const r=rand(),x=.048+.166*r;
   const y=.071+.015*Math.sin(3.85*r)-.015*r*r+spread()*(.021-.011*r);
   strand(x*side,y,side*(.005+.012*r+.006*rand()),.012-.023*r+.007*spread(),.002,.00065+rand()*.00075);
 }
 ctx.fillStyle='#0f0';
 for(let j=0;j<21400;j++){
   const x=.595*(rand()-.5),y=-.107-.378*rand();
   if(y>-.275+.39*Math.abs(x)&&Math.abs(y+.207-.14*Math.abs(x))>.024)continue;
   strand(x,y,.001*spread()-.005*x,-.0015-.006*rand(),0,.00046+.00061*rand());
 }
 const tex=device.createTexture({size:[1024,1024],format:'rgba8unorm',mipLevelCount:11,
   usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
 device.queue.copyExternalImageToTexture({source:canvas},{texture:tex},[1024,1024]);
 buildMips(tex);return tex.createView();
}
// A layer is a single face. Independent mip chains keep adjacent portraits
// from bleeding together when the viewer is far from the screen.
let identities,fittings,pigment,colourBuffer;
const complexion=[[0.796, 0.6, 0.569], [0.604, 0.439, 0.384], [0.773, 0.588, 0.537], [0.812, 0.671, 0.639], [0.804, 0.624, 0.549], [0.8, 0.639, 0.58], [0.824, 0.624, 0.535], [0.52, 0.382, 0.349], [0.82, 0.647, 0.592], [0.835, 0.635, 0.612], [0.824, 0.62, 0.557], [0.792, 0.604, 0.525], [0.659, 0.49, 0.416], [0.796, 0.659, 0.6], [0.804, 0.678, 0.631], [0.765, 0.557, 0.541], [0.808, 0.608, 0.518], [0.753, 0.596, 0.522], [0.784, 0.596, 0.545], [0.647, 0.498, 0.463], [0.788, 0.604, 0.533], [0.847, 0.678, 0.647], [0.792, 0.616, 0.545], [0.812, 0.635, 0.565], [0.49, 0.384, 0.369], [0.863, 0.718, 0.706], [0.8, 0.635, 0.576], [0.831, 0.694, 0.686], [0.753, 0.588, 0.533], [0.718, 0.529, 0.451], [0.839, 0.702, 0.675], [0.608, 0.478, 0.459]];
const years=[72,28,45,32,47,78,52,76,27,25,68,41,25,73,30,60,34,25,77,34,56,40,46,82,38,27,49,28,70,60,34,27];
const eyeColour=[.9,-.83,-.87,.72,-.43,-.69,-.69,-.5,-.41,.9,-.32,-.95,-.91,.8,-.76,.88,-.1,-.89,-.3,-.71,-.7,-.37,-.42,-.88,-.94,.92,-.26,.92,-.55,-.21,.52,-.79];
async function loadIdentities(read,mips){
 const library=device.createTexture({size:[512,512,32],format:'rgba8unorm',mipLevelCount:9,
   usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
 const job=Promise.all(['fittings.bin','pigment.bin'].map(name=>read(name).then(r=>r.arrayBuffer())));
 await Promise.all(['first','second','third','fourth','fifth'].map(async(name,k)=>{
    const source=await createImageBitmap(await (await read(name+'.webp')).blob(),{colorSpaceConversion:'none'});
    const cols=k===3?4:3;
    const width=source.width/cols,height=source.height/2;
    const tile=document.createElement('canvas');tile.width=tile.height=512;
    const ctx=tile.getContext('2d',{alpha:false});
    for(let i=0;i<cols*2;i++){
      const layer=[0,6,12,18,26][k]+i;
      ctx.drawImage(source,width*(i%cols),height*Math.floor(i/cols),width,height,0,0,512,512);
      device.queue.copyExternalImageToTexture({source:tile},{texture:library,origin:[0,0,layer]},[512,512]);
      mips(library,layer);
    }
    source.close();
 }));
 identities=library.createView({dimension:'2d-array'});
 const [field,dye]=await job;
 fittings=new Uint16Array(field);
 pigment=new Uint8Array(dye);
 if(fittings.length!==32*65*65*5)throw Error('Incomplete portrait data');
}
// Each 65x65 lattice encodes two UV coordinates and the three components
// of a smooth, landmark-fitted change in the rest shape. Use the same field
// for the surface, the eye inserts, the jaw and the internal grains.
function fitPerson(person,x,y,dst){
 const gx=clamp((x+.5)*64,0,63.999),gy=clamp((y+.5)*64,0,63.999);
 const u=Math.floor(gx),v=Math.floor(gy),tx=gx-u,ty=gy-v;
 const base=5*((65*person+v)*65+u),f=fittings;
 for(let c=0;c<5;c++){
   const k=base+c;
   const a=f[k]+tx*(f[k+5]-f[k]),b=f[k+325]+tx*(f[k+330]-f[k+325]);
   const q=(a+ty*(b-a))/65535;
   dst[c]=c<2?q:(q-.5)*.25;
 }
}
async function loadPortrait(){
 const buildMips=mipBuilder();
 const root=new URL('./versions/v.11/',document.baseURI);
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
 const [file,colour,normal,spec,lens]=await Promise.all([read('portrait.bin'),map('scalp.jpg'),map('Infinite-Level_02_Tangent_SmoothUV.jpg'),map('Map-SPEC.jpg'),map('grey_eye.png'),loadIdentities(read,buildMips)]);
 groom=facialHair(buildMips);eyesMap=lens;albedo=colour;normalMap=normal;specularMap=spec;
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
// Independent facial action weights. Left/right mouth lift, jaw opening,
// lip funnel, inner brow, outer brow, asymmetric brow and lid narrowing.
// The first portraits deliberately contrast at a distance.
// Secondary actions follow the same index as the eight primary controls.
// Signed wink (left/right), nose wrinkle, cheek inflation and upper lip raise.
const accents=[
 [0,.08,.10,.24],[0,0,.12,.09],[0,.06,0,0],[.98,.13,0,.29],
 [0,.91,0,.74],[-.12,.18,.11,.65],[0,.03,.99,0],[-.69,.14,.02,.03],
 [-.99,.06,.31,.04],[0,0,.12,.12],[0,.05,.32,0],[.37,.87,0,.82],
 [0,0,0,.22],[0,.15,.74,0],[.06,.02,.16,.53],[0,0,1.,0],
 [-.24,.92,.08,.86],[0,.03,.32,.22],[.5,.65,.19,.13],[.24,.1,.91,.08],
 [.91,.26,.1,.45],[0,.05,.07,.74],[-.58,.8,.63,.02],[0,.08,.85,.09],
 [.1,0,.64,0],[.27,.68,.02,.67],[-.11,.09,.05,0],[.77,0,.13,.17],
 [-.4,.9,.71,.59],[0,.2,.09,.45],[-.89,.4,.48,.05],[.08,.22,.15,.58]
];
const expressions=[
 [ .93,.94,.51,.00,.22,.17,.08,.40], // smile
 [-.20,-.18,.93,.84,.87,.95,.04,-.22], // astonished
 [-.65,-.69,.00,.07,.77,-.49,.08,.12], // sorrow
 [ .04,.81,.04,.04,-.48,.28,.86,.26], // wry
 [-.35,-.52,.09,.15,-.95,.06,.06,.42], // scowl
 [ .80,.71,.89,.02,.01,.38,.14,.57], // laughter
 [ .02,-.07,.16,.98,.25,-.02,-.57,.19], // purse
 [ .06,-.44,.21,.08,.15,.58,-.92,.13], // doubt
 [ .81,.07,.06,.00,-.19,.10,.36,.60], // knowing
 [-.28,-.31,.47,.32,.89,-.13,-.11,-.16], // concern
 [ .50,.56,.00,.02,-.13,-.22,.01,.83], // content
 [-.58,.21,.29,.05,-.48,.23,.54,.32], // grimace
 [ .11,.06,.51,.02,.34,.61,-.08,-.19], // wonder
 [-.71,-.62,.05,.50,.24,-.14,.33,.51], // pout
 [ .47,.94,.52,.00,.54,.56,-.57,.12], // delight
 [ .22,.32,.00,.42,.01,.09,.12,.44],
 [-.29,-.51,.77,.12,-.83,.17,-.08,.02],
 [ .86,.88,.08,.00,.55,.55,-.04,.05],
 [ .11,-.09,.74,.63,-.53,-.07,.07,.68],
 [ .28,-.49,.00,.25,.66,-.01,.76,.16],
 [-.19,.36,.19,.11,-.14,.85,.88,.21],
 [ .44,.54,.71,.00,.62,.96,.20,-.06],
 [-.41,-.48,.03,.84,-.37,.64,-.56,.34],
 [ .00,.08,.42,.91,.12,.27,.04,.70],
 [-.27,-.08,.01,.52,.61,.08,.14,-.07],
 [ .66,.41,.50,.09,-.64,-.09,-.61,.53],
 [-.12,-.50,.60,.11,.56,.02,-.82,.29],
 [ .87,.26,.06,.00,.24,.46,.92,.10],
 [-.48,-.54,.03,.19,-.79,-.12,-.15,.64],
 [ .43,.36,.97,.54,.13,.05,.02,.81],
 [ .04,-.21,.04,.65,-.62,.02,-.88,.14],
 [ .96,.76,.29,.01,.01,-.23,-.58,.37]
];

function portraits(opts){
 const key=JSON.stringify(opts);
 if(key!==signature){prepared=RheonGrains.prepare(scan,opts);signature=key}
 const t=prepared,N=settings.population;
 const out={population:N,spacing:t.spacing,count:N*t.count,vertexCount:N*t.vertexCount,
   clusterCount:N*t.clusterCount,local:new Float32Array(N*t.rest.length),poses:new Float32Array(32*48),
   rig:new Float32Array(N*t.vertexCount*8),pigment:new Uint8Array(N*t.vertexCount*4),
   coords:new Float32Array(N*scan.coords.length*2),indices:new Uint32Array(scan.indices.length*N)};
 for(const k of ['clusters','rest','meta','links','surfaceRest','binding','heads','fans']){
   out[k]=new t[k].constructor(t[k].length*N);
 }
 let rng=opts.seed;
 const random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/4294967296);
 const centres=[];
 for(let j=0;j<N;j++){
   const ng=t.count*j,nv=t.vertexCount*j,base=j*t.links.length/4;
   const person=(j+opts.seed+22)%32;
   const fit=new Float32Array(5);
   const bytes=scan.shell*4;
   if(pigment.length!==32*bytes)throw Error('Incomplete skin material');
   out.pigment.set(pigment.subarray(person*bytes,(person+1)*bytes),nv*4);
   const range=settings.sizeVariance*.01;
   const variationDraw=random(),hero=j<3,large=(settings.largeVariance??50)*.01;const scale=1.12*(hero&&large>0?(1+large*[.6,.8,1][j])*(1+range):1+range*(2*variationDraw-1)),radius=.49*scale;
   // Distribute independent features across the cast. Coprime sequences
   // keep an identity stable when population or grain density changes.
   const trait=k=>2*((((j+1)*k+opts.seed*7)%37)/36)-1;
   const jaw=trait(11),wide=trait(17),length=trait(5),brow=trait(23);
   const lips=trait(19),nose=trait(7),temples=trait(29),chin=trait(13);
   const eyes=trait(31),cheeks=trait(3),arch=trait(26),bridge=trait(16);
   const age=(years[person]-22)/60;
   out.poses.set([...complexion[person],age],32*28+j*4);
   const action=(j+3*(opts.seed+22)+variation)%32;
   const actions=expressions[action];
   out.poses.set(accents[action],32*44+j*4);
   out.poses.set(actions.slice(0,4),32*36+j*4);
   out.poses.set(actions.slice(4),32*40+j*4);
   // Keep the original spacing sequence.
   for(let k=0;k<4;k++)random();
   // Best candidate sampling spreads faces without fixed rows or columns.
   let x,y,best=-1;
   for(let q=0;q<160;q++){
     const a=(random()*2-1)*(scaleX*.995-radius*.97);
     const b=(random()*2-1)*(scaleY*.995-radius*1.1);
     let space=10;
     for(const [i,k,r] of centres)space=Math.min(space,Math.hypot(1.23*(a-i),b-k)/(r+radius));
     if(space>best){best=space;x=a;y=b}
   }
   const z=.39*(random()-.5);
   centres.push([x,y,radius]);
   const phase=9.71*j+.92;
   const yaw=.51*Math.sin(phase),pitch=.19*Math.cos(phase);
   const roll=.085*Math.cos(phase*2);
   out.poses.set([.09*trait(9),0,0,0],32*20+j*4);
   out.poses.set([0,0,clamp(1-.32*actions[7],.72,1.06),0],32*24+j*4);
   const c=Math.cos,s=Math.sin;
   out.poses.set([x,y,z,radius,x,y,z,0,(random()-.5)*.42,(random()-.5)*.42,0,0,yaw,pitch,roll,phase],16*j);
   function point(src,dst,i,k){
     const u=src[i],v=src[i+1],d=src[i+2];
     const ax=Math.abs(u);fitPerson(person,u,v,fit);
     const front=clamp((d-.10)*5,0,1);
     const gauss=t=>Math.exp(-t*t);
     const lower=gauss((v+.29)/.176),upper=gauss((v-.21)/.21);
     const eye=front*gauss((v-.01)/.104)*gauss((ax-.128)/.112);
     const cheek=front*gauss((v+.128)/.117)*gauss((ax-.189)/.114);
     const snout=front*gauss(u/.086)*gauss((v+.115)/.098);
     const mouth=front*gauss((v+.251)/.066)*gauss(u/.147);
     const face=clamp((d+.045)*3.7,0,1),round=gauss((v+.195)/.143);
     // Couple temple and jaw widths, with a stronger correction on
     // narrow lower arches. Keep the mouth and eye inserts in register.
     const lateral=clamp((ax-.075)/.15,0,1);
     const cheekWidth=(.094+.026*jaw)*lower*lateral;
     const vault=(.067-.016*jaw-.011*temples)*upper*lateral;
     const X=scale*(u*(1+.036*wide+cheekWidth-vault+
        .074*lips*mouth+.118*nose*snout+.055*cheek*cheeks)+fit[2]*face*(1-.47*lateral));
     const submental=gauss((d-.117)/.167)*gauss(u/.249)*clamp((-v-.16)*3.7,0,1);
     const nape=gauss((d+.173)/.181)*clamp((-v-.14)*4.3,0,1);
     const Y=scale*((.062+.012*chin)*submental+.052*nape-.04*gauss((v-.495)/.193)+v*(1+.044*length)+.013*chin*lower+.006*arch*eye*(ax-.12)*9+
        fit[3]*face-.007*age*round*front);
     const Z=scale*(d-(.037-.012*brow)*gauss((v-.344)/.194)+.028*snout*bridge+.011*mouth*lips+.026*cheeks*cheek-
        .012*brow*eye+.019*jaw*lower*front+.019*temples*upper+fit[4]*face);
     if(dst===out.surfaceRest){
       const at=k*2;
       out.coords[at+4]=fit[0];out.coords[at+5]=fit[1];
       out.coords[at+6]=person;out.coords[at+7]=eyeColour[person];
     }
     if(dst===out.surfaceRest)out.rig.set([X,Y,Z,j,u,v,d,scan.coords[i+2]===-1?-2:scan.coords[i+3]],2*k);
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
       const w=Math.max(0,1-d2/(1.72*t.spacing*Math.min(scale,1))**2);rho+=w*w*w;
     }
     out.meta[row+2]=rho;
     for(let m=t.meta[4*i];m<t.meta[4*i+1];m++){
       const l=t.links[4*m]+ng,b=l*4;
       const d=Math.hypot(r[row]-r[b],r[row+1]-r[b+1],r[row+2]-r[b+2]);
       out.links.set([l,d,0,1],4*(base+m));
     }
   }

   for(let i=0;i<t.vertexCount;i++){
     const k=i+nv;
     point(t.surfaceRest,out.surfaceRest,4*i,4*k);
     // Rotate only the residual between each skin vertex and the
     // weighted rest grains. This also carries lids through full rolls.
     for(let q=i*32;q<i*32+32;q+=2){
       const r=4*(ng+t.binding[q]),w=t.binding[q+1];
       for(let a=0;a<3;a++)out.rig[k*8+a]-=w*out.local[r+a];
     }
     out.coords[k*8]=scan.coords[i*4];out.coords[k*8+1]=scan.coords[i*4+1];
     out.coords[k*8+2]=scan.coords[i*4+2];out.coords[k*8+3]=j;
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
struct View{extent:vec4f,light:vec4f,material:vec4f,photo:vec4f,performance:vec4f}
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
@group(0) @binding(9) var studio:texture_2d_array<f32>;
@group(0) @binding(10) var latlong:sampler;
@group(0) @binding(11) var shadowMap:texture_depth_2d;
@group(0) @binding(12) var compareDepth:sampler_comparison;
fn studioUV(n:vec3f)->vec2f{
 let angle=atan2(-n.x,n.z+1.e-7)+view.photo.x;
 return vec2f(.5+.15915494*angle,.5-.31830989*asin(clamp(n.y,-1.,1.)));
}
fn radiance(uv:vec2f,k:i32)->vec3f{
 return exp2(8.*textureSampleLevel(studio,latlong,uv,k,0.).rgb)-1.;
}
fn reflection(uv:vec2f,rough:f32,nv:f32)->vec3f{
 let level=clamp((rough-.06)/.12,1.,5.999);
 let a=i32(level);
 let spec=mix(radiance(uv,a),radiance(uv,a+1),fract(level));
 // Split sum, analytic fit of the integrated GGX visibility/Fresnel.
 let r=rough*vec4f(-1.,-.0275,-.572,.022)+vec4f(1.,.0425,1.04,-.04);
 let f=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;
 return spec*max(0.,.027*(r.z-1.04*f)+1.04*f+r.w);
}
fn lamp(p:vec3f)->vec4f{
 let l=normalize(view.light.xyz);let right=normalize(cross(vec3f(0.,1.,0.),l));let up=cross(l,right);
 let ext=vec3f(view.extent.xy,1.12);
 return vec4f(dot(p,right)/dot(ext,abs(right)),dot(p,up)/dot(ext,abs(up)),
     .5-.5*dot(p,l)/dot(ext,abs(l)),1.);
}
@vertex fn castShadow(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{return lamp(skin[i].p.xyz);}
// Contact-hardening penumbra. Estimate the blocker distance in scene
// units, widen the projected light footprint for more distant casters.
// The comparison depth follows the local receiver plane to avoid acne.
fn visibility(p:vec3f,n:vec3f)->f32{
 let l=normalize(view.light.xyz);
 let right=normalize(cross(vec3f(0.,1.,0.),l));let up=cross(l,right);
 let ext=vec3f(view.extent.xy,1.12);
 let world=vec2f(dot(ext,abs(right)),dot(ext,abs(up)))*2.;
 let depth=2.*dot(ext,abs(l));
 let dims=vec2f(textureDimensions(shadowMap));
 let pixel=max(world.x,world.y)/dims.x;
 let s=lamp(p+n*clamp(1.35*pixel,.001,.008));
 let uv=s.xy*vec2f(.5,-.5)+.5;
 let z=s.z-.00025;
 let slope=vec2f(dot(n,right),-dot(n,up))/max(.26,dot(l,n));
 let detect=max(.012,.94*pixel);
 var weight=0.;var total=0.;
 for(var i=0u;i<5u;i++){
   let a=f32(i)*2.39996;
   let delta=vec2f(cos(a),sin(a))*.013*f32(i);
   let sample=textureLoad(shadowMap,vec2i((uv+delta/world)*dims),0);
   let gap=(z-sample)*depth+dot(slope,delta);
   let occlusion=smoothstep(detect,detect+.018,gap);
   total+=occlusion*min(gap,1.2);weight+=occlusion;
 }
 let w=min(.147,.172*total/max(.75,weight));
 let taps=select(4u,select(12u,20u,view.material.w>11.),w>.011);
 if(view.material.w<5.){return textureSampleCompareLevel(shadowMap,compareDepth,uv,z);}
 var light=0.;
 var dir=vec2f(1.,0.);
 for(var i=0u;i<taps;i++){
   let delta=dir*sqrt(f32(i)/f32(taps))*(pixel*1.08+w);
   dir=vec2f(-.73737*dir.x-.67549*dir.y,.67549*dir.x-.73737*dir.y);
   let dz=clamp(dot(slope,delta),-.049,.049)-w*.18;
   light+=textureSampleCompareLevel(shadowMap,compareDepth,uv+delta/world,z+dz/depth);
 }
 return light/f32(taps);
}
@group(0) @binding(15) var groom:texture_2d<f32>;
@group(0) @binding(14) var eyesMap:texture_2d<f32>;
@group(0) @binding(13) var dermis:texture_2d<f32>;
@group(0) @binding(16) var people:texture_2d_array<f32>;
@group(0) @binding(17) var<storage,read> dyes:array<u32>;
struct V{@location(12) dye:vec4f,@location(11) portrait:vec4f,@location(10) resting:vec4f,@location(8) response:vec4f,@location(9) lid:f32,@location(7) under:f32,@location(4) q:vec3f,@location(5) look:vec4f,@location(6) traits:vec4f,@builtin(position) clip:vec4f,@location(0) n:vec3f,@location(1) world:vec3f,
 @location(2) info:vec2f,@location(3) data:vec4f}
fn project(p:vec3f)->vec4f{
 return vec4f(p.xy/view.extent.xy,.5-clamp(p.z*.16,-.48,.48),1.);
}
@vertex fn vert(@builtin(vertex_index) i:u32,@location(0) data:vec4f,@location(1) portrait:vec4f)->V{
 let s=skin[i];var o:V;o.clip=project(s.p.xyz);o.world=s.p.xyz;o.n=s.n.xyz;
 o.dye=unpack4x8unorm(dyes[i]);o.portrait=portrait;let j=u32(data.w);
 o.q=rig[2u*i+1u].xyz;o.lid=rig[2u*i+1u].w;o.response=castData[256u+j];o.resting=vec4f(castData[288u+j].xy,castData[320u+j].xy)*view.performance.x;o.look=castData[192u+j];o.traits=castData[224u+j];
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
 let q=o.q;let u=abs(q.x);let traits=o.traits;
 let value=smoothstep(-1.,1.,traits.x);
 let front=smoothstep(.18,.33,q.z);
 let cheek=exp(-104.*(q.y+.116)*(q.y+.116)-95.*(u-.178)*(u-.178));
 let mouth=exp(-1580.*(q.y+.245)*(q.y+.245)-104.*q.x*q.x);
 let brow=exp(-1220.*(q.y-.079)*(q.y-.079)-125.*(u-.13)*(u-.13));
 let nose=exp(-244.*q.x*q.x-230.*(q.y+.114)*(q.y+.114));
 let temple=exp(-110.*(q.y-.026)*(q.y-.026)-130.*(u-.179)*(u-.179));
 let eyeBag=exp(-930.*(q.y+.045)*(q.y+.045)-137.*(u-.129)*(u-.129));
 let id=round(o.data.w);
 let origin=vec2f(id*.219,id*.326);
 // Material coordinates stay fixed as the grain binding stretches.
 // Filter the pores over their actual pixel footprint, including on rolls.
 let tex=textureSample(dermis,latlong,uv*10.8+origin);
 let mottling=textureSample(dermis,latlong,uv*vec2f(2.8,3.2)-origin);
 let detail=view.photo.z;
 let poreWeight=(.69+.41*nose+.27*cheek-.34*temple)*(1.-o.under)*detail;
 let poreSlope=(tex.xy-.5)*poreWeight;
 let slope=micro.xy*(.28+.59*detail)+.27*poreSlope;
 let n=normalize(normal+f*(t*slope.x+b*slope.y));
 let jawUV=vec2f(.601,.454)+vec2f(o.q.x*.097,o.q.z*.064);
 let jawTex=textureSample(skinMap,filterMap,jawUV).rgb;
 let base=mix(textureSample(skinMap,filterMap,uv).rgb,jawTex*.67+vec3f(.207,.179,.168),o.under);
 let grain=tex.z;
// Pigment and confidence are solved per portrait on the welded rest
// mesh. Continue the same person's skin detail over unobserved areas,
// using band-pass samples of their brow with no baked lighting.
 let layer=i32(round(o.portrait.z));
 let photo=textureSample(people,filterMap,o.portrait.xy,layer).rgb;
 let cover=o.dye.a;
 let eyeZone=(1.-smoothstep(.054,.075,abs(u-.127)))*
   (1.-smoothstep(.024,.043,abs(q.y-.008)))*front;
 let orbital=min(1.,eyeZone*1.28);
 let shadowTint=traits.rgb*vec3f(.79,.70,.67);
 let sheet=vec2f(q.z+.49*q.x,q.y+.37*q.x-.21*q.z)*1.54+.011*sin(q.xy*39.+q.yz*21.);
 let patchUV=vec2f(.506,.181)+vec2f(.128,.052)*(4.*abs(fract(sheet/vec2f(.512,.208))-.5)-1.);
 let grainSample=textureSampleGrad(people,filterMap,patchUV,layer,dpdx(sheet),dpdy(sheet)).rgb;
 let lowBand=textureSampleLevel(people,filterMap,patchUV,layer,2.15).rgb;
 let age=clamp(traits.w,0.,1.);
 let variation=(mottling.z-.5)*.34+(grain-.5)*.20;
 // Suppress coarse directional wrinkles on the temples. Retain only pores
 // and fine colour variation, with a vascular tint over cartilage.
 let cartilage=smoothstep(.30,.35,u)*(1.-smoothstep(.07,.17,abs(q.y+.08)));
 let scalpColour=o.dye.rgb*mix(vec3f(.991,.976,.97),vec3f(1.015,.927,.911),cartilage)+clamp(grainSample-lowBand,vec3f(-.035),vec3f(.035))*(.46+.17*age)*min(detail,1.4);
 let skinPigment=mix(scalpColour,mix(photo,shadowTint,orbital),cover);
 let hairLuma=dot(photo,vec3f(.29,.58,.13))/max(.1,traits.y);
 let thickness=(1.-smoothstep(.27,.73,hairLuma))*cover;
 var albedo=pow(max(vec3f(.01),skinPigment),vec3f(2.2));
 albedo*=exp2(vec3f(.42,.68,.79)*variation*detail*(1.+(.65+.62*age)*(1.-cover)));
 albedo*=1.-.34*poreWeight*tex.w;
 // Retain sharper skin detail at portrait distance without dark haloes.
 let localMean=textureSampleLevel(people,filterMap,o.portrait.xy,layer,2.4).rgb;
 let closeup=1.-smoothstep(.0015,.005,max(length(dpdx(q)),length(dpdy(q))));
 let microContrast=clamp(photo-localMean,vec3f(-.076),vec3f(.076));
 albedo*=exp2(microContrast*cover*closeup*detail*(1.-orbital)*1.55);
 let fibres=textureSample(groom,filterMap,vec2f(q.x+.36,.22-q.y)/.72).rg*front;
 albedo*=1.-.19*fibres.x*thickness;
 // Scattered pigment on temples and crown is strongest on mature skin.
 let specks=textureSample(dermis,latlong,sheet*.37+vec2f(o.portrait.z*.131,.215));
 let freckles=smoothstep(.62,.94,specks.w)*(.12+.23*age)*(1.-.87*cover)*detail;
 albedo*=1.-vec3f(.67,.9,1.)*freckles;
 // The eyelash line follows the signed upper-lid weights. Thin folds in
 // the lower lid, cheek and forehead grow with local muscle activation.
 let eyeMask=front*(1.-smoothstep(.053,.085,abs(u-.13)));
 let lashY=q.y-.003+.009*smoothstep(.01,.062,abs(u-.125));
 let eyelash=eyeMask*smoothstep(.001,.013,o.lid)*(1.-smoothstep(.003,.014,abs(lashY)));
 let duct=eyeMask*exp(-pow(abs(q.y-.002)/.009,2.)-pow(abs(u-.078)/.012,2.));
 albedo*=vec3f(1.,1.-.28*duct,1.-.29*duct);
 let lidFold=eyeMask*exp(-pow(abs(q.y-.024+1.68*(u-.13)*(u-.13))/.004,2.))*min(o.look.z,1.);
 let lowerFold=eyeMask*exp(-pow(abs(q.y+.041-3.78*(u-.13)*(u-.13))/.005,2.));
 let lift=mix(o.response.x,o.response.y,smoothstep(-.05,.05,q.x));
 let muscle=clamp(lift+.31*o.look.w+.76*mix(o.resting.x,o.resting.y,smoothstep(-.06,.06,q.x)),0.,1.);
 let nasolabial=(u-.09+.53*(q.y+.143)+2.2*(q.y+.143)*(q.y+.143));
 let fold=exp(-pow(abs(nasolabial)/.009,2.)-pow(abs(q.y+.192)/.079,2.))*front;
 let browRaise=smoothstep(.03,.88,o.response.w+.46*(o.resting.z+o.resting.w));
 let forehead=exp(-pow(abs(q.y-.168-.023*q.x*q.x+.005*sin(q.x*23.+id))/.005,2.))*
    (1.-smoothstep(.073,.207,u))*front;
 let muscleShade=lowerFold*(.077+.19*muscle)+fold*(.058+.18*muscle)+forehead*.154*browRaise;
 albedo*=1.-min(.76,eyelash*.72+lidFold*.11+muscleShade);
 // Boost variations in the scanned complexion at portrait distances.
 let mineral=mottling.z-.5;
 albedo*=exp2(vec3f(.17,.24,.30)*mineral*detail);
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
 let nv=clamp(n.z,0.,1.);
 let rim=pow(1.-nv,3.);
 let key=vec3f(1.,.938,.865);
 let skinTone=style==0.&&mode==0.;
 let oil=front*min(1.,exp(-136.*u*u-62.*(q.y+.083)*(q.y+.083))+
   .52*exp(-59.*(q.y-.188)*(q.y-.188))+mouth);
 let rough=select(select(.42,.275,style==2.),clamp(.555-.101*oil-.18*clamp(glossMap-.17,-.15,.45)+.13*thickness+
   .022*micro.x+.048*traits.w,.35,.74),skinTone);
 let lit=select(1.,visibility(o.world,normal),mode==0.);
 let spec=brdf(n,l,rough,.028)*.58+brdf(n,l,.69,.036)*.42;
 let lightUV=studioUV(reflect(vec3f(0.,0.,-1.),n));
 let skylight=radiance(studioUV(normal),7);
 let fill=reflection(lightUV,rough,nv);
 let coat=(.34+.66*lit)*(.98-.49*thickness);
 let shine=fill*view.photo.y*coat*mix(.16,.76,smoothstep(.055,.83,nv))*(1.-poreWeight*tex.w*.21);
 let fuzz=vec3f(.26,.21,.158)*rim*rim*max(.0,n.y+.24)*(.34+thickness);
 var surface=(key*spec*lit*2.07+shine+fuzz)*view.material.x*cavity*view.light.w;
 let ear=smoothstep(.275,.348,u)*(1.-smoothstep(.065,.21,abs(q.y+.08)));
 let thin=ear*.88+mouth*.21+.14*oil;
 let warmth=select(0.,view.material.z,skinTone);
 let trans=vec3f(1.,.132,.069)*thin*(.16*max(0.,-ndl)+.043)*warmth;
 // The dermis scatters red further than blue near a terminator.
 let wrap=warmth*vec3f(.205,.075,.033);
 let keyLight=key*1.07*max(vec3f(0.),(ndl+wrap)/(1.+wrap))*mix(vec3f(.14,.055,.025)*warmth,vec3f(1.),lit);
 let diffuseLight=keyLight+.32*skylight*view.photo.y+vec3f(.024,.016,.018);
 var diffuse=(albedo*diffuseLight+trans)*cavity*view.light.w;
 var tag=select(-1.,id+1.,skinTone);
 // Real iris fibres and scleral vessels, shadowed by the upper lid.
 let st=o.data.xy;
 let browMotion=clamp(mix(o.resting.z,o.resting.w,.56),-.84,.84);
 let rise=.31*max(0.,mix(o.resting.x,o.resting.y,step(0.,q.x)))+.19*browMotion;
 let delta=(st-.63*o.look.xy+vec2f(.092*sign(q.x),-.094-.42*rise))*vec2f(1.064,1.032);
 let r=length(delta);
 let irisUV=vec2f(.295,.704)+vec2f(delta.x,-delta.y)*.114;
 let gx=dpdx(irisUV);let gy=dpdy(irisUV);
 if(o.data.z<-.5&&mode==0.){
   let eyeMap=textureSampleGrad(eyesMap,filterMap,irisUV,gx,gy).rgb;
   let edge=smoothstep(1.06,2.12,abs(st.x));
   let top=.88*o.look.z-st.y-.14*st.x*st.x;
   let wet=studioUV(reflect(vec3f(0.,0.,-1.),normalize(normal+vec3f(delta*.067,0.)*(1.-smoothstep(.27,1.17,r)))));
   let irisTone=mix(mix(vec3f(.39,.159,.071),vec3f(.62,.349,.135),smoothstep(-1.,-.06,o.portrait.w)),
     vec3f(.48,.72,.92),smoothstep(.09,.55,o.portrait.w));
   let iris=mix(irisTone,vec3f(.97,.904,.884),smoothstep(.93,1.11,r));
   let eyeball=pow(eyeMap,vec3f(2.2))*iris;
   let eyeColor=mix(eyeball,vec3f(.71,.68,.61),.18*smoothstep(1.,1.33,r));
   let meniscus=exp(-156.*pow(abs(st.y+.44-.083*st.x*st.x),2.));
   let glint=radiance(wet,0)*.009+radiance(wet,1)*.008;
   let light=(.115+.60*smoothstep(.0,1.12,top))*(.78+.21*max(0.,ndl))*(.78+.22*lit);
   let red=mix(eyeColor*light,vec3f(.136,.059,.056),edge*.62);
   let lens=normalize(normal+vec3f(.20*delta,0.));
   let broad=key*brdf(lens,l,.186,.031)*.37;
   let keyDot=delta-vec2f(.33*l.x,.27*l.y);
   let softbox=vec3f(.83,.86,.97)*exp(-76.*dot(keyDot,keyDot));
   surface=(red+(.72-.68*edge)*(.48+.52*lit)*(broad+softbox+glint*view.photo.y+.032*meniscus))*view.light.w;
   if(o.data.z< -1.5){
     let toothEdge=abs(st.x*2.-1.);
     let arch=1.-smoothstep(.036,.122,u);
     let root=smoothstep(.22,.87,st.y);
     let ivory=mix(vec3f(.815,.758,.636),vec3f(.53,.376,.24),.46*root+.21*age);
     let enamel=mix(ivory,vec3f(.64,.65,.62),.25*(1.-smoothstep(0.,.15,st.y)));
     let occlusion=(.16+.29*max(0.,ndl)+.073*nv)*(.23+.77*arch)*(1.-.73*root);
     let seam=1.-.25*smoothstep(.61,1.,toothEdge);
     let wetEdge=.024*exp(-145.*(st.y-.129)*(st.y-.129));
     surface=seam*(enamel*occlusion+key*(wetEdge+.36*brdf(normal,l,.28,.036))*arch)*select(1.,.62,o.data.z< -4.5);
   }
   if(o.data.z< -2.5&&o.data.z> -3.5){
     surface=vec3f(.012,.0017,.003)*(1.-.68*abs(st.x));
   }
   if(o.data.z< -3.5&&o.data.z> -4.5){
     let tip=exp(-4.*st.x*st.x-5.*(st.y-.48)*(st.y-.48));
     let saliva=brdf(normal,l,.28,.036)*.25+.022*exp(-26.*pow(abs(st.y-.71),2.));
     let tissue=vec3f(.277,.037,.046)*(.24+.62*max(0.,ndl)+.24*nv);
     surface=(tissue*(1.+.37*(grain-.5))+saliva)*(.044+.79*tip);
   }
   diffuse=vec3f(0.);tag=-1.;
 }
 // Unglazed plaster, including the eyes, with a single fired-red bust.
 // Do not let iris colour, photographic pigmentation or skin scattering
 // affect the sculptural finish. Leave the grain and stress views intact.
 if(style>=10.&&style<=13.&&mode==0.){
   let seed=fract(sin(id*19.73+3.1)*43758.5);
   let seed2=fract(sin(id*43.17+8.2)*17317.3);
   let uv=q.xy;
   let angle=seed*6.28318;
   let p=vec2f(cos(angle)*uv.x-sin(angle)*uv.y,sin(angle)*uv.x+cos(angle)*uv.y);
   let wave=sin(p.x*(18.+seed*24.)+sin(p.y*21.+seed2*9.)*1.7);
   let ink=1.-smoothstep(.06,.19,abs(wave));
   let rings=1.-smoothstep(.08,.23,abs(sin(length(p-vec2f(seed*.24-.12,seed2*.22-.11))*55.)));
   let paintMask=smoothstep(-.2,.5,sin(p.x*13.+seed*8.)*cos(p.y*17.+seed2*6.));
   if(style==10.&&o.data.z>=0.){
     let mask=select(ink,rings,seed>.5)*smoothstep(.15,.35,q.z)*smoothstep(.03,.15,abs(q.x));
     diffuse*=mix(vec3f(1.),vec3f(.045,.095,.105),mask*.88*select(.35,1.,seed2>.25));
     surface*=1.-mask*.3;
     tag=-1.;
   }
   if(style>=11.){
     var paint=mix(vec3f(.12,.25,.48),vec3f(.72,.25,.12),seed);
     var roughness=.43;
     if(style==11.){paint=mix(paint,vec3f(.85,.76,.48),paintMask);roughness=.3;}
     if(style==12.){paint=mix(vec3f(.07,.08,.095),vec3f(.72,.73,.68),smoothstep(-.12,.12,wave));roughness=.65;}
     if(style==13.){paint=mix(vec3f(.14,.075,.035),vec3f(.69,.45,.23),smoothstep(-.4,.7,sin(p.x*38.+sin(p.y*11.)*2.+seed*9.)));roughness=.57;}
     let ao=select(cavity,select(.65,.12,o.data.z< -2.5),o.data.z<-.5);
     diffuse=paint*ao*(.09+.78*max(ndl,0.)*lit+.2*skylight)*view.light.w;
     surface=key*brdf(normal,l,roughness,.045)*lit*ao*view.material.x*view.light.w;
     tag=-1.;
   }
 }
 if(style>=5.&&style<=9.&&mode==0.){
   var paint=vec3f(.55,.28,.12);var roughness=.32;var metal=.0;
   if(style==5.){paint=vec3f(.62,.32,.12);roughness=.31;metal=.85;}
   if(style==6.){paint=vec3f(.045,.29,.24);roughness=.52;}
   if(style==7.){paint=vec3f(.62,.68,.75);roughness=.16;metal=.96;}
   if(style==8.){paint=vec3f(.54,.32,.21);roughness=.86;}
   if(style==9.){let hue=fract(sin(id*17.31+2.)*43758.5);paint=.12+.58*(.5+.5*cos(6.28318*(vec3f(hue)+vec3f(0.,.333,.667))));roughness=.17+.37*fract(sin(id*37.1)*9173.);paint*=.82+.18*sin(q.x*27.+sin(q.y*19.+hue*8.));}
   let ao=select(cavity,select(.65,.12,o.data.z< -2.5),o.data.z<-.5);
   let reflected=reflection(studioUV(reflect(vec3f(0.,0.,-1.),normal)),roughness,nv);
   diffuse=paint*(1.-metal)*ao*(.08+.74*max(ndl,0.)*lit+.23*skylight)*view.light.w;
   surface=(key*brdf(normal,l,roughness,mix(.035,.65,metal))*lit+reflected*mix(vec3f(.12),paint,metal)*(.35+.65*metal)*view.photo.y)*ao*view.material.x*view.light.w;
   tag=-1.;
 }
 if(style==4.&&mode==0.){
   let accent=id==view.performance.y;
   let paint=select(vec3f(.866,.86,.847),vec3f(.81,.006,.003),accent);
   let socket=select(1.,.67,o.data.z<-.5);
   let inside=select(select(socket,.035,o.data.z< -2.5),select(.23,.51,o.data.z< -4.5),o.data.z< -3.5);
   let ao=select(cavity,inside,o.data.z<-.5);
   let bounce=vec3f(.022+.047*(.5+.5*n.y))+skylight*view.photo.y*.16;
   let keyTerm=max(ndl,0.)*smoothstep(-.04,.22,ndl);
   let direct=vec3f(1.,.994,.98)*(.13*max(0.,ndl+.33)+.74*lit*keyTerm);
   diffuse=paint*ao*(bounce+direct)*view.light.w;
   let chalk=brdf(n,l,.82,.018)*.28;
   let glaze=brdf(normal,l,.19,.054)*1.55+.34*brdf(normal,l,.35,.043);
   let reflected=reflection(studioUV(reflect(vec3f(0.,0.,-1.),normal)),.158,nv);
   surface=key*(select(chalk,glaze,accent)*lit+.008*rim)*ao*view.light.w*view.material.x;
   if(accent){surface+=reflected*view.material.x*view.photo.y*(.71+.45*rim)*ao;}
   tag=-1.;
 }
 return Layers(vec4f(diffuse,tag),vec4f(surface,o.world.z+4.));
}
`;
const diffusion=`
// Screen-space skin diffusion. Transport diffuse energy in linear HDR.
// Reject other portraits, eyes and occluding folds even during a drag.
struct View{extent:vec4f,light:vec4f,material:vec4f,photo:vec4f,performance:vec4f}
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

 if(src.a>0.&&view.material.z>0.){
   let radius=px*.021;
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
 }
 let skin=mix(src.rgb,sum/norm,min(.94,view.material.z)*vec3f(.83,.55,.38));
 let c=max(vec3f(0.),skin+clearcoat.rgb)*exp2(view.photo.w);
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
// Studio Small 08 by Sergej Majboroda, Poly Haven (CC0). Lat-long
// radiance, six GGX prefilters, then irradiance / pi. Log2(1+L)/8.
let pores,studio,shadow,shadowGroup,shadowPipeline;
async function prepareStudio(){
 const r=await fetch(new URL('./versions/v.11/studio.bin',document.baseURI));
 if(!r.ok)throw Error('Studio lighting could not be loaded.');
 const bytes=new Uint8Array(await r.arrayBuffer());
 if(bytes.length!==256*128*3*8)throw Error('Incomplete studio data.');
 const rgba=new Uint8Array(256*128*4*8);
 for(let i=0,j=0;i<bytes.length;i+=3,j+=4){
   rgba[j]=bytes[i];rgba[j+1]=bytes[i+1];rgba[j+2]=bytes[i+2];rgba[j+3]=255;
 }
 const size=[256,128,8];
 const env=device.createTexture({size,format:'rgba8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
 device.queue.writeTexture({texture:env},rgba,{bytesPerRow:1024,rowsPerImage:128},size);
 studio=env.createView({dimension:'2d-array'});
 const tile=await fetch(new URL('./versions/v.11/dermis.bin',document.baseURI));
 if(!tile.ok)throw Error('Skin detail could not be loaded.');
 const tex=device.createTexture({size:[256,256],format:'rgba8unorm',mipLevelCount:9,
   usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
 device.queue.writeTexture({texture:tex},await tile.arrayBuffer(),{bytesPerRow:1024},[256,256]);
 mipBuilder()(tex);pores=tex.createView();
 const dim=Math.min(2048,device.limits.maxTextureDimension2D);
 shadow=device.createTexture({size:[dim,dim],format:'depth24plus',
   usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}).createView();
 const module=device.createShaderModule({code:shader});
 for(const m of (await module.getCompilationInfo()).messages)if(m.type==='error')throw Error('Skin shader at line '+m.lineNum+' — '+m.message);
 shadowPipeline=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'castShadow'},
   primitive:{topology:'triangle-list'},depthStencil:{format:'depth24plus',depthWriteEnabled:true,
   depthCompare:'less',depthBiasSlopeScale:1.64,depthBias:2}});
}
function castShadows(encoder){
 const pass=encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
    view:shadow,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}});
 pass.setPipeline(shadowPipeline);pass.setBindGroup(0,shadowGroup);
 pass.setIndexBuffer(triangles,'uint32');pass.drawIndexed(count);pass.end();
}

const lamps={studio:[-.62,.73,.61,1.02],soft:[.1,.32,1,.84],contrast:[.8,.52,.05,1.48],edge:[-.94,.35,-.32,1.44],low:[.48,-.62,.19,.63]};
let device,context,format,uniform,layout,depth,msaa,sim,bind,triangles,details,count,alive=true,ready=false,paused=false;
const pipelines=new Map(),pointers=new Map(),lastHands=new Map(),settings={};
let redIndex=0;
let scaleX=2.72,scaleY=1,stamp=0,start=0,frames=0,pending=0,changed=true,samples=1;
const say=text=>{$('status').textContent=text};
function fault(e){alive=false;$('retry').hidden=false;say(e.message||String(e));$('notice').hidden=false;$('notice').textContent=$('status').textContent;}
function fill(data,usage){
 const b=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST});device.queue.writeBuffer(b,0,data);return b;
}
function frameSize(){
 const a=canvas.clientWidth/Math.max(1,canvas.clientHeight)||3;
 const target=Math.max(.85,Math.sqrt(settings.population*.39/a)*(1+.000033*settings.sizeVariance**2));
 scaleY=Math.max(.73,.67/a,target)*1.08/settings.zoom;
 scaleX=scaleY*a;
}
// Keep identity, gesture, and changing muscle targets separate. Only the last
// three arrays in Cast are updated, so a hand can stay attached throughout.
let variation=0,transition=null,actionsNow;
function targets(shift){
 const result=new Float32Array(32*12);
 const seed=+$('seed').value;
 for(let j=0;j<32;j++){
   const m=(j+3*(seed+22)+shift)%32;
   result.set(expressions[m].slice(0,4),4*j);
   result.set(expressions[m].slice(4),128+4*j);
   result.set(accents[m],256+4*j);
 }
 return result;
}
// Give each identity an independent hold, transition and release. Use
// staggered muscle groups so a glance and brow lift can precede a smile.
// Only the small expression buffer is streamed. Grains stay on the GPU.
let beats=[],restingActions,spontaneity;
function resetBeats(){
 restingActions=targets(variation);
 spontaneity=settings.life;
 const seed=+$('seed').value;
 beats=Array.from({length:settings.population},(_,i)=>{
   let state=Math.imul(seed+241*i,2654435761)>>>0;
   const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
   return {random,delay:.12+1.75*random(),age:0,mood:-1};
 });
}
function liveFaces(dt){
 if(paused||dt<=0)return;
 spontaneity+=(settings.life-spontaneity)*(1-Math.exp(-dt*5));
 if(Math.abs(settings.life-spontaneity)<.0001)spontaneity=settings.life;
 let dirty=false;
 for(let i=0;i<beats.length;i++){
   const b=beats[i],rand=b.random;
   if(b.delay>0){b.delay-=dt*settings.tempo;continue;}
   if(!b.age){
     // A face has a preferred repertoire, but can break character.
     const choices=[[10,7,20,12,4],[8,23,5,15,31],[21,1,9,27,17],[3,28,6,18,11]][i%4];
     // Prefer visibly different mouth and brow shapes. Avoid immediately
     // repeating either the last expression or the resting pose.
     let best=-1,chosen=0;
     for(let tryIndex=0;tryIndex<4;tryIndex++){
       const next=rand()<.64?choices[Math.floor(rand()*5)]:Math.floor(32*rand());
       if(next===b.mood)continue;
       const pose=expressions[next];
       const score=Math.abs(pose[0]-restingActions[i*4])+Math.abs(pose[1]-restingActions[i*4+1])+
         1.6*Math.abs(pose[2]-restingActions[i*4+2])+.55*Math.abs(pose[4]-restingActions[128+i*4])+.65*rand();
       if(score>best){best=score;chosen=next}
       if(score>2.05)break;
     }
     b.mood=best>0?chosen:(b.mood+11)%32;
     b.rise=.33+.32*rand();b.hold=.19+rand()*.72;b.fall=.46+.40*rand();
     b.strength=.72+rand()*.27;
   }
   b.age+=dt*settings.tempo;
   const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
   for(let k=0;k<12;k++){
     const index=(k>>2)*128+4*i+(k%4);
     const lag=k>=4&&k<8?0:k===2?.15:k<4?.092:.066;
     const age=b.age-lag;
     const progress=smooth(age/b.rise)*(1-smooth((age-b.rise-b.hold)/b.fall));
     const target=k<8?expressions[b.mood][k]:accents[b.mood][k-8];
     const rest=restingActions[index];
     actionsNow[index]=rest+(target-rest)*progress*b.strength*spontaneity;
   }
   if(b.age>b.rise+b.hold+b.fall+.16){b.delay=.13+rand()*.94;b.age=0}
   dirty=true;
 }
 if(dirty)device.queue.writeBuffer(sim.poses,32*36*4,actionsNow);
}
function setActions(dt){
 if(!transition){liveFaces(dt*settings.timeScale);return;}
 transition.time+=dt;
 const t=paused?1:Math.min(1,transition.time/.78);
 for(let j=0;j<32;j++){
   const k=clamp(t*1.4-.4*((j*13)%32)/31,0,1),f=k*k*(3-2*k);
   for(let a=0;a<3;a++)for(let c=0;c<4;c++){
     const i=a*128+j*4+c;
     actionsNow[i]=transition.from[i]*(1-f)+transition.to[i]*f;
   }
 }
 device.queue.writeBuffer(sim.poses,32*36*4,actionsNow);
 if(t===1){transition=null;resetBeats();}
}
$('changeFaces').onclick=()=>{
 const seed=$('seed');
 seed.value=(Number(seed.value)+14)%288+1;
 seed.dispatchEvent(new Event('input'));seed.dispatchEvent(new Event('change'));
};
$('changeLooks').onclick=()=>{
 if(!ready||!alive)return;
 variation=(variation+11)%32;
 transition={from:actionsNow.slice(),to:targets(variation),time:0};
 changed=true;
};
function build(){
 frameSize();
 const opts={bindingDamping:.56,spacing:+$('spacing').value,clusterSize:+$('size').value,distribution:$('distribution').value,seed:+$('seed').value};
 const crowd=portraits(opts);
 // Bind the accent to a body in this cast. Expression changes and movement
 // never change its finish. The one-face case is always red.
 redIndex=Math.floor(opts.seed/15)%crowd.population;
 const next=RheonGrains.create(device,crowd,opts);
 actionsNow=crowd.poses.slice(32*36);resetBeats();
 transition=null;
 const entries=[uniform,next.surface,next.particles].map((buffer,binding)=>({binding,resource:{buffer}}));
 entries.push({binding:3,resource:albedo},{binding:4,resource:normalMap},{binding:8,resource:specularMap},
   {binding:6,resource:{buffer:next.poses}},{binding:7,resource:{buffer:next.rig}},
   {binding:5,resource:device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',maxAnisotropy:2})});
 entries.push({binding:16,resource:identities},{binding:15,resource:groom},{binding:14,resource:eyesMap},{binding:13,resource:pores},{binding:9,resource:studio},
   {binding:10,resource:device.createSampler({addressModeU:'repeat',addressModeV:'repeat',mipmapFilter:'linear',magFilter:'linear',minFilter:'linear'})},
   {binding:11,resource:shadow},{binding:12,resource:device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'})});
 shadowGroup=device.createBindGroup({layout:shadowPipeline.getBindGroupLayout(0),entries:entries.slice(0,2)});
 colourBuffer?.destroy();
 colourBuffer=fill(crowd.pigment,GPUBufferUsage.STORAGE);
 entries.push({binding:17,resource:{buffer:colourBuffer}});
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
     vertex:{module,entryPoint:dots?'dots':'vert',buffers:dots?[]:[{arrayStride:32,attributes:[{format:'float32x4',offset:0,shaderLocation:0},{format:'float32x4',offset:16,shaderLocation:1}]}]},
     primitive:{topology:'triangle-list',cullMode:dots?'none':'back'},fragment:{module,entryPoint:dots?'bead':'frag',targets:dots?[{format}]:[{format:'rgba16float'},{format:'rgba16float'}]},
     depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'},multisample:{count:samples}}));
 }
 return pipelines.get(key);
}
function viewport(){
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return false;
 const quality=$('renderQuality').value;
 const factor=Math.min(device.limits.maxTextureDimension2D/Math.max(w,h),Math.sqrt(5100000/w/h),
   ({low:1,default:Math.min(2,Math.max(settings.population<=6?1.5:1.25,devicePixelRatio)),high:2,super:2.7})[quality]);
 const width=Math.round(w*factor),height=Math.round(h*factor),ms=(quality==='high'||(quality==='default'&&settings.population<=4))&&width*height<2450000?4:1;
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
   // Keep the radial response strong. Limit only the velocity impulse
   // from a fast sweep so the higher force range remains controllable.
   const gainXY=gain/(11*divisor),speed=Math.hypot(p.vx,p.vy)*gainXY;
   const sweep=fade*gainXY/(1+speed/26);
   const g=grips.get(p.key);

   if(g)active.push({x:g.x,y:g.y,anchorX:g.ax,anchorY:g.ay,
      radius:settings.reach*.78,grip:g.token,strength:0});
   else active.push({x:p.x,y:p.y,radius:settings.reach*clamp(p.r,.45,1.7),
     strength:(settings.push*( $('response').value==='gather'?-.92:1.35))/divisor,
     vx:p.vx*sweep,vy:p.vy*sweep});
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
   setActions(dt);
   sim.step(encoder,paused?0:dt,{...settings,pointers:active,
     bounds:{x:scaleX*.995,y:scaleY*.995,padding:sim.spacing*.62,rebound:settings.bounce}});

   const view=+$('mode').value,dots=view===3;
   device.queue.writeBuffer(uniform,0,new Float32Array([scaleX,scaleY,sim.spacing,view,...lamps[$('lighting').value],
     settings.gloss,+$('palette').value,settings.scatter,({low:4,default:10,high:16,super:24})[$('renderQuality').value],
     settings.lightAngle*Math.PI/180,settings.fill,settings.skinDetail,settings.exposure,settings.expression,redIndex,0,0]));
   if(!dots&&view===0)castShadows(encoder);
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
     say(paused?'Paused':'Rheon Grains · '+(1000*frames/(now-start)).toFixed(1)+' fps');frames=0;start=now;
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
 uniform=device.createBuffer({size:80,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const entries=[0,1,2].map(binding=>({binding,visibility:binding?GPUShaderStage.VERTEX:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:binding?'read-only-storage':'uniform'}}));
 for(const binding of [3,4,8,13,14,15])entries.push({binding,visibility:GPUShaderStage.FRAGMENT,texture:{}});
 entries.push({binding:5,visibility:GPUShaderStage.FRAGMENT,sampler:{}});
 for(const binding of [6,7,17])entries.push({binding,visibility:GPUShaderStage.VERTEX,buffer:{type:'read-only-storage'}});
 const fragment=GPUShaderStage.FRAGMENT;
 entries.push({binding:16,visibility:fragment,texture:{viewDimension:"2d-array"}});
 entries.push({binding:9,visibility:fragment,texture:{viewDimension:'2d-array'}},
   {binding:10,visibility:fragment,sampler:{}},
   {binding:11,visibility:fragment,texture:{sampleType:'depth'}},
   {binding:12,visibility:fragment,sampler:{type:'comparison'}});
 layout=device.createBindGroupLayout({entries});
 await Promise.all([prepareStudio(),loadPortrait()]);
 build();start=performance.now();say('Rheon Grains · warming up');requestAnimationFrame(tick);
}
for(const el of document.querySelectorAll('.control-group input[type=range]')){
 const update=()=>{settings[el.id]=+el.value;$(el.id+'Out').textContent=el.value+(['sizeVariance','largeVariance'].includes(el.id)?'%':'');changed=true};
 el.oninput=update;update();
}
for(const el of document.querySelectorAll('select'))el.addEventListener('change',()=>{changed=true});
for(const id of ['population','sizeVariance','largeVariance','spacing','size','distribution','seed'])if($(id))$(id).onchange=rebuild;
$('screenFormat').onchange=()=>stage.dataset.format=$('screenFormat').value;
$('full').onclick=async()=>{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else stage.classList.toggle('expanded')};
$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'Resume':'Pause';changed=true;stamp=0;};
$('reset').onclick=()=>{clearGestures();sim?.reset();if(sim)device.queue.writeBuffer(sim.poses,32*36*4,actionsNow);changed=true};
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
