// A material frame shared by collision detection, shadow casters and both
// motion-vector samples. Twisting the cross-section, shortening the muscle
// and bending its axis change shape without changing differential volume.
// The inverse Jacobian maps a world contact to the local elastic solver.
// Its transpose maps a rest normal back to the surface.
export const growthWGSL=/* wgsl */ `
fn phenotype(b:Body)->vec3f {
  let curve=(b.accent.w-.5)*1.16;
  let twist=(b.tint.w-.5)*1.65*(.44+b.life.x)+curve*.93;
  let lengthScale=.84+.37*b.life.x-.12*b.life.y-.065*b.motion.w;
  return vec3f(curve,twist,lengthScale);
}
fn section(p:vec2f,t:f32)->vec2f {
  return cos(t)*p+sin(t)*vec2f(-p.y,p.x);
}
fn bend(p:vec3f,g:vec3f)->vec3f {
  let r=section(p.xz,g.y*p.y)*inverseSqrt(g.z);
  return vec3f(r.x,g.z*p.y,r.y+g.x*p.y*p.y);
}
fn unbendDelta(p:vec3f,delta:vec3f,g:vec3f)->vec3f {
  let y=delta.y/g.z;
  let v=delta.xz-vec2f(0.,2.*g.x*p.y*y);
  let r=section(v,-g.y*p.y)*sqrt(g.z)-vec2f(-p.z,p.x)*(g.y*y);
  return vec3f(r.x,y,r.y);
}
fn livingNormal(p:vec3f,n:vec3f,g:vec3f)->vec3f {
  let r=section(n.xz,g.y*p.y)*sqrt(g.z);
  let y=(n.y-2.*r.y*g.x*p.y-g.y*dot(n.xz,vec2f(-p.z,p.x)))/g.z;
  return normalize(vec3f(r.x,y,r.y));
}
`
