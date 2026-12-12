import {clearanceWGSL} from './clearance.js'
import {frameWGSL} from './radiance.js'
import {growthWGSL} from './growth.js'

// Each trailing ribbon is a separate, pinned chain in the water. Compute
// threads advance whole chains so projection proceeds from root to tip.
// Reusing a slot changes its source marker and resets its previous positions.
const common=frameWGSL+/* wgsl */`
struct Body { pose:vec4f, rotation:vec4f, life:vec4f, tint:vec4f, accent:vec4f, motion:vec4f, strain:vec4f, wave:vec4f }
struct Thread { p:vec4f, v:vec4f }
@group(0) @binding(1) var<storage,read> bodies:array<Body>;
const links=48u;
const strands=6u;
fn strandGene(k:u32,seed:f32)->vec3f {
  return fract(vec3f(1.2183,1.5731,1.8389)*(seed*7.+f32(k)));
}
`
const motion=common+growthWGSL+/* wgsl */`
@group(0) @binding(2) var<storage,read_write> silk:array<Thread>;
@group(0) @binding(3) var<storage,read> offsets:array<vec4f>;
@group(0) @binding(4) var<storage,read> origins:array<vec4f>;

@compute @workgroup_size(16) fn drift(@builtin(global_invocation_id) index:vec3u){
  let id=index.x/strands;
  let b=bodies[id];
  let source=origins[id];
  if(b.pose.w<.02||source.w<.01){return;}
  let start=index.x*links;
  let g=strandGene(index.x%strands,b.tint.w);
  let t=frame.screen.z;
  let dt=frame.signal.z;
  let q=b.rotation;
  let base=bend(source.xyz+offsets[id*256u].xyz,phenotype(b));
  var p=b.pose.xyz+b.pose.w*(base+2.*cross(q.xyz,q.w*base+cross(q.xyz,base)));
  let spread=g.x*6.283;
  let axis=normalize(source.xyz+vec3f(.37*cos(spread),-.26,.37*sin(spread)));
  var dir=axis+2.*cross(q.xyz,q.w*axis+cross(q.xyz,axis));
  let born=silk[start].p.w!=b.tint.w;
  silk[start]=Thread(vec4f(p,b.tint.w),vec4f(0.));
  // Feed each chain at a slightly different rate. A front in the
  // parent continues down the released length, sending a kink to its tip.
  let reach=source.w*b.pose.w*(.55+1.06*g.y)*smoothstep(.07,.76,b.life.x+.26*g.z)
    *(.97+.21*b.strain.x+.11*b.motion.w);
  let stride=max(.0001,reach/47.);
  for(var j=1u;j<links;j++){
    let past=silk[start+j];
    let f=f32(j)/47.;
    let wind=.49*sin(p.yzx*2.8+vec3f(.56*t,-.33*t,.27*t)+spread*.39)+
             .32*cos(p.zxy*2.14-.51*t+spread*.2);
    let velocity=(past.v.xyz+dt*4.6*wind)/(1.+dt*5.3);
    let estimate=past.p.xyz+velocity*dt;
    var step=estimate-p;
    if(born||dot(step,step)<1e-11){
      step=dir+cross(dir,wind)*.16;
    }
    let curve=normalize(step);
    let pulse=b.wave.x*pulseEnvelope(2.*f-1.,b.wave);
    let flex=.57+.26*(1.-f)+.06*b.strain.w;
    let roll=spread+t*(.7+g.x)+5.*f+1.77*b.strain.y+2.3*pulse;
    let eddy=(.40+.60*f)*vec3f(cos(roll),sin(roll),cos(t*.79+f*7.));
    let twist=cross(dir,wind+eddy*(1.+.52*pulse)+.18*b.motion.xyz);
    let turn=normalize(dir+twist*(.069+.035*b.life.y+.03*b.strain.y));
    let wish=mix(curve,turn,flex);
    dir=normalize(wish);
    p+=dir*stride;
    var v=(p-past.p.xyz)/max(.0001,dt);
    v*=min(1.,2.92*inverseSqrt(max(.001,dot(v,v))));
    if(born){v=vec3f(0.);}
    silk[start+j]=Thread(vec4f(p,1.),vec4f(v,0.));
  }
}
`
const optical=common+clearanceWGSL+/* wgsl */`
@group(0) @binding(2) var<storage,read> silk:array<Thread>;
struct Tip { @builtin(position) clip:vec4f, @location(0) dye:vec4f, @location(1) uv:vec4f }
@vertex fn yarn(@builtin(vertex_index) k:u32,@builtin(instance_index) instance:u32)->Tip {
  let body=bodies[instance/strands];
  let g=strandGene(instance%strands,body.tint.w);
  let start=instance*links;
  let j=k/2u;
  let f=f32(j)/47.;
  let tangent=silk[start+min(j+1u,47u)].p.xy-silk[start+max(1u,j)-1u].p.xy;
  let n=vec2f(-tangent.y,tangent.x)*inverseSqrt(max(1e-10,dot(tangent,tangent)));
  let dir=f32(k%2u)*2.-1.;
  let flow=g.z*6.28+f*(9.+g.x*12.)-frame.screen.z*(1.65+1.92*g.y)+body.strain.y*1.23;
  let flutter=.15+.85*pow(.5+.5*cos(flow),2.);
  let halfWidth=body.pose.w*(.0021+g.x*g.x*.018*flutter)*(1.-.74*f);
  let raw=silk[start+j].p.xyz+vec3f(dir*n*halfWidth,0.);
  let p=body.pose.xyz+compress(raw-body.pose.xyz,instance/strands);
  let depth=max(.1,frame.camera.z-p.z);
  let size=frame.screen.y/(.734*depth);
  let w=halfWidth*size;
  let blur=frame.screen.y*.004*abs(depth-frame.camera.w)/depth;
  let actual=w+.83+blur;
  let dispersion=w/actual;
  let edge=dir*n*(.83+blur)/size;
  let clip=(p.xy+edge-frame.camera.xy)/vec2f(.367*frame.screen.w,.367);
  let fresh=select(0.,1.,silk[start].p.w==body.tint.w&&body.pose.w>.02);
  let fade=smoothstep(.02,.17,f)*(1.-smoothstep(.6,1.,f))*fresh
    *smoothstep(.07,.46,body.life.x+.26*g.z);
  let color=mix(body.tint.rgb,body.accent.rgb,g.y*.57+.27);
  let visibility=exp(-max(0.,depth-6.)*.25)*fade*dispersion;
  return Tip(vec4f(clip,1.00401606*(depth-.1),depth),vec4f(color,visibility),
    vec4f(dir,f,flow,body.motion.w));
}
@fragment fn fibre(i:Tip)->@location(0) vec4f{
  let band=abs(i.uv.x);
  let alpha=(1.-smoothstep(.58,1.,band))*i.dye.a;
  let spark=pow(.5+.5*cos(i.uv.z*2.),18.);
  let rim=pow(band,3.);
  let luma=.58*rim+.23+.89*spark+i.uv.w*.6;
  return vec4f(i.dye.rgb*(1.1+luma)+vec3f(.31,.42,.66)*rim,.54*luma*alpha);
}
`
export class Silk {
  constructor(device,frame,bodies,offsets,capacity,cells){
    const store=device.createBuffer({size:capacity*6*48*32,usage:GPUBufferUsage.STORAGE})
    this.origins=device.createBuffer({size:capacity*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
    this.device=device
    this.count=capacity*6
    const shader=code=>device.createShaderModule({label:'trailing silk',code})
    const module=shader(optical)
    this.drift=device.createComputePipeline({layout:'auto',compute:{module:shader(motion),entryPoint:'drift'}})
    this.draw=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'yarn'},
      primitive:{topology:'triangle-strip'},
      fragment:{module,entryPoint:'fibre',targets:[{format:'rgba16float',
        blend:{color:{srcFactor:'src-alpha',dstFactor:'one'},alpha:{srcFactor:'one',dstFactor:'zero'}}}]},
      depthStencil:{format:'depth32float',depthWriteEnabled:false,depthCompare:'less'}})
    const group=(pipeline,...buffers)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))})
    this.source=group(this.drift,frame,bodies,store,offsets,this.origins)
    this.strands=device.createBindGroup({layout:this.draw.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:frame}},{binding:1,resource:{buffer:bodies}},
      {binding:2,resource:{buffer:store}},{binding:9,resource:{buffer:cells}}]})
  }
  attach(id,root,length){
    this.device.queue.writeBuffer(this.origins,id*16,new Float32Array([...root,length]))
  }
  step(encoder){
    const pass=encoder.beginComputePass({label:'filament drag'})
    pass.setPipeline(this.drift)
    pass.setBindGroup(0,this.source)
    pass.dispatchWorkgroups(this.count/16)
    pass.end()
  }
  render(pass){
    pass.setPipeline(this.draw)
    pass.setBindGroup(0,this.strands)
    pass.draw(96,this.count)
  }
}
