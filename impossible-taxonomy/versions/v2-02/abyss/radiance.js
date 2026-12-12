import {clearanceWGSL} from './clearance.js'
import {growthWGSL} from './growth.js'
// A reflective shadow map is drawn from the current cage every frame. The
// probe field integrates it before the camera pass, including off-screen life.
// All intermediate radiometry stays linear until the final lens resolve.
import {materialWGSL} from './materials.js'
export const frameWGSL = /* wgsl */ `
struct Frame {
  camera: vec4f, screen: vec4f, before: vec4f, jitter: vec4f, params: vec4f,
  signal: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
const light = vec3f(-0.512148, 0.768221, 0.384111);
const side = vec3f(0.6, 0.0, 0.8);
const up = cross(light,side);
const center = vec3f(0,0,-2);
const span = 19.0;
const keyRGB = vec3f(5.76,5.19,4.83);
fn projectSun(p:vec3f)->vec3f {
  let d = p - center;
  return vec3f(dot(side,d)/span,-dot(up,d)/span,-dot(light,d)/32.0)+0.5;
}
fn unprojectSun(uv:vec2f, d:f32)->vec3f {
  return center + side*((uv.x-0.5)*span) + up*((0.5-uv.y)*span) + light*((0.5-d)*32.);
}
// Slowly moving surface caustics, in the light's coordinate system.
fn aperture(q:vec2f)->f32 {
  let phase = frame.screen.z*.13+frame.params.x*73.;
  let a = q.x*33.+q.y*17.+phase+.37*cos(52.*q.y-phase);
  let b = q.x*12.-q.y*26.-phase*.66;
  return .73+.28*cos(a)+.18*sin(b)+.19*pow(.5+.5*cos(2.4*a+b),8.);
}
fn screenRay(uv:vec2f)->vec3f {
  return vec3f((uv*2.-1.)*vec2f(frame.screen.w,-1.)*0.367,-1.);
}
fn environment(ray:vec3f)->vec3f {
  let t = frame.screen.z*0.035;
  let d=normalize(ray);
  let shaft = d.x*1.18+d.y*.61+frame.params.x;
  let ripple = 0.5+0.28*cos(shaft*10.+t)+0.22*sin(shaft*16.3-1.3*t);
  let skylight = pow(max(dot(d,normalize(vec3f(-.42,.54,-1.))),0.),6.);
  let pool = pow(max(dot(d,normalize(vec3f(.54,-.36,-1.))),0.),7.);
  let glow = (0.4+0.6*ripple)*skylight;
  let ink = vec3f(.0015,.0022,.010);
  let mist = mix(vec3f(.002,.051,.103),vec3f(.025,.017,.089),frame.params.x);
  let afterglow = mix(vec3f(.044,.003,.047),vec3f(.004,.032,.056),frame.params.x);
  return ink+mist*glow+afterglow*pool*(.77+.19*cos(shaft*9.-t));
}
`

export const surfaceWGSL = frameWGSL + materialWGSL + clearanceWGSL + /* wgsl */ `
struct Body { pose:vec4f, rotation:vec4f, life:vec4f, tint:vec4f, accent:vec4f, motion:vec4f, strain:vec4f, wave:vec4f }
@group(0) @binding(1) var<storage,read> bodies: array<Body>;
@group(0) @binding(2) var<storage,read> offsets: array<vec4f>;
@group(0) @binding(3) var<storage,read> past: array<Body>;
@group(0) @binding(4) var<storage,read> previous: array<vec4f>;

${growthWGSL}
struct Input {
  @location(0) rest:vec4f, @location(1) n:vec4f,
  @location(2) uv:vec4f, @location(3) anchor:vec4f,
  @location(4) joints:vec4f, @builtin(instance_index) id:u32,
}
fn rotate(q:vec4f,x:vec3f)->vec3f {return x+2.*cross(q.xyz,q.w*x+cross(q.xyz,x));}
fn relative(i:Input,b:Body,old:bool)->vec3f {
  let w = i.joints;
  let f = fract(w.w);
  let idx = i.id*256u+vec4u(vec4f(w.x,w.y,w.w,i.anchor.w));
  var d:vec3f;
  var root:vec3f;
  if(old){
    d=previous[idx.x].xyz*w.z+previous[idx.y].xyz*(1.-w.z-f)+previous[idx.z].xyz*f;
    root=previous[idx.w].xyz;
  }else{
    d=offsets[idx.x].xyz*w.z+offsets[idx.y].xyz*(1.-w.z-f)+offsets[idx.z].xyz*f;
    root=offsets[idx.w].xyz;
  }
  if(i.anchor.w==w.x){root=d;}
  let advance=smoothstep(i.uv.w,i.uv.w+.15,b.life.x);
  let p=mix(i.anchor.xyz+root,i.rest.xyz+d,advance);
  let local=bend(p,phenotype(b));
  // Leave the outer arc for the small revolving pieces. A smooth radial
  // stop puts the longest folds inside 1.75 radii, before pair separation.
  let r=length(local);
  let extra=max(0.,r-1.16);
  let limit=1.16+.59*extra*inverseSqrt(.3481+extra*extra);
  return b.pose.w*rotate(b.rotation,local*min(1.,limit/max(r,.001)));
}
fn skin(i:Input,b:Body,old:bool)->vec3f {
  return b.pose.xyz+compress(relative(i,b,old),i.id+select(0u,48u,old));
}
struct Caster {
  @builtin(position) pos:vec4f, @location(0) color:vec3f,
  @location(1) normal:vec3f, @location(2) coverage:f32,
}
@vertex fn lightView(i:Input)->Caster {
  let b=bodies[i.id];
  let sun=projectSun(skin(i,b,false));
  let c=mix(b.tint.xyz,b.accent.xyz,i.uv.z);
  let a=select(1.,.42+i.n.w*.34,i.rest.w==0.||i.rest.w==3.);
  return Caster(vec4f((sun.xy-.5)*vec2f(2.,-2.),sun.z,1.),c,rotate(b.rotation,livingNormal(i.rest.xyz,i.n.xyz,phenotype(b))),a);
}
@fragment fn reflectance(i:Caster)->@location(0) vec4f {
  let nl=abs(dot(light,normalize(i.normal)));
  return vec4f(i.color*nl*i.coverage,i.coverage);
}
struct Vertex {
  @builtin(position) pos:vec4f, @location(0) world:vec3f, @location(1) prior:vec3f,
  @location(2) normal:vec4f, @location(3) uv:vec4f, @location(4) @interpolate(flat) id:u32, @location(5) zone:vec3f,
  @location(6) restPulse:vec4f,
}
@vertex fn grow(i:Input)->Vertex {
  let b=bodies[i.id];
  let p=skin(i,b,false);
  let prev=skin(i,past[i.id],true);
  let d=frame.camera.z-p.z;
  let clip=(p.xy-frame.camera.xy)/vec2f(.367*frame.screen.w,.367);
  let j=frame.jitter.xy*vec2f(2.,-2.)/frame.screen.xy;
  let pos=vec4f(clip+j*d,1.00401606*(d-.1),d);
  // Correlated regional variations, sampled before bending. Each part
  // has its own mixture of pigments, metallic seams and brushed fibres.
  let x=i.rest.xyz*vec3f(5.4,4.2,5.8)+b.tint.w*vec3f(7.,23.,37.);
  let band=sin(x+1.21*cos(1.34*x.yzx))+.43*cos(x.zxy*3.09+.81*sin(x*2.7));
  let zone=vec3f(.41+dot(band,vec3f(.18,.14,.135)),
                 .48+dot(band,vec3f(-.14,.19,-.12)),b.life.y+b.motion.w+band.z*.17);
  let along=muscleFrame(i.rest.xyz,b.wave.w).z;
  let pulse=b.wave.x*pulseEnvelope(along,b.wave);
  return Vertex(pos,p,prev,vec4f(rotate(b.rotation,livingNormal(i.rest.xyz,i.n.xyz,phenotype(b))),i.n.w),
                vec4f(i.uv.xyz,i.rest.w),i.id,zone,vec4f(i.rest.xyz*b.pose.w,pulse));
}

@group(2) @binding(0) var shadows:texture_depth_2d;
@group(2) @binding(1) var testShadow:sampler_comparison;
@group(2) @binding(2) var flux:texture_2d<f32>;
@group(2) @binding(3) var bilinear:sampler;
@group(2) @binding(4) var ambient:texture_3d<f32>;
@group(2) @binding(5) var axisX:texture_3d<f32>;
@group(2) @binding(6) var axisY:texture_3d<f32>;
@group(2) @binding(7) var axisZ:texture_3d<f32>;
// Shadow taps in a fixed disc. Project their offsets onto the receiver's
// tangent plane so the penumbra can widen without floating off a tight seam.
const disc=array<vec2f,9>(
  vec2f(0,0),vec2f(-.37,.34),vec2f(.052,-.57),vec2f(.39,.51),
  vec2f(-.69,-.12),vec2f(.65,-.41),vec2f(-.22,.81),
  vec2f(-.42,-.81),vec2f(.94,.34));
fn visibility(p:vec3f,n:vec3f)->f32 {
  let texel=1./f32(textureDimensions(shadows).x);
  let facing=dot(n,light);
  let slope=1.-abs(facing);
  let bias=span*texel*(light*(.47+.29*slope)+n*sign(facing)*(.63*slope));
  let q=projectSun(p+bias);
  if(any(q.xy<vec2f(0.))||any(q.xy>=vec2f(1.))){return 1.;}
  let plane=vec2f(dot(n,side),-dot(n,up))*(span/32.)*sign(facing)/max(.35,abs(facing));
  // Estimate blocker distance across a 2x2 footprint. Uncovered sky does
  // not dilute a neighbouring caster at a thin crossing.
  let footprint=q.xy/texel-.5;
  let origin=clamp(vec2i(floor(footprint)),vec2i(0),vec2i(textureDimensions(shadows))-2);
  let w=fract(footprint);
  let weights=vec4f(1.-w.x,w.x,1.-w.x,w.x)*vec4f(1.-w.y,1.-w.y,w.y,w.y);
  let depths=vec4f(textureLoad(shadows,origin,0),
    textureLoad(shadows,origin+vec2i(1,0),0),
    textureLoad(shadows,origin+vec2i(0,1),0),
    textureLoad(shadows,origin+vec2i(1,1),0));
  let gap=max(vec4f(0.),q.z-depths);
  let blockers=weights*smoothstep(vec4f(.0003),vec4f(.003),gap);
  let separation=dot(gap,blockers)/max(.26,dot(blockers,vec4f(1.)));
  let radius=texel*(.77+6.8*smoothstep(.0008,.052,separation));
  var vis=0.;
  for(var i=0;i<9;i++){
    let tap=disc[i]*radius;
    vis+=textureSampleCompareLevel(shadows,testShadow,q.xy+tap,q.z+dot(tap,plane));
  }
  let opacity=textureSampleLevel(flux,bilinear,q.xy,0.).a;
  return 1.-(1.-vis/9.)*mix(.64,1.,opacity);
}
fn probe(p:vec3f,n:vec3f)->vec3f {
  let uv=(p+.12*n-vec3f(-10,-6,-14))/vec3f(20,12,20);
  let indirect=textureSampleLevel(ambient,bilinear,uv,0.).rgb+
    n.x*textureSampleLevel(axisX,bilinear,uv,0.).rgb+
    n.y*textureSampleLevel(axisY,bilinear,uv,0.).rgb+
    n.z*textureSampleLevel(axisZ,bilinear,uv,0.).rgb;
  return max(indirect,vec3f(0.));
}
struct Output {
  @location(0) color:vec4f, @location(1) geometry:vec4f,
  @location(2) motion:vec2f,
}
@fragment fn shade(i:Vertex)->Output {
  let b=bodies[i.id];
  let v=normalize(frame.camera.xyz-i.world);
  let normal=normalize(i.normal.xyz);
  let n=select(-normal,normal,dot(normal,v)>0.);
  let face=cross(dpdy(i.world),dpdx(i.world));
  let plane=face*inverseSqrt(max(1e-23,dot(face,face)));
  let oriented=select(-plane,plane,dot(plane,v)>0.);
  let softN=normalize(mix(n,oriented,.137));
  // Estimate local dilation using the same screen footprint on the bent
  // primitive and its rest triangle. The quotient cancels distance and zoom.
  let undeformed=cross(dpdy(i.restPulse.xyz),dpdx(i.restPulse.xyz));
  let a=length(face);
  let a0=length(undeformed);
  let dilation=(a-a0)/max(1e-12,a+a0);
  let loadAlong=clamp(1.41*dilation+.32*b.strain.x-.24*b.strain.w+.35*i.restPulse.w,-1.,1.);
  let stress=vec3f(loadAlong,b.strain.y*.71+b.strain.z*.29,i.restPulse.w);
  let thick=clamp(i.normal.w*(1.-.32*loadAlong),.015,1.);
  let dx=dpdx(normal);
  let dy=dpdy(normal);
  let variance=dot(dx,dx)+dot(dy,dy);
  let m=tissue(i.world,softN,v,i.uv.xy,u32(round(i.uv.w)),thick,i.uv.z,
               b.tint,b.accent.xyz,i.zone,stress,variance);
  let occ=visibility(i.world,softN);
  // Feather the rear strip across the field to avoid lighting the
  // inside of every fold equally. Move slowly in the same space as the key.
  let sweep=frame.screen.z*.139+frame.params.x*16.;
  let back=normalize(vec3f(.82,.33+.24*cos(sweep),-.78+.12*sin(sweep)));
  let hot=.5+.5*sin(.72*i.world.x-.52*i.world.y+.36*i.world.z+sweep);
  let fill=normalize(vec3f(.18,-.82,.31));
  let q=projectSun(i.world);
  let gate=mix(.028+.11*m.transmission,1.,occ)*aperture(q.xy);
  let direct=illuminate(m,v,light,thick)*keyRGB*gate +
    illuminate(m,v,back,thick)*vec3f(1.56,2.36,3.25)*(.34+1.28*hot*hot)*(.62+.38*occ) +
    illuminate(m,v,fill,thick)*vec3f(.61,.27,.19)*(.55+.58*occ);
  let sky=mix(vec3f(.016,.009,.014),vec3f(.059,.101,.132),.5+.5*m.normal.y);
  let bounce=probe(i.world,softN);
  let reflectDir=reflect(-v,m.normal);
  let grazing=pow(1.-saturate(dot(m.normal,v)),4.);
  let strip=smoothstep(.43,.72,reflectDir.y)*(1.-smoothstep(.72,.95,reflectDir.y));
  let glint=strip*vec3f(.87,.96,1.)*saturate(1.-abs(reflectDir.x-.28));
  let env=(environment(reflectDir)*(.18+2.2*grazing)+glint*(.026+.43*grazing))*(1.-m.roughness);
  let aura=mix(b.accent.xyz,vec3f(.32,.7,1.),.31)*grazing;
  // A thin line follows the weave, picking up light as a fold turns.
  let seam=smoothstep(.68,.985,cos(18.84956*i.uv.x+2.2*sin(3.1*i.uv.y+b.life.w)));
  let edge=seam*grazing*(.14+.44*b.life.y+.18*abs(stress.z))*(.4+.6*m.satin);
  // Two soft studio reflections move across polish at different rates.
  let strip2=dot(reflectDir,normalize(vec3f(-.63,.19,.71)));
  let spread=m.roughness*m.roughness;
  let softbox=smoothstep(.939-.135*spread,.999,strip2)*(.14+.42*grazing);
  let ribbon=pow(saturate(1.-abs(reflectDir.x-.49-.11*sin(sweep))),18.-11.*spread)*
    smoothstep(-.2,.6,reflectDir.y);
  let along=dot(reflectDir,m.axis);
  let satin=1.+m.satin*(.27-.88*along*along);
  let spec=(vec3f(1.,.78,.56)*softbox+vec3f(.59,.8,1.)*ribbon*.57)*
    m.interference*pow(1.-m.roughness,2.)*(.28+.72*occ)*satin;
  let c=spec+mix(b.tint.xyz,b.accent.xyz,.68)*edge + direct + m.albedo*(sky+bounce) + env + aura*(.031+.08*m.transmission)
    + m.emission*(1.12+2.1*b.motion.w);
  let d=frame.camera.z-i.world.z;
  let depth=max(0.,d-6.);
  let tr=exp(-depth*vec3f(.233,.208,.191));
  // The moving pressure band catches a brighter coloured edge on
  // stretched folds. Light travels with the pigment coordinates.
  let crest=smoothstep(.08,.9,abs(stress.z))*(.14+.61*grazing+.22*seam);
  let caustic=mix(m.albedo,b.accent.xyz,.26)*crest*(.48+.85*occ);
  let hdr=(c+caustic)*tr*(1.026+.21*hot);
  let prev=i.prior-frame.before.xyz;
  let uv=.5+prev.xy/vec2f(.734*frame.screen.w,-.734)/max(.1,-prev.z);
  let velocity=uv+(frame.jitter.zw-i.pos.xy)/frame.screen.xy;
  return Output(vec4f(hdr,m.opacity),vec4f(softN,d),velocity);
}
`

// Low-order angular moments of visible reflected radiance. The depth texture
// lets every lattice point integrate the actual distance to each light sample.
export const probeWGSL=frameWGSL + /* wgsl */ `
@group(0) @binding(1) var shadow:texture_depth_2d;
@group(0) @binding(2) var flux:texture_2d<f32>;
@group(0) @binding(3) var field:texture_storage_3d<rgba16float,write>;
@group(0) @binding(4) var dx:texture_storage_3d<rgba16float,write>;
@group(0) @binding(5) var dy:texture_storage_3d<rgba16float,write>;
@group(0) @binding(6) var dz:texture_storage_3d<rgba16float,write>;
@compute @workgroup_size(4,4,4)
fn gather(@builtin(global_invocation_id) i:vec3u) {
  let p=(vec3f(i)+.5)/vec3f(textureDimensions(field))*vec3f(20.,12.,20.)-vec3f(10,6,14);
  let uv=projectSun(p).xy;
  var a=vec3f(0.);
  var x=a;var y=a;var z=a;
  for(var j=0;j<80;j++){
    let t=f32(j)*2.399963;
    let tap=uv+vec2f(cos(t),sin(t))*sqrt((f32(j)+.5)/80.)*(3.4/span);
    if(any(tap<vec2f(0.))||any(tap>=vec2f(1.))){continue;}
    let pixel=vec2i(tap*vec2f(textureDimensions(flux)));
    let d=textureLoad(shadow,pixel,0);
    if(d>=1.){continue;}
    let delta=unprojectSun(tap,d)-p;
    let inv=inverseSqrt(dot(delta,delta)+.22);
    let dir=delta*inv;
    let f=textureLoad(flux,pixel,0).rgb*keyRGB*aperture(tap)*inv*inv*(.0092*max(.08,-dot(light,dir)));
    a+=f*.48;x+=f*dir.x;y+=f*dir.y;z+=f*dir.z;
  }
  textureStore(field,i,vec4f(a,0.));textureStore(dx,i,vec4f(x,0.));
  textureStore(dy,i,vec4f(y,0.));textureStore(dz,i,vec4f(z,0.));
}
`

// Fleece is sampled in triangle coordinates. The same barycentrics select a
// point on the three deformed vertices each frame, so even a fine fringe
// stays attached through the opening of a coil. Each strand is a tapered
// subpixel triangle, generated directly from the existing vertex buffers.
export const pileWGSL=surfaceWGSL+/* wgsl */`
struct Raw { rest:vec4f, n:vec4f, uv:vec4f, anchor:vec4f, joints:vec4f }
@group(0) @binding(5) var<storage,read> fabric:array<Raw>;
@group(0) @binding(6) var<storage,read> triangles:array<u32>;
@group(0) @binding(7) var pileShadows:texture_depth_2d;
@group(0) @binding(8) var pileTest:sampler_comparison;
struct Hair { @builtin(position) pos:vec4f, @location(0) colour:vec4f }
fn pick(x:u32)->u32 {
  var h=x*747796405u+2891336453u;
  h=((h>>((h>>28u)+4u))^h)*277803737u;
  return (h>>22u)^h;
}
fn rootPoint(r:Raw,slot:u32,b:Body)->vec3f {
  return relative(Input(r.rest,r.n,r.uv,r.anchor,r.joints,slot),b,false);
}
@vertex fn strand(@builtin(vertex_index) vertex:u32,@builtin(instance_index) id:u32)->Hair {
  let b=bodies[id];
  let h=pick(vertex/3u+id*975373u);
  let t=3u*(h%(arrayLength(&triangles)/3u));
  let a=fabric[triangles[t]];
  let kind=u32(a.rest.w);
  let none=Hair(vec4f(0.,0.,-1.,1.),vec4f(0.));
  let growth=smoothstep(a.uv.w,a.uv.w+.15,b.life.x);
  if(kind==0u||kind==3u||kind>5u||growth<.03){return none;}
  let v=fabric[triangles[t+1u]];
  let w=fabric[triangles[t+2u]];
  let f=vec4f(f32(pick(h)),f32(pick(h+1u)),f32(pick(h+2u)),f32(pick(h+3u)))/4294967296.;
  let y=sqrt(f.x);
  let bary=vec3f(1.-y,y*(1.-f.y),y*f.y);
  let basePos=rootPoint(a,id,b)*bary.x+rootPoint(v,id,b)*bary.y+rootPoint(w,id,b)*bary.z;
  let baseN=a.n.xyz*bary.x+v.n.xyz*bary.y+w.n.xyz*bary.z;
  let n=rotate(b.rotation,livingNormal(a.rest.xyz,normalize(baseN),phenotype(b)));
  let u=vec3f(sin(f.z*6.28),cos(f.z*6.28),sin(f.w*6.28));
  let brush=normalize(n+u*.49+.23*b.motion.xyz);
  let high=kind==5u;
  let len=select(.006,.021,high)*(.21+f.w)*growth*b.pose.w;
  let end=select(0.,1.,vertex%3u==2u);
  let position=b.pose.xyz+compress(basePos+brush*(end-.08)*len,id);
  let p=position;
  let d=frame.camera.z-p.z;
  if(d<.12||d>12.){return none;}
  let depth=frame.camera.z-position.z;
  let width=select(.61,.92,high);
  let shift=vec2f(-brush.y,brush.x)*(f32(vertex%3u)*2.-1.)*(1.-end)*width;
  let xy=(position.xy-frame.camera.xy)/vec2f(.367*frame.screen.w,.367);
  let pos=vec4f(xy+2.*(shift+frame.jitter.xy*vec2f(1.,-1.))*depth/frame.screen.xy,
                1.00401606*(depth-.1),depth);
  let q=projectSun(p);
  let direct=textureSampleCompareLevel(pileShadows,pileTest,q.xy,q.z-.001);
  let dye=mix(b.tint.xyz,b.accent.xyz,dot(vec3f(a.uv.z,v.uv.z,w.uv.z),bary));
  let lit=(.13+.31*end+direct*max(.0,dot(brush,light)))*(.59+.63*f.z);
  let rgb=mix(dye,sqrt(dye),.32)*lit*exp(-.21*max(d-6.,0.));
  let alpha=select(.37,.66,high)*saturate(len*frame.screen.y/d);
  return Hair(pos,vec4f(rgb,alpha));
}
@fragment fn nap(i:Hair)->@location(0) vec4f {return i.colour;}
`
