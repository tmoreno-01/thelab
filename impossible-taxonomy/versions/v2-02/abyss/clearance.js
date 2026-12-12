// The empty space between moving shapes is shared in proportion to their
// sizes. A pair defines two opposite, slightly inset supporting planes.
// Points near any plane compress smoothly along rays from the shape centre.
// Each resulting triangle lies in the convex intersection of these half
// spaces, even where the elastic cage is much coarser than the actual mesh.
export const cellStride = 144
export function clearances(set,output,lensZ=Infinity){
  output.fill(0)
  for(let i=0;i<set.length;i++){
    const a=set[i]
    if(!a||a.scale<=0)continue
    // Use the unused diagonal for a guard at the lens. Unlike slicing a
    // mesh at the near plane, this bends its leading edge into the frame.
    output[i*cellStride+12*(i>>2)+(i&3)+8]=1/Math.max(.04,lensZ-.43-a.z)
    for(let j=i+1;j<set.length;j++){
      const b=set[j]
      if(!b||b.scale<=0)continue
      const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z
      const inv=(a.scale+b.scale)/(Math.max(1e-10,dx*dx+dy*dy+dz*dz)*.986)
      const ai=i*cellStride+12*(j>>2)+(j&3)
      const bi=j*cellStride+12*(i>>2)+(i&3)
      const left=inv/a.scale,right=-inv/b.scale
      output[ai]=dx*left;output[ai+4]=dy*left;output[ai+8]=dz*left
      output[bi]=dx*right;output[bi+4]=dy*right;output[bi+8]=dz*right
    }
  }
}

// Fourth norm of the positive excess over a soft inner margin gives an
// upper bound for every plane. The mapping x / sqrt(1+x*x) approaches
// one from below. No cut faces, clipping discard or screen-space masking.
export const clearanceWGSL=/* wgsl */`
struct Planes { x:vec4f, y:vec4f, z:vec4f }
@group(0) @binding(9) var<storage,read> cells:array<Planes>;
fn compress(d:vec3f,slot:u32)->vec3f{
  let start=slot*12u;
  var sum=vec4f(0.);
  for(var j=0u;j<12u;j++){
    let q=cells[start+j];
    let t=max(vec4f(0.),d.x*q.x+d.y*q.y+d.z*q.z-.6);
    let t2=t*t;
    sum+=t2*t2;
  }
  let excess=sqrt(sqrt(dot(sum,vec4f(1.))));
  let factor=(.6+.4*excess*inverseSqrt(.16+excess*excess))/(.6+excess);
  return d*factor;
}
`
