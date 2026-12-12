import {frameWGSL} from './radiance.js'

// Instanced prisms, glints, broken curves and small light flares. A pulse of
// movement in the host launches a different spray in each generation.
export const planktonWGSL = frameWGSL+/* wgsl */`
struct Body { pose:vec4f, rotation:vec4f, life:vec4f, tint:vec4f, accent:vec4f, motion:vec4f, strain:vec4f, wave:vec4f }
@group(0) @binding(1) var<storage,read> bodies:array<Body>;
struct Drifter {
  @builtin(position) position:vec4f, @location(0) uv:vec2f,
  @location(1) @interpolate(flat) stain:vec4f, @location(2) @interpolate(flat) params:vec4f,
}
fn sampleFour(key:u32)->vec4f {
  var bits=(key+vec4u(0u,1u,2u,3u))*747796405u+2891336453u;
  bits=((bits>>((bits>>vec4u(28u))+4u))^bits)*277803737u;
  return vec4f((bits>>vec4u(22u))^bits)*(1./4294967296.);
}
@vertex fn plankton(@builtin(vertex_index) vi:u32,@builtin(instance_index) id:u32)->Drifter {
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
  let gid=id/90u;
  let b=bodies[gid];
  let key=u32(frame.params.x*16777215.)+id*16u;
  let g=sampleFour(key);
  let drift=sampleFour(key+4u);
  let motif=sampleFour(key+8u);
  let t=frame.screen.z;
  let event=b.motion.w;
  let burst=id%90u<42u;
  let depth=frame.camera.z-b.pose.z;
  let angle=drift.w*6.283185;
  let horizon=t*(.19+.42*g.w)+angle;
  let twist=g.z*6.283185;
  let tick=t*(.064+.11*g.y)+drift.y;
  let life=fract(tick);
  var local=vec3f(cos(horizon)*sin(twist),sin(horizon)*sin(twist),cos(twist));
  var world=b.pose.xyz+local*b.pose.w*(.64+1.5*g.x+life);
  var energy=.08+.32*pow(g.z,2.);
  var size=.002+pow(motif.x,5.)*.015;
  var family=floor(motif.w*4.);
  if(burst){
    let progress=1.-pow(event,.43);
    let kick=vec3f(cos(angle)*sin(twist),sin(angle)*sin(twist),cos(twist));
    world=b.pose.xyz+kick*b.pose.w*(.36+progress*(.4+g.w*1.65));
    energy=pow(event,.46)*1.3;
    size=.004+.026*motif.x;
    family=0.;
  }else{
    energy*=smoothstep(0.,.22,life)*(1.-smoothstep(.74,1.,life));
    world+=.61*vec3f(sin(tick*5.+twist),cos(tick*7.),sin(tick+angle));
  }
  if(energy<.014||b.pose.w<.05||depth<.1){
    return Drifter(vec4f(0.,0.,-1.,1.),vec2f(0.),vec4f(0.),vec4f(0.));
  }
  let d=max(.1,frame.camera.z-world.z);
  let scale=frame.screen.y/(.734*d);
  let theta=select(angle+t*(g.w-.5)*3.,angle,burst);
  let rot=vec2f(cos(theta),sin(theta));
  let focus=abs(frame.camera.w-d)/d;
  let blur=sqrt(.44+pow(frame.screen.y*.0045*focus,2.));
  let radius=max(.55,size*scale);
  let soft=blur/radius;
  let uv=corners[vi]*(1.+soft);
  let shift=radius*(uv.x*rot+uv.y*vec2f(-rot.y,rot.x))/scale;
  let offset=world.xy+shift-frame.camera.xy;
  let clip=offset/vec2f(.367*frame.screen.w,.367);
  let color=mix(b.tint.xyz,b.accent.xyz,.33+.66*g.y);
  let fade=energy*exp(-.135*max(d-5.,0.))*smoothstep(.1,1.,d)*saturate(b.pose.w*4.);
  return Drifter(vec4f(clip,1.00401606*(d-.1),d),uv,vec4f(color,fade),vec4f(soft,family,motif.xy));
}
@fragment fn fleck(p:Drifter)->@location(0) vec4f {
  let u=p.uv;
  let soft=p.params.x;
  let r=length(u);
  var dist=length(vec2f(u.x,u.y*1.8))-.46;
  var lightness=2.3;
  if(p.params.y==1.){
    dist=length(vec2f(u.x,u.y*2.3))-.78;
    lightness=.56+1.11*smoothstep(-.85,.85,u.x);
  }else if(p.params.y==2.){
    dist=max(abs(r-.74)-.052,abs(u.y-.33)-.54);
    lightness=1.21;
  }else if(p.params.y==3.){
    dist=dot(sqrt(u*u+.016),vec2f(1.,1.63))-1.06;
    lightness=.61+1.26*step(.0,u.x);
  }
  let alpha=1.-smoothstep(-soft,soft,dist);
  let spread=1.+soft*soft;
  let point=1.-smoothstep(0.,1.,r/sqrt(spread));
  let coverage=mix(alpha,point,smoothstep(.16,.7,soft));
  let glint=pow(max(0.,1.-r),7.);
  return vec4f((lightness+glint*3.)*p.stain.rgb,saturate(p.stain.a*coverage/spread));
}
`
