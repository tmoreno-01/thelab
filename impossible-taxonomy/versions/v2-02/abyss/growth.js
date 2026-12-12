// One material frame for skin, shadows, motion vectors and contacts. The
// longitudinal coordinate is monotone. Each section trades length for area,
// so a travelling knot can swell or thin without folding the map over itself.
export const growthWGSL=/* wgsl */ `
struct Muscle {
  wave:vec4f,
  arc:vec2f, sweep:vec2f,
  stretch:f32, squeeze:f32, twist:f32, unwind:f32,
}
fn phenotype(b:Body)->Muscle {
  let age=clamp(b.life.x,0.,1.);
  let bias=b.tint.w-.5;
  let curl=b.accent.w-.5;
  let s=clamp(b.strain,vec4f(-1.),vec4f(1.));
  let wave=vec4f(clamp(b.wave.x,-1.,1.),b.wave.y,max(.22,b.wave.z),b.wave.w);
  // A young coil has extra winding around the root. It unfurls from the
  // centre while the ends can still twist and sweep in opposite directions.
  let arc=vec2f(.81*curl,1.23*s.z+.87*curl);
  let sweep=vec2f(.76*s.y+.56*bias,-.57*s.w);
  let stretch=exp2(.85*s.x+.44*(age-.58)-.13*b.life.y-.075*b.motion.w);
  return Muscle(wave,arc,sweep,stretch,exp2(.66*s.w),
    2.24*s.y+1.28*bias+.57*curl, (1.-age)*(3.7*bias+1.34*curl));
}
// Cyclic permutations keep the frame right-handed. Z is longitudinal.
fn muscleFrame(p:vec3f,axis:f32)->vec3f {
  return select(select(p,p.zxy,axis<2./3.),p.yzx,axis<1./3.);
}
fn materialFrame(p:vec3f,axis:f32)->vec3f {
  return select(select(p,p.yzx,axis<2./3.),p.zxy,axis<1./3.);
}
fn pulseEnvelope(t:f32,wave:vec4f)->f32 {
  let q=(t-wave.y)/max(.22,wave.z);
  let u=inverseSqrt(1.+q*q);
  return u*u*u;
}
struct Slice {
  position:vec3f, tangent:vec3f, scale:vec2f, spin:vec2f,
}
fn rotateSlice(p:vec2f,r:vec2f)->vec2f {
  return r.x*p+r.y*vec2f(-p.y,p.x);
}
fn muscleSlice(p:vec3f,g:Muscle)->Slice {
  let t=p.z;
  let w=g.wave;
  let q=(t-w.y)/w.z;
  let u=inverseSqrt(1.+q*q);
  let pulse=u*u*u;
  // q / sqrt(1+q²) integrates the pulse. Subtract its value at the
  // origin to pin the root. Even at full bulge the axial slope stays positive.
  let amount=w.x*(.84-.26*w.x);
  let integral=q*u+w.y*inverseSqrt(w.z*w.z+w.y*w.y);
  let h=g.stretch*(t-amount*w.z*integral);
  let dh=g.stretch*(1.-amount*pulse);
  let ddh=3.*g.stretch*amount*q*pulse*u*u/w.z;
  let scale=vec2f(g.squeeze,1./g.squeeze)*inverseSqrt(dh);

  let k=1./(1.+t*t);
  let bow=t*t*k;
  let axis=g.arc+t*g.sweep;
  let centerline=bow*axis;
  let slope=(2.*t*k*k)*axis+bow*g.sweep;
  let angle=g.twist*t+g.unwind*t*k+.43*w.x*integral;
  let rate=g.twist+g.unwind*(1.-t*t)*k*k+.43*w.x*pulse/w.z;
  let spin=vec2f(cos(angle),sin(angle));
  let r=rotateSlice(scale*p.xy,spin);
  // Third column of the Jacobian, including the varying section radius.
  let dr=slope+rate*vec2f(-r.y,r.x)-(.5*ddh/dh)*r;
  return Slice(vec3f(centerline+r,h),vec3f(dr,dh),scale,spin);
}
fn bend(p:vec3f,g:Muscle)->vec3f {
  let a=muscleSlice(muscleFrame(p,g.wave.w),g);
  return materialFrame(a.position,g.wave.w);
}
// Apply the inverse Jacobian to a positional correction and its transpose
// to a normal. Both use the same derivatives as the rendered surface.
fn unbendDelta(p:vec3f,delta:vec3f,g:Muscle)->vec3f {
  let a=muscleSlice(muscleFrame(p,g.wave.w),g);
  let d=muscleFrame(delta,g.wave.w);
  let dt=d.z/a.tangent.z;
  let uv=rotateSlice(d.xy-a.tangent.xy*dt,vec2f(a.spin.x,-a.spin.y))/a.scale;
  return materialFrame(vec3f(uv,dt),g.wave.w);
}
fn livingNormal(p:vec3f,n:vec3f,g:Muscle)->vec3f {
  let a=muscleSlice(muscleFrame(p,g.wave.w),g);
  let m=muscleFrame(n,g.wave.w);
  let uv=rotateSlice(m.xy/a.scale,a.spin);
  let axial=(m.z-dot(uv,a.tangent.xy))/a.tangent.z;
  let v=materialFrame(vec3f(uv,axial),g.wave.w);
  return v*inverseSqrt(max(1e-20,dot(v,v)));
}
`
