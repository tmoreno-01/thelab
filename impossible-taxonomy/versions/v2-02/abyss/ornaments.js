import {clearanceWGSL} from './clearance.js'
import {frameWGSL} from './radiance.js'

// Three strings of little moving sculptures in each shape's outer shell.
// Each path has its own end ring so an open curl never bridges its tips. Its path, profile, twist, speed and spacing
// come from the parent and the position in the string. No sprite sheets.
export const perShape=36
const steps=24, sides=8
export function ornamentIndex(){
  const list=[]
  for(let j=0;j<steps;j++)for(let i=0;i<sides;i++){
    const a=j*sides+i,b=j*sides+(i+1)%sides
    const c=a+sides,d=b+sides
    list.push(a,b,c,c,b,d)
  }
  return new Uint16Array(list)
}
export const ornamentWGSL=frameWGSL+clearanceWGSL+/* wgsl */`
struct Body { pose:vec4f, rotation:vec4f, life:vec4f, tint:vec4f, accent:vec4f, motion:vec4f, strain:vec4f, wave:vec4f }
@group(0) @binding(1) var<storage,read> bodies:array<Body>;
const tau=6.2831853;
fn hash(v:f32)->vec4f {
  var p=fract(v*vec4f(.1031,.1030,.0973,.1099));
  p+=dot(p,p.wzxy+33.33);
  return fract((p.xxyz+p.yzzw)*p.zywx);
}
struct Gem {
  @builtin(position) clip:vec4f, @location(0) world:vec3f, @location(1) n:vec3f,
  @location(2) dye:vec3f, @location(3) accent:vec3f, @location(4) path:vec2f
}
fn roll(p:vec3f,q:vec4f)->vec3f { return p+2.*cross(q.xyz,q.w*p+cross(q.xyz,p)); }
@vertex fn carve(@builtin(vertex_index) k:u32,@builtin(instance_index) id:u32)->Gem{
  let slot=id/36u;
  let b=bodies[slot];
  let row=id%36u/12u;
  let j=f32(id%12u);
  let seed=b.tint.w*591.+f32(row);
  let s=hash(seed);
  let g=hash(1.9*seed+5.13*j);
  let time=frame.screen.z;
  let waveU=((j-5.5)/5.5-b.wave.y)/max(.22,b.wave.z);
  let passing=b.wave.x/(1.+waveU*waveU);
  let t=time*(.25+.59*s.y)+s.x*18.+b.strain.y*.68+.29*b.strain.x;
  let wave=.5+.5*cos(t+g.w*.41-j*.42);
  let open=smoothstep(.13,.54,b.life.x+.25*g.x+.13*passing-.14*j/11.);
  let rad=(.026+.054*g.y*g.y)*open*(.54+.62*wave+.14*passing);
  if(rad<.003||b.pose.w<.04){
    return Gem(vec4f(0.,0.,-1.,1.),vec3f(0.),vec3f(0.),vec3f(0.),vec3f(0.),vec2f(0.));
  }
  let arc=.157+.049*s.z+.014*b.strain.w;
  let a=(j-5.5)*arc+s.x*tau+t*(.32+s.z*.25);
  let altitude=(f32(row)-1.)*.51+.114*sin(a*4.+t)+.059*passing+.11*b.strain.z;
  let along=vec3f(-sin(a),0.,cos(a));
  let radial=vec3f(cos(a)*cos(altitude),sin(altitude),sin(a)*cos(altitude));
  let across=cross(radial,along);
  let base=radial*(1.96+.054*sin(a*4.-t)+.028*passing);
  let u=f32(k/8u)/24.;
  let x=tau*u;
  let y=tau*f32(k%8u)/8.;
  let mode=floor(s.w*7.);
  let lobes=2.+floor(4.*s.x);
  let phase=t*1.46+g.x*4.+wave*.51+.94*passing;
  let petal=sin(lobes*x+phase);
  var radius=.72+.23*petal;
  var height=.29*cos(x*2.+phase);
  var thick=.16+.068*g.w;
  var ratio=.81;
  var angle=x;
  if(mode==1.){radius=.65;thick=.31+.16*petal;height=.24*sin(3.*x+phase);ratio=.63;}
  if(mode==2.){angle=x*(.46+.39*s.x);radius=.8;height=1.47*(u-.5);thick=.23*sqrt(max(0.,sin(3.141593*u)));ratio=.54;}
  if(mode==3.){radius=.56+.27*cos(2.*x);height=.24*petal;thick=.19+.09*cos(4.*x+phase);ratio=1.25;}
  if(mode==4.){radius=.84;height=.71*petal;ratio=.58;thick=.095;}
  if(mode==5.){radius=.57+.15*petal;height=.49*cos(2.*x);ratio=.94;thick=.22+.093*petal;}
  if(mode==6.){angle=x*1.52;radius=.57+.16*cos(x);height=1.42*(u-.5);thick=.17*sqrt(max(0.,sin(3.141593*u)));}
  let spin=phase*1.26+g.z*tau;
  let ax=along*cos(spin)+across*sin(spin);
  let ay=across*cos(spin)-along*sin(spin);
  let tangent=ay*cos(phase)+radial*sin(phase);
  let normal=cross(ax,tangent);
  let outDir=ax*cos(angle)+tangent*sin(angle);
  let n=cos(y)*outDir+sin(y)*normal;
  let point=ax*radius*cos(angle)+tangent*radius*ratio*sin(angle)+normal*height+thick*n;
  let p=b.pose.xyz+compress(roll(base+point*rad,b.rotation)*b.pose.w,slot);
  let depth=frame.camera.z-p.z;
  let clip=vec4f((p.xy-frame.camera.xy)/vec2f(.367*frame.screen.w,.367),1.00401606*(depth-.1),depth);
  return Gem(clip,p,roll(n,b.rotation),mix(b.tint.xyz,b.accent.xyz,g.z),b.accent.xyz,vec2f(x,y));
}
struct Finished {
  @location(0) color:vec4f, @location(1) geometry:vec4f, @location(2) motion:vec2f
}
@fragment fn enamel(i:Gem)->Finished{
  let v=normalize(frame.camera.xyz-i.world);
  let n=normalize(i.n);
  let face=select(-n,n,dot(v,n)>.0);
  let glint=pow(saturate(dot(face,normalize(v+light))),43.);
  let line=pow(.5+.5*cos(4.*i.path.y+6.*i.path.x),5.);
  let c=mix(i.dye,i.accent,line*.58)*(.16+.98*saturate(dot(face,light))+.31*line)+
        1.8*glint*vec3f(1.,.81,.57)+pow(1.-saturate(dot(face,v)),3.)*i.accent*.41;
  let d=frame.camera.z-i.world.z;
  let fade=exp(-.22*max(0.,d-5.8));
  return Finished(vec4f(c*fade,1.),vec4f(face,d),vec2f(2.));
}
`
